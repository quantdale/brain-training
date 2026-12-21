// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  CURRENT_MATCH_ADAPTIVE_START_TIER,
  CURRENT_MATCH_ADAPTIVE_TIERS,
  CURRENT_MATCH_ADAPTIVE_WINDOW,
  computeAdaptiveChallengeRating,
  computeNormalizedResult,
  createInitialState,
  currentMatchReducer,
  getAdaptiveTierConfig,
  nextAdaptiveTierForWindow,
  resolveDifficultyConfig,
} from '../engine';

function startPlaying(difficulty: DifficultyLevel, seed = 'cm-seed') {
  let state = createInitialState(difficulty);
  state = currentMatchReducer(state, {
    type: 'START_SESSION',
    sessionId: 'sess-1',
    seed,
    startedAtMs: 0,
  });
  state = currentMatchReducer(state, {
    type: 'BEGIN_SPRINT',
    elapsedMs: 1100,
  });
  return state;
}

describe('Current Match adaptive rolling-accuracy decoy unlock', () => {
  it('starts at tier 1 without partial decoys and unlocks decoys at tier >= 2 when rolling accuracy >= 80%', () => {
    expect(getAdaptiveTierConfig(CURRENT_MATCH_ADAPTIVE_START_TIER).partialDecoys).toBe(false);
    expect(getAdaptiveTierConfig(2).partialDecoys).toBe(true);

    let state = startPlaying('adaptive', 'decoy-unlock-seed');
    expect(state.adaptiveTier).toBe(1);

    // Answer 6 cards accurately (100% rolling window) → steps up to tier 2 (decoys unlocked).
    let elapsed = 1100;
    for (let i = 0; i < CURRENT_MATCH_ADAPTIVE_WINDOW; i += 1) {
      const card = state.cards[state.cardIndex];
      elapsed += 350;
      state = currentMatchReducer(state, {
        type: 'ANSWER',
        claimMatch: card.isMatch,
        elapsedMs: elapsed,
      });
    }
    expect(state.adaptiveTier).toBe(2);
    expect(getAdaptiveTierConfig(state.adaptiveTier).partialDecoys).toBe(true);

    // Continue accurately across many cards to climb to tier 4 and observe real decoys generated.
    let sawDecoy = false;
    for (let i = 0; i < 40; i += 1) {
      const card = state.cards[state.cardIndex];
      if (card.isDecoy) sawDecoy = true;
      elapsed += 250;
      state = currentMatchReducer(state, {
        type: 'ANSWER',
        claimMatch: card.isMatch,
        elapsedMs: elapsed,
      });
    }
    expect(state.adaptiveTier).toBe(CURRENT_MATCH_ADAPTIVE_TIERS.length - 1);
    expect(sawDecoy).toBe(true);

    // Tank accuracy (< 65%) for four 6-card windows → steps down back below tier 2.
    for (let w = 0; w < 4; w += 1) {
      for (let i = 0; i < CURRENT_MATCH_ADAPTIVE_WINDOW; i += 1) {
        const card = state.cards[state.cardIndex];
        elapsed += 250;
        state = currentMatchReducer(state, {
          type: 'ANSWER',
          claimMatch: !card.isMatch,
          elapsedMs: elapsed,
        });
      }
    }
    expect(state.adaptiveTier).toBeLessThanOrEqual(1);
    expect(getAdaptiveTierConfig(state.adaptiveTier).partialDecoys).toBe(false);
  });

  it('holds tier steady when rolling accuracy is between 65% and 79%', () => {
    // 4/6 = 66.7% → hold
    expect(nextAdaptiveTierForWindow(2, 4, 6)).toBe(2);
    // 5/6 = 83.3% → step up
    expect(nextAdaptiveTierForWindow(2, 5, 6)).toBe(3);
    // 3/6 = 50.0% → step down
    expect(nextAdaptiveTierForWindow(2, 3, 6)).toBe(1);
  });
});

describe('Current Match adaptive challengeRating range', () => {
  it('stays within [0, 1] across all tiers and reaches 1.0 at the top tier', () => {
    const low = computeAdaptiveChallengeRating(0, [0]);
    const mid = computeAdaptiveChallengeRating(2, [1, 2]);
    const high = computeAdaptiveChallengeRating(4, [4]);

    expect(low).toBeGreaterThanOrEqual(0);
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
    expect(high).toBe(1);
    expect(computeAdaptiveChallengeRating(99, [99])).toBe(1);
    expect(computeAdaptiveChallengeRating(-5, [-5])).toBeGreaterThanOrEqual(0);
  });
});

describe('Current Match NO-mash exploit resistance', () => {
  const DIFFICULTIES: readonly DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert', 'adaptive'];

  it('caps blind NO-mashing at <= 0.15 across all difficulties and seeds', () => {
    for (const difficulty of DIFFICULTIES) {
      for (const seed of ['mash-1', 'mash-2', 'mash-3', 'mash-4', 'mash-5']) {
        let state = startPlaying(difficulty, seed);
        let elapsed = 1100;
        // Mash NO 120 times as fast as possible within the sprint window.
        for (let i = 0; i < 120; i += 1) {
          elapsed += 200;
          state = currentMatchReducer(state, {
            type: 'ANSWER',
            claimMatch: false,
            elapsedMs: elapsed,
          });
          if (state.phase === 'results') break;
        }
        const normalized = computeNormalizedResult({
          correctCount: state.correctCount,
          wrongCount: state.wrongCount,
          difficulty,
          adaptiveTier: difficulty === 'adaptive' ? state.adaptiveTier : undefined,
        });
        expect(normalized).toBeLessThanOrEqual(0.15);
      }
    }
  });

  it('reaches 1.0 for a clean, par-throughput run and rewards high-accuracy human play', () => {
    for (const difficulty of ['easy', 'normal', 'hard', 'expert'] as const) {
      const cfg = resolveDifficultyConfig(difficulty);
      expect(
        computeNormalizedResult({
          correctCount: cfg.parCorrect,
          wrongCount: 0,
          difficulty,
        }),
      ).toBe(1);
    }

    // 95% accurate player hitting par throughput scores strongly (> 0.80).
    const strongHuman = computeNormalizedResult({
      correctCount: 38,
      wrongCount: 2,
      difficulty: 'normal',
    });
    expect(strongHuman).toBeGreaterThan(0.8);
  });
});
