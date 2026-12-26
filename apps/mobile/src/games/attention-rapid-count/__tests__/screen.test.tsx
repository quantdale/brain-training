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
  RAPID_COUNT_ADAPTIVE_START_LEVEL,
  createRapidCountStaircase,
  difficultyConfigFor,
  generateAdaptiveRapidCountRound,
  stepRapidCountAdaptiveStaircase,
  type RapidCountRound,
} from '../engine';
import FlashCensusScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function pickWrongOption(round: RapidCountRound): number {
  const wrong = round.options.find((opt) => opt !== round.targetCount);
  if (wrong === undefined) {
    throw new Error('Expected at least one wrong count option');
  }
  return wrong;
}

/** Drive a full 12-round Adaptive Flash Census run across flash -> answer -> feedback. */
async function playFullAdaptiveRapidCountRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createRapidCountStaircase(RAPID_COUNT_ADAPTIVE_START_LEVEL);
  const rounds: RapidCountRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveRapidCountRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    // 1. Flash phase: sky canvas + cue banner + flash bar visible, options locked.
    expect(screen.getByTestId(testId(GAME_ID, 'sky-canvas'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'cue-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'flash-bar'))).toBeOnTheScreen();
    expect(screen.queryByTestId(testId(GAME_ID, 'sky-cleared-prompt'))).toBeNull();

    // Advance past flashMs so the sky clears and the 4 count options unlock.
    await advanceTime(clock, round.flashMs + 60);

    // 2. Answer phase: sky cleared prompt visible and exact count option unlocked.
    expect(screen.getByTestId(testId(GAME_ID, 'sky-cleared-prompt'))).toBeOnTheScreen();
    await advanceTime(clock, 650);

    const chosen = answerCorrectly ? round.targetCount : pickWrongOption(round);
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'option', String(chosen))),
      'pressIn',
    );

    // 3. Feedback reveal phase: sky re-illuminates with exact count pill.
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.queryByTestId(testId(GAME_ID, 'sky-cleared-prompt'))).toBeNull();

    staircase = stepRapidCountAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (650ms) or MISS_FEEDBACK_MS (950ms).
    await advanceTime(clock, answerCorrectly ? 700 : 1000);
  }

  return { finalLevel: staircase.level, rounds };
}

describe('FlashCensusScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (5 stars, then 4 stars ignoring 3 blue circles) and skip cleanly', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <FlashCensusScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="census-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-sky-canvas'))).toBeOnTheScreen();

    // Step 0: wrong tap first (6), then correct tap (5 Golden Stars).
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', '6')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', '5')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 4 Golden Stars + 3 Blue Circles -> tap 4.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-ignore-badge'))).toBeOnTheScreen();
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', '4')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <FlashCensusScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="census-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session through flash -> answer -> reveal and persists elevated challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'census-adaptive-high';

    await render(
      <FlashCensusScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveRapidCountRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.finalLevel).toBe(6);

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
    const seed = 'census-adaptive-low';

    await render(
      <FlashCensusScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveRapidCountRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.finalLevel).toBe(0);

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
    expect(difficulty.challengeRating).toBeLessThan(0.28);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win persistence cleanly', async () => {
    const persister = makeSessionPersister();
    await render(
      <FlashCensusScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="census-qa"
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
