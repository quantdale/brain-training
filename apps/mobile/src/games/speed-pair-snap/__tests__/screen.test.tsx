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
  PAIR_SNAP_ADAPTIVE_START_LEVEL,
  difficultyConfigFor,
  generateAdaptivePairSnapTrial,
  oppositeChoice,
  stepPairSnapAdaptiveStaircase,
  type PairSnapTrial,
} from '../engine';
import PairSnapScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 24-trial Adaptive Snap Pairs run via tactile paddle `onPressIn`. */
async function playFullAdaptivePairSnapRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalTrials = difficultyConfigFor('adaptive').trials;

  let adaptiveLevel = PAIR_SNAP_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  const trials: PairSnapTrial[] = [];
  let mismatchCount = 0;
  let highlightedMismatchSeen = false;

  for (let i = 0; i < totalTrials; i += 1) {
    const trial = generateAdaptivePairSnapTrial(seed, i, adaptiveLevel, trials);
    trials.push(trial);
    if (trial.expectedChoice === 'different') mismatchCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'prompt-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'top-code'))).toHaveProp(
      'accessibilityLabel',
      trial.topCode,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'bottom-code'))).toHaveProp(
      'accessibilityLabel',
      trial.bottomCode,
    );

    await advanceTime(clock, 420);

    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    const paddle = screen.getByTestId(testId(GAME_ID, 'paddle', choice));
    await fireEvent(paddle, 'pressIn');
    // Verify double-fire guard ignores trailing onPress after onPressIn.
    await fireEvent.press(paddle);
    expect(screen.getByTestId(testId(GAME_ID, 'trial-feedback'))).toBeOnTheScreen();

    if (trial.diffIndices.length > 0) {
      const firstDiffIdx = String(trial.diffIndices[0]);
      expect(
        screen.getByTestId(testId(GAME_ID, 'diff-cell', 'top', firstDiffIdx)),
      ).toBeOnTheScreen();
      expect(
        screen.getByTestId(testId(GAME_ID, 'diff-cell', 'bottom', firstDiffIdx)),
      ).toBeOnTheScreen();
      highlightedMismatchSeen = true;
    }

    const stepped = stepPairSnapAdaptiveStaircase(
      adaptiveLevel,
      correctRun,
      answerCorrectly,
    );
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (220ms) or MISS_FEEDBACK_MS (460ms).
    await advanceTime(clock, answerCorrectly ? 260 : 500);
  }

  return { mismatchCount, highlightedMismatchSeen, adaptiveLevel };
}

describe('PairSnapScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (K7M4 vs K7M4 -> EXACT MATCH, K7M4 vs K7N4 -> DIFFERENT) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <PairSnapScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="pair-snap-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-top-code'))).toHaveProp(
      'accessibilityLabel',
      'K7M4',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-bottom-code'))).toHaveProp(
      'accessibilityLabel',
      'K7M4',
    );

    // Wrong tap first shows corrective feedback without advancing.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'different')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Correct tap on step 0: K7M4 vs K7M4 -> EXACT MATCH.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'same')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: K7M4 vs K7N4 -> DIFFERENT.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-top-code'))).toHaveProp(
      'accessibilityLabel',
      'K7M4',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-bottom-code'))).toHaveProp(
      'accessibilityLabel',
      'K7N4',
    );
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'different')),
      'pressIn',
    );
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial-diff-cell', 'top', '2')),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial-diff-cell', 'bottom', '2')),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <PairSnapScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="pair-snap-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy sprint via onPressIn, highlights mismatch diffs, and persists escalated challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'pair-snap-adaptive-high';

    await render(
      <PairSnapScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'adaptive-tier'))).toHaveTextContent('L3/7');

    const run = await playFullAdaptivePairSnapRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.mismatchCount).toBeGreaterThan(0);
    expect(run.highlightedMismatchSeen).toBe(true);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (24/24)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-subtle'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('24');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive run and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'pair-snap-adaptive-low';

    await render(
      <PairSnapScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    await playFullAdaptivePairSnapRun({
      seed,
      clock,
      answerCorrectly: false,
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/24)');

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
      <PairSnapScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="pair-snap-qa"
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
