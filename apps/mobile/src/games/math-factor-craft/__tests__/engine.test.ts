import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  FACTOR_CRAFT_ADAPTIVE_LEVELS,
  FACTOR_CRAFT_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeFactorCraftAdaptiveChallengeRating,
  computePointsForClearedRound,
  computeSessionSummary,
  createEmptyStats,
  createInitialFactorCraftState,
  difficultyConfigFor,
  factorCraftReducer,
  generateAdaptiveFactorCraftRound,
  generateFactorCraftSession,
  getFactorCraftAdaptiveLevel,
  isValidFactorPair,
  meanOf,
  stepFactorCraftAdaptiveStaircase,
  type FactorCraftRound,
  type FactorCraftState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: FactorCraftRound) {
  expect(round.cols).toBe(3);
  expect(round.rows === 2 || round.rows === 3).toBe(true);
  expect(round.gears.length).toBe(round.cols * round.rows);
  expect(round.solutionIndices.length).toBe(2);

  const [s0, s1] = round.solutionIndices;
  expect(s0).not.toBe(s1);
  expect(s0).toBeGreaterThanOrEqual(0);
  expect(s0).toBeLessThan(round.gears.length);
  expect(s1).toBeGreaterThanOrEqual(0);
  expect(s1).toBeLessThan(round.gears.length);

  const factorA = round.gears[s0].value;
  const factorB = round.gears[s1].value;
  expect(factorA).toBeGreaterThanOrEqual(2);
  expect(factorB).toBeGreaterThanOrEqual(2);
  expect(factorA * factorB).toBe(round.target);
  expect(isValidFactorPair(round.gears, s0, s1, round.target)).toBe(true);
  expect(isValidFactorPair(round.gears, s0, s0, round.target)).toBe(false);

  // Every gear has a valid index, integer value >= 2, and never equals target itself.
  const seenValues = new Set<number>();
  for (let i = 0; i < round.gears.length; i += 1) {
    const gear = round.gears[i];
    expect(gear.index).toBe(i);
    expect(gear.value).toBeGreaterThanOrEqual(2);
    expect(gear.value).not.toBe(round.target);
    seenValues.add(gear.value);
  }
  expect(seenValues.size).toBe(round.gears.length);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(10000);
}

function findWrongPairIndices(round: FactorCraftRound): readonly [number, number] {
  for (let i = 0; i < round.gears.length; i += 1) {
    for (let j = i + 1; j < round.gears.length; j += 1) {
      if (!isValidFactorPair(round.gears, i, j, round.target)) {
        return [i, j];
      }
    }
  }
  throw new Error('Expected at least one non-matching pair on rack');
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'clean' | 'dirty-solve' | 'timeout',
): FactorCraftState {
  let state = createInitialFactorCraftState();
  state = factorCraftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = factorCraftReducer(state, {
    type: 'start-session',
    sessionId: `sim-${mode}`,
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    if (mode === 'clean') {
      now += 650;
      state = factorCraftReducer(state, {
        type: 'tap-gear',
        gearIndex: round.solutionIndices[0],
        nowMs: now,
      });
      now += 550;
      state = factorCraftReducer(state, {
        type: 'tap-gear',
        gearIndex: round.solutionIndices[1],
        nowMs: now,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('cleared');
      expect(state.lastFeedback?.cleanSolve).toBe(true);
    } else if (mode === 'dirty-solve') {
      const [w0, w1] = findWrongPairIndices(round);
      now += 400;
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: w0, nowMs: now });
      now += 350;
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: w1, nowMs: now });
      expect(state.phase).toBe('playing');
      expect(state.roundWrongAttempts).toBe(1);
      expect(state.selectedIndices).toEqual([]);
      expect(state.mismatchFeedback).not.toBeNull();

      now += 500;
      state = factorCraftReducer(state, {
        type: 'tap-gear',
        gearIndex: round.solutionIndices[0],
        nowMs: now,
      });
      now += 500;
      state = factorCraftReducer(state, {
        type: 'tap-gear',
        gearIndex: round.solutionIndices[1],
        nowMs: now,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('cleared');
      expect(state.lastFeedback?.cleanSolve).toBe(false);
    } else {
      now += round.timeLimitMs + 50;
      state = factorCraftReducer(state, { type: 'round-timeout', nowMs: now });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
    }

    now += 650;
    state = factorCraftReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and helpers', () => {
    it('exports packed version numbers and valid configs for all 5 difficulties', () => {
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      const expectedRounds: Record<DifficultyLevel, number> = {
        easy: 9,
        normal: 10,
        hard: 12,
        expert: 12,
        adaptive: 10,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBe(expectedRounds[level]);
        expect(cfg.cols).toBe(3);
        expect(cfg.gearCount).toBe(cfg.cols * cfg.rows);
        expect(cfg.roundTimeMs).toBeGreaterThanOrEqual(10000);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(meanOf([])).toBeNull();
      expect(meanOf([1800, 2201])).toBe(2001);
    });
  });

  describe('deterministic solvable-by-construction generation', () => {
    it('produces identical sessions for the same seed and distinct racks for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateFactorCraftSession('gear-seed-1', level);
        const second = generateFactorCraftSession('gear-seed-1', level);
        const other = generateFactorCraftSession('gear-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.target}:${r.gears.map((g) => g.value).join(',')}`),
        ).not.toEqual(
          other.rounds.map((r) => `${r.target}:${r.gears.map((g) => g.value).join(',')}`),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
          expect(round.target).toBeGreaterThanOrEqual(first.config.minProduct);
          expect(round.target).toBeLessThanOrEqual(first.config.maxProduct);
        }
      }
    });

    it('satisfies exact rack size, factor/product bounds, and timers across all 7 adaptive tiers', () => {
      expect(FACTOR_CRAFT_ADAPTIVE_LEVELS).toHaveLength(7);

      const expectedGearCounts = [6, 6, 6, 6, 9, 9, 9];
      const expectedTimers = [12000, 11500, 11000, 10500, 11500, 11000, 10000];
      const expectedRatings = [0.16, 0.3, 0.46, 0.62, 0.76, 0.88, 1.0];

      for (let lvl = 0; lvl < FACTOR_CRAFT_ADAPTIVE_LEVELS.length; lvl += 1) {
        const tierCfg = getFactorCraftAdaptiveLevel(lvl);
        expect(tierCfg.gearCount).toBe(expectedGearCounts[lvl]);
        expect(tierCfg.roundTimeMs).toBe(expectedTimers[lvl]);
        expect(tierCfg.challengeRating).toBeCloseTo(expectedRatings[lvl], 5);

        for (let r = 0; r < 6; r += 1) {
          const round = generateAdaptiveFactorCraftRound(`tier-check-${r}`, r, lvl);
          assertRoundInvariants(round);
          expect(round.gears.length).toBe(tierCfg.gearCount);
          expect(round.target).toBeGreaterThanOrEqual(tierCfg.minProduct);
          expect(round.target).toBeLessThanOrEqual(tierCfg.maxProduct);
          expect(round.timeLimitMs).toBe(tierCfg.roundTimeMs);

          const [s0, s1] = round.solutionIndices;
          expect(round.gears[s0].value).toBeGreaterThanOrEqual(tierCfg.minFactor);
          expect(round.gears[s0].value).toBeLessThanOrEqual(tierCfg.maxFactor);
          expect(round.gears[s1].value).toBeGreaterThanOrEqual(tierCfg.minFactor);
          expect(round.gears[s1].value).toBeLessThanOrEqual(tierCfg.maxFactor);
        }
      }
    });
  });

  describe('any-valid-factor-pair acceptance, deselection, and wrong-pair retry', () => {
    it('wins immediately on ANY valid factor pair on the rack and retries seamlessly after wrong pairs', () => {
      let state = createInitialFactorCraftState();
      state = factorCraftReducer(state, {
        type: 'start-session',
        sessionId: 'alt-pair',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'alt-seed',
      });

      // Controlled rack for target = 24 containing TWO valid factor pairs: (3, 8) and (4, 6).
      const customRound: FactorCraftRound = {
        index: 0,
        cols: 3,
        rows: 2,
        target: 24,
        gears: [
          { id: 'gear-0', index: 0, value: 3 },
          { id: 'gear-1', index: 1, value: 8 },
          { id: 'gear-2', index: 2, value: 4 },
          { id: 'gear-3', index: 3, value: 6 },
          { id: 'gear-4', index: 4, value: 5 },
          { id: 'gear-5', index: 5, value: 7 },
        ],
        solutionIndices: [0, 1],
        timeLimitMs: 11000,
        tierLevel: 1,
      };
      state = { ...state, rounds: [customRound] };

      // Select then deselect a single gear.
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: 4, nowMs: 1_400 });
      expect(state.selectedIndices).toEqual([4]);
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: 4, nowMs: 1_600 });
      expect(state.selectedIndices).toEqual([]);

      // Wrong pair: 5 × 7 = 35 -> records mismatch, increments wrongAttempts, clears selection immediately.
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: 4, nowMs: 1_900 });
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: 5, nowMs: 2_200 });
      expect(state.phase).toBe('playing');
      expect(state.selectedIndices).toEqual([]);
      expect(state.roundWrongAttempts).toBe(1);
      expect(state.stats.wrongAttempts).toBe(1);
      expect(state.mismatchFeedback).toMatchObject({
        indices: [4, 5],
        factors: [5, 7],
        product: 35,
        target: 24,
      });

      // Clear mismatch message via timeout action.
      state = factorCraftReducer(state, { type: 'clear-mismatch' });
      expect(state.mismatchFeedback).toBeNull();

      // Now select the ALTERNATIVE valid factor pair (4, 6) -> 4 × 6 = 24 wins immediately!
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: 2, nowMs: 2_800 });
      expect(state.phase).toBe('playing');
      state = factorCraftReducer(state, { type: 'tap-gear', gearIndex: 3, nowMs: 3_300 });

      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('cleared');
      expect(state.lastFeedback?.factors).toEqual([4, 6]);
      expect(state.lastFeedback?.product).toBe(24);
      expect(state.lastFeedback?.wrongAttempts).toBe(1);
      expect(state.lastFeedback?.cleanSolve).toBe(false);
      expect(state.stats.roundsCleared).toBe(1);
      expect(state.stats.cleanSolves).toBe(0);
      expect(state.stats.score).toBeGreaterThan(0);
    });
  });

  describe('real adaptive 2-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 2 consecutive clean solves and steps down on wrong-attempt solves or timeouts', () => {
      expect(FACTOR_CRAFT_ADAPTIVE_START_LEVEL).toBe(2);

      const s1 = stepFactorCraftAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepFactorCraftAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepFactorCraftAdaptiveStaircase(3, 1, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      // Boundary clamping.
      expect(
        stepFactorCraftAdaptiveStaircase(FACTOR_CRAFT_ADAPTIVE_LEVELS.length - 1, 1, true),
      ).toEqual({ nextLevel: FACTOR_CRAFT_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepFactorCraftAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('climbs to tier 6 (9 gears) on clean solves and drops to tier 0 (6 gears) on dirty solves or timeouts', () => {
      const cleanRun = runAdaptiveReducerSession('adaptive-gears-9', 'clean');
      const dirtyRun = runAdaptiveReducerSession('adaptive-gears-9', 'dirty-solve');
      const timeoutRun = runAdaptiveReducerSession('adaptive-gears-9', 'timeout');

      expect(cleanRun.phase).toBe('results');
      expect(dirtyRun.phase).toBe('results');
      expect(timeoutRun.phase).toBe('results');

      expect(cleanRun.adaptiveLevel).toBe(6);
      expect(dirtyRun.adaptiveLevel).toBe(0);
      expect(timeoutRun.adaptiveLevel).toBe(0);

      // Clean run graduates from 6-gear (3×2) to 9-gear (3×3) racks.
      expect(cleanRun.rounds[0].gears.length).toBe(6);
      expect(cleanRun.rounds[cleanRun.rounds.length - 1].gears.length).toBe(9);
      expect(timeoutRun.rounds[timeoutRun.rounds.length - 1].gears.length).toBe(6);

      // Dirty solves still clear all rounds, but do not pass the staircase (wrongAttempts > 0).
      expect(dirtyRun.stats.roundsCleared).toBe(10);
      expect(dirtyRun.stats.cleanSolves).toBe(0);
      expect(dirtyRun.stats.wrongAttempts).toBe(10);

      expect(cleanRun.config.challengeRating).toBeGreaterThan(0.85);
      expect(cleanRun.config.challengeRating).toBeLessThanOrEqual(1);
      expect(timeoutRun.config.challengeRating).toBeLessThan(0.25);
      expect(cleanRun.config.challengeRating).toBeGreaterThan(
        timeoutRun.config.challengeRating,
      );

      expect(computeFactorCraftAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeFactorCraftAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('pause safety, scoring, and normalizedResult bounds', () => {
    it('freezes remaining time across pause/resume and excludes paused gap from solveMs', () => {
      let state = createInitialFactorCraftState();
      state = factorCraftReducer(state, {
        type: 'start-session',
        sessionId: 'pause-g',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });

      const round = state.rounds[0];
      const initialLimit = round.timeLimitMs;

      state = factorCraftReducer(state, { type: 'pause', nowMs: 2_500 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

      // Resume 20 seconds later; remaining time is preserved and solveMs counts only active time.
      state = factorCraftReducer(state, { type: 'resume', nowMs: 22_500 });
      expect(state.paused).toBe(false);

      state = factorCraftReducer(state, {
        type: 'tap-gear',
        gearIndex: round.solutionIndices[0],
        nowMs: 23_000,
      });
      state = factorCraftReducer(state, {
        type: 'tap-gear',
        gearIndex: round.solutionIndices[1],
        nowMs: 23_500,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.solveMs).toBe(2_500);
    });

    it('rewards clean solves and 9-gear racks, and keeps normalizedResult in [0, 1]', () => {
      const round6 = generateAdaptiveFactorCraftRound('pts-1', 0, 0);
      const round9 = generateAdaptiveFactorCraftRound('pts-1', 0, 5);
      const pClean6 = computePointsForClearedRound(round6, 2500, 1, 0);
      const pDirty6 = computePointsForClearedRound(round6, 2500, 1, 2);
      const pClean9 = computePointsForClearedRound(round9, 2500, 1, 0);
      expect(pClean6).toBeGreaterThan(pDirty6);
      expect(pClean9).toBeGreaterThan(pClean6);

      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            roundsCleared: cfg.rounds,
            cleanSolves: cfg.rounds,
            bestStreak: cfg.rounds,
            solveTimesMs: [1200, 1500, 1700],
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            roundsCleared: 0,
            timeoutCount: cfg.rounds,
          },
          cfg,
        ),
        computeSessionSummary(createEmptyStats(), cfg, 1.5),
        computeSessionSummary(createEmptyStats(), cfg, -0.5),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }

      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[2].normalizedResult).toBe(0);
      expect(cases[3].normalizedResult).toBe(1);
      expect(cases[4].normalizedResult).toBe(0);
    });
  });
});
