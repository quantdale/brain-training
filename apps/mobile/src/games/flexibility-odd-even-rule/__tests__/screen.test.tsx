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
  GAME_ID,
  GAME_VERSION,
  PARITY_FLIP_ADAPTIVE_START_LEVEL,
  createParityFlipStaircase,
  difficultyConfigFor,
  generateAdaptiveParityFlipRound,
  oppositeSide,
  stepParityFlipAdaptiveStaircase,
  type ParityFlipRound,
} from '../engine';
import ParityFlipScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 22-trial Adaptive Parity Flip run via bivalent paddle `onPressIn`. */
async function playFullAdaptiveParityFlipRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createParityFlipStaircase(PARITY_FLIP_ADAPTIVE_START_LEVEL);
  const rounds: ParityFlipRound[] = [];
  let switchCount = 0;
  let stayCount = 0;
  let incongruentCount = 0;
  let congruentCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveParityFlipRound(
      seed,
      i,
      staircase.level,
      rounds,
    );
    rounds.push(round);

    if (round.isRuleSwitch) switchCount += 1;
    if (round.isStay) stayCount += 1;
    if (round.isIncongruent) incongruentCount += 1;
    else congruentCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stage-frame'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'stimulus-number')),
    ).toHaveTextContent(String(round.value));

    // Deterministic RTs yielding clean positive switchCostMs (+160ms)
    // and incongruencyCostMs (+90ms) on correct runs.
    const rtMs =
      380 + (round.isRuleSwitch ? 160 : 0) + (round.isIncongruent ? 90 : 0);
    await advanceTime(clock, rtMs);

    const side = answerCorrectly
      ? round.expectedSide
      : oppositeSide(round.expectedSide);
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'paddles', side)),
      'pressIn',
    );
    expect(
      screen.getByTestId(testId(GAME_ID, 'round-feedback')),
    ).toBeOnTheScreen();

    staircase = stepParityFlipAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (250ms) or MISS_FEEDBACK_MS (450ms).
    await advanceTime(clock, answerCorrectly ? 300 : 500);
  }

  return {
    switchCount,
    stayCount,
    congruentCount,
    incongruentCount,
    adaptiveLevel: staircase.level,
  };
}

describe('ParityFlipScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2-step tutorial (same incongruent 24 across rules) and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <ParityFlipScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="parity-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial-rule-banner')),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial-stimulus')),
    ).toHaveTextContent('24');

    // Step 0: SIZE vs 50 with 24 -> Right is wrong, Left (< 50 / ODD) succeeds.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'right')),
      'pressIn',
    );
    expect(
      screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action')),
    ).toBeNull();
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'left')),
      'pressIn',
    );
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')),
    );

    // Step 1: ODD / EVEN with the same incongruent 24 + SWITCH chip -> Left is wrong, Right succeeds.
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial-rule-switch')),
    ).toHaveTextContent('SWITCH');
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial-stimulus')),
    ).toHaveTextContent('24');
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'left')),
      'pressIn',
    );
    expect(
      screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action')),
    ).toBeNull();
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddles', 'right')),
      'pressIn',
    );
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')),
    );

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <ParityFlipScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="parity-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs the Adaptive staircase on high accuracy, shows Switch & Incongruency costs, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'parity-adaptive-high';

    await render(
      <ParityFlipScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')),
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveParityFlipRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.switchCount).toBeGreaterThan(0);
    expect(run.stayCount).toBeGreaterThan(0);
    expect(run.congruentCount).toBeGreaterThan(0);
    expect(run.incongruentCount).toBeGreaterThan(0);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-accuracy')),
    ).toHaveTextContent('100% (22/22)');
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByText('Switch cost')).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-switch-cost')),
    ).toBeOnTheScreen();
    expect(screen.getByText('Incongruency cost')).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-incongruency-cost')),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-best-streak')),
    ).toHaveTextContent('22');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock
      .calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.84);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);

    const raw = persisted.session.rawResult as {
      switchCostMs: number | null;
      incongruencyCostMs: number | null;
      switchAccuracy: number | null;
      incongruentAccuracy: number | null;
    };
    expect(raw.switchCostMs).not.toBeNull();
    expect(raw.incongruencyCostMs).not.toBeNull();
    expect(raw.switchAccuracy).toBe(1);
    expect(raw.incongruentAccuracy).toBe(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'parity-adaptive-low';

    await render(
      <ParityFlipScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')),
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveParityFlipRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-accuracy')),
    ).toHaveTextContent('0% (0/22)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock
      .calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
    expect(difficulty.challengeRating).toBeLessThan(0.30);
  });

  it('supports dev QA force-win and surfaces persistence failures gracefully', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    const { unmount } = await render(
      <ParityFlipScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="parity-qa-win"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    await unmount();

    // Persistence failure path keeps Results mounted and records error state cleanly.
    const failingPersister = makeSessionPersister();
    failingPersister.completeSession.mockRejectedValue(
      new Error('SQLite write failed'),
    );

    await render(
      <ParityFlipScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="parity-persist-fail"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-score')),
    ).toBeOnTheScreen();
    expect(screen.getByText(/SQLite write failed/)).toBeOnTheScreen();
  });
});
