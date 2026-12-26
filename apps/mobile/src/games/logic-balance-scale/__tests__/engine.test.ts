import { describe, expect, it } from '@jest/globals';

import {
  BALANCE_ADAPTIVE_LEVELS,
  BALANCE_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GEM_KINDS,
  GENERATOR_VERSION,
  SCORING_VERSION,
  brassScalesReducer,
  computeBalanceAdaptiveChallengeRating,
  computeSessionSummary,
  createInitialBalanceStaircase,
  createInitialBrassScalesState,
  difficultyConfigFor,
  generateAdaptiveBalanceRound,
  generateBalanceRound,
  generateBalanceSession,
  stepBalanceStaircase,
  verifyUniqueSolution,
  type ScaleEquation,
  type ScaleTarget,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Brass Scales engine & linear-algebra verifier', () => {
  it('exports canonical versions and packs version integers', () => {
    expect(GAME_ID).toBe('logic-balance-scale');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
  });

  it('configures all five difficulties with expected round counts and valid challenge ratings', () => {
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

  it('guarantees mathematically unique integer solutions and 4 distinct positive choices across all 7 tiers and 20 seeds', () => {
    for (let tier = 0; tier < BALANCE_ADAPTIVE_LEVELS.length; tier += 1) {
      for (let s = 0; s < 20; s += 1) {
        const round = generateBalanceRound(`seed-${s}`, s, tier, 'verify');
        const check = verifyUniqueSolution(round.equations, round.target);

        expect(check.valid).toBe(true);
        expect(check.determinant).not.toBe(0);
        expect(check.targetValue).toBe(round.expectedAnswer);

        expect(round.choices).toHaveLength(4);
        expect(new Set(round.choices).size).toBe(4);
        expect(round.choices).toContain(round.expectedAnswer);
        for (const choice of round.choices) {
          expect(Number.isInteger(choice)).toBe(true);
          expect(choice).toBeGreaterThanOrEqual(1);
        }

        // Active gem weights are distinct positive integers in [2, 18].
        const activeWeights = round.activeGems.map((g) => round.weights[g]!);
        expect(new Set(activeWeights).size).toBe(round.activeGems.length);
        for (const w of activeWeights) {
          expect(w).toBeGreaterThanOrEqual(2);
          expect(w).toBeLessThanOrEqual(18);
        }
      }
    }
  });

  it('rejects singular, underdetermined, and out-of-system equations in verifyUniqueSolution', () => {
    const singular: ScaleEquation[] = [
      {
        id: 's0',
        terms: [
          { gem: 'ruby', coefficient: 1 },
          { gem: 'sapphire', coefficient: 1 },
        ],
        total: 10,
      },
      {
        id: 's1',
        terms: [
          { gem: 'ruby', coefficient: 2 },
          { gem: 'sapphire', coefficient: 2 },
        ],
        total: 20,
      },
    ];
    const target: ScaleTarget = { terms: [{ gem: 'sapphire', coefficient: 1 }] };
    expect(verifyUniqueSolution(singular, target)).toEqual({
      valid: false,
      determinant: 0,
      weights: null,
      targetValue: null,
    });

    const round = generateBalanceRound('det-check', 0, 0);
    const missingGem = GEM_KINDS.find((g) => !round.activeGems.includes(g))!;
    const missingTargetGem: ScaleTarget = { terms: [{ gem: missingGem, coefficient: 1 }] };
    expect(verifyUniqueSolution(round.equations, missingTargetGem).valid).toBe(false);
  });

  it('is strictly deterministic for identical seeds and difficulties', () => {
    const first = generateBalanceSession('same-seed', 'hard');
    const second = generateBalanceSession('same-seed', 'hard');
    expect(first).toEqual(second);

    const a1 = generateAdaptiveBalanceRound('adapt-seed', 4, 5);
    const a2 = generateAdaptiveBalanceRound('adapt-seed', 4, 5);
    expect(a1).toEqual(a2);
  });

  it('runs a 2-up / 1-down discrete staircase across levels 0..6 via @/sdk/adaptive', () => {
    let sc = createInitialBalanceStaircase(BALANCE_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    // 1 correct does not yet step up
    sc = stepBalanceStaircase(sc, true);
    expect(sc.level).toBe(2);

    // 2 consecutive correct steps up to 3
    sc = stepBalanceStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss steps down immediately to 2
    sc = stepBalanceStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated misses floor cleanly at 0
    for (let i = 0; i < 6; i += 1) {
      sc = stepBalanceStaircase(sc, false);
    }
    expect(sc.level).toBe(0);

    // Repeated passes cap cleanly at 6
    for (let i = 0; i < 20; i += 1) {
      sc = stepBalanceStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeBalanceAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    const lowRating = computeBalanceAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.85);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('preserves remaining round time across pause and resume and handles timeout cleanly', () => {
    let state = createInitialBrassScalesState();
    state = brassScalesReducer(state, { type: 'select-difficulty', level: 'easy' });
    state = brassScalesReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'pause-seed',
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = brassScalesReducer(state, { type: 'tick', nowMs: 4000 });
    expect(state.roundRemainingMs).toBe(initialLimit - 3000);

    state = brassScalesReducer(state, { type: 'pause', nowMs: 4500 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 3500);

    // Ticks while paused do not consume time
    state = brassScalesReducer(state, { type: 'tick', nowMs: 99999 });
    expect(state.roundRemainingMs).toBe(initialLimit - 3500);

    // Resume shifts deadline relative to new wall time
    state = brassScalesReducer(state, { type: 'resume', nowMs: 20000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(20000 + (initialLimit - 3500));

    // Timeout transitions to feedback and records timeoutCount
    state = brassScalesReducer(state, {
      type: 'round-timeout',
      nowMs: state.roundDeadlineMs + 10,
    });
    expect(state.phase).toBe('feedback');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.lastFeedback?.kind).toBe('timeout');

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0);
    expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
