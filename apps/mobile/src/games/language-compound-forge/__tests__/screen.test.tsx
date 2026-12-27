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
  COMPOUND_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createWordForgeStaircase,
  difficultyConfigFor,
  generateAdaptiveWordForgeRound,
  stepWordForgeAdaptiveStaircase,
} from '../engine';
import WordForgeScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Word Forge session deterministically. */
async function playFullAdaptiveWordForgeRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createWordForgeStaircase(COMPOUND_ADAPTIVE_START_LEVEL);
  const usedIds: string[] = [];
  const initialSeen = getSeenIds(GAME_ID);

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveWordForgeRound(
      seed,
      i,
      staircase.level,
      initialSeen,
      usedIds,
    );
    usedIds.push(round.item.id);

    expect(screen.getByTestId(testId(GAME_ID, 'forge-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'clue', '0'))).toHaveTextContent(
      round.item.clues[0],
    );
    expect(screen.getByTestId(testId(GAME_ID, 'clue', '1'))).toHaveTextContent(
      round.item.clues[1],
    );
    expect(screen.getByTestId(testId(GAME_ID, 'clue', '2'))).toHaveTextContent(
      round.item.clues[2],
    );
    expect(screen.getByTestId(testId(GAME_ID, 'target-medallion'))).toHaveTextContent('?');

    await advanceTime(clock, 1_600);

    const choiceIdx = answerCorrectly ? round.correctIndex : (round.correctIndex + 1) % 4;
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(choiceIdx))));

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'target-medallion'))).toHaveTextContent(
      round.item.answer,
    );
    const examplesNode = screen.getByTestId(testId(GAME_ID, 'compound-examples'));
    expect(examplesNode).toBeOnTheScreen();
    expect(examplesNode).toHaveTextContent(round.item.examples[0], { exact: false });
    expect(examplesNode).toHaveTextContent(round.item.examples[1], { exact: false });
    expect(examplesNode).toHaveTextContent(round.item.examples[2], { exact: false });

    staircase = stepWordForgeAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (900ms) or MISS_FEEDBACK_MS (1350ms).
    await advanceTime(clock, answerCorrectly ? 950 : 1_400);
  }

  return { settledLevel: staircase.level, usedIds };
}

describe('WordForgeScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step BRUSH/BALL interactive tutorial and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <WordForgeScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="word-forge-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-clue', '0'))).toHaveTextContent('TOOTH');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-clue', '1'))).toHaveTextContent('PAINT');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-clue', '2'))).toHaveTextContent('HAIR');

    // Step 0: TOOTH · PAINT · HAIR -> BRUSH.
    await fireEvent.press(screen.getByText('BRUSH'));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target'))).toHaveTextContent('BRUSH');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: SNOW · BASKET · BASE -> BALL.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-clue', '0'))).toHaveTextContent('SNOW');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-clue', '1'))).toHaveTextContent('BASKET');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-clue', '2'))).toHaveTextContent('BASE');
    await fireEvent.press(screen.getByText('BALL'));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-target'))).toHaveTextContent('BALL');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <WordForgeScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="word-forge-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive climb session, records seen-items LRU, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'word-forge-adaptive-high';

    await render(
      <WordForgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveWordForgeRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);
    expect(getSeenIds(GAME_ID)).toEqual(run.usedIds);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toHaveTextContent('1600 ms');
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'word-forge-adaptive-low';

    await render(
      <WordForgeScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveWordForgeRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/10)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.32);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and persistence', async () => {
    const persister = makeSessionPersister();
    await render(
      <WordForgeScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="word-forge-qa"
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

  it('surfaces persist failure cleanly without rendering rewards', async () => {
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('sqlite busy'));

    await render(
      <WordForgeScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="word-forge-persist-fail"
        persistSession={persister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(/sqlite busy/);
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
