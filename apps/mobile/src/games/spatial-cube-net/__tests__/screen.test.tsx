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
  FACE_CHOICES,
  GAME_ID,
  GAME_VERSION,
  createCubeNetStaircase,
  difficultyConfigFor,
  generateAdaptiveCubeNetRound,
  stepCubeNetAdaptiveStaircase,
  type CubeNetRound,
  type FaceChoice,
} from '../engine';
import OrigamiBoxScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongChoiceFor(expected: FaceChoice): FaceChoice {
  return FACE_CHOICES.find((c) => c !== expected) ?? 'A';
}

/** Drive a full 10-round Adaptive Origami Box run, alternating net-face taps and A–E button taps. */
async function playFullAdaptiveOrigamiRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createCubeNetStaircase();
  const rounds: CubeNetRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveCubeNetRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'blueprint-frame'))).toBeOnTheScreen();

    await advanceTime(clock, 1800);

    const choice = answerCorrectly
      ? round.expectedChoice
      : wrongChoiceFor(round.expectedChoice);

    // Even rounds tap directly on the unfolded cube-net tile; odd rounds tap the A–E button row.
    const targetId =
      i % 2 === 0
        ? testId(GAME_ID, 'play', 'net-face', choice)
        : testId(GAME_ID, 'play', 'choice', choice);

    await fireEvent.press(screen.getByTestId(targetId));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepCubeNetAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (440ms) or MISS_FEEDBACK_MS (820ms).
    await advanceTime(clock, answerCorrectly ? 500 : 900);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('OrigamiBoxScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (net tap & button tap) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <OrigamiBoxScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="cube-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: classic cross net with ★ at center -> opposite is 'E' (tap directly on net tile).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'net-face', 'E')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: classic cross net with ★ at left wing -> opposite is 'C' (tap button row).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', 'C')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <OrigamiBoxScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="cube-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via both net tiles and A–E buttons and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'cube-adaptive-high';

    await render(
      <OrigamiBoxScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Verify touch-target floor (>= 44 dp on net faces, >= 50 dp on A–E buttons).
    for (const choice of FACE_CHOICES) {
      const netFaceStyle = StyleSheet.flatten(
        screen.getByTestId(testId(GAME_ID, 'play', 'net-face', choice)).props.style,
      );
      expect(Math.max(netFaceStyle.minHeight ?? 0, netFaceStyle.height ?? 0)).toBeGreaterThanOrEqual(
        44,
      );

      const buttonStyle = StyleSheet.flatten(
        screen.getByTestId(testId(GAME_ID, 'play', 'choice', choice)).props.style,
      );
      expect(Math.max(buttonStyle.minHeight ?? 0, buttonStyle.height ?? 0)).toBeGreaterThanOrEqual(
        50,
      );
    }

    const run = await playFullAdaptiveOrigamiRun({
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
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'cube-adaptive-low';

    await render(
      <OrigamiBoxScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveOrigamiRun({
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
      <OrigamiBoxScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="cube-reject"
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
