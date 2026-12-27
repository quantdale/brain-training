import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  expectConsoleNoise,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  GAME_ID,
  GAME_VERSION,
  POTION_RATIO_ADAPTIVE_START_LEVEL,
  buildTutorialRound,
  createPotionRatioStaircase,
  difficultyConfigFor,
  generateAdaptivePotionRatioRound,
  stepPotionRatioAdaptiveStaircase,
  type PotionRatioRound,
} from '../engine';
import PotionRatioScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongIndexFor(round: PotionRatioRound): number {
  return (round.correctIndex + 1) % round.options.length;
}

/** Drive a full 10-round Adaptive Potion Ratio session. */
async function playFullAdaptivePotionRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createPotionRatioStaircase(POTION_RATIO_ADAPTIVE_START_LEVEL);
  const rounds: PotionRatioRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptivePotionRatioRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'recipe-card'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'mode-badge'))).toHaveTextContent(round.modeBadge);
    expect(screen.getByTestId(testId(GAME_ID, 'recipe-prompt'))).toHaveTextContent(round.prompt);

    await advanceTime(clock, 1_200);

    const idx = answerCorrectly ? round.correctIndex : wrongIndexFor(round);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'option', String(idx))), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'shortcut-detail'))).toBeOnTheScreen();

    staircase = stepPotionRatioAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (820ms) or MISS_FEEDBACK_MS (1200ms).
    await advanceTime(clock, answerCorrectly ? 900 : 1_300);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('PotionRatioScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 2-step tutorial (1:2 -> 6 Gold, 2:3 total 15 -> 9 Gold) and supports skip', async () => {
    const step0 = buildTutorialRound(0);
    const step1 = buildTutorialRound(1);
    const freshStore = createInMemoryTutorialStore();

    const { unmount } = await render(
      <PotionRatioScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="potion-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-ratio-label'))).toHaveTextContent(
      'Ratio 1 Azure : 2 Gold',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prompt'))).toHaveTextContent(
      '3 Azure → ? Gold',
    );

    // Step 0: tap wrong option first, then tap correct 6 Gold.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', String(wrongIndexFor(step0)))),
      'pressIn',
    );
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', String(step0.correctIndex))),
      'pressIn',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-shortcut'))).toHaveTextContent(
      step0.shortcut,
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 2 Azure : 3 Gold, Total 15 -> tap 9 Gold.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-ratio-label'))).toHaveTextContent(
      'Ratio 2 Azure : 3 Gold',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-prompt'))).toHaveTextContent(
      'Total 15 drops → ? Gold',
    );
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-option', String(step1.correctIndex))),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <PotionRatioScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="potion-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a high-accuracy Adaptive session, climbs to tier 6, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'potion-adaptive-high';

    await render(
      <PotionRatioScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptivePotionRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'potion-adaptive-low';

    await render(
      <PotionRatioScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptivePotionRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/10)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and surfaces persist failure cleanly', async () => {
    const clock = createFakeClock(0);
    const okPersister = makeSessionPersister();

    const { unmount } = await render(
      <PotionRatioScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="potion-qa-ok"
        persistSession={okPersister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(okPersister.completeSession).toHaveBeenCalledTimes(1);

    await unmount();

    // Persist failure path: verify error card is rendered cleanly without reward banner.
    const failingPersister = makeSessionPersister();
    failingPersister.completeSession.mockRejectedValue(new Error('SQLite disk full'));

    await render(
      <PotionRatioScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="potion-qa-fail"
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
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
  });
});
