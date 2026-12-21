/**
 * BrevityTrimScreen (`language-brevity-trim`) screen regression tests.
 *
 * Covers guided tutorial + skip, live word trimming including alternate valid
 * trim sets, adaptive 2-up/1-down staircase progression to Results persisting
 * dynamic `challengeRating`, and Results summary rows.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import { clearSeenIds } from '@/sdk/seen-items';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  BREVITY_ADAPTIVE_START_STEP,
  GAME_ID,
  GAME_VERSION,
  TUTORIAL_SENTENCE,
  buildSessionDeck,
  computeBrevityAdaptiveChallengeRating,
  createAdaptiveSentencePools,
  drawNextAdaptiveSentence,
  getBrevityAdaptiveStep,
  paramsForDifficulty,
  stepBrevityAdaptiveStaircase,
  type AdaptiveSentenceCursors,
  type BrevitySentence,
} from '../engine';
import BrevityTrimScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Find a deterministic seed whose round-0 Hard sentence supports an alternate trim set. */
function findSeedWithAlternateRound0(): { seed: string; sentence: BrevitySentence } {
  for (let i = 0; i < 200; i += 1) {
    const candidateSeed = `brevity-alt-seed-${i}`;
    const deck = buildSessionDeck('hard', candidateSeed, []);
    const first = deck[0];
    if (first && first.alternateValidTrimSets.length > 0) {
      return { seed: candidateSeed, sentence: first };
    }
  }
  throw new Error('Could not find a deterministic seed with an alternate trim set on round 0');
}

describe('BrevityTrimScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    clearSeenIds(GAME_ID);
    jest.useRealTimers();
  });

  it('opens the guided tutorial on first play, handles wrong/right cuts, and supports skip', async () => {
    const { unmount } = await render(
      <BrevityTrimScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="brevity-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Tapping an essential word keeps the tutorial open with corrective feedback.
    const essentialIndex = TUTORIAL_SENTENCE.tokens.find((tok) => !tok.isRedundant)!.index;
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'tutorial-word', String(essentialIndex))),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Tapping the redundant word unlocks Start Playing and closes tutorial to intro.
    const redundantIndex = TUTORIAL_SENTENCE.redundantIndices[0];
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'tutorial-word', String(redundantIndex))),
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes the tutorial immediately to the intro start button.
    await render(
      <BrevityTrimScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="brevity-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('supports live word trimming including mistakes and alternate valid trim sets', async () => {
    const { seed, sentence } = findSeedWithAlternateRound0();
    const altSet = sentence.alternateValidTrimSets[0];
    const allValidIndices = new Set<number>([
      ...sentence.redundantIndices,
      ...sentence.alternateValidTrimSets.flat(),
    ]);
    const wrongIndex = sentence.tokens.find((tok) => !allValidIndices.has(tok.index))!.index;

    const clock = createFakeClock(0);
    await render(
      <BrevityTrimScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        initialDifficulty="hard"
        skipIntro
        persistSession={makeSessionPersister()}
      />,
    );
    // Flush queueMicrotask skipIntro auto-start under fake timers.
    await advanceTime(clock, 0);

    expect(screen.getByTestId(testId(GAME_ID, 'manuscript'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'trim-target'))).toBeOnTheScreen();

    // Tapping a non-redundant word registers a mistake without clearing the round.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'word', String(wrongIndex))));
    expect(screen.queryByTestId(testId(GAME_ID, 'editorial-note'))).toBeNull();

    // Tapping every word in the alternate trim set clears the round cleanly.
    for (const idx of altSet) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'word', String(idx))));
    }

    expect(screen.getByTestId(testId(GAME_ID, 'editorial-note'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'editorial-note-text'))).toHaveTextContent(
      sentence.editorialNote,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'next-round'))).toBeOnTheScreen();
  });

  it('progresses an Adaptive run to Results, renders summary rows, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'brevity-adaptive-high';

    await render(
      <BrevityTrimScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = paramsForDifficulty('adaptive').rounds;
    const pools = createAdaptiveSentencePools(seed, []);
    const cursors: AdaptiveSentenceCursors = { 1: 0, 2: 0, 3: 0 };
    let step = BREVITY_ADAPTIVE_START_STEP;
    let cleanRun = 0;
    const stepHistory: number[] = [step];
    let totalTrimmed = 0;

    for (let r = 0; r < totalRounds; r += 1) {
      const sentence = drawNextAdaptiveSentence(
        pools,
        cursors,
        getBrevityAdaptiveStep(step).tier,
      );

      await advanceTime(clock, 800);
      for (const idx of sentence.redundantIndices) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'word', String(idx))));
        totalTrimmed += 1;
      }

      expect(screen.getByTestId(testId(GAME_ID, 'editorial-note-text'))).toHaveTextContent(
        sentence.editorialNote,
      );

      const stepped = stepBrevityAdaptiveStaircase(step, cleanRun, true);
      step = stepped.nextStep;
      cleanRun = stepped.nextCleanRun;
      if (r + 1 < totalRounds) {
        stepHistory.push(step);
      }

      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'score', 'animated'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'rounds-cleared'))).toHaveTextContent(
      `${totalRounds}/${totalRounds}`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'words-trimmed'))).toHaveTextContent(
      String(totalTrimmed),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'best-streak'))).toHaveTextContent(
      String(totalRounds),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'avg-time'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'xp'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    const expectedRating = computeBrevityAdaptiveChallengeRating(step, stepHistory);

    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeCloseTo(expectedRating, 3);
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(persisted.session.normalizedResult).toBeGreaterThan(0.9);
  });

  it('steps Adaptive down on timeouts and persists a lower dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'brevity-adaptive-low';

    await render(
      <BrevityTrimScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = paramsForDifficulty('adaptive').rounds;
    let step = BREVITY_ADAPTIVE_START_STEP;
    let cleanRun = 0;
    const stepHistory: number[] = [step];

    for (let r = 0; r < totalRounds; r += 1) {
      const budgetMs = getBrevityAdaptiveStep(step).roundBudgetMs;
      await advanceTime(clock, budgetMs + 50);

      expect(screen.getByTestId(testId(GAME_ID, 'editorial-note'))).toBeOnTheScreen();

      const stepped = stepBrevityAdaptiveStaircase(step, cleanRun, false);
      step = stepped.nextStep;
      cleanRun = stepped.nextCleanRun;
      if (r + 1 < totalRounds) {
        stepHistory.push(step);
      }

      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rounds-cleared'))).toHaveTextContent(
      `0/${totalRounds}`,
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    const expectedRating = computeBrevityAdaptiveChallengeRating(step, stepHistory);

    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeCloseTo(expectedRating, 3);
    expect(difficulty.challengeRating).toBeLessThan(0.35);
    expect(persisted.session.normalizedResult).toBe(0);
  });
});
