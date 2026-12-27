import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { isDevBuild, liveAudioHaptics, systemClock, testId } from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { GameButton, StatRow } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameSession,
} from '@/components/game-host';

import { NumberLine } from './components/number-line';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import {
  numberLineParamsFromProfile,
  sessionChallengeRating,
} from './difficulty';
import { gameDefinition } from './game-definition';
import {
  createNumberLineQaForceStateHooks,
  createNumberLineTutorialLifecycle,
} from './hooks';
import { numberLineGameReducer } from './reducer';
import { normalizeNumberLineResult } from './scoring';
import {
  buildNumberLineRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistNumberLineSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialNumberLineState } from './types';
import { SCORING_VERSION } from './versions';

const TIMER_TICK_MS = 250;

export interface NumberLineScreenProps {
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  persistSession?: SessionPersistence;
  xpHook?: XpRatingHook;
  numberLineWidth?: number;
}

export default function NumberLineScreen(props: NumberLineScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
    numberLineWidth,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    numberLineGameReducer,
    undefined,
    createInitialNumberLineState,
  );

  const stateRef = useRef(state);
  const roundKey = `${state.sessionId ?? 'idle'}:${state.roundIndex}`;

  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'estimating' || current.phase === 'feedback') && !current.paused;
    },
    onPause: () => dispatch({ type: 'pause' }),
  });

  const tutorial = useMemo(() => createNumberLineTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createNumberLineQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? numberLineParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 10;
  const inSession = state.phase === 'estimating' || state.phase === 'feedback';
  const isLastRound = state.roundIndex + 1 >= rounds;

  useGameInterval(
    state.phase === 'estimating' && !state.paused && state.roundBudgetMs > 0,
    () => dispatch({ type: 'round-tick', atActiveMs: session.elapsedMs() }),
    TIMER_TICK_MS,
  );

  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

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
    const resolvedParams = numberLineParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, state.tolerancePct);

    const raw = buildNumberLineRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      finalTolerancePct: state.tolerancePct,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeNumberLineResult(raw, context);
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
    void persistNumberLineSession(record, persistSession).then((outcome) => {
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
    state.tolerancePct,
    state.difficulty,
    session,
    xpHook,
    persistSession,
  ]);

  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatch({ type: 'resume' });
    }
  }, [session, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleEstimate = useCallback(
    (value: number) => {
      const current = stateRef.current;
      if (
        current.phase !== 'estimating' || current.paused || current.round === null ||
        `${current.sessionId ?? 'idle'}:${current.roundIndex}` !== roundKey
      ) {
        return;
      }
      const action = { type: 'estimate' as const, value, atActiveMs: session.elapsedMs() };
      const next = numberLineGameReducer(current, action);
      stateRef.current = next;
      if (next.phase === 'feedback' && next.outcome !== 'timeout') liveAudioHaptics.feedback('tap');
      dispatch(action);
    },
    [roundKey, session, dispatch],
  );

  useEffect(() => {
    if (state.phase !== 'feedback' || state.outcome === null) {
      return;
    }
    if (state.outcome === 'hit') {
      liveAudioHaptics.feedback('correct');
    } else {
      liveAudioHaptics.feedback('wrong');
    }
  }, [state.phase, state.outcome]);

  const handleNext = useCallback(() => {
    dispatch({ type: 'next-round', startActiveMs: session.elapsedMs() });
  }, [session, dispatch]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, dispatch]);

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

  const theme = useTheme();
  const round = state.round;
  const secondsLeft =
    state.phase === 'estimating'
      ? Math.max(0, Math.ceil((state.roundBudgetMs - state.roundElapsedMs) / 1000))
      : 0;
  const verdict =
    state.outcome === 'hit'
      ? {
          title: 'Hit!',
          icon: 'check' as const,
          soft: theme.successSoft,
          edge: theme.success,
          badge: theme.success,
          glyphColor: theme.successOn,
          text: 'successText' as const,
          headline: 'round-hit',
        }
      : state.outcome === 'miss'
        ? {
            title: 'Too far off',
            icon: 'close' as const,
            soft: theme.dangerSoft,
            edge: theme.danger,
            badge: theme.danger,
            glyphColor: theme.dangerOn,
            text: 'dangerText' as const,
            headline: 'round-miss',
          }
        : {
            title: "Time's up",
            icon: 'time' as const,
            soft: theme.warningSoft,
            edge: theme.warning,
            badge: theme.warning,
            glyphColor: theme.warningOn,
            text: 'warningText' as const,
            headline: 'round-timeout',
          };

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={inSession ? 'session' : state.phase === 'results' ? 'results' : 'intro'}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      header={
        <ThemedText type="subtitle" testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial
          onComplete={completeTutorial}
          onSkip={isDevBuild() ? skipTutorial : undefined}
          numberLineWidth={numberLineWidth}
        />
      }>
      {inSession && round !== null ? (
        <>
          {state.phase === 'estimating' ? (
            <>
              <ThemedText
                type="bodyLarge"
                themeColor="text"
                testID={testId(GAME_ID, 'prompt')}>
                Where does this number belong?
              </ThemedText>
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                testID={testId(GAME_ID, 'round-time')}>
                {secondsLeft}s left
              </ThemedText>
              <NumberLine
                key={roundKey}
                lineMin={round.lineMin}
                lineMax={round.lineMax}
                target={round.target}
                onEstimate={handleEstimate}
                disabled={state.paused}
                width={numberLineWidth}
                showTicks={state.difficulty !== 'hard' && state.difficulty !== 'expert'}
              />
            </>
          ) : null}

          {state.phase === 'feedback' ? (
            <View
              style={[styles.feedbackCard, { backgroundColor: verdict.soft, borderColor: verdict.edge }]}
              testID={testId(GAME_ID, 'round-result')}>
              <View
                style={[styles.badge, { backgroundColor: verdict.badge }]}
                importantForAccessibility="no-hide-descendants">
                <AppIcon name={verdict.icon} size={24} color={verdict.glyphColor} testID={`status-icon-${verdict.icon}`} />
              </View>
              <ThemedText
                type="headline"
                themeColor={verdict.text}
                testID={testId(GAME_ID, verdict.headline)}>
                {verdict.title}
              </ThemedText>
              <ThemedText type="bodyLarge" themeColor="text" testID={testId(GAME_ID, 'prompt')}>
                Compare your estimate with the correct position.
              </ThemedText>
              <NumberLine
                lineMin={round.lineMin}
                lineMax={round.lineMax}
                target={round.target}
                onEstimate={handleEstimate}
                disabled
                estimate={state.estimateValue}
                outcome={state.outcome}
                width={numberLineWidth}
                showTicks={state.difficulty !== 'hard' && state.difficulty !== 'expert'}
                tolerancePct={state.tolerancePct}
              />
              <ThemedText type="bodyLarge" themeColor="text" testID={testId(GAME_ID, 'reveal')}>
                The target was {round.target}.
                {state.estimateValue !== null ? ` You estimated ${state.estimateValue}.` : ''}
              </ThemedText>
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                onPress={handleNext}
              />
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
          persistState={state.persistState}
          lastError={state.lastError}
          forced={state.forced}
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
            label="Hits"
            value={`${state.stats.roundsHit}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'hits')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Best closeness"
            value={`${Math.round(state.stats.bestCloseness * 100)}%`}
            testID={testId(GAME_ID, 'best-closeness')}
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
  feedbackCard: {
    gap: Spacing.three,
    alignItems: 'center',
    borderRadius: Radii.large,
    borderWidth: 2,
    padding: Spacing.four,
  },
  badge: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
