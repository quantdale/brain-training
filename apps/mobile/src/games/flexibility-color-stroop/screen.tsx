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
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { BrioFonts, hexAlpha, useBrioTheme } from "@/brio/theme";
import { MIN_TOUCH_TARGET, usePrefersReducedMotion } from "@/components/a11y";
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
import { AppIcon } from "@/components/ui/app-icon";
import { StatRow } from "@/components/game-ui";
import { Radii, Spacing } from "@/constants/theme";
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameSession,
} from "@/components/game-host";
import type { GameHostView } from "@/components/game-host";

import { QaPanel } from "./components/qa-panel";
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
import { normalizeColorStroopResult, stroopInterferenceMs } from "./scoring";
import {
  buildColorStroopRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistColorStroopSession,
} from "./session";
import type { SessionPersistence } from "./session";
import {
  GAME_ID,
  STROOP_COLOR_HEX,
  STROOP_COLOR_SYMBOL,
  STROOP_COLORS,
  createInitialColorStroopState,
  inputStamp,
} from "./types";
import type { AnswerRule, StroopColor } from "./types";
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
  const interferenceMs = stroopInterferenceMs(
    state.stats.congruentTotalResponseMs,
    state.stats.congruentResponseSamples,
    state.stats.incongruentTotalResponseMs,
    state.stats.incongruentResponseSamples,
  );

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
        <View style={styles.stageStack}>
          {state.phase === "flipCue" && (
            <AuroraFlipCuePlaque
              newRule={state.currentRule}
              testID={testId(GAME_ID, "flip-cue")}
            />
          )}

          {state.phase === "stimulus" && (
            <>
              <AuroraPrismPlaque
                word={currentTrial.word}
                inkColor={currentTrial.inkColor}
                rule={state.currentRule}
                testID={testId(GAME_ID, "stimulus")}
              />
              <AuroraJewelGrid
                onPress={handleAnswer}
                testID={testId(GAME_ID, "answer-buttons")}
              />
            </>
          )}

          {state.phase === "feedback" && (
            <>
              {/* The stimulus stays mounted while feedback shows: the verdict
              must never cover the stem (Imprint rule). */}
              <AuroraPrismPlaque
                word={currentTrial.word}
                inkColor={currentTrial.inkColor}
                rule={state.currentRule}
                verdictTone={
                  state.currentAnswer === null
                    ? "timeout"
                    : state.currentCorrect
                      ? "correct"
                      : "wrong"
                }
                testID={testId(GAME_ID, "stimulus")}
              />
              <AuroraFeedbackBanner
                correct={state.currentCorrect ?? false}
                correctAnswer={currentTrial.correctAnswer}
                responseTimeMs={state.currentResponseTimeMs ?? 0}
                timedOut={state.currentAnswer === null}
                testID={testId(GAME_ID, "feedback")}
              />
            </>
          )}
        </View>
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
            label="Stroop interference"
            value={
              interferenceMs !== null
                ? `${interferenceMs >= 0 ? "+" : ""}${Math.round(interferenceMs)} ms`
                : "—"
            }
            testID={testId(GAME_ID, "stroop-interference")}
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

const USE_NATIVE_DRIVER = Platform.OS !== "web";

/** High-contrast prism inks tuned for Daylight Atlas ivory plaques. */
const DAYLIGHT_PRISM_INK: Readonly<Record<StroopColor, string>> = {
  red: "#C92A3E",
  blue: "#2255D6",
  green: "#17845E",
  yellow: "#B87D0B",
};

/** Luminous high-contrast prism inks tuned for Starlight Observatory plaques. */
const MIDNIGHT_PRISM_INK: Readonly<Record<StroopColor, string>> = {
  red: "#FF7082",
  blue: "#7AA8FF",
  green: "#52E0B0",
  yellow: "#FFD45C",
};

interface JewelPalette {
  readonly fill: string;
  readonly pressedFill: string;
  readonly lip: string;
  readonly rim: string;
  readonly ink: string;
  readonly medallionBg: string;
  readonly medallionCore: string;
  readonly specular: string;
}

const JEWEL_LIGHT: Readonly<Record<StroopColor, JewelPalette>> = {
  red: {
    fill: "#D64257",
    pressedFill: "#E45267",
    lip: "#942134",
    rim: "#FF8DA0",
    ink: "#FFFFFF",
    medallionBg: "rgba(255, 255, 255, 0.24)",
    medallionCore: "#FFE4E8",
    specular: "rgba(255, 224, 230, 0.56)",
  },
  blue: {
    fill: "#2E63DE",
    pressedFill: "#3E73F0",
    lip: "#1C409C",
    rim: "#8AB2FF",
    ink: "#FFFFFF",
    medallionBg: "rgba(255, 255, 255, 0.24)",
    medallionCore: "#E0EBFF",
    specular: "rgba(220, 234, 255, 0.56)",
  },
  green: {
    fill: "#1C9B74",
    pressedFill: "#23B287",
    lip: "#0E664B",
    rim: "#6CE2BA",
    ink: "#FFFFFF",
    medallionBg: "rgba(255, 255, 255, 0.24)",
    medallionCore: "#D8FAF0",
    specular: "rgba(210, 255, 240, 0.56)",
  },
  yellow: {
    fill: "#E2A91E",
    pressedFill: "#F0BA32",
    lip: "#A1710B",
    rim: "#FFE38A",
    ink: "#1F1602",
    medallionBg: "rgba(31, 22, 2, 0.14)",
    medallionCore: "#FFF7D6",
    specular: "rgba(255, 248, 214, 0.68)",
  },
};

const JEWEL_DARK: Readonly<Record<StroopColor, JewelPalette>> = {
  red: {
    fill: "#D6485D",
    pressedFill: "#E85B70",
    lip: "#942235",
    rim: "#FF92A3",
    ink: "#FFFFFF",
    medallionBg: "rgba(255, 255, 255, 0.22)",
    medallionCore: "#FFE4E8",
    specular: "rgba(255, 224, 230, 0.50)",
  },
  blue: {
    fill: "#3D6FE2",
    pressedFill: "#5182F2",
    lip: "#2447A3",
    rim: "#94BAFF",
    ink: "#FFFFFF",
    medallionBg: "rgba(255, 255, 255, 0.22)",
    medallionCore: "#E0EBFF",
    specular: "rgba(220, 234, 255, 0.50)",
  },
  green: {
    fill: "#1F9F77",
    pressedFill: "#28B88C",
    lip: "#106B4F",
    rim: "#74E6C0",
    ink: "#FFFFFF",
    medallionBg: "rgba(255, 255, 255, 0.22)",
    medallionCore: "#D8FAF0",
    specular: "rgba(210, 255, 240, 0.50)",
  },
  yellow: {
    fill: "#E0AE2D",
    pressedFill: "#F0C042",
    lip: "#9C710E",
    rim: "#FFE494",
    ink: "#1A1302",
    medallionBg: "rgba(26, 19, 2, 0.15)",
    medallionCore: "#FFF7D6",
    specular: "rgba(255, 248, 214, 0.62)",
  },
};

const JEWEL_HEIGHT = 76;
const JEWEL_LIP_IDLE = 4;
const JEWEL_LIP_PRESSED = 1.5;
const JEWEL_TRAVEL = JEWEL_LIP_IDLE - JEWEL_LIP_PRESSED;

/** Floating luminous aurora prism plaque displaying the Stroop target word + rule cue. */
function AuroraPrismPlaque({
  word,
  inkColor,
  rule,
  verdictTone,
  testID,
}: {
  readonly word: string;
  readonly inkColor: StroopColor;
  readonly rule: AnswerRule;
  readonly verdictTone?: "correct" | "wrong" | "timeout";
  readonly testID?: string;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const palette = t.dark ? MIDNIGHT_PRISM_INK : DAYLIGHT_PRISM_INK;
  const hexColor = palette[inkColor] ?? STROOP_COLOR_HEX[inkColor];

  const [popScale] = useState(() => new Animated.Value(1));
  const [popOpacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      popOpacity.setValue(1);
      return;
    }
    popScale.setValue(0.93);
    popOpacity.setValue(0.45);
    const anim = Animated.parallel([
      Animated.spring(popScale, {
        toValue: 1,
        friction: 6,
        tension: 260,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(popOpacity, {
        toValue: 1,
        duration: 110,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [word, inkColor, reducedMotion, popScale, popOpacity]);

  const isInk = rule === "ink";
  const ruleAccent = isInk ? t.violet : t.amber;
  const plaqueBorder =
    verdictTone === "correct"
      ? t.mint
      : verdictTone === "wrong"
        ? t.coral
        : verdictTone === "timeout"
          ? t.amber
          : t.dark
            ? "rgba(182, 158, 255, 0.36)"
            : "rgba(120, 79, 212, 0.26)";
  const plaqueLip =
    verdictTone === "correct"
      ? t.mintLip
      : verdictTone === "wrong"
        ? t.coralLip
        : verdictTone === "timeout"
          ? t.amberLip
          : t.dark
            ? "rgba(8, 12, 34, 0.94)"
            : "#CFC5E8";

  return (
    <View
      style={[
        styles.prismPlaque,
        {
          backgroundColor: t.cardGlassStrong,
          borderColor: plaqueBorder,
          borderBottomColor: plaqueLip,
        },
      ]}
      testID={testID}>
      {/* Top luminous aurora ribbon + specular rim */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.prismAuroraBar,
          { pointerEvents: "none", backgroundColor: ruleAccent },
        ]}
      />
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.prismSpecular,
          { pointerEvents: "none", backgroundColor: t.rimHighlight },
        ]}
      />

      {/* Clear rule cue badge */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.ruleCueBadge,
          {
            backgroundColor: isInk ? t.violetSoft : t.amberSoft,
            borderColor: hexAlpha(ruleAccent, t.dark ? 0.5 : 0.38),
          },
        ]}>
        <View
          style={[styles.ruleCueDiamond, { backgroundColor: ruleAccent }]}
        />
        <Text
          style={[
            styles.ruleCueText,
            { color: isInk ? t.violetText : t.amberText },
          ]}>
          {isInk ? "MATCH INK COLOR" : "MATCH WORD"}
        </Text>
      </View>

      {/* Clean high-contrast center stage */}
      <View
        style={[
          styles.prismCenterWell,
          {
            backgroundColor: t.dark
              ? "rgba(11, 17, 42, 0.72)"
              : "#FFFFFF",
            borderColor: t.dark
              ? "rgba(182, 206, 255, 0.16)"
              : "rgba(214, 198, 232, 0.55)",
          },
        ]}>
        <Animated.View
          style={[
            styles.prismWordRow,
            {
              opacity: popOpacity,
              transform: [{ scale: popScale }],
            },
          ]}>
          {/* Distinct CVD-safe geometric micro-symbol paired 1:1 with ink color */}
          <Text
            testID={testId(GAME_ID, "stimulus-ink-symbol")}
            style={[styles.prismInkSymbol, { color: hexColor }]}
            importantForAccessibility="no-hide-descendants">
            {STROOP_COLOR_SYMBOL[inkColor]}
          </Text>
          <Text
            style={[styles.prismWord, { color: hexColor }]}
            accessibilityLabel={`Word: ${word}, ink color: ${inkColor}`}>
            {word}
          </Text>
        </Animated.View>
      </View>
    </View>
  );
}

/** Sculpted 2×2 Aurora jewel-tile answer deck. */
const AuroraJewelGrid = memo(function AuroraJewelGrid({
  onPress,
  disabled = false,
  testID,
}: {
  readonly onPress: (color: StroopColor) => void;
  readonly disabled?: boolean;
  readonly testID?: string;
}) {
  const t = useBrioTheme();
  const firstRow = STROOP_COLORS.slice(0, 2);
  const secondRow = STROOP_COLORS.slice(2, 4);

  return (
    <View
      style={[
        styles.jewelTray,
        {
          backgroundColor: t.surfaceAlt,
          borderColor: t.dark
            ? "rgba(176, 160, 255, 0.24)"
            : "rgba(196, 178, 158, 0.62)",
          borderTopColor: t.dark
            ? "rgba(6, 10, 28, 0.62)"
            : "rgba(170, 150, 128, 0.48)",
        },
      ]}
      testID={testID}>
      <View style={styles.jewelRow}>
        {firstRow.map((color) => (
          <AuroraJewelTile
            key={color}
            color={color}
            disabled={disabled}
            testID={`${testID}-${color}`}
            onPress={onPress}
          />
        ))}
      </View>
      <View style={styles.jewelRow}>
        {secondRow.map((color) => (
          <AuroraJewelTile
            key={color}
            color={color}
            disabled={disabled}
            testID={`${testID}-${color}`}
            onPress={onPress}
          />
        ))}
      </View>
    </View>
  );
});

const AuroraJewelTile = memo(function AuroraJewelTile({
  color,
  disabled,
  testID,
  onPress,
}: {
  readonly color: StroopColor;
  readonly disabled: boolean;
  readonly testID?: string;
  readonly onPress: (color: StroopColor) => void;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  // Deduplicate physical press-down (`onPressIn`) followed by finger-lift
  // (`onPress`) while preserving `onPress` fallback for accessibility/tests.
  const pressInHandledRef = useRef(false);

  const palette = t.dark ? JEWEL_DARK[color] : JEWEL_LIGHT[color];

  const handlePressIn = () => {
    if (disabled) return;
    if (!reducedMotion) {
      Animated.timing(scale, {
        toValue: 0.97,
        duration: 50,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }
    pressInHandledRef.current = true;
    onPress(color);
  };

  const handlePress = () => {
    if (disabled) return;
    if (pressInHandledRef.current) {
      pressInHandledRef.current = false;
      return;
    }
    onPress(color);
  };

  const handlePressOut = () => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    Animated.spring(scale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  return (
    <Animated.View
      style={[
        styles.jewelWrap,
        {
          opacity: disabled ? 0.5 : 1,
          transform: [{ scale }],
        },
      ]}>
      <Pressable
        testID={testID}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled}
        style={({ pressed }) => {
          const depressed = pressed && !disabled;
          return [
            styles.jewelTile,
            {
              backgroundColor: depressed ? palette.pressedFill : palette.fill,
              borderColor: palette.rim,
              borderBottomColor: palette.lip,
              borderBottomWidth: depressed ? JEWEL_LIP_PRESSED : JEWEL_LIP_IDLE,
              marginTop: depressed ? JEWEL_TRAVEL : 0,
              height: depressed ? JEWEL_HEIGHT - JEWEL_TRAVEL : JEWEL_HEIGHT,
            },
          ];
        }}
        accessibilityLabel={`Answer ${color}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}>
        {/* Specular top rim highlight */}
        <View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.jewelSpecular,
            { pointerEvents: "none", backgroundColor: palette.specular },
          ]}
        />
        <View style={styles.jewelBody}>
          {/* Sculpted color swatch medallion with distinct CVD-safe geometric symbol */}
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swatchMedallion,
              {
                pointerEvents: "none",
                backgroundColor: palette.medallionBg,
                borderColor: palette.medallionCore,
              },
            ]}>
            <Text
              testID={testID ? `${testID}-symbol` : undefined}
              style={[styles.swatchSymbol, { color: palette.ink }]}>
              {STROOP_COLOR_SYMBOL[color]}
            </Text>
          </View>
          <Text style={[styles.jewelLabel, { color: palette.ink }]}>
            {color}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
});

/** Sculpted Aurora rule-flip prism plaque. */
function AuroraFlipCuePlaque({
  newRule,
  testID,
}: {
  readonly newRule: AnswerRule;
  readonly testID?: string;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.94);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 6.5,
      tension: 250,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    pop.start();
    return () => pop.stop();
  }, [newRule, reducedMotion, scale]);

  const isInk = newRule === "ink";
  const accent = isInk ? t.violet : t.amber;
  const lip = isInk ? t.violetLip : t.amberLip;
  const ruleLabel = isInk ? "INK COLOR" : "WORD";
  const description = isInk
    ? "Tap the color the word is written in"
    : "Tap the color the word says";

  return (
    <Animated.View
      style={[
        styles.flipPlaque,
        {
          backgroundColor: t.cardGlassStrong,
          borderColor: hexAlpha(accent, t.dark ? 0.56 : 0.42),
          borderBottomColor: lip,
          transform: [{ scale }],
        },
      ]}
      testID={testID}
      accessibilityLabel={`Rule changed. Now answer the ${ruleLabel}.`}>
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.prismAuroraBar,
          { pointerEvents: "none", backgroundColor: accent },
        ]}
      />
      <View
        style={[
          styles.ruleCueBadge,
          {
            backgroundColor: isInk ? t.violetSoft : t.amberSoft,
            borderColor: hexAlpha(accent, t.dark ? 0.48 : 0.36),
          },
        ]}>
        <View style={[styles.ruleCueDiamond, { backgroundColor: accent }]} />
        <Text
          style={[
            styles.ruleCueText,
            { color: isInk ? t.violetText : t.amberText },
          ]}>
          RULE FLIP
        </Text>
      </View>
      <Text style={[styles.flipHeadline, { color: t.ink }]}>
        Answer the{" "}
        <Text style={[styles.flipAccent, { color: accent }]}>{ruleLabel}</Text>
      </Text>
      <Text style={[styles.flipDescription, { color: t.inkSecondary }]}>
        {description}
      </Text>
    </Animated.View>
  );
}

/** Sculpted instant emerald/coral/amber verdict banner below the prism plaque. */
function AuroraFeedbackBanner({
  correct,
  correctAnswer,
  responseTimeMs,
  timedOut = false,
  testID,
}: {
  readonly correct: boolean;
  readonly correctAnswer: StroopColor;
  readonly responseTimeMs: number;
  readonly timedOut?: boolean;
  readonly testID?: string;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.95);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 6.5,
      tension: 260,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    pop.start();
    return () => pop.stop();
  }, [correct, correctAnswer, responseTimeMs, timedOut, reducedMotion, scale]);

  const verdict =
    correct && !timedOut
      ? {
          title: "Correct!",
          icon: "check" as const,
          soft: t.mintSoft,
          accent: t.mint,
          lip: t.mintLip,
          titleColor: t.mintText,
        }
      : timedOut
        ? {
            title: "Time's up!",
            icon: "time" as const,
            soft: t.amberSoft,
            accent: t.amber,
            lip: t.amberLip,
            titleColor: t.amberText,
          }
        : {
            title: "Wrong!",
            icon: "close" as const,
            soft: t.coralSoft,
            accent: t.coral,
            lip: t.coralLip,
            titleColor: t.coralText,
          };

  const swatchPalette = t.dark ? JEWEL_DARK[correctAnswer] : JEWEL_LIGHT[correctAnswer];

  return (
    <Animated.View
      style={[
        styles.feedbackBanner,
        {
          backgroundColor: verdict.soft,
          borderColor: hexAlpha(verdict.accent, t.dark ? 0.56 : 0.42),
          borderBottomColor: verdict.lip,
          transform: [{ scale }],
        },
      ]}
      testID={testID}>
      <View
        style={[
          styles.feedbackMedallion,
          { backgroundColor: verdict.accent, borderColor: "rgba(255, 255, 255, 0.45)" },
        ]}
        importantForAccessibility="no-hide-descendants">
        <AppIcon name={verdict.icon} color="#FFFFFF" size={18} />
      </View>

      <View style={styles.feedbackCopy}>
        <Text style={[styles.feedbackTitle, { color: verdict.titleColor }]}>
          {verdict.title}
        </Text>
        {!correct && (
          <View style={styles.correctionRow}>
            <View
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.correctionDot,
                {
                  backgroundColor: swatchPalette.fill,
                  borderColor: swatchPalette.rim,
                },
              ]}
            />
            <Text style={[styles.feedbackCorrection, { color: t.inkSecondary }]}>
              It was {correctAnswer}
            </Text>
          </View>
        )}
      </View>

      <View
        style={[
          styles.msChip,
          {
            backgroundColor: t.cardGlassStrong,
            borderColor: t.border,
          },
        ]}>
        <Text style={[styles.msText, { color: t.ink }]}>
          {Math.round(responseTimeMs)}ms
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stageStack: {
    alignSelf: "stretch",
    gap: Spacing.twoHalf,
  },
  prismPlaque: {
    position: "relative",
    alignSelf: "stretch",
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 14,
    alignItems: "center",
    gap: 12,
    overflow: "hidden",
  },
  prismAuroraBar: {
    position: "absolute",
    top: 0,
    left: 26,
    right: 26,
    height: 3.5,
    borderBottomLeftRadius: 99,
    borderBottomRightRadius: 99,
  },
  prismSpecular: {
    position: "absolute",
    top: 2,
    left: 14,
    right: 14,
    height: 1.5,
    borderRadius: 99,
  },
  ruleCueBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1.25,
  },
  ruleCueDiamond: {
    width: 7,
    height: 7,
    borderRadius: 2,
    transform: [{ rotate: "45deg" }],
  },
  ruleCueText: {
    fontFamily: BrioFonts.mono,
    fontWeight: "800",
    fontSize: 11.5,
    lineHeight: 14,
    letterSpacing: 1.2,
  },
  prismCenterWell: {
    alignSelf: "stretch",
    minHeight: 124,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  prismWordRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  prismInkSymbol: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "800",
  },
  prismWord: {
    fontFamily: BrioFonts.display,
    fontWeight: "800",
    fontSize: 52,
    lineHeight: 60,
    letterSpacing: 2,
    textTransform: "uppercase",
    textAlign: "center",
  },
  jewelTray: {
    alignSelf: "stretch",
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 10,
    gap: 10,
  },
  jewelRow: {
    flexDirection: "row",
    gap: 10,
  },
  jewelWrap: {
    flex: 1,
    height: JEWEL_HEIGHT,
    minHeight: MIN_TOUCH_TARGET + 20,
    justifyContent: "flex-end",
  },
  jewelTile: {
    position: "relative",
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    overflow: "hidden",
  },
  jewelSpecular: {
    position: "absolute",
    top: 2,
    left: 9,
    right: 9,
    height: 3,
    borderRadius: 99,
  },
  jewelBody: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  swatchMedallion: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.75,
    alignItems: "center",
    justifyContent: "center",
  },
  swatchSymbol: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: "800",
    textAlign: "center",
  },
  jewelLabel: {
    fontFamily: BrioFonts.display,
    fontWeight: "800",
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: 1.3,
    textTransform: "uppercase",
  },
  flipPlaque: {
    position: "relative",
    alignSelf: "stretch",
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 20,
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: "center",
    gap: 10,
    overflow: "hidden",
  },
  flipHeadline: {
    fontFamily: BrioFonts.display,
    fontWeight: "800",
    fontSize: 25,
    lineHeight: 30,
    letterSpacing: -0.35,
    textAlign: "center",
  },
  flipAccent: {
    fontFamily: BrioFonts.display,
    fontWeight: "800",
    fontSize: 25,
    lineHeight: 30,
  },
  flipDescription: {
    fontFamily: BrioFonts.sans,
    fontSize: 14,
    lineHeight: 19,
    textAlign: "center",
    fontWeight: "400",
  },
  feedbackBanner: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
  },
  feedbackMedallion: {
    width: 36,
    height: 36,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  feedbackCopy: {
    flex: 1,
    gap: 3,
  },
  feedbackTitle: {
    fontFamily: BrioFonts.display,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: "800",
    letterSpacing: -0.15,
  },
  correctionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  correctionDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.25,
  },
  feedbackCorrection: {
    fontFamily: BrioFonts.sans,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "600",
  },
  msChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  msText: {
    fontFamily: BrioFonts.mono,
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    letterSpacing: 0.3,
  },
});
