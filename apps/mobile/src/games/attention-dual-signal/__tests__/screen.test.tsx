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
  DUAL_SIGNAL_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createDualSignalStaircase,
  difficultyConfigFor,
  generateAdaptiveDualSignalTrial,
  stepDualSignalAdaptiveStaircase,
  type BeaconChoice,
  type DualSignalTrial,
} from '../engine';
import TwinBeaconsScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function oppositeChoice(choice: BeaconChoice): BeaconChoice {
  return choice === 'both' ? 'not-both' : 'both';
}

/** Drive a full 20-trial Adaptive Twin Beacons run via `onPressIn`. */
async function playFullAdaptiveDualSignalRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createDualSignalStaircase(DUAL_SIGNAL_ADAPTIVE_START_LEVEL);
  const rounds: DualSignalTrial[] = [];
  let lureCount = 0;
  let ruleSwitchCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const trial = generateAdaptiveDualSignalTrial(seed, i, staircase.level, rounds);
    rounds.push(trial);

    if (trial.isLure) lureCount += 1;
    if (trial.isRuleSwitch) ruleSwitchCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'beacon-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'left-rule'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'right-rule'))).toBeOnTheScreen();

    if (trial.isRuleSwitch) {
      expect(screen.getByTestId(testId(GAME_ID, 'rule-switch-badge'))).toBeOnTheScreen();
    }

    await advanceTime(clock, trial.isLure ? 620 : 480);

    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'choice', choice)), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepDualSignalAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (280ms) or MISS_FEEDBACK_MS (520ms).
    await advanceTime(clock, answerCorrectly ? 320 : 560);
  }

  return { lureCount, ruleSwitchCount, finalLevel: staircase.level };
}

describe('TwinBeaconsScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('transitions through the 2-step interactive tutorial and skip cleanly', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <TwinBeaconsScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="dual-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: Star + 6 matches both rules -> BOTH MATCH.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'both')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Diamond + 7 is a left-only lure -> NOT BOTH.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'not-both')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <TwinBeaconsScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="dual-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, shows Results, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'dual-adaptive-high';

    await render(
      <TwinBeaconsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveDualSignalRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.lureCount).toBeGreaterThan(0);
    expect(run.ruleSwitchCount).toBeGreaterThan(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (20/20)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-lure-traps'))).toHaveTextContent('0');
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('20');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    expect((persisted.session.rawResult as { lureTrapCount: number }).lureTrapCount).toBe(0);
  });

  it('steps down on a low-accuracy Adaptive session, tracks lure traps, and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'dual-adaptive-low';

    await render(
      <TwinBeaconsScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveDualSignalRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.lureCount).toBeGreaterThan(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/20)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-lure-traps'))).toHaveTextContent(
      String(run.lureCount),
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.28);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(
      (persisted.session.rawResult as { lureTrapCount: number }).lureTrapCount,
    ).toBe(run.lureCount);
  });

  it('supports dev QA force-win persistence and clean restart', async () => {
    const persister = makeSessionPersister();
    await render(
      <TwinBeaconsScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="dual-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
