import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { isDevBuild, liveAudioHaptics, systemClock, testId } from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { StatRow } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { EquationDisplay } from './components/equation-display';
import { GameButton } from './components/button';
import { NumberPad } from './components/number-pad';
import { OperatorPad } from './components/operator-pad';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import { mathEquationBuilderParamsFromProfile, sessionChallengeRating } from './difficulty';
import { findSolutionTokens } from './evaluator';
import { gameDefinition } from './game-definition';
import {
  createMathEquationBuilderQaForceStateHooks,
  createMathEquationBuilderTutorialLifecycle,
} from './hooks';
import { canGroupTokens, equationRoundKey, mathEquationBuilderGameReducer } from './reducer';
import { normalizeMathEquationBuilderResult } from './scoring';
import {
  buildMathEquationBuilderRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistMathEquationBuilderSession,
} from './session';
import type { SessionPersistence } from './session';
import {
  GAME_ID,
  createInitialMathEquationBuilderState,
} from './types';
import type { EquationToken, MathEquationBuilderInputAction, Operator } from './types';
import { SCORING_VERSION } from './versions';

function formatSolutionToken(token: EquationToken): string {
  if (typeof token === 'number') return String(token);
  if (token === '-') return '−';
  return token;
}

export interface MathEquationBuilderScreenProps {
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  persistSession?: SessionPersistence;
  xpHook?: XpRatingHook;
}

export default function MathEquationBuilderScreen(props: MathEquationBuilderScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    mathEquationBuilderGameReducer,
    undefined,
    createInitialMathEquationBuilderState,
  );

  const stateRef = useRef(state);
  const roundKey = equationRoundKey(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'playing' || current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => dispatch({ type: 'pause', atActiveMs: session.elapsedMs() }),
  });

  const tutorial = useMemo(
    () => createMathEquationBuilderTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const qaHooks = useMemo(
    () => createMathEquationBuilderQaForceStateHooks(dispatch),
    [dispatch],
  );

  const params = state.profile !== null ? mathEquationBuilderParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 5;
  const inSession = state.phase === 'playing' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  useGameInterval(
    state.phase === 'playing' && !state.paused && state.timeRemainingMs > 0,
    () => dispatch({ type: 'tick-timer', atActiveMs: session.elapsedMs(), roundKey }),
    1000,
  );

  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);
  useEffect(() => {
    if (state.phase !== 'roundResult') return;
    liveAudioHaptics.feedback(state.roundCorrect ? 'correct' : 'wrong');
  }, [state.phase, state.roundCorrect]);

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
    const resolvedParams = mathEquationBuilderParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      resolvedParams.numbersCount,
    );

    const raw = buildMathEquationBuilderRawResult({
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
    const normalized = normalizeMathEquationBuilderResult(raw, context);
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
    void persistMathEquationBuilderSession(record, persistSession).then((outcome) => {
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

  const dispatchInput = useCallback((input: MathEquationBuilderInputAction) => {
    const current = stateRef.current;
    if (current.phase !== 'playing' || current.paused || equationRoundKey(current) !== roundKey) return;
    const action = { ...input, atActiveMs: session.elapsedMs(), roundKey };
    const next = mathEquationBuilderGameReducer(current, action);
    stateRef.current = next;
    if (
      (input.type === 'add-number' || input.type === 'add-operator') &&
      next.phase === 'playing' && next.equationTokens !== current.equationTokens
    ) {
      liveAudioHaptics.feedback('tap');
    } else if (
      input.type === 'submit' &&
      next.phase === 'playing' &&
      next.validationHint !== null
    ) {
      liveAudioHaptics.feedback('wrong');
    }
    dispatch(action);
  }, [roundKey, session]);

  const handleNumberPress = useCallback(
    (index: number) => {
      dispatchInput({ type: 'add-number', numberIndex: index });
    },
    [dispatchInput],
  );

  const handleOperatorPress = useCallback(
    (operator: Operator) => {
      dispatchInput({ type: 'add-operator', operator });
    },
    [dispatchInput],
  );

  const handleGroup = useCallback(() => {
    dispatchInput({ type: 'group' });
  }, [dispatchInput]);

  const handleUndo = useCallback(() => {
    dispatchInput({ type: 'undo' });
  }, [dispatchInput]);

  const handleClear = useCallback(() => {
    dispatchInput({ type: 'clear' });
  }, [dispatchInput]);

  const handleSubmit = useCallback(() => {
    dispatchInput({ type: 'submit' });
  }, [dispatchInput]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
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

  const openTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const canInteract = state.phase === 'playing' && !state.paused;
  const canGroup = canInteract && canGroupTokens(state.equationTokens);

  const revealedSolution = useMemo(() => {
    if (state.phase !== 'roundResult' || state.roundCorrect) return null;
    return findSolutionTokens(state.target, state.availableNumbers, state.allowedOperators);
  }, [state.phase, state.roundCorrect, state.target, state.availableNumbers, state.allowedOperators]);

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
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      header={
        <>
          <ThemedText
            type="subtitle"
            themeColor="stageInk"
            testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}>
            Round {state.roundIndex + 1}/{rounds}
          </ThemedText>
          <ThemedText
            type="small"
            themeColor={state.timeRemainingMs < 10_000 ? 'stageWarn' : 'stageInk'}
            testID={testId(GAME_ID, 'timer')}>
            {Math.max(0, Math.ceil(state.timeRemainingMs / 1000))}s
          </ThemedText>
        </>
      }
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial
          onComplete={completeTutorial}
          onSkip={isDevBuild() ? skipTutorial : undefined}
        />
      }>
      {inSession ? (
        <>
          <EquationDisplay
            target={state.target}
            tokens={state.equationTokens}
            result={state.phase === 'roundResult' ? state.roundResult : null}
            isCorrect={state.phase === 'roundResult' ? state.roundCorrect : null}
            validationHint={state.phase === 'playing' ? state.validationHint : null}
          />

          {state.phase === 'playing' ? (
            <>
              <NumberPad
                numbers={state.availableNumbers}
                usedIndices={state.usedNumberIndices}
                disabled={!canInteract}
                onNumberPress={handleNumberPress}
              />
              <OperatorPad
                operators={state.allowedOperators}
                disabled={!canInteract || !state.expectOperator}
                onOperatorPress={handleOperatorPress}
              />
              <View style={styles.actionRow}>
                <GameButton
                  small
                  testID={testId(GAME_ID, 'group')}
                  label="Group ( )"
                  variant="secondary"
                  disabled={!canGroup}
                  onPress={handleGroup}
                />
                <GameButton
                  small
                  testID={testId(GAME_ID, 'undo')}
                  label="Undo"
                  variant="secondary"
                  disabled={!canInteract || state.equationTokens.length === 0}
                  onPress={handleUndo}
                />
                <GameButton
                  small
                  testID={testId(GAME_ID, 'clear')}
                  label="Clear"
                  variant="secondary"
                  disabled={!canInteract || state.equationTokens.length === 0}
                  onPress={handleClear}
                />
                <GameButton
                  testID={testId(GAME_ID, 'submit')}
                  label="Submit"
                  disabled={!canInteract || state.equationTokens.length === 0}
                  onPress={handleSubmit}
                />
              </View>
            </>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              <ThemedText
                type="headline"
                themeColor={state.roundCorrect ? 'successText' : 'dangerText'}
                testID={testId(
                  GAME_ID,
                  state.roundCorrect ? 'round-passed' : 'round-failed',
                )}>
                {state.roundCorrect ? 'Correct!' : state.roundResult !== null ? 'Wrong answer' : 'Time\'s up!'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Target was {state.target}
              </ThemedText>
              {!state.roundCorrect && revealedSolution !== null ? (
                <ThemedText
                  type="small"
                  themeColor="textSecondary"
                  testID={testId(GAME_ID, 'solution-reveal')}>
                  {`Solution: ${revealedSolution.map(formatSolutionToken).join(' ')} = ${state.target}`}
                </ThemedText>
              ) : null}
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                onPress={() => dispatch({ type: 'next-round', atActiveMs: session.elapsedMs() })}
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
          <View
            style={styles.scoreHero}
            accessibilityLabel={`Final score ${state.stats.score}`}>
            <ThemedText type="caption" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              testID={testId(GAME_ID, 'score-animated')}
            />
          </View>
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.roundsPlayed > 0
                ? state.stats.roundsPassed / state.stats.roundsPlayed
                : 0) * 100,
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
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'center',
  },
  scoreHero: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
