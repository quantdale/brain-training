/**
 * SentenceBuilderScreen integration tests.
 *
 * Renders the real screen with injected seams (fake clock, tutorial store,
 * fixed session seed, fake persister) and drives the full game loop with
 * fake timers: intro → tutorial → puzzle → rounds → results → persistence.
 * Pause freeze semantics and the dev-only QA force paths are covered too.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createFakeClock, createInMemoryTutorialStore, createRng, testId } from '@/sdk';
import type { CompleteSessionInput } from '@/db';
import { computeXp } from '@/rating/pipeline';

import { SENTENCE_BANK } from '../content/sentence-bank';
import { generateRound } from '../generator';
import { avgWordLengthFactor } from '../scoring';
import SentenceBuilderScreen from '../screen';
import { seedToNumber } from '../session';
import type { SessionPersistence } from '../session';
import { GAME_ID } from '../types';
import type { SentenceBuilderRawResult } from '../types';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

const TIME_BUDGET_MS = 25_000;

/** Tutorial store that already completed the tutorial. */
function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
  return store;
}

function makePersister(): SessionPersistence & { completeSession: jest.Mock } {
  const completeSession = jest.fn(
    async (input: CompleteSessionInput) => ({
      session: input.session,
      ledgerEntry: null,
      balance: 0,
      rating: null,
    }),
  );
  return { completeSession } as SessionPersistence & { completeSession: jest.Mock };
}

async function renderScreen(options: {
  seed?: string;
  store?: ReturnType<typeof createInMemoryTutorialStore>;
  clock?: ReturnType<typeof createFakeClock>;
  persister?: ReturnType<typeof makePersister>;
} = {}) {
  const clock = options.clock ?? createFakeClock(0);
  const store = options.store ?? completedStore();
  const persister = options.persister ?? makePersister();
  const result = await render(
    <SentenceBuilderScreen
      clock={clock}
      tutorialStore={store}
      sessionSeed={options.seed ?? 'screen-test-seed'}
      persistSession={persister}
    />,
  );
  return { clock, store, persister, result };
}

async function advanceTime(clock: ReturnType<typeof createFakeClock>, ms: number) {
  await act(async () => {
    clock.advance(ms);
    jest.advanceTimersByTime(ms);
  });
}

/**
 * Generate the session's sentences deterministically, matching the reducer's
 * logic: creates a FRESH rng per round from the same seed, matching the
 * reducer which calls `createRng(state.seed)` for each round.
 */
function generateSessionSentences(
  seed: string,
  rounds: number,
  minWords: number,
  maxWords: number,
) {
  const sentences: {
    original: readonly string[];
    scrambled: readonly string[];
    category: string;
  }[] = [];
  let prevCategory: string | null = null;
  const usedSentenceTexts: string[] = [];
  for (let round = 0; round < rounds; round += 1) {
    const rng = createRng(seed);
    const { scrambled, sentence } = generateRound({
      rng,
      roundIndex: round,
      bank: SENTENCE_BANK,
      minWords,
      maxWords,
      prevCategory,
      usedCategories: prevCategory !== null ? [prevCategory] : [],
      usedSentenceTexts,
    });
    sentences.push(scrambled);
    usedSentenceTexts.push(sentence.text);
    prevCategory = scrambled.category;
  }
  return sentences;
}

/** Solve a round by tapping words in correct (original) order. */
async function solveRoundBySentence(scrambled: {
  original: readonly string[];
  scrambled: readonly string[];
}) {
  const gridTestId = testId(GAME_ID, 'word-grid');
  const usedIndices = new Set<number>();
  for (let i = 0; i < scrambled.original.length; i += 1) {
    const targetWord = scrambled.original[i];
    const scrambledIdx = scrambled.scrambled.findIndex((word, index) =>
      word.toLowerCase() === targetWord.toLowerCase() && !usedIndices.has(index),
    );
    usedIndices.add(scrambledIdx);
    await fireEvent.press(
      screen.getByTestId(`${gridTestId}.word.${scrambledIdx}`),
    );
  }
}

describe('SentenceBuilderScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders the intro with difficulty options and starts a session', async () => {
    await renderScreen({ seed: 'intro' });

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'help'))).toBeOnTheScreen();
    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive']) {
      expect(screen.getByTestId(testId(GAME_ID, 'difficulty', level))).toBeOnTheScreen();
    }

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'expert')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'word-grid'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '1'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'category-hint'))).toBeOnTheScreen();
  });

  it('opens the tutorial on first play, completes it, and does not reopen', async () => {
    const store = createInMemoryTutorialStore();
    const { result } = await renderScreen({ seed: 'tut', store });

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 1: intro → demo
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-next')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-grid'))).toBeOnTheScreen();

    // Step 2: demo → done (press without completing the demo)
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-demo-next')));

    // Step 3: done → dismiss
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-done'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-done')));

    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    // A fresh mount must not reopen the tutorial.
    await result.unmount();
    await render(
      <SentenceBuilderScreen
        clock={createFakeClock()}
        tutorialStore={store}
        sessionSeed="tut"
      />,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a full normal session end-to-end and persists', async () => {
    const seed = 'e2e-normal';
    const { persister } = await renderScreen({ seed });

    // Pre-compute the exact session the reducer will generate.
    // The reducer creates a fresh createRng(seed) per round, so we match.
    const sentences = generateSessionSentences(seed, 5, 5, 7);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'word-grid'))).toBeOnTheScreen();

    // Solve each of the 5 rounds.
    for (let round = 0; round < 5; round += 1) {
      await solveRoundBySentence(sentences[round]);

      expect(screen.getByTestId(testId(GAME_ID, 'round-passed'))).toBeOnTheScreen();
      expect(screen.getByTestId(testId(GAME_ID, 'round-points'))).toHaveTextContent(
        `+${100 + 10 * sentences[round].original.length} points`,
      );
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    }

    // Results screen
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rounds-passed'))).toHaveTextContent('5/5');

    // Flush the async persistence chain.
    await act(async () => {});

    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    expect(input.session.gameId).toBe('language-sentence-builder');
    expect(input.session.seed).toBe(seedToNumber(seed));
    expect(input.session.xp).toBe(computeXp(input.session.normalizedResult, 'normal')); // pipeline hook parity
    expect(input.session.normalizedResult).toBeGreaterThan(0);
    expect(input.session.normalizedResult).toBeLessThanOrEqual(1);
    const raw = input.session.rawResult as SentenceBuilderRawResult;
    expect(raw.score).toBeGreaterThan(0);
    expect(raw.diagnosticMetadata.gameVersion).toBe('1.4.0');
    expect(raw.scoringVersion).toBe('1.4.0');
    expect(input.session.scoringVersion).toBe(1_004_000);
    expect(raw.diagnosticMetadata.seed).toBe(seed);
    expect(raw.difficulty).toBe('normal');
    expect(raw.forced).toBe(false);
    expect(input.session.difficulty).toEqual(
      expect.objectContaining({ level: 'normal', challengeRating: 0.5 }),
    );
  });

  it('pauses: the opaque overlay appears and timers freeze until resume', async () => {
    const { clock } = await renderScreen({ seed: 'pause-test' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'word-grid'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId('language-sentence-builder.pause-overlay')).toBeOnTheScreen();

    // Timer frozen: advance past the time budget but resume should still show puzzle.
    await advanceTime(clock, TIME_BUDGET_MS + 1000);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));
    // Still in puzzle phase (timer was frozen during pause).
    expect(screen.getByTestId(testId(GAME_ID, 'word-grid'))).toBeOnTheScreen();
  });

  it.each([24_999, 25_000, 25_001])('adjudicates input at active %i ms without timer delivery', async (elapsed) => {
    const seed = 'deadline-input';
    const { clock } = await renderScreen({ seed });
    const [sentence] = generateSessionSentences(seed, 1, 5, 7);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await solveRoundBySentence({ ...sentence, original: sentence.original.slice(0, -1) });
    await act(async () => { clock.advance(elapsed); }); // deliberately do NOT deliver JS timers
    const last = sentence.scrambled.indexOf(sentence.original[sentence.original.length - 1]);
    await fireEvent.press(screen.getByTestId(`${testId(GAME_ID, 'word-grid')}.word.${last}`));
    expect(screen.getByTestId(testId(GAME_ID, elapsed < TIME_BUDGET_MS ? 'round-passed' : 'round-failed'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round-points'))).toHaveTextContent(
      elapsed < TIME_BUDGET_MS ? `+${100 + 10 * sentence.original.length} points` : '+0 points',
    );
    await act(async () => { jest.advanceTimersByTime(TIME_BUDGET_MS); });
    expect(screen.getByTestId(testId(GAME_ID, 'round-points'))).toHaveTextContent(
      elapsed < TIME_BUDGET_MS ? `+${100 + 10 * sentence.original.length} points` : '+0 points',
    );
  });

  it('excludes pause and feedback time but expires at the resumed active deadline', async () => {
    const seed = 'resumed-deadline';
    const { clock } = await renderScreen({ seed });
    const sentences = generateSessionSentences(seed, 2, 5, 7);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await solveRoundBySentence(sentences[0]);
    await act(async () => { clock.advance(40_000); });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    await solveRoundBySentence({ ...sentences[1], original: sentences[1].original.slice(0, -1) });
    await act(async () => { clock.advance(10_000); });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    await act(async () => { clock.advance(90_000); });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));
    await act(async () => { clock.advance(15_000); });
    const last = sentences[1].scrambled.indexOf(sentences[1].original[sentences[1].original.length - 1]);
    await fireEvent.press(screen.getByTestId(`${testId(GAME_ID, 'word-grid')}.word.${last}`));
    expect(screen.getByTestId(testId(GAME_ID, 'round-failed'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round-points'))).toHaveTextContent('+0 points');
  });

  it('re-arms an early wake from the active clock rather than losing the deadline', async () => {
    const { clock } = await renderScreen({ seed: 'early-wake' });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    // The timeout scheduler is independent from the injected monotonic clock.
    await act(async () => { jest.advanceTimersByTime(TIME_BUDGET_MS); });
    expect(screen.queryByTestId(testId(GAME_ID, 'round-result'))).toBeNull();
    await advanceTime(clock, TIME_BUDGET_MS);
    expect(screen.getByTestId(testId(GAME_ID, 'round-failed'))).toBeOnTheScreen();
  });

  it('timer expiry fails the round', async () => {
    const { clock } = await renderScreen({ seed: 'timer-fail' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await advanceTime(clock, TIME_BUDGET_MS);

    expect(screen.getByTestId(testId(GAME_ID, 'round-failed'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round-result'))).toBeOnTheScreen();
  });

  it('force-win ends the session as a perfect run and marks it forced', async () => {
    const { persister } = await renderScreen({ seed: 'qa-win' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'forced-badge'))).toBeOnTheScreen();
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const raw = input.session.rawResult as SentenceBuilderRawResult;
    expect(raw.forced).toBe(true);
    // Force-win: all rounds passed perfectly → accuracy=1, normalized ≥ 0.5
    expect(input.session.normalizedResult).toBeGreaterThanOrEqual(0.5);
  });

  it('force-lose ends the session as a failed run', async () => {
    const { persister } = await renderScreen({ seed: 'qa-lose' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-lose')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rounds-passed'))).toHaveTextContent('0/1');
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    expect((input.session.rawResult as SentenceBuilderRawResult).forced).toBe(true);
    expect(input.session.normalizedResult).toBe(0);
  });

  it('normalizes word difficulty from the average sentence length (audit regression)', async () => {
    const seed = 'avg-wl';
    const { persister } = await renderScreen({ seed });
    const sentences = generateSessionSentences(seed, 5, 5, 7);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    for (let round = 0; round < 5; round += 1) {
      await solveRoundBySentence(sentences[round]);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    }

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const raw = input.session.rawResult as SentenceBuilderRawResult;
    const totalWords = sentences.reduce((sum, s) => sum + s.original.length, 0);
    const expected = avgWordLengthFactor(totalWords / sentences.length);
    expect(raw.avgWordLengthFactor).toBeCloseTo(expected);
  });
  it('persists the final adaptive challenge rating in the session record', async () => {
    // Regression: the record difficulty kept the SDK adaptive baseline (0.5)
    // instead of the computed final challenge rating.
    const { persister } = await renderScreen({ seed: 'adaptive-rating' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const raw = input.session.rawResult as SentenceBuilderRawResult;
    const difficulty = input.session.difficulty as { challengeRating: number };
    expect(difficulty.challengeRating).toBeCloseTo(raw.challengeRating);
    expect(difficulty.challengeRating).not.toBe(0.5);
  });

  it('allows recovering from a wrong tap via tap-to-return, and scores a wrong submitted order cleanly', async () => {
    const seed = 'verdict-fail';
    await renderScreen({ seed });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const { scrambled } = generateRound({
      rng: createRng(seed),
      roundIndex: 0,
      bank: SENTENCE_BANK,
      minWords: 5,
      maxWords: 7,
      prevCategory: null,
      usedCategories: [],
      usedSentenceTexts: [],
    });
    const firstWords = new Set(scrambled.acceptedOrders.map((order) => order[0].toLowerCase()));
    const wrongIdx = scrambled.scrambled.findIndex((word) => !firstWords.has(word.toLowerCase()));
    expect(wrongIdx).toBeGreaterThanOrEqual(0);

    // Tapping a wrong first word does NOT instant-fail: it lands on the magnetic rail.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'word-grid', 'word', String(wrongIdx))));
    expect(screen.queryByTestId(testId(GAME_ID, 'round-failed'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'placed-word', '0'))).toBeOnTheScreen();

    // Tap the placed word on the rail to return it to the word bank.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'placed-word', '0')));
    expect(screen.queryByTestId(testId(GAME_ID, 'placed-word', '0'))).toBeNull();

    // Place all words starting with wrongIdx (wrong order), then tap Check to submit.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'word-grid', 'word', String(wrongIdx))));
    for (let i = 0; i < scrambled.scrambled.length; i += 1) {
      if (i !== wrongIdx) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'word-grid', 'word', String(i))));
      }
    }
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));

    // Verdict headline + panel, derived from the reducer's resolved outcome.
    expect(screen.getByTestId(testId(GAME_ID, 'round-result'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, 'round-answer-reveal')),
    ).toHaveTextContent(`Correct order: ${scrambled.original.join(' ')}`);
    expect(screen.getByTestId(testId(GAME_ID, 'round-why'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'player-sentence'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'word-grid'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'category-hint'))).toBeOnTheScreen();
  });
});
