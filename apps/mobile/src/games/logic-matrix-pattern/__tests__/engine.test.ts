import { describe, expect, it } from '@jest/globals';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  MATRIX_ADAPTIVE_LEVELS,
  MATRIX_ADAPTIVE_START_LEVEL,
  SCORING_VERSION,
  computeMatrixAdaptiveChallengeRating,
  computeSessionSummary,
  createInitialMatrixStaircase,
  createInitialRavenTilesState,
  difficultyConfigFor,
  generateAdaptiveMatrixRound,
  generateMatrixRound,
  generateMatrixSession,
  maskBitCount,
  maskOverlapCount,
  ravenTilesReducer,
  stepMatrixStaircase,
  structuralTileSignature,
  tileSignature,
  xorMasks,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Raven Tiles engine & matrix rule verifier', () => {
  it('exports canonical versions and packs version integers', () => {
    expect(GAME_ID).toBe('logic-matrix-pattern');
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

  it('guarantees 4 strictly unique tileSignature & colorblind-safe structural signatures across all 7 tiers and 25 seeds', () => {
    let sawXor = false;
    let sawDirectional = false;

    for (let tier = 0; tier < MATRIX_ADAPTIVE_LEVELS.length; tier += 1) {
      for (let s = 0; s < 25; s += 1) {
        const round = generateMatrixRound(`seed-${s}`, s, tier, 'verify');

        expect(round.grid).toHaveLength(3);
        for (const row of round.grid) {
          expect(row).toHaveLength(3);
        }

        expect(round.options).toHaveLength(4);
        const signatures = round.options.map((tile) => tileSignature(tile));
        const structural = round.options.map((tile) => structuralTileSignature(tile));

        // All 4 candidate options MUST have 4 strictly unique tileSignatures
        // AND 4 strictly unique color-independent structural signatures.
        expect(new Set(signatures).size).toBe(4);
        expect(new Set(structural).size).toBe(4);

        expect(round.expectedIndex).toBeGreaterThanOrEqual(0);
        expect(round.expectedIndex).toBeLessThan(4);
        expect(tileSignature(round.options[round.expectedIndex])).toBe(
          tileSignature(round.solution),
        );
        expect(tileSignature(round.grid[2][2])).toBe(round.expectedSignature);
        expect(round.ruleExplanation.length).toBeGreaterThan(12);

        if (round.isXor) {
          sawXor = true;
          // Verify every row satisfies col0 XOR col1 = col2 with guaranteed overlap cancellation.
          for (let r = 0; r < 3; r += 1) {
            const m0 = round.grid[r][0].xorMask;
            const m1 = round.grid[r][1].xorMask;
            const m2 = round.grid[r][2].xorMask;
            expect(m0).not.toBeNull();
            expect(m1).not.toBeNull();
            expect(m2).not.toBeNull();
            expect(xorMasks(m0!, m1!)).toEqual(m2!);
            expect(maskOverlapCount(m0!, m1!)).toBeGreaterThanOrEqual(1);
            expect(maskBitCount(m2!)).toBeGreaterThanOrEqual(1);
          }
        }

        if (
          round.solution.shape === 'arrow' ||
          round.solution.shape === 'chevron' ||
          round.solution.shape === 'wedge'
        ) {
          sawDirectional = true;
        }
      }
    }

    expect(sawXor).toBe(true);
    expect(sawDirectional).toBe(true);
  });

  it('is strictly deterministic for identical seeds and difficulties', () => {
    const first = generateMatrixSession('same-seed', 'hard');
    const second = generateMatrixSession('same-seed', 'hard');
    expect(first).toEqual(second);

    const a1 = generateAdaptiveMatrixRound('adapt-seed', 5, 6);
    const a2 = generateAdaptiveMatrixRound('adapt-seed', 5, 6);
    expect(a1).toEqual(a2);
  });

  it('runs a 2-up / 1-down discrete staircase across levels 0..6 via @/sdk/adaptive', () => {
    let sc = createInitialMatrixStaircase(MATRIX_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    // 1 correct does not yet step up
    sc = stepMatrixStaircase(sc, true);
    expect(sc.level).toBe(2);

    // 2 consecutive correct steps up to 3
    sc = stepMatrixStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss steps down immediately to 2
    sc = stepMatrixStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated misses floor cleanly at 0
    for (let i = 0; i < 6; i += 1) {
      sc = stepMatrixStaircase(sc, false);
    }
    expect(sc.level).toBe(0);

    // Repeated passes cap cleanly at 6
    for (let i = 0; i < 20; i += 1) {
      sc = stepMatrixStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeMatrixAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    const lowRating = computeMatrixAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.85);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('preserves remaining round time across pause and resume and handles timeout cleanly', () => {
    let state = createInitialRavenTilesState();
    state = ravenTilesReducer(state, { type: 'select-difficulty', level: 'easy' });
    state = ravenTilesReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'pause-seed',
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = ravenTilesReducer(state, { type: 'tick', nowMs: 4000 });
    expect(state.roundRemainingMs).toBe(initialLimit - 3000);

    state = ravenTilesReducer(state, { type: 'pause', nowMs: 4500 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 3500);

    // Ticks while paused do not consume time
    state = ravenTilesReducer(state, { type: 'tick', nowMs: 99999 });
    expect(state.roundRemainingMs).toBe(initialLimit - 3500);

    // Resume shifts deadline relative to new wall time
    state = ravenTilesReducer(state, { type: 'resume', nowMs: 20000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(20000 + (initialLimit - 3500));

    // Timeout transitions to feedback, records timeoutCount, and surfaces ruleExplanation
    state = ravenTilesReducer(state, {
      type: 'round-timeout',
      nowMs: state.roundDeadlineMs + 10,
    });
    expect(state.phase).toBe('feedback');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.lastFeedback?.ruleExplanation).toBe(state.rounds[0].ruleExplanation);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0);
    expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
