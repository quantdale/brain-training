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
  BOARD_COMPLETE_BEAT_MS,
  GAME_ID,
  GAME_VERSION,
  LANTERN_ADAPTIVE_START_LEVEL,
  MISMATCH_REVEAL_MS,
  createLanternStaircase,
  difficultyConfigFor,
  generateAdaptiveLanternBoard,
  stepLanternAdaptiveStaircase,
  type LanternBoard,
} from '../engine';
import LanternPairsScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function pairIndicesForBoard(board: LanternBoard): [number, number][] {
  const bySymbol = new Map<string, number[]>();
  for (const card of board.cards) {
    const list = bySymbol.get(card.symbolId) ?? [];
    list.push(card.index);
    bySymbol.set(card.symbolId, list);
  }
  return Array.from(bySymbol.values()).map(([a, b]) => [a, b]);
}

describe('LanternPairsScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2x2 tutorial (including mismatch recovery) and supports Skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <LanternPairsScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="lantern-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Tutorial deck is [sun(0), blossom(1), blossom(2), sun(3)].
    // Mismatch first: 0 (sun) and 1 (blossom).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-card', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-card', '1')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-message'))).toHaveTextContent(
      /Different lanterns/i,
    );

    // Match pair 1: 0 (sun) & 3 (sun).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-card', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-card', '3')));
    // Match pair 2: 1 (blossom) & 2 (blossom).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-card', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-card', '2')));

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <LanternPairsScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="lantern-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('shows preview countdown with Ready Now skip, handles mismatch reveal timeout, and completes an Adaptive high-efficiency session', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'lantern-adaptive-high';

    await render(
      <LanternPairsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalBoards = difficultyConfigFor('adaptive').boards;
    let staircase = createLanternStaircase(LANTERN_ADAPTIVE_START_LEVEL);

    for (let b = 0; b < totalBoards; b += 1) {
      const board = generateAdaptiveLanternBoard(seed, b, staircase.level);
      expect(screen.getByTestId(testId(GAME_ID, 'preview-badge'))).toBeOnTheScreen();

      if (b === 0) {
        // Test "Ready Now" instant skip on board 0.
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
      } else {
        // Let natural preview countdown finish on subsequent boards.
        await advanceTime(clock, board.previewMs + 100);
      }

      expect(screen.getByTestId(testId(GAME_ID, 'pairs-progress'))).toBeOnTheScreen();

      const pairs = pairIndicesForBoard(board);
      // Exercise mismatch reveal (550ms) once on board 0 while still staying well above 0.55 efficiency (8/9 = 0.89).
      if (b === 0) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'card', String(pairs[0][0]))));
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'card', String(pairs[1][0]))));
        await advanceTime(clock, MISMATCH_REVEAL_MS + 60);
      }

      for (const [idxA, idxB] of pairs) {
        await advanceTime(clock, 150);
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'card', String(idxA))));
        await advanceTime(clock, 150);
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'card', String(idxB))));
      }

      expect(screen.getByTestId(testId(GAME_ID, 'board-outcome'))).toBeOnTheScreen();
      staircase = stepLanternAdaptiveStaircase(staircase, true);
      await advanceTime(clock, BOARD_COMPLETE_BEAT_MS + 100);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-boards'))).toHaveTextContent('4/4');
    expect(screen.getByTestId(testId(GAME_ID, 'result-efficiency'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-combo'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.7);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down to 3x4 boards on Adaptive timeouts and persists a lower dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'lantern-adaptive-low';

    await render(
      <LanternPairsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalBoards = difficultyConfigFor('adaptive').boards;
    let staircase = createLanternStaircase(LANTERN_ADAPTIVE_START_LEVEL);

    for (let b = 0; b < totalBoards; b += 1) {
      const board = generateAdaptiveLanternBoard(seed, b, staircase.level);
      if (b === 1) {
        // After board 0 timed out, level stepped down from 2 (4x4) to 1 (3x4 = 12 cards).
        expect(board.cards.length).toBe(12);
        expect(screen.queryByTestId(testId(GAME_ID, 'card', '12'))).toBeNull();
      }
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
      await advanceTime(clock, board.timeLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'board-outcome'))).toHaveTextContent("Time's Up");
      staircase = stepLanternAdaptiveStaircase(staircase, false);
      await advanceTime(clock, BOARD_COMPLETE_BEAT_MS + 100);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-boards'))).toHaveTextContent('0/4');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.18);
    expect(difficulty.challengeRating).toBeLessThan(0.3);
  });

  it('supports dev QA force-win and surfaces rejected persistence without showing a reward', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('storage offline'));

    await render(
      <LanternPairsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="lantern-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /storage offline/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
