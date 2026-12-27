import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import {
  assertDevOnly,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { GameButton, StatRow } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';
import { useSafeBack } from '@/components/ui';

import { describeConjunctionItem } from './components/conjunction-glyph';
import { ConjunctionGlyph } from './components/conjunction-glyph-view';
import { TileGrid } from './components/grid';
import type { TileVisualState } from './components/tile';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import {
  DISTRACTOR_PENALTY_MS,
  sessionChallengeRating,
  visualSearchParamsFromProfile,
} from './difficulty';
import { gameDefinition } from './game-definition';
import { createVisualSearchTutorialLifecycle } from './hooks';
import { visualSearchGameReducer } from './reducer';
import { normalizeVisualSearchResult } from './scoring';
import {
  buildSessionRecord,
  buildVisualSearchRawResult,
  dbSessionPersister,
  persistVisualSearchSession,
} from './session';
import type { SessionPersistence } from './session';
import { continuationStamp, ownsContinuation, GAME_ID, createInitialVisualSearchState } from './types';
import type { VisualSearchAction, ResultContinuationStamp } from './types';
import { SCORING_VERSION } from './versions';

export interface VisualSearchScreenProps {
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  persistSession?: SessionPersistence;
  xpHook?: XpRatingHook;
}

const TICK_MS = 100;

export const AUTO_ADVANCE_MS = 350;

export default function VisualSearchScreen(props: VisualSearchScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const theme = useTheme();
  const [state, reactDispatch] = useReducer(
    visualSearchGameReducer,
    undefined,
    createInitialVisualSearchState,
  );

  const stateRef = useRef(state);
  const deliveredPresses = useRef(new WeakSet<object>());
  const dispatch = useCallback((action: VisualSearchAction) => {
    const current = stateRef.current;
    const next = visualSearchGameReducer(current, action);
    if (next === current) return null;
    stateRef.current = next;
    reactDispatch(action);
    return next;
  }, []);
  const dispatchContinuation = dispatch;
  useLayoutEffect(() => { stateRef.current = state; });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'playing' || current.phase === 'roundResult') && !current.paused;
    },
    onPause: () => dispatchContinuation({ type: 'pause', nowMs: clock.now() }),
  });

  const renderedContinuation = continuationStamp(state);
  const handleContinue = () => {
    if (session.status() !== 'active' || !session.isCurrentSession(renderedContinuation.sessionId)) {
      return;
    }
    const current = stateRef.current;
    if (!ownsContinuation(current, renderedContinuation) || current.phase !== 'roundResult') return;
    dispatch({ type: 'tick', nowMs: clock.now(), stamp: renderedContinuation });
    dispatch({ type: 'next-round', stamp: renderedContinuation });
  };

  const tutorial = useMemo(
    () => createVisualSearchTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const forceWin = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-win' }); }, [dispatch]);
  const forceLose = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-lose' }); }, [dispatch]);

  const params = state.profile !== null ? visualSearchParamsFromProfile(state.profile) : null;
  const gridSize = state.gridSize;
  const rounds = params?.rounds ?? 12;
  const inSession = state.phase === 'playing' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;
  const remainingMs = Math.max(0, state.roundDeadlineMs - state.nowMs);

  const renderedCue = useMemo<ResultContinuationStamp>(() => ({ sessionId: state.sessionId, roundIndex: state.roundIndex,
    phase: state.phase, epoch: state.continuationEpoch }), [state.sessionId, state.roundIndex, state.phase, state.continuationEpoch]);
  const readStatus = session.status;

  useLayoutEffect(() => {
    if (state.phase !== 'playing' || state.paused || state.tutorialOpen || state.roundPresentedAtMs !== null || readStatus() !== 'active') return;
    dispatch({ type: 'round-presented', nowMs: clock.now(), stamp: renderedCue });
  }, [state.phase, state.paused, state.tutorialOpen, state.roundPresentedAtMs, renderedCue, readStatus, clock, dispatch]);

  useEffect(() => {
    if (state.phase !== 'playing' || state.paused || state.tutorialOpen || state.roundPresentedAtMs === null) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (!cancelled && readStatus() === 'active') dispatch({ type: 'tick', nowMs: clock.now(), stamp: renderedCue });
    }, TICK_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [state.phase, state.paused, state.tutorialOpen, state.roundPresentedAtMs, renderedCue, clock, readStatus, dispatch]);

  useEffect(() => {
    if (
      state.phase !== 'roundResult' ||
      state.roundOutcome !== 'passed' ||
      state.paused ||
      state.tutorialOpen
    ) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || readStatus() !== 'active') return;
      const current = stateRef.current;
      if (!ownsContinuation(current, renderedCue) || current.phase !== 'roundResult') return;
      dispatch({ type: 'tick', nowMs: clock.now(), stamp: renderedCue });
      dispatch({ type: 'next-round', stamp: renderedCue });
    }, AUTO_ADVANCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state.phase, state.roundOutcome, state.paused, state.tutorialOpen, renderedCue, readStatus, clock, dispatch]);

  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatch]);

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
    const resolvedParams = visualSearchParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, state.windowMs);

    const raw = buildVisualSearchRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeVisualSearchResult(raw, context);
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
    void persistVisualSearchSession(record, persistSession).then((outcome) => {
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
    if (session.resumeIfPaused()) {
      dispatchContinuation({ type: 'resume', nowMs: clock.now() });
    }
  }, [clock, session, dispatchContinuation]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTapTile = useCallback((index: number, event?: GestureResponderEvent) => {
    const current = stateRef.current;
    if (readStatus() !== 'active' || current.phase !== 'playing' || current.roundPresentedAtMs === null || !ownsContinuation(current, renderedCue)) return;
    const nativePress = event?.nativeEvent;
    if (nativePress != null) {
      if (deliveredPresses.current.has(nativePress)) return;
      deliveredPresses.current.add(nativePress);
    }
    const next = dispatch({ type: 'tap-tile', index, nowMs: clock.now(), stamp: renderedCue });
    if (next === null || next.phase !== 'roundResult') return;
    if (next.roundOutcome === 'passed') {
      liveAudioHaptics.playSfx('visual-search-hit'); liveAudioHaptics.haptic('light');
    } else if (next.failReason === 'distractor') {
      liveAudioHaptics.playSfx('visual-search-miss'); liveAudioHaptics.haptic('warning');
    }
  }, [renderedCue, readStatus, clock, dispatch]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.sessionId !== renderedCue.sessionId || current.phase !== renderedCue.phase ||
        current.roundIndex !== renderedCue.roundIndex || current.continuationEpoch !== renderedCue.epoch) return;
    if ((current.phase !== 'intro' && current.phase !== 'results') || current.paused || current.tutorialOpen) return;
    const status = session.status();
    if (status !== null && status !== 'completed' && status !== 'abandoned') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
      nowMs: clock.now(),
    });
  }, [clock, session, sessionSeed, dispatch, renderedCue]);

  const handleRestart = handleStart;

  const openTutorial = useCallback(() => {
    if (stateRef.current.phase !== 'intro') return;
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

  const visualFor = useCallback(
    (index: number): TileVisualState => {
      if (state.phase === 'playing') {
        return 'idle';
      }
      if (state.phase === 'roundResult') {
        if (state.roundOutcome === 'passed') {
          return index === state.targetIndex ? 'selected' : 'idle';
        }
        return index === state.targetIndex
          ? 'reveal'
          : index === state.lastTapIndex
            ? 'error'
            : 'idle';
      }
      return 'idle';
    },
    [state.phase, state.targetIndex, state.roundOutcome, state.lastTapIndex],
  );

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
      score={String(Math.round(state.stats.score))}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={forceWin} onForceLose={forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'playing' ? (
            <>
              <View style={styles.statusRow}>
                {state.roundMode === 'anomaly' && state.anomalyDeviation !== null ? (
                  <View
                    style={[
                      styles.cueCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                    testID={testId(GAME_ID, 'target-cue')}
                    accessibilityLabel="Odd one out round: find the glyph that differs from the others">
                    <ThemedText
                      type="bodyLarge"
                      themeColor="text"
                      testID={testId(GAME_ID, 'play-status')}>
                      Find the odd glyph
                    </ThemedText>
                  </View>
                ) : state.targetItem !== null ? (
                  <View
                    style={[
                      styles.cueCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                    testID={testId(GAME_ID, 'target-cue')}
                    accessibilityLabel={`Target: ${describeConjunctionItem(state.targetItem)}`}>
                    <ConjunctionGlyph item={state.targetItem} size={26} />
                    <ThemedText
                      type="bodyLarge"
                      themeColor="text"
                      testID={testId(GAME_ID, 'play-status')}>
                      {describeConjunctionItem(state.targetItem)}
                    </ThemedText>
                  </View>
                ) : (
                  <ThemedText
                    type="bodyLarge"
                    themeColor="text"
                    testID={testId(GAME_ID, 'play-status')}>
                    Find the match
                  </ThemedText>
                )}
                <ThemedText
                  type="bodyLarge"
                  themeColor="warningText"
                  testID={testId(GAME_ID, 'countdown')}>
                  {Math.ceil(remainingMs / 1000)}s left
                </ThemedText>
              </View>
              <TileGrid
                gridSize={gridSize}
                items={state.items}
                anomalyDeviation={state.anomalyDeviation}
                targetIndex={state.targetIndex}
                testID={testId(GAME_ID, 'grid')}
                visualFor={visualFor}
                onPressTile={handleTapTile}
              />
            </>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              <ThemedText
                type="headline"
                themeColor={state.roundOutcome === 'passed' ? 'successText' : 'dangerText'}
                testID={testId(
                  GAME_ID,
                  state.roundOutcome === 'passed' ? 'round-passed' : 'round-failed',
                )}>
                {state.roundOutcome === 'passed' ? 'Found it!' : 'Round failed'}
              </ThemedText>
              <ThemedText
                type="small"
                themeColor="textSecondary"
                testID={testId(GAME_ID, 'fail-reason')}>
                {state.roundOutcome === 'passed'
                  ? `Found it in ${Math.round(state.lastResponseMs)}ms — +${state.lastRoundPoints} pts`
                  : state.failReason === 'timeout'
                    ? `Time's up — the match was tile ${state.targetIndex + 1}`
                    : `Wrong tile — ${DISTRACTOR_PENALTY_MS / 1000}s time penalty`}
              </ThemedText>
              <TileGrid
                gridSize={gridSize}
                items={state.items}
                anomalyDeviation={state.anomalyDeviation}
                targetIndex={state.targetIndex}
                testID={testId(GAME_ID, 'round-result-grid')}
                visualFor={visualFor}
                disabled
                onPressTile={handleTapTile}
              />
              {state.roundOutcome !== 'passed' ? (
                <GameButton
                  testID={testId(GAME_ID, 'next-round')}
                  label={isLastRound ? 'See results' : 'Next round'}
                  onPress={handleContinue}
                />
              ) : null}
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
          <StatRow
            label="Score"
            value={String(Math.round(state.stats.score))}
            testID={testId(GAME_ID, 'score')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.roundsPlayed > 0
                ? state.stats.roundsPassed / state.stats.roundsPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Rounds passed"
            value={`${state.stats.roundsPassed}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-passed')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Avg response"
            value={`${
              state.stats.roundsPassed > 0
                ? Math.round(state.stats.sumResponseMs / state.stats.roundsPassed)
                : 0
            }ms`}
            testID={testId(GAME_ID, 'avg-response')}
          />
          <StatRow
            label="Fastest response"
            value={state.stats.fastestResponseMs > 0 ? `${Math.round(state.stats.fastestResponseMs)}ms` : '—'}
            testID={testId(GAME_ID, 'fastest-response')}
          />
          <StatRow
            label="XP"
            value={String(state.authoritativeXp ?? state.xp)}
            testID={testId(GAME_ID, 'xp')}
          />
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
  cueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.oneHalf,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
  },
});
