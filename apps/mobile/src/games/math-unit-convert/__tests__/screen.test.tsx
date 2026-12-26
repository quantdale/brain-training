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
  UNIT_ADAPTIVE_START_LEVEL,
  buildTutorialRound,
  createUnitStaircase,
  difficultyConfigFor,
  generateAdaptiveUnitRound,
  stepUnitAdaptiveStaircase,
  type UnitConvertRound,
} from '../engine';
import MeasureCraftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongOptionIndexFor(round: UnitConvertRound): number {
  return (round.correctIndex + 1) % round.options.length;
}

/** Drive a full 12-round Adaptive Measure Craft session. */
async function playFullAdaptiveUnitRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createUnitStaircase(UNIT_ADAPTIVE_START_LEVEL);
  const rounds: UnitConvertRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveUnitRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'gauge-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'source-value'))).toHaveTextContent(
      round.sourceDisplay,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'target-value'))).toHaveTextContent(
      `? ${round.targetUnit}`,
    );

    await advanceTime(clock, 1_100);

    const chosenIndex = answerCorrectly ? round.correctIndex : wrongOptionIndexFor(round);
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'option', String(chosenIndex))),
      'pressIn',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-detail'))).toHaveTextContent(round.ruleText);

    staircase = stepUnitAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (720ms) or MISS_FEEDBACK_MS (1150ms).
    await advanceTime(clock, answerCorrectly ? 780 : 1220);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('MeasureCraftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2-step tutorial (2.5 km -> 2,500 m, 1.5 hr -> 90 min) and supports skip', async () => {
    const step0 = buildTutorialRound(0);
    const step1 = buildTutorialRound(1);
    const freshStore = createInMemoryTutorialStore();

    const { unmount } = await render(
      <MeasureCraftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="unit-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-source-value'))).toHaveTextContent(
      '2.5 km',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target-value'))).toHaveTextContent('? m');

    // Step 0: tap 2,500 m.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', String(step0.correctIndex))),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 1.5 hr -> ? min -> tap 90 min.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-source-value'))).toHaveTextContent(
      '1.5 hr',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target-value'))).toHaveTextContent(
      '? min',
    );
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', String(step1.correctIndex))),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <MeasureCraftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="unit-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a high-accuracy Adaptive session, shows results, and persists climbed challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'unit-adaptive-high';

    await render(
      <MeasureCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveUnitRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);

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
    const seed = 'unit-adaptive-low';

    await render(
      <MeasureCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveUnitRun({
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

  it('supports dev QA force-win completion and persists session cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <MeasureCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="unit-qa"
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
