/**
 * MemoryScreen — flagship Memory game (Path, Reverse, Blind, and Timed modes).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1; upgraded in 084):
 * shared session lifecycle, auto-pause, tutorial/QA gating, intro/pause/results
 * chrome and the Android back-guard live in `@/components/game-host`; this
 * module owns the reducer wiring, committed-onset recall timing, reveal/timed
 * pacing, constellation trail rendering, and scoring/persistence.
 *
 * Pause semantics: pausing freezes the lifecycle timer and cancels reveal and
 * timed-recall pacing; resuming re-schedules from the frozen remainder. The
 * board is covered by the opaque shared `PauseOverlay` while paused.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { isDevBuild, liveAudioHaptics, systemClock, testId } from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { StatRow } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameInterval,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { GameButton } from './components/button';
import { TileGrid } from './components/grid';
import type { TileVisualState } from './components/tile';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import {
  confirmsEachTapForMode,
  memoryParamsFromProfile,
  sessionChallengeRating,
} from './difficulty';
import { gameDefinition } from './game-definition';
import { expectedSequenceForMode } from './generator';
import { createMemoryQaForceStateHooks, createMemoryTutorialLifecycle } from './hooks';
import { memoryGameReducer } from './reducer';
import { normalizeMemoryResult } from './scoring';
import {
  buildMemoryRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistMemorySession,
} from './session';
import type { SessionPersistence } from './session';
import {
  GAME_ID,
  createInitialMemoryState,
  isCurrentWindow,
  revealStamp,
  windowStamp,
} from './types';
import type { MemoryRoundMode, MemorySessionMode } from './types';
import { SCORING_VERSION } from './versions';

const MODE_LABELS: Readonly<Record<MemoryRoundMode, string>> = {
  path: 'Path',
  reverse: 'Reverse',
  blind: 'Blind',
  timed: 'Timed',
};

const INPUT_PROMPTS: Readonly<Record<MemoryRoundMode, string>> = {
  path: 'Now repeat it',
  reverse: 'Tap back in reverse',
  blind: 'Repeat without hints',
  timed: 'Repeat before time runs out',
};

export interface MemoryScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Optional initial session mode (`mixed` by default). */
  initialMode?: MemorySessionMode;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the shared pipeline-backed hook. */
  xpHook?: XpRatingHook;
}

export default function MemoryScreen(props: MemoryScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    initialMode = 'mixed',
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const theme = useTheme();
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    memoryGameReducer,
    initialMode,
    (mode) => ({ ...createInitialMemoryState(), sessionMode: mode }),
  );
  const [, setTimerTick] = useState(0);

  const stateRef = useRef(state);
  const deliveredPresses = useRef(new WeakSet<object>());
  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const applyGameplayAction = useCallback((action: Parameters<typeof memoryGameReducer>[1]) => {
    const current = stateRef.current;
    const next = memoryGameReducer(current, action);
    // Claim accepted input before React commits, so rapid distinct presses
    // read the next known slot and duplicate delivery cannot double score.
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);
  const renderedWindow = useMemo(() => windowStamp(state), [state]);
  const renderedReveal = useMemo(() => revealStamp(state), [state]);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'reveal' ||
          current.phase === 'input' ||
          current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => applyGameplayAction({ type: 'pause', nowMs: clock.now() }),
  });

  const tutorial = useMemo(() => createMemoryTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createMemoryQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? memoryParamsFromProfile(state.profile) : null;
  const gridSize = params?.gridSize ?? 9;
  const rounds = params?.rounds ?? 5;
  const inSession =
    state.phase === 'reveal' || state.phase === 'input' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  const expectedSequence = useMemo(
    () => expectedSequenceForMode(state.sequence, state.roundMode),
    [state.sequence, state.roundMode],
  );

  // Committed-onset stamp for the recall (`input`) phase: fires synchronously
  // after React commits the input board so timed-recall budgets never charge
  // the player for render/layout latency.
  useLayoutEffect(() => {
    if (state.phase === 'input' && !state.paused && state.recallOnsetMs === null) {
      applyGameplayAction({
        type: 'commit-recall-onset',
        nowMs: clock.now(),
        stamp: renderedWindow,
      });
    }
  }, [state.phase, state.paused, state.recallOnsetMs, clock, renderedWindow, applyGameplayAction]);

  // Wakeups follow the same absolute exposure deadline that the reducer
  // checks. A queued or cancelled timer cannot advance a new tile early.
  const revealRemainingMs = Math.ceil(Math.max(0, state.revealDeadlineMs - clock.now()));
  useGameDeadlineTimeout(
    state.phase === 'reveal' && !state.paused,
    () => applyGameplayAction({ type: 'reveal-tick', nowMs: clock.now(), stamp: renderedReveal }),
    revealRemainingMs,
    clock,
    `reveal:${state.sessionId}:${state.roundIndex}:${state.revealedIndex}:${state.revealDeadlineMs}:${revealRemainingMs}`,
  );

  // Timed recall countdown: pause-safe absolute deadline armed on committed onset.
  const timedRecallActive =
    state.phase === 'input' &&
    !state.paused &&
    state.roundMode === 'timed' &&
    state.recallOnsetMs !== null;
  const recallRemainingMs = timedRecallActive
    ? Math.ceil(Math.max(0, state.recallDeadlineMs - clock.now()))
    : state.recallRemainingMs;
  useGameDeadlineTimeout(
    timedRecallActive,
    () => applyGameplayAction({ type: 'recall-timeout', nowMs: clock.now(), stamp: renderedWindow }),
    recallRemainingMs,
    clock,
    `recall:${state.sessionId}:${state.roundIndex}:${state.inputEpoch}:${state.recallDeadlineMs}`,
  );
  useGameInterval(timedRecallActive, () => setTimerTick((tick) => tick + 1), 100);

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline (raw → normalized → XP hook), and persist atomically.
  // `claimFinalize()` guards against double submission (once per session).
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
    const resolvedParams = memoryParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, state.length);

    const raw = buildMemoryRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      sessionMode: state.sessionMode,
      modesPlayed: state.modesPlayed,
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
    const normalized = normalizeMemoryResult(raw, context);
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
      // Rating pipeline reads the final computed challenge from the record
      // difficulty, not the SDK baseline profile (006r adaptive contract).
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: 'persistence-started' });
    void persistMemorySession(record, persistSession).then((outcome) => {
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
    state.length,
    state.difficulty,
    state.sessionMode,
    state.modesPlayed,
    session,
    xpHook,
    persistSession,
  ]);

  // ---- Session controls.
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      applyGameplayAction({ type: 'resume', nowMs: clock.now() });
    }
  }, [session, clock, applyGameplayAction]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTapTile = useCallback(
    (index: number, event: GestureResponderEvent) => {
      const current = stateRef.current;
      if (current.phase !== 'input' || current.paused || session.status() !== 'active' ||
          !isCurrentWindow(current, renderedWindow)) {
        return;
      }
      // Native payload identity, rather than elapsed time or tile identity,
      // separates duplicate delivery from a genuinely new physical press.
      const nativePress = event?.nativeEvent;
      if (nativePress == null || deliveredPresses.current.has(nativePress)) return;
      deliveredPresses.current.add(nativePress);
      const next = applyGameplayAction({
        type: 'tap-tile',
        index,
        stamp: { ...renderedWindow, inputIndex: current.inputIndex },
      });
      if (next === null) return;
      if (next.stats.correctTaps > current.stats.correctTaps) {
        liveAudioHaptics.playSfx('memory-tile-correct');
        liveAudioHaptics.haptic('light');
      } else {
        liveAudioHaptics.playSfx('memory-tile-wrong');
        liveAudioHaptics.haptic('warning');
      }
    },
    [applyGameplayAction, renderedWindow, session],
  );

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    if (session.status() === 'active') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    applyGameplayAction({
      type: 'start-session',
      nowMs: clock.now(),
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, clock, applyGameplayAction]);

  const handleRestart = handleStart;

  // ---- Tutorial controls.
  const openTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID); // dev-only (assertDevOnly inside)
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  // ---- Tile visuals (see TileVisualState). Stable across per-round renders so
  // the memoized grid skips tiles whose visual state is unchanged.
  const visualFor = useCallback(
    (index: number): TileVisualState => {
      if (state.phase === 'reveal') {
        if (index === state.sequence[state.revealedIndex]) {
          return 'revealed';
        }
        if (state.sequence.slice(0, state.revealedIndex).includes(index)) {
          return 'trail';
        }
        return 'idle';
      }
      if (state.phase === 'input') {
        if (!confirmsEachTapForMode(state.roundMode)) {
          return 'idle';
        }
        if (expectedSequence.slice(0, state.inputIndex).includes(index)) {
          return 'selected';
        }
        return 'idle';
      }
      if (state.phase === 'roundResult') {
        const failedTap = state.roundOutcome === 'failed' && !state.timedOut;
        if (failedTap && state.taps[state.taps.length - 1] === index) {
          return 'error';
        }
        const matchedCount = failedTap ? Math.max(0, state.inputIndex - 1) : state.inputIndex;
        if (expectedSequence.slice(0, matchedCount).includes(index)) {
          return 'selected';
        }
      }
      return 'idle';
    },
    [
      state.phase,
      state.revealedIndex,
      state.sequence,
      state.roundMode,
      state.inputIndex,
      state.roundOutcome,
      state.timedOut,
      state.taps,
      expectedSequence,
    ],
  );

  const revealTrail = useMemo(
    () => (state.phase === 'reveal' && state.revealedIndex >= 0 ? state.sequence.slice(0, state.revealedIndex + 1) : undefined),
    [state.phase, state.revealedIndex, state.sequence],
  );

  const resultTrail = useMemo(
    () => (state.phase === 'roundResult' && state.roundOutcome === 'passed' ? expectedSequence : undefined),
    [state.phase, state.roundOutcome, expectedSequence],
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
          themeColor="stageInk"
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}>
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial clock={clock} onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          <View style={styles.modeRow}>
            <View
              style={[styles.modePill, { backgroundColor: theme.memorySoft }]}
              testID={testId(GAME_ID, 'mode-badge')}>
              <ThemedText
                type="caption"
                themeColor="text"
                style={{ color: theme.memorySoftText }}>
                {MODE_LABELS[state.roundMode]}
              </ThemedText>
            </View>
            {state.phase === 'input' && state.roundMode === 'timed' ? (
              <ThemedText
                type="numeral"
                themeColor={recallRemainingMs < 2000 ? 'dangerText' : 'text'}
                testID={testId(GAME_ID, 'recall-timer')}>
                {(recallRemainingMs / 1000).toFixed(1)}s
              </ThemedText>
            ) : null}
          </View>

          {state.phase === 'reveal' ? (
            <>
              <ThemedText
                type="bodyLarge"
                themeColor="text"
                testID={testId(GAME_ID, 'reveal-status')}>
                Watch the sequence…
              </ThemedText>
              <TileGrid
                gridSize={gridSize}
                testID={testId(GAME_ID, 'reveal-grid')}
                visualFor={visualFor}
                trail={revealTrail}
                disabled
                onPressTile={handleTapTile}
              />
            </>
          ) : null}

          {state.phase === 'input' ? (
            <>
              <View style={styles.statusRow}>
                <ThemedText
                  type="bodyLarge"
                  themeColor="text"
                  testID={testId(GAME_ID, 'input-status')}>
                  {INPUT_PROMPTS[state.roundMode]}
                </ThemedText>
                <View
                  style={styles.dots}
                  testID={testId(GAME_ID, 'progress')}
                  accessibilityLabel={`${state.inputIndex} of ${state.length} matched`}>
                  {Array.from({ length: state.length }, (_, i) => (
                    <View
                      key={i}
                      style={[
                        styles.dot,
                        { backgroundColor: i < state.inputIndex ? theme.memory : theme.border },
                      ]}
                    />
                  ))}
                </View>
              </View>
              <TileGrid
                gridSize={gridSize}
                testID={testId(GAME_ID, 'input-grid')}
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
                testID={testId(GAME_ID, state.roundOutcome === 'passed' ? 'round-passed' : 'round-failed')}>
                {state.roundOutcome === 'passed'
                  ? 'Round passed!'
                  : state.timedOut
                    ? 'Time’s up'
                    : 'Round failed'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Sequence length {state.length}
                {state.roundOutcome === 'failed'
                  ? ` — expected ${expectedSequence.map((tile) => tile + 1).join(' · ')}`
                  : ''}
              </ThemedText>
              <TileGrid
                gridSize={gridSize}
                testID={testId(GAME_ID, 'round-result-grid')}
                visualFor={visualFor}
                trail={resultTrail}
                disabled
                onPressTile={handleTapTile}
              />
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                onPress={() => applyGameplayAction({ type: 'next-round', nowMs: clock.now(), stamp: renderedWindow })}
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
              (state.stats.roundsPlayed > 0 ? state.stats.roundsPassed / state.stats.roundsPlayed : 0) * 100,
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
            label="Longest sequence"
            value={String(state.stats.longestSequence)}
            testID={testId(GAME_ID, 'longest-sequence')}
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
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  modePill: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: Radii.pill,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  dots: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
