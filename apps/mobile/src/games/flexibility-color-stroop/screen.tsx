/**
 * ColorStroopScreen — the Color Stroop game.
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Stroop-specific — the reducer wiring, the response-time
 * measurement against the monotonic clock, the stimulus/flip-cue pacing
 * timers, the scoring/persistence pipeline, and the trial view.
 *
 * Campaign 009 defect-fix invariants preserved here (do not regress):
 * neutral trials stay answerable, reaction times are real monotonic-clock
 * measurements (timeouts record the full window rather than a fabricated
 * short RT, and pause spans are compensated on resume), the flip-cue phase
 * auto-advances so it never dead-ends, and a stimulus timeout scores the
 * trial wrong WITHOUT ending the session.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import {
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from "@/sdk";
import type { Clock, TutorialStore, XpRatingHook } from "@/sdk";
import { pipelineXpRatingHook } from "@/rating/xp-hook";
import { ThemedText } from "@/components/themed-text";
import { AnimatedNumber, useSafeBack } from "@/components/ui";
import { GameButton, StatRow } from "@/components/game-ui";
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameSession,
} from "@/components/game-host";
import type { GameHostView } from "@/components/game-host";

import { AnswerButtons } from "./components/answer-buttons";
import { FeedbackDisplay } from "./components/feedback-display";
import { FlipCueBanner } from "./components/flip-cue-banner";
import { QaPanel } from "./components/qa-panel";
import { StimulusDisplay } from "./components/stimulus-display";
import { Tutorial } from "./components/tutorial";
import {
  colorStroopParamsFromProfile,
  sessionChallengeRating,
} from "./difficulty";
import { gameDefinition } from "./game-definition";
import {
  createColorStroopQaForceStateHooks,
  createColorStroopTutorialLifecycle,
} from "./hooks";
import { colorStroopGameReducer } from "./reducer";
import { normalizeColorStroopResult } from "./scoring";
import {
  buildColorStroopRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistColorStroopSession,
} from "./session";
import type { SessionPersistence } from "./session";
import {
  GAME_ID,
  createInitialColorStroopState,
  inputStamp,
} from "./types";
import type { StroopColor } from "./types";
import { SCORING_VERSION } from "./versions";

export interface ColorStroopScreenProps {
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

/** Crisp non-blocking auto-advance delay after trial feedback (ms). */
export const FEEDBACK_AUTO_ADVANCE_MS = 350;

export default function ColorStroopScreen(props: ColorStroopScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    colorStroopGameReducer,
    undefined,
    createInitialColorStroopState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyGameplayAction = useCallback((action: Parameters<typeof colorStroopGameReducer>[1]) => {
    const current = stateRef.current;
    const next = colorStroopGameReducer(current, action);
    // Claim the transition before React commits; old callbacks stay silent.
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);
  const stamp = useMemo(() => inputStamp(state), [state]);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    // Multi-phase precision: every in-session phase is pausable exactly once
    // and only while not already paused (the host's guarded path reads this
    // lazily at pause time for both the button and AppState backgrounding).
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === "stimulus" ||
          current.phase === "feedback" ||
          current.phase === "flipCue" ||
          current.phase === "roundResult") &&
        !current.paused
      );
    },
    onPause: () => {
      // Freeze the response clock so paused time never counts against RT.
      applyGameplayAction({ type: "pause", nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createColorStroopTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const qaHooks = useMemo(
    () => createColorStroopQaForceStateHooks(dispatch),
    [dispatch],
  );

  const params =
    state.profile !== null ? colorStroopParamsFromProfile(state.profile) : null;
  const totalTrials = params?.trials ?? 15;
  const inSession =
    state.phase === "stimulus" ||
    state.phase === "feedback" ||
    state.phase === "flipCue" ||
    state.phase === "roundResult";

  const remainingWindowMs = Math.ceil(Math.max(0, state.deadlineMs - clock.now()));
  useGameDeadlineTimeout(
    state.phase === 'stimulus' && !state.paused,
    () => applyGameplayAction({ type: 'trial-timeout', nowMs: clock.now(), stamp }),
    remainingWindowMs,
    clock,
    `stimulus:${state.sessionId}:${state.trialIndex}:${state.deadlineMs}:${remainingWindowMs}`,
  );
  useGameDeadlineTimeout(
    state.phase === 'flipCue' && !state.paused,
    () => applyGameplayAction({ type: 'dismiss-flip-cue', nowMs: clock.now(), stamp }),
    remainingWindowMs,
    clock,
    `flip:${state.sessionId}:${state.trialIndex}:${state.deadlineMs}:${remainingWindowMs}`,
  );

  // ---- Crisp non-blocking auto-advance after trial feedback (pause cancels).
  useEffect(() => {
    if (state.phase !== 'feedback' || state.paused || state.tutorialOpen) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        applyGameplayAction({ type: 'next-trial', nowMs: clock.now(), stamp });
      }
    }, FEEDBACK_AUTO_ADVANCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state.phase, state.paused, state.tutorialOpen, applyGameplayAction, clock, stamp]);

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: "tutorial-open" });
    }
  }, [tutorial]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline (raw → normalized → XP hook), and persist atomically.
  // `claimFinalize()` guards against double submission (once per session).
  useEffect(() => {
    if (
      state.phase !== "results" ||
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
    const difficulty = state.difficulty ?? "normal";
    const baseParams = colorStroopParamsFromProfile(state.profile);
    const resolvedParams =
      difficulty === "adaptive"
        ? {
            ...baseParams,
            incongruentRatio: state.currentIncongruentRatio,
            stimulusMs: state.currentStimulusMs,
          }
        : baseParams;
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.currentIncongruentRatio,
    );

    const raw = buildColorStroopRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      totalFlips: state.trials.filter((trial) => trial.isFlipPoint).length,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = {
      gameId: GAME_ID,
      difficulty,
      durationMs: activeDurationMs,
    };
    const normalized = normalizeColorStroopResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    // Pipeline seam: pre-persist rating deltas are empty by design; the
    // authoritative outcome arrives via persistence below.
    xpHook.computeRatingDeltas(normalized, context);

    dispatch({
      type: "session-finalized",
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
    dispatch({ type: "persistence-started" });
    void persistColorStroopSession(record, persistSession).then((outcome) => {
      if (!session.isCurrentSession(record.id)) return;
      if (outcome.ok) {
        dispatch({ type: "persistence-succeeded" });
        const co = outcome.result.completionOutcome;
        if (co) {
          dispatch({
            type: "completion-outcome-received",
            xp: co.xp,
            currency: co.currency,
            deltas: co.deltas,
          });
        }
      } else {
        dispatch({
          type: "persistence-failed",
          message: String(outcome.error),
        });
      }
    });
  }, [
    state.phase,
    state.profile,
    state.sessionId,
    state.startedAtMs,
    state.seed,
    state.stats,
    state.trials,
    state.forced,
    state.difficulty,
    state.currentIncongruentRatio,
    state.currentStimulusMs,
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
      applyGameplayAction({ type: "resume", nowMs: clock.now() });
    }
  }, [clock, session, applyGameplayAction]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleAnswer = useCallback(
    (answer: StroopColor) => {
      const current = stateRef.current;
      if (current.phase !== "stimulus" || current.paused) {
        return;
      }
      if (session.status() !== 'active') return;
      const next = applyGameplayAction({ type: 'submit-answer', answer, nowMs: clock.now(), stamp });
      if (next === null || next.currentAnswer === null) return;
      liveAudioHaptics.playSfx(next.currentCorrect ? 'memory-tile-correct' : 'memory-tile-wrong');
      liveAudioHaptics.haptic(next.currentCorrect ? 'light' : 'warning');
    },
    [clock, applyGameplayAction, stamp, session],
  );

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== "intro" && current.phase !== "results") return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    applyGameplayAction({
      type: "start-session",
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
    dispatch({ type: "tutorial-open" });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: "tutorial-close" });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID);
    dispatch({ type: "tutorial-close" });
  }, [tutorial, dispatch]);

  // ---- Current trial info.
  const currentTrial = state.trials[state.trialIndex] ?? null;
  const isLastTrial = state.trialIndex + 1 >= totalTrials;

  const view: GameHostView =
    state.phase === "intro" ? "intro" : state.phase === "results" ? "results" : "session";

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) =>
        dispatch({ type: "select-difficulty", level })
      }
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      roundProgress={{ value: state.stats.trialsPlayed, total: totalTrials }}
      header={
        <>
          <ThemedText
            type="subtitle"
            testID={testId(GAME_ID, "trial", String(state.trialIndex + 1))}
           themeColor="stageInk">
            Trial {state.trialIndex + 1}/{totalTrials}
          </ThemedText>
          <ThemedText
            type="small"
            themeColor="stageMuted"
            testID={testId(GAME_ID, "score")}
          >
            Score {state.stats.score}
          </ThemedText>
          <ThemedText
            type="small"
            themeColor="stageMuted"
            testID={testId(GAME_ID, "rule")}
          >
            Rule: {state.currentRule === "ink" ? "INK" : "WORD"}
          </ThemedText>
        </>
      }
      qaPanel={
        <QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial
          onComplete={completeTutorial}
          onSkip={isDevBuild() ? skipTutorial : undefined}
        />
      }>
      {inSession && currentTrial ? (
        <>
          {state.phase === "flipCue" && (
            <FlipCueBanner
              newRule={state.currentRule}
              testID={testId(GAME_ID, "flip-cue")}
            />
          )}

          {state.phase === "stimulus" && (
            <>
              <StimulusDisplay
                word={currentTrial.word}
                inkColor={currentTrial.inkColor}
                testID={testId(GAME_ID, "stimulus")}
              />
              <AnswerButtons
                onPress={handleAnswer}
                testID={testId(GAME_ID, "answer-buttons")}
              />
            </>
          )}

          {state.phase === "feedback" && (
            <>
              {/* The stimulus stays mounted while feedback shows: the verdict
              must never cover the stem (Imprint rule). */}
              <StimulusDisplay
                word={currentTrial.word}
                inkColor={currentTrial.inkColor}
                testID={testId(GAME_ID, "stimulus")}
              />
              <FeedbackDisplay
                correct={state.currentCorrect ?? false}
                correctAnswer={currentTrial.correctAnswer}
                responseTimeMs={state.currentResponseTimeMs ?? 0}
                timedOut={state.currentAnswer === null}
                testID={testId(GAME_ID, "feedback")}
              />
              <GameButton
                testID={testId(GAME_ID, "next-trial")}
                label={isLastTrial ? "See results" : "Next trial"}
                onPress={() => applyGameplayAction({ type: "next-trial", nowMs: clock.now(), stamp })}
              />
            </>
          )}
        </>
      ) : null}

      {state.phase === "results" ? (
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
          <AnimatedNumber
            value={state.stats.score}
            type="numeralLg"
            testID={testId(GAME_ID, "score-animated")}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.trialsPlayed > 0
                ? state.stats.correctTrials / state.stats.trialsPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, "accuracy")}
          />
          <StatRow
            label="Correct"
            value={`${state.stats.correctTrials}/${state.stats.trialsPlayed}`}
            testID={testId(GAME_ID, "correct-trials")}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, "best-streak")}
          />
          <StatRow
            label="Post-flip correct"
            value={String(state.stats.postFlipCorrect)}
            testID={testId(GAME_ID, "post-flip-correct")}
          />
          <StatRow
            label="XP"
            value={String(state.authoritativeXp ?? state.xp)}
            testID={testId(GAME_ID, "xp")}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}
