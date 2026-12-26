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
  GRAMMAR_ADAPTIVE_START_LEVEL,
  createGrammarStaircase,
  difficultyConfigFor,
  generateAdaptiveGrammarRound,
  stepGrammarAdaptiveStaircase,
} from '../engine';
import SyntaxCraftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 12-round Adaptive Syntax Craft session deterministically. */
async function playFullAdaptiveSyntaxCraftRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createGrammarStaircase(GRAMMAR_ADAPTIVE_START_LEVEL);
  const usedIds: string[] = [];
  const initialSeen = getSeenIds(GAME_ID);

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveGrammarRound(seed, i, staircase.level, initialSeen, usedIds);
    usedIds.push(round.item.id);

    expect(screen.getByTestId(testId(GAME_ID, 'editorial-card'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'sentence'))).toHaveTextContent(round.item.before, {
      exact: false,
    });
    expect(screen.getByTestId(testId(GAME_ID, 'sentence'))).toHaveTextContent(round.item.after, {
      exact: false,
    });

    await advanceTime(clock, 1_500);

    const choiceIdx = answerCorrectly ? round.correctIndex : (round.correctIndex + 1) % 4;
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(choiceIdx))));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-tip'))).toHaveTextContent(round.item.ruleTip);
    expect(screen.getByTestId(testId(GAME_ID, 'blank-pill'))).toHaveTextContent(round.item.answer);

    staircase = stepGrammarAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (950ms) or MISS_FEEDBACK_MS (1550ms).
    await advanceTime(clock, answerCorrectly ? 1_000 : 1_600);
  }

  return { settledLevel: staircase.level, usedIds };
}

describe('SyntaxCraftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step fewer/affect interactive tutorial and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <SyntaxCraftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="syntax-craft-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sentence'))).toHaveTextContent(
      'There are',
      { exact: false },
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sentence'))).toHaveTextContent(
      'clouds today.',
      { exact: false },
    );

    // Step 0: wrong tap gives guidance, then tapping 'fewer' succeeds.
    await fireEvent.press(screen.getByText('less'));
    await fireEvent.press(screen.getByText('fewer'));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: "The new rule will ___ everyone." -> affect.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sentence'))).toHaveTextContent(
      'The new rule will',
      { exact: false },
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sentence'))).toHaveTextContent(
      'everyone.',
      { exact: false },
    );
    await fireEvent.press(screen.getByText('affect'));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <SyntaxCraftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="syntax-craft-skip"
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
    const seed = 'syntax-craft-adaptive-high';

    await render(
      <SyntaxCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSyntaxCraftRun({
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
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'syntax-craft-adaptive-low';

    await render(
      <SyntaxCraftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSyntaxCraftRun({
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
    expect(difficulty.challengeRating).toBeLessThan(0.28);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win completion and persistence', async () => {
    const persister = makeSessionPersister();
    await render(
      <SyntaxCraftScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="syntax-craft-qa"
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
