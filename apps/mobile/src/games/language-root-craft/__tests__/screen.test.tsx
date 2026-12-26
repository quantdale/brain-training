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
  GAME_ID,
  GAME_VERSION,
  ROOT_ADAPTIVE_START_LEVEL,
  createRootStaircase,
  difficultyConfigFor,
  generateAdaptiveRootRound,
  stepRootAdaptiveStaircase,
} from '../engine';
import RootWeaverScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 12-round Adaptive Root Weaver session deterministically. */
async function playFullAdaptiveRootWeaverRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createRootStaircase(ROOT_ADAPTIVE_START_LEVEL);
  const usedIds: string[] = [];
  const initialSeen = getSeenIds(GAME_ID);

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveRootRound(seed, i, staircase.level, initialSeen, usedIds);
    usedIds.push(round.item.id);

    expect(screen.getByTestId(testId(GAME_ID, 'plaque-card'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'root-text'))).toHaveTextContent(round.item.root);

    if (round.visibleExampleWords.length > 0) {
      expect(screen.getByTestId(testId(GAME_ID, 'example-hints'))).toBeOnTheScreen();
    } else {
      expect(screen.queryByTestId(testId(GAME_ID, 'example-hints'))).toBeNull();
    }

    await advanceTime(clock, 1_100);

    const choiceIdx = answerCorrectly ? round.correctIndex : (round.correctIndex + 1) % 4;
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(choiceIdx))));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    // Example words are always revealed during feedback (including Tier 3-4).
    expect(screen.getByTestId(testId(GAME_ID, 'example-hints'))).toBeOnTheScreen();

    staircase = stepRootAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (750ms) or MISS_FEEDBACK_MS (1200ms).
    await advanceTime(clock, answerCorrectly ? 800 : 1_250);
  }

  return { settledLevel: staircase.level, usedIds };
}

describe('RootWeaverScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step CHRON-/AQUA- interactive tutorial and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <RootWeaverScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="root-weaver-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-root'))).toHaveTextContent('CHRON-');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-origin-pill'))).toHaveTextContent(
      'GREEK ROOT',
    );

    // Step 0: CHRON- -> Time.
    await fireEvent.press(screen.getByText('Time'));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: AQUA- -> Water.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-root'))).toHaveTextContent('AQUA-');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-origin-pill'))).toHaveTextContent(
      'LATIN ROOT',
    );
    await fireEvent.press(screen.getByText('Water'));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <RootWeaverScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="root-weaver-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session, updates seen-items LRU, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'root-weaver-adaptive-high';

    await render(
      <RootWeaverScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveRootWeaverRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(5);
    expect(getSeenIds(GAME_ID)).toEqual(run.usedIds);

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
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'root-weaver-adaptive-low';

    await render(
      <RootWeaverScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveRootWeaverRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/12)',
    );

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
      <RootWeaverScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="root-weaver-qa"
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
