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
  CROSS_SECTION_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createCrossSectionStaircase,
  difficultyConfigFor,
  generateAdaptiveCrossSectionRound,
  stepCrossSectionAdaptiveStaircase,
  type CrossSectionRound,
} from '../engine';
import SpatialSliceViewScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Cross Section run. */
async function playFullAdaptiveRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createCrossSectionStaircase(CROSS_SECTION_ADAPTIVE_START_LEVEL);
  const rounds: CrossSectionRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveCrossSectionRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'solid-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'cut-badge'))).toHaveTextContent(
      round.scenario.cutBadge,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'solid-label'))).toHaveTextContent(
      round.scenario.solidLabel,
    );

    await advanceTime(clock, 1800);

    const choiceIndex = answerCorrectly
      ? round.correctIndex
      : (round.correctIndex + 1) % 4;

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(choiceIndex))));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'feedback-explanation'))).toHaveTextContent(
      round.scenario.explanation,
    );

    staircase = stepCrossSectionAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (650ms) or MISS_FEEDBACK_MS (1050ms).
    await advanceTime(clock, answerCorrectly ? 750 : 1150);
  }

  return { rounds, settledLevel: staircase.level };
}

describe('SpatialSliceViewScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (Cylinder -> Circle, Cone -> Triangle) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <SpatialSliceViewScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="slice-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-cut-badge'))).toHaveTextContent(
      'HORIZONTAL SLICE',
    );

    // Step 0: Cylinder horizontal slice -> wrong tap gives hint, index 0 (Circle) advances.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Cone vertical slice through apex -> index 1 (Triangle) completes tutorial.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-cut-badge'))).toHaveTextContent(
      'VERTICAL THROUGH APEX',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <SpatialSliceViewScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="slice-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive perfect session, climbs to level 6, and persists a high live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'slice-adaptive-high';

    await render(
      <SpatialSliceViewScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Confirm all 4 choice cards meet the >= 78 dp touch target height.
    for (let idx = 0; idx < 4; idx += 1) {
      const cardStyle = StyleSheet.flatten(
        screen.getByTestId(testId(GAME_ID, 'choice', String(idx))).props.style,
      );
      expect(Math.max(cardStyle.minHeight ?? 0, cardStyle.height ?? 0)).toBeGreaterThanOrEqual(78);
    }

    const run = await playFullAdaptiveRun({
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
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.95);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'slice-adaptive-low';

    await render(
      <SpatialSliceViewScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveRun({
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
    expect(difficulty.challengeRating).toBeLessThan(0.35);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win and surfaces rejected persistence errors cleanly', async () => {
    const persister = makeSessionPersister();
    const { unmount } = await render(
      <SpatialSliceViewScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="slice-qa-win"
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

    // Persist failure path shows error and omits reward banner.
    const failingPersister = makeSessionPersister();
    failingPersister.completeSession.mockRejectedValue(new Error('sqlite locked'));

    await render(
      <SpatialSliceViewScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="slice-qa-fail"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(/sqlite locked/);
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
  });
});
