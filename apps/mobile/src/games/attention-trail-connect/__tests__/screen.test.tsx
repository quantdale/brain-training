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
  TRAIL_ADAPTIVE_START_LEVEL,
  createTrailStaircase,
  difficultyConfigFor,
  generateAdaptiveTrailRound,
  stepTrailAdaptiveStaircase,
  trailModeBadgeLabel,
} from '../engine';
import StarlightTrailScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

async function playFullAdaptiveTrailRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  outcome: 'clean' | 'timeout';
}) {
  const { seed, clock, outcome } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createTrailStaircase(TRAIL_ADAPTIVE_START_LEVEL);
  const visitedModes: string[] = [];
  const visitedNodeCounts: number[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveTrailRound(seed, i, staircase.level);
    visitedModes.push(round.mode);
    visitedNodeCounts.push(round.nodeCount);

    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'mode-pill'))).toHaveTextContent(
      trailModeBadgeLabel(round.mode),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'node-progress'))).toHaveTextContent(
      `0 / ${round.nodeCount}`,
    );

    if (outcome === 'clean') {
      for (let k = 0; k < round.nodes.length; k += 1) {
        await advanceTime(clock, 350);
        const node = round.nodes[k];
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, 'node', node.label.toLowerCase())),
        );
      }
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepTrailAdaptiveStaircase(staircase, true, 0);
      await advanceTime(clock, 600);
    } else {
      // Tap one wrong node first to exercise wrong-tap flash without dying, then let round time out.
      await advanceTime(clock, 400);
      await fireEvent.press(
        screen.getByTestId(testId(GAME_ID, 'node', round.nodes[2].label.toLowerCase())),
      );
      expect(screen.getByTestId(testId(GAME_ID, 'node-progress'))).toHaveTextContent(
        `0 / ${round.nodeCount}`,
      );
      await advanceTime(clock, round.timeLimitMs + 100);
      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
      staircase = stepTrailAdaptiveStaircase(staircase, false, 1);
      await advanceTime(clock, 700);
    }
  }

  return { visitedModes, visitedNodeCounts, settledLevel: staircase.level };
}

describe('StarlightTrailScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 1 → A → 2 → B tutorial and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <StarlightTrailScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="trail-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-board'))).toBeOnTheScreen();

    // Tapping wrong node first gives corrective hint.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-node', 'a')));
    expect(screen.getByText(/Tap "1" next/i)).toBeOnTheScreen();

    // Complete 1 -> A -> 2 -> B in exact order.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-node', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-node', 'a')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-node', '2')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-node', 'b')));

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <StarlightTrailScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="trail-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a clean 5-round Adaptive run, climbs the staircase, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'trail-adaptive-high';

    await render(
      <StarlightTrailScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveTrailRun({ seed, clock, outcome: 'clean' });
    expect(run.visitedNodeCounts).toEqual([8, 8, 10, 10, 12]);
    expect(run.settledLevel).toBe(4);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('5/5');
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-wrong-taps'))).toHaveTextContent('0');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.7);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down into numeric trails on timeouts and persists a lower adaptive challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'trail-adaptive-low';

    await render(
      <StarlightTrailScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveTrailRun({ seed, clock, outcome: 'timeout' });
    expect(run.visitedModes).toEqual(['alternating', 'numeric', 'numeric', 'numeric', 'numeric']);
    expect(run.visitedNodeCounts).toEqual([8, 8, 6, 6, 6]);
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('0/5');
    expect(screen.getByTestId(testId(GAME_ID, 'result-wrong-taps'))).toHaveTextContent('5');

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
      <StarlightTrailScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="trail-qa"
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
