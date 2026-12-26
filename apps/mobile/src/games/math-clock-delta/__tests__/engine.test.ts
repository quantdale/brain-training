import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  CHRONO_ADAPTIVE_LEVELS,
  CHRONO_ADAPTIVE_START_LEVEL,
  GAME_ID,
  MINUTES_PER_DIAL,
  applyTimeDelta,
  chronoDialReducer,
  computeChronoAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createChronoStaircase,
  createEmptyStats,
  createInitialChronoDialState,
  crossesTwelveBoundary,
  difficultyConfigFor,
  formatClockStepExplanation,
  formatClockTime,
  formatDeltaBadge,
  formatDeltaCompact,
  generateAdaptiveChronoRound,
  generateChronoSession,
  getChronoAdaptiveLevel,
  hourHandAngleDeg,
  meanOf,
  minuteHandAngleDeg,
  normalizeClockMinutes,
  splitClockMinutes,
  stepChronoAdaptiveStaircase,
  toClockMinutes,
  type ChronoDialState,
  type ChronoRound,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function wrongChoiceFor(round: ChronoRound): number {
  const wrong = round.choices.find((c) => c !== round.targetMin);
  if (wrong === undefined) {
    throw new Error('Expected at least one distractor choice');
  }
  return wrong;
}

function assertRoundInvariants(round: ChronoRound) {
  expect(Number.isInteger(round.startMin)).toBe(true);
  expect(round.startMin).toBeGreaterThanOrEqual(0);
  expect(round.startMin).toBeLessThan(MINUTES_PER_DIAL);

  expect(Number.isInteger(round.deltaMin)).toBe(true);
  expect(round.deltaMin).not.toBe(0);

  expect(round.targetMin).toBe(applyTimeDelta(round.startMin, round.deltaMin));
  expect(round.targetMin).toBeGreaterThanOrEqual(0);
  expect(round.targetMin).toBeLessThan(MINUTES_PER_DIAL);

  // Exactly 4 strictly distinct choices, with correctIndex matching targetMin.
  expect(round.choices).toHaveLength(4);
  expect(new Set(round.choices).size).toBe(4);
  expect(round.correctIndex).toBeGreaterThanOrEqual(0);
  expect(round.correctIndex).toBeLessThan(4);
  expect(round.choices[round.correctIndex]).toBe(round.targetMin);
  for (const choice of round.choices) {
    expect(choice).toBeGreaterThanOrEqual(0);
    expect(choice).toBeLessThan(MINUTES_PER_DIAL);
  }

  expect(round.crossesTwelve).toBe(crossesTwelveBoundary(round.startMin, round.deltaMin));
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(7000);
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): ChronoDialState {
  let state = createInitialChronoDialState();
  state = chronoDialReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = chronoDialReducer(state, {
    type: 'start-session',
    sessionId: 'sim-chrono-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 1_400;
    const choiceMin = answerCorrectly ? round.targetMin : wrongChoiceFor(round);
    state = chronoDialReducer(state, { type: 'answer', choiceMin, nowMs: now });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.stepText.length).toBeGreaterThan(0);

    now += 800;
    state = chronoDialReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('modulo-720 clock arithmetic, hand interpolation, and formatting', () => {
    it('normalizes positive, negative, and boundary clock minutes cleanly into 1:00–12:59', () => {
      expect(normalizeClockMinutes(0)).toBe(0);
      expect(normalizeClockMinutes(720)).toBe(0);
      expect(normalizeClockMinutes(-1)).toBe(719);
      expect(normalizeClockMinutes(-720)).toBe(0);
      expect(normalizeClockMinutes(1445)).toBe(5);

      expect(splitClockMinutes(0)).toEqual({ hour: 12, minute: 0 });
      expect(splitClockMinutes(59)).toEqual({ hour: 12, minute: 59 });
      expect(splitClockMinutes(60)).toEqual({ hour: 1, minute: 0 });
      expect(splitClockMinutes(719)).toEqual({ hour: 11, minute: 59 });

      expect(formatClockTime(0)).toBe('12:00');
      expect(formatClockTime(toClockMinutes(1, 5))).toBe('1:05');
      expect(formatClockTime(toClockMinutes(11, 59))).toBe('11:59');
      expect(formatClockTime(toClockMinutes(12, 20))).toBe('12:20');

      // Exact forward & backward wrap across 12:00.
      expect(formatClockTime(applyTimeDelta(toClockMinutes(2, 45), 95))).toBe('4:20');
      expect(formatClockTime(applyTimeDelta(toClockMinutes(2, 30), 45))).toBe('3:15');
      expect(formatClockTime(applyTimeDelta(toClockMinutes(12, 20), -35))).toBe('11:45');
      expect(formatClockTime(applyTimeDelta(toClockMinutes(11, 30), 45))).toBe('12:15');
      expect(formatClockTime(applyTimeDelta(toClockMinutes(1, 10), -145))).toBe('10:45');
    });

    it('interpolates the hour hand smoothly by (minute / 60) * 30° and computes minute angle', () => {
      expect(hourHandAngleDeg(toClockMinutes(12, 0))).toBe(0);
      expect(hourHandAngleDeg(toClockMinutes(3, 0))).toBe(90);
      expect(hourHandAngleDeg(toClockMinutes(3, 30))).toBe(105);
      expect(hourHandAngleDeg(toClockMinutes(6, 45))).toBe(202.5);
      expect(hourHandAngleDeg(toClockMinutes(12, 30))).toBe(15);

      expect(minuteHandAngleDeg(toClockMinutes(4, 0))).toBe(0);
      expect(minuteHandAngleDeg(toClockMinutes(4, 15))).toBe(90);
      expect(minuteHandAngleDeg(toClockMinutes(4, 30))).toBe(180);
      expect(minuteHandAngleDeg(toClockMinutes(4, 45))).toBe(270);
      expect(minuteHandAngleDeg(toClockMinutes(4, 59))).toBe(354);
    });

    it('detects 12:00 boundary crossings and formats badges & step readouts accurately', () => {
      expect(crossesTwelveBoundary(toClockMinutes(11, 30), 45)).toBe(true);
      expect(crossesTwelveBoundary(toClockMinutes(12, 20), -35)).toBe(true);
      expect(crossesTwelveBoundary(toClockMinutes(2, 30), 45)).toBe(false);
      expect(crossesTwelveBoundary(toClockMinutes(12, 0), 30)).toBe(false);
      expect(crossesTwelveBoundary(toClockMinutes(4, 0), 0)).toBe(false);

      expect(formatDeltaBadge(45)).toBe('+ 45 min');
      expect(formatDeltaBadge(95)).toBe('+ 1 hr 35 min');
      expect(formatDeltaBadge(-50)).toBe('− 50 min');
      expect(formatDeltaBadge(-145)).toBe('− 2 hr 25 min');
      expect(formatDeltaBadge(120)).toBe('+ 2 hr');

      expect(formatDeltaCompact(45)).toBe('45m');
      expect(formatDeltaCompact(95)).toBe('1h 35m');
      expect(formatDeltaCompact(-120)).toBe('2h');

      expect(
        formatClockStepExplanation(toClockMinutes(2, 45), 95, toClockMinutes(4, 20)),
      ).toBe('2:45 + 1h 35m = 4:20');
      expect(
        formatClockStepExplanation(toClockMinutes(12, 20), -35, toClockMinutes(11, 45)),
      ).toBe('12:20 − 35m = 11:45');

      expect(meanOf([])).toBeNull();
      expect(meanOf([1200, 1401])).toBe(1301);
    });
  });

  describe('difficulty profiles and deterministic generation', () => {
    it('defines valid finite configs and round counts for all 5 difficulty profiles', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(10);
      expect(difficultyConfigFor('normal').rounds).toBe(12);
      expect(difficultyConfigFor('hard').rounds).toBe(14);
      expect(difficultyConfigFor('expert').rounds).toBe(16);
      expect(difficultyConfigFor('adaptive').rounds).toBe(12);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.minAbsDelta).toBeGreaterThan(0);
        expect(cfg.maxAbsDelta).toBeGreaterThan(cfg.minAbsDelta);
        expect(cfg.roundTimeMs).toBeGreaterThanOrEqual(7800);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('produces deterministic sessions with 4 unique choices and appropriate dial styles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateChronoSession('spire-seed-1', level);
        const second = generateChronoSession('spire-seed-1', level);
        const other = generateChronoSession('spire-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.startMin}:${r.deltaMin}`)).not.toEqual(
          other.rounds.map((r) => `${r.startMin}:${r.deltaMin}`),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
          if (level === 'easy') {
            expect(round.deltaMin).toBeGreaterThan(0);
            expect(round.startMin % 15).toBe(0);
            expect(round.dialStyle).toBe('full');
          }
          if (level === 'hard' || level === 'expert') {
            expect(round.dialStyle).toBe('minimal');
          }
        }
      }
    });

    it('generates deterministic single adaptive rounds across all 7 levels with full/minimal dials', () => {
      for (const step of CHRONO_ADAPTIVE_LEVELS) {
        const rA = generateAdaptiveChronoRound('adapt-clock-seed', 0, step.level, []);
        const rB = generateAdaptiveChronoRound('adapt-clock-seed', 0, step.level, []);
        expect(rA).toEqual(rB);
        assertRoundInvariants(rA);
        expect(rA.timeLimitMs).toBe(step.roundTimeMs);
        expect(rA.dialStyle).toBe(step.level >= 4 ? 'minimal' : 'full');
        if (step.level <= 1) {
          expect(rA.deltaMin).toBeGreaterThan(0);
        }
      }
    });
  });

  describe('real 2-up / 1-down adaptive staircase via @/sdk/adaptive', () => {
    it('steps up on 2 consecutive correct answers and down immediately on a miss', () => {
      const s0 = createChronoStaircase(CHRONO_ADAPTIVE_START_LEVEL);
      expect(s0.level).toBe(2);

      const s1 = stepChronoAdaptiveStaircase(s0, true);
      expect(s1.level).toBe(2);
      expect(s1.consecutivePasses).toBe(1);

      const s2 = stepChronoAdaptiveStaircase(s1, true);
      expect(s2.level).toBe(3);
      expect(s2.consecutivePasses).toBe(0);

      const miss = stepChronoAdaptiveStaircase(s2, false);
      expect(miss.level).toBe(2);
      expect(miss.consecutivePasses).toBe(0);

      // Boundary clamping at 0 and 6.
      let top = createChronoStaircase(6);
      top = stepChronoAdaptiveStaircase(stepChronoAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(6);

      const bottom = stepChronoAdaptiveStaircase(createChronoStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('climbs to tier 6 on high-accuracy play and descends to tier 0 on low-accuracy play', () => {
      const high = runAdaptiveReducerSession('adaptive-chrono-7', true);
      const low = runAdaptiveReducerSession('adaptive-chrono-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.dialStyle).toBe('minimal');
      expect(low.config.dialStyle).toBe('full');
      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.challengeRating).toBeGreaterThan(0.82);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getChronoAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeChronoAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeChronoAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('scoring, pause safety, timeouts, and normalizedResult bounds', () => {
    it('awards backward, 12:00-crossing, and minimal-dial bonuses and excludes pause time', () => {
      const baseRound: ChronoRound = {
        index: 0,
        startMin: toClockMinutes(2, 30),
        deltaMin: 45,
        targetMin: toClockMinutes(3, 15),
        choices: [
          toClockMinutes(3, 15),
          toClockMinutes(2, 15),
          toClockMinutes(3, 0),
          toClockMinutes(1, 45),
        ],
        correctIndex: 0,
        dialStyle: 'full',
        crossesTwelve: false,
        timeLimitMs: 10000,
      };
      const expertRound: ChronoRound = {
        index: 1,
        startMin: toClockMinutes(12, 20),
        deltaMin: -35,
        targetMin: toClockMinutes(11, 45),
        choices: [
          toClockMinutes(11, 45),
          toClockMinutes(12, 55),
          toClockMinutes(11, 55),
          toClockMinutes(10, 45),
        ],
        correctIndex: 0,
        dialStyle: 'minimal',
        crossesTwelve: true,
        timeLimitMs: 10000,
      };

      const pBase = computePointsForCorrectRound(baseRound, 2000, 1);
      const pExpert = computePointsForCorrectRound(expertRound, 2000, 1);
      // backward (+20) + crossTwelve (+20) + minimalDial (+15) = +55.
      expect(pExpert - pBase).toBe(55);

      // Pause/resume freezes remaining time and excludes pause gap from reactionMs.
      let state = createInitialChronoDialState();
      state = chronoDialReducer(state, {
        type: 'start-session',
        sessionId: 'pause-clock-s',
        startedAtMs: 2_000,
        nowMs: 2_000,
        seed: 'pause-clock-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = chronoDialReducer(state, { type: 'pause', nowMs: 2_900 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 900);

      state = chronoDialReducer(state, { type: 'resume', nowMs: 14_900 });
      expect(state.paused).toBe(false);
      state = chronoDialReducer(state, {
        type: 'answer',
        choiceMin: state.rounds[0].targetMin,
        nowMs: 15_500,
      });
      expect(state.lastFeedback?.reactionMs).toBe(1500);
    });

    it('records round-timeout and clamps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialChronoDialState();
      state = chronoDialReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-clock-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'timeout-clock-seed',
      });
      state = chronoDialReducer(state, { type: 'round-timeout', nowMs: 15_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);

      const cfg = difficultyConfigFor('hard');
      const summaries = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            bestStreak: cfg.rounds,
            reactionTimesMs: [800, 900, 950],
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

      for (const s of summaries) {
        expect(Number.isFinite(s.normalizedResult)).toBe(true);
        expect(s.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(s.normalizedResult).toBeLessThanOrEqual(1);
      }
      expect(summaries[1].normalizedResult).toBeCloseTo(1, 10);
      expect(summaries[2].normalizedResult).toBe(0);
      expect(summaries[3].normalizedResult).toBe(1);
      expect(summaries[4].normalizedResult).toBe(0);
    });
  });
});
