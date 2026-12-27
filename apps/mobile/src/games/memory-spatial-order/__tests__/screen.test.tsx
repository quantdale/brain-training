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
  LANTERN_ORDER_ADAPTIVE_START_LEVEL,
  ROUND_FEEDBACK_MS,
  createLanternOrderStaircase,
  difficultyConfigFor,
  generateAdaptiveLanternOrderRound,
  stepLanternOrderStaircase,
} from '../engine';
import LanternOrderScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

describe('LanternOrderScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2-step tutorial (3-lantern then 4-lantern) and supports Skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <LanternOrderScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="order-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: hide lanterns, tap #2 out of order to verify guidance, then recall 1 -> 2 -> 3.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ready')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', '1-2')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-message'))).toHaveTextContent(
      /tap lantern #1 next/i,
    );

    for (const key of ['0-0', '1-2', '2-1']) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', key)));
    }
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-message'))).toHaveTextContent(
      /1-2-3 recall/i,
    );

    // Advance to Step 1 (4-lantern 1-2-3-4 quick recall).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prompt'))).toHaveTextContent(
      /Step 2 of 2/i,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ready')));
    for (const key of ['1-2', '0-1', '2-1', '1-0']) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', key)));
    }
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <LanternOrderScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="order-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs Adaptive staircase into 5x5 grid on high-accuracy runs and persists live high challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'order-adaptive-high';

    await render(
      <LanternOrderScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = difficultyConfigFor('adaptive').rounds;
    let staircase = createLanternOrderStaircase(LANTERN_ORDER_ADAPTIVE_START_LEVEL);

    for (let r = 0; r < totalRounds; r += 1) {
      const round = generateAdaptiveLanternOrderRound(seed, r, staircase.level);
      expect(screen.getByTestId(testId(GAME_ID, 'study-badge'))).toBeOnTheScreen();

      if (r === 6) {
        // After 6 perfect rounds from level 2 (2,2 -> 3,3 -> 4,4 -> 5), staircase reaches 5×5 with 8 lanterns.
        expect(round.gridSize).toBe(5);
        expect(round.lanternCount).toBe(8);
        expect(screen.getByTestId(testId(GAME_ID, 'tile', '4-4'))).toBeOnTheScreen();
      }

      if (r === 0) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
      } else {
        await advanceTime(clock, round.studyMs + 100);
      }

      expect(screen.getByTestId(testId(GAME_ID, 'recall-progress'))).toBeOnTheScreen();

      for (const lantern of round.lanterns) {
        await advanceTime(clock, 160);
        await fireEvent.press(
          screen.getByTestId(testId(GAME_ID, 'tile', `${lantern.row}-${lantern.col}`)),
        );
      }

      expect(screen.getByTestId(testId(GAME_ID, 'round-outcome'))).toHaveTextContent(
        new RegExp(`Perfect ${round.lanternCount}!`),
      );
      staircase = stepLanternOrderStaircase(staircase, true);
      await advanceTime(clock, ROUND_FEEDBACK_MS + 100);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('8/8');
    expect(screen.getByTestId(testId(GAME_ID, 'result-highest-span'))).toHaveTextContent('8');
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('100%');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on Adaptive mistaps, records partial recall, and persists lower live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'order-adaptive-low';

    await render(
      <LanternOrderScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = difficultyConfigFor('adaptive').rounds;
    let staircase = createLanternOrderStaircase(LANTERN_ORDER_ADAPTIVE_START_LEVEL);

    for (let r = 0; r < totalRounds; r += 1) {
      const round = generateAdaptiveLanternOrderRound(seed, r, staircase.level);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));

      // Recall #1 correctly, then mistap #3 to record partial progress and step down.
      const first = round.lanterns[0];
      const third = round.lanterns[2];
      await advanceTime(clock, 150);
      await fireEvent.press(
        screen.getByTestId(testId(GAME_ID, 'tile', `${first.row}-${first.col}`)),
      );
      await advanceTime(clock, 150);
      await fireEvent.press(
        screen.getByTestId(testId(GAME_ID, 'tile', `${third.row}-${third.col}`)),
      );

      expect(screen.getByTestId(testId(GAME_ID, 'round-outcome'))).toHaveTextContent(
        new RegExp(`Recalled 1/${round.lanternCount}`),
      );
      staircase = stepLanternOrderStaircase(staircase, false);
      await advanceTime(clock, ROUND_FEEDBACK_MS + 100);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-rounds'))).toHaveTextContent('0/8');
    expect(screen.getByTestId(testId(GAME_ID, 'result-highest-span'))).toHaveTextContent('1');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
    expect(difficulty.challengeRating).toBeLessThan(0.3);
  });

  it('supports dev QA force-win and surfaces rejected persistence without showing a reward', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('storage offline'));

    await render(
      <LanternOrderScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="order-qa"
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
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /storage offline/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
