import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  CLOCKWISE_QUADRANTS,
  CONSONANTS,
  EVEN_DIGITS,
  GAME_ID,
  GLYPH_SHIFT_ADAPTIVE_LEVELS,
  GLYPH_SHIFT_ADAPTIVE_START_LEVEL,
  ODD_DIGITS,
  VOWELS,
  computeGlyphShiftAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createEmptyStats,
  createGlyphShiftStaircase,
  createInitialGlyphShiftState,
  difficultyConfigFor,
  expectedSideFor,
  generateAdaptiveGlyphShiftRound,
  generateGlyphShiftSession,
  getGlyphShiftAdaptiveLevel,
  glyphShiftReducer,
  isOddDigit,
  isVowel,
  meanOf,
  nextClockwiseQuadrant,
  oppositeSide,
  sameRowSiblingQuadrant,
  stepGlyphShiftStaircase,
  taskRuleForQuadrant,
  type GlyphShiftRound,
  type GlyphShiftState,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

const ALL_LETTERS = new Set<string>([...VOWELS, ...CONSONANTS]);
const ALL_DIGITS = new Set<string>([...ODD_DIGITS, ...EVEN_DIGITS]);

function assertRoundInvariants(round: GlyphShiftRound, prev: GlyphShiftRound | null) {
  expect(ALL_LETTERS.has(round.letter)).toBe(true);
  expect(ALL_DIGITS.has(round.digit)).toBe(true);
  expect(round.letter).not.toBe('O');
  expect(round.letter).not.toBe('I');
  expect(round.digit).not.toBe('0');
  expect(round.digit).not.toBe('1');
  expect(round.pairLabel).toBe(`${round.letter} ${round.digit}`);
  expect(round.rule).toBe(taskRuleForQuadrant(round.quadrant));
  expect(round.expectedSide).toBe(expectedSideFor(round.quadrant, round.letter, round.digit));
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1350);

  if (prev === null) {
    expect(round.trialKind).toBe('opening');
    expect(round.isSwitch).toBe(false);
    expect(round.isStay).toBe(false);
  } else {
    // Pair always hops to a fresh quadrant every round.
    expect(round.quadrant).not.toBe(prev.quadrant);
    const switched = prev.rule !== round.rule;
    expect(round.trialKind).toBe(switched ? 'switch' : 'stay');
    expect(round.isSwitch).toBe(switched);
    expect(round.isStay).toBe(!switched);
  }
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): GlyphShiftState {
  let state = createInitialGlyphShiftState();
  state = glyphShiftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = glyphShiftReducer(state, {
    type: 'start-session',
    sessionId: 'sim-glyph-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round, i > 0 ? state.rounds[i - 1] : null);

    // Deterministic 180ms switch cost when answering correctly (420ms stay, 600ms switch).
    const rtMs = round.isSwitch ? 600 : 420;
    now += rtMs;
    const side = answerCorrectly ? round.expectedSide : oppositeSide(round.expectedSide);
    state = glyphShiftReducer(state, { type: 'answer', side, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = glyphShiftReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles and symbol helpers', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.rounds) && cfg.rounds > 0).toBe(true);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1350).toBe(true);
        expect(cfg.switchRate).toBeGreaterThanOrEqual(0);
        expect(cfg.switchRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy')).toMatchObject({
        rounds: 16,
        scheduleMode: 'clockwise',
      });
      expect(difficultyConfigFor('normal')).toMatchObject({
        rounds: 20,
        scheduleMode: 'clockwise',
      });
      expect(difficultyConfigFor('hard')).toMatchObject({
        rounds: 22,
        scheduleMode: 'random',
      });
      expect(difficultyConfigFor('expert')).toMatchObject({
        rounds: 24,
        scheduleMode: 'random',
      });
      expect(difficultyConfigFor('adaptive').rounds).toBe(20);
    });

    it('maps quadrants, rules, vowels/consonants, odd/even digits, and expected sides accurately', () => {
      expect(taskRuleForQuadrant('top-left')).toBe('letter');
      expect(taskRuleForQuadrant('top-right')).toBe('letter');
      expect(taskRuleForQuadrant('bottom-left')).toBe('number');
      expect(taskRuleForQuadrant('bottom-right')).toBe('number');

      expect(nextClockwiseQuadrant('top-left')).toBe('top-right');
      expect(nextClockwiseQuadrant('top-right')).toBe('bottom-right');
      expect(nextClockwiseQuadrant('bottom-right')).toBe('bottom-left');
      expect(nextClockwiseQuadrant('bottom-left')).toBe('top-left');

      expect(sameRowSiblingQuadrant('top-left')).toBe('top-right');
      expect(sameRowSiblingQuadrant('top-right')).toBe('top-left');
      expect(sameRowSiblingQuadrant('bottom-left')).toBe('bottom-right');
      expect(sameRowSiblingQuadrant('bottom-right')).toBe('bottom-left');

      expect(isVowel('A')).toBe(true);
      expect(isVowel('E')).toBe(true);
      expect(isVowel('U')).toBe(true);
      expect(isVowel('G')).toBe(false);
      expect(isOddDigit('7')).toBe(true);
      expect(isOddDigit('6')).toBe(false);

      // Bivalent pair A 6: top half -> Vowel (left); bottom half -> Even (right).
      expect(expectedSideFor('top-left', 'A', '6')).toBe('left');
      expect(expectedSideFor('bottom-right', 'A', '6')).toBe('right');
      // Bivalent pair M 7: top half -> Consonant (right); bottom half -> Odd (left).
      expect(expectedSideFor('top-right', 'M', '7')).toBe('right');
      expect(expectedSideFor('bottom-left', 'M', '7')).toBe('left');

      expect(oppositeSide('left')).toBe('right');
      expect(oppositeSide('right')).toBe('left');
      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed and obeys clockwise order on Easy/Normal', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateGlyphShiftSession('aurora-seed-1', level);
        const second = generateGlyphShiftSession('aurora-seed-1', level);
        const other = generateGlyphShiftSession('aurora-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.quadrant}:${r.pairLabel}`)).not.toEqual(
          other.rounds.map((r) => `${r.quadrant}:${r.pairLabel}`),
        );

        let sameExpectedRun = 0;
        let prevExpected: string | null = null;
        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null);

          if (level === 'easy' || level === 'normal') {
            expect(round.quadrant).toBe(CLOCKWISE_QUADRANTS[i % 4]);
          }

          if (round.expectedSide === prevExpected) {
            sameExpectedRun += 1;
          } else {
            prevExpected = round.expectedSide;
            sameExpectedRun = 1;
          }
          expect(sameExpectedRun).toBeLessThanOrEqual(2);
        }
      }
    });

    it('generates deterministic single adaptive rounds and transitions cleanly across levels', () => {
      const r0a = generateAdaptiveGlyphShiftRound('adapt-1', 0, GLYPH_SHIFT_ADAPTIVE_START_LEVEL, []);
      const r0b = generateAdaptiveGlyphShiftRound('adapt-1', 0, GLYPH_SHIFT_ADAPTIVE_START_LEVEL, []);
      expect(r0a).toEqual(r0b);
      assertRoundInvariants(r0a, null);

      // Stepping down to level 0 (clockwise) smoothly advances clockwise from previous quadrant.
      const r1 = generateAdaptiveGlyphShiftRound('adapt-1', 1, 0, [r0a]);
      expect(r1.quadrant).toBe(nextClockwiseQuadrant(r0a.quadrant));
      assertRoundInvariants(r1, r0a);
    });
  });

  describe('real 7-level 3-up / 1-down adaptive staircase via @/sdk/adaptive', () => {
    it('steps up on 3 consecutive correct answers and steps down immediately on a miss', () => {
      let sc = createGlyphShiftStaircase(GLYPH_SHIFT_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepGlyphShiftStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepGlyphShiftStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(2);

      sc = stepGlyphShiftStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepGlyphShiftStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);
      expect(sc.reversals).toBe(1);

      // Boundary clamping at max (6) and min (0).
      let atMax = createGlyphShiftStaircase(GLYPH_SHIFT_ADAPTIVE_LEVELS.length - 1);
      atMax = stepGlyphShiftStaircase(stepGlyphShiftStaircase(stepGlyphShiftStaircase(atMax, true), true), true);
      expect(atMax.level).toBe(6);

      const atMin = stepGlyphShiftStaircase(createGlyphShiftStaircase(0), false);
      expect(atMin.level).toBe(0);
    });

    it('steps difficulty UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-aurora-9', true);
      const low = runAdaptiveReducerSession('adaptive-aurora-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.roundTimeMs).toBe(1650);
      expect(low.config.roundTimeMs).toBe(3400);
      expect(high.config.scheduleMode).toBe('random');
      expect(low.config.scheduleMode).toBe('clockwise');

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getGlyphShiftAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      // Verify switch cost telemetry on the high-accuracy run (+180 ms exact).
      const highSummary = computeSessionSummary(high.stats, high.config);
      expect(highSummary.switchCostMs).toBe(180);
      expect(highSummary.switchAccuracy).toBe(1);
      expect(highSummary.stayAccuracy).toBe(1);

      expect(computeGlyphShiftAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeGlyphShiftAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('switch-cost telemetry, pause safety, and normalizedResult bounds', () => {
    it('computes switchCostMs strictly from correct Switch RT minus correct Stay RT', () => {
      const cfg = difficultyConfigFor('normal');
      const summary = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 6,
          correctCount: 5,
          wrongCount: 1,
          switchCorrect: 2,
          switchTotal: 3,
          stayCorrect: 2,
          stayTotal: 2,
          bestStreak: 4,
          reactionTimesMs: [400, 440, 460, 600, 640, 900],
          switchCorrectReactionTimesMs: [600, 640], // mean 620
          stayCorrectReactionTimesMs: [440, 460], // mean 450
        },
        cfg,
      );
      expect(summary.switchCostMs).toBe(170);
      expect(summary.switchAccuracy).toBeCloseTo(2 / 3, 5);
      expect(summary.stayAccuracy).toBe(1);
      expect(summary.meanSwitchCorrectRtMs).toBe(620);
      expect(summary.meanStayCorrectRtMs).toBe(450);

      const missingSwitch = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 2,
          correctCount: 2,
          stayCorrect: 1,
          stayTotal: 1,
          reactionTimesMs: [420, 450],
          stayCorrectReactionTimesMs: [450],
        },
        cfg,
      );
      expect(missingSwitch.switchCostMs).toBeNull();
    });

    it('awards switch bonus points and preserves remaining time across pause/resume', () => {
      const stayRound: GlyphShiftRound = {
        index: 1,
        quadrant: 'top-right',
        rule: 'letter',
        letter: 'A',
        digit: '6',
        pairLabel: 'A 6',
        expectedSide: 'left',
        trialKind: 'stay',
        isSwitch: false,
        isStay: true,
        timeLimitMs: 2600,
      };
      const switchRound: GlyphShiftRound = {
        ...stayRound,
        index: 2,
        quadrant: 'bottom-right',
        rule: 'number',
        expectedSide: 'right',
        trialKind: 'switch',
        isSwitch: true,
        isStay: false,
      };

      const pStay = computePointsForCorrectRound(stayRound, 500, 2);
      const pSwitch = computePointsForCorrectRound(switchRound, 500, 2);
      expect(pSwitch - pStay).toBe(30);

      // Pause/resume freezes remaining time and excludes pause gap from RT.
      let state = createInitialGlyphShiftState();
      state = glyphShiftReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = glyphShiftReducer(state, { type: 'pause', nowMs: 1_650 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 650);

      state = glyphShiftReducer(state, { type: 'resume', nowMs: 11_650 });
      expect(state.paused).toBe(false);
      state = glyphShiftReducer(state, {
        type: 'answer',
        side: state.rounds[0].expectedSide,
        nowMs: 11_850,
      });
      expect(state.lastFeedback?.reactionMs).toBe(850);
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
            switchCorrect: 10,
            switchTotal: 10,
            stayCorrect: 11,
            stayTotal: 11,
            bestStreak: cfg.rounds,
            reactionTimesMs: [120, 180, 210],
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
