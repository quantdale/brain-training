import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  POLARITY_ADAPTIVE_LEVELS,
  POLARITY_ADAPTIVE_START_LEVEL,
  SCORING_VERSION,
  computePointsForCorrectRound,
  computePolarityAdaptiveChallengeRating,
  computeSessionSummary,
  createEmptyStats,
  createInitialPolaritySwapState,
  createPolarityStaircase,
  difficultyConfigFor,
  expectedSideFor,
  generateAdaptivePolarityRound,
  generatePolaritySession,
  getPolarityAdaptiveLevel,
  meanOf,
  oppositePolarity,
  oppositeSide,
  polaritySwapReducer,
  sideLabel,
  stepPolarityAdaptiveStaircase,
  type PolarityRound,
  type PolaritySwapState,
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
  round: PolarityRound,
  prevRound: PolarityRound | null = null,
) {
  expect(['direct', 'inverted']).toContain(round.polarity);
  expect(round.isInverted).toBe(round.polarity === 'inverted');
  expect(['left', 'right']).toContain(round.orbSide);
  expect(['left', 'right']).toContain(round.expectedSide);
  expect(round.expectedSide).toBe(
    round.polarity === 'direct' ? round.orbSide : oppositeSide(round.orbSide),
  );
  if (prevRound === null) {
    expect(round.isRuleSwitch).toBe(false);
  } else {
    expect(round.isRuleSwitch).toBe(round.polarity !== prevRound.polarity);
  }
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1050);
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): PolaritySwapState {
  let state = createInitialPolaritySwapState();
  state = polaritySwapReducer(state, {
    type: 'select-difficulty',
    level: 'adaptive',
  });
  let now = 1_000;
  state = polaritySwapReducer(state, {
    type: 'start-session',
    sessionId: 'polarity-sim',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    const prev = i > 0 ? state.rounds[i - 1] : null;
    expect(round).toBeDefined();
    assertRoundInvariants(round, prev);

    const rtMs = round.isInverted ? 560 : 380;
    now += rtMs;
    const side = answerCorrectly
      ? round.expectedSide
      : oppositeSide(round.expectedSide);
    state = polaritySwapReducer(state, { type: 'answer', side, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = polaritySwapReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and helpers', () => {
    it('exports canonical versions and packed SQLite version numbers', () => {
      expect(GAME_ID).toBe('flexibility-mirror-keys');
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    });

    it('defines valid finite configs and exact trial counts for all 5 difficulty profiles', () => {
      const expectedRounds: Record<DifficultyLevel, number> = {
        easy: 18,
        normal: 22,
        hard: 24,
        expert: 28,
        adaptive: 22,
      };
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBe(expectedRounds[level]);
        expect(
          Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1050,
        ).toBe(true);
        expect(cfg.invertRate).toBeGreaterThanOrEqual(0);
        expect(cfg.invertRate).toBeLessThanOrEqual(1);
        expect(cfg.switchRate).toBeGreaterThanOrEqual(0);
        expect(cfg.switchRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('maps sides, polarities, expected responses, and means accurately', () => {
      expect(oppositeSide('left')).toBe('right');
      expect(oppositeSide('right')).toBe('left');
      expect(oppositePolarity('direct')).toBe('inverted');
      expect(oppositePolarity('inverted')).toBe('direct');
      expect(sideLabel('left')).toBe('Left');
      expect(sideLabel('right')).toBe('Right');

      expect(expectedSideFor('direct', 'left')).toBe('left');
      expect(expectedSideFor('direct', 'right')).toBe('right');
      expect(expectedSideFor('inverted', 'left')).toBe('right');
      expect(expectedSideFor('inverted', 'right')).toBe('left');

      expect(meanOf([])).toBeNull();
      expect(meanOf([380, 501])).toBe(441);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed and distinct sessions for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generatePolaritySession('polarity-seed-1', level);
        const second = generatePolaritySession('polarity-seed-1', level);
        const other = generatePolaritySession('polarity-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.polarity}:${r.orbSide}`),
        ).not.toEqual(other.rounds.map((r) => `${r.polarity}:${r.orbSide}`));

        let sameExpectedRun = 0;
        let prevExpected: string | null = null;
        let switches = 0;
        let direct = 0;
        let inverted = 0;

        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null);
          if (round.isRuleSwitch) switches += 1;
          if (round.isInverted) inverted += 1;
          else direct += 1;

          if (round.expectedSide === prevExpected) {
            sameExpectedRun += 1;
          } else {
            prevExpected = round.expectedSide;
            sameExpectedRun = 1;
          }
          expect(sameExpectedRun).toBeLessThanOrEqual(2);
        }

        expect(switches).toBeGreaterThan(0);
        expect(direct).toBeGreaterThan(0);
        expect(inverted).toBeGreaterThan(0);
      }
    });

    it('generates deterministic single adaptive rounds starting cleanly on direct polarity', () => {
      const r0a = generateAdaptivePolarityRound(
        'adapt-p1',
        0,
        POLARITY_ADAPTIVE_START_LEVEL,
        [],
      );
      const r0b = generateAdaptivePolarityRound(
        'adapt-p1',
        0,
        POLARITY_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(r0a).toEqual(r0b);
      expect(r0a.polarity).toBe('direct');
      expect(r0a.isInverted).toBe(false);
      expect(r0a.isRuleSwitch).toBe(false);
      assertRoundInvariants(r0a, null);
    });
  });

  describe('real adaptive 3-up / 1-down staircase via @/sdk/adaptive', () => {
    it('defines all 7 discrete levels (0..6) with exact specification parameters', () => {
      expect(POLARITY_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(POLARITY_ADAPTIVE_START_LEVEL).toBe(2);
      expect(POLARITY_ADAPTIVE_LEVELS).toEqual([
        { level: 0, roundTimeMs: 2500, invertRate: 0.25, switchRate: 0.18, challengeRating: 0.16 },
        { level: 1, roundTimeMs: 2200, invertRate: 0.35, switchRate: 0.28, challengeRating: 0.30 },
        { level: 2, roundTimeMs: 1950, invertRate: 0.45, switchRate: 0.38, challengeRating: 0.46 },
        { level: 3, roundTimeMs: 1750, invertRate: 0.52, switchRate: 0.48, challengeRating: 0.62 },
        { level: 4, roundTimeMs: 1550, invertRate: 0.58, switchRate: 0.58, challengeRating: 0.76 },
        { level: 5, roundTimeMs: 1380, invertRate: 0.64, switchRate: 0.66, challengeRating: 0.88 },
        { level: 6, roundTimeMs: 1220, invertRate: 0.70, switchRate: 0.74, challengeRating: 1.00 },
      ]);
    });

    it('steps up on 3 consecutive passes and steps down immediately on a miss with boundary clamping', () => {
      let sc = createPolarityStaircase(2);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepPolarityAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepPolarityAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(2);

      sc = stepPolarityAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepPolarityAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      // Upper clamp at level 6
      let top = createPolarityStaircase(6);
      top = stepPolarityAdaptiveStaircase(top, true);
      top = stepPolarityAdaptiveStaircase(top, true);
      top = stepPolarityAdaptiveStaircase(top, true);
      expect(top.level).toBe(6);

      // Lower clamp at level 0
      const bottom = stepPolarityAdaptiveStaircase(createPolarityStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-polarity-9', true);
      const low = runAdaptiveReducerSession('adaptive-polarity-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(POLARITY_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.invertRate).toBeGreaterThan(low.config.invertRate);
      expect(high.config.switchRate).toBeGreaterThan(low.config.switchRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getPolarityAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computePolarityAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computePolarityAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('inversionCostMs, rule switches, pause safety, and normalizedResult bounds', () => {
    it('computes inversionCostMs strictly from correct direct vs inverted RTs', () => {
      const cfg = difficultyConfigFor('normal');
      const withBoth = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 6,
          correctCount: 5,
          wrongCount: 1,
          directCorrect: 3,
          directTotal: 3,
          invertedCorrect: 2,
          invertedTotal: 3,
          ruleSwitchCount: 4,
          ruleSwitchCorrect: 3,
          bestStreak: 4,
          reactionTimesMs: [350, 380, 410, 540, 580, 900],
          directCorrectReactionTimesMs: [350, 380, 410], // mean 380
          invertedCorrectReactionTimesMs: [540, 580], // mean 560
        },
        cfg,
      );
      expect(withBoth.inversionCostMs).toBe(180);
      expect(withBoth.invertedAccuracy).toBeCloseTo(2 / 3, 5);
      expect(withBoth.ruleSwitchAccuracy).toBeCloseTo(0.75, 5);

      const missingDirect = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 2,
          correctCount: 2,
          invertedCorrect: 2,
          invertedTotal: 2,
          reactionTimesMs: [500, 540],
          invertedCorrectReactionTimesMs: [500, 540],
        },
        cfg,
      );
      expect(missingDirect.inversionCostMs).toBeNull();
    });

    it('excludes incorrect trial RTs from inversionCostMs during reducer gameplay', () => {
      let state = createInitialPolaritySwapState();
      state = polaritySwapReducer(state, {
        type: 'start-session',
        sessionId: 'inv-rt-check',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'inv-rt-seed',
      });

      // Round 0 is direct — answer WRONG quickly; should NOT enter directCorrectReactionTimesMs.
      const r0 = state.rounds[0];
      expect(r0.isInverted).toBe(false);
      state = polaritySwapReducer(state, {
        type: 'answer',
        side: oppositeSide(r0.expectedSide),
        nowMs: 200,
      });
      expect(state.stats.directCorrectReactionTimesMs).toHaveLength(0);
      expect(state.stats.reactionTimesMs).toEqual([200]);
    });

    it('awards inversion and rule-switch bonuses and preserves remaining time across pause/resume', () => {
      const directRound: PolarityRound = {
        index: 0,
        polarity: 'direct',
        isInverted: false,
        isRuleSwitch: false,
        orbSide: 'left',
        expectedSide: 'left',
        timeLimitMs: 1950,
      };
      const invertedRound: PolarityRound = {
        ...directRound,
        polarity: 'inverted',
        isInverted: true,
        expectedSide: 'right',
      };
      const switchRound: PolarityRound = {
        ...invertedRound,
        isRuleSwitch: true,
      };

      const pDirect = computePointsForCorrectRound(directRound, 450, 1);
      const pInv = computePointsForCorrectRound(invertedRound, 450, 1);
      const pSwitch = computePointsForCorrectRound(switchRound, 450, 1);
      expect(pInv - pDirect).toBe(25);
      expect(pSwitch - pInv).toBe(30);

      // Pause/resume freezes remaining time and excludes pause gap from reaction time.
      let state = createInitialPolaritySwapState();
      state = polaritySwapReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = polaritySwapReducer(state, { type: 'pause', nowMs: 1_500 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 500);

      state = polaritySwapReducer(state, { type: 'resume', nowMs: 11_500 });
      expect(state.paused).toBe(false);
      state = polaritySwapReducer(state, {
        type: 'answer',
        side: state.rounds[0].expectedSide,
        nowMs: 11_750,
      });
      expect(state.lastFeedback?.reactionMs).toBe(750);
    });

    it('handles round timeouts and keeps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialPolaritySwapState();
      state = polaritySwapReducer(state, {
        type: 'select-difficulty',
        level: 'adaptive',
      });
      state = polaritySwapReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-s',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'timeout-seed',
      });
      state = polaritySwapReducer(state, { type: 'round-timeout', nowMs: 3000 });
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
