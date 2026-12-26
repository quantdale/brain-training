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
  MAZE_ADAPTIVE_START_LEVEL,
  MAX_MISTAKES_PER_ROUND,
  ROUND_FEEDBACK_MS,
  coordsEqual,
  createMazeStaircase,
  difficultyConfigFor,
  findShortestSafePath,
  generateAdaptiveMazeRound,
  stepMazeAdaptiveStaircase,
  type GridCoord,
  type MazeRound,
} from '../engine';
import LanternMazeScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Plan a short walk from start to hit 2 distinct briar hazards on `round`. */
function planTwoBriarHits(round: MazeRound): {
  readonly steps: readonly { coord: GridCoord; isHazard: boolean }[];
} {
  const revealed = new Set<string>();
  const steps: { coord: GridCoord; isHazard: boolean }[] = [];
  let cur = round.start;

  for (let hit = 0; hit < MAX_MISTAKES_PER_ROUND; hit += 1) {
    const queue: { pos: GridCoord; path: GridCoord[] }[] = [{ pos: cur, path: [] }];
    const visited = new Set<string>([`${cur.row},${cur.col}`]);
    let found: { setup: GridCoord[]; hazard: GridCoord } | null = null;

    while (queue.length > 0 && found === null) {
      const item = queue.shift()!;
      for (const [dr, dc] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const nr = item.pos.row + dr;
        const nc = item.pos.col + dc;
        if (nr < 0 || nr >= round.gridSize || nc < 0 || nc >= round.gridSize) continue;
        const next = { row: nr, col: nc };
        const key = `${nr},${nc}`;
        if (round.grid[nr][nc]) {
          if (!revealed.has(key)) {
            found = { setup: item.path, hazard: next };
            break;
          }
          continue;
        }
        if (coordsEqual(next, round.goal) || visited.has(key)) continue;
        visited.add(key);
        queue.push({ pos: next, path: [...item.path, next] });
      }
    }

    expect(found).not.toBeNull();
    for (const s of found!.setup) {
      steps.push({ coord: s, isHazard: false });
      cur = s;
    }
    steps.push({ coord: found!.hazard, isHazard: true });
    revealed.add(`${found!.hazard.row},${found!.hazard.col}`);
  }

  return { steps };
}

describe('LanternMazeScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 3x3 courtyard tutorial (including briar feedback) and supports Skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <LanternMazeScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="maze-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Hide briars first, then tap the briar at (1, 0) to verify forgiving tutorial feedback.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ready')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '1-0')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-message'))).toHaveTextContent(
      /Hidden briar/i,
    );

    // Step along the safe route from bottom-left (2,0) to top-right Shrine (0,2).
    for (const key of ['2-1', '1-1', '0-1', '0-2']) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', key)));
    }

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <LanternMazeScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="maze-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('runs study countdown with Ready Now skip, steps cleanly to Shrine, ramps Adaptive to 5x5, and persists high challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'maze-adaptive-high';

    await render(
      <LanternMazeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = difficultyConfigFor('adaptive').rounds;
    let staircase = createMazeStaircase(MAZE_ADAPTIVE_START_LEVEL);

    for (let r = 0; r < totalRounds; r += 1) {
      const round = generateAdaptiveMazeRound(seed, r, staircase.level);
      expect(screen.getByTestId(testId(GAME_ID, 'study-badge'))).toBeOnTheScreen();

      if (r === 2) {
        // After 2 flawless rounds from level 2, staircase stepped up to level 3 (5×5)!
        expect(round.gridSize).toBe(5);
        expect(screen.getByTestId(testId(GAME_ID, 'tile', '4-4'))).toBeOnTheScreen();
      }

      if (r === 0) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
      } else {
        await advanceTime(clock, round.studyMs + 100);
      }

      expect(screen.getByTestId(testId(GAME_ID, 'steps-count'))).toBeOnTheScreen();

      const path = findShortestSafePath(round.grid, round.start, round.goal)!;
      for (let i = 1; i < path.length; i += 1) {
        await advanceTime(clock, 120);
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, 'tile', `${path[i].row}-${path[i].col}`)),
        );
      }

      expect(screen.getByTestId(testId(GAME_ID, 'round-outcome'))).toHaveTextContent(
        /Clean Path/i,
      );
      staircase = stepMazeAdaptiveStaircase(staircase, true);
      await advanceTime(clock, ROUND_FEEDBACK_MS + 100);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('6/6');
    expect(screen.getByTestId(testId(GAME_ID, 'result-flawless'))).toHaveTextContent('6/6');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on Adaptive briar failures and persists a lower dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'maze-adaptive-low';

    await render(
      <LanternMazeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = difficultyConfigFor('adaptive').rounds;
    let staircase = createMazeStaircase(MAZE_ADAPTIVE_START_LEVEL);

    for (let r = 0; r < totalRounds; r += 1) {
      const round = generateAdaptiveMazeRound(seed, r, staircase.level);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));

      const plan = planTwoBriarHits(round);
      for (const step of plan.steps) {
        await advanceTime(clock, 120);
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, 'tile', `${step.coord.row}-${step.coord.col}`)),
        );
      }

      expect(screen.getByTestId(testId(GAME_ID, 'round-outcome'))).toHaveTextContent(
        /Briar Tangled/i,
      );
      staircase = stepMazeAdaptiveStaircase(staircase, false);
      await advanceTime(clock, ROUND_FEEDBACK_MS + 100);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('0/6');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(difficulty.challengeRating).toBeLessThan(0.3);
  });

  it('supports dev QA force-win and surfaces rejected persistence without showing a reward', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('storage offline'));

    await render(
      <LanternMazeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="maze-qa"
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
