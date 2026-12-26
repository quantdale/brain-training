import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import {
  clearSeenIds,
  createFakeClock,
  createInMemoryTutorialStore,
  getSeenIds,
  testId,
} from '@/sdk';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  CATEGORY_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  difficultyConfigFor,
  generateAdaptiveCategoryTrial,
  oppositeSide,
  orderCategoryPairsForSession,
  stepCategoryAdaptiveStaircase,
  type CategoryTrial,
} from '../engine';
import CategoryDashScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 24-trial Adaptive Word Rush run via tactile paddle `onPressIn`. */
async function playFullAdaptiveCategoryRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
  initialSeenPairIds?: readonly string[];
}) {
  const { seed, clock, answerCorrectly, initialSeenPairIds = [] } = options;
  const totalTrials = difficultyConfigFor('adaptive').trials;
  const pairOrder = orderCategoryPairsForSession(seed, 'adaptive', initialSeenPairIds);

  let adaptiveLevel = CATEGORY_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  let pairCursor = 0;
  let blockIndex = 0;
  let trialsInBlock = 0;
  const trials: CategoryTrial[] = [];
  let switchBadgeCount = 0;

  for (let i = 0; i < totalTrials; i += 1) {
    const step = generateAdaptiveCategoryTrial({
      seed,
      trialIndex: i,
      adaptiveLevel,
      pairOrder,
      pairCursor,
      blockIndex,
      trialsInBlock,
      previousTrials: trials,
    });
    const trial = step.trial;
    trials.push(trial);
    pairCursor = step.nextPairCursor;
    blockIndex = step.nextBlockIndex;
    trialsInBlock = step.nextTrialsInBlock;

    expect(screen.getByTestId(testId(GAME_ID, 'prompt-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'prompt-value'))).toHaveTextContent(
      trial.word,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'bin-left-header'))).toHaveTextContent(
      trial.leftLabel,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'bin-right-header'))).toHaveTextContent(
      trial.rightLabel,
    );

    if (trial.isBlockSwitch) {
      expect(screen.getByTestId(testId(GAME_ID, 'new-bins-badge'))).toHaveTextContent(
        'NEW BINS',
      );
      switchBadgeCount += 1;
    } else {
      expect(screen.queryByTestId(testId(GAME_ID, 'new-bins-badge'))).toBeNull();
    }

    const rtMs = trial.isBlockSwitch ? 520 : 380;
    await advanceTime(clock, rtMs);

    const choice = answerCorrectly
      ? trial.expectedSide
      : oppositeSide(trial.expectedSide);
    const paddle = screen.getByTestId(testId(GAME_ID, 'paddle', choice));
    await fireEvent(paddle, 'pressIn');
    // Verify double-fire guard ignores trailing onPress after onPressIn.
    await fireEvent.press(paddle);
    expect(screen.getByTestId(testId(GAME_ID, 'trial-feedback'))).toBeOnTheScreen();

    const stepped = stepCategoryAdaptiveStaircase(adaptiveLevel, correctRun, answerCorrectly);
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (180ms) or MISS_FEEDBACK_MS (380ms).
    await advanceTime(clock, answerCorrectly ? 220 : 420);
  }

  return { switchBadgeCount, adaptiveLevel };
}

describe('CategoryDashScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step interactive tutorial (Falcon -> LIVING, Kettle -> OBJECT) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <CategoryDashScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="cat-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prompt'))).toHaveTextContent('Falcon');

    // Wrong tap first shows corrective feedback without advancing.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'right')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Correct tap on step 0: Falcon -> LIVING (left).
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'left')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Kettle -> OBJECT (right).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prompt'))).toHaveTextContent('Kettle');
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'right')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <CategoryDashScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="cat-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy sprint via onPressIn, shows NEW BINS shifts, updates seen LRU, and persists escalated challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'cat-adaptive-high';

    await render(
      <CategoryDashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'adaptive-tier'))).toHaveTextContent('L3/7');

    const run = await playFullAdaptiveCategoryRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.switchBadgeCount).toBeGreaterThanOrEqual(3);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (24/24)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-shifts'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('24');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);

    // Seen-items LRU recorded the category pairs played in this session.
    expect(getSeenIds(GAME_ID).length).toBeGreaterThanOrEqual(4);
  });

  it('steps down on a low-accuracy Adaptive run and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'cat-adaptive-low';

    await render(
      <CategoryDashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveCategoryRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.switchBadgeCount).toBe(0);
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/24)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(persisted.session.normalizedResult).toBe(0);
  });

  it('supports dev QA force-complete win/lose and records results cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <CategoryDashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="cat-qa"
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
