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
  SYNONYM_ADAPTIVE_START_LEVEL,
  createSynonymStaircase,
  difficultyConfigFor,
  generateAdaptiveWordRound,
  stepSynonymAdaptiveStaircase,
} from '../engine';
import WordKinScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 14-round Adaptive Word Kin session deterministically. */
async function playFullAdaptiveWordKinRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createSynonymStaircase(SYNONYM_ADAPTIVE_START_LEVEL);
  const usedIds: string[] = [];
  const initialSeen = getSeenIds(GAME_ID);

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveWordRound(seed, i, staircase.level, initialSeen, usedIds);
    usedIds.push(round.item.id);

    expect(screen.getByTestId(testId(GAME_ID, 'scroll-card'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'headword'))).toHaveTextContent(round.item.word);

    await advanceTime(clock, 1_100);

    const choiceIdx = answerCorrectly ? round.correctIndex : (round.correctIndex + 1) % 4;
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(choiceIdx))));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepSynonymAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (650ms) or MISS_FEEDBACK_MS (1100ms).
    await advanceTime(clock, answerCorrectly ? 700 : 1_150);
  }

  return { settledLevel: staircase.level, usedIds };
}

describe('WordKinScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step SWIFT/SCARCE interactive tutorial and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <WordKinScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="word-kin-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-headword'))).toHaveTextContent('SWIFT');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mode-pill'))).toHaveTextContent(
      'CLOSEST MEANING',
    );

    // Step 0: synonym of SWIFT -> Rapid (choice index 1).
    await fireEvent.press(screen.getByText('Rapid'));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: opposite of SCARCE -> Abundant (choice index 2).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-headword'))).toHaveTextContent('SCARCE');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-mode-pill'))).toHaveTextContent(
      'OPPOSITE MEANING',
    );
    await fireEvent.press(screen.getByText('Abundant'));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <WordKinScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="word-kin-skip"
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
    const seed = 'word-kin-adaptive-high';

    await render(
      <WordKinScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveWordKinRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(5);
    expect(getSeenIds(GAME_ID)).toEqual(run.usedIds);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (14/14)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('14');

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
    const seed = 'word-kin-adaptive-low';

    await render(
      <WordKinScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveWordKinRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/14)',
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
      <WordKinScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="word-kin-qa"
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
