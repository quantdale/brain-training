import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ADAPTIVE_TIERS,
  BASE_CORRECT_POINTS,
  DEAL_DIFFICULTY_CONFIGS,
  GAME_ID,
  MAX_SPEED_BONUS,
  MAX_STREAK_BONUS,
  MIN_SPREAD_CENTS,
  TUTORIAL_DEAL_ROUND,
  adaptiveChallengeRatingForTierIndex,
  computeNormalizedDealPerformance,
  difficultyParamsRecord,
  formatCentsCompact,
  formatCentsExact,
  generateDealRound,
  getDifficultyConfig,
  nextAdaptiveTierIndex,
  scoreDealRound,
  type DealRound,
  type DealTag,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

const CONCRETE_TIERS: readonly Exclude<DifficultyLevel, 'adaptive'>[] = [
  'easy',
  'normal',
  'hard',
  'expert',
];

/** Independently recompute exact integer cents from a tag's headline + badge. */
function recomputeTagCents(tag: DealTag): number {
  const stacked = /^(\d+)% \+ (\d+)% OFF$/.exec(tag.badge);
  if (stacked) {
    const base = Number(tag.headline.replace('$', ''));
    const p1 = Number(stacked[1]);
    const p2 = Number(stacked[2]);
    const exact = Math.round((base * 100 * (100 - p1) * (100 - p2)) / 10_000);
    return exact;
  }

  const pctOff = /^(\d+)% OFF$/.exec(tag.badge);
  if (pctOff) {
    const base = Number(tag.headline.replace('$', ''));
    return base * (100 - Number(pctOff[1]));
  }

  const cashOff = /^\$(\d+) OFF$/.exec(tag.badge);
  if (cashOff) {
    const base = Number(tag.headline.replace('$', ''));
    return (base - Number(cashOff[1])) * 100;
  }

  const tipOrTax = /^\+(\d+)% (?:TIP|TAX)$/.exec(tag.badge);
  if (tipOrTax) {
    const base = Number(tag.headline.replace('$', ''));
    return base * (100 + Number(tipOrTax[1]));
  }

  const pack = /^(\d+)-PACK$/.exec(tag.badge);
  if (pack) {
    const qty = Number(pack[1]);
    const totalMatch = /^\d+ for \$(\d+(?:\.\d{2})?)$/.exec(tag.headline);
    expect(totalMatch).not.toBeNull();
    const totalCents = Math.round(Number(totalMatch![1]) * 100);
    expect(totalCents % qty).toBe(0);
    return totalCents / qty;
  }

  // SINGLE ITEM or FLAT PRICE
  const rawPrice = /^\$(\d+(?:\.\d{2})?)$/.exec(tag.headline);
  expect(rawPrice).not.toBeNull();
  return Math.round(Number(rawPrice![1]) * 100);
}

function assertDealRoundInvariants(round: DealRound) {
  expect(Number.isInteger(round.left.effectiveCents)).toBe(true);
  expect(Number.isInteger(round.right.effectiveCents)).toBe(true);
  expect(round.left.effectiveCents).toBeGreaterThan(0);
  expect(round.right.effectiveCents).toBeGreaterThan(0);
  expect(round.left.effectiveCents).not.toBe(round.right.effectiveCents);

  // Exact integer-cent verification against displayed headline & badge.
  expect(recomputeTagCents(round.left)).toBe(round.left.effectiveCents);
  expect(recomputeTagCents(round.right)).toBe(round.right.effectiveCents);

  // Winner & savings accuracy.
  const expectedWinner =
    round.left.effectiveCents < round.right.effectiveCents ? 'left' : 'right';
  expect(round.winner).toBe(expectedWinner);
  expect(round.savingsCents).toBe(
    Math.abs(round.left.effectiveCents - round.right.effectiveCents),
  );
  expect(round.savingsCents).toBeGreaterThanOrEqual(MIN_SPREAD_CENTS);
  expect(round.savingsLabel).toBe(
    `${formatCentsExact(round.savingsCents)}${round.unitSuffix}`,
  );

  // Breakdown and reveal labels always present and mathematically consistent.
  for (const tag of [round.left, round.right]) {
    expect(tag.breakdown.length).toBeGreaterThan(0);
    expect(tag.revealLabel).toBe(`${formatCentsExact(tag.effectiveCents)}${round.unitSuffix}`);
    expect(tag.breakdown).toContain(formatCentsExact(tag.effectiveCents));
  }
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles and formatting', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = getDifficultyConfig(level);
        expect(cfg).toEqual(DEAL_DIFFICULTY_CONFIGS[level]);
        expect(Number.isFinite(cfg.rounds) && cfg.rounds > 0).toBe(true);
        expect(Number.isFinite(cfg.budgetMs) && cfg.budgetMs > 0).toBe(true);
        expect(cfg.minSpreadCents).toBeGreaterThanOrEqual(MIN_SPREAD_CENTS);
        expect(cfg.maxSpreadCents).toBeGreaterThanOrEqual(cfg.minSpreadCents);

        const record = difficultyParamsRecord(level);
        expect(record.rounds).toBe(cfg.rounds);
        expect(record.budgetMs).toBe(cfg.budgetMs);
      }
    });

    it('formats exact and compact integer cents cleanly', () => {
      expect(formatCentsExact(6000)).toBe('$60.00');
      expect(formatCentsExact(450)).toBe('$4.50');
      expect(formatCentsExact(5)).toBe('$0.05');
      expect(formatCentsExact(-250)).toBe('-$2.50');
      expect(formatCentsCompact(6000)).toBe('$60');
      expect(formatCentsCompact(450)).toBe('$4.50');
      expect(formatCentsCompact(105)).toBe('$1.05');
    });

    it('keeps TUTORIAL_DEAL_ROUND exact and valid', () => {
      assertDealRoundInvariants(TUTORIAL_DEAL_ROUND);
      expect(TUTORIAL_DEAL_ROUND.winner).toBe('left');
      expect(TUTORIAL_DEAL_ROUND.savingsCents).toBe(300);
    });
  });

  describe('deterministic seeded generation & exact integer-cent invariants', () => {
    it('generates identical rounds for identical inputs and distinct rounds for different seeds', () => {
      for (const tier of CONCRETE_TIERS) {
        const a = generateDealRound({ seed: 'merchant-A', roundIndex: 0, tier });
        const b = generateDealRound({ seed: 'merchant-A', roundIndex: 0, tier });
        expect(a).toEqual(b);

        const seqA = Array.from({ length: 8 }, (_, idx) =>
          generateDealRound({ seed: 'merchant-A', roundIndex: idx, tier }).signature,
        );
        const seqB = Array.from({ length: 8 }, (_, idx) =>
          generateDealRound({ seed: 'merchant-B', roundIndex: idx, tier }).signature,
        );
        expect(seqA).not.toEqual(seqB);
      }
    });

    it('maintains exact cent math, >= 50c spread, and breakdown accuracy across all tiers & varieties', () => {
      const seenVarieties = new Set<string>();
      let sawStacked = false;
      let sawTipOrTax = false;

      for (const tier of CONCRETE_TIERS) {
        let prevSig: string | null = null;
        for (let r = 0; r < 30; r += 1) {
          const round = generateDealRound({
            seed: `audit-${tier}`,
            roundIndex: r,
            tier,
            previousSignature: prevSig,
          });
          assertDealRoundInvariants(round);
          expect(round.tier).toBe(tier);
          seenVarieties.add(round.variety);
          if (round.varietyLabel === 'STACKED DEAL') sawStacked = true;
          if (round.varietyLabel.includes('TIP') || round.varietyLabel.includes('TAX')) {
            sawTipOrTax = true;
          }
          prevSig = round.signature;
        }
      }

      expect(seenVarieties).toEqual(
        new Set(['discount-showdown', 'bundle-vs-single', 'cash-vs-percent']),
      );
      expect(sawStacked).toBe(true);
      expect(sawTipOrTax).toBe(true);
    });
  });

  describe('real adaptive tier scaling and dynamic challengeRating', () => {
    it('steps UP on consecutive correct streaks and steps DOWN on wrong/timeout', () => {
      // Starting at index 1 ('normal')
      expect(nextAdaptiveTierIndex(1, 'correct', 1)).toBe(1);
      expect(nextAdaptiveTierIndex(1, 'correct', 2)).toBe(2);
      expect(nextAdaptiveTierIndex(2, 'correct', 3)).toBe(2);
      expect(nextAdaptiveTierIndex(2, 'correct', 4)).toBe(3);
      // Clamped at top ('expert')
      expect(nextAdaptiveTierIndex(3, 'correct', 6)).toBe(3);

      // Wrong or timeout steps down immediately
      expect(nextAdaptiveTierIndex(2, 'wrong', 0)).toBe(1);
      expect(nextAdaptiveTierIndex(1, 'timeout', 0)).toBe(0);
      // Clamped at bottom ('easy')
      expect(nextAdaptiveTierIndex(0, 'wrong', 0)).toBe(0);
    });

    it('produces distinct dynamic challengeRatings in [0, 1] for high vs low adaptive runs', () => {
      const simulateAdaptive = (allCorrect: boolean) => {
        let tierIdx = 1;
        let streak = 0;
        const totalRounds = getDifficultyConfig('adaptive').rounds;
        for (let r = 0; r < totalRounds; r += 1) {
          streak = allCorrect ? streak + 1 : 0;
          tierIdx = nextAdaptiveTierIndex(tierIdx, allCorrect ? 'correct' : 'wrong', streak);
        }
        return {
          tierIdx,
          tier: ADAPTIVE_TIERS[tierIdx],
          challengeRating: adaptiveChallengeRatingForTierIndex(tierIdx),
        };
      };

      const high = simulateAdaptive(true);
      const low = simulateAdaptive(false);

      expect(high.tier).toBe('expert');
      expect(low.tier).toBe('easy');

      expect(high.challengeRating).toBeGreaterThan(0.5);
      expect(high.challengeRating).toBeLessThanOrEqual(1);
      expect(low.challengeRating).toBeGreaterThan(0);
      expect(low.challengeRating).toBeLessThan(0.5);
      expect(high.challengeRating).not.toBe(0.5);
      expect(low.challengeRating).not.toBe(0.5);
      expect(high.challengeRating).toBeGreaterThan(low.challengeRating);

      // Clamping safety on out-of-range indices.
      expect(adaptiveChallengeRatingForTierIndex(-3)).toBe(adaptiveChallengeRatingForTierIndex(0));
      expect(adaptiveChallengeRatingForTierIndex(99)).toBe(
        adaptiveChallengeRatingForTierIndex(ADAPTIVE_TIERS.length - 1),
      );
    });
  });

  describe('scoring and normalized performance bounds', () => {
    it('scores correct picks with speed + streak bonuses and awards 0 on misses', () => {
      expect(
        scoreDealRound({ correct: false, remainingMs: 9000, budgetMs: 10000, streakAfter: 0 }),
      ).toBe(0);

      const maxPoints = scoreDealRound({
        correct: true,
        remainingMs: 10000,
        budgetMs: 10000,
        streakAfter: 10,
      });
      expect(maxPoints).toBe(BASE_CORRECT_POINTS + MAX_SPEED_BONUS + MAX_STREAK_BONUS);

      const slowFirst = scoreDealRound({
        correct: true,
        remainingMs: 0,
        budgetMs: 10000,
        streakAfter: 1,
      });
      expect(slowFirst).toBe(BASE_CORRECT_POINTS);
    });

    it('keeps normalized performance strictly within [0, 1]', () => {
      const zeroRounds = computeNormalizedDealPerformance({
        roundsPlayed: 0,
        roundsCorrect: 0,
        timeouts: 0,
        score: 0,
        bestStreak: 0,
        totalSavedCents: 0,
        totalReactionMs: 0,
        totalSpeedRatioSum: 0,
      });
      const allMissed = computeNormalizedDealPerformance({
        roundsPlayed: 12,
        roundsCorrect: 0,
        timeouts: 4,
        score: 0,
        bestStreak: 0,
        totalSavedCents: 0,
        totalReactionMs: 60000,
        totalSpeedRatioSum: 0,
      });
      const perfectInstant = computeNormalizedDealPerformance({
        roundsPlayed: 12,
        roundsCorrect: 12,
        timeouts: 0,
        score: 2400,
        bestStreak: 12,
        totalSavedCents: 3000,
        totalReactionMs: 12000,
        totalSpeedRatioSum: 12,
      });
      const nanGuard = computeNormalizedDealPerformance({
        roundsPlayed: 10,
        roundsCorrect: 5,
        timeouts: 0,
        score: 500,
        bestStreak: 2,
        totalSavedCents: 500,
        totalReactionMs: 10000,
        totalSpeedRatioSum: Number.NaN,
      });

      for (const value of [zeroRounds, allMissed, perfectInstant, nanGuard]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }

      expect(zeroRounds).toBe(0);
      expect(allMissed).toBe(0);
      expect(perfectInstant).toBe(1);
      expect(nanGuard).toBe(0);
    });
  });
});
