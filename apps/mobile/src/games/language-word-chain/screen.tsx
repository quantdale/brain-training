/**
 * WordChainScreen — the Word Chain game.
 *
 * GameHost-based slice: shared session lifecycle, auto-pause, tutorial/QA
 * gating, intro/pause/results chrome and the Android back-guard live in
 * `@/components/game-host`; this module keeps only what is Word-Chain-
 * specific — the reducer wiring, the per-chain expiry timer, the chain view,
 * and the scoring/persistence pipeline.
 *
 * Pause semantics: pausing freezes the chain deadline (the reducer nulls it
 * and stores the remaining budget; resume rebuilds it) and tears down the
 * expiry timer; resume re-arms it for the remainder. The board is covered by
 * the opaque shared `PauseOverlay` and hidden from the accessibility tree so
 * the chain cannot be studied during a pause.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  assertDevOnly,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import type {
  Clock,
  TutorialStore,
  XpRatingHook,
} from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { Countdown, StatRow } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { GameButton } from './components/button';
import { Option } from './components/option';
import type { OptionVisualState } from './components/option';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import {
  wordChainParamsFromProfile,
  sessionChallengeRating,
} from './difficulty';
import { gameDefinition } from './game-definition';
import {
  createWordChainTutorialLifecycle,
} from './hooks';
import { wordChainReducer } from './reducer';
import { normalizeWordChainResult } from './scoring';
import {
  buildWordChainRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistWordChainSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialLanguageWordChainState } from './types';
import type { LanguageWordChainAction, WordChainCueStamp } from './types';
import { SCORING_VERSION } from './versions';

export interface WordChainScreenProps {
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

export default function WordChainScreen(props: WordChainScreenProps = {}) {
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
    wordChainReducer,
    undefined,
    createInitialLanguageWordChainState,
  );

  const stateRef = useRef(state);
  // A new link is unseen until the next render. Claim the transition now and
  // require the displayed step's stamp, instead of accepting queued old options.
  const dispatch = useCallback((action: LanguageWordChainAction) => {
    const current = stateRef.current;
    const next = wordChainReducer(current, action);
    if (next === current) return null;
    stateRef.current = next;
    reactDispatch(action);
    return next;
  }, []);
  const cue = useMemo<WordChainCueStamp>(() => ({ sessionId: state.sessionId, roundIndex: state.roundIndex, inputEpoch: state.inputEpoch }), [state.sessionId, state.roundIndex, state.inputEpoch]);

  useEffect(() => {
    stateRef.current = state;
  });

  // Only the question phase pauses (round result has no running clock).
  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      // Pause stays available on the expired-round feedback (roundResult) so
      // the session header's Pause control is never a dead affordance (F-10a).
      return (current.phase === 'question' || current.phase === 'roundResult') && !current.paused;
    },
    onPause: () => dispatch({ type: 'pause', nowMs: session.elapsedMs() }),
  });
  const readActiveTime = session.elapsedMs;
  // The reducer's deadline lives on the session's active-time axis (paused
  // segments excluded), so the display countdown reads that axis too.
  const activeTimeClock = useMemo<Clock>(() => ({ now: readActiveTime }), [readActiveTime]);
  const readStatus = session.status;

  const tutorial = useMemo(
    () => createWordChainTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const forceWin = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-win' }); }, [dispatch]);
  const forceLose = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-lose' }); }, [dispatch]);
  const forceTimeout = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-timeout' }); }, [dispatch]);

  const rounds = state.params?.rounds ?? 6;
  const budgetSeconds = Math.max(1, Math.round(state.roundBudgetMs / 1000));
  const inSession = state.phase === 'question' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;
  // Hoisted so the JSX below can narrow without non-null assertions.
  const round = state.currentRound;
  const activeStep =
    state.phase === 'question' && round !== null
      ? (round.steps[state.currentStepIndex] ?? null)
      : null;

  // ---- Chain expiry: one timer per question phase; paused deactivates it
  // (the reducer nulls the deadline) and resume re-arms it for the remainder.
  useEffect(() => {
    if (state.phase !== 'question' || state.paused || state.roundDeadlineMs === null) return;
    const deadlineMs = state.roundDeadlineMs;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const expire = () => {
      const current = stateRef.current;
      if (stopped || readStatus() !== 'active' || current.paused || current.sessionId !== cue.sessionId || current.roundIndex !== cue.roundIndex || current.inputEpoch !== cue.inputEpoch) return;
      const nowMs = readActiveTime();
      const remainingMs = deadlineMs - nowMs;
      if (remainingMs > 0) timer = setTimeout(expire, remainingMs);
      else if (dispatch({ type: 'expire-round', nowMs, cue }) !== null) liveAudioHaptics.feedback('failure');
    };
    timer = setTimeout(expire, Math.max(0, deadlineMs - readActiveTime()));
    return () => { stopped = true; clearTimeout(timer); };
  }, [state.phase, state.paused, state.roundDeadlineMs, cue, readActiveTime, readStatus, dispatch]);

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatch]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline (raw → normalized → XP hook), and persist atomically.
  // `claimFinalize()` guards against double submission (once per session).
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      !session.claimFinalize() ||
      state.profile === null ||
      state.params === null ||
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
    const resolvedParams = wordChainParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.currentTier,
    );

    const raw = buildWordChainRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      outcomes: state.roundOutcomes,
      finalTier: state.currentTier,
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
    const normalized = normalizeWordChainResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    // Rating deltas land via the authoritative completion outcome; the
    // pipeline hook intentionally returns none here.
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
    void persistWordChainSession(record, persistSession).then((outcome) => {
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
        dispatch({
          type: 'persistence-failed',
          message: String(outcome.error),
        });
      }
    });
  }, [
    state.phase,
    state.profile,
    state.params,
    state.sessionId,
    state.startedAtMs,
    state.seed,
    state.stats,
    state.forced,
    state.currentTier,
    state.roundOutcomes,
    state.difficulty,
    session,
    xpHook,
    persistSession,
    dispatch,
  ]);

  // ---- Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    const nowMs = readActiveTime();
    if (session.resumeIfPaused()) {
      dispatch({ type: 'resume', nowMs });
    }
  }, [session, readActiveTime, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleAnswer = useCallback(
    (index: number) => {
      const current = stateRef.current;
      if (
        current.phase !== 'question' ||
        current.paused ||
        readStatus() !== 'active' ||
        current.inputEpoch !== cue.inputEpoch ||
        current.currentRound === null ||
        current.roundDeadlineMs === null
      ) {
        return;
      }
      const nowMs = readActiveTime();
      if (nowMs > current.roundDeadlineMs) {
        // A stalled expiry callback must not leave an expired chain playable.
        if (dispatch({ type: 'expire-round', nowMs, cue }) !== null) liveAudioHaptics.feedback('failure');
        return;
      }
      const step =
        current.currentRound.steps[current.currentStepIndex];
      if (!Number.isInteger(index) || index < 0 || index >= step.options.length) return;
      if (dispatch({ type: 'answer-step', index, nowMs, cue }) === null) return;
      liveAudioHaptics.feedback(
        index === step.correctIndex ? 'correct' : 'wrong',
      );
    },
    [readActiveTime, readStatus, cue, dispatch],
  );

  const handleNextRound = useCallback(() => {
    if (readStatus() !== 'active') return;
    dispatch({ type: 'next-round', nowMs: readActiveTime(), cue });
  }, [readActiveTime, readStatus, cue, dispatch]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    const status = readStatus();
    if ((current.phase !== 'intro' && current.phase !== 'results') || current.inputEpoch !== cue.inputEpoch || (status !== null && status !== 'completed' && status !== 'abandoned')) return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
      nowMs: readActiveTime(),
    });
  }, [session, sessionSeed, readActiveTime, readStatus, cue, dispatch]);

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

  // ---- Chain rendering: which positions are known, and option visuals.
  const activeStepPosition = activeStep?.position ?? null;

  const visualFor = useCallback(
    (index: number): OptionVisualState => {
      if (state.phase === 'question' || round === null) {
        return 'idle';
      }
      const step = round.steps[state.currentStepIndex];
      if (state.roundOutcome === 'correct') {
        return index === state.lastAnswerIndex ? 'correct' : 'muted';
      }
      if (index === step.correctIndex) return 'correct';
      if (index === state.lastAnswerIndex) return 'wrong';
      return 'muted';
    },
    [
      state.phase,
      round,
      state.currentStepIndex,
      state.roundOutcome,
      state.lastAnswerIndex,
    ],
  );
  const roundResultMessage =
    state.roundOutcome === 'correct'
      ? 'Chain complete!'
      : state.roundOutcome === 'timeout'
        ? 'Time’s up'
        : 'Broken link';
  // The link the round turned on (resolved by the reducer): the needed word
  // restates the prompt stem in the why-line below, so the chain stays
  // reviewable while feedback shows.
  const resultStep = round !== null ? (round.steps[state.currentStepIndex] ?? null) : null;
  const resultPrevWord =
    resultStep !== null && resultStep.position > 0 && round !== null
      ? (round.words[resultStep.position - 1] ?? null)
      : null;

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
      onSelectDifficulty={(level) =>
        dispatch({ type: 'select-difficulty', level })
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
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}
         themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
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
      {inSession && round !== null ? (
        <>
          {/* The chain: revealed words plus blanks. Unknown positions render
              as "?" (or the required first letter for the active blank), so
              the answer is never readable off the UI or accessibility tree. */}
          <View style={styles.chain} testID={testId(GAME_ID, 'chain')}>
            {round.words.map((word, index) => {
              const solved =
                round.fixed[index] ||
                (activeStepPosition !== null && index < activeStepPosition);
              const isActiveBlank = index === activeStepPosition;
              return (
                <View
                  key={index}
                  style={[
                    styles.chipWrap,
                    { borderColor: theme.border },
                    isActiveBlank && state.phase === 'question'
                      ? { borderColor: theme.language }
                      : null,
                  ]}
                  testID={testId(GAME_ID, 'chain-word', String(index))}
                >
                  <ThemedText type="bodyLarge">
                    {solved
                      ? word
                      : isActiveBlank && state.phase === 'question' && activeStep !== null
                        ? `${activeStep.requiredFirstLetter}…`
                        : '?'}
                  </ThemedText>
                </View>
              );
            })}
          </View>

          {state.phase === 'question' && activeStep !== null ? (
            <View style={styles.section}>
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
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                testID={testId(GAME_ID, 'time-budget')}
              >
                Answer within {budgetSeconds}s
              </ThemedText>
              {/* Display only: the reducer's deadline (null while paused, so
              resume remounts the bar at the true remaining fraction). */}
              {!state.paused && state.roundDeadlineMs !== null ? (
                <Countdown
                  key={`${state.sessionId}:${state.roundIndex}`}
                  deadlineMs={state.roundDeadlineMs}
                  windowMs={state.roundBudgetMs}
                  clock={activeTimeClock}
                  label="Time left"
                  testID={testId(GAME_ID, 'countdown')}
                />
              ) : null}
              <View
                style={styles.dots}
                testID={testId(GAME_ID, 'progress')}
                accessibilityLabel={`${state.currentStepIndex} of ${round.steps.length} links filled`}
              >
                {Array.from({ length: round.steps.length }, (_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.dot,
                      {
                        backgroundColor:
                          i < state.currentStepIndex
                            ? theme.language
                            : theme.border,
                      },
                    ]}
                  />
                ))}
              </View>
              <View style={styles.options}>
                {activeStep.options.map((word, index) => (
                  <Option
                    key={index}
                    index={index}
                    label={word}
                    visual={visualFor(index)}
                    onPressOption={handleAnswer}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View
              style={styles.section}
              testID={testId(GAME_ID, 'round-result')}
            >
              <ThemedText
                type="headline"
                themeColor={
                  state.roundOutcome === 'correct'
                    ? 'successText'
                    : state.roundOutcome === 'timeout'
                      ? 'warningText'
                      : 'dangerText'
                }
                testID={testId(
                  GAME_ID,
                  state.roundOutcome === 'correct'
                    ? 'round-correct'
                    : state.roundOutcome === 'timeout'
                      ? 'round-timeout'
                      : 'round-wrong',
                )}
              >
                {roundResultMessage}
              </ThemedText>
              <View
                style={[
                  styles.feedback,
                  {
                    backgroundColor:
                      state.roundOutcome === 'correct'
                        ? theme.successSoft
                        : state.roundOutcome === 'timeout'
                          ? theme.warningSoft
                          : theme.dangerSoft,
                  },
                ]}
                testID={testId(GAME_ID, 'round-feedback')}>
                {state.roundOutcome !== 'correct' ? (
                  <ThemedText
                    type="small"
                    themeColor="textSecondary"
                    testID={testId(GAME_ID, 'round-answer-reveal')}
                  >
                    The chain was {round.words.join(' → ')}
                  </ThemedText>
                ) : null}
                {resultStep !== null ? (
                  <ThemedText
                    type="small"
                    themeColor="textSecondary"
                    testID={testId(GAME_ID, 'round-why')}>
                    {state.roundOutcome === 'correct'
                      ? `"${resultStep.correctWord}" completes the chain`
                      : resultPrevWord !== null
                        ? `"${resultStep.correctWord}" follows "${resultPrevWord}"`
                        : `"${resultStep.correctWord}" starts the chain`}
                  </ThemedText>
                ) : null}
              </View>
              <View style={styles.options}>
                {round.steps[state.currentStepIndex].options.map(
                  (word, index) => (
                    <Option
                      key={index}
                      index={index}
                      label={word}
                      visual={visualFor(index)}
                      disabled
                      onPressOption={handleAnswer}
                    />
                  ),
                )}
              </View>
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
              (state.stats.roundsPlayed > 0
                ? state.stats.roundsCorrect / state.stats.roundsPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Rounds correct"
            value={`${state.stats.roundsCorrect}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-correct')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Avg answer time"
            value={
              state.stats.roundsPlayed > 0
                ? `${(state.stats.totalAnswerMs / state.stats.roundsPlayed / 1000).toFixed(1)}s`
                : '—'
            }
            testID={testId(GAME_ID, 'avg-time')}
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
  chain: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chipWrap: {
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.oneHalf,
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
  options: {
    gap: Spacing.two,
  },
  // HUD-adjacent live score: caption + tabular numeral, never covering play.
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  // Inline verdict panel (PATTERNS-PLAY 7): compact, below the verdict
  // headline and above the options — the chain above stays mounted, so the
  // prompt is never covered.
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
