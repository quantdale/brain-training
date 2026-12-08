/**
 * MathScreen — the Fast Math game (validated procedural arithmetic).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Fast-Math-specific — the reducer wiring, the per-problem
 * budget ticker, the scoring/persistence pipeline, and the problem view.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
 *
 * Timing model: the reducer never reads a clock. The ticker feeds
 * `problem-tick` actions with the lifecycle's active-only elapsed ms, so
 * paused time is excluded from the per-problem budget exactly — pausing
 * cannot be used to gain thinking time (see reducer.ts docs).
 */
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
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { GameButton, StatRow } from '@/components/game-ui';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';
import { useSafeBack } from '@/components/ui';

import { FeedbackPanel } from './components/feedback';
import { NumberPad } from './components/number-pad';
import { ProblemDisplay } from './components/problem';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import { mathParamsFromProfile, sessionChallengeRating } from './difficulty';
import { gameDefinition } from './game-definition';
import { createMathQaForceStateHooks, createMathTutorialLifecycle } from './hooks';
import { mathGameReducer } from './reducer';
import { normalizeMathResult } from './scoring';
import {
  buildMathRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistMathSession,
} from './session';
import type { SessionPersistence } from './session';
import { ownsContinuation, GAME_ID, createInitialMathState } from './types';
import type { MathAction } from './types';
import { SCORING_VERSION } from './versions';

/** Budget ticker granularity in ms (drives both display and timeout checks). */
export const TIMER_TICK_MS = 100;

/** Crisp auto-advance sprint cadence after feedback (PR-17). */
export const AUTO_ADVANCE_HIT_MS = 450;
export const AUTO_ADVANCE_MISS_MS = 1100;

export interface MathScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the pipeline-backed hook for optimistic parity. */
  xpHook?: XpRatingHook;
}

export default function MathScreen(props: MathScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const theme = useTheme();
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(mathGameReducer, undefined, createInitialMathState);

  const stateRef = useRef(state);
  const deliveredPresses = useRef(new WeakSet<object>());
  const claimPress = useCallback((event?: GestureResponderEvent) => {
    const payload = event?.nativeEvent;
    if (payload == null) return true;
    if (deliveredPresses.current.has(payload)) return false;
    deliveredPresses.current.add(payload);
    return true;
  }, []);
  // Claim lifecycle boundaries synchronously: queued Next callbacks can run
  // before React commits the pause or continuation dispatch.
  const dispatchContinuation = useCallback((action: MathAction) => {
    stateRef.current = mathGameReducer(stateRef.current, action);
    dispatch(action);
  }, [dispatch]);
  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'problem' || current.phase === 'feedback') && !current.paused;
    },
    onPause: () => dispatchContinuation({ type: 'pause' }),
  });

  const { status: readStatus, isCurrentSession, elapsedMs: readElapsedMs } = session;
  const renderedContinuation = useMemo(() => ({
    sessionId: state.sessionId, roundIndex: state.problemIndex,
    phase: state.phase, epoch: state.continuationEpoch,
  }), [state.sessionId, state.problemIndex, state.phase, state.continuationEpoch]);
  const ownsRenderedInput = useCallback(() =>
    readStatus() === 'active' && isCurrentSession(renderedContinuation.sessionId) &&
    ownsContinuation(stateRef.current, renderedContinuation), [renderedContinuation, readStatus, isCurrentSession]);
  const handleContinue = useCallback(() => {
    if (readStatus() !== 'active' || !isCurrentSession(renderedContinuation.sessionId)) {
      return;
    }
    const current = stateRef.current;
    const action: MathAction = {
      type: 'next-problem', stamp: renderedContinuation, startedAtActiveMs: readElapsedMs(),
    };
    const next = mathGameReducer(current, action);
    if (next === current) return;
    stateRef.current = next;
    dispatch(action);
  }, [readStatus, isCurrentSession, renderedContinuation, readElapsedMs, dispatch]);

  const tutorial = useMemo(() => createMathTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createMathQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? mathParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 5;
  const inSession = state.phase === 'problem' || state.phase === 'feedback';
  const isLastProblem = state.problemIndex + 1 >= rounds;

  // ---- Per-problem budget ticker: feeds the reducer with active-only
  // elapsed ms; the reducer transitions to `timeout` when the budget is
  // crossed. Pause deactivates the ticker (timers frozen); resume re-schedules
  // from the current active elapsed (paused segments excluded by lifecycle).
  useEffect(() => {
    if (state.phase !== 'problem' || state.paused || state.tutorialOpen || state.problemBudgetMs <= 0) return;
    let cancelled = false;
    let deadline: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (!cancelled && ownsRenderedInput())
        dispatchContinuation({ type: 'problem-tick', atActiveMs: readElapsedMs() });
    };
    const expire = () => {
      if (cancelled || !ownsRenderedInput()) return;
      const current = stateRef.current;
      const remaining = current.problemBudgetMs - (readElapsedMs() - current.problemStartActiveMs);
      if (remaining > 0) {
        deadline = setTimeout(expire, Math.max(1, Math.ceil(remaining)));
        return;
      }
      tick();
    };
    const timer = setInterval(tick, TIMER_TICK_MS);
    const remaining = state.problemBudgetMs - (readElapsedMs() - state.problemStartActiveMs);
    deadline = setTimeout(expire, Math.max(0, Math.ceil(remaining)));
    return () => { cancelled = true; clearInterval(timer); clearTimeout(deadline); };
  }, [state.phase, state.paused, state.tutorialOpen, state.problemBudgetMs,
    state.problemStartActiveMs, ownsRenderedInput, readElapsedMs, dispatchContinuation]);

  // ---- Auto-advance sprint cadence: after brief feedback (450ms hit / 1100ms
  // miss), advance automatically to the next problem or results. Pauses,
  // tutorial overlays, and manual Next taps cancel the timer cleanly.
  useEffect(() => {
    if (state.phase !== 'feedback' || state.paused || state.tutorialOpen || state.outcome === null) {
      return;
    }
    let cancelled = false;
    const delayMs =
      state.outcome === 'correct' ? AUTO_ADVANCE_HIT_MS : AUTO_ADVANCE_MISS_MS;
    const timer = setTimeout(() => {
      if (!cancelled && ownsRenderedInput()) {
        handleContinue();
      }
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state.phase, state.paused, state.tutorialOpen, state.outcome, ownsRenderedInput, handleContinue]);

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatchContinuation({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatchContinuation]);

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
    const resolvedParams = mathParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.difficultyStep,
    );

    const raw = buildMathRawResult({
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
    const normalized = normalizeMathResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    // Rating deltas are intentionally empty optimistically; screens render
    // deltas only from the authoritative completionOutcome.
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
    void persistMathSession(record, persistSession).then((outcome) => {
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
    state.difficulty,
    state.difficultyStep,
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
      dispatchContinuation({ type: 'resume' });
    }
  }, [session, dispatchContinuation]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleDigit = useCallback(
    (digit: number, event?: GestureResponderEvent) => {
      if (!ownsRenderedInput() || !claimPress(event)) return;
      dispatchContinuation({ type: 'digit', digit });
    },
    [dispatchContinuation, ownsRenderedInput, claimPress],
  );

  const handleBackspace = useCallback((event?: GestureResponderEvent) => {
    if (!ownsRenderedInput() || !claimPress(event)) return;
    dispatchContinuation({ type: 'backspace' });
  }, [dispatchContinuation, ownsRenderedInput, claimPress]);

  const handleClearInput = useCallback((event?: GestureResponderEvent) => {
    if (!ownsRenderedInput() || !claimPress(event)) return;
    dispatchContinuation({ type: 'clear-input' });
  }, [dispatchContinuation, ownsRenderedInput, claimPress]);

  const handleSubmit = useCallback((event?: GestureResponderEvent) => {
    if (!ownsRenderedInput() || !claimPress(event)) return;
    const current = stateRef.current;
    if (current.phase !== 'problem' || current.paused || current.input.length === 0) {
      return;
    }
    // Feedback follows the authoritative problem outcome, not the submit's
    // optimism: the reducer owns the budget guard, so resolve the submit
    // through it first. A correct-looking submit past the budget resolves to
    // a timeout (both paths converge there by construction) and must stay
    // silent — sounding "correct" for a problem that scores a timeout is the
    // Campaign 023 late-tap mismatch. No timing logic is duplicated: this is
    // the same pure transition the dispatch below commits.
    const action: MathAction = { type: 'submit-answer', atActiveMs: session.elapsedMs() };
    const next = mathGameReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    if (next.phase !== 'feedback' || next.outcome === null) {
      return;
    }
    if (next.outcome === 'correct') {
      liveAudioHaptics.playSfx('math-fast-math-correct');
      liveAudioHaptics.haptic('success');
    } else if (next.outcome === 'incorrect') {
      liveAudioHaptics.playSfx('math-fast-math-wrong');
      liveAudioHaptics.haptic('warning');
    }
    // Timeout: the timeout verdict owns the feedback — never correct/wrong.
  }, [session, dispatch, ownsRenderedInput, claimPress]);


  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.sessionId !== renderedContinuation.sessionId || current.phase !== renderedContinuation.phase ||
        current.problemIndex !== renderedContinuation.roundIndex ||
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

  // ---- Tutorial controls.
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
    tutorial.skipForQa(GAME_ID); // dev-only (assertDevOnly inside)
    dispatchContinuation({ type: 'tutorial-close' });
  }, [tutorial, dispatchContinuation]);

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const remainingMs = Math.max(0, state.problemBudgetMs - state.problemElapsedMs);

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
          testID={testId(GAME_ID, 'problem-label', String(state.problemIndex + 1))} themeColor="stageInk">
          Problem {state.problemIndex + 1}/{rounds}
        </ThemedText>
      }
      // R4-N1: rounded to match the results StatRow (same residual class).
      score={String(Math.round(state.stats.score))}
      roundProgress={{ value: state.problemIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'problem' && state.problem !== null ? (
            <View
              style={styles.section}
              testID={testId(GAME_ID, 'problem', String(state.problemIndex + 1))}>
              <ProblemDisplay problem={state.problem} input={state.input} />
              {state.problemBudgetMs > 0 ? (
                <TimerBar
                  remainingMs={remainingMs}
                  totalMs={state.problemBudgetMs}
                  theme={theme}
                />
              ) : null}
              <View style={styles.padRow}>
                <GameButton
                  small
                  variant="secondary"
                  testID={testId(GAME_ID, 'clear')}
                  label="Clear"
                  onPress={handleClearInput}
                />
              </View>
              <NumberPad
                onDigit={handleDigit}
                onBackspace={handleBackspace}
                onSubmit={handleSubmit}
              />
            </View>
          ) : null}

          {state.phase === 'feedback' && state.problem !== null && state.outcome !== null ? (
            <View style={styles.section}>
              <FeedbackPanel
                outcome={state.outcome}
                problem={state.problem}
                enteredAnswer={state.enteredAnswer}
                isLastProblem={isLastProblem}
                onNext={handleContinue}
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
          <StatRow
            label="Score"
            // R2 residual: render the rounded integer — a float-valued future
            // scoring change must not print raw decimals beside the focal band.
            value={String(Math.round(state.stats.score))}
            testID={testId(GAME_ID, 'score')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.problemsPlayed > 0
                ? state.stats.problemsCorrect / state.stats.problemsPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Correct"
            value={`${state.stats.problemsCorrect}/${state.stats.problemsPlayed}`}
            testID={testId(GAME_ID, 'problems-correct')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Fastest answer"
            value={
              state.stats.fastestMs === null ? '—' : `${(state.stats.fastestMs / 1000).toFixed(1)}s`
            }
            testID={testId(GAME_ID, 'fastest')}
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

/** Budget countdown bar (rendered only for timed problems). */
function TimerBar({
  remainingMs,
  totalMs,
  theme,
}: {
  remainingMs: number;
  totalMs: number;
  theme: ReturnType<typeof useTheme>;
}) {
  const fraction = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  const seconds = Math.ceil(remainingMs / 1000);
  return (
    <View
      style={[styles.timerBar, { backgroundColor: theme.border }]}
      testID={testId(GAME_ID, 'timer')}
      accessibilityLabel={`Time remaining ${seconds} second${seconds === 1 ? '' : 's'}`}
      accessible>
      <View
        style={[
          styles.timerFill,
          // Change 076: time instrument (metric identity) instead of the CTA red.
          { width: `${Math.round(fraction * 100)}%`, backgroundColor: theme.info },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
  },
  padRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  timerBar: {
    height: 10,
    borderRadius: Radii.pill,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: Radii.pill,
  },
});
