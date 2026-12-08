// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import { createRng } from '@/sdk';
import type { DifficultyLevel } from '@/sdk';

import {
  buildDecoyValues,
  generateRound,
  generateSessionRounds,
  validateRound,
} from '../generator';
import { quickCompareParamsForLevel } from '../difficulty';
import type { QuickCompareDifficultyParams, QuickCompareRound } from '../types';

const LEVELS: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert', 'adaptive'];

function sumOf(round: QuickCompareRound, side: 'left' | 'right'): number {
  return round[side].numbers.reduce((a, b) => a + b, 0);
}

/** The canonical correct direct-tap label of a round (mirrors the generator rule). */
function correctAnswerOf(round: QuickCompareRound): string {
  const leftVal = sumOf(round, 'left');
  const rightVal = sumOf(round, 'right');
  if (leftVal === rightVal) {
    return '=';
  }
  return leftVal > rightVal ? 'Left' : 'Right';
}

describe('generateRound', () => {
  it('produces a valid, unambiguous round for every level over many seeds', () => {
    for (const level of LEVELS) {
      const params = quickCompareParamsForLevel(level);
      for (let seed = 0; seed < 200; seed += 1) {
        const round = generateRound(createRng(String(seed)), 0, params);
        const validation = validateRound(round);
        // @jest/globals' typed expect takes a single argument; keep the
        // level/seed context via an explicit failure instead.
        if (!validation.ok) {
          throw new Error(`level=${level} seed=${seed}: ${validation.reason}`);
        }
        expect(validation.ok).toBe(true);
      }
    }
  });

  it('keeps exactly one correct option among distinct labels (v2 numeric options)', () => {
    const params = quickCompareParamsForLevel('normal');
    for (let seed = 0; seed < 100; seed += 1) {
      const round = generateRound(createRng(`labels-${seed}`), seed % 8, params);
      const unique = new Set(round.optionLabels);
      expect(unique.size).toBe(round.optionLabels.length);
      const expected = correctAnswerOf(round);
      const matches = round.optionLabels.filter((l) => l === expected);
      expect(matches).toHaveLength(1);
      expect(round.optionLabels.indexOf(expected)).toBe(round.correctIndex);
    }
  });

  it('enforces the fairness invariant per prompt type', () => {
    const normal = quickCompareParamsForLevel('normal');
    for (let seed = 0; seed < 100; seed += 1) {
      const round = generateRound(createRng(`inv-${seed}`), seed, normal);
      if (round.promptType === 'same-different') {
        expect(round.hasTieOption).toBe(true);
        expect(round.optionLabels).toEqual(['Left', 'Right', '=']);
        const same = round.left.numbers[0] === round.right.numbers[0];
        expect(round.correctIndex === 2).toBe(same);
      } else if (round.promptType === 'magnitude') {
        expect(round.hasTieOption).toBe(false);
        expect(round.optionLabels).toEqual(['Left', 'Right']);
        expect(round.left.numbers[0]).not.toBe(round.right.numbers[0]);
      } else {
        expect(round.hasTieOption).toBe(false);
        expect(round.optionLabels).toEqual(['Left', 'Right']);
        expect(sumOf(round, 'left')).not.toBe(sumOf(round, 'right'));
      }
    }
  });

  it('stays within the configured magnitude', () => {
    const easy = quickCompareParamsForLevel('easy');
    const round = generateRound(createRng('mag'), 0, easy);
    const max = Math.max(...round.left.numbers, ...round.right.numbers);
    expect(max).toBeLessThanOrEqual(easy.maxValue);
  });
});

describe('direct-tap split-card options & boundary-tie repair', () => {
  it('gives tie-capable rounds Left/Right/= and strict rounds Left/Right', () => {
    for (const level of LEVELS) {
      const params = quickCompareParamsForLevel(level);
      for (let seed = 0; seed < 60; seed += 1) {
        const round = generateRound(createRng(`duel-${seed}`), seed % 6, params);
        if (round.promptType === 'same-different') {
          expect(round.hasTieOption).toBe(true);
          expect(round.optionLabels).toEqual(['Left', 'Right', '=']);
        } else {
          expect(round.hasTieOption).toBe(false);
          expect(round.optionLabels).toEqual(['Left', 'Right']);
        }
      }
    }
  });

  it('repairs sum-compare ties even at tight upper/lower boundaries (maxValue=2)', () => {
    const tightParams: QuickCompareDifficultyParams = {
      rounds: 10,
      windowMs: 2000,
      promptTypes: ['sum-compare'],
      maxValue: 2,
      optionCount: 2,
      spreadPct: 15,
    };
    for (let seed = 0; seed < 200; seed += 1) {
      const round = generateRound(createRng(`tie-repair-${seed}`), seed, tightParams);
      expect(sumOf(round, 'left')).not.toBe(sumOf(round, 'right'));
      expect(validateRound(round).ok).toBe(true);
    }
  });

  it('orders raw decoys closest-first and never repeats or hits the answer', () => {
    const samples: [number, number][] = [
      [50, 40],
      [7, 3],
      [2, 3],
      [99, 98],
      [1, 2],
    ];
    for (const [correct, otherShown] of samples) {
      const decoys = buildDecoyValues(correct, otherShown, 3);
      expect(decoys).toHaveLength(3);
      expect(new Set(decoys).size).toBe(3);
      for (const d of decoys) {
        expect(d).not.toBe(correct);
        expect(d).toBeGreaterThanOrEqual(1);
      }
      // The other shown operand is always the first (most plausible) decoy.
      expect(decoys[0]).toBe(otherShown);
    }
  });
});

describe('proximity pressure (spreadPct)', () => {
  it('configures a strictly shrinking gap budget across tiers', () => {
    const spreads = ['easy', 'normal', 'hard', 'expert'].map(
      (l) => quickCompareParamsForLevel(l as DifficultyLevel).spreadPct,
    );
    expect(spreads).toEqual([60, 40, 25, 15]);
  });

  it('bounds generated magnitude gaps by the configured spread', () => {
    for (const level of ['normal', 'hard', 'expert'] as const) {
      const params = quickCompareParamsForLevel(level);
      const spreadPct = params.spreadPct ?? 100;
      let checked = 0;
      for (let seed = 0; seed < 150 && checked < 50; seed += 1) {
        const round = generateRound(createRng(`gap-${seed}`), seed % 6, params);
        if (round.promptType !== 'magnitude') {
          continue;
        }
        const a = round.left.numbers[0];
        const b = round.right.numbers[0];
        const bigger = Math.max(a, b);
        // The draw stays inside the spread window after clamping to
        // [1, maxValue]; rounding at the window edges can overshoot by <1%.
        const tolerance = Math.ceil((spreadPct / 100) * bigger) + 1;
        expect(Math.abs(a - b)).toBeLessThanOrEqual(tolerance);
        checked += 1;
      }
      expect(checked).toBeGreaterThan(0);
    }
  });

  it('bounds generated sum-compare gaps by the configured spread', () => {
    for (const level of ['normal', 'hard', 'expert'] as const) {
      const params = quickCompareParamsForLevel(level);
      const spreadPct = params.spreadPct ?? 100;
      let checked = 0;
      for (let seed = 0; seed < 150 && checked < 30; seed += 1) {
        const round = generateRound(createRng(`gapsum-${seed}`), seed % 6, params);
        if (round.promptType !== 'sum-compare') {
          continue;
        }
        const sl = sumOf(round, 'left');
        const sr = sumOf(round, 'right');
        const tolerance = Math.ceil((spreadPct / 100) * Math.max(sl, sr)) + 1;
        expect(Math.abs(sl - sr)).toBeLessThanOrEqual(tolerance);
        checked += 1;
      }
      expect(checked).toBeGreaterThan(0);
    }
  });
});

describe('generateSessionRounds', () => {
  it('is deterministic for a fixed seed', () => {
    const params = quickCompareParamsForLevel('normal');
    const a = generateSessionRounds(createRng('session'), params, params.rounds);
    const b = generateSessionRounds(createRng('session'), params, params.rounds);
    expect(a).toEqual(b);
    expect(a).toHaveLength(params.rounds);
    for (const round of a) {
      expect(validateRound(round).ok).toBe(true);
    }
  });

  it('produces varied prompt types when several are allowed', () => {
    const normal = quickCompareParamsForLevel('normal');
    const rounds = generateSessionRounds(createRng('variety'), normal, 40);
    const types = new Set(rounds.map((r) => r.promptType));
    expect(types.size).toBeGreaterThan(1);
  });
});

describe('validateRound', () => {
  it('flags a duplicated option label', () => {
    const params: QuickCompareDifficultyParams = quickCompareParamsForLevel('normal');
    const round = generateRound(createRng('dup'), 0, params);
    const broken = { ...round, optionLabels: [round.optionLabels[0], round.optionLabels[0]] };
    expect(validateRound(broken).ok).toBe(false);
  });

  it('flags a mis-pointed correctIndex', () => {
    const params = quickCompareParamsForLevel('normal');
    const round = generateRound(createRng('mis'), 0, params);
    const broken = { ...round, correctIndex: (round.correctIndex + 1) % round.optionLabels.length };
    expect(validateRound(broken).ok).toBe(false);
  });
});
