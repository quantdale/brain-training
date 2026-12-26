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
  GLYPH_ADAPTIVE_START_LEVEL,
  createGlyphStaircase,
  difficultyConfigFor,
  generateAdaptiveGlyphRound,
  stepGlyphAdaptiveStaircase,
} from '../engine';
import GlyphSweepScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

async function playFullAdaptiveGlyphRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  outcome: 'clean' | 'timeout';
}) {
  const { seed, clock, outcome } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createGlyphStaircase(GLYPH_ADAPTIVE_START_LEVEL);
  const visitedTileCounts: number[] = [];
  const visitedTargetGlyphCounts: number[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveGlyphRound(seed, i, staircase.level);
    visitedTileCounts.push(round.tiles.length);
    visitedTargetGlyphCounts.push(round.targets.length);

    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'target-plaque'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'found-progress'))).toHaveTextContent(
      `0 / ${round.targetCount} found`,
    );

    if (outcome === 'clean') {
      const targetTiles = round.tiles.filter((tile) => tile.isTarget);
      for (let k = 0; k < targetTiles.length; k += 1) {
        await advanceTime(clock, 320);
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, 'tile', String(targetTiles[k].index))),
        );
      }
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepGlyphAdaptiveStaircase(staircase, true, 0);
      await advanceTime(clock, 550);
    } else {
      // Tap one distractor first to exercise coral flash without dying, then let round time out.
      const distractor = round.tiles.find((tile) => !tile.isTarget)!;
      await advanceTime(clock, 400);
      await fireEvent.press(
        screen.getByTestId(testId(GAME_ID, 'tile', String(distractor.index))),
      );
      expect(screen.getByTestId(testId(GAME_ID, 'found-progress'))).toHaveTextContent(
        `0 / ${round.targetCount} found`,
      );
      await advanceTime(clock, round.timeLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepGlyphAdaptiveStaircase(staircase, false, 1);
      await advanceTime(clock, 700);
    }
  }

  return {
    visitedTileCounts,
    visitedTargetGlyphCounts,
    settledLevel: staircase.level,
  };
}

describe('GlyphSweepScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2×3 p/q/b/d tutorial and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <GlyphSweepScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="glyph-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-progress'))).toHaveTextContent(
      '0 / 2 found',
    );

    // Tapping a distractor ('p' at index 0) shows corrective hint.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '0')));
    expect(screen.getByText(/tap every "b" tile/i)).toBeOnTheScreen();

    // Tap both 'b' tiles (indices 1 and 5) to complete tutorial.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '1')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-progress'))).toHaveTextContent(
      '1 / 2 found',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '5')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-progress'))).toHaveTextContent(
      '2 / 2 found',
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <GlyphSweepScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="glyph-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a clean 7-round Adaptive run, climbs into 2-target tiers, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'glyph-adaptive-high';

    await render(
      <GlyphSweepScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveGlyphRun({ seed, clock, outcome: 'clean' });
    expect(run.visitedTileCounts).toEqual([20, 20, 20, 20, 20, 20, 20]);
    expect(run.visitedTargetGlyphCounts).toEqual([1, 1, 1, 1, 2, 2, 2]);
    expect(run.settledLevel).toBe(5);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('7/7');
    expect(screen.getByTestId(testId(GAME_ID, 'result-precision'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-false-alarms'))).toHaveTextContent('0');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down into 4×4 tablets on timeouts and persists a lower adaptive challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'glyph-adaptive-low';

    await render(
      <GlyphSweepScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveGlyphRun({ seed, clock, outcome: 'timeout' });
    expect(run.visitedTileCounts).toEqual([20, 16, 16, 16, 16, 16, 16]);
    expect(run.visitedTargetGlyphCounts).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('0/7');
    expect(screen.getByTestId(testId(GAME_ID, 'result-false-alarms'))).toHaveTextContent('7');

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
      <GlyphSweepScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="glyph-qa"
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
