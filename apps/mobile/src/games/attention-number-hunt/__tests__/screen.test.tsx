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
  GAME_ID,
  GAME_VERSION,
  TWIN_DIGITS_ADAPTIVE_START_LEVEL,
  createTwinDigitsStaircase,
  difficultyConfigFor,
  generateAdaptiveTwinDigitsRound,
  stepTwinDigitsAdaptiveStaircase,
} from '../engine';
import TwinDigitsScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

async function playFullAdaptiveTwinDigitsRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  outcome: 'clean' | 'timeout';
}) {
  const { seed, clock, outcome } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createTwinDigitsStaircase(TWIN_DIGITS_ADAPTIVE_START_LEVEL);
  const visitedTileCounts: number[] = [];
  const visitedFormats: string[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveTwinDigitsRound(seed, i, staircase.level);
    visitedTileCounts.push(round.tiles.length);
    visitedFormats.push(round.codeFormat);

    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'status-bar'))).toBeOnTheScreen();

    // Verify touch-target sizing on the first tile of the board.
    const firstTileStyle = StyleSheet.flatten(
      screen.getByTestId(testId(GAME_ID, 'tile', '0')).props.style,
    );
    expect(Math.max(firstTileStyle.minHeight ?? 0, firstTileStyle.height ?? 0)).toBeGreaterThanOrEqual(
      50,
    );

    if (outcome === 'clean') {
      const [firstIdx, secondIdx] = round.pairIndices;
      await advanceTime(clock, 700);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', String(firstIdx))));
      expect(screen.getByTestId(testId(GAME_ID, 'selected-code'))).toHaveTextContent(
        round.twinCode,
      );
      await advanceTime(clock, 400);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', String(secondIdx))));

      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepTwinDigitsAdaptiveStaircase(staircase, true, 0);
      await advanceTime(clock, 550);
    } else {
      // Tap a non-matching pair first to exercise mismatch recovery, then let round time out.
      const firstTwin = round.tiles[round.pairIndices[0]];
      const decoy = round.tiles.find((tile) => !tile.isTwin)!;
      await advanceTime(clock, 350);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', String(firstTwin.index))));
      await advanceTime(clock, 250);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', String(decoy.index))));
      expect(screen.getByTestId(testId(GAME_ID, 'selected-code'))).toHaveTextContent('—');

      await advanceTime(clock, round.roundLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepTwinDigitsAdaptiveStaircase(staircase, false, 1);
      await advanceTime(clock, 800);
    }
  }

  return {
    visitedTileCounts,
    visitedFormats,
    settledLevel: staircase.level,
  };
}

describe('TwinDigitsScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (twin 42 & twin 79 vs transposed 97) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <TwinDigitsScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="td-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-status'))).toHaveTextContent(
      /STEP 1 \/ 2/,
    );

    // Step 0 mismatch (18 vs 42) shows corrective hint.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '1')));
    expect(screen.getByText(/tap both 42 tiles/i)).toBeOnTheScreen();

    // Tap both 42 tiles (indices 1 and 4) -> advance to Step 1.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '4')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-status'))).toHaveTextContent(
      /STEP 2 \/ 2/,
    );

    // Step 1 transposed decoy trap: tap 79 (index 1) + 97 (index 3) -> transposed warning.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '3')));
    expect(screen.getByText(/97 is reversed/i)).toBeOnTheScreen();

    // Tap both 79 tiles (indices 1 and 7) -> complete tutorial.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '7')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <TwinDigitsScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="td-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a clean 10-round Adaptive run, climbs to 20-tile alphanumeric grids, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'td-adaptive-high';

    await render(
      <TwinDigitsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveTwinDigitsRun({
      seed,
      clock,
      outcome: 'clean',
    });
    expect(run.visitedTileCounts).toEqual([16, 16, 16, 16, 16, 16, 20, 20, 20, 20]);
    expect(run.visitedFormats).toEqual([
      'two-digit-transposed',
      'two-digit-transposed',
      'three-digit',
      'three-digit',
      'three-alnum',
      'three-alnum',
      'three-alnum',
      'three-alnum',
      'three-alnum',
      'three-alnum',
    ]);
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('10/10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-false-pairs'))).toHaveTextContent('0');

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

  it('steps down into 3×4 boards on low-accuracy runs and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'td-adaptive-low';

    await render(
      <TwinDigitsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveTwinDigitsRun({
      seed,
      clock,
      outcome: 'timeout',
    });
    expect(run.visitedTileCounts).toEqual([16, 12, 12, 12, 12, 12, 12, 12, 12, 12]);
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('0/10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-false-pairs'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.32);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and persistence', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <TwinDigitsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="td-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });

  it('surfaces rejected persistence errors cleanly without showing rewards', async () => {
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('sqlite busy'));

    await render(
      <TwinDigitsScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="td-reject"
        persistSession={persister}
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
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
