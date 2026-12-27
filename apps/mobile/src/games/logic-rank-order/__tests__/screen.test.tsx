import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  expectConsoleNoise,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  GAME_ID,
  GAME_VERSION,
  ORDER_ADAPTIVE_START_LEVEL,
  createOrderAdaptiveStaircase,
  difficultyConfigFor,
  generateAdaptiveOrderRound,
  stepOrderAdaptiveStaircase,
} from '../engine';
import OrderCluesScreen, { CORRECT_FEEDBACK_MS, MISS_FEEDBACK_MS } from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 8-round Adaptive Order Clues run deterministically. */
async function playFullAdaptiveOrderRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createOrderAdaptiveStaircase(ORDER_ADAPTIVE_START_LEVEL);
  let sawFiveItems = false;
  let sawThreeItems = false;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveOrderRound(seed, i, staircase.level);
    if (round.items.length === 5) sawFiveItems = true;
    if (round.items.length === 3) sawThreeItems = true;

    expect(screen.getByTestId(testId(GAME_ID, 'clue-parchment'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'target-prompt'))).toBeOnTheScreen();

    await advanceTime(clock, 2400);

    const chosenOption = answerCorrectly
      ? round.choices.find((c) => c.name === round.correctItem)
      : round.choices.find((c) => c.name !== round.correctItem);
    expect(chosenOption).toBeDefined();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', chosenOption!.id)));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rank-reveal'))).toBeOnTheScreen();

    staircase = stepOrderAdaptiveStaircase(staircase, answerCorrectly);

    await advanceTime(clock, answerCorrectly ? CORRECT_FEEDBACK_MS + 100 : MISS_FEEDBACK_MS + 100);
  }

  return { settledLevel: staircase.level, sawFiveItems, sawThreeItems };
}

describe('OrderCluesScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <OrderCluesScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="order-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: 3-item chain Jade > Cobalt > Amber, #1 Tallest -> Jade.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'jade')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rank-reveal'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 4-item chain with "not shortest", #3 -> Amber.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'amber')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rank-reveal'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <OrderCluesScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="order-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs on a high-accuracy Adaptive session into 5-item puzzles and persists elevated challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'order-adaptive-high';

    await render(
      <OrderCluesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveOrderRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.sawFiveItems).toBe(true);
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (8/8)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('8');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on a low-accuracy Adaptive session into 3-item puzzles and persists lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'order-adaptive-low';

    await render(
      <OrderCluesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveOrderRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.sawThreeItems).toBe(true);
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/8)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.35);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and surfaces persistence failure cleanly', async () => {
    const persister = makeSessionPersister();

    const { unmount } = await render(
      <OrderCluesScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="order-qa-win"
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

    await unmount();

    // Persistence failure surfaces error state cleanly without crashing.
    const failingPersister = makeSessionPersister();
    failingPersister.completeSession.mockRejectedValueOnce(new Error('SQLite disk full'));

    await expectConsoleNoise(/failed to persist completed session.*SQLite disk full/, async () => {
      await render(
        <OrderCluesScreen
          clock={createFakeClock(0)}
          tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
          sessionSeed="order-qa-fail"
          persistSession={failingPersister}
        />,
      );

      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByText(/SQLite disk full/)).toBeOnTheScreen();
  });
});
