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
  FACTOR_CRAFT_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  difficultyConfigFor,
  generateAdaptiveFactorCraftRound,
  isValidFactorPair,
  stepFactorCraftAdaptiveStaircase,
} from '../engine';
import FactorCraftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Prime Split run via gear taps or timeouts. */
async function playFullAdaptiveFactorCraftRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  clearCleanly: boolean;
}) {
  const { seed, clock, clearCleanly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let adaptiveLevel = FACTOR_CRAFT_ADAPTIVE_START_LEVEL;
  let correctRun = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveFactorCraftRound(seed, i, adaptiveLevel);

    expect(screen.getByTestId(testId(GAME_ID, 'target-value'))).toHaveTextContent(
      String(round.target),
    );

    if (clearCleanly) {
      await advanceTime(clock, 500);
      await fireEvent.press(
        screen.getByTestId(testId(GAME_ID, 'gear', String(round.solutionIndices[0]))),
      );
      await advanceTime(clock, 500);
      await fireEvent.press(
        screen.getByTestId(testId(GAME_ID, 'gear', String(round.solutionIndices[1]))),
      );
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    } else {
      await advanceTime(clock, round.timeLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    }

    const stepped = stepFactorCraftAdaptiveStaircase(adaptiveLevel, correctRun, clearCleanly);
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CLEARED_FEEDBACK_MS (560ms) or TIMEOUT_FEEDBACK_MS (1150ms).
    await advanceTime(clock, clearCleanly ? 620 : 1250);
  }

  return { adaptiveLevel };
}

describe('FactorCraftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive tutorial ([4, 6, 7, 9] -> target 42) including wrong-pair retry and skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <FactorCraftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="prime-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target'))).toHaveTextContent('42');

    // Wrong pair first: tap 4 (idx 0) and 9 (idx 3) -> 4 × 9 = 36, clears selection for immediate retry.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-gear', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-gear', '3')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mismatch'))).toHaveTextContent(
      '4 \u00D7 9 = 36',
    );

    // Solve tutorial: tap 6 (idx 1) and 7 (idx 2) -> 6 × 7 = 42.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-gear', '1')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-equation'))).toHaveTextContent(
      '6 \u00D7 ? = ?',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-gear', '2')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-equation'))).toHaveTextContent(
      '6 \u00D7 7 = 42',
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <FactorCraftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="prime-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('shows live mismatch equation on wrong pair, lets player retry, and persists high Adaptive challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'prime-adaptive-high';

    await render(
      <FactorCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveFactorCraftRun({
      seed,
      clock,
      clearCleanly: true,
    });
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-cleared'))).toHaveTextContent('10/10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-clean'))).toHaveTextContent('10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-wrong'))).toHaveTextContent('0');
    expect(screen.getByTestId(testId(GAME_ID, 'result-timeouts'))).toHaveTextContent('0');
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      roundsCleared: number;
      cleanSolves: number;
      wrongAttempts: number;
    };
    expect(raw.roundsCleared).toBe(10);
    expect(raw.cleanSolves).toBe(10);
    expect(raw.wrongAttempts).toBe(0);
  });

  it('displays coral mismatch readout on wrong pair during play and steps down on Adaptive timeouts', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'prime-adaptive-low';

    await render(
      <FactorCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Trigger a wrong pair on round 0 and confirm coral mismatch equation appears.
    const round0 = generateAdaptiveFactorCraftRound(seed, 0, FACTOR_CRAFT_ADAPTIVE_START_LEVEL);
    let wrongA = 0;
    let wrongB = 1;
    outer: for (let i = 0; i < round0.gears.length; i += 1) {
      for (let j = i + 1; j < round0.gears.length; j += 1) {
        if (!isValidFactorPair(round0.gears, i, j, round0.target)) {
          wrongA = i;
          wrongB = j;
          break outer;
        }
      }
    }
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'gear', String(wrongA))));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'gear', String(wrongB))));
    const expectedProduct = round0.gears[wrongA].value * round0.gears[wrongB].value;
    expect(screen.getByTestId(testId(GAME_ID, 'mismatch-feedback'))).toHaveTextContent(
      `${round0.gears[wrongA].value} \u00D7 ${round0.gears[wrongB].value} = ${expectedProduct}`,
    );

    const run = await playFullAdaptiveFactorCraftRun({
      seed,
      clock,
      clearCleanly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-cleared'))).toHaveTextContent('0/10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-wrong'))).toHaveTextContent('1');
    expect(screen.getByTestId(testId(GAME_ID, 'result-timeouts'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win completion and persistence', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <FactorCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="prime-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'pause'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
