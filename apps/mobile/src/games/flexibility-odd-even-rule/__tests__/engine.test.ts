import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  FORBIDDEN_STIMULUS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  MAX_STIMULUS,
  MIN_STIMULUS,
  PARITY_FLIP_ADAPTIVE_LEVELS,
  PARITY_FLIP_ADAPTIVE_START_LEVEL,
  SCORING_VERSION,
  classifyCongruency,
  computeParityFlipAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createEmptyStats,
  createInitialParityFlipState,
  createParityFlipStaircase,
  difficultyConfigFor,
  expectedSideForRule,
  generateAdaptiveParityFlipRound,
  generateParityFlipSession,
  getParityFlipAdaptiveLevel,
  isValidStimulusNumber,
  meanOf,
  oppositeRule,
  oppositeSide,
  parityFlipReducer,
  ruleTitle,
  sideLabel,
  stepParityFlipAdaptiveStaircase,
  type ParityFlipRound,
  type ParityFlipState,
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
  round: ParityFlipRound,
  prevRound: ParityFlipRound | null = null,
) {
  expect(['magnitude', 'parity']).toContain(round.rule);
  expect(isValidStimulusNumber(round.value)).toBe(true);
  expect(round.value).not.toBe(FORBIDDEN_STIMULUS);
  expect(round.value).toBeGreaterThanOrEqual(MIN_STIMULUS);
  expect(round.value).toBeLessThanOrEqual(MAX_STIMULUS);

  const expectedCongruency = classifyCongruency(round.value);
  expect(round.congruency).toBe(expectedCongruency);
  expect(round.isIncongruent).toBe(expectedCongruency === 'incongruent');
  expect(round.expectedSide).toBe(expectedSideForRule(round.value, round.rule));

  if (prevRound === null) {
    expect(round.isRuleSwitch).toBe(false);
    expect(round.isStay).toBe(false);
  } else {
    expect(round.isRuleSwitch).toBe(round.rule !== prevRound.rule);
    expect(round.isStay).toBe(round.rule === prevRound.rule);
    expect(round.value).not.toBe(prevRound.value);
  }
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1350);
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): ParityFlipState {
  let state = createInitialParityFlipState();
  state = parityFlipReducer(state, {
    type: 'select-difficulty',
    level: 'adaptive',
  });
  let now = 1_000;
  state = parityFlipReducer(state, {
    type: 'start-session',
    sessionId: 'parity-flip-sim',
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

    // Separate switch vs stay and incongruent vs congruent RTs cleanly.
    const rtMs =
      380 + (round.isRuleSwitch ? 140 : 0) + (round.isIncongruent ? 80 : 0);
    now += rtMs;
    const side = answerCorrectly
      ? round.expectedSide
      : oppositeSide(round.expectedSide);
    state = parityFlipReducer(state, { type: 'answer', side, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = parityFlipReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, stimulus validity, and bivalent classification', () => {
    it('exports canonical versions and packed SQLite version numbers', () => {
      expect(GAME_ID).toBe('flexibility-odd-even-rule');
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    });

    it('defines valid finite configs and exact trial counts for all 5 difficulty profiles', () => {
      const expectedRounds: Record<DifficultyLevel, number> = {
        easy: 18,
        normal: 22,
        hard: 26,
        expert: 30,
        adaptive: 22,
      };
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBe(expectedRounds[level]);
        expect(
          Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1350,
        ).toBe(true);
        expect(cfg.switchRate).toBeGreaterThanOrEqual(0);
        expect(cfg.switchRate).toBeLessThanOrEqual(1);
        expect(cfg.incongruentRate).toBeGreaterThanOrEqual(0);
        expect(cfg.incongruentRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('classifies bivalent congruency and rule mappings unambiguously while rejecting 50', () => {
      expect(isValidStimulusNumber(50)).toBe(false);
      expect(isValidStimulusNumber(10)).toBe(false);
      expect(isValidStimulusNumber(100)).toBe(false);
      expect(isValidStimulusNumber(11)).toBe(true);
      expect(isValidStimulusNumber(49)).toBe(true);
      expect(isValidStimulusNumber(51)).toBe(true);
      expect(isValidStimulusNumber(99)).toBe(true);

      // Congruent examples: 23 (<50 Left, ODD Left) & 68 (>50 Right, EVEN Right)
      expect(expectedSideForRule(23, 'magnitude')).toBe('left');
      expect(expectedSideForRule(23, 'parity')).toBe('left');
      expect(classifyCongruency(23)).toBe('congruent');

      expect(expectedSideForRule(68, 'magnitude')).toBe('right');
      expect(expectedSideForRule(68, 'parity')).toBe('right');
      expect(classifyCongruency(68)).toBe('congruent');

      // Incongruent examples: 24 (<50 Left, EVEN Right) & 73 (>50 Right, ODD Left)
      expect(expectedSideForRule(24, 'magnitude')).toBe('left');
      expect(expectedSideForRule(24, 'parity')).toBe('right');
      expect(classifyCongruency(24)).toBe('incongruent');

      expect(expectedSideForRule(73, 'magnitude')).toBe('right');
      expect(expectedSideForRule(73, 'parity')).toBe('left');
      expect(classifyCongruency(73)).toBe('incongruent');

      expect(oppositeSide('left')).toBe('right');
      expect(oppositeSide('right')).toBe('left');
      expect(oppositeRule('magnitude')).toBe('parity');
      expect(oppositeRule('parity')).toBe('magnitude');
      expect(sideLabel('left')).toBe('Left');
      expect(sideLabel('right')).toBe('Right');
      expect(ruleTitle('magnitude')).toBe('SIZE vs 50');
      expect(ruleTitle('parity')).toBe('ODD / EVEN');
      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation', () => {
    it('never generates 50 across many seeds and all 5 difficulties, and stays strictly deterministic', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateParityFlipSession('parity-seed-1', level);
        const second = generateParityFlipSession('parity-seed-1', level);
        const other = generateParityFlipSession('parity-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.rule}:${r.value}`),
        ).not.toEqual(other.rounds.map((r) => `${r.rule}:${r.value}`));

        let sameExpectedRun = 0;
        let prevExpected: string | null = null;
        let switches = 0;
        let stays = 0;
        let congruent = 0;
        let incongruent = 0;

        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null);
          if (round.isRuleSwitch) switches += 1;
          if (round.isStay) stays += 1;
          if (round.isIncongruent) incongruent += 1;
          else congruent += 1;

          if (round.expectedSide === prevExpected) {
            sameExpectedRun += 1;
          } else {
            prevExpected = round.expectedSide;
            sameExpectedRun = 1;
          }
          expect(sameExpectedRun).toBeLessThanOrEqual(2);
        }

        expect(switches).toBeGreaterThan(0);
        expect(stays).toBeGreaterThan(0);
        expect(congruent).toBeGreaterThan(0);
        expect(incongruent).toBeGreaterThan(0);
      }

      // Sweep 40 additional seeds to verify 50 never appears.
      for (let s = 0; s < 40; s += 1) {
        const session = generateParityFlipSession(`sweep-${s}`, 'expert');
        for (const round of session.rounds) {
          expect(round.value).not.toBe(50);
          expect(isValidStimulusNumber(round.value)).toBe(true);
        }
      }
    });

    it('generates deterministic adaptive rounds starting cleanly on magnitude without ever generating 50', () => {
      const r0a = generateAdaptiveParityFlipRound(
        'adapt-pf-1',
        0,
        PARITY_FLIP_ADAPTIVE_START_LEVEL,
        [],
      );
      const r0b = generateAdaptiveParityFlipRound(
        'adapt-pf-1',
        0,
        PARITY_FLIP_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(r0a).toEqual(r0b);
      expect(r0a.rule).toBe('magnitude');
      expect(r0a.isRuleSwitch).toBe(false);
      expect(r0a.isStay).toBe(false);
      assertRoundInvariants(r0a, null);
    });
  });

  describe('adaptive 3-up / 1-down staircase via @/sdk/adaptive', () => {
    it('defines all 7 discrete tiers (0..6) with monotonic scaling from spec', () => {
      expect(PARITY_FLIP_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(PARITY_FLIP_ADAPTIVE_START_LEVEL).toBe(2);
      expect(PARITY_FLIP_ADAPTIVE_LEVELS[0]).toEqual({
        level: 0,
        roundTimeMs: 3400,
        switchRate: 0.25,
        incongruentRate: 0.30,
        challengeRating: 0.22,
      });
      expect(PARITY_FLIP_ADAPTIVE_LEVELS[6]).toEqual({
        level: 6,
        roundTimeMs: 1550,
        switchRate: 0.65,
        incongruentRate: 0.78,
        challengeRating: 0.94,
      });

      for (let i = 1; i < PARITY_FLIP_ADAPTIVE_LEVELS.length; i += 1) {
        const prev = PARITY_FLIP_ADAPTIVE_LEVELS[i - 1];
        const curr = PARITY_FLIP_ADAPTIVE_LEVELS[i];
        expect(curr.level).toBe(i);
        expect(curr.roundTimeMs).toBeLessThan(prev.roundTimeMs);
        expect(curr.switchRate).toBeGreaterThan(prev.switchRate);
        expect(curr.incongruentRate).toBeGreaterThan(prev.incongruentRate);
        expect(curr.challengeRating).toBeGreaterThan(prev.challengeRating);
      }
    });

    it('steps up on 3 consecutive passes and steps down immediately on a miss with clamping', () => {
      let sc = createParityFlipStaircase(2);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepParityFlipAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepParityFlipAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(2);

      sc = stepParityFlipAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepParityFlipAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      // Upper clamp at level 6
      let top = createParityFlipStaircase(6);
      top = stepParityFlipAdaptiveStaircase(top, true);
      top = stepParityFlipAdaptiveStaircase(top, true);
      top = stepParityFlipAdaptiveStaircase(top, true);
      expect(top.level).toBe(6);

      // Lower clamp at level 0
      const bottom = stepParityFlipAdaptiveStaircase(
        createParityFlipStaircase(0),
        false,
      );
      expect(bottom.level).toBe(0);
    });

    it('climbs on high accuracy and steps down on low accuracy with dynamic challengeRating', () => {
      const high = runAdaptiveReducerSession('adaptive-pf-9', true);
      const low = runAdaptiveReducerSession('adaptive-pf-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');
      expect(high.adaptiveLevel).toBe(6);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.switchRate).toBeGreaterThan(low.config.switchRate);
      expect(high.config.incongruentRate).toBeGreaterThan(
        low.config.incongruentRate,
      );

      expect(high.config.challengeRating).toBeGreaterThan(0.84);
      expect(high.config.challengeRating).toBeLessThanOrEqual(0.94);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getParityFlipAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.30);
      expect(high.config.challengeRating).toBeGreaterThan(
        low.config.challengeRating,
      );

      expect(
        computeParityFlipAdaptiveChallengeRating(6, [2, 3, 4, 5, 6]),
      ).toBeGreaterThan(0.80);
      expect(
        computeParityFlipAdaptiveChallengeRating(0, [2, 1, 0, 0, 0]),
      ).toBeLessThan(0.30);
    });
  });

  describe('switchCostMs, incongruencyCostMs, pause safety, and reducer lifecycle', () => {
    it('computes exact switchCostMs and incongruencyCostMs strictly from correct trials', () => {
      const cfg = difficultyConfigFor('normal');
      const summary = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 8,
          correctCount: 6,
          wrongCount: 2,
          switchCorrect: 3,
          switchTotal: 4,
          stayCorrect: 3,
          stayTotal: 4,
          congruentCorrect: 3,
          congruentTotal: 3,
          incongruentCorrect: 3,
          incongruentTotal: 5,
          bestStreak: 4,
          reactionTimesMs: [380, 400, 420, 560, 580, 600, 999, 1050],
          stayCorrectReactionTimesMs: [380, 400, 420], // mean 400
          switchCorrectReactionTimesMs: [560, 580, 600], // mean 580 -> switchCost = +180
          congruentCorrectReactionTimesMs: [390, 410, 430], // mean 410
          incongruentCorrectReactionTimesMs: [510, 530, 550], // mean 530 -> incongruencyCost = +120
        },
        cfg,
      );

      expect(summary.switchCostMs).toBe(180);
      expect(summary.incongruencyCostMs).toBe(120);
      expect(summary.switchAccuracy).toBeCloseTo(0.75, 5);
      expect(summary.stayAccuracy).toBeCloseTo(0.75, 5);
      expect(summary.congruentAccuracy).toBe(1);
      expect(summary.incongruentAccuracy).toBeCloseTo(0.6, 5);
      expect(summary.accuracy).toBeCloseTo(0.75, 5);

      const missingCosts = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 2,
          correctCount: 2,
          switchCorrect: 2,
          switchTotal: 2,
          congruentCorrect: 2,
          congruentTotal: 2,
          reactionTimesMs: [450, 470],
          switchCorrectReactionTimesMs: [450, 470],
          congruentCorrectReactionTimesMs: [450, 470],
        },
        cfg,
      );
      expect(missingCosts.switchCostMs).toBeNull();
      expect(missingCosts.incongruencyCostMs).toBeNull();
    });

    it('excludes incorrect trial RTs from switchCostMs and incongruencyCostMs buckets during reducer gameplay', () => {
      let state = createInitialParityFlipState();
      state = parityFlipReducer(state, {
        type: 'start-session',
        sessionId: 'cost-filter-check',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'cost-filter-seed',
      });

      const r0 = state.rounds[0];
      state = parityFlipReducer(state, {
        type: 'answer',
        side: oppositeSide(r0.expectedSide),
        nowMs: 220,
      });

      expect(state.stats.reactionTimesMs).toEqual([220]);
      expect(state.stats.switchCorrectReactionTimesMs).toHaveLength(0);
      expect(state.stats.stayCorrectReactionTimesMs).toHaveLength(0);
      expect(state.stats.congruentCorrectReactionTimesMs).toHaveLength(0);
      expect(state.stats.incongruentCorrectReactionTimesMs).toHaveLength(0);
    });

    it('awards switch + incongruency bonuses and preserves remaining time across pause/resume', () => {
      const baseRound: ParityFlipRound = {
        index: 1,
        rule: 'magnitude',
        isRuleSwitch: false,
        isStay: true,
        value: 23,
        congruency: 'congruent',
        isIncongruent: false,
        expectedSide: 'left',
        timeLimitMs: 2650,
      };
      const switchRound: ParityFlipRound = {
        ...baseRound,
        isRuleSwitch: true,
        isStay: false,
      };
      const switchIncongruentRound: ParityFlipRound = {
        ...switchRound,
        value: 24,
        congruency: 'incongruent',
        isIncongruent: true,
      };

      const pBase = computePointsForCorrectRound(baseRound, 500, 1);
      const pSwitch = computePointsForCorrectRound(switchRound, 500, 1);
      const pBoth = computePointsForCorrectRound(switchIncongruentRound, 500, 1);
      expect(pSwitch - pBase).toBe(30);
      expect(pBoth - pSwitch).toBe(25);

      // Pause/resume freezes remaining time and excludes pause gap from reaction time.
      let state = createInitialParityFlipState();
      state = parityFlipReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = parityFlipReducer(state, { type: 'pause', nowMs: 1_600 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 600);

      // Tick and answer are ignored while paused.
      expect(parityFlipReducer(state, { type: 'tick', nowMs: 5_000 })).toBe(state);
      expect(
        parityFlipReducer(state, {
          type: 'answer',
          side: state.rounds[0].expectedSide,
          nowMs: 5_000,
        }),
      ).toBe(state);

      state = parityFlipReducer(state, { type: 'resume', nowMs: 11_600 });
      expect(state.paused).toBe(false);
      state = parityFlipReducer(state, {
        type: 'answer',
        side: state.rounds[0].expectedSide,
        nowMs: 11_850,
      });
      expect(state.lastFeedback?.reactionMs).toBe(850);
    });

    it('handles timeouts, persist lifecycle, force-complete, and keeps accuracy & normalizedResult in [0, 1]', () => {
      let state = createInitialParityFlipState();
      state = parityFlipReducer(state, {
        type: 'select-difficulty',
        level: 'adaptive',
      });
      state = parityFlipReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-s',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'timeout-seed',
      });
      state = parityFlipReducer(state, { type: 'round-timeout', nowMs: 3500 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.adaptiveLevel).toBe(1);

      state = parityFlipReducer(state, {
        type: 'force-complete',
        outcome: 'win',
      });
      expect(state.phase).toBe('results');
      expect(state.forced).toBe(true);
      expect(state.adaptiveLevel).toBe(6);

      state = parityFlipReducer(state, { type: 'persist-started' });
      expect(state.persistState).toBe('started');
      state = parityFlipReducer(state, {
        type: 'persist-succeeded',
        xp: 120,
        coins: 15,
      });
      expect(state.persistState).toBe('succeeded');
      expect(state.persistedXp).toBe(120);
      expect(state.persistedCoins).toBe(15);

      state = parityFlipReducer(state, {
        type: 'persist-failed',
        xp: 120,
        error: 'disk full',
      });
      expect(state.persistState).toBe('failed');
      expect(state.lastError).toBe('disk full');

      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            bestStreak: cfg.rounds,
            reactionTimesMs: [120, 160, 200],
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
