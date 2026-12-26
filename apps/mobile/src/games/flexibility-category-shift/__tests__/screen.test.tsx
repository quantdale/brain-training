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
  FACET_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createFacetStaircase,
  difficultyConfigFor,
  generateAdaptiveFacetShiftRound,
  oppositeChoice,
  stepFacetAdaptiveStaircase,
  type FacetShiftRound,
} from '../engine';
import FacetShiftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 20-trial Adaptive Facet Shift run via `SAME` / `DIFFERENT` `onPressIn`. */
async function playFullAdaptiveFacetRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createFacetStaircase(FACET_ADAPTIVE_START_LEVEL);
  const rounds: FacetShiftRound[] = [];
  let switchCount = 0;
  let stayCount = 0;
  let highConflictCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveFacetShiftRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    if (round.isRuleSwitch) switchCount += 1;
    if (round.isStay) stayCount += 1;
    if (round.isHighConflict) highConflictCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stage-frame'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'card-left'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'card-right'))).toBeOnTheScreen();

    // Deterministic +180ms switch cost: 420ms stay vs 600ms switch.
    const rtMs = round.isRuleSwitch ? 600 : 420;
    await advanceTime(clock, rtMs);

    const choice = answerCorrectly
      ? round.expectedChoice
      : oppositeChoice(round.expectedChoice);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'actions', choice)), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepFacetAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (260ms) or MISS_FEEDBACK_MS (460ms).
    await advanceTime(clock, answerCorrectly ? 300 : 500);
  }

  return {
    switchCount,
    stayCount,
    highConflictCount,
    adaptiveLevel: staircase.level,
  };
}

describe('FacetShiftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders cleanly and completes both interactive 2-step tutorial and skip paths', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <FacetShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="facet-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-banner'))).toBeOnTheScreen();
    expect(screen.getByText('MATCH SHAPE?')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-card-left-badge'))).toHaveTextContent(
      '2 · Solid · Star',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-card-right-badge'))).toHaveTextContent(
      '1 · Hollow · Star',
    );

    // Step 0: MATCH SHAPE? with 2 solid Stars vs 1 hollow Star -> DIFFERENT is wrong, SAME succeeds.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-actions', 'different')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-actions', 'same')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: MATCH COUNT? with same cards -> NEW RULE badge + DIFFERENT succeeds.
    expect(screen.getByText('MATCH COUNT?')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-switch'))).toHaveTextContent(
      'NEW RULE',
    );
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-actions', 'different')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <FacetShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="facet-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, surfaces Switch cost in Results, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'facet-adaptive-high';

    await render(
      <FacetShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveFacetRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.switchCount).toBeGreaterThan(0);
    expect(run.stayCount).toBeGreaterThan(0);
    expect(run.highConflictCount).toBeGreaterThan(0);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (20/20)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByText('Switch cost')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-cost'))).toHaveTextContent(
      '+180 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-stay-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('20');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);

    const raw = persisted.session.rawResult as {
      switchCostMs: number;
      switchAccuracy: number;
      stayAccuracy: number;
    };
    expect(raw.switchCostMs).toBe(180);
    expect(raw.switchAccuracy).toBe(1);
    expect(raw.stayAccuracy).toBe(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'facet-adaptive-low';

    await render(
      <FacetShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveFacetRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/20)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win and persists completed results cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <FacetShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="facet-qa-win"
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
