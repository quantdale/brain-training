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
  SYLLOGISM_ADAPTIVE_START_LEVEL,
  createSyllogismAdaptiveStaircase,
  difficultyConfigFor,
  generateAdaptiveSyllogismRound,
  stepSyllogismAdaptiveStaircase,
} from '../engine';
import LogicGateScreen, { CORRECT_FEEDBACK_MS, MISS_FEEDBACK_MS } from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 12-round Adaptive Logic Gate run deterministically. */
async function playFullAdaptiveSyllogismRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createSyllogismAdaptiveStaircase(SYLLOGISM_ADAPTIVE_START_LEVEL);
  const previousValidity: boolean[] = [];
  let lastSchemaId: string | null = null;
  let sawTier5 = false;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveSyllogismRound(
      seed,
      i,
      staircase.level,
      previousValidity,
      lastSchemaId,
    );
    if (round.adaptiveLevel === 5) {
      sawTier5 = true;
    }

    expect(screen.getByTestId(testId(GAME_ID, 'syllogism-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'premise-1'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'premise-2'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'conclusion'))).toBeOnTheScreen();

    await advanceTime(clock, 2100);

    const chosen = answerCorrectly
      ? round.correctChoice
      : round.correctChoice === 'valid'
        ? 'invalid'
        : 'valid';

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', chosen)));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'verdict-badge'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'reason-box'))).toBeOnTheScreen();

    previousValidity.push(round.isValid);
    lastSchemaId = round.schemaId;
    staircase = stepSyllogismAdaptiveStaircase(staircase, answerCorrectly);

    await advanceTime(clock, answerCorrectly ? CORRECT_FEEDBACK_MS + 100 : MISS_FEEDBACK_MS + 100);
  }

  return { settledLevel: staircase.level, sawTier5 };
}

describe('LogicGateScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (Barbara VALID + Undistributed Middle NOT GUARANTEED) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <LogicGateScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="logic-gate-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: Valid Barbara syllogism -> tap VALID.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'valid')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Invalid Undistributed Middle syllogism -> tap NOT GUARANTEED.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'invalid')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <LogicGateScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="logic-gate-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('guards against double-firing when onPressIn and onPress fire sequentially', async () => {
    const clock = createFakeClock(0);
    await render(
      <LogicGateScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="logic-gate-guard"
        persistSession={makeSessionPersister()}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    const validPaddle = screen.getByTestId(testId(GAME_ID, 'choice', 'valid'));

    await fireEvent(validPaddle, 'pressIn');
    await fireEvent.press(validPaddle);

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '1'))).toBeOnTheScreen();
  });

  it('plays a high-accuracy Adaptive session, climbs to tier 5, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'logic-gate-adaptive-high';

    await render(
      <LogicGateScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSyllogismRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.sawTier5).toBe(true);
    expect(run.settledLevel).toBe(5);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (12/12)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('12');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'logic-gate-adaptive-low';

    await render(
      <LogicGateScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSyllogismRun({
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
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win completion and persistence', async () => {
    const persister = makeSessionPersister();

    await render(
      <LogicGateScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="logic-gate-qa"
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
