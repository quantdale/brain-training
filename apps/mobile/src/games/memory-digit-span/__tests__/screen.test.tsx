import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  DIGIT_SPAN_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  INTER_DIGIT_GAP_MS,
  createDigitSpanStaircase,
  difficultyConfigFor,
  generateAdaptiveDigitSpanRound,
  stepDigitSpanStaircase,
  type DigitSpanRound,
} from '../engine';
import VaultDigitsScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Advance fake timers through every flashed digit and inter-digit gap of one round. */
async function waitThroughShowPhase(
  clock: ReturnType<typeof createFakeClock>,
  round: DigitSpanRound,
) {
  for (let i = 0; i < round.digits.length; i += 1) {
    expect(screen.getByTestId(testId(GAME_ID, 'flash-digit'))).toHaveTextContent(
      String(round.digits[i]),
    );
    await advanceTime(clock, round.flashMs + 10);
    if (i < round.digits.length - 1) {
      await advanceTime(clock, INTER_DIGIT_GAP_MS + 10);
    }
  }
  expect(screen.getByTestId(testId(GAME_ID, 'input-ready'))).toBeOnTheScreen();
}

/** Drive a full 7-round Adaptive Vault Digits session through show, keypad input, and feedback. */
async function playFullAdaptiveDigitSpanRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
  exerciseBackspaceOnRound0?: boolean;
}) {
  const { seed, clock, answerCorrectly, exerciseBackspaceOnRound0 = false } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createDigitSpanStaircase(DIGIT_SPAN_ADAPTIVE_START_LEVEL);
  let maxExpectedSpan = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveDigitSpanRound(seed, i, staircase.level);
    maxExpectedSpan = Math.max(maxExpectedSpan, round.span);

    expect(screen.getByTestId(testId(GAME_ID, 'vault-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'direction-badge'))).toHaveTextContent(
      round.direction === 'reverse' ? 'REVERSE (BACKWARDS)' : 'FORWARD',
    );

    await waitThroughShowPhase(clock, round);

    const digitsToKey = answerCorrectly
      ? round.expectedDigits
      : round.expectedDigits.map((d, idx) => (idx === 0 ? (d + 1) % 10 : d));

    if (exerciseBackspaceOnRound0 && i === 0) {
      const wrongFirst = (digitsToKey[0] + 2) % 10;
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'key', String(wrongFirst))));
      expect(screen.getByTestId(testId(GAME_ID, 'slots', '0'))).toHaveTextContent(
        String(wrongFirst),
      );
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'key', 'backspace')));
    }

    for (const digit of digitsToKey) {
      await advanceTime(clock, 120);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'key', String(digit))));
    }

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    staircase = stepDigitSpanStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (650ms) or WRONG_FEEDBACK_MS (1050ms).
    await advanceTime(clock, answerCorrectly ? 700 : 1100);
  }

  return { settledLevel: staircase.level, maxExpectedSpan };
}

describe('VaultDigitsScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step forward & reverse interactive tutorial and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <VaultDigitsScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="vault-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-direction-badge'))).toHaveTextContent(
      'FORWARD',
    );

    // Step 0: test backspace and wrong entry retry, then key 4, 7, 2.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', '9')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', 'backspace')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', '4')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', '7')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', '2')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: reverse code 3 · 8 · 5 -> key 5, 8, 3.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-direction-badge'))).toHaveTextContent(
      'REVERSE (BACKWARDS)',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', '5')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', '8')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-key', '3')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <VaultDigitsScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="vault-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session with backspace, enforces 44dp keypad targets, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'vault-adaptive-high';

    await render(
      <VaultDigitsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Verify keypad buttons declare >= 44 dp minHeight directly on Pressable style.
    const key5 = screen.getByTestId(testId(GAME_ID, 'key', '5'));
    const flatStyle = StyleSheet.flatten(key5.props.style) as { minHeight?: number } | undefined;
    expect(flatStyle?.minHeight).toBeGreaterThanOrEqual(44);

    const run = await playFullAdaptiveDigitSpanRun({
      seed,
      clock,
      answerCorrectly: true,
      exerciseBackspaceOnRound0: true,
    });
    expect(run.settledLevel).toBe(5);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (7/7)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-span'))).toHaveTextContent('7 digits');
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('7');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    expect(
      (persisted.session.rawResult as { maxSpanCleared: number }).maxSpanCleared,
    ).toBe(7);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'vault-adaptive-low';

    await render(
      <VaultDigitsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveDigitSpanRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/7)');
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-span'))).toHaveTextContent('—');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(difficulty.challengeRating).toBeLessThan(0.25);
  });

  it('supports dev QA force-win completion and persists exactly one session', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <VaultDigitsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="vault-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(testId(GAME_ID, 'persist-error'))).toBeNull();
  });
});
