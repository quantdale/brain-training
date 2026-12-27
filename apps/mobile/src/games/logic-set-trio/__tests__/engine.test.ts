import { describe, expect, it } from '@jest/globals';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  PRISM_ADAPTIVE_LEVELS,
  PRISM_ADAPTIVE_START_LEVEL,
  PRISM_COLORS,
  PRISM_COUNTS,
  PRISM_FILLS,
  PRISM_SHAPES,
  SCORING_VERSION,
  cardHammingDistance,
  cardSignature,
  completeSetAttr,
  computePrismAdaptiveChallengeRating,
  computeSessionSummary,
  computeUniqueThirdCard,
  countVaryingAttributes,
  createInitialPrismStaircase,
  createInitialPrismTrioState,
  difficultyConfigFor,
  generateAdaptivePrismRound,
  generatePrismRound,
  generatePrismSession,
  isValidSetTrio,
  prismTrioReducer,
  stepPrismStaircase,
  type PrismCard,
  type TernaryAttr,
} from '../engine';
import { versionToNumber } from '../versions';

function buildFull81Deck(): PrismCard[] {
  const deck: PrismCard[] = [];
  for (const shape of PRISM_SHAPES) {
    for (const count of PRISM_COUNTS) {
      for (const fill of PRISM_FILLS) {
        for (const color of PRISM_COLORS) {
          deck.push({ shape, count, fill, color });
        }
      }
    }
  }
  return deck;
}

describe('Prism Trio engine & mathematical SET verifier', () => {
  it('exports canonical versions and packs version integers', () => {
    expect(GAME_ID).toBe('logic-set-trio');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
  });

  it('exhaustively verifies completeSetAttr, computeUniqueThirdCard, and isValidSetTrio over the 81-card deck', () => {
    const vals: readonly TernaryAttr[] = [0, 1, 2];
    for (const a of vals) {
      for (const b of vals) {
        const c = completeSetAttr(a, b);
        expect((a + b + c) % 3).toBe(0);
        if (a === b) {
          expect(c).toBe(a);
        } else {
          expect(c).not.toBe(a);
          expect(c).not.toBe(b);
        }
      }
    }

    const deck = buildFull81Deck();
    expect(deck).toHaveLength(81);

    // Every single ordered distinct pair (a, b) in the 81-card deck has a unique valid third card c.
    for (let i = 0; i < deck.length; i += 1) {
      const a = deck[i];
      // Three identical cards are never a valid SET.
      expect(isValidSetTrio(a, a, a)).toBe(false);

      for (let j = i + 1; j < deck.length; j += 1) {
        const b = deck[j];
        const c = computeUniqueThirdCard(a, b);

        expect(isValidSetTrio(a, b, c)).toBe(true);
        expect(isValidSetTrio(b, a, c)).toBe(true);
        expect(isValidSetTrio(c, a, b)).toBe(true);
        // Any repeated pair fails.
        expect(isValidSetTrio(a, b, a)).toBe(false);
        expect(isValidSetTrio(a, b, b)).toBe(false);
        // Closure: computing third card from (a, c) recovers b.
        expect(computeUniqueThirdCard(a, c)).toEqual(b);
        expect(computeUniqueThirdCard(b, c)).toEqual(a);
      }
    }

    // Verify strict uniqueness against all 81 cards for a broad spread of distinct pairs.
    for (let i = 0; i < 40; i += 1) {
      const a = deck[(i * 7) % 81];
      const b = deck[(i * 19 + 5) % 81];
      const validThirds = deck.filter((cand) => isValidSetTrio(a, b, cand));
      expect(validThirds).toHaveLength(1);
      expect(validThirds[0]).toEqual(computeUniqueThirdCard(a, b));
    }
  });

  it('configures all five difficulties with exact round counts and valid challenge ratings', () => {
    expect(difficultyConfigFor('easy').rounds).toBe(8);
    expect(difficultyConfigFor('normal').rounds).toBe(10);
    expect(difficultyConfigFor('hard').rounds).toBe(12);
    expect(difficultyConfigFor('expert').rounds).toBe(12);
    expect(difficultyConfigFor('adaptive').rounds).toBe(10);

    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive'] as const) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.challengeRating).toBeGreaterThanOrEqual(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }
  });

  it('guarantees strictly 1 valid SET among 4 distinct options, exact varying attributes, and tier distractor closeness across all 7 tiers and 5 difficulties', () => {
    const expectedVaryingByTier = [2, 2, 3, 3, 4, 4, 4] as const;

    // Monotonic timer and challengeRating across tiers 0..6.
    expect(PRISM_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(PRISM_ADAPTIVE_LEVELS[0].roundLimitMs).toBe(18000);
    expect(PRISM_ADAPTIVE_LEVELS[6].roundLimitMs).toBe(10500);
    expect(PRISM_ADAPTIVE_LEVELS[0].challengeRating).toBe(0.22);
    expect(PRISM_ADAPTIVE_LEVELS[6].challengeRating).toBe(0.94);

    for (let tier = 0; tier < PRISM_ADAPTIVE_LEVELS.length; tier += 1) {
      if (tier > 0) {
        expect(PRISM_ADAPTIVE_LEVELS[tier].roundLimitMs).toBeLessThan(
          PRISM_ADAPTIVE_LEVELS[tier - 1].roundLimitMs,
        );
        expect(PRISM_ADAPTIVE_LEVELS[tier].challengeRating).toBeGreaterThan(
          PRISM_ADAPTIVE_LEVELS[tier - 1].challengeRating,
        );
      }

      for (let s = 0; s < 30; s += 1) {
        const round = generatePrismRound(`tier-seed-${s}`, s, tier, 'verify');

        expect(round.varyingCount).toBe(expectedVaryingByTier[tier]);
        expect(countVaryingAttributes(round.cardA, round.cardB)).toBe(
          expectedVaryingByTier[tier],
        );

        expect(round.options).toHaveLength(4);
        const signatures = round.options.map((card) => cardSignature(card));
        expect(new Set(signatures).size).toBe(4);

        // No option ever duplicates cardA or cardB.
        const sigA = cardSignature(round.cardA);
        const sigB = cardSignature(round.cardB);
        expect(signatures).not.toContain(sigA);
        expect(signatures).not.toContain(sigB);

        // Strictly 1 option completes a valid SET with (cardA, cardB).
        const validOptionIndices = round.options
          .map((opt, idx) => (isValidSetTrio(round.cardA, round.cardB, opt) ? idx : -1))
          .filter((idx) => idx !== -1);
        expect(validOptionIndices).toEqual([round.expectedIndex]);
        expect(round.options[round.expectedIndex]).toEqual(round.solution);
        expect(cardSignature(round.solution)).toBe(round.expectedSignature);

        // Verify distractor Hamming distance from solution per tier.
        for (let idx = 0; idx < round.options.length; idx += 1) {
          if (idx === round.expectedIndex) continue;
          const dist = cardHammingDistance(round.options[idx], round.solution);
          if (tier >= 3) {
            expect(dist).toBe(1);
          } else {
            expect(dist).toBeGreaterThanOrEqual(1);
            expect(dist).toBeLessThanOrEqual(2);
          }
        }
      }
    }

    // Verify all 5 difficulty session generators emit strictly 1 valid SET per round.
    for (const diff of ['easy', 'normal', 'hard', 'expert', 'adaptive'] as const) {
      const { config, rounds } = generatePrismSession(`diff-${diff}`, diff);
      expect(rounds).toHaveLength(config.rounds);
      for (const round of rounds) {
        const validCount = round.options.filter((opt) =>
          isValidSetTrio(round.cardA, round.cardB, opt),
        ).length;
        expect(validCount).toBe(1);
      }
    }
  });

  it('is strictly deterministic for identical seeds and difficulties', () => {
    const first = generatePrismSession('same-seed', 'hard');
    const second = generatePrismSession('same-seed', 'hard');
    expect(first).toEqual(second);

    const a1 = generateAdaptivePrismRound('adapt-seed', 5, 6);
    const a2 = generateAdaptivePrismRound('adapt-seed', 5, 6);
    expect(a1).toEqual(a2);
  });

  it('runs a 2-up / 1-down discrete staircase across levels 0..6 via @/sdk/adaptive', () => {
    let sc = createInitialPrismStaircase(PRISM_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    // 1 correct does not yet step up
    sc = stepPrismStaircase(sc, true);
    expect(sc.level).toBe(2);

    // 2 consecutive correct steps up to 3
    sc = stepPrismStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss steps down immediately to 2
    sc = stepPrismStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated misses floor cleanly at 0
    for (let i = 0; i < 6; i += 1) {
      sc = stepPrismStaircase(sc, false);
    }
    expect(sc.level).toBe(0);

    // Repeated passes cap cleanly at 6
    for (let i = 0; i < 20; i += 1) {
      sc = stepPrismStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computePrismAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    const lowRating = computePrismAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.8);
    expect(highRating).toBeLessThanOrEqual(0.94);
    expect(lowRating).toBeLessThan(0.28);
    expect(lowRating).toBeGreaterThanOrEqual(0.22);
  });

  it('tracks meanCorrectRtMs, maxStreak, pause/resume timing, timeout, and normalized [0, 1] accuracy in prismTrioReducer', () => {
    let state = createInitialPrismTrioState();
    state = prismTrioReducer(state, { type: 'select-difficulty', level: 'easy' });
    state = prismTrioReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'lifecycle-seed',
    });

    const initialLimit = state.rounds[0].roundLimitMs;
    state = prismTrioReducer(state, { type: 'tick', nowMs: 3000 });
    expect(state.roundRemainingMs).toBe(initialLimit - 2000);

    // Pause freezes remaining time
    state = prismTrioReducer(state, { type: 'pause', nowMs: 3500 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 2500);

    // Ticks while paused do not consume time
    state = prismTrioReducer(state, { type: 'tick', nowMs: 99999 });
    expect(state.roundRemainingMs).toBe(initialLimit - 2500);

    // Resume restores remaining time relative to new wall clock
    state = prismTrioReducer(state, { type: 'resume', nowMs: 20000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(20000 + (initialLimit - 2500));

    // Answer round 0 correctly 500ms after resume (total active RT = 3000ms)
    state = prismTrioReducer(state, {
      type: 'answer',
      optionIndex: state.rounds[0].expectedIndex,
      nowMs: 20500,
    });
    expect(state.phase).toBe('feedback');
    expect(state.stats.correctCount).toBe(1);
    expect(state.stats.streak).toBe(1);
    expect(state.stats.maxStreak).toBe(1);
    expect(state.stats.meanCorrectRtMs).toBe(3000);

    // Advance to round 1 and trigger timeout
    state = prismTrioReducer(state, { type: 'advance-round', nowMs: 21200 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);

    state = prismTrioReducer(state, {
      type: 'round-timeout',
      nowMs: state.roundDeadlineMs + 50,
    });
    expect(state.phase).toBe('feedback');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.maxStreak).toBe(1);
    expect(state.stats.meanCorrectRtMs).toBe(3000);
    expect(state.lastFeedback?.kind).toBe('timeout');

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0.5);
    expect(summary.maxStreak).toBe(1);
    expect(summary.meanCorrectRtMs).toBe(3000);
    expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
