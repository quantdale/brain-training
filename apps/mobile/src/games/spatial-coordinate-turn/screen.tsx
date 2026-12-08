/**
 * SpatialCoordinateTurnScreen — the Spatial Coordinate Turn game.
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Coordinate-Turn-specific — the choice-phase answer timing,
 * compass/options view, and the scoring/persistence pipeline.
 *
 * Round flow: intro → start → brief (read commands + compass; time-boxed per
 * tier — a countdown auto-transitions to answering, pausing freezes it) →
 * choice (options revealed) → select-answer → roundResult → next-round → …
 * The route renders this component with no props; every prop is an optional
 * injection seam for deterministic tests. Pause freezes the lifecycle timer;
 * the board is covered by the opaque `PauseOverlay` while paused.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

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
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { GameButton, StatRow } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameDeadlineTimeout,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { CompassView, CommandList, OptionArrow, OptionCoord } from './components/compass';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import {
  DEFAULT_BRIEF_BUDGET_MS,
  sessionChallengeRating,
  spatialCoordinateTurnParamsFromProfile,
} from './difficulty';
import { gameDefinition } from './game-definition';
import { createSpatialCoordinateTurnTutorialLifecycle } from './hooks';
import { gameReducer } from './reducer';
import { normalizeSpatialCoordinateTurnResult } from './scoring';
import {
  buildSessionRecord,
  buildSpatialCoordinateTurnRawResult,
  dbSessionPersister,
  persistSpatialCoordinateTurnSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialSpatialCoordinateTurnState } from './types';
import type { Dir, SpatialCoordinateTurnAction, SpatialCoordinateTurnRound } from './types';
import { SCORING_VERSION } from './versions';

export interface SpatialCoordinateTurnScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the pipeline-backed optimistic hook. */
  xpHook?: XpRatingHook;
}

/** Polling only paces the UI; the lifecycle measures active study time. */
const PACING_STEP_MS = 100;

export default function SpatialCoordinateTurnScreen(
  props: SpatialCoordinateTurnScreenProps = {},
) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession: persisterProp = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, reactDispatch] = useReducer(gameReducer, undefined, createInitialSpatialCoordinateTurnState);

  const stateRef = useRef(state);
  // Claim accepted transitions before React commits: queued presses must not
  // produce duplicate feedback or carry an old cue into the next round.
  const dispatch = useCallback((action: SpatialCoordinateTurnAction) => {
    const current = stateRef.current;
    const next = gameReducer(current, action);
    if (next === current) return false;
    stateRef.current = next;
    reactDispatch(action);
    return true;
  }, []);
  const inputEpoch = state.inputEpoch;
  /** Lifecycle active elapsed time when the choice became visible. */
  const choiceStartedAtRef = useRef(0);
  const briefStartedAtRef = useRef(0);
  // A poll snapshot belongs to one displayed round; a new round derives its
  // initial countdown from its budget without an effect-driven state reset.
  const [briefCountdown, setBriefCountdown] = useState<{
    sessionId: string | null;
    roundIndex: number;
    remainingMs: number;
  } | null>(null);

  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'brief' ||
          current.phase === 'choice' ||
          current.phase === 'roundResult') &&
        !current.paused &&
        current.round !== null
      );
    },
    onPause: () => dispatch({ type: 'pause' }),
  });
  const readActiveTime = session.elapsedMs;
  const activeClock = useMemo<Clock>(() => ({ now: readActiveTime }), [readActiveTime]);

  const tutorial = useMemo(() => createSpatialCoordinateTurnTutorialLifecycle(tutorialStore), [tutorialStore]);
  const forceWin = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-win' }); }, [dispatch]);
  const forceLose = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-lose' }); }, [dispatch]);

  const params = state.profile !== null ? spatialCoordinateTurnParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 0;
  const briefBudgetMs = params?.briefBudgetMs ?? DEFAULT_BRIEF_BUDGET_MS;
  const briefRemainingMs = briefCountdown?.sessionId === state.sessionId && briefCountdown?.roundIndex === state.roundIndex
    ? briefCountdown.remainingMs
    : briefBudgetMs;
  const inSession = state.phase === 'brief' || state.phase === 'choice' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  // The same active anchor survives pauses; starting a new session at round 0
  // resets it too. Paused time is excluded by the shared lifecycle itself.
  useEffect(() => {
    if (state.phase === 'choice') {
      choiceStartedAtRef.current = readActiveTime();
    }
  }, [state.phase, state.roundIndex, state.sessionId, readActiveTime]);

  // Reset the per-round brief budget when a new brief phase begins.
  useEffect(() => {
    if (state.phase === 'brief') {
      briefStartedAtRef.current = readActiveTime();
    }
  }, [state.phase, state.roundIndex, state.sessionId, readActiveTime]);

  // Brief-phase study window: a generous per-tier budget of ACTIVE (non-paused)
  // time. Dropped/late polls and fractional pauses do not alter the budget.
  useGameInterval(
    state.phase === 'brief' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'brief' || current.paused || session.status() !== 'active' || inputEpoch !== stateRef.current.inputEpoch) return;
      const remaining = Math.max(0, briefBudgetMs - (session.elapsedMs() - briefStartedAtRef.current));
      setBriefCountdown({ sessionId: current.sessionId, roundIndex: current.roundIndex, remainingMs: remaining });
      if (remaining <= 0) {
        dispatch({ type: 'brief-tick' });
      }
    },
    PACING_STEP_MS,
  );

  // Polling updates the countdown; this deadline closes the fractional gap
  // between polls after a pause. Both read the same active lifecycle clock.
  useGameDeadlineTimeout(
    state.phase === 'brief' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'brief' || current.paused || session.status() !== 'active' || inputEpoch !== stateRef.current.inputEpoch) return;
      if (session.elapsedMs() - briefStartedAtRef.current >= briefBudgetMs) {
        setBriefCountdown({ sessionId: current.sessionId, roundIndex: current.roundIndex, remainingMs: 0 });
        dispatch({ type: 'brief-tick' });
      }
    },
    briefBudgetMs,
    activeClock,
    `${state.sessionId ?? 'idle'}:brief:${state.roundIndex}`,
  );

  // First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatch]);

  // Session finalization: complete the lifecycle, run the SDK scoring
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
    const resolvedParams = spatialCoordinateTurnParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.reachedTuning ?? undefined,
    );

    const raw = buildSpatialCoordinateTurnRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      adaptiveReached: state.reachedTuning ?? undefined,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeSpatialCoordinateTurnResult(raw, context);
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
    void persistSpatialCoordinateTurnSession(record, persisterProp).then((outcome) => {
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
    state.reachedTuning,
    session,
    xpHook,
    persisterProp,
    dispatch,
  ]);

  // Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatch({ type: 'resume' });
    }
  }, [session, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleSelectAnswer = useCallback(
    (index: number) => {
      const current = stateRef.current;
      if (current.phase !== 'choice' || current.paused || session.status() !== 'active' || inputEpoch !== stateRef.current.inputEpoch || !Number.isInteger(index) || current.round === null || index < 0 || index >= current.round.options.length) {
        return;
      }
      const answerMs = Math.max(0, session.elapsedMs() - choiceStartedAtRef.current);
      if (!dispatch({ type: 'select-answer', index, answerMs })) return;
      if (index === current.round?.correctIndex) {
        liveAudioHaptics.playSfx('spatial-answer-correct');
        liveAudioHaptics.haptic('light');
      } else {
        liveAudioHaptics.playSfx('spatial-answer-wrong');
        liveAudioHaptics.haptic('warning');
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
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, dispatch]);

  const handleRestart = handleStart;

  // Tutorial controls.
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

  const forceTimeout = useCallback(() => {
    assertDevOnly();
    dispatch({ type: 'qa/force-timeout' });
  }, [dispatch]);

  const accuracyPct =
    state.stats.roundsPlayed > 0
      ? Math.round((state.stats.correctPicks / state.stats.roundsPlayed) * 100)
      : 0;
  const positionAccuracyPct =
    state.stats.positionTrials > 0
      ? Math.round((state.stats.positionCorrect / state.stats.positionTrials) * 100)
      : 0;

  const renderOptions = (round: SpatialCoordinateTurnRound) => {
    const disabled = state.phase !== 'choice';
    if (round.task === 'heading') {
      return (round.options as readonly Dir[]).map((dir, i) => (
        <OptionArrow
          key={dir}
          dir={dir}
          index={i}
          selected={state.selectedOptionIndex === i}
          correct={state.phase === 'roundResult' && i === round.correctIndex}
          disabled={disabled}
          onPress={() => handleSelectAnswer(i)}
        />
      ));
    }
    return round.options.map((coord, i) => (
      <OptionCoord
        key={i}
        coord={coord}
        index={i}
        selected={state.selectedOptionIndex === i}
        correct={state.phase === 'roundResult' && i === round.correctIndex}
        disabled={disabled}
        onPress={() => handleSelectAnswer(i)}
      />
    ));
  };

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
          {`Round ${state.roundIndex + 1}/${rounds}`}
        </ThemedText>
      }
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      score={String(Math.round(state.stats.score))}
      qaPanel={
        <QaPanel
          onForceWin={forceWin}
          onForceLose={forceLose}
          onForceTimeout={forceTimeout}
        />
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession && state.round !== null ? (
        <>
          <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'task-label')}>
            {state.round.task === 'heading' ? 'Which way are you facing?' : 'Where did you end up?'}
          </ThemedText>

          <CompassView
            heading={state.round.startDir}
            testID={testId(GAME_ID, 'compass')}
          />
          <CommandList
            commands={state.round.commands}
            directions={state.round.directions}
            testID={testId(GAME_ID, 'command-list')}
          />

          {state.phase === 'brief' ? (
            <>
              {briefRemainingMs !== null ? (
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  testID={testId(GAME_ID, 'brief-countdown')}>
                  {`Answers in ${Math.ceil(briefRemainingMs / 1000)}s`}
                </ThemedText>
              ) : null}
              <GameButton
                testID={testId(GAME_ID, 'choice-begin')}
                label="Show answers"
                onPress={handleNextRound}
              />
            </>
          ) : null}
          {state.phase === 'choice' ? (
            <View style={styles.scoreRow}>
              <ThemedText type="caption" themeColor="textSecondary">
                Score
              </ThemedText>
              <AnimatedNumber
                value={state.stats.score}
                type="numeral"
                testID={testId(GAME_ID, 'score-live')}
              />
            </View>
          ) : null}

          {state.phase === 'choice' || state.phase === 'roundResult' ? (
            <View style={styles.optionRow} testID={testId(GAME_ID, 'options')}>
              {renderOptions(state.round)}
            </View>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              <ThemedText
                type="headline"
                themeColor={state.roundOutcome === 'correct' ? 'successText' : 'dangerText'}
                testID={testId(GAME_ID, state.roundOutcome === 'correct' ? 'round-correct' : 'round-wrong')}>
                {state.roundOutcome === 'correct' ? 'Correct!' : 'Wrong!'}
              </ThemedText>
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                onPress={handleNextRound}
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
          <AnimatedNumber
            value={state.stats.score}
            type="numeralLg"
            testID={testId(GAME_ID, 'score-animated')}
          />
          <StatRow
            label="Accuracy"
            value={`${accuracyPct}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Speed"
            value={`${Math.round(
              (state.stats.scoredPicks > 0 ? state.stats.totalResponseMs / state.stats.scoredPicks : 0),
            )} ms`}
            testID={testId(GAME_ID, 'speed')}
          />
          <StatRow
            label="Position trials"
            value={
              state.stats.positionTrials > 0
                ? `${positionAccuracyPct}% (${state.stats.positionCorrect}/${state.stats.positionTrials})`
                : '—'
            }
            testID={testId(GAME_ID, 'position-accuracy')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Mistakes"
            value={String(state.stats.mistakes)}
            testID={testId(GAME_ID, 'mistakes')}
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
  optionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'center',
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
});
