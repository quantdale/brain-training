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
  DUAL_KEY_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  difficultyConfigFor,
  firstUnlitLane,
  generateAdaptiveDualKeyBeat,
  stepDualKeyAdaptiveStaircase,
  type DualKeyBeat,
} from '../engine';
import DualKeyScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 24-beat Adaptive Dual Key run via 3D lane key `onPressIn`. */
async function playFullAdaptiveDualKeyRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalBeats = difficultyConfigFor('adaptive').beats;

  let adaptiveLevel = DUAL_KEY_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  const beats: DualKeyBeat[] = [];
  let singleCount = 0;
  let doubleCount = 0;

  for (let i = 0; i < totalBeats; i += 1) {
    const beat = generateAdaptiveDualKeyBeat(seed, i, adaptiveLevel, beats);
    beats.push(beat);

    if (beat.isDouble) doubleCount += 1;
    else singleCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'reef-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'mode-badge'))).toHaveTextContent(
      beat.isDouble ? 'DOUBLE PEARL · 2 TAPS' : 'SINGLE PEARL',
    );

    if (answerCorrectly) {
      // Alternate tap order on double-pearl beats to prove any-order clearing works in UI.
      const order =
        beat.isDouble && i % 2 === 1 ? [...beat.targetLanes].reverse() : beat.targetLanes;
      for (let tapIdx = 0; tapIdx < order.length; tapIdx += 1) {
        await advanceTime(clock, tapIdx === 0 ? 320 : 180);
        const keycap = screen.getByTestId(testId(GAME_ID, 'lane-keys', String(order[tapIdx])));
        await fireEvent(keycap, 'pressIn');
        // Verify the double-fire guard ignores the trailing press event.
        await fireEvent.press(keycap);

        if (tapIdx < order.length - 1) {
          expect(screen.getByTestId(testId(GAME_ID, 'mode-badge'))).toHaveTextContent(
            'DOUBLE PEARL · 1/2',
          );
        }
      }
    } else {
      await advanceTime(clock, 360);
      const wrongLane = firstUnlitLane(beat.targetLanes);
      const keycap = screen.getByTestId(testId(GAME_ID, 'lane-keys', String(wrongLane)));
      await fireEvent(keycap, 'pressIn');
      await fireEvent.press(keycap);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'beat-feedback'))).toBeOnTheScreen();

    const stepped = stepDualKeyAdaptiveStaircase(adaptiveLevel, correctRun, answerCorrectly);
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (230ms) or MISS_FEEDBACK_MS (430ms).
    await advanceTime(clock, answerCorrectly ? 270 : 470);
  }

  return { singleCount, doubleCount, adaptiveLevel };
}

describe('DualKeyScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('transitions through the 2-step interactive tutorial (single lane 1, double lanes 0 & 3 in any order) and skip path', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <DualKeyScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="dual-key-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mode-badge'))).toHaveTextContent(
      'SINGLE PEARL',
    );

    // Step 0: wrong tap yields feedback, then lane 1 (Shell) succeeds.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-keys', '0')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-keys', '1')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Double-Pearl in lanes 0 & 3 -> tap 3 first (any order!), then wrong lane 2, then lane 0.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mode-badge'))).toHaveTextContent(
      'DOUBLE PEARL · 2 TAPS',
    );
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-keys', '3')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mode-badge'))).toHaveTextContent(
      'DOUBLE PEARL · 1/2',
    );

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-keys', '2')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-keys', '0')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <DualKeyScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="dual-key-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, displays single/double accuracy, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'dual-key-adaptive-high';

    await render(
      <DualKeyScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveDualKeyRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.singleCount).toBeGreaterThan(0);
    expect(run.doubleCount).toBeGreaterThan(0);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (24/24)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-single-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-double-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('24');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      singleAccuracy: number;
      doubleAccuracy: number;
      bestStreak: number;
      meanReactionMs: number;
    };
    expect(raw.singleAccuracy).toBe(1);
    expect(raw.doubleAccuracy).toBe(1);
    expect(raw.bestStreak).toBe(24);
    expect(raw.meanReactionMs).toBeGreaterThan(0);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'dual-key-adaptive-low';

    await render(
      <DualKeyScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveDualKeyRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/24)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports pause/resume, QA force-complete, and surfaces rejected persistence without showing reward', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValueOnce(new Error('storage offline'));

    await render(
      <DualKeyScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="dual-key-qa-err"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId(testId(GAME_ID, 'pause-overlay'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));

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
