import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  GAME_ID,
  GAME_VERSION,
  HIGH_LOW_ADAPTIVE_START_LEVEL,
  difficultyConfigFor,
  generateAdaptiveHighLowTrial,
  oppositeChoice,
  stepHighLowAdaptiveStaircase,
  type HighLowTrial,
} from '../engine';
import TideSurgeScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 26-trial Adaptive Tide Surge run via tactile paddle `onPressIn`. */
async function playFullAdaptiveTideRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalTrials = difficultyConfigFor('adaptive').trials;

  let adaptiveLevel = HIGH_LOW_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  const trials: HighLowTrial[] = [];
  let expressionCount = 0;

  for (let i = 0; i < totalTrials; i += 1) {
    const trial = generateAdaptiveHighLowTrial(seed, i, adaptiveLevel, trials);
    trials.push(trial);
    if (trial.kind === 'expression') expressionCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'prompt-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'prev-value'))).toHaveTextContent(
      String(trial.previousValue),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'now-value'))).toHaveTextContent(
      trial.displayText,
    );

    const rtMs = trial.kind === 'expression' ? 500 : 350;
    await advanceTime(clock, rtMs);

    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    const paddle = screen.getByTestId(testId(GAME_ID, 'paddle', choice));
    await fireEvent(paddle, 'pressIn');
    // Verify double-fire guard ignores trailing onPress after onPressIn.
    await fireEvent.press(paddle);
    expect(screen.getByTestId(testId(GAME_ID, 'trial-feedback'))).toBeOnTheScreen();

    const stepped = stepHighLowAdaptiveStaircase(adaptiveLevel, correctRun, answerCorrectly);
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (180ms) or MISS_FEEDBACK_MS (380ms).
    await advanceTime(clock, answerCorrectly ? 220 : 420);
  }

  return { expressionCount, adaptiveLevel };
}

describe('TideSurgeScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (34 -> 51 HIGHER, 51 -> 48 LOWER) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <TideSurgeScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="tide-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prev'))).toHaveTextContent('34');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-now'))).toHaveTextContent('51');

    // Wrong tap first shows corrective feedback without advancing.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'lower')), 'pressIn');
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Correct tap on step 0: prev 34 -> now 51 -> HIGHER.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'higher')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: prev 51 -> now 48 -> LOWER.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prev'))).toHaveTextContent('51');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-now'))).toHaveTextContent('48');

    // Wrong tap on step 1 stays on step 1.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'higher')), 'pressIn');
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Correct tap on step 1 completes tutorial into intro.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'lower')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <TideSurgeScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="tide-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy sprint via onPressIn and persists live escalated challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'tide-adaptive-high';

    await render(
      <TideSurgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'adaptive-tier'))).toHaveTextContent('L3/7');

    const run = await playFullAdaptiveTideRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.expressionCount).toBeGreaterThan(0);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (26/26)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-expressions'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('26');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.82);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive run and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'tide-adaptive-low';

    await render(
      <TideSurgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    await playFullAdaptiveTideRun({
      seed,
      clock,
      answerCorrectly: false,
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/26)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(persisted.session.normalizedResult).toBe(0);
  });

  it('supports dev QA force-complete win/lose and records results cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <TideSurgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="tide-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
