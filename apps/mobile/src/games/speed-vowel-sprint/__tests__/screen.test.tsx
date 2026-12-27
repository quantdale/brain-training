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
  expectConsoleNoise,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  GAME_ID,
  GAME_VERSION,
  LETTER_SURGE_ADAPTIVE_START_LEVEL,
  difficultyConfigFor,
  generateAdaptiveLetterSurgeTrial,
  oppositeSide,
  orderLexicalPoolForSession,
  stepLetterSurgeAdaptiveStaircase,
  type LetterSurgeTrial,
} from '../engine';
import LetterSurgeScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 24-trial Adaptive Letter Surge sprint via tactile paddle `onPressIn`. */
async function playFullAdaptiveLetterSurgeRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
  initialSeenIds?: readonly string[];
}) {
  const { seed, clock, answerCorrectly, initialSeenIds = [] } = options;
  const totalTrials = difficultyConfigFor('adaptive').trials;
  const lexicalPool = orderLexicalPoolForSession(seed, 'adaptive', initialSeenIds);

  let adaptiveLevel = LETTER_SURGE_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  let realCursor = 0;
  let fakeCursor = 0;
  const trials: LetterSurgeTrial[] = [];
  let letterCount = 0;
  let lexicalCount = 0;
  let modeShiftBadgeCount = 0;

  for (let i = 0; i < totalTrials; i += 1) {
    const step = generateAdaptiveLetterSurgeTrial({
      seed,
      trialIndex: i,
      adaptiveLevel,
      lexicalPool,
      realCursor,
      fakeCursor,
      previousTrials: trials,
    });
    const trial = step.trial;
    trials.push(trial);
    realCursor = step.nextRealCursor;
    fakeCursor = step.nextFakeCursor;

    if (trial.mode === 'letter') {
      letterCount += 1;
    } else {
      lexicalCount += 1;
    }

    expect(screen.getByTestId(testId(GAME_ID, 'prompt-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'prompt-value'))).toHaveTextContent(
      trial.stimulus,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'mode-header'))).toHaveTextContent(
      trial.modeHeader,
    );

    if (trial.isModeShift) {
      expect(screen.getByTestId(testId(GAME_ID, 'mode-shift-badge'))).toHaveTextContent(
        'LEXICAL SHIFT',
      );
      modeShiftBadgeCount += 1;
    } else {
      expect(screen.queryByTestId(testId(GAME_ID, 'mode-shift-badge'))).toBeNull();
    }

    const rtMs = trial.mode === 'lexical' ? 460 : 350;
    await advanceTime(clock, rtMs);

    const choice = answerCorrectly
      ? trial.expectedSide
      : oppositeSide(trial.expectedSide);
    const paddle = screen.getByTestId(testId(GAME_ID, 'paddle', choice));
    await fireEvent(paddle, 'pressIn');
    // Double-fire guard must ignore trailing onPress after onPressIn.
    await fireEvent.press(paddle);
    expect(screen.getByTestId(testId(GAME_ID, 'trial-feedback'))).toBeOnTheScreen();

    const stepped = stepLetterSurgeAdaptiveStaircase(
      adaptiveLevel,
      correctRun,
      answerCorrectly,
    );
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (180ms) or MISS_FEEDBACK_MS (380ms).
    await advanceTime(clock, answerCorrectly ? 220 : 420);
  }

  return { letterCount, lexicalCount, modeShiftBadgeCount, adaptiveLevel };
}

describe('LetterSurgeScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step interactive tutorial (E -> VOWEL, BLORN -> FAKE WORD) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <LetterSurgeScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="surge-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mode-header'))).toHaveTextContent(
      'VOWEL OR CONSONANT',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prompt'))).toHaveTextContent('E');

    // Wrong tap first shows corrective feedback without advancing.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'right')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Correct tap on step 0: E -> VOWEL (left).
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'left')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: BLORN -> FAKE WORD (right).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mode-header'))).toHaveTextContent(
      'REAL OR FAKE WORD',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prompt'))).toHaveTextContent('BLORN');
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
      <LetterSurgeScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="surge-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs from letter to lexical mode on an Adaptive high-accuracy run, records LRU seen items, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'surge-adaptive-high';

    await render(
      <LetterSurgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'adaptive-tier'))).toHaveTextContent('L3/7');

    const run = await playFullAdaptiveLetterSurgeRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.letterCount).toBe(3);
    expect(run.lexicalCount).toBe(21);
    expect(run.modeShiftBadgeCount).toBe(1);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (24/24)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-lexical-accuracy'))).toHaveTextContent(
      '100% (21/21)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-streak'))).toHaveTextContent('24');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.84);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);

    // Seen-items LRU recorded all lexical items played in the run.
    expect(getSeenIds(GAME_ID)).toHaveLength(21);
  });

  it('steps down on a low-accuracy Adaptive run and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'surge-adaptive-low';

    await render(
      <LetterSurgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveLetterSurgeRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.letterCount).toBe(24);
    expect(run.lexicalCount).toBe(0);
    expect(run.modeShiftBadgeCount).toBe(0);
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/24)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.2);
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(persisted.session.normalizedResult).toBe(0);
  });

  it('supports dev QA force-win and surfaces persist failure cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    const { unmount } = await render(
      <LetterSurgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="surge-qa-win"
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

    await unmount();

    // Persist failure path surfaces error banner cleanly.
    const failingPersister = {
      completeSession: jest
        .fn<() => Promise<never>>()
        .mockRejectedValue(new Error('SQLite disk full')),
    };

    await render(
      <LetterSurgeScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="surge-qa-fail"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /SQLite disk full/,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'persist-retry'))).toBeOnTheScreen();
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
  });
});
