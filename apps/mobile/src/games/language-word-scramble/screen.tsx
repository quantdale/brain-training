/**
 * WordScrambleScreen — the Word Scramble game.
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Word-Scramble-specific — option selection/submit handling,
 * option visuals, and the scoring/persistence pipeline.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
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
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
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

import { OptionButton } from './components/option-button';
import { QaPanel } from './components/qa-panel';
import { ScrambledDisplay } from './components/scrambled-display';
import { Tutorial } from './components/tutorial';
import { wordScrambleParamsFromProfile, sessionChallengeRating } from './difficulty';
import { gameDefinition } from './game-definition';
import { createWordScrambleQaForceStateHooks, createWordScrambleTutorialLifecycle } from './hooks';
import { wordScrambleGameReducer } from './reducer';
import { normalizeWordScrambleResult } from './scoring';
import {
  buildWordScrambleRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistWordScrambleSession,
} from './session';
import type { SessionPersistence } from './session';
import { SCORING_VERSION } from './versions';
import { ownsContinuation, GAME_ID, createInitialWordScrambleState } from './types';
import type { WordScrambleAction } from './types';

export interface WordScrambleScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the pipeline hook for optimistic display parity. */
  xpHook?: XpRatingHook;
}

export default function WordScrambleScreen(props: WordScrambleScreenProps = {}) {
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
    wordScrambleGameReducer,
    undefined,
    createInitialWordScrambleState,
  );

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
  const dispatchContinuation = useCallback((action: WordScrambleAction) => {
    stateRef.current = wordScrambleGameReducer(stateRef.current, action);
    dispatch(action);
  }, [dispatch]);
  // Keep a ref of the latest state for event handlers.
  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'play' || current.phase === 'roundResult') && !current.paused;
    },
    onPause: () => dispatchContinuation({ type: 'pause' }),
  });

  const { status: readStatus, isCurrentSession } = session;
  const renderedContinuation = useMemo(() => ({
    sessionId: state.sessionId, roundIndex: state.roundIndex,
    phase: state.phase, epoch: state.continuationEpoch,
  }), [state.sessionId, state.roundIndex, state.phase, state.continuationEpoch]);
  const ownsRenderedInput = useCallback(() =>
    readStatus() === 'active' && isCurrentSession(renderedContinuation.sessionId) &&
    ownsContinuation(stateRef.current, renderedContinuation), [renderedContinuation, readStatus, isCurrentSession]);
  const handleContinue = () => {
    if (session.status() !== 'active' || !session.isCurrentSession(renderedContinuation.sessionId)) {
      return;
    }
    const current = stateRef.current;
    const action: WordScrambleAction = {
      type: 'next-round', stamp: renderedContinuation,
    };
    const next = wordScrambleGameReducer(current, action);
    if (next === current) return;
    stateRef.current = next;
    dispatch(action);
  };

  const tutorial = useMemo(() => createWordScrambleTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createWordScrambleQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? wordScrambleParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 5;
  const inSession =
    state.phase === 'play' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatchContinuation({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatchContinuation]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline, and persist atomically. `claimFinalize()` guards against double
  // submission (once per session).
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
    const resolvedParams = wordScrambleParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, resolvedParams.optionsCount);

    const raw = buildWordScrambleRawResult({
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
    const normalized = normalizeWordScrambleResult(raw, context);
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
    void persistWordScrambleSession(record, persistSession).then((outcome) => {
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

  const handleSelectOption = useCallback(
    (index: number, event?: GestureResponderEvent) => {
      if (!ownsRenderedInput() || !claimPress(event)) return;
      const current = stateRef.current;
      if (current.phase !== 'play' || current.paused || current.submitted) {
        return;
      }
      dispatchContinuation({ type: 'select-option', index });
    },
    [dispatchContinuation, ownsRenderedInput, claimPress],
  );

  const handleSubmit = useCallback((event?: GestureResponderEvent) => {
    if (!ownsRenderedInput() || !claimPress(event)) return;
    const current = stateRef.current;
    if (current.phase !== 'play' || current.paused || current.submitted) {
      return;
    }
    const action: WordScrambleAction = { type: 'submit-answer' };
    const next = wordScrambleGameReducer(current, action);
    if (next === current) return;
    stateRef.current = next;
    dispatch(action);
    if (current.currentRound !== null) {
      const correct = current.selectedIndex === current.currentRound.correctIndex;
      if (correct) {
        liveAudioHaptics.playSfx('memory-tile-correct');
        liveAudioHaptics.haptic('light');
      } else {
        liveAudioHaptics.playSfx('memory-tile-wrong');
        liveAudioHaptics.haptic('warning');
      }
    }

  }, [dispatch, ownsRenderedInput, claimPress]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.sessionId !== renderedContinuation.sessionId || current.phase !== renderedContinuation.phase ||
        current.roundIndex !== renderedContinuation.roundIndex ||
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
    tutorial.skipForQa(GAME_ID);
    dispatchContinuation({ type: 'tutorial-close' });
  }, [tutorial, dispatchContinuation]);

  // ---- Option visual state for the current round. Stable across re-renders:
  // depends only on round-transition state (no per-tick timer drives this screen).
  const optionVisualFor = useCallback(
    (index: number): 'idle' | 'selected' | 'correct' | 'wrong' => {
      if (state.phase === 'play') {
        return index === state.selectedIndex ? 'selected' : 'idle';
      }
      if (state.phase === 'roundResult' && state.currentRound !== null) {
        if (index === state.currentRound.correctIndex) {
          return 'correct';
        }
        if (index === state.selectedIndex && state.roundOutcome === 'failed') {
          return 'wrong';
        }
      }
      return 'idle';
    },
    [state.phase, state.selectedIndex, state.roundOutcome, state.currentRound],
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
        <ThemedText type="subtitle" testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'play' && state.currentRound !== null ? (
            <>
              <View style={styles.scoreRow}>
                <ThemedText type="caption" themeColor="textSecondary">
                  Score
                </ThemedText>
                <AnimatedNumber
                  value={state.stats.score}
                  type="numeral"
                  testID={testId(GAME_ID, 'score', 'live')}
                />
              </View>
              <ScrambledDisplay
                scrambled={state.currentRound.scrambled}
                category={state.currentRound.category}
              />
              <View style={styles.optionsGrid}>
                {state.currentRound.options.map((option, i) => (
                  <OptionButton
                    key={`${state.roundIndex}-${i}`}
                    index={i}
                    label={option}
                    visual={optionVisualFor(i)}
                    onPressOption={handleSelectOption}
                  />
                ))}
              </View>
              <GameButton
                testID={testId(GAME_ID, 'submit')}
                label="Submit"
                disabled={state.selectedIndex < 0}
                onPress={handleSubmit}
              />
            </>
          ) : null}

          {state.phase === 'roundResult' && state.currentRound !== null ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              <ThemedText
                type="headline"
                themeColor={state.roundOutcome === 'passed' ? 'successText' : 'dangerText'}
                testID={testId(GAME_ID, state.roundOutcome === 'passed' ? 'round-passed' : 'round-failed')}>
                {state.roundOutcome === 'passed' ? 'Correct!' : 'Wrong!'}
              </ThemedText>
              {/* The prompt stays mounted through feedback (read-only): the
              scrambled stem is never covered by the verdict. */}
              <ScrambledDisplay
                scrambled={state.currentRound.scrambled}
                category={state.currentRound.category}
              />
              <View
                style={[
                  styles.feedback,
                  {
                    backgroundColor:
                      state.roundOutcome === 'passed' ? theme.successSoft : theme.dangerSoft,
                  },
                ]}
                testID={testId(GAME_ID, 'round-feedback')}>
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  testID={testId(GAME_ID, 'round-answer-reveal')}>
                  Answer: {state.currentRound.answer}
                </ThemedText>
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  testID={testId(GAME_ID, 'round-why')}>
                  {`"${state.currentRound.scrambled}" unscrambles to "${state.currentRound.answer}"`}
                </ThemedText>
              </View>
              <View style={styles.optionsGrid}>
                {state.currentRound.options.map((option, i) => (
                  <OptionButton
                    key={`result-${state.roundIndex}-${i}`}
                    index={i}
                    label={option}
                    visual={optionVisualFor(i)}
                    disabled
                    onPressOption={handleSelectOption}
                  />
                ))}
              </View>
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                onPress={handleContinue}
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
          <View style={styles.resultsScore}>
            <ThemedText type="caption" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              testID={testId(GAME_ID, 'score', 'animated')}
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
            label="Longest word"
            value={String(state.stats.longestWord)}
            testID={testId(GAME_ID, 'longest-word')}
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
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'center',
  },
  // HUD-adjacent live score: caption + tabular numeral, never covering play.
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  // Inline verdict panel (PATTERNS-PLAY 7): compact, below the verdict
  // headline and above the options — the scrambled stem above stays mounted,
  // so the prompt is never covered.
  feedback: {
    gap: Spacing.one,
    borderRadius: Radii.medium,
    paddingVertical: Spacing.twoHalf,
    paddingHorizontal: Spacing.three,
  },
  // Results hero: the animated final score above the metric rows.
  resultsScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
