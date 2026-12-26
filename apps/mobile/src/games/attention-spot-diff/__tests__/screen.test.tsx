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
  MURAL_ADAPTIVE_START_LEVEL,
  createMuralStaircase,
  difficultyConfigFor,
  generateAdaptiveMuralRound,
  stepMuralAdaptiveStaircase,
} from '../engine';
import TwinMuralsScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

async function playFullAdaptiveMuralRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  outcome: 'clean' | 'timeout';
}) {
  const { seed, clock, outcome } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createMuralStaircase(MURAL_ADAPTIVE_START_LEVEL);
  const visitedGridSizes: number[] = [];
  const visitedDiffCounts: number[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveMuralRound(seed, i, staircase.level);
    visitedGridSizes.push(round.gridSize);
    visitedDiffCounts.push(round.diffCount);

    expect(screen.getByTestId(testId(GAME_ID, 'reference-board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'found-progress'))).toHaveTextContent(
      `0 / ${round.diffCount} found`,
    );

    if (outcome === 'clean') {
      const diffTiles = round.tiles.filter((tile) => tile.isDiff);
      for (let k = 0; k < diffTiles.length; k += 1) {
        await advanceTime(clock, 360);
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, 'tile', String(diffTiles[k].index))),
        );
      }
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepMuralAdaptiveStaircase(staircase, true, 0);
      await advanceTime(clock, 560);
    } else {
      // Tap an identical tile first to exercise non-fatal coral flash, then let round time out.
      const identicalTile = round.tiles.find((tile) => !tile.isDiff)!;
      await advanceTime(clock, 400);
      await fireEvent.press(
        screen.getByTestId(testId(GAME_ID, 'tile', String(identicalTile.index))),
      );
      expect(screen.getByTestId(testId(GAME_ID, 'found-progress'))).toHaveTextContent(
        `0 / ${round.diffCount} found`,
      );
      await advanceTime(clock, round.timeLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepMuralAdaptiveStaircase(staircase, false, 1);
      await advanceTime(clock, 720);
    }
  }

  return {
    visitedGridSizes,
    visitedDiffCounts,
    settledLevel: staircase.level,
  };
}

describe('TwinMuralsScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2×2 mini-murals tutorial and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <TwinMuralsScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="mural-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-reference-board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-progress'))).toHaveTextContent(
      '0 / 1 found',
    );

    // Tapping an identical tile (index 0) displays corrective hint without completing.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '0')));
    expect(screen.getByText(/matches the original/i)).toBeOnTheScreen();

    // Tapping the differing tile (index 2) locks it in emerald and completes tutorial.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '2')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-progress'))).toHaveTextContent(
      '1 / 1 found',
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <TwinMuralsScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="mural-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a clean 9-round Adaptive run, climbs into 4×4 2-diff tiers, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'mural-adaptive-high';

    await render(
      <TwinMuralsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveMuralRun({ seed, clock, outcome: 'clean' });
    expect(run.visitedGridSizes).toEqual([3, 3, 4, 4, 4, 4, 4, 4, 4]);
    expect(run.visitedDiffCounts).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 2]);
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('9/9');
    expect(screen.getByTestId(testId(GAME_ID, 'result-precision'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-wrong-taps'))).toHaveTextContent('0');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down into 3×3 1-diff murals on timeouts and persists a lower adaptive challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'mural-adaptive-low';

    await render(
      <TwinMuralsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveMuralRun({ seed, clock, outcome: 'timeout' });
    expect(run.visitedGridSizes).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3]);
    expect(run.visitedDiffCounts).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('0/9');
    expect(screen.getByTestId(testId(GAME_ID, 'result-wrong-taps'))).toHaveTextContent('9');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win completion and persistence', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <TwinMuralsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="mural-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
