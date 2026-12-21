/**
 * CurrentMatchScreen (`speed-symbol-match`) screen regression tests.
 *
 * Covers 3-step guided tutorial + skip, live `onPressIn` response keycaps
 * (`NO` / `YES · MATCH`) with `onPressIn`+`onPress` deduplication, adaptive
 * decoy caption transition (`Same as previous?` -> `Match the carved shape`),
 * and Adaptive run completion displaying `"Decoys dodged"` and persisting
 * dynamic `challengeRating`.
 */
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
  CURRENT_MATCH_ADAPTIVE_START_TIER,
  CURRENT_MATCH_ADAPTIVE_WINDOW,
  GAME_ID,
  GAME_VERSION,
  computeAdaptiveChallengeRating,
  generateCardBatch,
  generateNextAdaptiveCard,
  nextAdaptiveTierForWindow,
  resolveDifficultyConfig,
  type EmblemCard,
} from '../engine';
import CurrentMatchScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

describe('CurrentMatchScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('walks through the 3-step tutorial and supports skipping straight to intro', async () => {
    const { unmount } = await render(
      <CurrentMatchScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="cm-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0 -> Step 1 (expected match = YES).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-next')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-no')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-yes')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 2 (expected non-match = NO) -> Start playing closes tutorial.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-no')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <CurrentMatchScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="cm-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('responds immediately on onPressIn for NO / YES · MATCH keycaps and deduplicates trailing onPress', async () => {
    const clock = createFakeClock(0);
    const seed = 'cm-pressin-dedup';
    const expectedCards = generateCardBatch(seed, 'normal', [], 160);

    await render(
      <CurrentMatchScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={makeSessionPersister()}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'pedestal-label'))).toHaveTextContent(
      'Remember this emblem',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-go')));

    expect(screen.getByTestId(testId(GAME_ID, 'pedestal-label'))).toHaveTextContent(
      'Same as previous?',
    );
    const noKey = screen.getByTestId(testId(GAME_ID, 'answer-no'));
    const yesKey = screen.getByTestId(testId(GAME_ID, 'answer-yes'));
    expect(noKey).toBeOnTheScreen();
    expect(yesKey).toBeOnTheScreen();

    // Card #1: fire onPressIn followed immediately by onPress on the same keycap.
    const card1 = expectedCards[1];
    const firstBtn = card1.isMatch ? yesKey : noKey;
    await advanceTime(clock, 250);
    await fireEvent(firstBtn, 'pressIn');
    await fireEvent.press(firstBtn);

    // Must register exactly once (streak === 1, NOT 2).
    expect(screen.getByTestId(testId(GAME_ID, 'streak'))).toHaveTextContent('1');

    // Card #2 via onPressIn alone advances streak to 2.
    const card2 = expectedCards[2];
    const secondBtn = card2.isMatch
      ? screen.getByTestId(testId(GAME_ID, 'answer-yes'))
      : screen.getByTestId(testId(GAME_ID, 'answer-no'));
    await advanceTime(clock, 250);
    await fireEvent(secondBtn, 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'streak'))).toHaveTextContent('2');
  });

  it('unlocks decoys mid-Adaptive run, updates pedestal caption, shows Decoys dodged on Results, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'cm-adaptive-decoys';

    await render(
      <CurrentMatchScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-go')));

    // Tier 1 starts without partial decoys.
    expect(screen.getByTestId(testId(GAME_ID, 'pedestal-label'))).toHaveTextContent(
      'Same as previous?',
    );

    // Mirror deterministic adaptive stream so every press is exact.
    let adaptiveTier = CURRENT_MATCH_ADAPTIVE_START_TIER;
    let windowCorrect = 0;
    let windowCount = 0;
    const tierHistory: number[] = [adaptiveTier];
    const cards: EmblemCard[] = [];
    cards.push(generateNextAdaptiveCard(seed, [], adaptiveTier));
    cards.push(generateNextAdaptiveCard(seed, cards, adaptiveTier));

    let decoyTotal = 0;
    let decoyCorrect = 0;
    let judged = 0;

    // Answer cards until at least 2 full windows AND at least 1 decoy card have been judged.
    while (judged < 30 && (judged < CURRENT_MATCH_ADAPTIVE_WINDOW * 2 || decoyTotal === 0)) {
      const cardIndex = judged + 1;
      const card = cards[cardIndex];
      const keyTestId = testId(GAME_ID, card.isMatch ? 'answer-yes' : 'answer-no');

      await advanceTime(clock, 260);
      await fireEvent(screen.getByTestId(keyTestId), 'pressIn');

      judged += 1;
      if (card.isDecoy) {
        decoyTotal += 1;
        decoyCorrect += 1;
      }

      windowCount += 1;
      windowCorrect += 1;
      if (windowCount >= CURRENT_MATCH_ADAPTIVE_WINDOW) {
        adaptiveTier = nextAdaptiveTierForWindow(adaptiveTier, windowCorrect, windowCount);
        tierHistory.push(adaptiveTier);
        windowCorrect = 0;
        windowCount = 0;
      }

      if (judged + 1 >= cards.length) {
        cards.push(generateNextAdaptiveCard(seed, cards, adaptiveTier));
      }

      // Once rolling accuracy promotes adaptiveTier >= 2, partial decoys unlock and caption updates.
      if (judged === CURRENT_MATCH_ADAPTIVE_WINDOW) {
        expect(adaptiveTier).toBeGreaterThanOrEqual(2);
        expect(screen.getByTestId(testId(GAME_ID, 'pedestal-label'))).toHaveTextContent(
          'Match the carved shape',
        );
      }
    }

    expect(decoyTotal).toBeGreaterThan(0);

    // Expire the remaining 45s sprint so TICK_CLOCK transitions cleanly to Results.
    const durationMs = resolveDifficultyConfig('adaptive').durationMs;
    await advanceTime(clock, durationMs + 100);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByText('Decoys dodged')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-decoys'))).toHaveTextContent(
      `${decoyCorrect} / ${decoyTotal}`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-correct'))).toHaveTextContent(
      `${judged} / ${judged}`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('100%');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    const expectedRating = computeAdaptiveChallengeRating(adaptiveTier, tierHistory);

    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeCloseTo(expectedRating, 3);
    expect(difficulty.challengeRating).toBeGreaterThan(0.6);
  });
});
