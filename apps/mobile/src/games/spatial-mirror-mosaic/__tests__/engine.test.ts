import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  ROUND_CLEAR_BONUS,
  ROUND_FLAWLESS_BONUS,
  ROUND_SPEED_BONUS_MAX,
  TILE_BASE_POINTS,
  TILE_STREAK_CAP,
  TILE_STREAK_STEP_POINTS,
  adaptiveChallengeRatingForTier,
  cellKey,
  computeAccuracyPercent,
  computeNormalizedResult,
  createEmptyMetrics,
  generateMirrorPuzzle,
  getDifficultyConfig,
  isInteractiveCell,
  mirrorCoord,
  nextAdaptiveTier,
  scoreCorrectTile,
  scoreRoundClear,
  type MirrorPuzzle,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertPuzzleInvariants(puzzle: MirrorPuzzle) {
  expect(puzzle.rows % 2).toBe(0);
  expect(puzzle.cols % 2).toBe(0);
  expect(puzzle.referenceCells.length).toBeGreaterThan(0);
  expect(puzzle.targetCells.length).toBe(puzzle.referenceCells.length);
  expect(puzzle.referenceKeys.size).toBe(puzzle.referenceCells.length);
  expect(puzzle.targetKeys.size).toBe(puzzle.targetCells.length);
  expect(puzzle.timeLimitMs).toBeGreaterThan(0);

  let hasNearAxis = false;
  let hasOuter = false;

  for (let i = 0; i < puzzle.referenceCells.length; i += 1) {
    const ref = puzzle.referenceCells[i];
    const target = puzzle.targetCells[i];
    const refKey = cellKey(ref.row, ref.col);
    const targetKey = cellKey(target.row, target.col);

    // Strictly on opposing sides of the golden axis.
    expect(isInteractiveCell(ref.row, ref.col, puzzle.rows, puzzle.cols, puzzle.axis)).toBe(false);
    expect(isInteractiveCell(target.row, target.col, puzzle.rows, puzzle.cols, puzzle.axis)).toBe(
      true,
    );
    expect(puzzle.referenceKeys.has(targetKey)).toBe(false);
    expect(puzzle.targetKeys.has(refKey)).toBe(false);

    // Exact mathematical bilateral mirror reflection + involution.
    const expectedMirror = mirrorCoord(ref, puzzle.rows, puzzle.cols, puzzle.axis);
    expect(target).toEqual(expectedMirror);
    expect(mirrorCoord(target, puzzle.rows, puzzle.cols, puzzle.axis)).toEqual(ref);

    // Matching tile tones across the mirror.
    expect(puzzle.cellTones[refKey]).toBeDefined();
    expect(puzzle.cellTones[targetKey]).toBe(puzzle.cellTones[refKey]);

    if (puzzle.axis === 'vertical') {
      if (ref.col === puzzle.cols / 2 - 1) hasNearAxis = true;
      else hasOuter = true;
    } else {
      if (ref.row === puzzle.rows / 2 - 1) hasNearAxis = true;
      else hasOuter = true;
    }
  }

  // Every courtyard >= 4 along mirrored axis anchors both near-axis & outer-half depth.
  expect(hasNearAxis).toBe(true);
  expect(hasOuter).toBe(true);

  if (puzzle.twoTone) {
    const tones = new Set(puzzle.referenceCells.map((c) => puzzle.cellTones[cellKey(c.row, c.col)]));
    expect(tones.has('gold')).toBe(true);
    expect(tones.has('cobalt')).toBe(true);
  }
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles and bilateral geometry', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = getDifficultyConfig(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.totalRounds) && cfg.totalRounds > 0).toBe(true);
        expect(Number.isFinite(cfg.baseTimeLimitMs) && cfg.baseTimeLimitMs > 0).toBe(true);
        expect(cfg.rewardHint.length).toBeGreaterThan(0);
      }
    });

    it('computes exact vertical and horizontal mirror coordinates as involutions', () => {
      expect(mirrorCoord({ row: 0, col: 0 }, 4, 4, 'vertical')).toEqual({ row: 0, col: 3 });
      expect(mirrorCoord({ row: 2, col: 1 }, 4, 6, 'vertical')).toEqual({ row: 2, col: 4 });
      expect(mirrorCoord({ row: 0, col: 5 }, 6, 6, 'horizontal')).toEqual({ row: 5, col: 5 });
      expect(mirrorCoord({ row: 2, col: 1 }, 6, 4, 'horizontal')).toEqual({ row: 3, col: 1 });

      for (const [rows, cols] of [
        [4, 4],
        [4, 6],
        [6, 4],
        [6, 6],
      ] as const) {
        for (const axis of ['vertical', 'horizontal'] as const) {
          for (let r = 0; r < rows; r += 1) {
            for (let c = 0; c < cols; c += 1) {
              const reflected = mirrorCoord({ row: r, col: c }, rows, cols, axis);
              expect(mirrorCoord(reflected, rows, cols, axis)).toEqual({ row: r, col: c });
            }
          }
        }
      }
    });
  });

  describe('deterministic seeded generation and symmetry invariants', () => {
    it('generates identical puzzles for the same seed and distinct patterns for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const a = generateMirrorPuzzle('citadel-seed-1', level, 2, 2);
        const b = generateMirrorPuzzle('citadel-seed-1', level, 2, 2);
        expect(a).toEqual(b);

        const seqA = Array.from({ length: 6 }, (_, r) =>
          [...generateMirrorPuzzle('citadel-seed-1', level, r, 2).referenceKeys].join(';'),
        );
        const seqB = Array.from({ length: 6 }, (_, r) =>
          [...generateMirrorPuzzle('citadel-seed-2', level, r, 2).referenceKeys].join(';'),
        );
        expect(seqA).not.toEqual(seqB);
      }
    });

    it('satisfies exact bilateral mirror invariants across every round of all 5 difficulties', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = getDifficultyConfig(level);
        for (let r = 0; r < cfg.totalRounds; r += 1) {
          const tier = level === 'adaptive' ? r % 5 : 0;
          const puzzle = generateMirrorPuzzle(`inv-${level}`, level, r, tier);
          assertPuzzleInvariants(puzzle);
        }
      }
    });
  });

  describe('real adaptive scaling, dynamic challengeRating, and no progressionFloor trap', () => {
    it('steps UP on fast flawless clears, holds on slow/flawed clears, and steps DOWN on failures', () => {
      expect(nextAdaptiveTier(0, true, true, 0.5)).toBe(1);
      expect(nextAdaptiveTier(3, true, true, 0.35)).toBe(4);
      expect(nextAdaptiveTier(4, true, true, 0.8)).toBe(4);

      // Slow or non-flawless clear holds steady.
      expect(nextAdaptiveTier(2, true, false, 0.7)).toBe(2);
      expect(nextAdaptiveTier(2, true, true, 0.34)).toBe(2);

      // Failed / timed-out round steps down.
      expect(nextAdaptiveTier(3, false, false, 0)).toBe(2);
      expect(nextAdaptiveTier(0, false, false, 0)).toBe(0);
    });

    it('never forces failing adaptive players onto 6x6 courtyards even on late rounds', () => {
      for (let r = 0; r < 10; r += 1) {
        const tier0 = generateMirrorPuzzle('struggling-player', 'adaptive', r, 0);
        expect(tier0.rows).toBe(4);
        expect(tier0.cols).toBe(4);
        expect(tier0.tier).toBe(0);
        expect(tier0.courtyardLabel).toBe('4×4 Courtyard');
        assertPuzzleInvariants(tier0);

        const tier1 = generateMirrorPuzzle('steady-player', 'adaptive', r, 1);
        expect(tier1.rows).toBe(4);
        expect(tier1.cols).toBe(4);
        expect(tier1.tier).toBe(1);
        assertPuzzleInvariants(tier1);
      }

      // High-performing adaptive players DO unlock 6x6 Citadel at tiers 3 & 4.
      const tier3 = generateMirrorPuzzle('strong-player', 'adaptive', 4, 3);
      expect(tier3.rows).toBe(6);
      expect(tier3.cols).toBe(6);
      expect(tier3.courtyardLabel).toBe('6×6 Citadel');
      expect(tier3.twoTone).toBe(false);
      assertPuzzleInvariants(tier3);

      const tier4 = generateMirrorPuzzle('master-player', 'adaptive', 5, 4);
      expect(tier4.rows).toBe(6);
      expect(tier4.cols).toBe(6);
      expect(tier4.courtyardLabel).toBe('6×6 Citadel');
      expect(tier4.twoTone).toBe(true);
      assertPuzzleInvariants(tier4);
    });

    it('reflects settled adaptive tier dynamically in challengeRating [0, 1] (never hardcoded 0.5)', () => {
      let highTier = 0;
      let lowTier = 2;
      for (let r = 0; r < 6; r += 1) {
        highTier = nextAdaptiveTier(highTier, true, true, 0.7);
        lowTier = nextAdaptiveTier(lowTier, false, false, 0);
      }

      const highRating = adaptiveChallengeRatingForTier(highTier);
      const lowRating = adaptiveChallengeRatingForTier(lowTier);

      expect(highTier).toBe(4);
      expect(lowTier).toBe(0);
      expect(highRating).toBe(1);
      expect(lowRating).toBe(0.2);
      expect(highRating).not.toBe(0.5);
      expect(lowRating).not.toBe(0.5);
      expect(highRating).toBeGreaterThan(lowRating);

      // Out-of-range clamping.
      expect(adaptiveChallengeRatingForTier(-10)).toBe(0.2);
      expect(adaptiveChallengeRatingForTier(10)).toBe(1);
    });
  });

  describe('scoring and normalizedResult bounds', () => {
    it('computes tile streak scores, round clear bonuses, and accuracy percentage', () => {
      expect(scoreCorrectTile(1)).toBe(TILE_BASE_POINTS);
      expect(scoreCorrectTile(3)).toBe(TILE_BASE_POINTS + 2 * TILE_STREAK_STEP_POINTS);
      expect(scoreCorrectTile(20)).toBe(
        TILE_BASE_POINTS + TILE_STREAK_CAP * TILE_STREAK_STEP_POINTS,
      );

      expect(scoreRoundClear(10_000, 10_000, true)).toBe(
        ROUND_CLEAR_BONUS + ROUND_SPEED_BONUS_MAX + ROUND_FLAWLESS_BONUS,
      );
      expect(scoreRoundClear(0, 10_000, false)).toBe(ROUND_CLEAR_BONUS);

      expect(computeAccuracyPercent(0, 0)).toBe(0);
      expect(computeAccuracyPercent(3, 1)).toBe(75);
    });

    it('keeps normalizedResult strictly within [0, 1]', () => {
      const empty = computeNormalizedResult(createEmptyMetrics(10));
      const zeroRounds = computeNormalizedResult(createEmptyMetrics(0));
      const perfect = computeNormalizedResult({
        ...createEmptyMetrics(10),
        roundsCleared: 10,
        flawlessRounds: 10,
        correctTaps: 45,
        wrongTaps: 0,
        remainingRatioSum: 10,
      });
      const failed = computeNormalizedResult({
        ...createEmptyMetrics(10),
        roundsCleared: 0,
        correctTaps: 0,
        wrongTaps: 8,
      });
      const nanGuard = computeNormalizedResult({
        ...createEmptyMetrics(10),
        roundsCleared: 5,
        correctTaps: 10,
        wrongTaps: 2,
        remainingRatioSum: Number.NaN,
      });

      for (const value of [empty, zeroRounds, perfect, failed, nanGuard]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }

      expect(empty).toBe(0);
      expect(zeroRounds).toBe(0);
      expect(failed).toBe(0);
      expect(perfect).toBe(1);
      expect(nanGuard).toBe(0);
    });
  });
});
