import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  SIMON_ADAPTIVE_LEVELS,
  SIMON_ADAPTIVE_START_LEVEL,
  computePointsForCorrectRound,
  computeSessionSummary,
  computeSimonAdaptiveChallengeRating,
  createEmptyStats,
  createInitialEchoShiftState,
  createSimonStaircase,
  difficultyConfigFor,
  echoShiftReducer,
  expectedSideFor,
  generateAdaptiveSimonRound,
  generateSimonSession,
  getSimonAdaptiveLevel,
  meanOf,
  oppositeRule,
  oppositeSide,
  sideLabel,
  stepSimonAdaptiveStaircase,
  type EchoShiftState,
  type SimonRound,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: SimonRound, prevRound: SimonRound | null = null) {
  expect(['arrow', 'side']).toContain(round.rule);
  expect(['left', 'right']).toContain(round.position);
  expect(['left', 'right']).toContain(round.arrowDirection);
  expect(round.isCongruent).toBe(round.position === round.arrowDirection);
  expect(round.expectedSide).toBe(
    round.rule === 'arrow' ? round.arrowDirection : round.position,
  );
  if (prevRound === null) {
    expect(round.isRuleSwitch).toBe(false);
  } else {
    expect(round.isRuleSwitch).toBe(round.rule !== prevRound.rule);
  }
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1150);
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): EchoShiftState {
  let state = createInitialEchoShiftState();
  state = echoShiftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = echoShiftReducer(state, {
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
    assertRoundInvariants(round, prev);

    const rtMs = round.isCongruent ? 410 : 590;
    now += rtMs;
    const side = answerCorrectly
      ? round.expectedSide
      : oppositeSide(round.expectedSide);
    state = echoShiftReducer(state, { type: 'answer', side, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = echoShiftReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and helpers', () => {
    it('exports canonical versions and packed SQLite version numbers', () => {
      expect(GAME_ID).toBe('flexibility-simon-arrow');
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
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
      expect(oppositeRule('arrow')).toBe('side');
      expect(oppositeRule('side')).toBe('arrow');
      expect(sideLabel('left')).toBe('Left');
      expect(sideLabel('right')).toBe('Right');

      expect(expectedSideFor('arrow', 'right', 'left')).toBe('left');
      expect(expectedSideFor('side', 'right', 'left')).toBe('right');
      expect(expectedSideFor('arrow', 'left', 'left')).toBe('left');
      expect(expectedSideFor('side', 'left', 'right')).toBe('left');

      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed and distinct sessions for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateSimonSession('aurora-seed-1', level);
        const second = generateSimonSession('aurora-seed-1', level);
        const other = generateSimonSession('aurora-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map((r) => `${r.rule}:${r.position}:${r.arrowDirection}`),
        ).not.toEqual(
          other.rounds.map((r) => `${r.rule}:${r.position}:${r.arrowDirection}`),
        );

        let sameExpectedRun = 0;
        let prevExpected: string | null = null;
        let switches = 0;
        let congruent = 0;
        let incongruent = 0;

        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null);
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

    it('generates deterministic single adaptive rounds starting cleanly on ARROW', () => {
      const r0a = generateAdaptiveSimonRound('adapt-1', 0, SIMON_ADAPTIVE_START_LEVEL, []);
      const r0b = generateAdaptiveSimonRound('adapt-1', 0, SIMON_ADAPTIVE_START_LEVEL, []);
      expect(r0a).toEqual(r0b);
      expect(r0a.rule).toBe('arrow');
      expect(r0a.isRuleSwitch).toBe(false);
      assertRoundInvariants(r0a, null);
    });
  });

  describe('real adaptive 3-up / 1-down staircase via @/sdk/adaptive', () => {
    it('defines all 7 discrete levels (0..6) with exact parameters', () => {
      expect(SIMON_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(SIMON_ADAPTIVE_START_LEVEL).toBe(2);
      expect(SIMON_ADAPTIVE_LEVELS[0]).toEqual({
        level: 0,
        roundTimeMs: 2900,
        incongruentRate: 0.45,
        switchRate: 0.15,
        challengeRating: 0.16,
      });
      expect(SIMON_ADAPTIVE_LEVELS[6]).toEqual({
        level: 6,
        roundTimeMs: 1380,
        incongruentRate: 0.88,
        switchRate: 0.72,
        challengeRating: 1.0,
      });
    });

    it('steps up on 3 consecutive passes and steps down immediately on a miss with boundary clamping', () => {
      let sc = createSimonStaircase(2);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepSimonAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepSimonAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(2);

      sc = stepSimonAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepSimonAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      // Upper clamp at level 6
      let top = createSimonStaircase(6);
      top = stepSimonAdaptiveStaircase(top, true);
      top = stepSimonAdaptiveStaircase(top, true);
      top = stepSimonAdaptiveStaircase(top, true);
      expect(top.level).toBe(6);

      // Lower clamp at level 0
      const bottom = stepSimonAdaptiveStaircase(createSimonStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-aurora-9', true);
      const low = runAdaptiveReducerSession('adaptive-aurora-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(SIMON_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.incongruentRate).toBeGreaterThan(low.config.incongruentRate);
      expect(high.config.switchRate).toBeGreaterThan(low.config.switchRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getSimonAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeSimonAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeSimonAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('simonEffectMs, rule switches, pause safety, and normalizedResult bounds', () => {
    it('computes simonEffectMs, incongruentAccuracy, and ruleSwitchAccuracy accurately', () => {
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
      expect(withBoth.simonEffectMs).toBe(170);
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
      expect(missingCongruent.simonEffectMs).toBeNull();
    });

    it('awards interference and rule-switch bonuses and preserves remaining time across pause/resume', () => {
      const baseRound: SimonRound = {
        index: 0,
        rule: 'arrow',
        isRuleSwitch: false,
        position: 'left',
        arrowDirection: 'left',
        isCongruent: true,
        expectedSide: 'left',
        timeLimitMs: 2250,
      };
      const incongRound: SimonRound = {
        ...baseRound,
        position: 'right',
        isCongruent: false,
      };
      const switchRound: SimonRound = {
        ...incongRound,
        rule: 'side',
        isRuleSwitch: true,
        expectedSide: 'right',
      };

      const pBase = computePointsForCorrectRound(baseRound, 500, 1);
      const pIncong = computePointsForCorrectRound(incongRound, 500, 1);
      const pSwitch = computePointsForCorrectRound(switchRound, 500, 1);
      expect(pIncong - pBase).toBe(25);
      expect(pSwitch - pIncong).toBe(30);

      // Pause/resume freezes remaining time and excludes pause gap from reaction time.
      let state = createInitialEchoShiftState();
      state = echoShiftReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = echoShiftReducer(state, { type: 'pause', nowMs: 1_600 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 600);

      state = echoShiftReducer(state, { type: 'resume', nowMs: 11_600 });
      expect(state.paused).toBe(false);
      state = echoShiftReducer(state, {
        type: 'answer',
        side: state.rounds[0].expectedSide,
        nowMs: 11_800,
      });
      expect(state.lastFeedback?.reactionMs).toBe(800);
    });

    it('handles round timeouts and keeps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialEchoShiftState();
      state = echoShiftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = echoShiftReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-s',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'timeout-seed',
      });
      state = echoShiftReducer(state, { type: 'round-timeout', nowMs: 3000 });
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
