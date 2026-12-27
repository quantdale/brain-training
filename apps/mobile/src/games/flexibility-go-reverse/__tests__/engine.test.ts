import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  DIRECTION_DESCRIPTORS,
  GAME_ID,
  REVERSE_TRAIL_ADAPTIVE_LEVELS,
  REVERSE_TRAIL_ADAPTIVE_START_LEVEL,
  computePointsForClearedRound,
  computeReverseTrailAdaptiveChallengeRating,
  computeSessionSummary,
  createEmptyStats,
  createInitialReverseTrailState,
  createReverseTrailStaircase,
  difficultyConfigFor,
  generateAdaptiveReverseTrailRound,
  generateReverseTrailSession,
  getReverseTrailAdaptiveLevel,
  isPerseverationTap,
  meanOf,
  oppositeDirection,
  reverseTrailReducer,
  sortStonesForDirection,
  stepReverseTrailStaircase,
  type ReverseTrailRound,
  type ReverseTrailState,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: ReverseTrailRound, prev: ReverseTrailRound | null) {
  expect(DIRECTION_DESCRIPTORS[round.direction]).toBeDefined();
  expect(round.stones.length).toBeGreaterThanOrEqual(3);
  expect(round.stones.length).toBeLessThanOrEqual(5);

  // Strictly distinct integers per round.
  expect(new Set(round.stones).size).toBe(round.stones.length);
  for (const val of round.stones) {
    expect(Number.isInteger(val)).toBe(true);
  }

  // Exact ascending or descending expectedOrder matching stones multiset.
  expect(round.expectedOrder).toHaveLength(round.stones.length);
  expect(round.expectedOrder).toEqual(sortStonesForDirection(round.stones, round.direction));
  for (let i = 1; i < round.expectedOrder.length; i += 1) {
    if (round.direction === 'ascending') {
      expect(round.expectedOrder[i]).toBeGreaterThan(round.expectedOrder[i - 1]);
    } else {
      expect(round.expectedOrder[i]).toBeLessThan(round.expectedOrder[i - 1]);
    }
  }

  // Stones are shuffled and never trivially already sorted in the target direction.
  expect(round.stones).not.toEqual(round.expectedOrder);

  // Opposite-direction starting stone is the last stone of expectedOrder.
  expect(round.oppositeFirstStone).toBe(round.expectedOrder[round.expectedOrder.length - 1]);
  expect(round.includesNegatives).toBe(round.stones.some((n) => n < 0));
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(4800);

  if (prev === null) {
    expect(round.trialKind).toBe('opening');
    expect(round.isDirectionFlip).toBe(false);
    expect(round.isDirectionStay).toBe(false);
  } else {
    const flipped = prev.direction !== round.direction;
    expect(round.trialKind).toBe(flipped ? 'switch' : 'stay');
    expect(round.isDirectionFlip).toBe(flipped);
    expect(round.isDirectionStay).toBe(!flipped);
  }
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'all-correct' | 'perseveration-all-wrong',
): ReverseTrailState {
  let state = createInitialReverseTrailState();
  state = reverseTrailReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = reverseTrailReducer(state, {
    type: 'start-session',
    sessionId: 'sim-reverse-trail-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round, i > 0 ? state.rounds[i - 1] : null);

    if (mode === 'all-correct') {
      for (const stone of round.expectedOrder) {
        now += 420;
        state = reverseTrailReducer(state, { type: 'tap-stone', value: stone, nowMs: now });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
    } else {
      now += 650;
      state = reverseTrailReducer(state, {
        type: 'tap-stone',
        value: round.oppositeFirstStone,
        nowMs: now,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('wrong');
      expect(state.lastFeedback?.isPerseveration).toBe(true);
    }

    now += 400;
    state = reverseTrailReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and sorting with negatives', () => {
    it('exports packed version numbers and valid configs for all 5 difficulties', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.rounds) && cfg.rounds > 0).toBe(true);
        expect([3, 4, 5]).toContain(cfg.stoneCount);
        expect(cfg.flipRate).toBeGreaterThanOrEqual(0.35);
        expect(cfg.flipRate).toBeLessThanOrEqual(0.75);
        expect(cfg.roundLimitMs).toBeGreaterThanOrEqual(6200);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(8);
      expect(difficultyConfigFor('normal').rounds).toBe(10);
      expect(difficultyConfigFor('hard').rounds).toBe(12);
      expect(difficultyConfigFor('expert').rounds).toBe(14);
      expect(difficultyConfigFor('adaptive').rounds).toBe(10);
    });

    it('sorts positive and negative integers accurately in ascending and descending order', () => {
      const signed = [9, -12, 15, -4, 3];
      expect(sortStonesForDirection(signed, 'ascending')).toEqual([-12, -4, 3, 9, 15]);
      expect(sortStonesForDirection(signed, 'descending')).toEqual([15, 9, 3, -4, -12]);
      expect(oppositeDirection('ascending')).toBe('descending');
      expect(oppositeDirection('descending')).toBe('ascending');
      expect(meanOf([])).toBeNull();
      expect(meanOf([1200, 1501])).toBe(1351);
    });
  });

  describe('deterministic generation across all 5 difficulties and all 7 adaptive tiers', () => {
    it('produces identical sessions for the same seed and enforces distinctness + direction flips', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateReverseTrailSession('aurora-trail-1', level);
        const second = generateReverseTrailSession('aurora-trail-1', level);
        const other = generateReverseTrailSession('aurora-trail-2', level);

        expect(first).toEqual(second);
        expect(first.rounds).toHaveLength(first.config.rounds);
        expect(first.rounds.map((r) => `${r.direction}:${r.stones.join(',')}`)).not.toEqual(
          other.rounds.map((r) => `${r.direction}:${r.stones.join(',')}`),
        );

        let flipCount = 0;
        let negativeRounds = 0;
        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null);
          if (round.isDirectionFlip) flipCount += 1;
          if (round.includesNegatives) negativeRounds += 1;
        }
        expect(flipCount).toBeGreaterThan(0);
        if (first.config.allowNegatives) {
          expect(negativeRounds).toBe(first.rounds.length);
        } else {
          expect(negativeRounds).toBe(0);
        }
      }
    });

    it('scales all 7 adaptive tiers (0..6) cleanly across stoneCount, flipRate, negatives, roundLimitMs, and challengeRating', () => {
      expect(REVERSE_TRAIL_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(REVERSE_TRAIL_ADAPTIVE_START_LEVEL).toBe(2);
      expect(REVERSE_TRAIL_ADAPTIVE_LEVELS.map((l) => l.stoneCount)).toEqual([
        3, 4, 4, 4, 5, 5, 5,
      ]);

      expect(getReverseTrailAdaptiveLevel(0)).toMatchObject({
        level: 0,
        stoneCount: 3,
        flipRate: 0.35,
        allowNegatives: false,
        roundLimitMs: 11000,
        challengeRating: 0.22,
      });
      expect(getReverseTrailAdaptiveLevel(6)).toMatchObject({
        level: 6,
        stoneCount: 5,
        flipRate: 0.75,
        allowNegatives: true,
        roundLimitMs: 6200,
        challengeRating: 0.94,
      });

      for (let lvl = 0; lvl < REVERSE_TRAIL_ADAPTIVE_LEVELS.length; lvl += 1) {
        const tier = getReverseTrailAdaptiveLevel(lvl);
        expect(tier.allowNegatives).toBe(lvl >= 4);
        if (lvl > 0) {
          const prev = getReverseTrailAdaptiveLevel(lvl - 1);
          expect(tier.flipRate).toBeGreaterThan(prev.flipRate);
          expect(tier.roundLimitMs).toBeLessThan(prev.roundLimitMs);
          expect(tier.challengeRating).toBeGreaterThan(prev.challengeRating);
        }

        const rA = generateAdaptiveReverseTrailRound('tier-seed', lvl, lvl, []);
        const rB = generateAdaptiveReverseTrailRound('tier-seed', lvl, lvl, []);
        expect(rA).toEqual(rB);
        assertRoundInvariants(rA, null);
        expect(rA.stones).toHaveLength(tier.stoneCount);
        expect(rA.includesNegatives).toBe(lvl >= 4);
        if (lvl >= 4) {
          expect(rA.stones.some((v) => v < 0)).toBe(true);
          expect(rA.stones.some((v) => v > 0)).toBe(true);
        }
      }
    });
  });

  describe('perseveration-error detection and staircase stepping', () => {
    it('detects perseveration errors only on step 0 when tapping the opposite-direction starting stone', () => {
      const descFlipRound: ReverseTrailRound = {
        index: 2,
        direction: 'descending',
        stones: [-12, 9, -4, 15, 3],
        expectedOrder: [15, 9, 3, -4, -12],
        oppositeFirstStone: -12,
        trialKind: 'switch',
        isDirectionFlip: true,
        isDirectionStay: false,
        includesNegatives: true,
        timeLimitMs: 7600,
      };

      // Tapping lowest stone (-12) immediately on DESCENDING is a perseveration error.
      expect(isPerseverationTap(descFlipRound, 0, -12)).toBe(true);
      // Tapping a middle wrong stone (9 or -4) on step 0 is a regular miss, not perseveration.
      expect(isPerseverationTap(descFlipRound, 0, 9)).toBe(false);
      expect(isPerseverationTap(descFlipRound, 0, -4)).toBe(false);
      // After already starting the trail (step >= 1), tapping -12 is not a first-tap perseveration.
      expect(isPerseverationTap(descFlipRound, 1, -12)).toBe(false);
    });

    it('steps 2-up-1-down staircase cleanly and clamps at [0, 6]', () => {
      let sc = createReverseTrailStaircase(REVERSE_TRAIL_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepReverseTrailStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepReverseTrailStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepReverseTrailStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.reversals).toBe(1);

      let atMax = createReverseTrailStaircase(6);
      atMax = stepReverseTrailStaircase(stepReverseTrailStaircase(atMax, true), true);
      expect(atMax.level).toBe(6);

      const atMin = stepReverseTrailStaircase(createReverseTrailStaircase(0), false);
      expect(atMin.level).toBe(0);
    });

    it('climbs to level 6 on perfect adaptive runs and drops to level 0 on perseveration misses', () => {
      const high = runAdaptiveReducerSession('adaptive-trail-7', 'all-correct');
      const low = runAdaptiveReducerSession('adaptive-trail-7', 'perseveration-all-wrong');

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.stoneCount).toBe(5);
      expect(high.config.allowNegatives).toBe(true);
      expect(low.config.stoneCount).toBe(3);
      expect(low.config.allowNegatives).toBe(false);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(0.94);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.22);
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      const highSummary = computeSessionSummary(high.stats, high.config);
      expect(highSummary.accuracy).toBe(1);
      expect(highSummary.switchAccuracy).toBe(1);
      expect(highSummary.perseverationErrors).toBe(0);
      expect(highSummary.meanRoundMs).toBeGreaterThan(0);

      const lowSummary = computeSessionSummary(low.stats, low.config);
      expect(lowSummary.accuracy).toBe(0);
      expect(lowSummary.switchAccuracy).toBe(0);
      expect(lowSummary.perseverationErrors).toBe(10);
      expect(lowSummary.meanRoundMs).toBeNull();

      expect(computeReverseTrailAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.8);
      expect(computeReverseTrailAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('reducer lifecycle, pause safety, timeout, and normalized [0, 1] bounds', () => {
    it('handles partial stone progress, pause/resume timing, timeout, and persist states', () => {
      let state = createInitialReverseTrailState();
      state = reverseTrailReducer(state, { type: 'tutorial-open' });
      expect(state.tutorialOpen).toBe(true);
      state = reverseTrailReducer(state, { type: 'tutorial-close' });
      expect(state.tutorialOpen).toBe(false);

      state = reverseTrailReducer(state, {
        type: 'start-session',
        sessionId: 'lifecycle-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'lifecycle-seed',
      });
      const r0 = state.rounds[0];

      // Tap first stone correctly -> remains playing with 1 cleared stone.
      state = reverseTrailReducer(state, {
        type: 'tap-stone',
        value: r0.expectedOrder[0],
        nowMs: 1_600,
      });
      expect(state.phase).toBe('playing');
      expect(state.tappedStones).toEqual([r0.expectedOrder[0]]);

      // Duplicate tap on already cleared stone is ignored.
      const beforeDup = state;
      state = reverseTrailReducer(state, {
        type: 'tap-stone',
        value: r0.expectedOrder[0],
        nowMs: 1_700,
      });
      expect(state).toBe(beforeDup);

      // Pause freezes remaining time; resuming excludes the 10s pause gap.
      state = reverseTrailReducer(state, { type: 'pause', nowMs: 2_000 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(r0.timeLimitMs - 1_000);

      state = reverseTrailReducer(state, { type: 'resume', nowMs: 12_000 });
      expect(state.paused).toBe(false);

      // Complete remaining stones on round 0.
      let t = 12_400;
      for (let i = 1; i < r0.expectedOrder.length; i += 1) {
        state = reverseTrailReducer(state, {
          type: 'tap-stone',
          value: r0.expectedOrder[i],
          nowMs: t,
        });
        t += 300;
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      // Round 0 active duration excludes the 10_000ms pause gap.
      expect(state.lastFeedback?.roundMs).toBe(
        1_000 + 400 + (r0.expectedOrder.length - 2) * 300,
      );

      // Advance to round 1 and trigger timeout.
      state = reverseTrailReducer(state, { type: 'advance-round', nowMs: 14_000 });
      expect(state.phase).toBe('playing');
      expect(state.roundIndex).toBe(1);
      expect(state.tappedStones).toEqual([]);

      state = reverseTrailReducer(state, { type: 'round-timeout', nowMs: 25_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);

      // Persist lifecycle transitions.
      state = reverseTrailReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(state.phase).toBe('results');
      expect(state.forced).toBe(true);

      state = reverseTrailReducer(state, { type: 'persist-started' });
      expect(state.persistState).toBe('started');
      state = reverseTrailReducer(state, { type: 'persist-failed', xp: 40, error: 'DB locked' });
      expect(state.persistState).toBe('failed');
      expect(state.lastError).toBe('DB locked');
      state = reverseTrailReducer(state, { type: 'persist-succeeded', xp: 45, coins: 12 });
      expect(state.persistState).toBe('succeeded');
      expect(state.persistedXp).toBe(45);
      expect(state.persistedCoins).toBe(12);
    });

    it('awards flip and negative bonuses and clamps accuracy and normalizedResult to [0, 1]', () => {
      const stayRound: ReverseTrailRound = {
        index: 1,
        direction: 'ascending',
        stones: [9, 3, 14, 6],
        expectedOrder: [3, 6, 9, 14],
        oppositeFirstStone: 14,
        trialKind: 'stay',
        isDirectionFlip: false,
        isDirectionStay: true,
        includesNegatives: false,
        timeLimitMs: 9200,
      };
      const flipNegRound: ReverseTrailRound = {
        ...stayRound,
        index: 2,
        direction: 'descending',
        stones: [-8, 12, -2, 5, 1],
        expectedOrder: [12, 5, 1, -2, -8],
        oppositeFirstStone: -8,
        trialKind: 'switch',
        isDirectionFlip: true,
        isDirectionStay: false,
        includesNegatives: true,
      };

      expect(computePointsForClearedRound(flipNegRound, 2500, 2)).toBeGreaterThan(
        computePointsForClearedRound(stayRound, 2500, 2),
      );

      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            switchCorrect: 7,
            switchTotal: 7,
            bestStreak: cfg.rounds,
            roundTimesMs: [1200, 1300, 1350],
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: 0,
            timeoutCount: cfg.rounds,
          },
          cfg,
        ),
        computeSessionSummary(createEmptyStats(), cfg, 1.5),
        computeSessionSummary(createEmptyStats(), cfg, -0.5),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.accuracy)).toBe(true);
        expect(summary.accuracy).toBeGreaterThanOrEqual(0);
        expect(summary.accuracy).toBeLessThanOrEqual(1);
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
