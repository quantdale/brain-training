import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  ORDER_ADAPTIVE_LEVELS,
  ORDER_ADAPTIVE_START_LEVEL,
  SCORING_VERSION,
  buildTutorialRound,
  computeOrderAdaptiveChallengeRating,
  computeSessionSummary,
  countValidPermutations,
  createInitialOrderCluesState,
  createOrderAdaptiveStaircase,
  difficultyConfigFor,
  generateAdaptiveOrderRound,
  generateOrderSession,
  getOrderAdaptiveLevel,
  hasSingleClueGiveaway,
  orderCluesReducer,
  solveValidPermutations,
  stepOrderAdaptiveStaircase,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Order Clues engine — exhaustive N! solver & generator', () => {
  it('exposes canonical provenance versions and difficulty configs for all 5 levels', () => {
    expect(GAME_ID).toBe('logic-rank-order');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

    const levels: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert', 'adaptive'];
    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 6,
      normal: 8,
      hard: 10,
      expert: 10,
      adaptive: 8,
    };

    for (const lvl of levels) {
      const cfg = difficultyConfigFor(lvl);
      expect(cfg.level).toBe(lvl);
      expect(cfg.rounds).toBe(expectedRounds[lvl]);
      expect(cfg.challengeRating).toBeGreaterThanOrEqual(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }
  });

  it('verifies exhaustive N! counts for unconstrained, unique, and contradictory clue sets', () => {
    const items3 = ['Amber', 'Cobalt', 'Jade'];
    expect(countValidPermutations(items3, [])).toBe(6);

    const items4 = ['Amber', 'Cobalt', 'Ivory', 'Jade'];
    expect(countValidPermutations(items4, [])).toBe(24);

    const items5 = ['Amber', 'Cobalt', 'Ivory', 'Jade', 'Onyx'];
    expect(countValidPermutations(items5, [])).toBe(120);

    // Unique 3-item chain
    const chain3 = [
      { kind: 'higher' as const, higher: 'Jade', lower: 'Cobalt' },
      { kind: 'higher' as const, higher: 'Cobalt', lower: 'Amber' },
    ];
    expect(countValidPermutations(items3, chain3)).toBe(1);
    expect(solveValidPermutations(items3, chain3)[0]).toEqual(['Jade', 'Cobalt', 'Amber']);

    // Contradictory cycle -> 0 permutations
    const paradox = [
      { kind: 'higher' as const, higher: 'Jade', lower: 'Cobalt' },
      { kind: 'higher' as const, higher: 'Cobalt', lower: 'Jade' },
    ];
    expect(countValidPermutations(items3, paradox)).toBe(0);

    // Single-clue giveaway detector catches exact-rank on target position and not-extreme on middle of 3
    expect(
      hasSingleClueGiveaway(
        items4,
        [{ kind: 'exact-rank', item: 'Jade', rankIndex: 1 }],
        1,
      ),
    ).toBe(true);
    expect(
      hasSingleClueGiveaway(
        items4,
        [{ kind: 'exact-rank', item: 'Jade', rankIndex: 1 }],
        0,
      ),
    ).toBe(false);
    expect(
      hasSingleClueGiveaway(
        items3,
        [{ kind: 'not-extreme', item: 'Cobalt' }],
        1,
      ),
    ).toBe(true);
  });

  it('verifies both interactive tutorial rounds have strictly 1 valid permutation and no single-clue giveaway', () => {
    const step0 = buildTutorialRound(0);
    expect(step0.items).toHaveLength(3);
    expect(step0.choices).toHaveLength(3);
    expect(countValidPermutations(step0.items, step0.clues)).toBe(1);
    expect(solveValidPermutations(step0.items, step0.clues)[0]).toEqual(step0.secretOrder);
    expect(hasSingleClueGiveaway(step0.items, step0.clues, step0.targetRankIndex)).toBe(false);
    expect(step0.correctItem).toBe('Jade');

    const step1 = buildTutorialRound(1);
    expect(step1.items).toHaveLength(4);
    expect(step1.choices).toHaveLength(4);
    expect(countValidPermutations(step1.items, step1.clues)).toBe(1);
    expect(solveValidPermutations(step1.items, step1.clues)[0]).toEqual(step1.secretOrder);
    expect(hasSingleClueGiveaway(step1.items, step1.clues, step1.targetRankIndex)).toBe(false);
    expect(step1.correctItem).toBe('Amber');
    expect(step1.clues.some((c) => c.expr.kind === 'not-bottom')).toBe(true);
  });

  it('generates 100% uniquely solvable, deterministic, giveaway-free puzzles across all 7 adaptive tiers and many seeds', () => {
    const seeds = ['alpha', 'beta', 'gamma', 'delta', '42', '2026', 'rank-7', 'foundry-9'];
    expect(ORDER_ADAPTIVE_LEVELS).toHaveLength(7);

    for (let level = 0; level < ORDER_ADAPTIVE_LEVELS.length; level += 1) {
      const levelCfg = getOrderAdaptiveLevel(level);
      for (const seed of seeds) {
        const roundA = generateAdaptiveOrderRound(seed, level, level);
        const roundB = generateAdaptiveOrderRound(seed, level, level);
        expect(roundA).toEqual(roundB);
        expect(roundA.items).toHaveLength(levelCfg.itemCount);
        expect(roundA.choices).toHaveLength(levelCfg.choiceCount);
        expect(roundA.roundLimitMs).toBe(levelCfg.roundLimitMs);

        const validPerms = solveValidPermutations(roundA.items, roundA.clues);
        expect(validPerms).toHaveLength(1);
        expect(validPerms[0]).toEqual(roundA.secretOrder);
        expect(roundA.secretOrder[roundA.targetRankIndex]).toBe(roundA.correctItem);

        // No single clue gives away the asked rank position on its own.
        expect(
          hasSingleClueGiveaway(roundA.items, roundA.clues, roundA.targetRankIndex),
        ).toBe(false);
        expect(roundA.clues.length).toBeGreaterThanOrEqual(2);

        // Choices are unique and always include the exact answer.
        const choiceNames = new Set(roundA.choices.map((c) => c.name));
        expect(choiceNames.size).toBe(levelCfg.choiceCount);
        expect(choiceNames.has(roundA.correctItem)).toBe(true);
      }
    }
  });

  it('generates uniquely solvable, giveaway-free full sessions for all fixed difficulties', () => {
    const difficulties: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert'];
    for (const diff of difficulties) {
      const { config, rounds } = generateOrderSession('fixed-order-seed', diff);
      expect(rounds).toHaveLength(config.rounds);
      for (const round of rounds) {
        expect(countValidPermutations(round.items, round.clues)).toBe(1);
        expect(
          hasSingleClueGiveaway(round.items, round.clues, round.targetRankIndex),
        ).toBe(false);
        expect(round.choices.some((c) => c.name === round.correctItem)).toBe(true);
      }
    }
  });

  it('steps the 7-level 2-up / 1-down adaptive staircase and computes live challengeRating', () => {
    let staircase = createOrderAdaptiveStaircase(ORDER_ADAPTIVE_START_LEVEL);
    expect(staircase.level).toBe(2);

    // 1 correct does not yet step up.
    staircase = stepOrderAdaptiveStaircase(staircase, true);
    expect(staircase.level).toBe(2);
    expect(staircase.consecutivePasses).toBe(1);

    // 2nd consecutive correct steps up 2 -> 3.
    staircase = stepOrderAdaptiveStaircase(staircase, true);
    expect(staircase.level).toBe(3);

    // 1 miss steps down immediately 3 -> 2.
    staircase = stepOrderAdaptiveStaircase(staircase, false);
    expect(staircase.level).toBe(2);

    // Climb all the way to max tier 6 and clamp.
    for (let i = 0; i < 12; i += 1) {
      staircase = stepOrderAdaptiveStaircase(staircase, true);
    }
    expect(staircase.level).toBe(6);

    // Drop all the way to min tier 0 and clamp.
    for (let i = 0; i < 10; i += 1) {
      staircase = stepOrderAdaptiveStaircase(staircase, false);
    }
    expect(staircase.level).toBe(0);

    const highRating = computeOrderAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5]);
    const lowRating = computeOrderAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.75);
    expect(highRating).toBeLessThanOrEqual(0.94);
    expect(lowRating).toBeLessThan(0.32);
    expect(lowRating).toBeGreaterThanOrEqual(0.22);
  });

  it('manages full reducer lifecycle including pause/resume, meanCorrectRtMs, maxStreak, and timeouts', () => {
    let state = createInitialOrderCluesState();
    state = orderCluesReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = orderCluesReducer(state, {
      type: 'start-session',
      sessionId: 'order-sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'order-reducer-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    const r0 = state.rounds[0];

    // Pause freezes remaining time.
    state = orderCluesReducer(state, { type: 'pause', nowMs: 3500 });
    expect(state.paused).toBe(true);
    const frozen = state.roundRemainingMs;
    expect(frozen).toBe(r0.roundLimitMs - 2500);

    // Resume after 10 seconds preserves frozen remaining time and reaction start offset.
    state = orderCluesReducer(state, { type: 'resume', nowMs: 13500 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(13500 + frozen);

    // Answer correctly -> feedback phase, score + streak + meanCorrectRtMs updated.
    state = orderCluesReducer(state, {
      type: 'answer',
      item: r0.correctItem,
      nowMs: 14500,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.stats.correctCount).toBe(1);
    expect(state.stats.maxStreak).toBe(1);
    expect(state.stats.meanCorrectRtMs).toBe(3500);
    expect(state.stats.score).toBeGreaterThan(0);

    // Advance generates next adaptive round dynamically.
    state = orderCluesReducer(state, { type: 'advance-round', nowMs: 16000 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    // Timeout steps staircase down from 2 -> 1 and resets active streak while preserving maxStreak.
    state = orderCluesReducer(state, { type: 'round-timeout', nowMs: 40000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(1);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.maxStreak).toBe(1);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0.5);
    expect(summary.meanCorrectRtMs).toBe(3500);
    expect(summary.normalizedResult).toBeGreaterThan(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
