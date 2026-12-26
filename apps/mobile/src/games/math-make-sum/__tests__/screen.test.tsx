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
  SUM_FORGE_ADAPTIVE_START_LEVEL,
  difficultyConfigFor,
  generateAdaptiveSumForgeRound,
  stepSumForgeAdaptiveStaircase,
} from '../engine';
import SumForgeScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Sum Forge run via ingot presses or timeouts. */
async function playFullAdaptiveSumForgeRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  clearRounds: boolean;
}) {
  const { seed, clock, clearRounds } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let adaptiveLevel = SUM_FORGE_ADAPTIVE_START_LEVEL;
  let correctRun = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveSumForgeRound(seed, i, adaptiveLevel);

    expect(screen.getByTestId(testId(GAME_ID, 'target-value'))).toHaveTextContent(
      String(round.target),
    );

    if (clearRounds) {
      for (let k = 0; k < round.solutionIndices.length; k += 1) {
        await advanceTime(clock, 600);
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, 'ingot', String(round.solutionIndices[k]))),
        );
      }
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    } else {
      await advanceTime(clock, round.timeLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    }

    const stepped = stepSumForgeAdaptiveStaircase(adaptiveLevel, correctRun, clearRounds);
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CLEARED_FEEDBACK_MS (520ms) or TIMEOUT_FEEDBACK_MS (1150ms).
    await advanceTime(clock, clearRounds ? 600 : 1250);
  }

  return { adaptiveLevel };
}

describe('SumForgeScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2x2 tutorial ([4, 7, 9, 11] -> target 15) and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <SumForgeScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="forge-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target'))).toHaveTextContent('15');

    // Overshoot first: tap 7 (idx 1) and 9 (idx 2) -> 16 / 15, then Clear.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ingot', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ingot', '2')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sum'))).toHaveTextContent('16 / 15');

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-clear')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sum'))).toHaveTextContent('0 / 15');

    // Solve tutorial: tap 4 (idx 0) and 11 (idx 3) -> 15 / 15.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ingot', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ingot', '3')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sum'))).toHaveTextContent('15 / 15');

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <SumForgeScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="forge-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session, updates live Clear button, and persists high dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'forge-adaptive-high';

    await render(
      <SumForgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Exercise selecting an ingot and resetting with Clear on round 0.
    const round0 = generateAdaptiveSumForgeRound(seed, 0, SUM_FORGE_ADAPTIVE_START_LEVEL);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ingot', '0')));
    expect(screen.getByTestId(testId(GAME_ID, 'selected-sum'))).toHaveTextContent(
      `${round0.tiles[0].value} / ${round0.target}`,
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'clear')));
    expect(screen.getByTestId(testId(GAME_ID, 'selected-sum'))).toHaveTextContent(
      `0 / ${round0.target}`,
    );

    const run = await playFullAdaptiveSumForgeRun({
      seed,
      clock,
      clearRounds: true,
    });
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-cleared'))).toHaveTextContent('10/10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-timeouts'))).toHaveTextContent('0');
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-solve'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as { roundsCleared: number; timeoutCount: number };
    expect(raw.roundsCleared).toBe(10);
    expect(raw.timeoutCount).toBe(0);
  });

  it('steps down on Adaptive timeouts and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'forge-adaptive-low';

    await render(
      <SumForgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSumForgeRun({
      seed,
      clock,
      clearRounds: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-cleared'))).toHaveTextContent('0/10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-timeouts'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });
});
