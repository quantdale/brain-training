import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  CLOSE_GAP_MAX_DIFF,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  HUGE_FONT_SIZE,
  SCORING_VERSION,
  SIZE_CLASH_ADAPTIVE_LEVELS,
  SIZE_CLASH_ADAPTIVE_START_LEVEL,
  TINY_FONT_SIZE,
  computePointsForCorrectRound,
  computeSessionSummary,
  computeSizeClashAdaptiveChallengeRating,
  createEmptyStats,
  createInitialSizeClashState,
  createSizeClashStaircase,
  difficultyConfigFor,
  expectedSideFor,
  generateAdaptiveSizeClashRound,
  generateSizeClashSession,
  getSizeClashAdaptiveLevel,
  meanOf,
  oppositeRule,
  oppositeSide,
  sideLabel,
  sizeClashReducer,
  stepSizeClashAdaptiveStaircase,
  type SizeClashRound,
  type SizeClashState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(
  round: SizeClashRound,
  prevRound: SizeClashRound | null = null,
  bounds?: { min: number; max: number; closeGaps: boolean },
) {
  expect(['value', 'size']).toContain(round.rule);
  expect(['left', 'right']).toContain(round.largerValueSide);
  expect(['left', 'right']).toContain(round.largerSizeSide);
  expect(round.leftValue).not.toBe(round.rightValue);
  expect(round.largerValueSide).toBe(
    round.leftValue > round.rightValue ? 'left' : 'right',
  );
  expect(round.isCongruent).toBe(round.largerValueSide === round.largerSizeSide);
  expect(round.expectedSide).toBe(
    round.rule === 'value' ? round.largerValueSide : round.largerSizeSide,
  );
  if (prevRound === null) {
    expect(round.isRuleSwitch).toBe(false);
  } else {
    expect(round.isRuleSwitch).toBe(round.rule !== prevRound.rule);
  }
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1150);

  if (bounds) {
    expect(round.leftValue).toBeGreaterThanOrEqual(bounds.min);
    expect(round.leftValue).toBeLessThanOrEqual(bounds.max);
    expect(round.rightValue).toBeGreaterThanOrEqual(bounds.min);
    expect(round.rightValue).toBeLessThanOrEqual(bounds.max);
    if (bounds.closeGaps) {
      const diff = Math.abs(round.leftValue - round.rightValue);
      expect(diff).toBeGreaterThanOrEqual(1);
      expect(diff).toBeLessThanOrEqual(CLOSE_GAP_MAX_DIFF);
    }
  }
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): SizeClashState {
  let state = createInitialSizeClashState();
  state = sizeClashReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = sizeClashReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    const prev = i > 0 ? state.rounds[i - 1] : null;
    expect(round).toBeDefined();
    const stepCfg = getSizeClashAdaptiveLevel(state.adaptiveLevel);
    assertRoundInvariants(round, prev, {
      min: stepCfg.numberMin,
      max: stepCfg.numberMax,
      closeGaps: stepCfg.closeGaps,
    });

    const rtMs = round.isCongruent ? 410 : 590;
    now += rtMs;
    const side = answerCorrectly
      ? round.expectedSide
      : oppositeSide(round.expectedSide);
    state = sizeClashReducer(state, { type: 'answer', side, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = sizeClashReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and helpers', () => {
    it('exports canonical versions, display sizes, and packed SQLite version numbers', () => {
      expect(GAME_ID).toBe('flexibility-size-value');
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(HUGE_FONT_SIZE).toBe(58);
      expect(TINY_FONT_SIZE).toBe(22);
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    });

    it('defines valid finite configs and exact trial counts for all 5 difficulty profiles', () => {
      const expectedRounds: Record<DifficultyLevel, number> = {
        easy: 18,
        normal: 20,
        hard: 22,
        expert: 26,
        adaptive: 22,
      };
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBe(expectedRounds[level]);
        expect(cfg.numberMax).toBeGreaterThan(cfg.numberMin);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1150).toBe(true);
        expect(cfg.incongruentRate).toBeGreaterThanOrEqual(0);
        expect(cfg.incongruentRate).toBeLessThanOrEqual(1);
        expect(cfg.switchRate).toBeGreaterThanOrEqual(0);
        expect(cfg.switchRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('maps sides, rules, expected responses, and means accurately', () => {
      expect(oppositeSide('left')).toBe('right');
      expect(oppositeSide('right')).toBe('left');
      expect(oppositeRule('value')).toBe('size');
      expect(oppositeRule('size')).toBe('value');
      expect(sideLabel('left')).toBe('Left');
      expect(sideLabel('right')).toBe('Right');

      // Giant 2 on left (largerSizeSide: 'left'), tiny 9 on right (largerValueSide: 'right')
      expect(expectedSideFor('value', 'right', 'left')).toBe('right');
      expect(expectedSideFor('size', 'right', 'left')).toBe('left');
      expect(expectedSideFor('value', 'left', 'left')).toBe('left');
      expect(expectedSideFor('size', 'left', 'right')).toBe('right');

      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed and distinct sessions for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateSizeClashSession('clash-seed-1', level);
        const second = generateSizeClashSession('clash-seed-1', level);
        const other = generateSizeClashSession('clash-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map(
            (r) => `${r.rule}:${r.leftValue}:${r.rightValue}:${r.largerSizeSide}`,
          ),
        ).not.toEqual(
          other.rounds.map(
            (r) => `${r.rule}:${r.leftValue}:${r.rightValue}:${r.largerSizeSide}`,
          ),
        );

        let sameExpectedRun = 0;
        let prevExpected: string | null = null;
        let switches = 0;
        let congruent = 0;
        let incongruent = 0;

        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null, {
            min: first.config.numberMin,
            max: first.config.numberMax,
            closeGaps: first.config.closeGaps,
          });
          if (round.isRuleSwitch) switches += 1;
          if (round.isCongruent) congruent += 1;
          else incongruent += 1;

          if (round.expectedSide === prevExpected) {
            sameExpectedRun += 1;
          } else {
            prevExpected = round.expectedSide;
            sameExpectedRun = 1;
          }
          expect(sameExpectedRun).toBeLessThanOrEqual(2);
        }

        expect(switches).toBeGreaterThan(0);
        expect(congruent).toBeGreaterThan(0);
        expect(incongruent).toBeGreaterThan(0);
      }
    });

    it('generates deterministic single adaptive rounds and enforces tier number bounds including close gaps on tier 6', () => {
      const r0a = generateAdaptiveSizeClashRound(
        'adapt-1',
        0,
        SIZE_CLASH_ADAPTIVE_START_LEVEL,
        [],
      );
      const r0b = generateAdaptiveSizeClashRound(
        'adapt-1',
        0,
        SIZE_CLASH_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(r0a).toEqual(r0b);
      expect(r0a.rule).toBe('value');
      expect(r0a.isRuleSwitch).toBe(false);
      assertRoundInvariants(r0a, null, { min: 1, max: 9, closeGaps: false });

      // Check Tier 4-5 (10..99) and Tier 6 (10..99 close gaps) across many seeds
      for (let i = 0; i < 20; i += 1) {
        const tier4 = generateAdaptiveSizeClashRound(`t4-${i}`, 0, 4, []);
        assertRoundInvariants(tier4, null, { min: 10, max: 99, closeGaps: false });

        const tier6 = generateAdaptiveSizeClashRound(`t6-${i}`, 0, 6, []);
        assertRoundInvariants(tier6, null, { min: 10, max: 99, closeGaps: true });
      }
    });
  });

  describe('real adaptive 3-up / 1-down staircase via @/sdk/adaptive', () => {
    it('defines all 7 discrete levels (0..6) with exact parameters', () => {
      expect(SIZE_CLASH_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(SIZE_CLASH_ADAPTIVE_START_LEVEL).toBe(2);
      expect(SIZE_CLASH_ADAPTIVE_LEVELS[0]).toEqual({
        level: 0,
        numberMin: 1,
        numberMax: 9,
        closeGaps: false,
        roundTimeMs: 2800,
        incongruentRate: 0.50,
        switchRate: 0.15,
        challengeRating: 0.16,
      });
      expect(SIZE_CLASH_ADAPTIVE_LEVELS[2]).toEqual({
        level: 2,
        numberMin: 1,
        numberMax: 9,
        closeGaps: false,
        roundTimeMs: 2150,
        incongruentRate: 0.68,
        switchRate: 0.35,
        challengeRating: 0.46,
      });
      expect(SIZE_CLASH_ADAPTIVE_LEVELS[4]).toEqual({
        level: 4,
        numberMin: 10,
        numberMax: 99,
        closeGaps: false,
        roundTimeMs: 1750,
        incongruentRate: 0.80,
        switchRate: 0.55,
        challengeRating: 0.76,
      });
      expect(SIZE_CLASH_ADAPTIVE_LEVELS[6]).toEqual({
        level: 6,
        numberMin: 10,
        numberMax: 99,
        closeGaps: true,
        roundTimeMs: 1400,
        incongruentRate: 0.90,
        switchRate: 0.72,
        challengeRating: 1.00,
      });
    });

    it('steps up on 3 consecutive passes and steps down immediately on a miss with boundary clamping', () => {
      let sc = createSizeClashStaircase(2);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepSizeClashAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepSizeClashAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(2);

      sc = stepSizeClashAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepSizeClashAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      // Upper clamp at level 6
      let top = createSizeClashStaircase(6);
      top = stepSizeClashAdaptiveStaircase(top, true);
      top = stepSizeClashAdaptiveStaircase(top, true);
      top = stepSizeClashAdaptiveStaircase(top, true);
      expect(top.level).toBe(6);

      // Lower clamp at level 0
      const bottom = stepSizeClashAdaptiveStaircase(createSizeClashStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-clash-9', true);
      const low = runAdaptiveReducerSession('adaptive-clash-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(SIZE_CLASH_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.numberMin).toBe(10);
      expect(high.config.numberMax).toBe(99);
      expect(high.config.closeGaps).toBe(true);
      expect(low.config.numberMin).toBe(1);
      expect(low.config.numberMax).toBe(9);
      expect(low.config.closeGaps).toBe(false);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.incongruentRate).toBeGreaterThan(low.config.incongruentRate);
      expect(high.config.switchRate).toBeGreaterThan(low.config.switchRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getSizeClashAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeSizeClashAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(
        0.85,
      );
      expect(computeSizeClashAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(
        0.25,
      );
    });
  });

  describe('sizeClashEffectMs, rule switches, pause safety, and normalizedResult bounds', () => {
    it('computes sizeClashEffectMs, incongruentAccuracy, and ruleSwitchAccuracy accurately', () => {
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
          ruleSwitchCount: 4,
          ruleSwitchCorrect: 3,
          bestStreak: 4,
          reactionTimesMs: [390, 410, 430, 560, 580, 600],
          congruentReactionTimesMs: [390, 410, 430], // mean 410
          incongruentReactionTimesMs: [560, 580, 600], // mean 580
        },
        cfg,
      );
      expect(withBoth.sizeClashEffectMs).toBe(170);
      expect(withBoth.meanReactionMs).toBe(495);
      expect(withBoth.incongruentAccuracy).toBeCloseTo(2 / 3, 5);
      expect(withBoth.ruleSwitchAccuracy).toBeCloseTo(0.75, 5);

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
      expect(missingCongruent.sizeClashEffectMs).toBeNull();
    });

    it('awards interference and rule-switch bonuses and preserves remaining time across pause/resume', () => {
      const baseRound: SizeClashRound = {
        index: 0,
        rule: 'value',
        isRuleSwitch: false,
        leftValue: 8,
        rightValue: 2,
        largerValueSide: 'left',
        largerSizeSide: 'left',
        isCongruent: true,
        expectedSide: 'left',
        timeLimitMs: 2150,
      };
      const incongRound: SizeClashRound = {
        ...baseRound,
        largerSizeSide: 'right',
        isCongruent: false,
      };
      const switchRound: SizeClashRound = {
        ...incongRound,
        rule: 'size',
        isRuleSwitch: true,
        expectedSide: 'right',
      };

      const pBase = computePointsForCorrectRound(baseRound, 500, 1);
      const pIncong = computePointsForCorrectRound(incongRound, 500, 1);
      const pSwitch = computePointsForCorrectRound(switchRound, 500, 1);
      expect(pIncong - pBase).toBe(25);
      expect(pSwitch - pIncong).toBe(30);

      // Pause/resume freezes remaining time and excludes pause gap from reaction time.
      let state = createInitialSizeClashState();
      state = sizeClashReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = sizeClashReducer(state, { type: 'pause', nowMs: 1_600 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 600);

      state = sizeClashReducer(state, { type: 'resume', nowMs: 11_600 });
      expect(state.paused).toBe(false);
      state = sizeClashReducer(state, {
        type: 'answer',
        side: state.rounds[0].expectedSide,
        nowMs: 11_800,
      });
      expect(state.lastFeedback?.reactionMs).toBe(800);
    });

    it('handles round timeouts and keeps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialSizeClashState();
      state = sizeClashReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = sizeClashReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-s',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'timeout-seed',
      });
      state = sizeClashReducer(state, { type: 'round-timeout', nowMs: 3000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.adaptiveLevel).toBe(1);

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
