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
  COMPASS_HEADINGS,
  GAME_ID,
  GAME_VERSION,
  createBearingDriftStaircase,
  difficultyConfigFor,
  generateAdaptiveBearingDriftRound,
  stepBearingDriftAdaptiveStaircase,
  type BearingDriftRound,
  type CompassHeading,
} from '../engine';
import BearingDriftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongHeadingFor(target: CompassHeading): CompassHeading {
  return COMPASS_HEADINGS.find((h) => h !== target) ?? 'N';
}

/** Drive a full 10-round Adaptive Bearing Drift run verifying touch targets & final needle reveal. */
async function playFullAdaptiveBearingRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createBearingDriftStaircase();
  const rounds: BearingDriftRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveBearingDriftRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'compass-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'play', 'start-heading'))).toHaveTextContent(
      `START · ${round.startHeading}`,
    );

    const keyStyle = StyleSheet.flatten(
      screen.getByTestId(testId(GAME_ID, 'play', 'bearing', 'N')).props.style,
    );
    expect(Math.max(keyStyle.minHeight ?? 0, keyStyle.height ?? 0)).toBeGreaterThanOrEqual(
      48,
    );

    await advanceTime(clock, 1500);

    const heading = answerCorrectly
      ? round.targetHeading
      : wrongHeadingFor(round.targetHeading);

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'play', 'bearing', heading)),
    );

    // Feedback pill & emerald final-heading needle reveal appear on the rose.
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'play', 'final-needle-reveal')),
    ).toHaveTextContent(round.targetHeading);

    staircase = stepBearingDriftAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (520ms) or MISS_FEEDBACK_MS (920ms).
    await advanceTime(clock, answerCorrectly ? 560 : 960);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('BearingDriftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (N -> 90° CW -> E; E -> 90° CW + 45° CCW -> SE) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <BearingDriftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="compass-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'start-heading')),
    ).toHaveTextContent('START · N');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'turn', '0'))).toHaveTextContent(
      '90° CW ↻',
    );

    // Step 0: wrong tap reveals E, then tapping E completes step 0.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'bearing', 'W')));
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'final-needle-reveal')),
    ).toHaveTextContent('E');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'bearing', 'E')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Start E, turns 90° CW then 45° CCW -> tap SE.
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'start-heading')),
    ).toHaveTextContent('START · E');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'turn', '0'))).toHaveTextContent(
      '90° CW ↻',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'turn', '1'))).toHaveTextContent(
      '45° CCW ↺',
    );

    const keypadStyle = StyleSheet.flatten(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'bearing', 'SE')).props.style,
    );
    expect(
      Math.max(keypadStyle.minHeight ?? 0, keypadStyle.height ?? 0),
    ).toBeGreaterThanOrEqual(48);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'bearing', 'SE')));
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'final-needle-reveal')),
    ).toHaveTextContent('SE');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <BearingDriftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="compass-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs the Adaptive staircase on high accuracy and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'compass-adaptive-high';

    await render(
      <BearingDriftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveBearingRun({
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
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on low accuracy in Adaptive mode and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'compass-adaptive-low';

    await render(
      <BearingDriftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveBearingRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/10)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
    expect(difficulty.challengeRating).toBeLessThan(0.28);
  });

  it('handles QA force-win persistence and surfaces rejected persistence errors cleanly', async () => {
    const happyPersister = makeSessionPersister();
    const { unmount } = await render(
      <BearingDriftScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="compass-qa-win"
        persistSession={happyPersister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(happyPersister.completeSession).toHaveBeenCalledTimes(1);

    await unmount();

    // Persist failure path surfaces error without displaying reward.
    const failingPersister = makeSessionPersister();
    failingPersister.completeSession.mockRejectedValue(new Error('sqlite busy'));

    await render(
      <BearingDriftScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="compass-reject"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /sqlite busy/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
  });
});
