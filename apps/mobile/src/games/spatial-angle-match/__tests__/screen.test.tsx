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
  CHOICE_INDICES,
  GAME_ID,
  GAME_VERSION,
  createAngleMatchStaircase,
  difficultyConfigFor,
  generateAdaptiveAngleMatchRound,
  stepAngleMatchAdaptiveStaircase,
  type AngleMatchRound,
  type ChoiceIndex,
} from '../engine';
import CompassWedgeScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongChoiceIndexFor(correctIndex: ChoiceIndex): ChoiceIndex {
  return CHOICE_INDICES.find((idx) => idx !== correctIndex) ?? 0;
}

/** Drive a full 12-round Adaptive Compass Wedge run verifying touch targets & arc reveals. */
async function playFullAdaptiveCompassRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createAngleMatchStaircase();
  const rounds: AngleMatchRound[] = [];
  let sawMeasure = false;
  let sawMatchWedge = false;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveAngleMatchRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'astrolabe-stage'))).toBeOnTheScreen();

    if (round.mode === 'measure') {
      sawMeasure = true;
      expect(screen.getByTestId(testId(GAME_ID, 'play', 'mode-prompt'))).toHaveTextContent(
        'WHAT IS THIS ANGLE?',
      );
      const firstStyle = StyleSheet.flatten(
        screen.getByTestId(testId(GAME_ID, 'play', 'choice', '0')).props.style,
      );
      expect(Math.max(firstStyle.minHeight ?? 0, firstStyle.height ?? 0)).toBeGreaterThanOrEqual(
        48,
      );
    } else {
      sawMatchWedge = true;
      expect(screen.getByTestId(testId(GAME_ID, 'play', 'mode-prompt'))).toHaveTextContent(
        'PICK THE MATCHING ANGLE',
      );
      const firstStyle = StyleSheet.flatten(
        screen.getByTestId(testId(GAME_ID, 'play', 'choice', '0')).props.style,
      );
      expect(Math.max(firstStyle.minHeight ?? 0, firstStyle.height ?? 0)).toBeGreaterThanOrEqual(
        74,
      );
    }

    await advanceTime(clock, 1600);

    const choiceIndex = answerCorrectly
      ? round.correctIndex
      : wrongChoiceIndexFor(round.correctIndex);

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'play', 'choice', String(choiceIndex))),
    );

    // Feedback pill & exact degree arc label appear on the astrolabe.
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'play', 'arc-degree-reveal'))).toHaveTextContent(
      `${round.targetAngleDeg}°`,
    );

    staircase = stepAngleMatchAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (480ms) or MISS_FEEDBACK_MS (860ms).
    await advanceTime(clock, answerCorrectly ? 520 : 920);
  }

  return { settledLevel: staircase.level, rounds, sawMeasure, sawMatchWedge };
}

describe('CompassWedgeScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (90° right angle & 45° rotated wedge) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <CompassWedgeScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="angle-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: rotated 90° right angle in 'measure' mode (options [45, 90, 120, 150] -> index 1).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', '0')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'arc-degree-reveal'))).toHaveTextContent(
      '90°',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: rotated 45° wedge match in 'match-wedge' mode (options [80, 45, 115, 150] -> index 1).
    const wedgeChoiceStyle = StyleSheet.flatten(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', '1')).props.style,
    );
    expect(
      Math.max(wedgeChoiceStyle.minHeight ?? 0, wedgeChoiceStyle.height ?? 0),
    ).toBeGreaterThanOrEqual(74);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', '1')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'arc-degree-reveal'))).toHaveTextContent(
      '45°',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <CompassWedgeScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="angle-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session across both modes and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'angle-adaptive-high';

    await render(
      <CompassWedgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveCompassRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);
    expect(run.sawMeasure).toBe(true);
    expect(run.sawMatchWedge).toBe(true);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (12/12)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('12');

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
    const seed = 'angle-adaptive-low';

    await render(
      <CompassWedgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveCompassRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/12)');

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
      <CompassWedgeScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="angle-reject"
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
