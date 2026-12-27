import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  expectConsoleNoise,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  FLICKER_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createFlickerStaircase,
  difficultyConfigFor,
  generateAdaptiveFlickerRound,
  stepFlickerAdaptiveStaircase,
} from '../engine';
import FlickerWatchScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

async function playFullAdaptiveFlickerRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  spotCorrectly: boolean;
}) {
  const { seed, clock, spotCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createFlickerStaircase(FLICKER_ADAPTIVE_START_LEVEL);
  const visitedGridSizes: number[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveFlickerRound(seed, i, staircase.level);
    visitedGridSizes.push(round.gridSize);

    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'flicker-indicator'))).toBeOnTheScreen();

    // Verify responsive touch target minimums (>= 72dp on 3×3, >= 54dp on 4×4).
    const firstTile = screen.getByTestId(testId(GAME_ID, 'tile', '0'));
    const tileStyle = StyleSheet.flatten(firstTile.props.style);
    const expectedMin = round.gridSize === 4 ? 54 : 72;
    expect(tileStyle.minHeight).toBeGreaterThanOrEqual(expectedMin);
    expect(tileStyle.minWidth).toBeGreaterThanOrEqual(expectedMin);

    // Advance through Frame A -> Mask -> Frame B so the flicker cycle runs live.
    await advanceTime(clock, round.frameMs + round.maskMs + 120);

    const targetIndex = spotCorrectly
      ? round.changedIndex
      : (round.changedIndex + 1) % round.frameA.length;

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'tile', String(targetIndex))),
    );

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    staircase = stepFlickerAdaptiveStaircase(staircase, spotCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (520ms) or MISS_FEEDBACK_MS (720ms).
    await advanceTime(clock, spotCorrectly ? 560 : 760);
  }

  return {
    visitedGridSizes,
    settledLevel: staircase.level,
  };
}

describe('FlickerWatchScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (2×2 color+shape, 3×3 hollow toggle) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const clock = createFakeClock(0);
    const { unmount } = await render(
      <FlickerWatchScreen
        clock={clock}
        tutorialStore={freshStore}
        sessionSeed="flicker-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-indicator'))).toBeOnTheScreen();

    // Let tutorial flicker cycle into Frame B
    await advanceTime(clock, 920);

    // Step 0: tapping steady tile 0 shows corrective hint without advancing.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '0')));
    expect(screen.getByText(/stays steady/i)).toBeOnTheScreen();

    // Step 0: tapping changing tile 2 solves step 0.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '2')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 3×3 grid is rendered; tap changing center tile 4.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '8'))).toBeOnTheScreen();
    await advanceTime(clock, 920);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '4')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <FlickerWatchScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="flicker-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session climbing into 4×4 tiers and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'flicker-adaptive-high';

    await render(
      <FlickerWatchScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveFlickerRun({
      seed,
      clock,
      spotCorrectly: true,
    });
    expect(run.visitedGridSizes).toEqual([3, 3, 3, 3, 4, 4, 4, 4, 4, 4]);
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-spotting-ms'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-cycles'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down into 3×3 dual-feature tiers on low accuracy and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'flicker-adaptive-low';

    await render(
      <FlickerWatchScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveFlickerRun({
      seed,
      clock,
      spotCorrectly: false,
    });
    expect(run.visitedGridSizes).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]);
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/10)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.28);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and surfaces rejected persistence failures cleanly', async () => {
    const okPersister = makeSessionPersister();
    const { unmount } = await render(
      <FlickerWatchScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="flicker-qa-win"
        persistSession={okPersister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    await act(async () => {});
    expect(okPersister.completeSession).toHaveBeenCalledTimes(1);

    await unmount();

    // Persist failure path
    const failPersister = makeSessionPersister();
    failPersister.completeSession.mockRejectedValue(new Error('sqlite busy'));

    await render(
      <FlickerWatchScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="flicker-qa-fail"
        persistSession={failPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(/sqlite busy/);
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(failPersister.completeSession).toHaveBeenCalledTimes(1);
  });
});
