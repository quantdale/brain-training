import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import {
  assertDevOnly,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import type {
  Clock,
  TutorialStore,
  XpRatingHook,
} from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { StatRow } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { Motion } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { QaPanel } from './components/qa-panel';
import { RoundWindow } from './components/round-window';
import { TokenGrid } from './components/token-grid';
import { Tutorial } from './components/tutorial';
import {
  nextWindowMs,
  orderSweepParamsFromProfile,
  sessionChallengeRating,
} from './difficulty';
import { gameDefinition } from './game-definition';
import {
  createOrderSweepTutorialLifecycle,
} from './hooks';
import { orderSweepGameReducer } from './reducer';
import { bestOf, meanOf, normalizeOrderSweepResult } from './scoring';
import {
  buildOrderSweepRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistOrderSweepSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialOrderSweepState } from './types';
import type { OrderSweepAction, OrderSweepCueStamp } from './types';
import { SCORING_VERSION } from './versions';

export const ROUND_ADVANCE_DELAY_MS = 900;
export const EXPIRED_ADVANCE_DELAY_MS = 1200;

type SweepCueVerdict = 'hit' | 'wrong' | 'perfect' | 'cleared' | 'missed';

function SweepVerdictCue({ verdict }: { verdict: SweepCueVerdict | null }) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion || verdict === null) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.6);
    const pop = Animated.timing(scale, {
      toValue: 1,
      duration: Motion.quick,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    pop.start();
    return () => {
      pop.stop();
    };
  }, [reducedMotion, scale, verdict]);

  if (verdict === null) {
    return (
      <View
        style={[styles.cue, styles.cueEmpty, { borderColor: theme.border }]}
        importantForAccessibility="no-hide-descendants"
      />
    );
  }

  const vocabulary =
    verdict === 'hit'
      ? {
          label: 'Hit',
          spoken: 'Last tap: hit',
          icon: 'check' as const,
          soft: theme.successSoft,
          edge: theme.success,
          badge: theme.success,
          glyphColor: theme.successOn,
          text: 'successText' as const,
        }
      : verdict === 'wrong'
        ? {
            label: 'Wrong',
            spoken: 'Last tap: wrong',
            icon: 'close' as const,
            soft: theme.dangerSoft,
            edge: theme.danger,
            badge: theme.danger,
            glyphColor: theme.dangerOn,
            text: 'dangerText' as const,
          }
        : verdict === 'perfect'
          ? {
              label: 'Perfect',
              spoken: 'Last round: perfect',
              icon: 'check' as const,
              soft: theme.successSoft,
              edge: theme.success,
              badge: theme.success,
              glyphColor: theme.successOn,
              text: 'successText' as const,
            }
          : verdict === 'cleared'
            ? {
                label: 'Cleared',
                spoken: 'Last round: cleared',
                icon: 'check' as const,
                soft: theme.successSoft,
                edge: theme.success,
                badge: theme.success,
                glyphColor: theme.successOn,
                text: 'successText' as const,
              }
            : {
                label: 'Missed',
                spoken: 'Last round: missed',
                icon: 'time' as const,
                soft: theme.warningSoft,
                edge: theme.warning,
                badge: theme.warning,
                glyphColor: theme.warningOn,
                text: 'warningText' as const,
              };

  return (
    <View
      testID={testId(GAME_ID, 'verdict')}
      style={[
        styles.cue,
        { backgroundColor: vocabulary.soft, borderColor: vocabulary.edge },
      ]}
      accessible
      accessibilityLabel={vocabulary.spoken}
      accessibilityLiveRegion="polite">
      <Animated.View
        style={[
          styles.cueBadge,
          { backgroundColor: vocabulary.badge, transform: [{ scale }] },
        ]}
        importantForAccessibility="no-hide-descendants">
        <AppIcon name={vocabulary.icon} size={24} color={vocabulary.glyphColor} testID={`status-icon-${vocabulary.icon}`} />
      </Animated.View>
      <ThemedText type="smallBold" themeColor={vocabulary.text}>
        {vocabulary.label}
      </ThemedText>
    </View>
  );
}

export interface OrderSweepScreenProps {
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  persistSession?: SessionPersistence;
  xpHook?: XpRatingHook;
}

export default function OrderSweepScreen(props: OrderSweepScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, reactDispatch] = useReducer(
    orderSweepGameReducer,
    undefined,
    createInitialOrderSweepState,
  );

  const stateRef = useRef(state);
  const dispatch = useCallback((action: OrderSweepAction) => {
    const current = stateRef.current;
    const next = orderSweepGameReducer(current, action);
    if (next === current) return null;
    stateRef.current = next;
    reactDispatch(action);
    return next;
  }, []);
  const cue = useMemo<OrderSweepCueStamp>(() => ({ sessionId: state.sessionId, roundIndex: state.roundIndex, inputEpoch: state.inputEpoch }), [state.sessionId, state.roundIndex, state.inputEpoch]);

  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'active' || current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => dispatch({ type: 'pause' }),
  });
  const readActiveTime = session.elapsedMs;
  const readStatus = session.status;
  const activeClock = useMemo<Clock>(() => ({ now: readActiveTime }), [readActiveTime]);

  const tutorial = useMemo(
    () => createOrderSweepTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const forceWin = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-win' }); }, [dispatch]);
  const forceLose = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-lose' }); }, [dispatch]);

  const params =
    state.profile !== null ? orderSweepParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 5;
  const inSession = state.phase === 'active' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  useLayoutEffect(() => {
    if (state.phase !== 'active' || state.paused || state.onsetCommitted) return;
    if (readStatus() !== 'active') return;
    dispatch({ type: 'commit-round-onset', roundStartedAtMs: readActiveTime(), cue });
  }, [state.phase, state.paused, state.onsetCommitted, cue, readActiveTime, readStatus, dispatch]);

  useEffect(() => {
    if (state.phase !== 'roundResult' || state.paused) return;
    const delayMs =
      state.roundOutcome === 'expired' ? EXPIRED_ADVANCE_DELAY_MS : ROUND_ADVANCE_DELAY_MS;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || readStatus() !== 'active') return;
      dispatch({ type: 'next-round', roundStartedAtMs: readActiveTime(), cue });
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state.phase, state.paused, state.roundOutcome, cue, readActiveTime, readStatus, dispatch]);

  useEffect(() => {
    if (state.phase !== 'active' || state.paused || state.deadlineMs === null) return;
    const deadlineMs = state.deadlineMs;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const expire = () => {
      const current = stateRef.current;
      if (stopped || readStatus() !== 'active' || current.paused || current.sessionId !== cue.sessionId || current.roundIndex !== cue.roundIndex || current.inputEpoch !== cue.inputEpoch) return;
      const nowMs = readActiveTime();
      const remainingMs = deadlineMs - nowMs;
      if (remainingMs > 0) timer = setTimeout(expire, remainingMs);
      else dispatch({ type: 'round-expired', nowMs, cue });
    };
    timer = setTimeout(expire, Math.max(0, deadlineMs - readActiveTime()));
    return () => { stopped = true; clearTimeout(timer); };
  }, [state.phase, state.paused, state.deadlineMs, cue, readActiveTime, readStatus, dispatch]);

  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatch]);

  useEffect(() => {
    if (state.roundOutcome === 'perfect' || state.roundOutcome === 'cleared') {
      liveAudioHaptics.feedback('success');
    } else if (state.roundOutcome === 'expired') {
      liveAudioHaptics.feedback('failure');
    }
  }, [state.roundOutcome, state.roundIndex]);

  useEffect(() => {
    if (
      state.phase !== 'results' ||
      !session.claimFinalize() ||
      state.profile === null ||
      state.sessionId === null ||
      state.startedAtMs === null
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const difficulty = state.difficulty ?? 'normal';
    const resolvedParams = orderSweepParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, state.windowMs);

    const raw = buildOrderSweepRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      finalWindowMs: state.windowMs,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeOrderSweepResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    xpHook.computeRatingDeltas(normalized, context);

    dispatch({
      type: 'session-finalized',
      xp,
      normalized: normalized.value,
      activeDurationMs,
      pausedDurationMs,
      completedAtMs,
    });

    const record = buildSessionRecord({
      sessionId: state.sessionId,
      rawResult: raw,
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: 'persistence-started' });
    void persistOrderSweepSession(record, persistSession).then((outcome) => {
      if (!session.isCurrentSession(record.id)) return;
      if (outcome.ok) {
        dispatch({ type: 'persistence-succeeded' });
        const co = outcome.result.completionOutcome;
        if (co) {
          dispatch({
            type: 'completion-outcome-received',
            xp: co.xp,
            currency: co.currency,
            deltas: co.deltas,
          });
        }
      } else {
        dispatch({ type: 'persistence-failed', message: String(outcome.error) });
      }
    });
  }, [
    state.phase,
    state.profile,
    state.sessionId,
    state.startedAtMs,
    state.seed,
    state.stats,
    state.forced,
    state.windowMs,
    state.difficulty,
    session,
    xpHook,
    persistSession,
    dispatch,
  ]);

  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    const nowMs = readActiveTime();
    const remainingMs = Math.max(0, (stateRef.current.deadlineMs ?? nowMs) - nowMs);
    if (session.resumeIfPaused()) {
      dispatch({
        type: 'resume',
        nowMs,
        remainingMs,
      });
    }
  }, [session, readActiveTime, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTokenTap = useCallback(
    (tokenId: number) => {
      const current = stateRef.current;
      if (current.phase !== 'active' || current.paused || readStatus() !== 'active' || current.inputEpoch !== cue.inputEpoch) {
        return;
      }
      const nowMs = readActiveTime();
      if (current.deadlineMs !== null && nowMs >= current.deadlineMs) {
        dispatch({ type: 'round-expired', nowMs, cue });
        return;
      }
      const next = dispatch({ type: 'tap', tokenId, nowMs, cue });
      if (next !== null && next.lastVerdict !== null) liveAudioHaptics.feedback(next.lastVerdict);
    },
    [readActiveTime, readStatus, cue, dispatch],
  );

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    const status = readStatus();
    if ((current.phase !== 'intro' && current.phase !== 'results') || current.inputEpoch !== cue.inputEpoch || (status !== null && status !== 'completed' && status !== 'abandoned')) return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
      roundStartedAtMs: readActiveTime(),
    });
  }, [session, sessionSeed, readActiveTime, readStatus, cue, dispatch]);

  const handleRestart = handleStart;

  const openTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const board = state.phase === 'active' || state.phase === 'roundResult' ? state.round : null;

  const sweepVerdict: SweepCueVerdict | null =
    state.phase === 'roundResult'
      ? state.roundOutcome === 'expired'
        ? 'missed'
        : state.roundOutcome === 'perfect'
          ? 'perfect'
          : state.roundOutcome === 'cleared'
            ? 'cleared'
            : null
      : state.lastVerdict === 'correct'
        ? 'hit'
        : state.lastVerdict;

  const nextRoundWindowMs =
    params !== null && state.difficulty !== null && !isLastRound
      ? nextWindowMs(state.windowMs, state.roundOutcome === 'perfect', state.difficulty, params)
      : null;

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) =>
        dispatch({ type: 'select-difficulty', level })
      }
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      roundProgress={{ value: state.stats.roundsPlayed, total: rounds }}
      header={
        <ThemedText type="subtitle" testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      qaPanel={<QaPanel onForceWin={forceWin} onForceLose={forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          <View style={styles.statusRow}>
            <ThemedText
              type="bodyLarge"
              themeColor="text"
              testID={testId(GAME_ID, 'active-status')}>
              Tap the smallest number!
            </ThemedText>
            <SweepVerdictCue
              key={
                state.phase === 'roundResult'
                  ? `result-${state.roundIndex}`
                  : `tap-${state.clearedCount}-${state.roundWrongTaps}`
              }
              verdict={sweepVerdict}
            />
            <ThemedText
              type="smallBold"
              themeColor={state.stats.streak > 0 ? 'accentText' : 'textSecondary'}
              testID={testId(GAME_ID, 'streak')}>
              Streak {state.stats.streak}
            </ThemedText>
          </View>
          {state.phase === 'active' ? (
            <RoundWindow
              deadlineMs={state.deadlineMs ?? 0}
              windowMs={state.windowMs}
              clock={activeClock}
              testID={testId(GAME_ID, 'window')}
            />
          ) : null}
          {board !== null ? (
            <TokenGrid
              round={board}
              clearedCount={state.clearedCount}
              disabled={state.paused || state.phase !== 'active'}
              onTap={handleTokenTap}
              testID={testId(GAME_ID, 'grid')}
            />
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              <ThemedText
                type="headline"
                themeColor={
                  state.roundOutcome === 'expired' ? 'dangerText' : 'successText'
                }
                testID={testId(
                  GAME_ID,
                  state.roundOutcome === 'expired' ? 'round-failed' : 'round-passed',
                )}>
                {state.roundOutcome === 'perfect'
                  ? 'Perfect sweep!'
                  : state.roundOutcome === 'cleared'
                    ? 'Board cleared'
                    : "Time's up"}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {state.clearedCount}/{board?.order.length ?? 0} swept ·{' '}
                {state.roundWrongTaps} wrong tap{state.roundWrongTaps === 1 ? '' : 's'}
              </ThemedText>
              {state.roundOutcome === 'perfect' ? (
                <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'round-window-note')}>
                  {isLastRound
                    ? 'Flawless final sweep.'
                    : nextRoundWindowMs !== null && nextRoundWindowMs < state.windowMs
                      ? `Flawless — next window ${nextRoundWindowMs} ms.`
                      : `Flawless — window at minimum ${state.windowMs} ms.`}
                </ThemedText>
              ) : state.roundOutcome === 'cleared' ? (
                <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'round-window-note')}>
                  {isLastRound
                    ? 'Final board cleared.'
                    : nextRoundWindowMs !== null && nextRoundWindowMs > state.windowMs
                      ? `Cleared with mistakes — next window ${nextRoundWindowMs} ms.`
                      : `Cleared with mistakes — window holds at ${state.windowMs} ms.`}
                </ThemedText>
              ) : (
                <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'round-window-note')}>
                  Sweep the whole board before the bar empties.
                </ThemedText>
              )}
            </View>
          ) : null}
        </>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          reward={{
            xp: state.authoritativeXp ?? state.xp,
            coins: state.authoritativeCurrency ?? 0,
          }}
          gameId={GAME_ID}
          normalizedResult={state.normalized ?? undefined}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          onRestart={handleRestart}
          onQuit={quitToLibrary}>
          <View style={styles.finalScore}>
            <ThemedText type="small" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              themeColor="text"
              testID={testId(GAME_ID, 'score-final')}
            />
          </View>
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.tokensCleared + state.stats.tokensExpired + state.stats.wrongTaps > 0
                ? state.stats.tokensCleared /
                  (state.stats.tokensCleared + state.stats.tokensExpired + state.stats.wrongTaps)
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Wrong taps"
            value={String(state.stats.wrongTaps)}
            testID={testId(GAME_ID, 'wrong-taps')}
          />
          <StatRow
            label="Numbers swept"
            value={`${state.stats.tokensCleared}/${state.stats.tokensCleared + state.stats.tokensExpired}`}
            testID={testId(GAME_ID, 'tokens-cleared')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Perfect sweeps"
            value={`${state.stats.perfectRounds}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'perfect-rounds')}
          />
          <StatRow
            label="Best pace"
            value={
              state.stats.gaps.length > 0 && bestOf(state.stats.gaps) !== null
                ? `${Math.round(bestOf(state.stats.gaps) as number)} ms / number`
                : '—'
            }
            testID={testId(GAME_ID, 'best-gap')}
          />
          <StatRow
            label="Mean pace"
            value={
              meanOf(state.stats.gaps) !== null
                ? `${Math.round(meanOf(state.stats.gaps) as number)} ms / number`
                : '—'
            }
            testID={testId(GAME_ID, 'mean-gap')}
          />
          <StatRow label="XP" value={String(state.authoritativeXp ?? state.xp)} testID={testId(GAME_ID, 'xp')} />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  cue: {
    minWidth: 104,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
  },
  cueEmpty: {
    backgroundColor: 'transparent',
  },
  cueBadge: {
    minWidth: 28,
    minHeight: 28,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
