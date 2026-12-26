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
  POLARITY_ADAPTIVE_START_LEVEL,
  createPolarityStaircase,
  difficultyConfigFor,
  generateAdaptivePolarityRound,
  oppositeSide,
  stepPolarityAdaptiveStaircase,
  type PolarityRound,
} from '../engine';
import PolaritySwapScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 22-trial Adaptive Polarity Swap run via side paddle `onPressIn`. */
async function playFullAdaptivePolarityRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createPolarityStaircase(POLARITY_ADAPTIVE_START_LEVEL);
  const rounds: PolarityRound[] = [];
  let directCount = 0;
  let invertedCount = 0;
  let ruleSwitchCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptivePolarityRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    if (round.isInverted) invertedCount += 1;
    else directCount += 1;
    if (round.isRuleSwitch) ruleSwitchCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stage-frame'))).toBeOnTheScreen();

    // Deterministic 180ms inversion cost: 360ms direct vs 540ms inverted.
    const rtMs = round.isInverted ? 540 : 360;
    await advanceTime(clock, rtMs);

    const side = answerCorrectly
      ? round.expectedSide
      : oppositeSide(round.expectedSide);
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'paddles', side)),
      'pressIn',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepPolarityAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (250ms) or MISS_FEEDBACK_MS (450ms).
    await advanceTime(clock, answerCorrectly ? 300 : 500);
  }

  return {
    directCount,
    invertedCount,
    ruleSwitchCount,
    adaptiveLevel: staircase.level,
  };
}

describe('PolaritySwapScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders cleanly in default mode and transitions through 2-step tutorial completion and skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <PolaritySwapScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="polarity-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stage'))).toBeOnTheScreen();

    // Step 0: SAME SIDE, orb on Left -> wrong tap (right) stays in step 0, left succeeds.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'right')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'left')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: OPPOSITE SIDE, orb on Left -> wrong tap (left) stays in step 1, right succeeds.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'left')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'right')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <PolaritySwapScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="polarity-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, displays Inversion cost in Results, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'polarity-adaptive-high';

    await render(
      <PolaritySwapScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptivePolarityRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.directCount).toBeGreaterThan(0);
    expect(run.invertedCount).toBeGreaterThan(0);
    expect(run.ruleSwitchCount).toBeGreaterThan(0);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (22/22)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-inverted-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByText('Inversion cost')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-inversion-cost'))).toHaveTextContent(
      '+180 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-rule-switches'))).toHaveTextContent(
      `${run.ruleSwitchCount}/${run.ruleSwitchCount}`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('22');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      inversionCostMs: number;
      ruleSwitchCount: number;
      invertedAccuracy: number;
    };
    expect(raw.inversionCostMs).toBe(180);
    expect(raw.ruleSwitchCount).toBe(run.ruleSwitchCount);
    expect(raw.invertedAccuracy).toBe(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'polarity-adaptive-low';

    await render(
      <PolaritySwapScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptivePolarityRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/22)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win and persists completed results cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <PolaritySwapScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="polarity-qa-win"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
