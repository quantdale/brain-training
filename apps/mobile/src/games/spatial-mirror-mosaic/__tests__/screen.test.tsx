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
  generateMirrorPuzzle,
  getDifficultyConfig,
  nextAdaptiveTier,
} from '../engine';
import MirrorMosaicScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

describe('MirrorMosaicScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens the interactive tutorial on first play, supports skip and complete-to-play transitions', async () => {
    const { unmount } = await render(
      <MirrorMosaicScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="mirror-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Wrong reflection stone gives hint feedback, correct top-right stone unlocks Start Playing.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-cell-1-1')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-cell-0-1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Completing Mirror Mosaic tutorial immediately starts live play.
    expect(screen.getByTestId(testId(GAME_ID, 'courtyard'))).toBeOnTheScreen();

    await unmount();

    // Skip closes tutorial cleanly back to intro.
    await render(
      <MirrorMosaicScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="mirror-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('renders a 6x6 Citadel cleanly in expert mode with all 36 cells and non-overlapping hitSlop', async () => {
    const clock = createFakeClock(0);
    const seed = 'mirror-6x6-clean';
    const expectedPuzzle = generateMirrorPuzzle(seed, 'expert', 0, 0);
    expect(expectedPuzzle.rows).toBe(6);
    expect(expectedPuzzle.cols).toBe(6);

    await render(
      <MirrorMosaicScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        initialDifficulty="expert"
        persistSession={makeSessionPersister()}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'courtyard'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'status-banner'))).toHaveTextContent('6×6 Citadel');

    // Verify all 18 reference tiles and 18 interactive tiles render cleanly (= 36 cells).
    let refCount = 0;
    let interactiveCount = 0;
    for (let r = 0; r < 6; r += 1) {
      for (let c = 0; c < 6; c += 1) {
        const refNode = screen.queryByTestId(testId(GAME_ID, `ref-${r}-${c}`));
        const intNode = screen.queryByTestId(testId(GAME_ID, `cell-${r}-${c}`));
        if (refNode !== null) refCount += 1;
        if (intNode !== null) {
          interactiveCount += 1;
          const hitSlop = intNode.props.hitSlop as number | undefined;
          // Gap on 6x6 is 6px -> max non-overlapping hitSlop is floor(6 / 2) = 3.
          if (hitSlop !== undefined) {
            expect(hitSlop).toBeLessThanOrEqual(3);
          }
        }
      }
    }
    expect(refCount).toBe(18);
    expect(interactiveCount).toBe(18);

    // Tap every reflected target tile to clear the 6x6 courtyard cleanly.
    for (const target of expectedPuzzle.targetCells) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, `cell-${target.row}-${target.col}`)));
    }
    expect(screen.getByTestId(testId(GAME_ID, 'status-banner'))).toHaveTextContent(
      /SYMMETRY COMPLETE!/,
    );
  });

  it('plays an Adaptive high-accuracy run from 4x4 up to 6x6 Citadel and persists dynamic challengeRating = 1', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'mirror-adaptive-high';
    const totalRounds = getDifficultyConfig('adaptive').totalRounds;

    await render(
      <MirrorMosaicScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    let tier = 0;
    const seenLabels = new Set<string>();

    for (let r = 0; r < totalRounds; r += 1) {
      const puzzle = generateMirrorPuzzle(seed, 'adaptive', r, tier);
      seenLabels.add(puzzle.courtyardLabel);
      expect(screen.getByText(puzzle.courtyardLabel)).toBeOnTheScreen();

      await advanceTime(clock, 800);
      for (const target of puzzle.targetCells) {
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, `cell-${target.row}-${target.col}`)),
        );
      }
      expect(screen.getByTestId(testId(GAME_ID, 'status-banner'))).toHaveTextContent(
        /SYMMETRY COMPLETE!/,
      );

      const remainingRatio = Math.max(0, (puzzle.timeLimitMs - 800) / puzzle.timeLimitMs);
      tier = nextAdaptiveTier(tier, true, true, remainingRatio);
      await advanceTime(clock, 800);
    }

    expect(seenLabels.has('4×4 Courtyard')).toBe(true);
    expect(seenLabels.has('6×6 Citadel')).toBe(true);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-cleared'))).toHaveTextContent('10 / 10');
    expect(screen.getByTestId(testId(GAME_ID, 'stat-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'stat-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-streak'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-avg-time'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBe(1);
    expect(persisted.session.normalizedResult).toBeGreaterThan(0.9);
  });

  it('keeps failing Adaptive players on 4x4 Courtyards through the final round and persists challengeRating = 0.2', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'mirror-adaptive-low';
    const totalRounds = getDifficultyConfig('adaptive').totalRounds;

    await render(
      <MirrorMosaicScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    for (let r = 0; r < totalRounds; r += 1) {
      const puzzle = generateMirrorPuzzle(seed, 'adaptive', r, 0);
      expect(screen.getByTestId(testId(GAME_ID, 'status-banner'))).toHaveTextContent(
        '4×4 Courtyard',
      );
      // Verify no 6x6 cells ever appear for a failing adaptive player.
      expect(screen.queryByTestId(testId(GAME_ID, 'cell-5-5'))).toBeNull();

      await advanceTime(clock, puzzle.timeLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'status-banner'))).toHaveTextContent(
        'COURTYARD SEALED',
      );
      await advanceTime(clock, 1100);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-cleared'))).toHaveTextContent('0 / 10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBe(0.2);
    expect(persisted.session.normalizedResult).toBe(0);
  });
});
