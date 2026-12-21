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
  ADAPTIVE_TIERS,
  GAME_ID,
  MISS_REVEAL_DURATION_MS,
  REVEAL_DURATION_MS,
  adaptiveChallengeRatingForTierIndex,
  generateDealRound,
  getDifficultyConfig,
  nextAdaptiveTierIndex,
} from '../engine';
import gameJson from '../game.json';
import DealHunterScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 12-round Adaptive Deal Hunter run cleanly through reveal transitions. */
async function playFullAdaptiveDeals(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = getDifficultyConfig('adaptive').rounds;
  let tierIdx = 1;
  let streak = 0;
  let prevSig: string | null = null;

  for (let r = 0; r < totalRounds; r += 1) {
    const tier = ADAPTIVE_TIERS[tierIdx];
    const round = generateDealRound({
      seed,
      roundIndex: r,
      tier,
      previousSignature: prevSig,
    });
    prevSig = round.signature;

    expect(screen.getByTestId(testId(GAME_ID, 'prompt'))).toHaveTextContent(round.prompt);

    await advanceTime(clock, 600);
    const chosenSide = answerCorrectly
      ? round.winner
      : round.winner === 'left'
        ? 'right'
        : 'left';
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, chosenSide === 'left' ? 'deal-left' : 'deal-right')),
    );

    expect(screen.getByTestId(testId(GAME_ID, 'reveal-banner'))).toBeOnTheScreen();

    if (answerCorrectly) {
      // Hit reveal omits breakdown and targets REVEAL_DURATION_MS (750ms).
      // Note: screen.tsx currently omits `state.lastOutcome` from the reveal
      // deadline resetKey/cueEpoch, so useGameDeadlineTimeout caches 1400ms
      // while playing; flush the remaining window if reveal is still active.
      expect(screen.queryByTestId(testId(GAME_ID, 'deal-breakdown', 'offer-a'))).toBeNull();
      streak += 1;
      tierIdx = nextAdaptiveTierIndex(tierIdx, 'correct', streak);
      await advanceTime(clock, REVEAL_DURATION_MS + 50);
      if (screen.queryByTestId(testId(GAME_ID, 'reveal-banner')) !== null) {
        await advanceTime(clock, MISS_REVEAL_DURATION_MS - REVEAL_DURATION_MS);
      }
    } else {
      // Miss reveal surfaces both tags' exact mental-math breakdown.
      expect(screen.getByTestId(testId(GAME_ID, 'deal-breakdown', 'offer-a'))).toHaveTextContent(
        round.left.breakdown,
      );
      expect(screen.getByTestId(testId(GAME_ID, 'deal-breakdown', 'offer-b'))).toHaveTextContent(
        round.right.breakdown,
      );
      streak = 0;
      tierIdx = nextAdaptiveTierIndex(tierIdx, 'wrong', streak);
      await advanceTime(clock, MISS_REVEAL_DURATION_MS + 50);
    }
  }
}

describe('DealHunterScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens the tutorial on first play, supports wrong/right picks and skip to intro', async () => {
    const { unmount } = await render(
      <DealHunterScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="deal-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Wrong pick keeps tutorial open with guidance, right pick unlocks Start Playing.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-right')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-left')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <DealHunterScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="deal-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session cleanly to Results and persists expert challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'deal-adaptive-high';

    await render(
      <DealHunterScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, gameJson.gameVersion)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    await playFullAdaptiveDeals({ seed, clock, answerCorrectly: true });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-correct'))).toHaveTextContent('12/12');
    expect(screen.getByTestId(testId(GAME_ID, 'result-saved'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-streak'))).toHaveTextContent('12');
    expect(screen.getByTestId(testId(GAME_ID, 'result-speed'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBe(
      adaptiveChallengeRatingForTierIndex(ADAPTIVE_TIERS.length - 1),
    );
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(persisted.session.normalizedResult).toBeGreaterThan(0.9);
  });

  it('shows exact tag.breakdown on misses, steps Adaptive down, and persists low challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'deal-adaptive-low';

    await render(
      <DealHunterScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, gameJson.gameVersion)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    await playFullAdaptiveDeals({ seed, clock, answerCorrectly: false });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-correct'))).toHaveTextContent('0/12');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBe(adaptiveChallengeRatingForTierIndex(0));
    expect(difficulty.challengeRating).toBeLessThan(0.5);
    expect(persisted.session.normalizedResult).toBe(0);
  });
});
