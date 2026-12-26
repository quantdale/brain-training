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
  OPTION_SLOTS,
  createTangramStaircase,
  difficultyConfigFor,
  generateAdaptiveTangramRound,
  stepTangramAdaptiveStaircase,
  type OptionSlot,
  type TangramRound,
} from '../engine';
import SilhouetteFitScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongSlotFor(expected: OptionSlot): OptionSlot {
  return OPTION_SLOTS.find((slot) => slot !== expected) ?? 'A';
}

/** Drive a full 10-round Adaptive Silhouette Fit run. */
async function playFullAdaptiveTangramRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createTangramStaircase();
  const rounds: TangramRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveTangramRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'courtyard-frame'))).toBeOnTheScreen();

    // Verify mental-rotation cue appears on Tiers 3..6 and stays absent on Tiers 0..2.
    if (round.rotationRequired) {
      expect(screen.getByTestId(testId(GAME_ID, 'play', 'rotation-cue'))).toBeOnTheScreen();
    } else {
      expect(screen.getByTestId(testId(GAME_ID, 'play', 'direct-cue'))).toBeOnTheScreen();
    }

    await advanceTime(clock, 1700);

    const slot = answerCorrectly
      ? round.expectedSlot
      : wrongSlotFor(round.expectedSlot);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'play', 'option', slot)));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'play', 'cavity-solution'))).toBeOnTheScreen();

    staircase = stepTangramAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (480ms) or MISS_FEEDBACK_MS (860ms).
    await advanceTime(clock, answerCorrectly ? 560 : 940);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('SilhouetteFitScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (unrotated L & 90-degree rotated L) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <SilhouetteFitScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="tangram-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: L-tetromino cavity unrotated -> answer is slot 'B'.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'direct-cue'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'option', 'B')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: L-tetromino cavity rotated 90° -> answer is slot 'C' (wrong tap on mirror lure 'A' prompts hint).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'rotation-cue'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'option', 'A')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'option', 'C')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <SilhouetteFitScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="tangram-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session through rotation & mirror-lure tiers and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'tangram-adaptive-high';

    await render(
      <SilhouetteFitScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Verify 2×2 option cards meet the >= 74 dp height target.
    for (const slot of OPTION_SLOTS) {
      const cardStyle = StyleSheet.flatten(
        screen.getByTestId(testId(GAME_ID, 'play', 'option', slot)).props.style,
      );
      expect(Math.max(cardStyle.minHeight ?? 0, cardStyle.height ?? 0)).toBeGreaterThanOrEqual(74);
    }

    const run = await playFullAdaptiveTangramRun({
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
    expect(screen.getByTestId(testId(GAME_ID, 'result-rotated-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'tangram-adaptive-low';

    await render(
      <SilhouetteFitScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveTangramRun({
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
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('surfaces rejected persistence errors cleanly without showing rewards', async () => {
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('sqlite busy'));

    await render(
      <SilhouetteFitScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="tangram-reject"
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
