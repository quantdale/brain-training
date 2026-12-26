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
  CHRONO_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createChronoStaircase,
  difficultyConfigFor,
  formatClockStepExplanation,
  formatClockTime,
  formatDeltaBadge,
  generateAdaptiveChronoRound,
  stepChronoAdaptiveStaircase,
  type ChronoRound,
} from '../engine';
import ChronoDialScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongChoiceIndexFor(round: ChronoRound): number {
  const idx = round.choices.findIndex((c) => c !== round.targetMin);
  if (idx < 0) throw new Error('Expected distractor choice index');
  return idx;
}

/** Drive a full 12-round Adaptive Chrono Dial session. */
async function playFullAdaptiveChronoRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createChronoStaircase(CHRONO_ADAPTIVE_START_LEVEL);
  const rounds: ChronoRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveChronoRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'dial-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'delta-badge'))).toHaveTextContent(
      formatDeltaBadge(round.deltaMin),
    );
    expect(
      screen.getByTestId(testId(GAME_ID, 'choice', String(round.correctIndex))),
    ).toHaveTextContent(formatClockTime(round.targetMin));

    await advanceTime(clock, 1_100);

    const pickIdx = answerCorrectly ? round.correctIndex : wrongChoiceIndexFor(round);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'choice', String(pickIdx))), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'step-detail'))).toHaveTextContent(
      formatClockStepExplanation(round.startMin, round.deltaMin, round.targetMin),
    );

    staircase = stepChronoAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (640ms) or MISS_FEEDBACK_MS (1080ms).
    await advanceTime(clock, answerCorrectly ? 700 : 1_150);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('ChronoDialScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2-step tutorial (2:30 + 45 min -> 3:15, 12:20 − 35 min -> 11:45) and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <ChronoDialScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="chrono-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-delta-badge'))).toHaveTextContent(
      '+ 45 min',
    );

    // Step 0: 2:30 + 45 min -> 3:15 (choice index 1).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1'))).toHaveTextContent('3:15');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 12:20 − 35 min -> 11:45 (choice index 2).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-delta-badge'))).toHaveTextContent(
      '− 35 min',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '2'))).toHaveTextContent('11:45');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '2')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <ChronoDialScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="chrono-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a high-accuracy Adaptive session, climbs to Tier 7/7, and persists climbed challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chrono-adaptive-high';

    await render(
      <ChronoDialScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveChronoRun({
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
    expect(difficulty.challengeRating).toBeGreaterThan(0.82);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chrono-adaptive-low';

    await render(
      <ChronoDialScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveChronoRun({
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
      <ChronoDialScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="chrono-qa"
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
