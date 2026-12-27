import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import {
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { StatRow } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { GameButton } from './components/button';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import { ValueGrid } from './components/value-grid';
import {
  sessionChallengeRating,
  valueOrderingParamsFromProfile,
} from './difficulty';
import { gameDefinition } from './game-definition';
import {
  createValueOrderingQaForceStateHooks,
  createValueOrderingTutorialLifecycle,
} from './hooks';
import { valueOrderingGameReducer } from './reducer';
import { normalizeValueOrderingResult } from './scoring';
import {
  buildSessionRecord,
  buildValueOrderingRawResult,
  dbSessionPersister,
  persistValueOrderingSession,
} from './session';
import type { SessionPersistence } from './session';
import { SCORING_VERSION } from './versions';
import { ownsContinuation, GAME_ID, createInitialValueOrderingState } from './types';
import type { ValueOrderingAction, ValueTile } from './types';

const TIMER_TICK_MS = 250;

export function sortedTilesOf(round: { readonly tiles: readonly ValueTile[] }): ValueTile[] {
  return [...round.tiles].sort((a, b) => a.value - b.value);
}

export function submittedTilesOf(
  round: { readonly tiles: readonly ValueTile[] },
  tappedIds: readonly string[],
  mistakeTileId: string | null,
): ValueTile[] {
  const submitted: ValueTile[] = [];
  for (const id of tappedIds) {
    const tile = round.tiles.find((candidate) => candidate.id === id);
    if (tile !== undefined) {
      submitted.push(tile);
    }
  }
  if (mistakeTileId !== null && !submitted.some((tile) => tile.id === mistakeTileId)) {
    const mistake = round.tiles.find((tile) => tile.id === mistakeTileId);
    if (mistake !== undefined) {
      submitted.push(mistake);
    }
  }
  return submitted;
}

export interface ValueOrderingScreenProps {
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  persistSession?: SessionPersistence;
  xpHook?: XpRatingHook;
}

export default function ValueOrderingScreen(props: ValueOrderingScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    valueOrderingGameReducer,
    undefined,
    createInitialValueOrderingState,
  );

  const stateRef = useRef(state);
  const deliveredPresses = useRef(new WeakSet<object>());
  const claimPress = useCallback((event?: GestureResponderEvent) => {
    const payload = event?.nativeEvent;
    if (payload == null) return true;
    if (deliveredPresses.current.has(payload)) return false;
    deliveredPresses.current.add(payload);
    return true;
  }, []);
  const dispatchContinuation = useCallback((action: ValueOrderingAction) => {
    stateRef.current = valueOrderingGameReducer(stateRef.current, action);
    dispatch(action);
  }, [dispatch]);

  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'ordering' || current.phase === 'feedback') &&
        !current.paused
      );
    },
    onPause: () => dispatchContinuation({ type: 'pause' }),
  });

  const { status: readStatus, isCurrentSession, elapsedMs: readElapsedMs } = session;
  const renderedContinuation = useMemo(() => ({
    sessionId: state.sessionId, roundIndex: state.roundIndex,
    phase: state.phase, epoch: state.continuationEpoch,
  }), [state.sessionId, state.roundIndex, state.phase, state.continuationEpoch]);
  const ownsRenderedInput = useCallback(() =>
    readStatus() === 'active' && isCurrentSession(renderedContinuation.sessionId) &&
    ownsContinuation(stateRef.current, renderedContinuation), [renderedContinuation, readStatus, isCurrentSession]);
  const handleContinue = () => {
    if (session.status() !== 'active' || !session.isCurrentSession(renderedContinuation.sessionId)) {
      return;
    }
    const current = stateRef.current;
    const action: ValueOrderingAction = {
      type: 'next-round', stamp: renderedContinuation, startActiveMs: session.elapsedMs(),
    };
    const next = valueOrderingGameReducer(current, action);
    if (next === current) return;
    stateRef.current = next;
    dispatch(action);
  };

  const tutorial = useMemo(
    () => createValueOrderingTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const qaHooks = useMemo(() => createValueOrderingQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? valueOrderingParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 10;
  const inSession = state.phase === 'ordering' || state.phase === 'feedback';
  const isLastRound = state.roundIndex + 1 >= rounds;

  useEffect(() => {
    if (state.phase !== 'ordering' || state.paused || state.tutorialOpen || state.roundBudgetMs <= 0) return;
    let cancelled = false;
    let deadline: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (!cancelled && ownsRenderedInput())
        dispatchContinuation({ type: 'round-tick', atActiveMs: readElapsedMs() });
    };
    const expire = () => {
      if (cancelled || !ownsRenderedInput()) return;
      const current = stateRef.current;
      const remaining = current.roundBudgetMs - (readElapsedMs() - current.roundStartActiveMs);
      if (remaining > 0) {
        deadline = setTimeout(expire, Math.max(1, Math.ceil(remaining)));
        return;
      }
      tick();
    };
    const timer = setInterval(tick, TIMER_TICK_MS);
    const remaining = state.roundBudgetMs - (readElapsedMs() - state.roundStartActiveMs);
    deadline = setTimeout(expire, Math.max(0, Math.ceil(remaining)));
    return () => { cancelled = true; clearInterval(timer); clearTimeout(deadline); };
  }, [state.phase, state.paused, state.tutorialOpen, state.roundBudgetMs,
    state.roundStartActiveMs, ownsRenderedInput, readElapsedMs, dispatchContinuation]);

  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatchContinuation({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatchContinuation]);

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
    const resolvedParams = valueOrderingParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, state.tiles);

    const raw = buildValueOrderingRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      finalTiles: state.tiles,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeValueOrderingResult(raw, context);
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
    void persistValueOrderingSession(record, persistSession).then((outcome) => {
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
    state.tiles,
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
      dispatchContinuation({ type: 'resume' });
    }
  }, [session, dispatchContinuation]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTapTile = useCallback(
    (tileId: string, event?: GestureResponderEvent) => {
      if (!ownsRenderedInput() || !claimPress(event)) return;
      const current = stateRef.current;
      if (current.phase !== 'ordering' || current.paused || current.round === null) {
        return;
      }
      const action: ValueOrderingAction = { type: 'tap-tile', tileId, atActiveMs: session.elapsedMs() };
      const next = valueOrderingGameReducer(current, action);
      if (next === current) return;
      stateRef.current = next;
      dispatch(action);
      if (next.outcome !== 'timeout') liveAudioHaptics.feedback('tap');
    },
    [session, dispatch, ownsRenderedInput, claimPress],
  );

  useEffect(() => {
    if (state.phase !== 'feedback' || state.outcome === null) {
      return;
    }
    if (state.outcome === 'perfect') {
      liveAudioHaptics.feedback('correct');
    } else {
      liveAudioHaptics.feedback('wrong');
    }
  }, [state.phase, state.outcome]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.sessionId !== renderedContinuation.sessionId || current.phase !== renderedContinuation.phase ||
        current.roundIndex !== renderedContinuation.roundIndex ||
        current.continuationEpoch !== renderedContinuation.epoch) return;
    if ((current.phase !== 'intro' && current.phase !== 'results') || current.tutorialOpen ||
        session.status() === 'active' || session.status() === 'paused' || session.status() === 'abandoned') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatchContinuation({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, dispatchContinuation, renderedContinuation]);

  const handleRestart = handleStart;

  const openTutorial = useCallback(() => {
    if (stateRef.current.phase !== 'intro') return;
    tutorial.requestReplay(GAME_ID);
    dispatchContinuation({ type: 'tutorial-open' });
  }, [tutorial, dispatchContinuation]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatchContinuation({ type: 'tutorial-close' });
  }, [tutorial, dispatchContinuation]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID);
    dispatchContinuation({ type: 'tutorial-close' });
  }, [tutorial, dispatchContinuation]);

  const theme = useTheme();
  const round = state.round;
  const secondsLeft =
    state.phase === 'ordering'
      ? Math.max(0, Math.ceil((state.roundBudgetMs - state.roundElapsedMs) / 1000))
      : 0;
  const remainingTiles =
    round !== null ? round.tiles.length - state.tappedIds.length : 0;
  const verdict =
    state.outcome === 'perfect'
      ? {
          title: 'Perfect order!',
          icon: 'check' as const,
          soft: theme.successSoft,
          edge: theme.success,
          badge: theme.success,
          glyphColor: theme.successOn,
          text: 'successText' as const,
          headline: 'round-perfect',
        }
      : state.outcome === 'mistake'
        ? {
            title: 'Wrong tile',
            icon: 'close' as const,
            soft: theme.dangerSoft,
            edge: theme.danger,
            badge: theme.danger,
            glyphColor: theme.dangerOn,
            text: 'dangerText' as const,
            headline: 'round-mistake',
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
  const submittedTiles = round !== null ? submittedTilesOf(round, state.tappedIds, state.mistakeTileId) : [];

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
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      header={
        <ThemedText
          type="subtitle"
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession && round !== null ? (
        <>
          {state.phase === 'ordering' ? (
            <>
              <ThemedText
                type="bodyLarge"
                themeColor="text"
                testID={testId(GAME_ID, 'prompt')}>
                Tap from smallest to largest
              </ThemedText>
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                testID={testId(GAME_ID, 'round-time')}>
                {secondsLeft}s left · {remainingTiles} to go
              </ThemedText>
              <ValueGrid
                round={round}
                tappedIds={state.tappedIds}
                disabled={state.paused}
                onTapTile={handleTapTile}
              />
            </>
          ) : null}

          {state.phase === 'feedback' ? (
            <>
              <ThemedText type="bodyLarge" themeColor="text" testID={testId(GAME_ID, 'prompt')}>
                Tap from smallest to largest
              </ThemedText>
              <ValueGrid
                round={round}
                tappedIds={state.tappedIds}
                disabled
                onTapTile={handleTapTile}
                outcome={state.outcome}
                mistakeTileId={state.mistakeTileId}
              />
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
                <ThemedText type="bodyLarge" themeColor="text" testID={testId(GAME_ID, 'reveal')}>
                  Correct order:{' '}
                  {sortedTilesOf(round)
                    .map((tile) => tile.display)
                    .join('  <  ')}
                </ThemedText>
                <ThemedText type="bodyLarge" themeColor="text" testID={testId(GAME_ID, 'submitted-order')}>
                  {submittedTiles.length > 0
                    ? `Your order: ${submittedTiles.map((tile) => tile.display).join('  <  ')}`
                    : 'Your order: no tiles placed yet.'}
                </ThemedText>
                {state.mistakeTileId !== null ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    You tapped{' '}
                    {round.tiles.find((tile) => tile.id === state.mistakeTileId)?.display ?? '?'}{' '}
                    too early.
                  </ThemedText>
                ) : null}
                <GameButton
                  testID={testId(GAME_ID, 'next-round')}
                  label={isLastRound ? 'See results' : 'Next round'}
                  onPress={handleContinue}
                />
              </View>
            </>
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
            label="Perfect rounds"
            value={`${state.stats.roundsHit}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'hits')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Best speed"
            value={`${Math.round(state.stats.bestSpeedFactor * 100)}%`}
            testID={testId(GAME_ID, 'best-speed')}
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
