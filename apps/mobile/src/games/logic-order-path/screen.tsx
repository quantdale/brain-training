/**
 * Order Path game screen.
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Order-Path-specific — the per-round expiry timer, item
 * selection against the solver, and the scoring/persistence pipeline.
 *
 * The route renders this component with no props; every prop is an optional
 * injection seam for deterministic tests.
 *
 * Timing comes from the injectable SDK monotonic clock (gameplay timing never
 * uses `Date.now()`; the wall clock only stamps session ids and the completion
 * timestamp). The round deadline lives in the reducer; the screen schedules one
 * timeout per active round segment via the host's pause-aware helper (pause
 * cancels it, resume re-schedules).
 */
import { AppIcon } from '@/components/ui/app-icon';
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { StyleSheet, View } from "react-native";

import {
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from "@/sdk";
import type {
  Clock,
  TutorialStore,
  XpRatingHook,
} from "@/sdk";
import { pipelineXpRatingHook } from "@/rating/xp-hook";
import { ThemedText } from "@/components/themed-text";
import { AnimatedNumber, useSafeBack } from "@/components/ui";
import { Countdown, GameButton, StatRow } from "@/components/game-ui";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
  useGameTimeout,
} from "@/components/game-host";
import type { GameHostView } from "@/components/game-host";

import { ConstraintList } from "./components/constraint-list";
import { QaPanel } from "./components/qa-panel";
import { Tutorial } from "./components/tutorial";
import {
  orderPathParamsFromProfile,
  sessionChallengeRating,
} from "./difficulty";
import { gameDefinition } from "./game-definition";
import {
  createOrderPathQaForceStateHooks,
  createOrderPathTutorialLifecycle,
} from "./hooks";
import { orderPathGameReducer } from "./reducer";
import { normalizeOrderPathResult } from "./scoring";
import {
  buildOrderPathRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistOrderPathSession,
} from "./session";
import type { SessionPersistence } from "./session";
import { GAME_ID, createInitialOrderPathState } from "./types";
import { SCORING_VERSION } from "./versions";

export interface OrderPathScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the pipeline-backed hook. */
  xpHook?: XpRatingHook;
}

export default function OrderPathScreen(props: OrderPathScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const theme = useTheme();
  const [state, dispatch] = useReducer(
    orderPathGameReducer,
    undefined,
    createInitialOrderPathState,
  );

  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      // Pause stays available on the expired-round feedback (roundResult) so
      // the session header's Pause control is never a dead affordance (F-10a).
      return (current.phase === "round" || current.phase === "roundResult") && !current.paused;
    },
    onPause: () => dispatch({ type: "pause", nowMs: clock.now() }),
  });

  const tutorial = useMemo(
    () => createOrderPathTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const qaHooks = useMemo(
    () => createOrderPathQaForceStateHooks(dispatch),
    [dispatch],
  );

  const params = state.profile
    ? orderPathParamsFromProfile(state.profile)
    : null;
  const inSession = state.phase === "round" || state.phase === "roundResult";

  // ---- Round expiry: one timeout per active round segment. Pause
  // deactivates the timer; resume re-schedules it from the deadline the
  // reducer rebuilt.
  const roundRemainingMs =
    state.phase === "round" && !state.paused && state.roundDeadlineMs !== null
      ? Math.max(0, state.roundDeadlineMs - clock.now())
      : 0;
  useGameTimeout(
    state.phase === "round" && !state.paused && state.roundDeadlineMs !== null,
    () => dispatch({ type: "expire-round", nowMs: clock.now() }),
    roundRemainingMs,
  );

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: "tutorial-open" });
    }
  }, [tutorial]);

  // ---- Session finalization: complete lifecycle, run scoring pipeline, persist.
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
    const resolvedParams = orderPathParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      resolvedParams.itemCount,
      resolvedParams.edgeDensityTarget,
    );

    const raw = buildOrderPathRawResult({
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
    const context = {
      gameId: GAME_ID,
      difficulty,
      durationMs: activeDurationMs,
    };
    const normalized = normalizeOrderPathResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    // Phase-2 seam: rating deltas are computed but unused while the shared
    // hook is a no-op.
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
      // The record's structured difficulty is authoritative for the shared
      // rating pipeline, so it must carry the final computed challenge rating
      // (SDK difficulty contract: adaptive starts at 0.5 and the game adjusts
      // it during play). The raw result keeps the same value for provenance.
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: "persistence-started" });
    void persistOrderPathSession(record, persistSession).then((outcome) => {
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
    state.forced,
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
      dispatch({ type: "resume", nowMs: clock.now() });
    }
  }, [clock, session, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleSelectItem = useCallback(
    (item: string) => {
      const current = stateRef.current;
      if (
        current.phase !== "round" ||
        current.paused ||
        current.roundDeadlineMs === null ||
        current.placedItems.includes(item)
      ) {
        return;
      }
      const nowMs = clock.now();
      if (nowMs > current.roundDeadlineMs) {
        return;
      }
      const action = { type: "select-item" as const, item, nowMs };
      const next = orderPathGameReducer(current, action);
      if (next === current) return;
      // Claim the placement synchronously: several distinct queued presses
      // may arrive before React commits, and a replay must stay silent while
      // the next new tile is judged against the newly advanced path.
      stateRef.current = next;
      liveAudioHaptics.feedback(next.roundCorrect ? "correct" : "wrong");
      dispatch(action);
    },
    [clock, dispatch],
  );

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: "start-session",
      seed,
      sessionId: identity.sessionId,
      // Wall-clock session stamp for diagnostics/persistence...
      startedAtMs: identity.startedAtMs,
      // ...while round timing uses the injectable monotonic clock so the
      // round-1 deadline and answer timing live on the same epoch as
      // select-item/expire-round.
      nowMs: clock.now(),
    });
  }, [clock, session, sessionSeed, dispatch]);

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
    tutorial.skipForQa(GAME_ID); // dev-only (assertDevOnly inside)
    dispatch({ type: "tutorial-close" });
  }, [tutorial, dispatch]);

  const view: GameHostView =
    state.phase === "intro" ? "intro" : state.phase === "results" ? "results" : "session";

  const roundResultMessage =
    state.roundOutcome === "correct"
      ? "Solved!"
      : state.roundOutcome === "timeout"
        ? "Time’s up"
        : "Not quite";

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
      header={
        <ThemedText
          type="subtitle"
          testID={testId(GAME_ID, "round", String(state.roundIndex + 1))}
         themeColor="stageInk">
          Round {state.roundIndex + 1}/{params?.rounds ?? 0}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={
        params !== null ? { value: state.roundIndex + 1, total: params.rounds } : undefined
      }
      qaPanel={<QaPanel hooks={qaHooks} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial
          onComplete={completeTutorial}
          onSkip={isDevBuild() ? skipTutorial : undefined}
        />
      }>
      {inSession ? (
        <>
          <View style={styles.scoreStrip}>
            <ThemedText type="small" themeColor="textSecondary">
              Score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeral"
              themeColor="text"
              testID={testId(GAME_ID, "score-live")}
            />
          </View>
          {state.currentRound !== null ? (
            <ConstraintList constraints={state.currentRound.constraints} />
          ) : null}

          {state.phase === "round" && state.currentRound !== null ? (
            <View style={styles.section}>
              <ThemedText type="caption" themeColor="textSecondary">
                Place each item in the only valid order.
              </ThemedText>
              {/* Display only: the reducer's monotonic deadline (null while
              paused, so resume remounts the bar at the true fraction). */}
              {!state.paused && state.roundDeadlineMs !== null && params !== null ? (
                <Countdown
                  key={`${state.sessionId}:${state.roundIndex}`}
                  deadlineMs={state.roundDeadlineMs}
                  windowMs={params.roundTimeMs}
                  clock={clock}
                  label="Time left"
                  testID={testId(GAME_ID, "countdown")}
                />
              ) : null}
              <View style={styles.placedRow}>
                {state.placedItems.map((item, i) => (
                  <ThemedText
                    key={i}
                    type="default"
                    testID={testId(GAME_ID, "placed", String(i))}
                  >
                    {i + 1}. {item}
                  </ThemedText>
                ))}
              </View>
              <View style={styles.items}>
                {state.currentRound.items.map((item) => (
                  <GameButton
                    key={item}
                    testID={testId(GAME_ID, "item", item)}
                    label={item}
                    disabled={state.placedItems.includes(item)}
                    onPress={() => handleSelectItem(item)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {state.phase === "roundResult" && state.currentRound !== null ? (
            <View
              style={styles.section}
              testID={testId(GAME_ID, "round-result")}
            >
              <View
                style={[
                  styles.verdict,
                  {
                    backgroundColor:
                      state.roundOutcome === "correct"
                        ? theme.successSoft
                        : state.roundOutcome === "timeout"
                          ? theme.warningSoft
                          : theme.dangerSoft,
                    borderColor:
                      state.roundOutcome === "correct"
                        ? theme.success
                        : state.roundOutcome === "timeout"
                          ? theme.warning
                          : theme.danger,
                  },
                ]}
                testID={testId(GAME_ID, "round-verdict")}>
                <View
                  style={[
                    styles.badge,
                    {
                      backgroundColor:
                        state.roundOutcome === "correct"
                          ? theme.success
                          : state.roundOutcome === "timeout"
                            ? theme.warning
                            : theme.danger,
                    },
                  ]}
                  importantForAccessibility="no-hide-descendants"
                  testID={testId(GAME_ID, "round-verdict-glyph")}>
                  <AppIcon name={state.roundOutcome === "correct" ? 'check' : state.roundOutcome === "timeout" ? 'time' : 'close'} color={state.roundOutcome === "correct"
                          ? theme.successOn
                          : state.roundOutcome === "timeout"
                            ? theme.warningOn
                            : theme.dangerOn} size={20} />
                </View>
                <ThemedText
                  type="headline"
                  themeColor={
                    state.roundOutcome === "correct"
                      ? "successText"
                      : state.roundOutcome === "timeout"
                        ? "warningText"
                        : "dangerText"
                  }
                  testID={testId(
                    GAME_ID,
                    state.roundOutcome === "correct"
                      ? "round-correct"
                      : state.roundOutcome === "timeout"
                        ? "round-timeout"
                        : "round-wrong",
                  )}
                >
                  {roundResultMessage}
                </ThemedText>
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  testID={testId(GAME_ID, "round-solution")}
                >
                  Solution: {state.currentRound.solution.join(" → ")}
                </ThemedText>
                {state.roundOutcome === "wrong" && state.selectedItem !== null ? (
                  <ThemedText
                    type="small"
                    themeColor="dangerText"
                    testID={testId(GAME_ID, "wrong-pick")}
                    accessibilityLabel={`Wrong pick: ${state.selectedItem}`}
                  >
                    Your last pick: {state.selectedItem}
                  </ThemedText>
                ) : null}
              </View>
              <GameButton
                testID={testId(GAME_ID, "next-round")}
                label="Next round"
                onPress={() =>
                  dispatch({ type: "next-round", nowMs: clock.now() })
                }
              />
            </View>
          ) : null}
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
          <View style={styles.finalScore}>
            <ThemedText type="small" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              themeColor="text"
              testID={testId(GAME_ID, "score-final")}
            />
          </View>
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.roundsPlayed > 0
                ? state.stats.roundsCorrect / state.stats.roundsPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, "accuracy")}
          />
          <StatRow
            label="Rounds correct"
            value={`${state.stats.roundsCorrect}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, "rounds-correct")}
          />
          <StatRow
            label="Best time"
            value={
              state.stats.bestRoundTimeMs === Number.POSITIVE_INFINITY
                ? "—"
                : `${(state.stats.bestRoundTimeMs / 1000).toFixed(1)}s`
            }
            testID={testId(GAME_ID, "best-time")}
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

const styles = StyleSheet.create({
  section: { gap: Spacing.three },
  placedRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  items: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  // Round verdict: soft verdict fill + verdict border + opaque glyph badge,
  // so the outcome reads on the dense board without leaning on hue.
  verdict: {
    gap: Spacing.three,
    alignItems: "center",
    borderRadius: Radii.large,
    borderWidth: 2,
    padding: Spacing.four,
  },
  // Opaque verdict badge: the icon/shape half of the verdict channel.
  badge: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  scoreStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  finalScore: {
    alignItems: "center",
    gap: Spacing.one,
  },
});
