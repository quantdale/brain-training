import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  COMPASS_ADAPTIVE_LEVELS,
  COMPASS_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeCompassAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createEmptyStats,
  createInitialCurrentCompassState,
  currentCompassReducer,
  difficultyConfigFor,
  directionLabel,
  directionRotationDeg,
  expectedDirectionFor,
  generateAdaptiveCompassRound,
  generateCompassSession,
  getCompassAdaptiveLevel,
  meanOf,
  oppositeDirection,
  rotateClockwise90,
  stepCompassAdaptiveStaircase,
  type CompassRound,
  type CurrentCompassState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: CompassRound) {
  const expected = expectedDirectionFor(round.arrowDirection, round.isEddy);
  expect(round.expectedDirection).toBe(expected);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1050);
  expect(Number.isFinite(round.timeLimitMs)).toBe(true);
  expect(round.wavePhase).toBeGreaterThanOrEqual(0);
  expect(round.wavePhase).toBeLessThan(4);
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): CurrentCompassState {
  let state = createInitialCurrentCompassState();
  state = currentCompassReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = currentCompassReducer(state, {
    type: 'start-session',
    sessionId: 'sim-compass-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);
    if (i === 0) {
      expect(round.isEddy).toBe(false);
    }

    const rtMs = round.isEddy ? 540 : 380;
    now += rtMs;
    const direction = answerCorrectly
      ? round.expectedDirection
      : oppositeDirection(round.expectedDirection);
    state = currentCompassReducer(state, { type: 'answer', direction, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = currentCompassReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and directional helpers', () => {
    it('exports packed version metadata and exact trial counts for all 5 difficulty levels', () => {
      expect(GAME_ID).toBe('speed-arrow-reflex');
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      expect(difficultyConfigFor('easy').rounds).toBe(18);
      expect(difficultyConfigFor('normal').rounds).toBe(20);
      expect(difficultyConfigFor('hard').rounds).toBe(24);
      expect(difficultyConfigFor('expert').rounds).toBe(28);
      expect(difficultyConfigFor('adaptive').rounds).toBe(22);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.rounds) && cfg.rounds > 0).toBe(true);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1100).toBe(true);
        expect(cfg.eddyRate).toBeGreaterThanOrEqual(0);
        expect(cfg.eddyRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('rotates 90° clockwise, computes expected direction, rotations, labels, and means accurately', () => {
      expect(rotateClockwise90('up')).toBe('right');
      expect(rotateClockwise90('right')).toBe('down');
      expect(rotateClockwise90('down')).toBe('left');
      expect(rotateClockwise90('left')).toBe('up');

      expect(expectedDirectionFor('up', false)).toBe('up');
      expect(expectedDirectionFor('up', true)).toBe('right');
      expect(expectedDirectionFor('left', true)).toBe('up');

      expect(directionRotationDeg('up')).toBe(0);
      expect(directionRotationDeg('right')).toBe(90);
      expect(directionRotationDeg('down')).toBe(180);
      expect(directionRotationDeg('left')).toBe(270);

      expect(directionLabel('up')).toBe('Up');
      expect(directionLabel('right')).toBe('Right');
      expect(directionLabel('down')).toBe('Down');
      expect(directionLabel('left')).toBe('Left');

      expect(meanOf([])).toBeNull();
      expect(meanOf([340, 441])).toBe(391);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed, distinct sessions for different seeds, calm round 0, and never 3+ identical expected directions in a row', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateCompassSession('coral-seed-1', level);
        const second = generateCompassSession('coral-seed-1', level);
        const other = generateCompassSession('coral-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds[0].isEddy).toBe(false);
        expect(
          first.rounds.map((r) => `${r.arrowDirection}:${r.isEddy ? 'E' : 'C'}`),
        ).not.toEqual(
          other.rounds.map((r) => `${r.arrowDirection}:${r.isEddy ? 'E' : 'C'}`),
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

    it('generates deterministic single adaptive rounds and prevents 3+ consecutive expected repeats', () => {
      const r0a = generateAdaptiveCompassRound('adapt-seed', 0, COMPASS_ADAPTIVE_START_LEVEL, []);
      const r0b = generateAdaptiveCompassRound('adapt-seed', 0, COMPASS_ADAPTIVE_START_LEVEL, []);
      expect(r0a).toEqual(r0b);
      expect(r0a.isEddy).toBe(false);
      expect(r0a.timeLimitMs).toBe(1850);
      assertRoundInvariants(r0a);

      // Force two prior rounds with the same expectedDirection ('right') and verify next differs.
      const prior: CompassRound[] = [
        {
          index: 0,
          arrowDirection: 'right',
          isEddy: false,
          expectedDirection: 'right',
          timeLimitMs: 1850,
          wavePhase: 0,
        },
        {
          index: 1,
          arrowDirection: 'up',
          isEddy: true,
          expectedDirection: 'right',
          timeLimitMs: 1850,
          wavePhase: 1,
        },
      ];
      for (let s = 0; s < 25; s += 1) {
        const next = generateAdaptiveCompassRound(`streak-guard-${s}`, 2, 4, prior);
        expect(next.expectedDirection).not.toBe('right');
        expect(next.timeLimitMs).toBe(1420);
        assertRoundInvariants(next);
      }
    });
  });

  describe('7-level 3-up / 1-down adaptive staircase and dynamic challengeRating', () => {
    it('matches the exact 7-level staircase parameters and steps 3-up / 1-down cleanly', () => {
      expect(COMPASS_ADAPTIVE_LEVELS).toEqual([
        { level: 0, roundTimeMs: 2500, eddyRate: 0.0, challengeRating: 0.16 },
        { level: 1, roundTimeMs: 2150, eddyRate: 0.15, challengeRating: 0.30 },
        { level: 2, roundTimeMs: 1850, eddyRate: 0.28, challengeRating: 0.46 },
        { level: 3, roundTimeMs: 1620, eddyRate: 0.38, challengeRating: 0.62 },
        { level: 4, roundTimeMs: 1420, eddyRate: 0.48, challengeRating: 0.76 },
        { level: 5, roundTimeMs: 1260, eddyRate: 0.56, challengeRating: 0.88 },
        { level: 6, roundTimeMs: 1120, eddyRate: 0.65, challengeRating: 1.00 },
      ]);

      const s1 = stepCompassAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepCompassAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });

      const s3 = stepCompassAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepCompassAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      expect(
        stepCompassAdaptiveStaircase(COMPASS_ADAPTIVE_LEVELS.length - 1, 2, true),
      ).toEqual({ nextLevel: COMPASS_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepCompassAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('steps difficulty UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-coral-9', true);
      const low = runAdaptiveReducerSession('adaptive-coral-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');
      expect(high.stats.roundsPlayed).toBe(22);
      expect(low.stats.roundsPlayed).toBe(22);

      expect(high.adaptiveLevel).toBe(6);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.eddyRate).toBeGreaterThan(low.config.eddyRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getCompassAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeCompassAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeCompassAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('scoring, pause safety, timeout, and normalizedResult bounds', () => {
    it('awards eddy bonus, preserves remaining time across pause/resume, and handles timeouts', () => {
      const calmRound: CompassRound = {
        index: 0,
        arrowDirection: 'right',
        isEddy: false,
        expectedDirection: 'right',
        timeLimitMs: 1850,
        wavePhase: 0,
      };
      const eddyRound: CompassRound = {
        ...calmRound,
        isEddy: true,
        expectedDirection: 'down',
      };

      const calmPts = computePointsForCorrectRound(calmRound, 400, 1);
      const eddyPts = computePointsForCorrectRound(eddyRound, 400, 1);
      expect(eddyPts - calmPts).toBe(35);

      let state = createInitialCurrentCompassState();
      state = currentCompassReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = currentCompassReducer(state, { type: 'pause', nowMs: 1_550 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 550);

      // Resume 10 seconds later; remaining window stays exact and RT reflects active play only.
      state = currentCompassReducer(state, { type: 'resume', nowMs: 11_550 });
      expect(state.paused).toBe(false);
      state = currentCompassReducer(state, {
        type: 'answer',
        direction: state.rounds[0].expectedDirection,
        nowMs: 11_750,
      });
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.reactionMs).toBe(750);

      // Advance to round 1 and trigger timeout.
      state = currentCompassReducer(state, { type: 'advance-round', nowMs: 12_050 });
      state = currentCompassReducer(state, { type: 'round-timeout', nowMs: 15_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.stats.streak).toBe(0);
    });

    it('tracks directAccuracy, eddyAccuracy, meanReactionMs, and keeps normalizedResult in [0, 1]', () => {
      const cfg = difficultyConfigFor('normal');
      const mixed = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 8,
          correctCount: 7,
          wrongCount: 1,
          directCorrect: 4,
          directTotal: 4,
          eddyCorrect: 3,
          eddyTotal: 4,
          bestStreak: 5,
          reactionTimesMs: [350, 390, 410, 450, 520, 560, 580, 620],
          directReactionTimesMs: [350, 390, 410, 450], // mean 400
          eddyReactionTimesMs: [520, 560, 580, 620], // mean 570
        },
        cfg,
      );
      expect(mixed.directAccuracy).toBe(1);
      expect(mixed.eddyAccuracy).toBe(0.75);
      expect(mixed.meanReactionMs).toBe(485);
      expect(mixed.eddyCostMs).toBe(170);

      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            directCorrect: cfg.rounds,
            directTotal: cfg.rounds,
            bestStreak: cfg.rounds,
            reactionTimesMs: [200, 250, 280],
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
