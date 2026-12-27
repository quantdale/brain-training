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
  REVERSE_TRAIL_ADAPTIVE_START_LEVEL,
  createReverseTrailStaircase,
  difficultyConfigFor,
  generateAdaptiveReverseTrailRound,
  stepReverseTrailStaircase,
  type ReverseTrailRound,
} from '../engine';
import ReverseTrailScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Reverse Trail run via stone `onPressIn`. */
async function playFullAdaptiveReverseTrailRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  mode: 'all-correct' | 'perseveration-all-wrong';
}) {
  const { seed, clock, mode } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createReverseTrailStaircase(REVERSE_TRAIL_ADAPTIVE_START_LEVEL);
  const rounds: ReverseTrailRound[] = [];
  let flipCount = 0;
  let negativeRounds = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveReverseTrailRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    if (round.isDirectionFlip) flipCount += 1;
    if (round.includesNegatives) negativeRounds += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'aurora-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'direction-badge'))).toHaveTextContent(
      round.direction === 'ascending' ? 'LOW → HIGH ↑' : 'HIGH → LOW ↓',
    );
    if (round.isDirectionFlip) {
      expect(screen.getByTestId(testId(GAME_ID, 'flip-badge'))).toHaveTextContent('FLIP!');
    }

    const isCorrect = mode === 'all-correct';
    if (isCorrect) {
      for (let s = 0; s < round.expectedOrder.length; s += 1) {
        const val = round.expectedOrder[s];
        await advanceTime(clock, 380);
        await fireEvent(screen.getByTestId(testId(GAME_ID, 'stone', String(val))), 'pressIn');
        expect(screen.getByTestId(testId(GAME_ID, 'stone-order', String(val)))).toHaveTextContent(
          String(s + 1),
        );
      }
    } else {
      await advanceTime(clock, 520);
      await fireEvent(
        screen.getByTestId(testId(GAME_ID, 'stone', String(round.oppositeFirstStone))),
        'pressIn',
      );
    }

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepReverseTrailStaircase(staircase, isCorrect);

    // Advance past CORRECT_FEEDBACK_MS (320ms) or MISS_FEEDBACK_MS (580ms).
    await advanceTime(clock, isCorrect ? 360 : 620);
  }

  return { flipCount, negativeRounds, settledLevel: staircase.level };
}

describe('ReverseTrailScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (5→9→14 ascending, 18→11→6 descending) and supports Skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <ReverseTrailScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="trail-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-direction-badge'))).toHaveTextContent(
      'LOW → HIGH ↑',
    );

    // Step 0: tap out-of-order stone (14) first to check guidance, then tap 5 -> 9 -> 14.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '14')), 'pressIn');
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '5')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone-order', '5'))).toHaveTextContent('1');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '9')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone-order', '9'))).toHaveTextContent('2');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '14')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stone-order', '14'))).toHaveTextContent(
      '3',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: HIGH → LOW ↓ with FLIP! badge on [6, 18, 11] -> tap 6 (perseveration trap) then 18 -> 11 -> 6.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-direction-badge'))).toHaveTextContent(
      'HIGH → LOW ↓',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-flip-badge'))).toHaveTextContent('FLIP!');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '6')), 'pressIn');
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '18')), 'pressIn');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '11')), 'pressIn');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-stone', '6')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip closes the tutorial cleanly.
    await render(
      <ReverseTrailScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="trail-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs the adaptive staircase on a clean run and persists live challengeRating and metrics', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'trail-adaptive-high';

    await render(
      <ReverseTrailScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveReverseTrailRun({
      seed,
      clock,
      mode: 'all-correct',
    });
    expect(run.flipCount).toBeGreaterThan(0);
    expect(run.negativeRounds).toBeGreaterThan(0);
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getAllByTestId(testId(GAME_ID, 'result-score'))).toHaveLength(1);
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-perseveration-errors'))).toHaveTextContent(
      '0',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-round'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);

    const raw = persisted.session.rawResult as {
      perseverationErrors: number;
      switchAccuracy: number;
      meanRoundMs: number;
    };
    expect(raw.perseverationErrors).toBe(0);
    expect(raw.switchAccuracy).toBe(1);
    expect(raw.meanRoundMs).toBeGreaterThan(0);
  });

  it('steps down on perseveration misses and persists a lower live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'trail-adaptive-low';

    await render(
      <ReverseTrailScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveReverseTrailRun({
      seed,
      clock,
      mode: 'perseveration-all-wrong',
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/10)');
    expect(screen.getByTestId(testId(GAME_ID, 'result-perseveration-errors'))).toHaveTextContent(
      '10',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(
      (persisted.session.rawResult as { perseverationErrors: number }).perseverationErrors,
    ).toBe(10);
  });

  it('supports dev QA force-win and surfaces persistence failures gracefully', async () => {
    const clock = createFakeClock(0);
    const okPersister = makeSessionPersister();

    const { unmount } = await render(
      <ReverseTrailScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="trail-qa-win"
        persistSession={okPersister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId(testId(GAME_ID, 'pause-overlay'))).toBeOnTheScreen();
    await advanceTime(clock, 3_000);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));
    expect(screen.getByTestId(testId(GAME_ID, 'aurora-stage'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getAllByTestId(testId(GAME_ID, 'result-score'))).toHaveLength(1);
    expect(okPersister.completeSession).toHaveBeenCalledTimes(1);

    await unmount();

    // Persist failure path: completeSession rejects without crashing.
    const failingPersister = {
      completeSession: jest.fn(async () => {
        throw new Error('SQLite disk full');
      }),
    };

    await render(
      <ReverseTrailScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="trail-persist-fail"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session.*SQLite disk full/i, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /SQLite disk full/i,
    );
  });
});
