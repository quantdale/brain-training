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
  AFFIX_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createAffixStaircase,
  difficultyConfigFor,
  generateAdaptiveAffixRound,
  stepAffixAdaptiveStaircase,
} from '../engine';
import AffixShiftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 10-round Adaptive Affix Shift session deterministically. */
async function playFullAdaptiveAffixShiftRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createAffixStaircase(AFFIX_ADAPTIVE_START_LEVEL);
  const usedIds: string[] = [];
  const initialSeen = getSeenIds(GAME_ID);

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveAffixRound(seed, i, staircase.level, initialSeen, usedIds);
    usedIds.push(round.item.id);

    expect(screen.getByTestId(testId(GAME_ID, 'assembly-card'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'base-word'))).toHaveTextContent(
      round.item.baseWord,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'goal-badge'))).toHaveTextContent(round.item.goal);

    await advanceTime(clock, 1_300);

    const choiceIdx = answerCorrectly ? round.correctIndex : (round.correctIndex + 1) % 4;
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', String(choiceIdx))));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'formed-word'))).toHaveTextContent(
      round.item.formedWord,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'affix-slot'))).toHaveTextContent(round.item.answer);

    staircase = stepAffixAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (850ms) or MISS_FEEDBACK_MS (1350ms).
    await advanceTime(clock, answerCorrectly ? 900 : 1_400);
  }

  return { settledLevel: staircase.level, usedIds };
}

describe('AffixShiftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the 2-step BUILD/POSSIBLE interactive tutorial and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <AffixShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="affix-shift-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-base-word'))).toHaveTextContent('BUILD');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-goal'))).toHaveTextContent('build again');

    // Step 0: wrong tap gives guidance, then tapping re- reveals rebuild.
    await fireEvent.press(screen.getByText('un-'));
    await fireEvent.press(screen.getByText('re-'));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-formed-word'))).toHaveTextContent(
      'rebuild',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: [ ? ] + POSSIBLE ("not possible") -> im- (impossible).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-base-word'))).toHaveTextContent(
      'POSSIBLE',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-goal'))).toHaveTextContent('not possible');
    await fireEvent.press(screen.getByText('im-'));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-formed-word'))).toHaveTextContent(
      'impossible',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <AffixShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="affix-shift-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs through Adaptive tiers, records seen-items LRU, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'affix-shift-adaptive-high';

    await render(
      <AffixShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveAffixShiftRun({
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
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toHaveTextContent('1300 ms');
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
    const seed = 'affix-shift-adaptive-low';

    await render(
      <AffixShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveAffixShiftRun({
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
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and handles persistence failure gracefully', async () => {
    const persister = makeSessionPersister();
    const { unmount } = await render(
      <AffixShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="affix-shift-qa"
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

    // Persistence failure path: rejected save surfaces error cleanly on results screen.
    const failingPersister = {
      completeSession: jest.fn(async () => {
        throw new Error('sqlite write failed');
      }),
    };

    await render(
      <AffixShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="affix-shift-persist-fail"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session.*sqlite write failed/i, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/sqlite write failed/i)).toBeOnTheScreen();
  });
});
