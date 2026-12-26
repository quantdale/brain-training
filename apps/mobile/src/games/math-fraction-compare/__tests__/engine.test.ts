import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  RATIO_ADAPTIVE_LEVELS,
  RATIO_ADAPTIVE_START_LEVEL,
  choiceLabel,
  compareRationals,
  computePointsForCorrectRound,
  computeRatioAdaptiveChallengeRating,
  computeSessionSummary,
  createEmptyStats,
  createInitialRatioScalesState,
  createRatioStaircase,
  difficultyConfigFor,
  formatComparisonExplanation,
  formatRationalAsPercent,
  gcd,
  generateAdaptiveRatioRound,
  generateRatioSession,
  getRatioAdaptiveLevel,
  makeDecimal,
  makeFraction,
  makePercent,
  meanOf,
  rationalGap,
  ratioScalesReducer,
  stepRatioAdaptiveStaircase,
  type ComparisonChoice,
  type RatioRound,
  type RatioScalesState,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function wrongChoiceFor(expected: ComparisonChoice): ComparisonChoice {
  if (expected === 'left') return 'right';
  if (expected === 'right') return 'left';
  return 'left';
}

function assertRoundInvariants(round: RatioRound) {
  expect(Number.isInteger(round.left.num) && round.left.num > 0).toBe(true);
  expect(Number.isInteger(round.left.den) && round.left.den > 0).toBe(true);
  expect(Number.isInteger(round.right.num) && round.right.num > 0).toBe(true);
  expect(Number.isInteger(round.right.den) && round.right.den > 0).toBe(true);

  // Never emit identical literal display strings (e.g. never "3/4" vs "3/4").
  expect(round.left.display).not.toBe(round.right.display);

  // Authoritative comparison must match exact integer cross-multiplication.
  expect(round.expected).toBe(compareRationals(round.left, round.right));
  expect(round.gap).toBeCloseTo(rationalGap(round.left, round.right), 12);
  if (round.expected === 'equal') {
    expect(round.gap).toBe(0);
  } else {
    expect(round.gap).toBeGreaterThan(0);
  }
  expect(round.isMixedFormat).toBe(round.left.format !== round.right.format);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(2500);
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): RatioScalesState {
  let state = createInitialRatioScalesState();
  state = ratioScalesReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = ratioScalesReducer(state, {
    type: 'start-session',
    sessionId: 'sim-ratio-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 850;
    const choice = answerCorrectly ? round.expected : wrongChoiceFor(round.expected);
    state = ratioScalesReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.comparisonText.length).toBeGreaterThan(0);

    now += 600;
    state = ratioScalesReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('exact rational comparison and formatting', () => {
    it('compares fractions, percentages, and decimals via exact integer cross-multiplication', () => {
      expect(compareRationals(makeFraction(5, 8), makeFraction(7, 12))).toBe('left');
      expect(compareRationals(makeFraction(7, 12), makeFraction(11, 18))).toBe('right');
      expect(compareRationals(makeFraction(1, 3), makePercent(33))).toBe('left');
      expect(compareRationals(makeFraction(2, 3), makeFraction(4, 6))).toBe('equal');
      expect(compareRationals(makeFraction(3, 4), makePercent(75))).toBe('equal');
      expect(compareRationals(makeFraction(3, 5), makeDecimal(60))).toBe('equal');
      expect(compareRationals(makePercent(35), makeDecimal(35))).toBe('equal');
      expect(compareRationals(makeFraction(3, 10), makeDecimal(30))).toBe('equal');
      expect(compareRationals(makeFraction(7, 10), makePercent(70))).toBe('equal');
    });

    it('formats comparison explanations and helpers cleanly', () => {
      expect(
        formatComparisonExplanation(makeFraction(5, 8), makeFraction(7, 12), 'left'),
      ).toBe('5/8 (62.5%) > 7/12 (58.3%)');
      expect(
        formatComparisonExplanation(makeFraction(3, 4), makePercent(75), 'equal'),
      ).toBe('3/4 = 75%');
      expect(
        formatComparisonExplanation(makeFraction(2, 3), makeFraction(4, 6), 'equal'),
      ).toBe('2/3 = 4/6 (66.7%)');
      expect(
        formatComparisonExplanation(makeDecimal(45), makeFraction(1, 2), 'right'),
      ).toBe('0.45 (45%) < 1/2 (50%)');

      expect(formatRationalAsPercent(makeFraction(3, 4))).toBe('75%');
      expect(formatRationalAsPercent(makeFraction(5, 8))).toBe('62.5%');
      expect(gcd(18, 24)).toBe(6);
      expect(choiceLabel('left')).toBe('Left');
      expect(choiceLabel('equal')).toBe('Equal');
      expect(choiceLabel('right')).toBe('Right');
      expect(meanOf([])).toBeNull();
      expect(meanOf([500, 701])).toBe(601);
    });
  });

  describe('difficulty profiles and deterministic generation', () => {
    it('defines valid finite configs and round counts for all 5 difficulty profiles', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(14);
      expect(difficultyConfigFor('normal').rounds).toBe(16);
      expect(difficultyConfigFor('hard').rounds).toBe(18);
      expect(difficultyConfigFor('expert').rounds).toBe(20);
      expect(difficultyConfigFor('adaptive').rounds).toBe(16);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.minDen).toBeGreaterThanOrEqual(2);
        expect(cfg.maxDen).toBeGreaterThan(cfg.minDen);
        expect(cfg.minGap).toBeGreaterThan(0);
        expect(cfg.maxGap).toBeGreaterThan(cfg.minGap);
        expect(cfg.formats.length).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('produces deterministic sessions with ~18-24% equal pairs and never repeats identical strings', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateRatioSession('clockwork-seed-1', level);
        const second = generateRatioSession('clockwork-seed-1', level);
        const other = generateRatioSession('clockwork-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.left.display}:${r.right.display}`)).not.toEqual(
          other.rounds.map((r) => `${r.left.display}:${r.right.display}`),
        );

        let equalCount = 0;
        let leftCount = 0;
        let rightCount = 0;
        let sameRun = 0;
        let prevExpected: ComparisonChoice | null = null;

        for (const round of first.rounds) {
          assertRoundInvariants(round);
          if (round.expected === 'equal') equalCount += 1;
          else if (round.expected === 'left') leftCount += 1;
          else rightCount += 1;

          if (round.expected === prevExpected) {
            sameRun += 1;
          } else {
            prevExpected = round.expected;
            sameRun = 1;
          }
          expect(sameRun).toBeLessThanOrEqual(2);
        }

        const equalRate = equalCount / first.rounds.length;
        expect(equalRate).toBeGreaterThanOrEqual(0.18);
        expect(equalRate).toBeLessThanOrEqual(0.24);
        expect(leftCount).toBeGreaterThanOrEqual(5);
        expect(rightCount).toBeGreaterThanOrEqual(5);
      }
    });

    it('generates deterministic single adaptive rounds across all 7 levels', () => {
      for (const step of RATIO_ADAPTIVE_LEVELS) {
        const rA = generateAdaptiveRatioRound('adapt-seed', 0, step.level, []);
        const rB = generateAdaptiveRatioRound('adapt-seed', 0, step.level, []);
        expect(rA).toEqual(rB);
        assertRoundInvariants(rA);
        expect(rA.timeLimitMs).toBe(step.roundTimeMs);
      }
    });
  });

  describe('real 3-up / 1-down adaptive staircase via @/sdk/adaptive', () => {
    it('steps up on 3 consecutive correct answers and down immediately on a miss', () => {
      const s0 = createRatioStaircase(RATIO_ADAPTIVE_START_LEVEL);
      expect(s0.level).toBe(2);

      const s1 = stepRatioAdaptiveStaircase(s0, true);
      expect(s1.level).toBe(2);
      expect(s1.consecutivePasses).toBe(1);

      const s2 = stepRatioAdaptiveStaircase(s1, true);
      expect(s2.level).toBe(2);
      expect(s2.consecutivePasses).toBe(2);

      const s3 = stepRatioAdaptiveStaircase(s2, true);
      expect(s3.level).toBe(3);
      expect(s3.consecutivePasses).toBe(0);

      const miss = stepRatioAdaptiveStaircase(s3, false);
      expect(miss.level).toBe(2);
      expect(miss.consecutivePasses).toBe(0);

      // Boundary clamping at 0 and 6.
      let top = createRatioStaircase(6);
      top = stepRatioAdaptiveStaircase(stepRatioAdaptiveStaircase(stepRatioAdaptiveStaircase(top, true), true), true);
      expect(top.level).toBe(6);

      const bottom = stepRatioAdaptiveStaircase(createRatioStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('climbs on high-accuracy adaptive play and descends on low-accuracy play with dynamic challengeRating', () => {
      const high = runAdaptiveReducerSession('adaptive-brass-9', true);
      const low = runAdaptiveReducerSession('adaptive-brass-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.minGap).toBeLessThan(low.config.minGap);
      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getRatioAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeRatioAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeRatioAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('scoring, pause safety, timeouts, and normalizedResult bounds', () => {
    it('awards precision and mixed-format bonuses and excludes pause time from reactionMs', () => {
      const baseRound: RatioRound = {
        index: 0,
        left: makeFraction(3, 4),
        right: makeFraction(1, 2),
        expected: 'left',
        timeLimitMs: 4400,
        gap: 0.25,
        isMixedFormat: false,
      };
      const equalMixedRound: RatioRound = {
        index: 1,
        left: makeFraction(3, 4),
        right: makePercent(75),
        expected: 'equal',
        timeLimitMs: 4400,
        gap: 0,
        isMixedFormat: true,
      };

      const pBase = computePointsForCorrectRound(baseRound, 1000, 1);
      const pEqualMixed = computePointsForCorrectRound(equalMixedRound, 1000, 1);
      expect(pEqualMixed - pBase).toBe(50);

      // Pause/resume freezes remaining time and excludes pause gap from RT.
      let state = createInitialRatioScalesState();
      state = ratioScalesReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 2_000,
        nowMs: 2_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = ratioScalesReducer(state, { type: 'pause', nowMs: 2_700 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 700);

      state = ratioScalesReducer(state, { type: 'resume', nowMs: 12_700 });
      expect(state.paused).toBe(false);
      state = ratioScalesReducer(state, {
        type: 'answer',
        choice: state.rounds[0].expected,
        nowMs: 13_000,
      });
      expect(state.lastFeedback?.reactionMs).toBe(1000);
    });

    it('records round-timeout and clamps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialRatioScalesState();
      state = ratioScalesReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'timeout-seed',
      });
      state = ratioScalesReducer(state, { type: 'round-timeout', nowMs: 9_000 });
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
            reactionTimesMs: [400, 450, 500],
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
