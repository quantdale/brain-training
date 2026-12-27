import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import type { StudioSessionPersistence } from '@/components/game-host/studio-persist';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  expectConsoleNoise,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  BALANCE_POINT_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createBalancePointStaircase,
  difficultyConfigFor,
  generateAdaptiveBalancePointRound,
  stepBalancePointAdaptiveStaircase,
  type BalancePointRound,
} from '../engine';
import BalancePointScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongIndexFor(round: BalancePointRound): number {
  return (round.correctIndex + 1) % round.options.length;
}

/** Drive a full 10-round Adaptive Balance Point session. */
async function playFullAdaptiveBalancePointRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createBalancePointStaircase(BALANCE_POINT_ADAPTIVE_START_LEVEL);
  const rounds: BalancePointRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveBalancePointRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'scale-tray'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'metric-badge'))).toHaveTextContent(
      round.metricBadge,
    );

    await advanceTime(clock, 1_400);

    const idx = answerCorrectly ? round.correctIndex : wrongIndexFor(round);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'option', String(idx))), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'shortcut-detail'))).toBeOnTheScreen();

    staircase = stepBalancePointAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (820ms) or MISS_FEEDBACK_MS (1200ms).
    await advanceTime(clock, answerCorrectly ? 900 : 1_300);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('BalancePointScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2-step tutorial ([4, 7, 10] MEDIAN -> 7, [2, 6, 10] MEAN -> 6) and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <BalancePointScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="scale-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-metric-badge'))).toHaveTextContent(
      'MEDIAN (Middle)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '0'))).toHaveTextContent('4');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '1'))).toHaveTextContent('7');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '2'))).toHaveTextContent('10');

    // Step 0: tap 7 (option 1).
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-option', '1')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target-slot'))).toHaveTextContent('7');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: [2, 6, 10] MEAN -> tap 6 (option 1).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-metric-badge'))).toHaveTextContent(
      'MEAN (Average)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '0'))).toHaveTextContent('2');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '1'))).toHaveTextContent('6');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '2'))).toHaveTextContent('10');

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-option', '1')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target-slot'))).toHaveTextContent('6');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <BalancePointScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="scale-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs on a high-accuracy Adaptive run and persists live climbed challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'scale-adaptive-high';

    await render(
      <BalancePointScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveBalancePointRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.78);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on a low-accuracy Adaptive run and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'scale-adaptive-low';

    await render(
      <BalancePointScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveBalancePointRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/10)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and surfaces persist failure cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    const { unmount } = await render(
      <BalancePointScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="scale-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);

    await unmount();

    // Verify persist failure renders error notice + retry button without crashing.
    const failingPersister: StudioSessionPersistence = {
      completeSession: jest.fn(async () => {
        throw new Error('SQLite busy');
      }),
    };

    await render(
      <BalancePointScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="scale-qa-fail"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(
      /failed to persist completed session.*SQLite busy/,
      async () => {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
        await act(async () => {});
      },
    );

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /SQLite busy/,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'persist-retry'))).toBeOnTheScreen();
  });
});
