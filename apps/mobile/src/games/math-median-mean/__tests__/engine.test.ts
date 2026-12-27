import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  BALANCE_POINT_ADAPTIVE_LEVELS,
  BALANCE_POINT_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  STAT_METRICS,
  balancePointReducer,
  computeBalancePointAdaptiveChallengeRating,
  computeMean,
  computeMedian,
  computeMetric,
  computePointsForCorrectRound,
  computeRange,
  computeSessionSummary,
  createBalancePointStaircase,
  createEmptyStats,
  createInitialBalancePointState,
  difficultyConfigFor,
  formatSignedInteger,
  generateAdaptiveBalancePointRound,
  generateBalancePointSession,
  getBalancePointAdaptiveLevel,
  meanOf,
  metricBadgeFor,
  stepBalancePointAdaptiveStaircase,
  type BalancePointRound,
  type BalancePointState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function isSortedAscending(values: readonly number[]): boolean {
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < values[i - 1]) return false;
  }
  return true;
}

function isMonotonic(values: readonly number[]): boolean {
  let asc = true;
  let desc = true;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < values[i - 1]) asc = false;
    if (values[i] > values[i - 1]) desc = false;
  }
  return asc || desc;
}

function assertRoundInvariants(round: BalancePointRound) {
  expect(round.stones.length).toBeGreaterThanOrEqual(3);
  expect(round.stones.length).toBeLessThanOrEqual(7);
  expect(round.sortedStones.length).toBe(round.stones.length);
  expect(isSortedAscending(round.sortedStones)).toBe(true);

  const sum = round.stones.reduce((acc, n) => acc + n, 0);
  expect(sum % round.stones.length).toBe(0);

  const mean = computeMean(round.stones);
  const median = computeMedian(round.stones);
  const range = computeRange(round.stones);

  expect(Number.isInteger(mean)).toBe(true);
  expect(Number.isInteger(median)).toBe(true);
  expect(Number.isInteger(range)).toBe(true);

  expect(round.meanValue).toBe(mean);
  expect(round.medianValue).toBe(median);
  expect(round.rangeValue).toBe(range);
  expect(round.answer).toBe(computeMetric(round.stones, round.metric));
  expect(Number.isInteger(round.answer)).toBe(true);

  // Strictly 4 unique integer choices containing the exact answer at correctIndex.
  expect(round.options).toHaveLength(4);
  expect(new Set(round.options).size).toBe(4);
  for (const option of round.options) {
    expect(Number.isInteger(option)).toBe(true);
  }
  expect(round.correctIndex).toBeGreaterThanOrEqual(0);
  expect(round.correctIndex).toBeLessThan(4);
  expect(round.options[round.correctIndex]).toBe(round.answer);

  expect(round.metricBadge).toBe(metricBadgeFor(round.metric));
  expect(round.shortcut.length).toBeGreaterThan(0);
  expect(round.roundLimitMs).toBeGreaterThanOrEqual(9500);
  expect(round.roundLimitMs).toBeLessThanOrEqual(15000);
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'correct' | 'wrong' | 'timeout',
): BalancePointState {
  let state = createInitialBalancePointState();
  state = balancePointReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = balancePointReducer(state, {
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

    if (mode === 'correct') {
      now += 1_800;
      state = balancePointReducer(state, {
        type: 'answer',
        optionIndex: round.correctIndex,
        nowMs: now,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
    } else if (mode === 'wrong') {
      now += 2_200;
      const wrongIdx = (round.correctIndex + 1) % round.options.length;
      state = balancePointReducer(state, {
        type: 'answer',
        optionIndex: wrongIdx,
        nowMs: now,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('wrong');
    } else {
      now += round.roundLimitMs + 50;
      state = balancePointReducer(state, { type: 'round-timeout', nowMs: now });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
    }

    now += 900;
    state = balancePointReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('exact integer statistics helpers and version metadata', () => {
    it('computes exact mean, median (odd and even), and range including negative stones', () => {
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      // Odd length
      expect(computeMean([2, 6, 10])).toBe(6);
      expect(computeMedian([10, 4, 7])).toBe(7);
      expect(computeRange([10, 4, 7])).toBe(6);

      // Even length with exact integer median
      expect(computeMean([4, 6, 10, 12])).toBe(8);
      expect(computeMedian([12, 4, 10, 6])).toBe(8);
      expect(computeRange([12, 4, 10, 6])).toBe(8);

      // Negative values
      expect(computeMean([-6, 0, 6, 12])).toBe(3);
      expect(computeMedian([12, -6, 6, 0])).toBe(3);
      expect(computeRange([12, -6, 6, 0])).toBe(18);

      expect(computeMetric([4, 7, 10], 'mean')).toBe(7);
      expect(computeMetric([4, 7, 10], 'median')).toBe(7);
      expect(computeMetric([4, 7, 10], 'range')).toBe(6);

      expect(formatSignedInteger(7)).toBe('7');
      expect(formatSignedInteger(-4)).toBe('\u22124');
      expect(meanOf([])).toBeNull();
      expect(meanOf([1200, 1801])).toBe(1501);
    });

    it('provides valid difficultyConfigFor profiles for all 5 difficulties', () => {
      const expectedRounds: Record<DifficultyLevel, number> = {
        easy: 8,
        normal: 10,
        hard: 12,
        expert: 12,
        adaptive: 10,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBe(expectedRounds[level]);
        expect(cfg.roundLimitMs).toBeGreaterThanOrEqual(9500);
        expect(cfg.roundLimitMs).toBeLessThanOrEqual(15000);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('deterministic generation, exactness, and 4 unique choices across all tiers', () => {
    it('generates identical deterministic sessions for the same seed and distinct sessions for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateBalancePointSession('scale-seed-1', level);
        const second = generateBalancePointSession('scale-seed-1', level);
        const other = generateBalancePointSession('scale-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds).toHaveLength(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.metric}:${r.stones.join(',')}:${r.options.join(',')}`),
        ).not.toEqual(
          other.rounds.map((r) => `${r.metric}:${r.stones.join(',')}:${r.options.join(',')}`),
        );

        const seenMetrics = new Set(first.rounds.map((r) => r.metric));
        for (const metric of STAT_METRICS) {
          expect(seenMetrics.has(metric)).toBe(true);
        }

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('enforces exact tier envelopes across all 7 adaptive tiers (0..6)', () => {
      expect(BALANCE_POINT_ADAPTIVE_LEVELS).toHaveLength(7);

      const expectedLimits = [15000, 14000, 13000, 12000, 11200, 10300, 9500];
      const expectedRatings = [0.22, 0.34, 0.46, 0.58, 0.7, 0.82, 0.94];
      let level6NegativesSeen = 0;

      for (let lvl = 0; lvl < BALANCE_POINT_ADAPTIVE_LEVELS.length; lvl += 1) {
        const tierCfg = getBalancePointAdaptiveLevel(lvl);
        expect(tierCfg.roundLimitMs).toBe(expectedLimits[lvl]);
        expect(tierCfg.challengeRating).toBeCloseTo(expectedRatings[lvl], 5);

        for (let r = 0; r < 18; r += 1) {
          const round = generateAdaptiveBalancePointRound(`tier-seed-${r}`, r, lvl, []);
          assertRoundInvariants(round);
          expect(round.tierLevel).toBe(lvl);
          expect(round.roundLimitMs).toBe(tierCfg.roundLimitMs);
          expect(tierCfg.stoneCounts).toContain(round.stones.length);

          if (lvl <= 1) {
            expect(round.sortedDisplay).toBe(true);
            expect(isSortedAscending(round.stones)).toBe(true);
            expect(round.stones.length).toBeGreaterThanOrEqual(3);
            expect(round.stones.length).toBeLessThanOrEqual(5);
            for (const s of round.stones) {
              expect(s).toBeGreaterThanOrEqual(0);
            }
          } else {
            expect(round.sortedDisplay).toBe(false);
            expect(isMonotonic(round.stones)).toBe(false);
            expect(round.stones.length).toBeGreaterThanOrEqual(5);
            expect(round.stones.length).toBeLessThanOrEqual(7);
            expect(round.meanValue).not.toBe(round.medianValue);
            if (lvl < 6) {
              for (const s of round.stones) {
                expect(s).toBeGreaterThanOrEqual(0);
              }
            } else if (round.stones.some((s) => s < 0)) {
              level6NegativesSeen += 1;
            }
          }
        }
      }

      expect(level6NegativesSeen).toBeGreaterThan(0);
    });
  });

  describe('adaptive 2-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 2 consecutive passes, steps down on any miss, and clamps at bounds', () => {
      expect(BALANCE_POINT_ADAPTIVE_START_LEVEL).toBe(2);

      let sc = createBalancePointStaircase(2);
      sc = stepBalancePointAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepBalancePointAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepBalancePointAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      // Clamp upper and lower bounds.
      let top = createBalancePointStaircase(6);
      top = stepBalancePointAdaptiveStaircase(stepBalancePointAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(6);

      let bottom = createBalancePointStaircase(0);
      bottom = stepBalancePointAdaptiveStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('climbs to level 6 on clean runs and drops to level 0 on misses/timeouts', () => {
      const highRun = runAdaptiveReducerSession('adaptive-scale-seed', 'correct');
      const wrongRun = runAdaptiveReducerSession('adaptive-scale-seed', 'wrong');
      const timeoutRun = runAdaptiveReducerSession('adaptive-scale-seed', 'timeout');

      expect(highRun.phase).toBe('results');
      expect(wrongRun.phase).toBe('results');
      expect(timeoutRun.phase).toBe('results');

      expect(highRun.staircase.level).toBe(6);
      expect(wrongRun.staircase.level).toBe(0);
      expect(timeoutRun.staircase.level).toBe(0);

      expect(highRun.rounds[0].stones.length).toBe(5);
      expect(highRun.rounds[highRun.rounds.length - 1].stones.length).toBe(7);
      expect(wrongRun.rounds[wrongRun.rounds.length - 1].stones.length).toBe(3);

      expect(highRun.config.challengeRating).toBeGreaterThan(0.78);
      expect(highRun.config.challengeRating).toBeLessThanOrEqual(0.94);
      expect(wrongRun.config.challengeRating).toBeLessThan(0.3);
      expect(wrongRun.config.challengeRating).toBeGreaterThanOrEqual(0.22);
      expect(highRun.config.challengeRating).toBeGreaterThan(wrongRun.config.challengeRating);

      expect(computeBalancePointAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.8);
      expect(computeBalancePointAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('reducer lifecycle, per-metric accuracy, meanCorrectRtMs, and pause safety', () => {
    it('tracks meanCorrectRtMs, statAccuracy per metric, normalized [0, 1] accuracy, and pause-safe timers', () => {
      let state = createInitialBalancePointState();
      state = balancePointReducer(state, { type: 'tutorial-open' });
      expect(state.tutorialOpen).toBe(true);
      state = balancePointReducer(state, { type: 'tutorial-close' });
      expect(state.tutorialOpen).toBe(false);

      state = balancePointReducer(state, { type: 'select-difficulty', level: 'easy' });
      expect(state.difficulty).toBe('easy');
      expect(state.config.rounds).toBe(8);

      let now = 1_000;
      state = balancePointReducer(state, {
        type: 'start-session',
        sessionId: 'lifecycle-1',
        startedAtMs: now,
        nowMs: now,
        seed: 'lifecycle-seed',
      });

      // Round 0: pause for 15 seconds, then resume and answer correctly.
      const r0 = state.rounds[0];
      now += 1_200;
      state = balancePointReducer(state, { type: 'pause', nowMs: now });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(r0.roundLimitMs - 1_200);

      now += 15_000;
      state = balancePointReducer(state, { type: 'resume', nowMs: now });
      expect(state.paused).toBe(false);

      now += 800;
      state = balancePointReducer(state, {
        type: 'answer',
        optionIndex: r0.correctIndex,
        nowMs: now,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      // Paused 15s gap is excluded -> exact active reaction time = 2000ms.
      expect(state.lastFeedback?.reactionMs).toBe(2_000);

      now += 900;
      state = balancePointReducer(state, { type: 'advance-round', nowMs: now });

      // Round 1: answer incorrectly (must NOT pollute correctReactionTimesMs).
      const r1 = state.rounds[1];
      now += 4_500;
      state = balancePointReducer(state, {
        type: 'answer',
        optionIndex: (r1.correctIndex + 1) % 4,
        nowMs: now,
      });
      expect(state.lastFeedback?.kind).toBe('wrong');

      const summary = computeSessionSummary(state.stats, state.config);
      expect(summary.accuracy).toBeCloseTo(0.5, 5);
      expect(summary.meanCorrectRtMs).toBe(2_000);
      expect(summary.statAccuracy[r0.metric]).toBe(1);
      expect(summary.statAccuracy[r1.metric]).toBe(0);
      expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
      expect(summary.normalizedResult).toBeLessThanOrEqual(1);

      // Persist transitions
      state = balancePointReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(state.phase).toBe('results');
      expect(state.forced).toBe(true);

      state = balancePointReducer(state, { type: 'persist-started' });
      expect(state.persistState).toBe('started');
      state = balancePointReducer(state, { type: 'persist-failed', xp: 20, error: 'disk full' });
      expect(state.persistState).toBe('failed');
      expect(state.lastError).toBe('disk full');
      state = balancePointReducer(state, { type: 'persist-succeeded', xp: 45, coins: 12 });
      expect(state.persistState).toBe('succeeded');
      expect(state.persistedXp).toBe(45);
      expect(state.persistedCoins).toBe(12);
    });

    it('rewards higher-tier rounds and clamps normalizedResult strictly to [0, 1]', () => {
      const rEasy = generateAdaptiveBalancePointRound('pts-seed', 0, 0, []);
      const rHard = generateAdaptiveBalancePointRound('pts-seed', 0, 6, []);
      expect(computePointsForCorrectRound(rHard, 2_000, 2)).toBeGreaterThan(
        computePointsForCorrectRound(rEasy, 2_000, 2),
      );

      const cfg = difficultyConfigFor('normal');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            bestStreak: cfg.rounds,
            correctReactionTimesMs: [1200, 1400, 1500],
          },
          cfg,
        ),
        computeSessionSummary(createEmptyStats(), cfg, 1.4),
        computeSessionSummary(createEmptyStats(), cfg, -0.3),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
        expect(summary.accuracy).toBeGreaterThanOrEqual(0);
        expect(summary.accuracy).toBeLessThanOrEqual(1);
      }

      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[2].normalizedResult).toBe(1);
      expect(cases[3].normalizedResult).toBe(0);
    });
  });
});
