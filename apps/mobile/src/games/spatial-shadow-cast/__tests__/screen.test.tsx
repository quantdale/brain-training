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
  SHADOW_CAST_ADAPTIVE_START_LEVEL,
  createShadowCastStaircase,
  difficultyConfigFor,
  generateAdaptiveShadowCastRound,
  stepShadowCastAdaptiveStaircase,
  viewDisplayLabel,
  type ShadowCastRound,
} from '../engine';
import SpatialShadowCastScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Shadow Cast session cleanly. */
async function playFullAdaptiveRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createShadowCastStaircase(SHADOW_CAST_ADAPTIVE_START_LEVEL);
  const rounds: ShadowCastRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveShadowCastRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'sculpture-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'view-badge'))).toHaveTextContent(
      viewDisplayLabel(round.view),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'stage-axis-label'))).toBeOnTheScreen();

    await advanceTime(clock, 1800);

    const choiceIndex = answerCorrectly
      ? round.correctChoiceIndex
      : (round.correctChoiceIndex + 1) % 4;

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(choiceIndex))));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepShadowCastAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (380ms) or MISS_FEEDBACK_MS (760ms).
    await advanceTime(clock, answerCorrectly ? 450 : 840);
  }

  return { rounds, settledLevel: staircase.level };
}

describe('SpatialShadowCastScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (TOP VIEW then FRONT VIEW) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <SpatialShadowCastScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="shadow-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stage'))).toBeOnTheScreen();

    // Step 0 (TOP VIEW of L-stack): wrong tap gives hint, correct index 0 advances.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1 (FRONT VIEW of stepped 3-2-1 stack): correct index 1 finishes tutorial.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <SpatialShadowCastScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="shadow-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive perfect session, climbs to tier 6, and persists a high challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'shadow-adaptive-high';

    await render(
      <SpatialShadowCastScreen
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
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-views'))).toBeOnTheScreen();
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
    const seed = 'shadow-adaptive-low';

    await render(
      <SpatialShadowCastScreen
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
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win and persists atomically', async () => {
    const persister = makeSessionPersister();

    await render(
      <SpatialShadowCastScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="shadow-qa-win"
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
  });
});
