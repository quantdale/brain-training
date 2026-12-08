// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import { createRng } from '@/sdk';

import {
  CANDIDATE_COUNT,
  MAX_GENERATE_ATTEMPTS,
  cardAlphabet,
  generateRound,
  isDiscoveryBlock,
  pickInitialRule,
  pickNextRule,
  planDiscoveryBlocks,
  validateRound,
} from '../generator';
import { FLEXIBILITY_DIFFICULTY_PARAMS } from '../difficulty';
import type { FlexibilityDifficultyParams, GeneratedRound, RuleId } from '../types';
import { activeRulesFor, matchesUnder } from '../types';

/** Full session: consecutive rounds with 3–4 dim rule shifts and target avoidance. */
function fullSession(
  seed: string,
  params: FlexibilityDifficultyParams,
): GeneratedRound[] {
  const rng = createRng(seed);
  let rule = pickInitialRule(rng, params.numDimensions);
  let lastBlock = 0;
  const rounds: GeneratedRound[] = [];
  let prevTarget = null;
  for (let roundIndex = 0; roundIndex < params.rounds; roundIndex += 1) {
    const block = Math.floor(roundIndex / params.switchEvery);
    if (block !== lastBlock) {
      rule = pickNextRule(rng, block, rule, params.numDimensions);
      lastBlock = block;
    }
    const round = generateRound({
      rng,
      roundIndex,
      rule,
      numShapes: params.numShapes,
      numColors: params.numColors,
      numCounts: params.numCounts,
      numFills: params.numFills,
      numDimensions: params.numDimensions,
      prevTarget,
    });
    rounds.push(round);
    prevTarget = round.target;
  }
  return rounds;
}

describe('generateRound', () => {
  it('is deterministic: same seed reproduces the same full session', () => {
    expect(fullSession('seed-42', FLEXIBILITY_DIFFICULTY_PARAMS.normal)).toEqual(
      fullSession('seed-42', FLEXIBILITY_DIFFICULTY_PARAMS.normal),
    );
  });

  it('produces different sessions for different seeds', () => {
    const a = fullSession('seed-a', FLEXIBILITY_DIFFICULTY_PARAMS.normal);
    const b = fullSession('seed-b', FLEXIBILITY_DIFFICULTY_PARAMS.normal);
    expect(a[0]).not.toEqual(b[0]);
    expect(a).not.toEqual(b);
  });

  it('draws exactly four distinct candidates and locates the correct one', () => {
    const rng = createRng('layout-check');
    const round = generateRound({
      rng,
      roundIndex: 0,
      rule: 'color',
      numShapes: 3,
      numColors: 3,
      prevTarget: null,
    });
    expect(round.candidates).toHaveLength(CANDIDATE_COUNT);
    expect(
      new Set(round.candidates.map((card) => `${card.shape}:${card.color}:${card.count}:${card.fill}`)).size,
    ).toBe(4);
    expect(round.correctIndex).toBeGreaterThanOrEqual(0);
    expect(round.correctIndex).toBeLessThan(4);
  });

  it('never places the target card among the candidates', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const sessions = fullSession(String(seed), FLEXIBILITY_DIFFICULTY_PARAMS.easy);
      for (const round of sessions) {
        for (const card of round.candidates) {
          expect(card).not.toEqual(round.target);
        }
      }
    }
  });

  it('avoids reusing the previous round target for many seeds', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const sessions = fullSession(String(seed), FLEXIBILITY_DIFFICULTY_PARAMS.easy);
      for (let round = 1; round < sessions.length; round += 1) {
        expect(sessions[round].target).not.toEqual(sessions[round - 1].target);
      }
    }
  });

  it('validates round invariants across many seeds and difficulty combos', () => {
    const paramSets = Object.values(FLEXIBILITY_DIFFICULTY_PARAMS);
    for (const params of paramSets) {
      for (let seed = 1; seed <= 50; seed += 1) {
        const sessions = fullSession(String(seed), params);
        for (const round of sessions) {
          expect(
            validateRound(
              round,
              params.numShapes,
              params.numColors,
              params.numCounts,
              params.numFills,
              params.numDimensions,
            ),
          ).toEqual([]);
        }
      }
    }
  });

  it('makes the rule switch meaningful: the correct card disagrees across all inactive rules', () => {
    const params = FLEXIBILITY_DIFFICULTY_PARAMS.hard;
    const activeRules = activeRulesFor(params.numDimensions);
    for (let seed = 1; seed <= 40; seed += 1) {
      const sessions = fullSession(String(seed), params);
      for (const round of sessions) {
        const correct = round.candidates[round.correctIndex];
        expect(matchesUnder(round.rule, correct, round.target)).toBe(true);
        for (const inactive of activeRules.filter((r) => r !== round.rule)) {
          expect(matchesUnder(inactive, correct, round.target)).toBe(false);
        }
        for (let i = 0; i < round.candidates.length; i += 1) {
          if (i !== round.correctIndex) {
            expect(matchesUnder(round.rule, round.candidates[i], round.target)).toBe(false);
          }
        }
      }
    }
  });

  it('works on the 4-dimension alphabet (color × shape × count × fill)', () => {
    const rng = createRng('alphabet-4d');
    const round = generateRound({
      rng,
      roundIndex: 0,
      rule: 'fill',
      numShapes: 4,
      numColors: 4,
      numCounts: 4,
      numFills: 3,
      numDimensions: 4,
      prevTarget: null,
    });
    expect(round.candidates).toHaveLength(4);
    expect(cardAlphabet(4, 4, 4, 3)).toHaveLength(192);
    expect(validateRound(round, 4, 4, 4, 3, 4)).toEqual([]);
  });

  it('is bounded: generation always terminates deterministically', () => {
    const rng = createRng('budget');
    const prevTarget = { shape: 'circle' as const, color: 'red' as const, count: 1 as const, fill: 'solid' as const };
    const round = generateRound({
      rng,
      roundIndex: 1,
      rule: 'color',
      numShapes: 3,
      numColors: 3,
      prevTarget,
    });
    expect(round.candidates).toHaveLength(4);
    expect(MAX_GENERATE_ATTEMPTS).toBeGreaterThan(0);
  });
});

describe('pickInitialRule & pickNextRule', () => {
  it('is deterministic and picks across 3–4 active dimensions (no 2-rule giveaway)', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const rule3 = pickInitialRule(createRng(String(seed)), 3);
      expect(['color', 'shape', 'count'] as RuleId[]).toContain(rule3);
      const rule4 = pickInitialRule(createRng(String(seed)), 4);
      expect(['color', 'shape', 'count', 'fill'] as RuleId[]).toContain(rule4);
    }
    expect(pickInitialRule(createRng('s'), 4)).toBe(pickInitialRule(createRng('s'), 4));

    // After switching away from 'color' with 4 dims, multiple next rules occur across seeds.
    const nextRules = new Set(
      Array.from({ length: 30 }, (_, i) => pickNextRule(createRng(`n${i}`), 1, 'color', 4)),
    );
    expect(nextRules.has('color')).toBe(false);
    expect(nextRules.size).toBeGreaterThan(1);
  });

  it('produces variety across seeds', () => {
    const rules = new Set(Array.from({ length: 24 }, (_, i) => pickInitialRule(createRng(`v${i}`))));
    expect(rules.size).toBeGreaterThan(1);
  });
});

describe('planDiscoveryBlocks (block-type plan)', () => {
  it('is deterministic: same seed → same cued/discovery pattern', () => {
    expect(planDiscoveryBlocks('disc-det', 4, 0.5)).toEqual(planDiscoveryBlocks('disc-det', 4, 0.5));
    expect(planDiscoveryBlocks('disc-a', 6, 0.34)).not.toEqual(planDiscoveryBlocks('disc-b', 6, 0.34));
  });

  it('always cues block 0 (the anchor rule is explicitly taught)', () => {
    for (let s = 0; s < 20; s += 1) {
      expect(isDiscoveryBlock(`anchor-${s}`, 0, 0.9)).toBe(false);
      expect(planDiscoveryBlocks(`anchor-${s}`, 4, 0.9)[0]).toBe(false);
      // Negative/absent indices are never discovery either.
      expect(isDiscoveryBlock(`anchor-${s}`, -1, 0.9)).toBe(false);
    }
  });

  it('plans no discovery blocks when the rate is 0 (easy contract)', () => {
    for (let s = 0; s < 10; s += 1) {
      const plan = planDiscoveryBlocks(`cued-only-${s}`, 4, 0);
      expect(plan.every((flag) => !flag)).toBe(true);
    }
  });

  it('guarantees at least one discovery stretch when the rate admits them', () => {
    // The forced fallback keeps QA scenarios reproducible: a tier that promises
    // inference stretches must always exercise at least one.
    for (const rate of [0.05, 0.34]) {
      for (let s = 0; s < 30; s += 1) {
        const plan = planDiscoveryBlocks(`guarantee-${rate}-${s}`, 3, rate);
        expect(plan.slice(1).some((flag) => flag)).toBe(true);
      }
    }
  });

  it('weights hard/expert discovery heavier than normal across seeds', () => {
    const countDiscovery = (seed: string, rate: number) =>
      planDiscoveryBlocks(seed, 8, rate).filter((flag) => flag).length;
    let normalTotal = 0;
    let expertTotal = 0;
    for (let s = 0; s < 12; s += 1) {
      const seed = `weight-${s}`;
      normalTotal += countDiscovery(seed, 0.34); // normal tier rate
      expertTotal += countDiscovery(seed, 0.66); // expert tier rate
    }
    expect(expertTotal).toBeGreaterThan(normalTotal);
  });

  it('keeps round content independent of the block-type plan', () => {
    // Discovery affects only presentation (banner/notice masking): the seeded
    // card stream must be identical regardless of the planned block types.
    const rngA = createRng('content-stability');
    const rngB = createRng('content-stability');
    expect(isDiscoveryBlock('any-plan', 1, 0.9)).toBeDefined();
    const roundA = generateRound({ rng: rngA, roundIndex: 2, rule: 'shape', numShapes: 3, numColors: 3, prevTarget: null });
    const roundB = generateRound({ rng: rngB, roundIndex: 2, rule: 'shape', numShapes: 3, numColors: 3, prevTarget: null });
    expect(roundB).toEqual(roundA);
  });
});

describe('validateRound', () => {
  it('flags a distractor that matches the active rule', () => {
    const rng = createRng('v-check');
    const round = generateRound({
      rng,
      roundIndex: 0,
      rule: 'color',
      numShapes: 3,
      numColors: 3,
      prevTarget: null,
    });
    const target = round.target;
    const distractorIndex = (round.correctIndex + 1) % round.candidates.length;
    const violating = round.candidates.map((card, i) =>
      i === distractorIndex ? { ...card, color: target.color } : card,
    );
    const violations = validateRound(
      { ...round, candidates: violating },
      3,
      3,
    );
    expect(violations.some((v) => v.includes('matches under the active rule'))).toBe(true);
  });

  it('flags a correct card that also matches under the other rule', () => {
    const rng = createRng('v-check2');
    const round = generateRound({
      rng,
      roundIndex: 0,
      rule: 'color',
      numShapes: 3,
      numColors: 3,
      prevTarget: null,
    });
    // Make the correct card identical to the target: matches under both rules.
    const candidates = round.candidates.map((card, i) =>
      i === round.correctIndex ? { ...round.target } : card,
    );
    const violations = validateRound({ ...round, candidates }, 3, 3);
    expect(violations.some((v) => v.includes('also matches under'))).toBe(true);
    expect(violations.some((v) => v.includes('target card appears'))).toBe(true);
  });
});
