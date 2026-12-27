import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { StyleSheet, View } from "react-native";

import {
  assertDevOnly,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from "@/sdk";
import type { Clock, TutorialStore, XpRatingHook } from "@/sdk";
import { pipelineXpRatingHook } from "@/rating/xp-hook";
import { ThemedText } from "@/components/themed-text";
import { AnimatedNumber, useSafeBack } from "@/components/ui";
import { StatRow } from "@/components/game-ui";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from "@/components/game-host";
import type { GameHostView } from "@/components/game-host";

import { GameButton } from "./components/button";
import { GridBoard, CommandList, buildBoardAccessibilityLabel } from "./components/grid";
import type { GridMarker } from "./components/grid";
import { QaPanel } from "./components/qa-panel";
import { Tutorial } from "./components/tutorial";
import { paramsFromProfile, sessionChallengeRating } from "./difficulty";
import { gameDefinition } from "./game-definition";
import {
  createSpatialGridNavTutorialLifecycle,
} from "./hooks";
import { gameReducer } from "./reducer";
import { normalizeSpatialGridNavResult } from "./scoring";
import {
  buildRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistSpatialGridNavSession,
} from "./session";
import type { SessionPersistence } from "./session";
import { GAME_ID, cellsEqual, createInitialState } from "./types";
import type { Cell, SpatialGridNavAction } from './types';
import { SCORING_VERSION } from "./versions";

export interface SpatialGridNavScreenProps {
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  persistSession?: SessionPersistence;
  xpHook?: XpRatingHook;
}

export default function SpatialGridNavScreen(
  props: SpatialGridNavScreenProps = {},
) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const theme = useTheme();
  const goBack = useSafeBack('/games');
  const [state, reactDispatch] = useReducer(
    gameReducer,
    undefined,
    createInitialState,
  );

  const stateRef = useRef(state);
  const dispatch = useCallback((action: SpatialGridNavAction) => {
    const current = stateRef.current;
    const next = gameReducer(current, action);
    if (next === current) return false;
    stateRef.current = next;
    reactDispatch(action);
    return true;
  }, []);
  const inputEpoch = state.inputEpoch;
  const choiceStartedAtRef = useRef(0);

  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === "trialActive" || current.phase === "trialResult") &&
        !current.paused &&
        current.round !== null
      );
    },
    onPause: () => dispatch({ type: "pause" }),
  });
  const readActiveTime = session.elapsedMs;

  const tutorial = useMemo(
    () => createSpatialGridNavTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const forceWin = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-win' }); }, [dispatch]);
  const forceLose = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-lose' }); }, [dispatch]);

  const params =
    state.profile !== null ? paramsFromProfile(state.profile) : null;
  const side = params?.gridSide ?? 5;
  const rounds = params?.rounds ?? 0;
  const inSession =
    state.phase === "trialActive" || state.phase === "trialResult";
  const isLastRound = state.roundIndex + 1 >= rounds;

  useEffect(() => {
    if (state.phase === "trialActive") {
      choiceStartedAtRef.current = readActiveTime();
    }
  }, [state.phase, state.roundIndex, state.sessionId, readActiveTime]);

  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: "tutorial-open" });
    }
  }, [tutorial, dispatch]);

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
    const resolvedParams = paramsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      resolvedParams.gridSide,
    );

    const raw = buildRawResult({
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
    const normalized = normalizeSpatialGridNavResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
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
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: "persistence-started" });
    void persistSpatialGridNavSession(record, persistSession).then((outcome) => {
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
    dispatch,
  ]);

  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatch({ type: "resume" });
    }
  }, [session, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTapCell = useCallback(
    (cell: Cell) => {
      const current = stateRef.current;
      if (
        current.phase !== "trialActive" ||
        current.paused ||
        session.status() !== 'active' ||
        inputEpoch !== stateRef.current.inputEpoch ||
        current.round === null
      ) {
        return;
      }
      const answerMs = Math.max(0, session.elapsedMs() - choiceStartedAtRef.current);
      if (!dispatch({ type: "tap-cell", cell, responseMs: answerMs })) return;
      if (cellsEqual(cell, current.round.finalCell)) {
        liveAudioHaptics.playSfx("spatial-answer-correct");
        liveAudioHaptics.haptic("light");
      } else {
        liveAudioHaptics.playSfx("spatial-answer-wrong");
        liveAudioHaptics.haptic("warning");
      }
    },
    [session, inputEpoch, dispatch],
  );

  const handleNextRound = useCallback(() => {
    const current = stateRef.current;
    if (current.paused || session.status() !== 'active' || inputEpoch !== stateRef.current.inputEpoch) return;
    dispatch({ type: 'next-round' });
  }, [session, inputEpoch, dispatch]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: "start-session",
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, dispatch]);

  const handleRestart = handleStart;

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

  const forceTimeout = useCallback(() => {
    assertDevOnly();
    dispatch({ type: "qa/force-timeout" });
  }, [dispatch]);

  const accuracyPct =
    state.stats.roundsPlayed > 0
      ? Math.round((state.stats.correctPicks / state.stats.roundsPlayed) * 100)
      : 0;
  const hardAccuracyPct =
    state.stats.hardPlayed > 0
      ? Math.round((state.stats.hardCorrect / state.stats.hardPlayed) * 100)
      : 0;

  const resultMarkers = (() => {
    if (state.phase !== "trialResult" || state.round === null) return [];
    const markers: GridMarker[] = [
      {
        cell: state.round.finalCell,
        color: theme.successSoft,
        border: theme.success,
        icon: 'check',
        iconColor: theme.success,
      },
    ];
    const picked =
      state.selectedCell ??
      (state.selectedOptionIndex !== null
        ? state.round.options[state.selectedOptionIndex] ?? null
        : null);
    if (picked !== null && !cellsEqual(picked, state.round.finalCell)) {
      markers.push({
        cell: picked,
        color: theme.dangerSoft,
        border: theme.danger,
        icon: 'close',
        iconColor: theme.danger,
      });
    }
    return markers;
  })();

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
      header={
        <ThemedText
          type="subtitle"
          testID={testId(GAME_ID, "round", String(state.roundIndex + 1))}
         themeColor="stageInk">
          {`Round ${state.roundIndex + 1}/${rounds}`}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={
        <QaPanel
          onForceWin={forceWin}
          onForceLose={forceLose}
          onForceTimeout={forceTimeout}
        />
      }
      qaPanelPosition="above"
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial
          onComplete={completeTutorial}
          onSkip={isDevBuild() ? skipTutorial : undefined}
        />
      }>
      {inSession && state.round !== null ? (
        <>
          {!state.paused ? (
            <>
              <ThemedText
                type="small"
                themeColor="textSecondary"
                testID={testId(GAME_ID, "tap-prompt")}>
                Tap the final cell on the grid
              </ThemedText>
              <GridBoard
                side={side}
                start={state.round.start}
                startDir={state.round.startDir}
                obstacles={state.round.obstacles}
                path={state.round.path}
                revealPath={state.phase === "trialResult"}
                markers={resultMarkers}
                onPressCell={handleTapCell}
                disabled={state.phase === "trialResult"}
                testID={testId(GAME_ID, "grid")}
                accessibilityLabel={buildBoardAccessibilityLabel(
                  side,
                  state.round.start,
                  state.round.startDir,
                  state.round.obstacles.length,
                )}
              />
              <CommandList
                commands={state.round.commands}
                directions={state.round.directions}
                testID={testId(GAME_ID, "command-list")}
              />
            </>
          ) : null}

          {state.phase === "trialResult" ? (
            <View
              style={styles.section}
              testID={testId(GAME_ID, "round-result")}
            >
              <ThemedText
                type="headline"
                themeColor={
                  state.roundOutcome === "correct" ? "successText" : "dangerText"
                }
                testID={testId(
                  GAME_ID,
                  state.roundOutcome === "correct"
                    ? "round-correct"
                    : "round-wrong",
                )}
              >
                {state.roundOutcome === "correct" ? "Correct!" : "Wrong!"}
              </ThemedText>
              <GameButton
                testID={testId(GAME_ID, "next-round")}
                label={isLastRound ? "See results" : "Next round"}
                onPress={handleNextRound}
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
          <AnimatedNumber
            value={state.stats.score}
            type="numeralLg"
            testID={testId(GAME_ID, "score-animated")}
          />
          <StatRow
            label="Accuracy"
            value={`${accuracyPct}%`}
            testID={testId(GAME_ID, "accuracy")}
          />
          <StatRow
            label="Speed"
            value={`${Math.round(state.stats.scoredPicks > 0 ? state.stats.totalResponseMs / state.stats.scoredPicks : 0)} ms`}
            testID={testId(GAME_ID, "speed")}
          />
          <StatRow
            label="Long sequences"
            value={`${hardAccuracyPct}%`}
            testID={testId(GAME_ID, "long-sequences")}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, "best-streak")}
          />
          <StatRow
            label="Mistakes"
            value={String(state.stats.mistakes)}
            testID={testId(GAME_ID, "mistakes")}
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
  section: {
    gap: Spacing.three,
  },
});
