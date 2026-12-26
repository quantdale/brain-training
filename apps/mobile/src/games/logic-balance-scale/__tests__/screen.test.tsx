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
  BALANCE_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createInitialBalanceStaircase,
  difficultyConfigFor,
  generateAdaptiveBalanceRound,
  stepBalanceStaircase,
} from '../engine';
import BrassScalesScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Brass Scales run via choice presses. */
async function playFullAdaptiveBalanceRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createInitialBalanceStaircase(BALANCE_ADAPTIVE_START_LEVEL);
  let coupledCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveBalanceRound(seed, i, staircase.level);
    if (round.isCoupled) coupledCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'scale-board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'target-query'))).toBeOnTheScreen();

    await advanceTime(clock, 2200);

    const picked = answerCorrectly
      ? round.expectedAnswer
      : round.choices.find((c) => c !== round.expectedAnswer)!;

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(picked))));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepBalanceStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (380ms) or MISS_FEEDBACK_MS (640ms).
    await advanceTime(clock, answerCorrectly ? 450 : 700);
  }

  return { settledLevel: staircase.level, coupledCount };
}

describe('BrassScalesScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <BrassScalesScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="scales-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: Sapphire + Sapphire = 8, Sapphire + Emerald = 11 -> Emerald = 7.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '7')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Topaz + Topaz = 6, Topaz + Amethyst = 10 -> Amethyst + Amethyst = 14.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '14')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <BrassScalesScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="scales-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('escalates through coupled tiers on a high-accuracy Adaptive run and persists high challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'scales-adaptive-high';

    await render(
      <BrassScalesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveBalanceRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);
    expect(run.coupledCount).toBeGreaterThan(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-solve'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-coupled-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive run and persists a low challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'scales-adaptive-low';

    await render(
      <BrassScalesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveBalanceRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/10)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win completion and persists atomically', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <BrassScalesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="scales-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
