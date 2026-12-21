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
  FLANKER_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  difficultyConfigFor,
  generateAdaptiveFlankerRound,
  oppositeDirection,
  stepFlankerAdaptiveStaircase,
  type FlankerRound,
} from '../engine';
import BeaconDriftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 20-round Adaptive Beacon Drift run via D-Pad `onPressIn`. */
async function playFullAdaptiveFlankerRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let adaptiveLevel = FLANKER_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  const rounds: FlankerRound[] = [];
  let congruentCount = 0;
  let incongruentCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveFlankerRound(seed, i, adaptiveLevel, rounds);
    rounds.push(round);

    if (round.isCongruent) congruentCount += 1;
    else incongruentCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'sky-frame'))).toBeOnTheScreen();

    // Use a deterministic 250ms RT gap between congruent (400ms) and incongruent (650ms) rounds.
    const rtMs = round.isCongruent ? 400 : 650;
    await advanceTime(clock, rtMs);

    const dir = answerCorrectly
      ? round.expectedDirection
      : oppositeDirection(round.expectedDirection);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'dpad', dir)), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    const stepped = stepFlankerAdaptiveStaircase(adaptiveLevel, correctRun, answerCorrectly);
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (260ms) or MISS_FEEDBACK_MS (460ms).
    await advanceTime(clock, answerCorrectly ? 300 : 500);
  }

  return { congruentCount, incongruentCount, adaptiveLevel };
}

describe('BeaconDriftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders cleanly in default mode and transitions through tutorial completion and skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <BeaconDriftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="flanker-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: center golden glider points right.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-dpad', 'right')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: crimson inverse glider points up -> tap down.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-dpad', 'down')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <BeaconDriftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="flanker-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, displays Flanker effect in Results, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'flanker-adaptive-high';

    await render(
      <BeaconDriftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveFlankerRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.congruentCount).toBeGreaterThan(0);
    expect(run.incongruentCount).toBeGreaterThan(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (20/20)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-flanker-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByText('Flanker effect')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-flanker-effect'))).toHaveTextContent(
      '+250 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('20');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    expect((persisted.session.rawResult as { flankerEffectMs: number }).flankerEffectMs).toBe(250);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'flanker-adaptive-low';

    await render(
      <BeaconDriftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    await playFullAdaptiveFlankerRun({
      seed,
      clock,
      answerCorrectly: false,
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/20)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.18);
  });
});
