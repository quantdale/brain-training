import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  KEEPER_ROSTER,
  ORACLE_ADAPTIVE_LEVELS,
  ORACLE_ADAPTIVE_START_LEVEL,
  SCORING_VERSION,
  assignmentToMask,
  buildKeeperStatement,
  buildTutorialRound,
  computeOracleAdaptiveChallengeRating,
  computeSessionSummary,
  createInitialOracleGateState,
  createOracleAdaptiveStaircase,
  difficultyConfigFor,
  evaluateStatement,
  generateAdaptiveOracleRound,
  generateOracleSession,
  getOracleAdaptiveLevel,
  oracleGateReducer,
  solveAssignments,
  stepOracleAdaptiveStaircase,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Oracle Gate engine — truth-table solver & generator', () => {
  it('exposes canonical provenance versions and difficulty configs', () => {
    expect(GAME_ID).toBe('logic-truth-knights');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

    const levels: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert', 'adaptive'];
    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 8,
      normal: 10,
      hard: 10,
      expert: 12,
      adaptive: 10,
    };
    for (const lvl of levels) {
      const cfg = difficultyConfigFor(lvl);
      expect(cfg.level).toBe(lvl);
      expect(cfg.rounds).toBe(expectedRounds[lvl]);
      expect(cfg.challengeRating).toBeGreaterThanOrEqual(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }
  });

  it('evaluates propositional statements accurately across truth tables', () => {
    expect(evaluateStatement({ kind: 'is-truth', target: 0 }, [true, false])).toBe(true);
    expect(evaluateStatement({ kind: 'is-trickster', target: 1 }, [true, false])).toBe(true);
    expect(evaluateStatement({ kind: 'same-type', left: 0, right: 1 }, [false, false])).toBe(true);
    expect(evaluateStatement({ kind: 'diff-type', left: 0, right: 1 }, [true, false])).toBe(true);
    expect(evaluateStatement({ kind: 'exact-truth-count', count: 1 }, [true, false, false])).toBe(true);
    expect(evaluateStatement({ kind: 'at-least-truth-count', count: 2 }, [true, false, true])).toBe(true);
    expect(evaluateStatement({ kind: 'all-tricksters' }, [false, false])).toBe(true);
    expect(evaluateStatement({ kind: 'both-truth', left: 0, right: 2 }, [true, false, true])).toBe(true);
    expect(evaluateStatement({ kind: 'both-tricksters', left: 0, right: 2 }, [false, true, false])).toBe(true);
    expect(
      evaluateStatement(
        {
          kind: 'if-then',
          antecedentTarget: 0,
          antecedentTruth: true,
          consequentTarget: 1,
          consequentTruth: false,
        },
        [true, true],
      ),
    ).toBe(false);
    expect(
      evaluateStatement(
        {
          kind: 'if-then',
          antecedentTarget: 0,
          antecedentTruth: true,
          consequentTarget: 1,
          consequentTruth: false,
        },
        [false, true],
      ),
    ).toBe(true);
  });

  it('verifies both interactive tutorial puzzles have strictly one unique solution', () => {
    const step0 = buildTutorialRound(0);
    const step0Solutions = solveAssignments(step0.keepers, step0.statements);
    expect(step0Solutions).toHaveLength(1);
    expect(step0Solutions[0]).toEqual([true, false]); // Only Ada
    expect(step0.correctMask).toBe(1);
    expect(step0.options).toHaveLength(4);
    expect(step0.options.find((o) => o.mask === step0.correctMask)?.label).toBe('Only Ada');

    const step1 = buildTutorialRound(1);
    const step1Solutions = solveAssignments(step1.keepers, step1.statements);
    expect(step1Solutions).toHaveLength(1);
    expect(step1Solutions[0]).toEqual([false, false]); // Neither
    expect(step1.correctMask).toBe(0);
    expect(step1.options).toHaveLength(4);
    expect(step1.options.find((o) => o.mask === step1.correctMask)?.label).toBe('Neither');
  });

  it('detects paradoxical or ambiguous statement sets via solveAssignments', () => {
    const keepers = [KEEPER_ROSTER[0], KEEPER_ROSTER[1]];
    // Paradox: Ada says "Both of us are Tricksters", Bram says "Both of us are Tricksters"
    const paradox = [
      buildKeeperStatement(0, keepers, { kind: 'all-tricksters' }),
      buildKeeperStatement(1, keepers, { kind: 'all-tricksters' }),
    ];
    expect(solveAssignments(keepers, paradox)).toHaveLength(0);

    // Ambiguous: Ada says "Bram is a Truth-Teller", Bram says "Ada is a Truth-Teller" -> (T,T) and (F,F)
    const ambiguous = [
      buildKeeperStatement(0, keepers, { kind: 'is-truth', target: 1 }),
      buildKeeperStatement(1, keepers, { kind: 'is-truth', target: 0 }),
    ];
    expect(solveAssignments(keepers, ambiguous)).toHaveLength(2);
  });

  it('generates 100% uniquely solvable, deterministic puzzles across all 6 adaptive levels and many seeds', () => {
    const seeds = ['alpha', 'beta', 'gamma', 'delta', '42', '2026', 'oracle-7', 'temple-9'];
    for (let level = 0; level < ORACLE_ADAPTIVE_LEVELS.length; level += 1) {
      const levelCfg = getOracleAdaptiveLevel(level);
      for (const seed of seeds) {
        const roundA = generateAdaptiveOracleRound(seed, level, level);
        const roundB = generateAdaptiveOracleRound(seed, level, level);
        expect(roundA).toEqual(roundB);
        expect(roundA.keepers).toHaveLength(levelCfg.keeperCount);
        expect(roundA.statements).toHaveLength(levelCfg.keeperCount);
        expect(roundA.timeLimitMs).toBe(levelCfg.roundTimeMs);

        const solutions = solveAssignments(roundA.keepers, roundA.statements);
        expect(solutions).toHaveLength(1);
        expect(assignmentToMask(solutions[0])).toBe(roundA.correctMask);

        expect(roundA.options).toHaveLength(4);
        const masks = new Set(roundA.options.map((o) => o.mask));
        expect(masks.size).toBe(4);
        expect(masks.has(roundA.correctMask)).toBe(true);

        // Ensure distinct statement texts in every round.
        const texts = new Set(roundA.statements.map((s) => s.text));
        expect(texts.size).toBe(roundA.statements.length);
      }
    }
  });

  it('generates uniquely solvable full sessions for every fixed difficulty', () => {
    const difficulties: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert'];
    for (const diff of difficulties) {
      const { config, rounds } = generateOracleSession('fixed-seed-1', diff);
      expect(rounds).toHaveLength(config.rounds);
      for (const round of rounds) {
        const solutions = solveAssignments(round.keepers, round.statements);
        expect(solutions).toHaveLength(1);
        expect(assignmentToMask(solutions[0])).toBe(round.correctMask);
        expect(round.options).toHaveLength(4);
      }
    }
  });

  it('runs a real 2-up / 1-down discrete adaptive staircase via @/sdk/adaptive', () => {
    let staircase = createOracleAdaptiveStaircase(ORACLE_ADAPTIVE_START_LEVEL);
    expect(staircase.level).toBe(2);

    // 1 correct does not yet step up.
    staircase = stepOracleAdaptiveStaircase(staircase, true);
    expect(staircase.level).toBe(2);
    expect(staircase.consecutivePasses).toBe(1);

    // 2nd consecutive correct steps up 2 -> 3.
    staircase = stepOracleAdaptiveStaircase(staircase, true);
    expect(staircase.level).toBe(3);
    expect(staircase.consecutivePasses).toBe(0);

    // 1 miss steps down immediately 3 -> 2.
    staircase = stepOracleAdaptiveStaircase(staircase, false);
    expect(staircase.level).toBe(2);

    // Consecutive misses clamp at 0.
    for (let i = 0; i < 6; i += 1) {
      staircase = stepOracleAdaptiveStaircase(staircase, false);
    }
    expect(staircase.level).toBe(0);

    // High vs low adaptive challenge ratings reflect settled performance.
    const highRating = computeOracleAdaptiveChallengeRating(5, [2, 2, 3, 3, 4, 4, 5, 5, 5, 5]);
    const lowRating = computeOracleAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.8);
    expect(highRating).toBeLessThanOrEqual(1);
    expect(lowRating).toBeLessThan(0.28);
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
  });

  it('handles pause/resume clock freezing, timeouts, and adaptive progression in the reducer', () => {
    let state = createInitialOracleGateState();
    state = oracleGateReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = oracleGateReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'reducer-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    const r0 = state.rounds[0];

    // Pause freezes remaining time.
    state = oracleGateReducer(state, { type: 'pause', nowMs: 4000 });
    expect(state.paused).toBe(true);
    const frozen = state.roundRemainingMs;
    expect(frozen).toBe(r0.timeLimitMs - 3000);

    // Resume after 10 seconds preserves frozen remaining time.
    state = oracleGateReducer(state, { type: 'resume', nowMs: 14000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(14000 + frozen);

    // Answer correctly -> feedback phase, score increases.
    state = oracleGateReducer(state, {
      type: 'answer',
      mask: r0.correctMask,
      nowMs: 15000,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.stats.correctCount).toBe(1);
    expect(state.stats.score).toBeGreaterThan(0);

    // Advance generates next adaptive round dynamically.
    state = oracleGateReducer(state, { type: 'advance-round', nowMs: 16000 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    // Timeout steps staircase down from 2 -> 1.
    state = oracleGateReducer(state, { type: 'round-timeout', nowMs: 40000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(1);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0.5);
    expect(summary.normalizedResult).toBeGreaterThan(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
