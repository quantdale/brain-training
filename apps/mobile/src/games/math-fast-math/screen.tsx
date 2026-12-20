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
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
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
import { StatRow, usePrefersReducedMotion } from '@/components/game-ui';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';
import { useSafeBack } from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';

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
import type { MathAction, MathProblem, MathRoundOutcome } from './types';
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
  const t = useBrioTheme();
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
              <ObservatoryEquationCard problem={state.problem} input={state.input} />
              {state.problemBudgetMs > 0 ? (
                <TimerBar
                  remainingMs={remainingMs}
                  totalMs={state.problemBudgetMs}
                  t={t}
                />
              ) : null}
              <View style={styles.padRow}>
                <ClearKeycap
                  testID={testId(GAME_ID, 'clear')}
                  hasInput={state.input.length > 0}
                  onPress={handleClearInput}
                />
              </View>
              <ClockworkNumberPad
                onDigit={handleDigit}
                onBackspace={handleBackspace}
                onSubmit={handleSubmit}
                hasInput={state.input.length > 0}
              />
            </View>
          ) : null}

          {state.phase === 'feedback' && state.problem !== null && state.outcome !== null ? (
            <View style={styles.section}>
              <ClockworkFeedbackCard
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

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Clockwork Spire observatory brass & cobalt pigments. */
const OBSERVATORY_GOLD = '#D9A441';
const OBSERVATORY_GOLD_SOFT = '#F0C978';
const SPIRE_COBALT = '#345ED4';
const SPIRE_COBALT_DARK = '#6E9CFF';
const SPIRE_COBALT_LIP = '#20409E';
const EMERALD_FACE = '#1C9B74';
const EMERALD_PRESSED = '#22B488';
const EMERALD_RIM = '#62E2B9';
const EMERALD_LIP = '#0E664B';
const CORAL_FACE = '#D64257';
const CORAL_RIM = '#FF8697';
const CORAL_LIP = '#942134';

const KEYCAP_LIP_IDLE = 4;
const KEYCAP_LIP_PRESSED = 1.5;

const PAD_ROWS: readonly (readonly (number | 'backspace' | 'submit')[])[] = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
  ['backspace', 0, 'submit'],
];

/** Crisp luminous observatory dial card for the active equation. */
function ObservatoryEquationCard({
  problem,
  input,
}: {
  readonly problem: MathProblem;
  readonly input: string;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [popScale] = useState(() => new Animated.Value(1));
  const hasInput = input.length > 0;

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      return;
    }
    popScale.setValue(hasInput ? 1.06 : 0.97);
    const anim = Animated.spring(popScale, {
      toValue: 1,
      friction: 6,
      tension: 260,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [input, hasInput, reducedMotion, popScale]);

  const cobalt = t.dark ? SPIRE_COBALT_DARK : SPIRE_COBALT;
  const dialBorder = t.dark
    ? 'rgba(130, 174, 255, 0.34)'
    : 'rgba(52, 94, 212, 0.28)';
  const dialLip = t.dark ? 'rgba(6, 10, 26, 0.94)' : '#C6D2EA';
  const slotBg = hasInput
    ? t.dark
      ? hexAlpha(SPIRE_COBALT_DARK, 0.2)
      : t.domains.math.soft
    : t.surfaceAlt;
  const slotBorder = hasInput ? cobalt : hexAlpha(OBSERVATORY_GOLD, t.dark ? 0.42 : 0.45);

  return (
    <View
      style={[
        styles.dialCard,
        {
          backgroundColor: t.cardGlass,
          borderColor: dialBorder,
          borderBottomColor: dialLip,
        },
      ]}>
      {/* Luminous golden-cobalt hairline accent & specular top rim */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.dialTopGoldLine,
          {
            pointerEvents: 'none',
            backgroundColor: hexAlpha(
              t.dark ? OBSERVATORY_GOLD_SOFT : OBSERVATORY_GOLD,
              t.dark ? 0.58 : 0.65,
            ),
          },
        ]}
      />
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.dialSpecularRim,
          {
            pointerEvents: 'none',
            backgroundColor: t.rimHighlight,
          },
        ]}
      />

      {/* Observatory brass/cobalt operator dial header */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.dialHeader, { pointerEvents: 'none' }]}>
        <View
          style={[
            styles.dialTick,
            { backgroundColor: hexAlpha(OBSERVATORY_GOLD, t.dark ? 0.45 : 0.5) },
          ]}
        />
        <View
          style={[
            styles.operatorDialChip,
            {
              backgroundColor: t.domains.math.soft,
              borderColor: hexAlpha(
                t.dark ? OBSERVATORY_GOLD_SOFT : SPIRE_COBALT,
                t.dark ? 0.42 : 0.32,
              ),
            },
          ]}>
          <View
            style={[
              styles.operatorDot,
              { backgroundColor: t.dark ? OBSERVATORY_GOLD_SOFT : OBSERVATORY_GOLD },
            ]}
          />
          <Text style={[styles.operatorDialGlyph, { color: t.domains.math.softText }]}>
            {problem.secondOperator !== undefined
              ? `${problem.operator} ${problem.secondOperator}`
              : problem.operator}
          </Text>
        </View>
        <View
          style={[
            styles.dialTick,
            { backgroundColor: hexAlpha(OBSERVATORY_GOLD, t.dark ? 0.45 : 0.5) },
          ]}
        />
      </View>

      {/* Generous display tabular JetBrainsMono equation readout */}
      <View style={styles.equationRow} testID={testId(GAME_ID, 'problem-text')} accessible>
        <Text
          style={[styles.operand, { color: t.ink }]}
          testID={testId(GAME_ID, 'problem-left')}>
          {problem.left}
        </Text>
        <Text style={[styles.operator, { color: cobalt }]}>
          {problem.operator}
        </Text>
        <Text
          style={[styles.operand, { color: t.ink }]}
          testID={testId(GAME_ID, 'problem-right')}>
          {problem.right}
        </Text>
        {problem.secondOperator !== undefined ? (
          <>
            <Text
              style={[styles.operator, { color: cobalt }]}
              testID={testId(GAME_ID, 'problem-second-op')}>
              {problem.secondOperator}
            </Text>
            <Text
              style={[styles.operand, { color: t.ink }]}
              testID={testId(GAME_ID, 'problem-second-operand')}>
              {problem.secondOperand}
            </Text>
          </>
        ) : null}
        <Text style={[styles.equals, { color: t.inkSecondary }]}>=</Text>
        <Animated.View
          style={[
            styles.answerSlot,
            {
              backgroundColor: slotBg,
              borderColor: slotBorder,
              borderBottomColor: hasInput
                ? t.dark
                  ? '#355BB8'
                  : SPIRE_COBALT_LIP
                : t.border,
              transform: [{ scale: popScale }],
            },
          ]}>
          <Text
            style={[
              styles.answerText,
              { color: hasInput ? cobalt : t.inkMuted },
            ]}
            testID={testId(GAME_ID, 'answer-input')}
            accessibilityLabel={`Your answer: ${hasInput ? input : 'empty'}`}>
            {hasInput ? input : '?'}
          </Text>
        </Animated.View>
      </View>
    </View>
  );
}

/** Sculpted miniature 3D clear keycap above the keypad. */
function ClearKeycap({
  testID,
  hasInput,
  onPress,
}: {
  readonly testID: string;
  readonly hasInput: boolean;
  readonly onPress: (event?: GestureResponderEvent) => void;
}) {
  const t = useBrioTheme();
  const [pressed, setPressed] = useState(false);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel="Clear"
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={onPress}
      style={styles.clearWrap}>
      <View
        style={[
          styles.clearFace,
          {
            backgroundColor: pressed
              ? t.coralSoft
              : hasInput
                ? t.cardGlassStrong
                : t.cardGlass,
            borderColor: pressed
              ? CORAL_FACE
              : hasInput
                ? hexAlpha(t.coral, t.dark ? 0.48 : 0.36)
                : t.border,
            borderBottomColor: pressed
              ? CORAL_LIP
              : hasInput
                ? hexAlpha(t.coral, t.dark ? 0.6 : 0.44)
                : t.cardLip,
            borderBottomWidth: pressed ? 1.5 : 3.5,
            marginTop: pressed ? 2 : 0,
          },
        ]}>
        <View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.keySpecular,
            { pointerEvents: 'none', backgroundColor: t.rimHighlight },
          ]}
        />
        <Text
          style={[
            styles.clearLabel,
            { color: pressed || hasInput ? t.coralText : t.inkSecondary },
          ]}>
          Clear
        </Text>
      </View>
    </Pressable>
  );
}

/** Sculpted 3×4 Clockwork Spire physical 3D keycap keypad. */
const ClockworkNumberPad = memo(function ClockworkNumberPad({
  onDigit,
  onBackspace,
  onSubmit,
  hasInput,
}: {
  readonly onDigit: (digit: number, event?: GestureResponderEvent) => void;
  readonly onBackspace: (event?: GestureResponderEvent) => void;
  readonly onSubmit: (event?: GestureResponderEvent) => void;
  readonly hasInput: boolean;
}) {
  const t = useBrioTheme();

  return (
    <View
      style={[
        styles.padTray,
        {
          backgroundColor: t.surfaceAlt,
          borderColor: t.dark
            ? 'rgba(168, 200, 255, 0.24)'
            : 'rgba(186, 166, 144, 0.65)',
          borderTopColor: t.dark
            ? 'rgba(6, 10, 26, 0.62)'
            : 'rgba(164, 142, 118, 0.5)',
        },
      ]}
      testID={testId(GAME_ID, 'number-pad')}
      accessible={false}>
      {PAD_ROWS.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.padGridRow}>
          {row.map((key) => {
            if (key === 'backspace') {
              return (
                <ClockworkKeycap
                  key="backspace"
                  icon="backspace"
                  accessibilityLabel="Delete last digit"
                  testID={testId(GAME_ID, 'backspace')}
                  onPress={onBackspace}
                />
              );
            }
            if (key === 'submit') {
              return (
                <ClockworkKeycap
                  key="submit"
                  icon="check"
                  accessibilityLabel="Submit answer"
                  testID={testId(GAME_ID, 'submit')}
                  onPress={onSubmit}
                  accent
                  ready={hasInput}
                />
              );
            }
            return (
              <ClockworkKeycap
                key={key}
                label={String(key)}
                accessibilityLabel={`Digit ${key}`}
                testID={testId(GAME_ID, 'digit', String(key))}
                onPressDigit={onDigit}
                digit={key}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
});

interface ClockworkKeycapProps {
  readonly label?: string;
  readonly icon?: AppIconName;
  readonly accessibilityLabel: string;
  readonly testID: string;
  readonly onPress?: (event?: GestureResponderEvent) => void;
  readonly onPressDigit?: (digit: number, event?: GestureResponderEvent) => void;
  readonly digit?: number;
  readonly accent?: boolean;
  readonly ready?: boolean;
}

const ClockworkKeycap = memo(function ClockworkKeycap({
  label,
  icon,
  accessibilityLabel,
  testID,
  onPress,
  onPressDigit,
  digit,
  accent = false,
  ready = false,
}: ClockworkKeycapProps) {
  const t = useBrioTheme();
  const [isPressed, setIsPressed] = useState(false);
  const isBackspace = icon === 'backspace';

  // PR-17: trigger tactile tap haptic on finger-down (`onPressIn`) for digit
  // and backspace keys, with an `onPress` fallback when `onPressIn` was not
  // delivered. Submit (`accent`) keeps authoritative verdict haptics in `handleSubmit`.
  const pressInHapticFired = useRef(false);

  const handlePressIn = () => {
    setIsPressed(true);
    if (!accent) {
      pressInHapticFired.current = true;
      liveAudioHaptics.haptic('light');
    }
  };

  const handlePressOut = () => {
    setIsPressed(false);
    if (!accent) {
      pressInHapticFired.current = false;
    }
  };

  const handlePress = (event: GestureResponderEvent) => {
    if (!accent && !pressInHapticFired.current) {
      liveAudioHaptics.haptic('light');
    }
    pressInHapticFired.current = false;
    if (onPressDigit !== undefined && digit !== undefined) {
      onPressDigit(digit, event);
    } else {
      onPress?.(event);
    }
  };

  const faceBg = accent
    ? isPressed
      ? EMERALD_PRESSED
      : ready
        ? EMERALD_FACE
        : SPIRE_COBALT
    : isBackspace
      ? isPressed
        ? CORAL_FACE
        : t.coralSoft
      : isPressed
        ? t.dark
          ? '#26376B'
          : '#EEF3FF'
        : t.dark
          ? '#1A254B'
          : t.surface;

  const borderColor = accent
    ? ready || isPressed
      ? EMERALD_RIM
      : t.dark
        ? '#7AA4FF'
        : '#5D83E6'
    : isBackspace
      ? isPressed
        ? CORAL_RIM
        : hexAlpha(CORAL_FACE, t.dark ? 0.52 : 0.36)
      : isPressed
        ? t.dark
          ? SPIRE_COBALT_DARK
          : SPIRE_COBALT
        : t.dark
          ? 'rgba(182, 208, 255, 0.28)'
          : 'rgba(214, 192, 168, 0.92)';

  const lipColor = accent
    ? ready || isPressed
      ? EMERALD_LIP
      : SPIRE_COBALT_LIP
    : isBackspace
      ? CORAL_LIP
      : t.dark
        ? '#080D21'
        : t.cardLip;

  const topRimColor = accent
    ? ready || isPressed
      ? 'rgba(205, 255, 238, 0.62)'
      : 'rgba(216, 232, 255, 0.5)'
    : isBackspace
      ? isPressed
        ? 'rgba(255, 224, 230, 0.55)'
        : 'rgba(255, 255, 255, 0.42)'
      : t.dark
        ? 'rgba(215, 232, 255, 0.24)'
        : 'rgba(255, 255, 255, 0.95)';

  const glyphColor = accent
    ? '#FFFFFF'
    : isBackspace
      ? isPressed
        ? '#FFFFFF'
        : t.coralText
      : isPressed
        ? t.dark
          ? '#FFFFFF'
          : SPIRE_COBALT
        : t.ink;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: false }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={styles.keyWrap}>
      <View
        style={[
          styles.keyFace,
          {
            backgroundColor: faceBg,
            borderColor,
            borderBottomColor: lipColor,
            borderBottomWidth: isPressed ? KEYCAP_LIP_PRESSED : KEYCAP_LIP_IDLE,
            marginTop: isPressed ? KEYCAP_LIP_IDLE - KEYCAP_LIP_PRESSED : 0,
          },
        ]}>
        {/* Crisp top specular rim on every sculpted physical keycap */}
        <View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.keySpecular,
            { pointerEvents: 'none', backgroundColor: topRimColor },
          ]}
        />
        {icon ? (
          <AppIcon
            name={icon}
            size={23}
            color={glyphColor}
            testID={`control-icon-${icon}`}
          />
        ) : (
          <Text style={[styles.digitLabel, { color: glyphColor }]}>
            {label}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

/** Sculpted emerald/coral/amber instant verdict dial card. */
function ClockworkFeedbackCard({
  outcome,
  problem,
  enteredAnswer,
  isLastProblem,
  onNext,
}: {
  readonly outcome: MathRoundOutcome;
  readonly problem: MathProblem;
  readonly enteredAnswer: string;
  readonly isLastProblem: boolean;
  readonly onNext: () => void;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [enterScale] = useState(() => new Animated.Value(reducedMotion ? 1 : 0.95));
  const [enterOpacity] = useState(() => new Animated.Value(reducedMotion ? 1 : 0));
  const [shakeX] = useState(() => new Animated.Value(0));
  const [nextPressed, setNextPressed] = useState(false);

  useEffect(() => {
    if (reducedMotion) {
      enterScale.setValue(1);
      enterOpacity.setValue(1);
      shakeX.setValue(0);
      return;
    }
    enterScale.setValue(0.95);
    enterOpacity.setValue(0);
    shakeX.setValue(0);

    const animations: Animated.CompositeAnimation[] = [
      Animated.spring(enterScale, {
        toValue: 1,
        friction: 6.5,
        tension: 260,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(enterOpacity, {
        toValue: 1,
        duration: 130,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ];

    if (outcome === 'incorrect') {
      animations.push(
        Animated.sequence([
          Animated.timing(shakeX, { toValue: -5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: 5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: -3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: 3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: 0, duration: 30, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
      );
    }

    const anim = Animated.parallel(animations);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [outcome, problem.left, problem.right, reducedMotion, enterScale, enterOpacity, shakeX]);

  const verdict =
    outcome === 'correct'
      ? {
          title: 'Correct!',
          icon: 'check' as const,
          accent: EMERALD_FACE,
          lip: EMERALD_LIP,
          rim: EMERALD_RIM,
          soft: t.mintSoft,
          testID: 'feedback-correct',
        }
      : outcome === 'incorrect'
        ? {
            title: 'Not quite',
            icon: 'close' as const,
            accent: CORAL_FACE,
            lip: CORAL_LIP,
            rim: CORAL_RIM,
            soft: t.coralSoft,
            testID: 'feedback-incorrect',
          }
        : {
            title: "Time's up",
            icon: 'time' as const,
            accent: t.amber,
            lip: t.amberLip,
            rim: OBSERVATORY_GOLD_SOFT,
            soft: t.amberSoft,
            testID: 'feedback-timeout',
          };

  const cobalt = t.dark ? SPIRE_COBALT_DARK : SPIRE_COBALT;
  const expected = outcome === 'correct' ? null : `The answer was ${problem.answer}`;

  return (
    <Animated.View
      style={[
        styles.feedbackCard,
        {
          backgroundColor: t.cardGlassStrong,
          borderColor: hexAlpha(verdict.accent, t.dark ? 0.56 : 0.42),
          borderBottomColor: verdict.lip,
          opacity: enterOpacity,
          transform: [{ translateX: shakeX }, { scale: enterScale }],
        },
      ]}
      testID={testId(GAME_ID, 'feedback')}>
      {/* Sculpted vibrant verdict header band */}
      <View style={[styles.verdictStage, { backgroundColor: verdict.soft }]}>
        <View
          style={[
            styles.verdictPill,
            {
              backgroundColor: verdict.accent,
              borderColor: verdict.rim,
              borderBottomColor: verdict.lip,
            },
          ]}>
          <View
            style={styles.verdictBadge}
            importantForAccessibility="no-hide-descendants">
            <AppIcon
              name={verdict.icon}
              size={16}
              color="#FFFFFF"
              testID={`status-icon-${verdict.icon}`}
            />
          </View>
          <Text
            style={styles.verdictTitle}
            testID={testId(GAME_ID, verdict.testID)}>
            {verdict.title}
          </Text>
        </View>
      </View>

      {/* Recessed tabular equation summary tray */}
      <View
        style={[
          styles.equationStrip,
          { backgroundColor: t.surfaceAlt, borderColor: t.border },
        ]}>
        <Text
          style={[styles.feedbackEquationText, { color: t.ink }]}
          testID={testId(GAME_ID, 'feedback-problem')}>
          {problem.left} {problem.operator} {problem.right}
          {problem.secondOperator !== undefined
            ? ` ${problem.secondOperator} ${problem.secondOperand}`
            : ''}{' '}
          ={' '}
          {outcome === 'correct'
            ? String(problem.answer)
            : enteredAnswer.length > 0
              ? enteredAnswer
              : '—'}
        </Text>
        {expected !== null ? (
          <View
            style={[
              styles.expectedPill,
              {
                backgroundColor: t.domains.math.soft,
                borderColor: t.domains.math.softBorder,
              },
            ]}>
            <Text
              style={[styles.expectedText, { color: cobalt }]}
              testID={testId(GAME_ID, 'feedback-expected-answer')}>
              {expected}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Sculpted 3D next-problem keycap */}
      <View style={styles.feedbackActionRow}>
        <Pressable
          testID={testId(GAME_ID, 'next-problem')}
          accessibilityRole="button"
          accessibilityLabel={isLastProblem ? 'See results' : 'Next problem'}
          onPressIn={() => setNextPressed(true)}
          onPressOut={() => setNextPressed(false)}
          onPress={onNext}
          style={styles.nextButtonWrap}>
          <View
            style={[
              styles.nextButtonFace,
              {
                backgroundColor:
                  outcome === 'correct' ? EMERALD_FACE : SPIRE_COBALT,
                borderColor:
                  outcome === 'correct' ? EMERALD_RIM : '#7AA4FF',
                borderBottomColor:
                  outcome === 'correct' ? EMERALD_LIP : SPIRE_COBALT_LIP,
                borderBottomWidth: nextPressed ? KEYCAP_LIP_PRESSED : KEYCAP_LIP_IDLE,
                marginTop: nextPressed ? KEYCAP_LIP_IDLE - KEYCAP_LIP_PRESSED : 0,
              },
            ]}>
            <View
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.keySpecular,
                {
                  pointerEvents: 'none',
                  backgroundColor: 'rgba(255, 255, 255, 0.45)',
                },
              ]}
            />
            <Text style={styles.nextButtonLabel}>
              {isLastProblem ? 'See results' : 'Next problem'}
            </Text>
          </View>
        </Pressable>
      </View>
    </Animated.View>
  );
}

/** Budget countdown bar (rendered only for timed problems). */
function TimerBar({
  remainingMs,
  totalMs,
  t,
}: {
  remainingMs: number;
  totalMs: number;
  t: BrioTheme;
}) {
  const fraction = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  const seconds = Math.ceil(remainingMs / 1000);
  const fillColor =
    fraction <= 0.2
      ? CORAL_FACE
      : fraction <= 0.45
        ? OBSERVATORY_GOLD
        : t.dark
          ? SPIRE_COBALT_DARK
          : SPIRE_COBALT;
  return (
    <View
      style={[
        styles.timerBar,
        {
          backgroundColor: t.surfaceAlt,
          borderColor: t.border,
        },
      ]}
      testID={testId(GAME_ID, 'timer')}
      accessibilityLabel={`Time remaining ${seconds} second${seconds === 1 ? '' : 's'}`}
      accessible>
      <View
        style={[
          styles.timerFill,
          { width: `${Math.round(fraction * 100)}%`, backgroundColor: fillColor },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.twoHalf,
  },
  dialCard: {
    position: 'relative',
    alignSelf: 'stretch',
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
    paddingBottom: 22,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    overflow: 'hidden',
  },
  dialTopGoldLine: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 2.5,
    borderBottomLeftRadius: 99,
    borderBottomRightRadius: 99,
  },
  dialSpecularRim: {
    position: 'absolute',
    top: 2,
    left: 16,
    right: 16,
    height: 1.5,
    borderRadius: 99,
  },
  dialHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  dialTick: {
    width: 18,
    height: 1.5,
    borderRadius: 99,
  },
  operatorDialChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  operatorDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  operatorDialGlyph: {
    fontFamily: BrioFonts.mono,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  equationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  operand: {
    fontFamily: BrioFonts.mono,
    fontSize: 44,
    lineHeight: 52,
    fontWeight: '800',
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  operator: {
    fontFamily: BrioFonts.mono,
    fontSize: 34,
    lineHeight: 42,
    fontWeight: '700',
  },
  equals: {
    fontFamily: BrioFonts.mono,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '600',
  },
  answerSlot: {
    minWidth: 88,
    paddingHorizontal: 15,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerText: {
    fontFamily: BrioFonts.mono,
    fontSize: 42,
    lineHeight: 48,
    fontWeight: '800',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  padRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  clearWrap: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 86,
    justifyContent: 'flex-end',
  },
  clearFace: {
    position: 'relative',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1.25,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  clearLabel: {
    fontFamily: BrioFonts.display,
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  padTray: {
    gap: 10,
    alignSelf: 'stretch',
    padding: 10,
    borderRadius: 22,
    borderWidth: 1.5,
  },
  padGridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  keyWrap: {
    flex: 1,
    height: 62,
    minHeight: MIN_TOUCH_TARGET + 14,
    justifyContent: 'flex-end',
  },
  keyFace: {
    flex: 1,
    position: 'relative',
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keySpecular: {
    position: 'absolute',
    top: 2,
    left: 8,
    right: 8,
    height: 3,
    borderRadius: 99,
  },
  digitLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackCard: {
    position: 'relative',
    alignSelf: 'stretch',
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
    gap: Spacing.twoHalf,
    paddingBottom: Spacing.three,
  },
  verdictStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: 16,
  },
  verdictPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 9,
    paddingRight: 18,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    borderWidth: 1.25,
    borderBottomWidth: 3,
  },
  verdictBadge: {
    width: 26,
    height: 26,
    borderRadius: Radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictTitle: {
    fontFamily: BrioFonts.display,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.15,
  },
  equationStrip: {
    marginHorizontal: Spacing.three,
    borderRadius: 16,
    borderWidth: 1.25,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 8,
  },
  feedbackEquationText: {
    fontFamily: BrioFonts.mono,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  expectedPill: {
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  expectedText: {
    fontFamily: BrioFonts.sans,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
  },
  feedbackActionRow: {
    paddingHorizontal: Spacing.three,
    alignItems: 'stretch',
  },
  nextButtonWrap: {
    height: 56,
    minHeight: MIN_TOUCH_TARGET + 8,
    justifyContent: 'flex-end',
  },
  nextButtonFace: {
    flex: 1,
    position: 'relative',
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  nextButtonLabel: {
    fontFamily: BrioFonts.display,
    fontSize: 16.5,
    lineHeight: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  timerBar: {
    height: 11,
    borderRadius: Radii.pill,
    borderWidth: 1,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: Radii.pill,
  },
});
