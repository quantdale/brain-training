import { describe, expect, it } from '@jest/globals';
import { createRng, type DifficultyLevel } from '@/sdk';

import {
  DIGIT_SPAN_ADAPTIVE_LEVELS,
  DIGIT_SPAN_ADAPTIVE_START_LEVEL,
  GAME_ID,
  SCORING_VERSION,
  computeDigitSpanAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createDigitSpanStaircase,
  createEmptyStats,
  createInitialDigitSpanState,
  digitSpanReducer,
  difficultyConfigFor,
  expectedSequenceFor,
  generateAdaptiveDigitSpanRound,
  generateDigitSpanSession,
  generateDigitSequence,
  getDigitSpanAdaptiveLevel,
  sequencesMatch,
  stepDigitSpanStaircase,
  type DigitSpanRound,
  type DigitSpanState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertDigitSequenceInvariants(digits: readonly number[], expectedSpan: number) {
  expect(digits.length).toBe(expectedSpan);
  for (let i = 0; i < digits.length; i += 1) {
    const d = digits[i];
    expect(Number.isInteger(d)).toBe(true);
    expect(d).toBeGreaterThanOrEqual(0);
    expect(d).toBeLessThanOrEqual(9);
    if (i >= 1) {
      expect(d).not.toBe(digits[i - 1]);
    }
    if (i >= 2) {
      const step1 = digits[i - 1] - digits[i - 2];
      const step2 = d - digits[i - 1];
      const isMonotonicRun =
        (step1 === 1 && step2 === 1) || (step1 === -1 && step2 === -1);
      expect(isMonotonicRun).toBe(false);
    }
  }
}

function assertRoundInvariants(round: DigitSpanRound) {
  assertDigitSequenceInvariants(round.digits, round.span);
  expect(round.flashMs).toBeGreaterThanOrEqual(400);
  expect(round.expectedDigits).toEqual(expectedSequenceFor(round.digits, round.direction));
}

function advanceShowPhaseToInput(initial: DigitSpanState, startNow: number): {
  state: DigitSpanState;
  now: number;
} {
  let state = initial;
  let now = startNow;
  let guard = 0;
  while (state.phase === 'show') {
    guard += 1;
    expect(guard).toBeLessThan(40);
    now += 200;
    state = digitSpanReducer(state, { type: 'flash-step', nowMs: now });
  }
  expect(state.phase).toBe('input');
  return { state, now };
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): DigitSpanState {
  let state = createInitialDigitSpanState();
  state = digitSpanReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = digitSpanReducer(state, {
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

    const steppedShow = advanceShowPhaseToInput(state, now);
    state = steppedShow.state;
    now = steppedShow.now;

    const toEnter = answerCorrectly
      ? round.expectedDigits
      : round.expectedDigits.map((d, idx) => (idx === 0 ? (d + 1) % 10 : d));

    for (const digit of toEnter) {
      now += 220;
      state = digitSpanReducer(state, { type: 'enter-digit', digit, nowMs: now });
    }
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe(answerCorrectly ? 'correct' : 'wrong');

    now += 800;
    state = digitSpanReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions and difficulty profiles', () => {
    it('exports packed version numbers and valid difficulty configs for all 5 levels', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBeGreaterThanOrEqual(6);
        expect(cfg.rounds).toBeLessThanOrEqual(8);
        expect(cfg.startSpan).toBeGreaterThanOrEqual(3);
        expect(cfg.maxSpan).toBeGreaterThanOrEqual(cfg.startSpan);
        expect(cfg.flashMs).toBeGreaterThanOrEqual(520);
        expect(cfg.reverseRate).toBeGreaterThanOrEqual(0);
        expect(cfg.reverseRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').reverseRate).toBe(0);
      expect(difficultyConfigFor('easy').rounds).toBe(6);
      expect(difficultyConfigFor('normal').rounds).toBe(6);
      expect(difficultyConfigFor('hard').rounds).toBe(7);
      expect(difficultyConfigFor('expert').rounds).toBe(8);
      expect(difficultyConfigFor('adaptive').rounds).toBe(7);
    });
  });

  describe('deterministic digit generation and sequence invariants', () => {
    it('never generates consecutive duplicates or 3+ monotonic runs across 200 seeded draws', () => {
      for (let s = 0; s < 200; s += 1) {
        const rng = createRng(`vault-stress-${s}`);
        const span = 3 + (s % 6); // spans 3..8
        const digits = generateDigitSequence(rng, span);
        assertDigitSequenceInvariants(digits, span);
      }
    });

    it('produces identical sessions for the same seed and distinct sessions for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateDigitSpanSession('vault-seed-a', level);
        const second = generateDigitSpanSession('vault-seed-a', level);
        const other = generateDigitSpanSession('vault-seed-b', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => r.digits.join(''))).not.toEqual(
          other.rounds.map((r) => r.digits.join('')),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }

        if (level === 'easy') {
          expect(first.rounds.every((r) => r.direction === 'forward')).toBe(true);
        } else {
          expect(first.rounds.some((r) => r.direction === 'reverse')).toBe(true);
        }
      }
    });

    it('generates deterministic single adaptive rounds and keeps round 0 forward', () => {
      const r0a = generateAdaptiveDigitSpanRound('adapt-seed', 0, DIGIT_SPAN_ADAPTIVE_START_LEVEL);
      const r0b = generateAdaptiveDigitSpanRound('adapt-seed', 0, DIGIT_SPAN_ADAPTIVE_START_LEVEL);
      expect(r0a).toEqual(r0b);
      expect(r0a.direction).toBe('forward');
      expect(r0a.span).toBe(5);
      expect(r0a.flashMs).toBe(740);
      assertRoundInvariants(r0a);

      const lvl6 = generateAdaptiveDigitSpanRound('adapt-seed', 4, 6);
      expect(lvl6.span).toBe(8);
      expect(lvl6.flashMs).toBe(520);
      assertRoundInvariants(lvl6);
    });
  });

  describe('real 7-level 2-up / 1-down adaptive staircase', () => {
    it('matches the exact 7-tier table and 2-up/1-down transition rules', () => {
      expect(DIGIT_SPAN_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(getDigitSpanAdaptiveLevel(0)).toEqual({
        level: 0,
        span: 3,
        flashMs: 850,
        reverseRate: 0,
        challengeRating: 0.16,
      });
      expect(getDigitSpanAdaptiveLevel(2)).toEqual({
        level: 2,
        span: 5,
        flashMs: 740,
        reverseRate: 0.25,
        challengeRating: 0.46,
      });
      expect(getDigitSpanAdaptiveLevel(6)).toEqual({
        level: 6,
        span: 8,
        flashMs: 520,
        reverseRate: 0.75,
        challengeRating: 1.0,
      });

      let s = createDigitSpanStaircase(2);
      s = stepDigitSpanStaircase(s, true);
      expect(s.level).toBe(2);
      expect(s.consecutivePasses).toBe(1);

      s = stepDigitSpanStaircase(s, true);
      expect(s.level).toBe(3);
      expect(s.consecutivePasses).toBe(0);

      s = stepDigitSpanStaircase(s, false);
      expect(s.level).toBe(2);
      expect(s.consecutivePasses).toBe(0);

      // Boundary clamping at 0 and 6.
      let floor = createDigitSpanStaircase(0);
      floor = stepDigitSpanStaircase(floor, false);
      expect(floor.level).toBe(0);

      let ceiling = createDigitSpanStaircase(6);
      ceiling = stepDigitSpanStaircase(ceiling, true);
      ceiling = stepDigitSpanStaircase(ceiling, true);
      expect(ceiling.level).toBe(6);
    });

    it('climbs on high accuracy and drops on low accuracy with dynamic challengeRating', () => {
      const high = runAdaptiveReducerSession('adaptive-vault-7', true);
      const low = runAdaptiveReducerSession('adaptive-vault-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(5);
      expect(low.adaptiveLevel).toBe(0);

      // High run progresses to longer spans and faster flash pacing than low run.
      expect(high.rounds[high.rounds.length - 1].span).toBeGreaterThan(
        low.rounds[low.rounds.length - 1].span,
      );
      expect(high.stats.maxSpanCleared).toBe(7);
      expect(low.stats.maxSpanCleared).toBe(0);

      // Live challengeRating is dynamically computed and never stuck at 0.5.
      expect(high.config.challengeRating).toBeGreaterThan(0.75);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.16);
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeDigitSpanAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeDigitSpanAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('reducer mechanics, backspace, pause safety, and scoring bounds', () => {
    it('supports backspace edits, rejects invalid digits, and preserves recall timing across pause/resume', () => {
      let state = createInitialDigitSpanState();
      state = digitSpanReducer(state, {
        type: 'start-session',
        sessionId: 'pause-vault',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'vault-pause',
      });

      const showDone = advanceShowPhaseToInput(state, 1_000);
      state = showDone.state;
      const inputOpenAt = showDone.now;
      const expected = state.rounds[0].expectedDigits;

      // Enter first digit, then delete via backspace.
      state = digitSpanReducer(state, {
        type: 'enter-digit',
        digit: (expected[0] + 3) % 10,
        nowMs: inputOpenAt + 300,
      });
      expect(state.enteredDigits).toHaveLength(1);
      state = digitSpanReducer(state, { type: 'backspace' });
      expect(state.enteredDigits).toHaveLength(0);

      // Invalid digit ignored.
      const beforeInvalid = state;
      state = digitSpanReducer(state, { type: 'enter-digit', digit: 12, nowMs: inputOpenAt + 350 });
      expect(state).toBe(beforeInvalid);

      // Pause 500ms into input, resume 20s later, then enter the full code.
      state = digitSpanReducer(state, { type: 'pause', nowMs: inputOpenAt + 500 });
      expect(state.paused).toBe(true);

      // Inputs while paused are ignored.
      const pausedSnap = state;
      state = digitSpanReducer(state, { type: 'enter-digit', digit: expected[0], nowMs: inputOpenAt + 1_000 });
      expect(state).toBe(pausedSnap);

      state = digitSpanReducer(state, { type: 'resume', nowMs: inputOpenAt + 20_500 });
      expect(state.paused).toBe(false);

      let now = inputOpenAt + 20_500;
      for (const digit of expected) {
        now += 100;
        state = digitSpanReducer(state, { type: 'enter-digit', digit, nowMs: now });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      // 500ms before pause + span * 100ms after resume (20s pause excluded).
      expect(state.lastFeedback?.recallMs).toBe(500 + expected.length * 100);
    });

    it('awards reverse bonus and keeps normalizedResult strictly within [0, 1]', () => {
      const fwdRound: DigitSpanRound = {
        index: 0,
        span: 5,
        flashMs: 740,
        direction: 'forward',
        digits: [2, 7, 4, 9, 1],
        expectedDigits: [2, 7, 4, 9, 1],
      };
      const revRound: DigitSpanRound = {
        ...fwdRound,
        direction: 'reverse',
        expectedDigits: [1, 9, 4, 7, 2],
      };

      expect(sequencesMatch([1, 2, 3], [1, 2, 3])).toBe(true);
      expect(sequencesMatch([1, 2, 3], [3, 2, 1])).toBe(false);
      expect(
        computePointsForCorrectRound(revRound, 2) - computePointsForCorrectRound(fwdRound, 2),
      ).toBe(45);

      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            maxSpanCleared: cfg.maxSpan,
            bestStreak: cfg.rounds,
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: 0,
            wrongCount: cfg.rounds,
          },
          cfg,
        ),
        computeSessionSummary(createEmptyStats(), cfg, 1.4),
        computeSessionSummary(createEmptyStats(), cfg, -0.3),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }

      expect(cases[0].normalizedResult).toBe(0);
      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[2].normalizedResult).toBe(0);
      expect(cases[3].normalizedResult).toBe(1);
      expect(cases[4].normalizedResult).toBe(0);
    });
  });
});
