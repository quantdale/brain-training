import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  FLANKER_ADAPTIVE_LEVELS,
  FLANKER_ADAPTIVE_START_LEVEL,
  GAME_ID,
  SKY_VIEWBOX_HEIGHT,
  SKY_VIEWBOX_WIDTH,
  beaconDriftReducer,
  computeFlankerAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createEmptyStats,
  createInitialBeaconDriftState,
  difficultyConfigFor,
  directionLabel,
  directionRotationDeg,
  generateAdaptiveFlankerRound,
  generateFlankerSession,
  getFlankerAdaptiveLevel,
  meanOf,
  oppositeDirection,
  stepFlankerAdaptiveStaircase,
  type BeaconDriftState,
  type FlankerRound,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: FlankerRound) {
  expect(round.gliders.length).toBe(5);
  const leaders = round.gliders.filter((g) => g.isLeader);
  const flankers = round.gliders.filter((g) => !g.isLeader);
  expect(leaders.length).toBe(1);
  expect(flankers.length).toBe(4);
  expect(round.gliders[2].isLeader).toBe(true);
  expect(round.leaderPos).toEqual({ x: leaders[0].x, y: leaders[0].y });

  for (const glider of round.gliders) {
    expect(glider.x).toBeGreaterThanOrEqual(0);
    expect(glider.x).toBeLessThanOrEqual(SKY_VIEWBOX_WIDTH);
    expect(glider.y).toBeGreaterThanOrEqual(0);
    expect(glider.y).toBeLessThanOrEqual(SKY_VIEWBOX_HEIGHT);
  }

  const expected = round.isInverse
    ? oppositeDirection(round.leaderDirection)
    : round.leaderDirection;
  expect(round.expectedDirection).toBe(expected);
  expect(round.isCongruent).toBe(round.flankerDirection === round.leaderDirection);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1250);
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): BeaconDriftState {
  let state = createInitialBeaconDriftState();
  state = beaconDriftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = beaconDriftReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    const rtMs = round.isCongruent ? 420 : 580;
    now += rtMs;
    const direction = answerCorrectly
      ? round.expectedDirection
      : oppositeDirection(round.expectedDirection);
    state = beaconDriftReducer(state, { type: 'answer', direction, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = beaconDriftReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles and helpers', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.rounds) && cfg.rounds > 0).toBe(true);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1250).toBe(true);
        expect(cfg.incongruentRate).toBeGreaterThanOrEqual(0);
        expect(cfg.incongruentRate).toBeLessThanOrEqual(1);
        expect(cfg.inverseRate).toBeGreaterThanOrEqual(0);
        expect(cfg.inverseRate).toBeLessThanOrEqual(1);
        expect(cfg.formations.length).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('maps opposite directions, rotations, labels, and means accurately', () => {
      expect(oppositeDirection('up')).toBe('down');
      expect(oppositeDirection('down')).toBe('up');
      expect(oppositeDirection('left')).toBe('right');
      expect(oppositeDirection('right')).toBe('left');

      expect(directionRotationDeg('up')).toBe(0);
      expect(directionRotationDeg('right')).toBe(90);
      expect(directionRotationDeg('down')).toBe(180);
      expect(directionRotationDeg('left')).toBe(270);

      expect(directionLabel('up')).toBe('Up');
      expect(directionLabel('down')).toBe('Down');
      expect(directionLabel('left')).toBe('Left');
      expect(directionLabel('right')).toBe('Right');

      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed and distinct flocks for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateFlankerSession('canyon-seed-1', level);
        const second = generateFlankerSession('canyon-seed-1', level);
        const other = generateFlankerSession('canyon-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.formation}:${r.expectedDirection}`)).not.toEqual(
          other.rounds.map((r) => `${r.formation}:${r.expectedDirection}`),
        );

        let sameExpectedRun = 0;
        let prevExpected: string | null = null;
        for (const round of first.rounds) {
          assertRoundInvariants(round);
          if (round.expectedDirection === prevExpected) {
            sameExpectedRun += 1;
          } else {
            prevExpected = round.expectedDirection;
            sameExpectedRun = 1;
          }
          expect(sameExpectedRun).toBeLessThanOrEqual(2);
        }
      }
    });

    it('generates deterministic single adaptive rounds and keeps opening rounds free of inverse traps', () => {
      const r0a = generateAdaptiveFlankerRound('adapt-1', 0, FLANKER_ADAPTIVE_START_LEVEL, []);
      const r0b = generateAdaptiveFlankerRound('adapt-1', 0, FLANKER_ADAPTIVE_START_LEVEL, []);
      expect(r0a).toEqual(r0b);
      expect(r0a.isInverse).toBe(false);
      assertRoundInvariants(r0a);

      const r1 = generateAdaptiveFlankerRound('adapt-1', 1, 6, [r0a]);
      expect(r1.isInverse).toBe(false);
      assertRoundInvariants(r1);
    });
  });

  describe('real adaptive 3-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 3 consecutive correct answers and steps down immediately on a miss', () => {
      const s1 = stepFlankerAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepFlankerAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });

      const s3 = stepFlankerAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepFlankerAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      // Boundary clamping.
      expect(
        stepFlankerAdaptiveStaircase(FLANKER_ADAPTIVE_LEVELS.length - 1, 2, true),
      ).toEqual({ nextLevel: FLANKER_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepFlankerAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('steps difficulty UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-canyon-9', true);
      const low = runAdaptiveReducerSession('adaptive-canyon-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(FLANKER_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      // Faster round time and higher incongruence rate at settled high tier vs low tier.
      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.incongruentRate).toBeGreaterThan(low.config.incongruentRate);

      // Dynamic challengeRating never stuck at hardcoded 0.5 across both runs.
      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getFlankerAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).not.toBe(0.5);
      expect(low.config.challengeRating).not.toBe(0.5);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      // Direct helper sanity check.
      expect(computeFlankerAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeFlankerAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('flankerEffectMs, pause safety, and normalizedResult bounds', () => {
    it('computes flankerEffectMs as incongruent mean RT minus congruent mean RT', () => {
      const cfg = difficultyConfigFor('normal');
      const withBoth = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 6,
          correctCount: 5,
          wrongCount: 1,
          congruentCorrect: 3,
          congruentTotal: 3,
          incongruentCorrect: 2,
          incongruentTotal: 3,
          bestStreak: 4,
          reactionTimesMs: [400, 420, 440, 560, 580, 600],
          congruentReactionTimesMs: [400, 420, 440], // mean 420
          incongruentReactionTimesMs: [560, 580, 600], // mean 580
        },
        cfg,
      );
      expect(withBoth.flankerEffectMs).toBe(160);
      expect(withBoth.meanReactionMs).toBe(500);
      expect(withBoth.incongruentAccuracy).toBeCloseTo(2 / 3, 5);

      const missingCongruent = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 2,
          correctCount: 2,
          incongruentCorrect: 2,
          incongruentTotal: 2,
          reactionTimesMs: [500, 540],
          incongruentReactionTimesMs: [500, 540],
        },
        cfg,
      );
      expect(missingCongruent.flankerEffectMs).toBeNull();
    });

    it('awards interference and inverse bonuses and preserves remaining time across pause/resume', () => {
      const baseRound: FlankerRound = {
        index: 0,
        formation: 'row',
        leaderDirection: 'right',
        flankerDirection: 'right',
        isCongruent: true,
        isInverse: false,
        expectedDirection: 'right',
        timeLimitMs: 2500,
        gliders: [],
        leaderPos: { x: 150, y: 98 },
      };
      const incongRound: FlankerRound = { ...baseRound, isCongruent: false, flankerDirection: 'left' };
      const inverseRound: FlankerRound = { ...incongRound, isInverse: true, expectedDirection: 'left' };

      const pBase = computePointsForCorrectRound(baseRound, 500, 1);
      const pIncong = computePointsForCorrectRound(incongRound, 500, 1);
      const pInverse = computePointsForCorrectRound(inverseRound, 500, 1);
      expect(pIncong - pBase).toBe(25);
      expect(pInverse - pIncong).toBe(35);

      // Pause/resume freezes remaining time and excludes pause gap from reaction time.
      let state = createInitialBeaconDriftState();
      state = beaconDriftReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = beaconDriftReducer(state, { type: 'pause', nowMs: 1_600 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 600);

      // Resume 10 seconds later; remaining window stays exact and RT reflects only active play.
      state = beaconDriftReducer(state, { type: 'resume', nowMs: 11_600 });
      expect(state.paused).toBe(false);
      state = beaconDriftReducer(state, {
        type: 'answer',
        direction: state.rounds[0].expectedDirection,
        nowMs: 11_800,
      });
      expect(state.lastFeedback?.reactionMs).toBe(800);
    });

    it('keeps normalizedResult strictly within [0, 1] across all edge cases', () => {
      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            bestStreak: cfg.rounds,
            reactionTimesMs: [100, 150, 200],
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
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: 0,
            wrongCount: cfg.rounds,
            reactionTimesMs: [400],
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
      expect(cases[4].normalizedResult).toBe(1);
      expect(cases[5].normalizedResult).toBe(0);
    });
  });
});
