// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import { createRng } from '@/sdk';

import { gridSizeFor, VISUAL_SEARCH_DIFFICULTY_PARAMS } from '../difficulty';
import {
  DEVIATION_VARIANTS,
  MAX_TARGET_ATTEMPTS,
  anomalySubtletyFor,
  generateAnomalyRound,
  generateConjunctionRound,
  generateRoundTarget,
  generateSessionTargets,
  isColorOnlyDeviation,
  isNearDuplicateTarget,
  isValidLayout,
  roundModeFor,
  targetDistance,
} from '../generator';
import { ANOMALY_PALETTE_DARK, ANOMALY_PALETTE_LIGHT } from '../anomaly';
import { contrastRatio } from '@/theme/contrast';
import type { VisualSearchDifficultyParams } from '../types';

function fullSession(
  seed: string,
  params: VisualSearchDifficultyParams = VISUAL_SEARCH_DIFFICULTY_PARAMS.normal,
): number[] {
  return generateSessionTargets(seed, params);
}

describe('generateSessionTargets / generateRoundTarget', () => {
  it('is deterministic: same seed reproduces the same full session', () => {
    expect(fullSession('seed-42')).toEqual(fullSession('seed-42'));
  });

  it('produces different sessions for different seeds', () => {
    const a = fullSession('seed-a');
    const b = fullSession('seed-b');
    expect(a).not.toEqual(b);
  });

  it('yields exactly one valid target per round (in range, on the round grid)', () => {
    const params = VISUAL_SEARCH_DIFFICULTY_PARAMS.normal;
    const targets = fullSession('layout-check', params);
    expect(targets).toHaveLength(params.rounds);
    for (let round = 0; round < targets.length; round += 1) {
      const gridSize = gridSizeFor(params, round);
      // One target, distinct from every distractor: a valid index on the grid.
      expect(isValidLayout(gridSize, targets[round])).toBe(true);
      expect(targets[round]).toBeGreaterThanOrEqual(0);
      expect(targets[round]).toBeLessThan(gridSize);
    }
  });

  it('avoids near-duplicate layouts (same odd-tile index) between consecutive rounds', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const targets = fullSession(String(seed));
      for (let round = 1; round < targets.length; round += 1) {
        expect(targetDistance(targets[round], targets[round - 1])).toBe(1);
        expect(isNearDuplicateTarget(targets[round], targets[round - 1])).toBe(false);
      }
    }
  });

  it('works on the 25-tile grid', () => {
    const params = VISUAL_SEARCH_DIFFICULTY_PARAMS.expert;
    const targets = fullSession('grid-25', params);
    for (let round = 0; round < targets.length; round += 1) {
      expect(targets[round]).toBeLessThan(gridSizeFor(params, round));
    }
  });

  it('is bounded: generation always terminates deterministically', () => {
    // Even with an adversarial previous target, generation stays in budget.
    const rng = createRng('budget');
    const target = generateRoundTarget({
      rng,
      roundIndex: 1,
      gridSize: 4,
      prevTargetIndex: 0,
    });
    expect(isValidLayout(4, target)).toBe(true);
    expect(MAX_TARGET_ATTEMPTS).toBeGreaterThan(0);
  });

  it('rejects a non-positive grid size', () => {
    const rng = createRng('bad-grid');
    expect(() =>
      generateRoundTarget({ rng, roundIndex: 0, gridSize: 0, prevTargetIndex: null }),
    ).toThrow(RangeError);
  });
});

describe('targetDistance / isNearDuplicateTarget / isValidLayout', () => {
  it('treats a null previous target as distinct', () => {
    expect(targetDistance(2, null)).toBe(1);
    expect(isNearDuplicateTarget(2, null)).toBe(false);
  });

  it('flags only the identical odd-tile position as a near-duplicate', () => {
    expect(targetDistance(2, 2)).toBe(0);
    expect(targetDistance(2, 3)).toBe(1);
    expect(isNearDuplicateTarget(2, 2)).toBe(true);
    expect(isNearDuplicateTarget(2, 3)).toBe(false);
  });

  it('validates layouts: exactly one target, distinct from distractors', () => {
    expect(isValidLayout(9, 4)).toBe(true);
    expect(isValidLayout(9, 0)).toBe(true);
    expect(isValidLayout(9, 8)).toBe(true);
    expect(isValidLayout(9, 9)).toBe(false);
    expect(isValidLayout(9, -1)).toBe(false);
    expect(isValidLayout(0, 0)).toBe(false);
    expect(isValidLayout(4.5, 1)).toBe(false);
    expect(isValidLayout(4, 1.5)).toBe(false);
  });
});

describe('generateConjunctionRound (Treisman conjunction search)', () => {
  it('places exactly one unique target amidst same-shape and same-tone conjunction distractors', () => {
    const rng = createRng('conjunction-check');
    for (let r = 0; r < 40; r += 1) {
      const gridSize = r % 2 === 0 ? 4 : 16;
      const round = generateConjunctionRound({ rng, roundIndex: r, gridSize, prevTargetIndex: null });
      expect(round.items).toHaveLength(gridSize);
      expect(round.items[round.targetIndex]).toEqual(round.target);

      const exactMatches = round.items.filter(
        (item) => item.shape === round.target.shape && item.tone === round.target.tone,
      );
      expect(exactMatches).toHaveLength(1);

      const distractors = round.items.filter((_, idx) => idx !== round.targetIndex);
      const sameShapeDiffTone = distractors.filter(
        (d) => d.shape === round.target.shape && d.tone !== round.target.tone,
      );
      const diffShapeSameTone = distractors.filter(
        (d) => d.shape !== round.target.shape && d.tone === round.target.tone,
      );
      // Both partial-match classes must be present so neither feature pops out in O(1).
      expect(sameShapeDiffTone.length).toBeGreaterThanOrEqual(1);
      expect(diffShapeSameTone.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('64-variant Structural Anomaly mode (merged from Odd One Out)', () => {
  it('ships 64 distinct structural variants (16 per subtlety tier) with zero color-only pairs', () => {
    expect(DEVIATION_VARIANTS).toHaveLength(4);
    const keys = new Set<string>();
    for (const tier of DEVIATION_VARIANTS) {
      expect(tier).toHaveLength(16);
      for (const spec of tier) {
        expect(isColorOnlyDeviation(spec)).toBe(false);
        expect(spec.majority.palette).toBe(spec.odd.palette);
        keys.add(spec.key);
      }
    }
    expect(keys.size).toBe(64);
  });

  it('maintains >= 4.5:1 contrast for every palette hex in both Light and Dark modes', () => {
    for (const hex of Object.values(ANOMALY_PALETTE_LIGHT)) {
      if (hex !== null) {
        expect(contrastRatio(hex, '#FFFDF9')).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(hex, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const hex of Object.values(ANOMALY_PALETTE_DARK)) {
      if (hex !== null) {
        expect(contrastRatio(hex, '#111827')).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(hex, '#1E2430')).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('activates anomaly rounds on higher/adaptive rounds deterministically', () => {
    expect(roundModeFor('easy', 5)).toBe('conjunction');
    expect(roundModeFor('normal', 0)).toBe('conjunction');
    expect(roundModeFor('normal', 7)).toBe('anomaly');
    expect(roundModeFor('hard', 1)).toBe('anomaly');
    expect(roundModeFor('expert', 3)).toBe('anomaly');
    expect(roundModeFor('adaptive', 2)).toBe('anomaly');

    const rng = createRng('anomaly-seed');
    const a = generateAnomalyRound({
      rng,
      roundIndex: 3,
      gridSize: 16,
      prevTargetIndex: 2,
      subtlety: anomalySubtletyFor('hard', 3, 14),
      prevDeviationKey: null,
    });
    const b = generateAnomalyRound({
      rng: createRng('anomaly-seed'),
      roundIndex: 3,
      gridSize: 16,
      prevTargetIndex: 2,
      subtlety: anomalySubtletyFor('hard', 3, 14),
      prevDeviationKey: null,
    });
    expect(a).toEqual(b);
    expect(isValidLayout(16, a.targetIndex)).toBe(true);
  });
});
