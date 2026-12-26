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
  RATIO_ADAPTIVE_START_LEVEL,
  createRatioStaircase,
  difficultyConfigFor,
  generateAdaptiveRatioRound,
  stepRatioAdaptiveStaircase,
  type ComparisonChoice,
  type RatioRound,
} from '../engine';
import RatioScalesScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongChoiceFor(expected: ComparisonChoice): ComparisonChoice {
  return expected === 'left' ? 'right' : 'left';
}

/** Drive a full 16-round Adaptive Ratio Scales session. */
async function playFullAdaptiveRatioRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createRatioStaircase(RATIO_ADAPTIVE_START_LEVEL);
  const rounds: RatioRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveRatioRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'scale-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'left-value'))).toHaveTextContent(round.left.display);
    expect(screen.getByTestId(testId(GAME_ID, 'right-value'))).toHaveTextContent(
      round.right.display,
    );

    await advanceTime(clock, 750);

    const choice = answerCorrectly ? round.expected : wrongChoiceFor(round.expected);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'choice', choice)), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'comparison-detail'))).toBeOnTheScreen();

    staircase = stepRatioAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (540ms) or MISS_FEEDBACK_MS (920ms).
    await advanceTime(clock, answerCorrectly ? 600 : 980);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('RatioScalesScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2-step tutorial (3/4 vs 1/2 -> Left, 2/5 vs 40% -> Equal) and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <RatioScalesScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="ratio-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-left-value'))).toHaveTextContent('3/4');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-right-value'))).toHaveTextContent('1/2');

    // Step 0: tap Left (3/4 > 1/2).
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'left')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 2/5 vs 40% -> tap Equal.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-left-value'))).toHaveTextContent('2/5');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-right-value'))).toHaveTextContent('40%');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'equal')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <RatioScalesScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="ratio-skip"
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
    const seed = 'ratio-adaptive-high';

    await render(
      <RatioScalesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveRatioRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (16/16)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('16');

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
    const seed = 'ratio-adaptive-low';

    await render(
      <RatioScalesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveRatioRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/16)');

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
      <RatioScalesScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="ratio-qa"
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
