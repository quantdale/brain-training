import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import {
  clearSeenIds,
  createFakeClock,
  createInMemoryTutorialStore,
  testId,
} from '@/sdk';
import { stepStaircase } from '@/sdk/adaptive';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  ANALOGY_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createAnalogyStaircase,
  difficultyConfigFor,
  generateAdaptiveAnalogyRound,
} from '../engine';
import AnalogyArchScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 12-round Adaptive Analogy Arch run through word choice taps. */
async function playFullAdaptiveAnalogyRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createAnalogyStaircase(ANALOGY_ADAPTIVE_START_LEVEL);
  const usedEntryIds: string[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveAnalogyRound(
      seed,
      i,
      staircase.level,
      [],
      usedEntryIds,
    );
    usedEntryIds.push(round.entry.id);

    expect(screen.getByTestId(testId(GAME_ID, 'arch-card'))).toBeOnTheScreen();

    await advanceTime(clock, 1_100);

    const targetIndex = round.choices.findIndex((c) =>
      answerCorrectly ? c.isCorrect : !c.isCorrect,
    );
    expect(targetIndex).toBeGreaterThanOrEqual(0);

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'choice', String(targetIndex))),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByText(round.entry.bridgeHint)).toBeOnTheScreen();

    staircase = stepStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (950ms) or MISS_FEEDBACK_MS (1450ms).
    await advanceTime(clock, answerCorrectly ? 1_000 : 1_500);
  }

  return { usedEntryIds, settledLevel: staircase.level };
}

describe('AnalogyArchScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step interactive tutorial and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <AnalogyArchScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="analogy-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: Key : Lock :: Oar : ? -> Boat (index 0)
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1')));
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Whisper : Shout :: Warm : ? -> Scorching (index 1)
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <AnalogyArchScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="analogy-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a high-accuracy Adaptive session, displays bridgeHint & results, and persists high challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'analogy-adaptive-high';

    await render(
      <AnalogyArchScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveAnalogyRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(5);
    expect(new Set(run.usedEntryIds).size).toBe(12);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (12/12)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent(
      '12',
    );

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
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'analogy-adaptive-low';

    await render(
      <AnalogyArchScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveAnalogyRun({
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
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });
});
