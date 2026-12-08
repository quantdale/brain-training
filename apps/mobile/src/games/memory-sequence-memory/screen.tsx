/**
 * SequenceMemoryScreen — the Sequence Memory game (Simon-style score attack).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Sequence-Memory-specific — the reducer wiring, the reveal
 * pacing timers, the score-attack countdown, the scoring/persistence
 * pipeline, and the pad view.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
 *
 * Pause semantics: pausing freezes the lifecycle timer (so the score-attack
 * budget stops too) and cancels reveal pacing; resuming keeps the current
 * tile visible for its remaining active reveal time. The board is covered by
 * the opaque shared `PauseOverlay` and hidden from the accessibility tree
 * while paused.
 *
 * Countdown semantics: the budget runs during every in-session phase
 * (reveal/input/round-result) and freezes while paused; a round still being
 * performed when time expires counts as failed.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { isDevBuild, liveAudioHaptics, systemClock, testId } from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { GameButton, StatRow } from '@/components/game-ui';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';

import { SequencePad } from './components/pad';
import type { PadTileVisualState } from './components/tile';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import {
  resolveSequenceMemoryDifficulty,
  sequenceMemoryParamsFromProfile,
  sessionChallengeRating,
} from './difficulty';
import { gameDefinition } from './game-definition';
import {
  createSequenceMemoryQaForceStateHooks,
  createSequenceMemoryTutorialLifecycle,
} from './hooks';
import { sequenceMemoryGameReducer } from './reducer';
import { normalizeSequenceMemoryResult } from './scoring';
import {
  buildSequenceMemoryRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistSequenceMemorySession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialSequenceMemoryState } from './types';
import type { SequenceMemoryAction, SequenceMemoryStamp } from './types';
import { SCORING_VERSION } from './versions';

/** Countdown ticker period in ms (drives the remaining-time display). */
const COUNTDOWN_TICK_MS = 250;

export interface SequenceMemoryScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the shared pipeline-backed hook. */
  xpHook?: XpRatingHook;
}

/** Remaining budget as a "m:ss" label (ceil so the countdown hits 0 only at the end). */
function formatRemaining(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export default function SequenceMemoryScreen(props: SequenceMemoryScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const theme = useTheme();
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    sequenceMemoryGameReducer,
    undefined,
    createInitialSequenceMemoryState,
  );
  // Re-render tick for the countdown display (no state payload needed).
  const [, tick] = useReducer((value: number) => value + 1, 0);

  const stateRef = useRef(state);
  const handledEventsRef = useRef(new WeakSet<object>());
  const revealDeadlineRef = useRef<{ key: string; activeDeadlineMs: number } | null>(null);
  /**
   * Monotonic elapsed time at the moment the budget expired (set by the
   * countdown interval right before dispatching `time-up`). Finalization
   * prefers this over `session.elapsedMs()` because state updates are
   * batched: in tests the clock may have advanced past the expiry moment by
   * the time the results effect runs, and recording at detection is also the
   * more truthful "active play time" for a time-bounded session.
   */
  const timeUpElapsedMsRef = useRef<number | null>(null);

  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const applyGameplayAction = useCallback((action: SequenceMemoryAction) => {
    const current = stateRef.current;
    const next = sequenceMemoryGameReducer(current, action);
    // Advance the known-sequence cursor synchronously for separate native taps.
    stateRef.current = next;
    dispatch(action);
    return next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'reveal' || current.phase === 'input' || current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => applyGameplayAction({ type: 'pause' }),
  });
  const sessionStatus = session.status;
  const sessionElapsedMs = session.elapsedMs;

  const tutorial = useMemo(
    () => createSequenceMemoryTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const qaHooks = useMemo(() => createSequenceMemoryQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? sequenceMemoryParamsFromProfile(state.profile) : null;
  const revealMs = params?.revealMs ?? 900;
  const tileCount = params?.tileCount ?? 4;
  const budgetMs = (params?.sessionSeconds ?? 90) * 1000;
  // Countdown label is state-driven (not a direct ref read during render) so
  // the screen stays rule-clean under concurrent rendering; the countdown
  // interval below keeps it in lockstep with `session.elapsedMs()`.
  // Reset on (re)start so a changed budget is reflected before the first tick.
  const [displayRemainingMs, setDisplayRemainingMs] = useState(budgetMs);
  const inSession =
    state.phase === 'reveal' || state.phase === 'input' || state.phase === 'roundResult';

  const liveStamp = useMemo<SequenceMemoryStamp>(() => ({
    sessionId: state.sessionId, roundIndex: state.roundIndex, inputEpoch: state.inputEpoch,
  }), [state.sessionId, state.roundIndex, state.inputEpoch]);

  // Lifecycle active time stops at the pause handler, even if React's cleanup
  // is delayed. Capture this reveal position so a cleared, queued callback
  // cannot skip the next tile or a resumed flash.
  useEffect(() => {
    if (state.phase !== 'reveal' || state.paused) return;
    const key = `${state.sessionId}:${state.roundIndex}:${state.revealedIndex}`;
    if (revealDeadlineRef.current?.key !== key) {
      revealDeadlineRef.current = { key, activeDeadlineMs: sessionElapsedMs() + revealMs };
    }
    const deadline = revealDeadlineRef.current.activeDeadlineMs;
    const revealedIndex = state.revealedIndex;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || sessionStatus() !== 'active' || sessionElapsedMs() < deadline || sessionElapsedMs() >= budgetMs) return;
      applyGameplayAction({ type: 'reveal-tick', revealedIndex, stamp: liveStamp });
    }, Math.ceil(Math.max(0, deadline - sessionElapsedMs())));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [state.phase, state.paused, state.sessionId, state.roundIndex, state.revealedIndex, revealMs, budgetMs, liveStamp, sessionStatus, sessionElapsedMs, applyGameplayAction]);

  const expireIfNeeded = useCallback((stamp: SequenceMemoryStamp) => {
    const current = stateRef.current;
    if (current.paused || sessionStatus() !== 'active' || current.profile === null ||
      current.sessionId !== stamp.sessionId || current.roundIndex !== stamp.roundIndex ||
      current.inputEpoch !== stamp.inputEpoch ||
      (current.phase !== 'reveal' && current.phase !== 'input' && current.phase !== 'roundResult')) return false;
    const elapsedMs = sessionElapsedMs();
    const currentBudget = sequenceMemoryParamsFromProfile(current.profile).sessionSeconds * 1000;
    if (elapsedMs < currentBudget) return false;
    setDisplayRemainingMs(0);
    timeUpElapsedMsRef.current = currentBudget;
    applyGameplayAction({ type: 'time-up', elapsedMs, stamp });
    return true;
  }, [sessionStatus, sessionElapsedMs, applyGameplayAction]);

  // ---- Score-attack countdown: while in session and unpaused, check the
  // monotonic budget every 250ms; expire the session when it is exhausted and
  // re-render the remaining-time label otherwise. Pausing deactivates the
  // interval and freezes the lifecycle timer, so the budget never drains
  // while paused. Duplicate expiry ticks between the dispatch and the next
  // render are inert: the reducer ignores `time-up` outside in-session
  // phases and the ref below records the first expiry instant only.
  useEffect(() => {
    if (!inSession || state.paused) return;
    let cancelled = false;
    const interval = setInterval(() => {
      const current = stateRef.current;
      if (cancelled || sessionStatus() !== 'active' || current.paused ||
        current.sessionId !== liveStamp.sessionId || current.roundIndex !== liveStamp.roundIndex ||
        current.inputEpoch !== liveStamp.inputEpoch) return;
      if (expireIfNeeded(liveStamp)) return;
      const elapsedMs = sessionElapsedMs();
      if (elapsedMs < budgetMs) {
        setDisplayRemainingMs(Math.max(0, budgetMs - elapsedMs));
        tick();
      }
    }, COUNTDOWN_TICK_MS);
    return () => { cancelled = true; clearInterval(interval); };
  }, [inSession, state.paused, sessionStatus, sessionElapsedMs, liveStamp, expireIfNeeded, budgetMs]);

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
    const activeDurationMs =
      timeUpElapsedMsRef.current ?? session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const difficulty = state.difficulty ?? 'normal';
    const resolvedParams = sequenceMemoryParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, state.length);

    const raw = buildSequenceMemoryRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      timeUp: state.timeUp,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeSequenceMemoryResult(raw, context);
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
    void persistSequenceMemorySession(record, persistSession).then((outcome) => {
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
    state.timeUp,
    state.length,
    state.difficulty,
    session,
    xpHook,
    persistSession,
  ]);

  // ---- Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      applyGameplayAction({ type: 'resume' });
    }
  }, [session, applyGameplayAction]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTapTile = useCallback(
    (index: number, event: GestureResponderEvent | undefined, stamp: SequenceMemoryStamp) => {
      const current = stateRef.current;
      if (current.phase !== 'input' || current.paused || sessionStatus() !== 'active' ||
        current.sessionId !== stamp.sessionId || current.roundIndex !== stamp.roundIndex ||
        current.inputEpoch !== stamp.inputEpoch) {
        return;
      }
      if (expireIfNeeded(stamp)) return;
      if (event !== undefined) {
        const identity = event.nativeEvent ?? event;
        if (handledEventsRef.current.has(identity)) return;
        handledEventsRef.current.add(identity);
      }
      const next = applyGameplayAction({ type: 'tap-tile', index, elapsedMs: sessionElapsedMs(), stamp });
      if (next === current) return;
      if (next.stats.correctTaps > current.stats.correctTaps) {
        liveAudioHaptics.playSfx('memory-sequence-memory-tile-correct');
        liveAudioHaptics.haptic('light');
      } else {
        liveAudioHaptics.playSfx('memory-sequence-memory-tile-wrong');
        liveAudioHaptics.haptic('warning');
      }
    },
    [sessionStatus, sessionElapsedMs, expireIfNeeded, applyGameplayAction],
  );

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    const level = current.difficulty ?? 'normal';
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    timeUpElapsedMsRef.current = null;
    revealDeadlineRef.current = null;
    handledEventsRef.current = new WeakSet<object>();
    const identity = session.begin();
    // Reset the countdown label before the first ticker tick so a restarted
    // session (e.g. "Play again") starts from the full budget, not the
    // previous run's leftover value. Derived from `level` (not the captured
    // `budgetMs` closure) so it matches exactly what the render computes for
    // the selected difficulty and is immune to memoization/batching timing.
    const startBudgetMs =
      (sequenceMemoryParamsFromProfile(resolveSequenceMemoryDifficulty(level))?.sessionSeconds ??
        90) * 1000;
    setDisplayRemainingMs(startBudgetMs);
    applyGameplayAction({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, applyGameplayAction]);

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

  // ---- Pad visuals (see PadTileVisualState). Stable across the per-tick
  // countdown re-renders: depends only on round-transition state, never on
  // the display-remaining tick, so the memoized pad skips re-rendering tiles
  // whose visual is unchanged. Every verdict is derived from the reducer's
  // resolved state (taps / sequence / inputIndex / roundOutcome), never from
  // the tap handler's optimistic guess.
  const visualFor = useCallback(
    (index: number): PadTileVisualState => {
      if (state.phase === 'reveal') {
        return index === state.sequence[state.revealedIndex] ? 'revealed' : 'idle';
      }
      if (state.phase === 'input' || state.phase === 'roundResult') {
        // The wrong tap ends the round immediately and keeps its error cue.
        if (state.roundOutcome === 'failed' && state.taps[state.taps.length - 1] === index) {
          return 'error';
        }
        // Matched steps resolve as they are tapped; on a failed round the
        // next expected tile stays correct-marked so the wrong pick sits
        // beside the right answer in the same frame.
        if (state.sequence.slice(0, state.inputIndex).includes(index)) {
          return 'correct';
        }
      }
      return 'idle';
    },
    [
      state.phase,
      state.revealedIndex,
      state.sequence,
      state.inputIndex,
      state.roundOutcome,
      state.taps,
    ],
  );

  // Remaining budget label; driven by `displayRemainingMs` (state) so the ref
  // is not read during render. Equals `budgetMs` before the lifecycle starts.
  const remainingMs = displayRemainingMs;

  // Correctly matched steps for the progress dots; on a failed round the
  // final tap was wrong, so it must not count as matched.
  const matchedCount =
    state.roundOutcome === 'failed' ? Math.max(0, state.inputIndex - 1) : state.inputIndex;

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      view={
        state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session'
      }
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
        <>
          <ThemedText
            type="subtitle"
            testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
            Sequence {state.roundIndex + 1}
          </ThemedText>
          <ThemedText
            type="small"
            themeColor="stageMuted"
            testID={testId(GAME_ID, 'countdown')}>
            {formatRemaining(remainingMs)}
          </ThemedText>
        </>
      }
      score={String(state.stats.score)}
      qaPanel={
        <QaPanel
          onForceWin={qaHooks.forceWin}
          onForceLose={qaHooks.forceLose}
          onForcePerfect={qaHooks.forcePerfect}
        />
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {/* Live score: count-up readout visible in every session phase. The
              GameHost `score` prop above stays untouched (orchestrator-owned HUD). */}
          <View style={styles.scoreStrip}>
            <ThemedText type="small" themeColor="textSecondary">
              Score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeral"
              themeColor="text"
              testID={testId(GAME_ID, 'score-live')}
            />
          </View>

          {state.phase === 'reveal' ? (
            <>
              <ThemedText
                type="bodyLarge"
                themeColor="text"
                testID={testId(GAME_ID, 'reveal-status')}>
                Watch the sequence…
              </ThemedText>
              <SequencePad
                tileCount={tileCount}
                testID={testId(GAME_ID, 'reveal-pad')}
                visualFor={visualFor}
                disabled
                onPressTile={(index, event) => handleTapTile(index, event, liveStamp)}
              />
            </>
          ) : null}

          {/* The input prompt stays mounted through the round result, so the
              verdict never covers what the player was answering. */}
          {state.phase === 'input' || state.phase === 'roundResult' ? (
            <View style={styles.statusRow}>
              <ThemedText
                type="bodyLarge"
                themeColor="text"
                testID={testId(GAME_ID, 'input-status')}>
                Now repeat it
              </ThemedText>
              <View
                style={styles.dots}
                testID={testId(GAME_ID, 'progress')}
                accessibilityLabel={`${matchedCount} of ${state.length} matched`}>
                {Array.from({ length: state.length }, (_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.dot,
                      { backgroundColor: i < matchedCount ? theme.memory : theme.border },
                    ]}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {state.phase === 'input' ? (
            <SequencePad
              tileCount={tileCount}
              testID={testId(GAME_ID, 'input-pad')}
              visualFor={visualFor}
              onPressTile={(index, event) => handleTapTile(index, event, liveStamp)}
            />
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
                {state.roundOutcome === 'passed' ? 'Sequence complete!' : 'Wrong tap'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Sequence length {state.length}
                {state.roundOutcome === 'failed'
                  ? ` — expected ${state.sequence.map((tile) => tile + 1).join(' · ')}`
                  : ''}
              </ThemedText>
              <SequencePad
                tileCount={tileCount}
                testID={testId(GAME_ID, 'round-result-pad')}
                visualFor={visualFor}
                disabled
                onPressTile={(index, event) => handleTapTile(index, event, liveStamp)}
              />
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label="Next sequence"
                onPress={() => {
                  if (!expireIfNeeded(liveStamp)) {
                    applyGameplayAction({ type: 'next-round', elapsedMs: session.elapsedMs(), stamp: liveStamp });
                  }
                }}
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
          // Campaign 055 resumption: only the exceptional outcome keeps a
          // game-specific title; a normal completion falls through to the
          // shared honest performance band (state.normalized).
          title={state.timeUp ? "Time's up!" : undefined}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          onRestart={handleRestart}
          onQuit={quitToLibrary}>
          {/* Animated final score beside the existing rows; the StatRow below stays. */}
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
            label="Sequences passed"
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
  scoreStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
