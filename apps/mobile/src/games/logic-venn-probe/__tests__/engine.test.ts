import { describe, expect, it } from '@jest/globals';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  VENN_ADAPTIVE_LEVELS,
  VENN_ADAPTIVE_START_LEVEL,
  VENN_REGIONS,
  computeSessionSummary,
  computeVennAdaptiveChallengeRating,
  createInitialSetRingsState,
  createInitialVennStaircase,
  difficultyConfigFor,
  evaluateVennRegion,
  evaluateVennRule,
  formatVerificationStrip,
  generateAdaptiveVennRound,
  generateVennRound,
  generateVennSession,
  makeContainsDigitRule,
  makeDigitSumGteRule,
  makeEvenRule,
  makeGtRule,
  makeMultipleRule,
  makeNotDivisibleRule,
  makePrimeRule,
  makeSquareRule,
  setRingsReducer,
  stepVennStaircase,
  verifyUniquePickCandidates,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Set Rings engine & Venn-region evaluator', () => {
  it('exports canonical versions and packs version integers', () => {
    expect(GAME_ID).toBe('logic-venn-probe');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
  });

  it('configures all five difficulties with exact round counts and valid challenge ratings', () => {
    expect(difficultyConfigFor('easy').rounds).toBe(10);
    expect(difficultyConfigFor('normal').rounds).toBe(12);
    expect(difficultyConfigFor('hard').rounds).toBe(14);
    expect(difficultyConfigFor('expert').rounds).toBe(16);
    expect(difficultyConfigFor('adaptive').rounds).toBe(12);

    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive'] as const) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.challengeRating).toBeGreaterThanOrEqual(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }
  });

  it('accurately evaluates all predicate rule kinds and maps integers to exact Venn regions', () => {
    const even = makeEvenRule();
    const mult3 = makeMultipleRule(3);
    expect(evaluateVennRegion(12, even, mult3)).toBe('both');
    expect(evaluateVennRegion(14, even, mult3)).toBe('only-a');
    expect(evaluateVennRegion(15, even, mult3)).toBe('only-b');
    expect(evaluateVennRegion(17, even, mult3)).toBe('neither');

    expect(evaluateVennRule(23, makePrimeRule())).toBe(true);
    expect(evaluateVennRule(21, makePrimeRule())).toBe(false);
    expect(evaluateVennRule(36, makeSquareRule())).toBe(true);
    expect(evaluateVennRule(35, makeSquareRule())).toBe(false);
    expect(evaluateVennRule(24, makeContainsDigitRule(2))).toBe(true);
    expect(evaluateVennRule(35, makeContainsDigitRule(2))).toBe(false);
    expect(evaluateVennRule(18, makeNotDivisibleRule(4))).toBe(true);
    expect(evaluateVennRule(16, makeNotDivisibleRule(4))).toBe(false);
    expect(evaluateVennRule(29, makeDigitSumGteRule(8))).toBe(true);
    expect(evaluateVennRule(14, makeDigitSumGteRule(8))).toBe(false);

    expect(formatVerificationStrip(18, mult3, even)).toBe(
      '18: Mult. of 3 \u2713 \u00B7 Even \u2713 \u2192 BOTH',
    );
  });

  it('guarantees valid regions and unique pick-item solutions across all 7 tiers and 30 seeds', () => {
    let pickItemCount = 0;
    let placeItemCount = 0;

    for (let tier = 0; tier < VENN_ADAPTIVE_LEVELS.length; tier += 1) {
      for (let s = 0; s < 30; s += 1) {
        const round = generateVennRound(`venn-seed-${s}`, s, tier, 'verify');

        expect(VENN_REGIONS).toContain(round.expectedRegion);
        expect(
          evaluateVennRegion(round.expectedNumber, round.ruleA, round.ruleB),
        ).toBe(round.expectedRegion);

        if (tier <= 2) {
          expect(round.mode).toBe('place-item');
        }

        if (round.mode === 'place-item') {
          placeItemCount += 1;
          expect(round.candidates).toEqual([]);
          expect(round.targetNumber).toBe(round.expectedNumber);
        } else {
          pickItemCount += 1;
          expect(round.candidates).toHaveLength(4);
          expect(new Set(round.candidates).size).toBe(4);
          expect(round.candidates).toContain(round.expectedNumber);

          const check = verifyUniquePickCandidates(
            round.candidates,
            round.targetRegion,
            round.ruleA,
            round.ruleB,
          );
          expect(check.valid).toBe(true);
          expect(check.matchingCount).toBe(1);
          expect(check.matchingNumber).toBe(round.expectedNumber);
        }
      }
    }

    expect(placeItemCount).toBeGreaterThan(0);
    expect(pickItemCount).toBeGreaterThan(0);
  });

  it('rejects ambiguous or duplicate candidate sets in verifyUniquePickCandidates', () => {
    const even = makeEvenRule();
    const gt10 = makeGtRule(10);

    // Two candidates satisfy `both` (12 and 14) -> invalid.
    const ambiguous = verifyUniquePickCandidates([12, 14, 7, 11], 'both', even, gt10);
    expect(ambiguous.valid).toBe(false);
    expect(ambiguous.matchingCount).toBe(2);

    // Zero candidates satisfy `both` -> invalid.
    const none = verifyUniquePickCandidates([2, 4, 7, 11], 'both', even, gt10);
    expect(none.valid).toBe(false);
    expect(none.matchingCount).toBe(0);

    // Duplicate candidates -> invalid.
    const dup = verifyUniquePickCandidates([12, 12, 7, 11], 'both', even, gt10);
    expect(dup.valid).toBe(false);
  });

  it('is strictly deterministic for identical seeds and difficulties', () => {
    const first = generateVennSession('same-venn-seed', 'hard');
    const second = generateVennSession('same-venn-seed', 'hard');
    expect(first).toEqual(second);

    const a1 = generateAdaptiveVennRound('adapt-seed', 5, 6);
    const a2 = generateAdaptiveVennRound('adapt-seed', 5, 6);
    expect(a1).toEqual(a2);
  });

  it('runs a 2-up / 1-down discrete staircase across levels 0..6 via @/sdk/adaptive', () => {
    let sc = createInitialVennStaircase(VENN_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    sc = stepVennStaircase(sc, true);
    expect(sc.level).toBe(2);

    sc = stepVennStaircase(sc, true);
    expect(sc.level).toBe(3);

    sc = stepVennStaircase(sc, false);
    expect(sc.level).toBe(2);

    for (let i = 0; i < 6; i += 1) {
      sc = stepVennStaircase(sc, false);
    }
    expect(sc.level).toBe(0);

    for (let i = 0; i < 20; i += 1) {
      sc = stepVennStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeVennAdaptiveChallengeRating(6, [
      2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6,
    ]);
    const lowRating = computeVennAdaptiveChallengeRating(0, [
      2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(highRating).toBeGreaterThan(0.85);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('preserves remaining round time across pause/resume and handles timeout & verification feedback', () => {
    let state = createInitialSetRingsState();
    state = setRingsReducer(state, { type: 'select-difficulty', level: 'easy' });
    state = setRingsReducer(state, {
      type: 'start-session',
      sessionId: 'sess-venn-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'pause-seed',
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = setRingsReducer(state, { type: 'tick', nowMs: 3500 });
    expect(state.roundRemainingMs).toBe(initialLimit - 2500);

    state = setRingsReducer(state, { type: 'pause', nowMs: 4000 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 3000);

    state = setRingsReducer(state, { type: 'tick', nowMs: 99999 });
    expect(state.roundRemainingMs).toBe(initialLimit - 3000);

    state = setRingsReducer(state, { type: 'resume', nowMs: 25000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(25000 + (initialLimit - 3000));

    state = setRingsReducer(state, {
      type: 'round-timeout',
      nowMs: state.roundDeadlineMs + 10,
    });
    expect(state.phase).toBe('feedback');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.lastFeedback?.verificationText).toContain(
      String(state.rounds[0].expectedNumber),
    );

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0);
    expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
