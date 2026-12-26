import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  SUM_FORGE_ADAPTIVE_LEVELS,
  SUM_FORGE_ADAPTIVE_START_LEVEL,
  computePointsForClearedRound,
  computeSessionSummary,
  computeSumForgeAdaptiveChallengeRating,
  createEmptyStats,
  createInitialSumForgeState,
  difficultyConfigFor,
  formatIngotValue,
  generateAdaptiveSumForgeRound,
  generateSumForgeSession,
  getSumForgeAdaptiveLevel,
  isValidSubsetMatch,
  meanOf,
  stepSumForgeAdaptiveStaircase,
  sumForgeReducer,
  sumSelectedIngots,
  type SumForgeRound,
  type SumForgeState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: SumForgeRound) {
  expect(round.tiles.length).toBe(round.cols * round.rows);
  expect(round.solutionIndices.length).toBeGreaterThanOrEqual(2);
  expect(round.solutionSize).toBe(round.solutionIndices.length);
  expect(round.target).toBeGreaterThan(0);

  // Solution indices must be unique, in-bounds, and sum exactly to target.
  const uniqueSol = new Set(round.solutionIndices);
  expect(uniqueSol.size).toBe(round.solutionIndices.length);
  const solSum = sumSelectedIngots(round.tiles, round.solutionIndices);
  expect(solSum).toBe(round.target);
  expect(isValidSubsetMatch(round.tiles, round.solutionIndices, round.target)).toBe(true);

  // No single tile may equal target or be zero.
  for (let i = 0; i < round.tiles.length; i += 1) {
    const tile = round.tiles[i];
    expect(tile.index).toBe(i);
    expect(tile.value).not.toBe(0);
    expect(tile.value).not.toBe(round.target);
    expect(isValidSubsetMatch(round.tiles, [i], round.target)).toBe(false);
  }

  expect(round.hasNegativeIngots).toBe(round.tiles.some((t) => t.value < 0));
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(10000);
}

function runAdaptiveReducerSession(seed: string, clearRounds: boolean): SumForgeState {
  let state = createInitialSumForgeState();
  state = sumForgeReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = sumForgeReducer(state, {
    type: 'start-session',
    sessionId: 'sim-forge',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    if (clearRounds) {
      for (let k = 0; k < round.solutionIndices.length; k += 1) {
        now += 750;
        state = sumForgeReducer(state, {
          type: 'toggle-ingot',
          tileIndex: round.solutionIndices[k],
          nowMs: now,
        });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('cleared');
    } else {
      now += round.timeLimitMs + 50;
      state = sumForgeReducer(state, { type: 'round-timeout', nowMs: now });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
    }

    now += 600;
    state = sumForgeReducer(state, { type: 'advance-round', nowMs: now });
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
        easy: 8,
        normal: 9,
        hard: 10,
        expert: 10,
        adaptive: 10,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBe(expectedRounds[level]);
        expect(cfg.cols === 3 || cfg.cols === 4).toBe(true);
        expect(cfg.rows).toBe(3);
        expect(cfg.roundTimeMs).toBeGreaterThanOrEqual(14000);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('formats positive and negative ingots cleanly and computes means', () => {
      expect(formatIngotValue(12)).toBe('12');
      expect(formatIngotValue(-4)).toBe('\u22124');
      expect(meanOf([])).toBeNull();
      expect(meanOf([2000, 3001])).toBe(2501);
    });
  });

  describe('deterministic solvable-by-construction generation', () => {
    it('produces identical sessions for the same seed and distinct boards for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateSumForgeSession('forge-seed-1', level);
        const second = generateSumForgeSession('forge-seed-1', level);
        const other = generateSumForgeSession('forge-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.target}:${r.tiles.map((t) => t.value).join(',')}`)).not.toEqual(
          other.rounds.map((r) => `${r.target}:${r.tiles.map((t) => t.value).join(',')}`),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('satisfies grid, cardinality, value-range, and cooling-ingot specs across all 7 adaptive tiers', () => {
      for (const tierCfg of SUM_FORGE_ADAPTIVE_LEVELS) {
        for (let r = 0; r < 5; r += 1) {
          const round = generateAdaptiveSumForgeRound(`tier-check-${r}`, r, tierCfg.level);
          assertRoundInvariants(round);
          expect(round.cols).toBe(tierCfg.cols);
          expect(round.rows).toBe(tierCfg.rows);
          expect(round.solutionSize).toBeGreaterThanOrEqual(tierCfg.minSolutionSize);
          expect(round.solutionSize).toBeLessThanOrEqual(tierCfg.maxSolutionSize);
          expect(round.timeLimitMs).toBe(tierCfg.roundTimeMs);

          const negCount = round.tiles.filter((t) => t.value < 0).length;
          expect(negCount).toBeGreaterThanOrEqual(tierCfg.minNegativeIngots);
          expect(negCount).toBeLessThanOrEqual(tierCfg.maxNegativeIngots);
        }
      }
    });
  });

  describe('subset matching, toggle, clear, and any-valid-subset acceptance', () => {
    it('wins immediately on ANY valid subset of >= 2 ingots summing to target, even if different from canonical solutionIndices', () => {
      let state = createInitialSumForgeState();
      state = sumForgeReducer(state, {
        type: 'start-session',
        sessionId: 'alt-subset',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'alt-seed',
      });

      // Inject a controlled board where target = 15 has TWO valid subsets: {0, 1} (6+9) and {2, 3} (4+11).
      const customRound: SumForgeRound = {
        index: 0,
        cols: 3,
        rows: 3,
        target: 15,
        tiles: [
          { id: 'ingot-0', index: 0, value: 6 },
          { id: 'ingot-1', index: 1, value: 9 },
          { id: 'ingot-2', index: 2, value: 4 },
          { id: 'ingot-3', index: 3, value: 11 },
          { id: 'ingot-4', index: 4, value: 2 },
          { id: 'ingot-5', index: 5, value: 3 },
          { id: 'ingot-6', index: 6, value: 5 },
          { id: 'ingot-7', index: 7, value: 8 },
          { id: 'ingot-8', index: 8, value: 12 },
        ],
        solutionIndices: [0, 1],
        solutionSize: 2,
        hasNegativeIngots: false,
        timeLimitMs: 15000,
        tierLevel: 1,
      };
      state = { ...state, rounds: [customRound] };

      // Toggle an ingot on and off, then clear.
      state = sumForgeReducer(state, { type: 'toggle-ingot', tileIndex: 4, nowMs: 1_500 });
      expect(state.selectedIndices).toEqual([4]);
      state = sumForgeReducer(state, { type: 'toggle-ingot', tileIndex: 4, nowMs: 1_700 });
      expect(state.selectedIndices).toEqual([]);

      state = sumForgeReducer(state, { type: 'toggle-ingot', tileIndex: 8, nowMs: 1_900 });
      state = sumForgeReducer(state, { type: 'clear-selection' });
      expect(state.selectedIndices).toEqual([]);
      expect(state.stats.clearPresses).toBe(1);

      // Select the ALTERNATIVE valid subset {2, 3} (4 + 11 = 15).
      state = sumForgeReducer(state, { type: 'toggle-ingot', tileIndex: 2, nowMs: 2_200 });
      expect(state.phase).toBe('playing');
      state = sumForgeReducer(state, { type: 'toggle-ingot', tileIndex: 3, nowMs: 2_800 });

      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('cleared');
      expect(state.lastFeedback?.selectedIndices).toEqual([2, 3]);
      expect(state.stats.roundsCleared).toBe(1);
      expect(state.stats.streak).toBe(1);
      expect(state.stats.score).toBeGreaterThan(0);
    });
  });

  describe('real adaptive 2-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 2 consecutive clears and steps down immediately on a timeout', () => {
      expect(SUM_FORGE_ADAPTIVE_START_LEVEL).toBe(2);

      const s1 = stepSumForgeAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepSumForgeAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepSumForgeAdaptiveStaircase(3, 1, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      // Boundary clamping.
      expect(
        stepSumForgeAdaptiveStaircase(SUM_FORGE_ADAPTIVE_LEVELS.length - 1, 1, true),
      ).toEqual({ nextLevel: SUM_FORGE_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepSumForgeAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('climbs to tier 6 on high accuracy and drops to tier 0 on timeouts with dynamic challengeRating', () => {
      const high = runAdaptiveReducerSession('adaptive-forge-9', true);
      const low = runAdaptiveReducerSession('adaptive-forge-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(SUM_FORGE_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      // High run progresses from 3×3 into 4×3 with negative cooling ingots.
      expect(high.rounds[0].cols).toBe(3);
      expect(high.rounds[high.rounds.length - 1].cols).toBe(4);
      expect(high.rounds[high.rounds.length - 1].hasNegativeIngots).toBe(true);
      expect(low.rounds[low.rounds.length - 1].cols).toBe(3);
      expect(low.rounds[low.rounds.length - 1].hasNegativeIngots).toBe(false);

      // Dynamic challengeRating stays strictly in [0, 1] and reflects actual progression.
      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getSumForgeAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeSumForgeAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeSumForgeAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('pause safety, scoring, and normalizedResult bounds', () => {
    it('freezes remaining time across pause/resume and excludes paused gap from solveMs', () => {
      let state = createInitialSumForgeState();
      state = sumForgeReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });

      const round = state.rounds[0];
      const initialLimit = round.timeLimitMs;

      state = sumForgeReducer(state, { type: 'pause', nowMs: 2_500 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

      // Resume 20 seconds later; remaining window is preserved and solveMs counts only active time.
      state = sumForgeReducer(state, { type: 'resume', nowMs: 22_500 });
      expect(state.paused).toBe(false);

      let now = 22_500;
      for (const idx of round.solutionIndices) {
        now += 500;
        state = sumForgeReducer(state, { type: 'toggle-ingot', tileIndex: idx, nowMs: now });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.solveMs).toBe(1_500 + round.solutionIndices.length * 500);
    });

    it('rewards larger grids, cooling ingots, and speed, and keeps normalizedResult in [0, 1]', () => {
      const round3x3 = generateAdaptiveSumForgeRound('pts-1', 0, 0);
      const round4x3Neg = generateAdaptiveSumForgeRound('pts-1', 0, 5);
      const pSmall = computePointsForClearedRound(round3x3, 3000, 1, 2);
      const pHard = computePointsForClearedRound(round4x3Neg, 3000, 1, 4);
      expect(pHard).toBeGreaterThan(pSmall);

      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            roundsCleared: cfg.rounds,
            bestStreak: cfg.rounds,
            solveTimesMs: [1500, 1800, 2000],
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
