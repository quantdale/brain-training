import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ANTI_MASH_ACCURACY_CAP_THRESHOLD,
  GAME_ID,
  PARITY_ADAPTIVE_LEVELS,
  PARITY_ADAPTIVE_START_LEVEL,
  WRONG_ANSWER_SCORE_PENALTY,
  computeParityAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createEmptyStats,
  createInitialParityDashState,
  difficultyConfigFor,
  generateAdaptiveParityTrial,
  generateParitySession,
  getParityAdaptiveLevel,
  meanOf,
  oppositeParity,
  parityDashReducer,
  parityLabel,
  parityOf,
  stepParityAdaptiveStaircase,
  type ParityDashState,
  type ParityTrial,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function evaluateDisplayText(displayText: string): number {
  const parts = displayText.split(' ');
  if (parts.length === 1) {
    return Number.parseInt(parts[0], 10);
  }
  const a = Number.parseInt(parts[0], 10);
  const op = parts[1];
  const b = Number.parseInt(parts[2], 10);
  if (op === '+') return a + b;
  if (op === '\u2212') return a - b;
  if (op === '\u00D7') return a * b;
  throw new Error(`Unexpected operator "${op}" in "${displayText}"`);
}

function assertTrialInvariants(trial: ParityTrial) {
  expect(Number.isSafeInteger(trial.value)).toBe(true);
  expect(evaluateDisplayText(trial.displayText)).toBe(trial.value);
  const expected = Math.abs(trial.value) % 2 === 1 ? 'odd' : 'even';
  expect(trial.expectedParity).toBe(expected);
  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1150);
  if (trial.kind === 'number') {
    expect(trial.operator).toBeNull();
    expect(trial.displayText).toBe(String(trial.value));
  } else {
    expect(trial.operator).not.toBeNull();
    expect(trial.value).toBeGreaterThan(0);
  }
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): ParityDashState {
  let state = createInitialParityDashState();
  state = parityDashReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = parityDashReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.trials;
  for (let i = 0; i < planned; i += 1) {
    const trial = state.trials[state.trialIndex];
    expect(trial).toBeDefined();
    assertTrialInvariants(trial);

    const rtMs = trial.kind === 'expression' ? 520 : 380;
    now += rtMs;
    const choice = answerCorrectly
      ? trial.expectedParity
      : oppositeParity(trial.expectedParity);
    state = parityDashReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 220;
    state = parityDashReducer(state, { type: 'advance-trial', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles, versions, and helpers', () => {
    it('defines valid finite configs and exact trial counts for all 5 difficulties', () => {
      const expectedTrials: Record<DifficultyLevel, number> = {
        easy: 24,
        normal: 28,
        hard: 32,
        expert: 36,
        adaptive: 28,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.trials).toBe(expectedTrials[level]);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1300).toBe(true);
        expect(cfg.minDigits).toBeGreaterThanOrEqual(1);
        expect(cfg.maxDigits).toBeLessThanOrEqual(4);
        expect(cfg.minDigits).toBeLessThanOrEqual(cfg.maxDigits);
        expect(cfg.expressionRate).toBeGreaterThanOrEqual(0);
        expect(cfg.expressionRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('packs version numbers and resolves parity helpers accurately', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);

      expect(parityOf(0)).toBe('even');
      expect(parityOf(17)).toBe('odd');
      expect(parityOf(48)).toBe('even');
      expect(parityOf(-13)).toBe('odd');
      expect(oppositeParity('odd')).toBe('even');
      expect(oppositeParity('even')).toBe('odd');
      expect(parityLabel('odd')).toBe('Odd');
      expect(parityLabel('even')).toBe('Even');

      expect(meanOf([])).toBeNull();
      expect(meanOf([380, 421])).toBe(401);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed and distinct prompts for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateParitySession('reef-seed-1', level);
        const second = generateParitySession('reef-seed-1', level);
        const other = generateParitySession('reef-seed-2', level);

        expect(first).toEqual(second);
        expect(first.trials.length).toBe(first.config.trials);
        expect(first.trials.map((t) => t.displayText)).not.toEqual(
          other.trials.map((t) => t.displayText),
        );

        let sameParityRun = 0;
        let prevParity: string | null = null;
        let prevDisplay: string | null = null;
        for (const trial of first.trials) {
          assertTrialInvariants(trial);
          expect(trial.displayText).not.toBe(prevDisplay);
          prevDisplay = trial.displayText;

          if (trial.expectedParity === prevParity) {
            sameParityRun += 1;
          } else {
            prevParity = trial.expectedParity;
            sameParityRun = 1;
          }
          expect(sameParityRun).toBeLessThanOrEqual(3);
        }
      }
    });

    it('restricts Easy to 1-2 digit numbers and mixes balanced multiplication parity on Expert', () => {
      const easy = generateParitySession('easy-check', 'easy');
      for (const trial of easy.trials) {
        expect(trial.kind).toBe('number');
        expect(trial.value).toBeGreaterThanOrEqual(1);
        expect(trial.value).toBeLessThanOrEqual(99);
      }

      // Sample across multiple Expert seeds to confirm odd & even multiplication balance.
      let mulOdd = 0;
      let mulEven = 0;
      for (let s = 0; s < 12; s += 1) {
        const expert = generateParitySession(`mul-balance-${s}`, 'expert');
        for (const trial of expert.trials) {
          assertTrialInvariants(trial);
          if (trial.operator === '*') {
            if (trial.expectedParity === 'odd') mulOdd += 1;
            else mulEven += 1;
          }
        }
      }
      expect(mulOdd).toBeGreaterThan(15);
      expect(mulEven).toBeGreaterThan(15);
    });

    it('generates deterministic single adaptive trials across all 7 levels', () => {
      expect(PARITY_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(PARITY_ADAPTIVE_LEVELS.map((l) => l.roundTimeMs)).toEqual([
        2600, 2250, 2000, 1800, 1600, 1450, 1300,
      ]);
      expect(PARITY_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.16, 0.30, 0.46, 0.62, 0.76, 0.88, 1.0,
      ]);

      const t0a = generateAdaptiveParityTrial('adapt-1', 0, PARITY_ADAPTIVE_START_LEVEL, []);
      const t0b = generateAdaptiveParityTrial('adapt-1', 0, PARITY_ADAPTIVE_START_LEVEL, []);
      expect(t0a).toEqual(t0b);
      expect(t0a.kind).toBe('number');
      assertTrialInvariants(t0a);

      const tHigh = generateAdaptiveParityTrial('adapt-1', 12, 6, [t0a]);
      expect(tHigh.timeLimitMs).toBe(1300);
      assertTrialInvariants(tHigh);
    });
  });

  describe('real adaptive 3-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 3 consecutive correct answers and steps down immediately on a miss', () => {
      const s1 = stepParityAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepParityAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });

      const s3 = stepParityAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepParityAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      // Boundary clamping at top and floor.
      expect(
        stepParityAdaptiveStaircase(PARITY_ADAPTIVE_LEVELS.length - 1, 2, true),
      ).toEqual({ nextLevel: PARITY_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepParityAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-reef-9', true);
      const low = runAdaptiveReducerSession('adaptive-reef-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(PARITY_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.expressionRate).toBeGreaterThan(low.config.expressionRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getParityAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeParityAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeParityAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('anti-exploit integrity, penalties, and pause safety', () => {
    it('penalizes wrong answers by breaking streak and subtracting score (clamped at 0)', () => {
      let state = createInitialParityDashState();
      state = parityDashReducer(state, {
        type: 'start-session',
        sessionId: 'pen-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'penalty-seed',
      });

      // Answer trial 0 correctly to build score and streak.
      const t0 = state.trials[0];
      state = parityDashReducer(state, {
        type: 'answer',
        choice: t0.expectedParity,
        nowMs: 1_450,
      });
      const scoreAfterHit = state.stats.score;
      expect(scoreAfterHit).toBeGreaterThan(100);
      expect(state.stats.streak).toBe(1);

      state = parityDashReducer(state, { type: 'advance-trial', nowMs: 1_700 });

      // Answer trial 1 wrong -> streak resets and WRONG_ANSWER_SCORE_PENALTY deducted.
      const t1 = state.trials[1];
      state = parityDashReducer(state, {
        type: 'answer',
        choice: oppositeParity(t1.expectedParity),
        nowMs: 2_000,
      });
      expect(state.stats.streak).toBe(0);
      expect(state.stats.score).toBe(scoreAfterHit - WRONG_ANSWER_SCORE_PENALTY);
      expect(state.lastFeedback?.pointsDelta).toBe(-WRONG_ANSWER_SCORE_PENALTY);
    });

    it('caps normalizedResult <= accuracy when accuracy < 0.65 so 50% mashing cannot score high', () => {
      const cfg = difficultyConfigFor('normal');
      const mashed = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 28,
          correctCount: 14, // 50% accuracy
          wrongCount: 14,
          bestStreak: 4,
          reactionTimesMs: Array(28).fill(80),
          correctReactionTimesMs: Array(14).fill(80),
        },
        cfg,
      );
      expect(mashed.accuracy).toBe(0.5);
      expect(mashed.accuracy).toBeLessThan(ANTI_MASH_ACCURACY_CAP_THRESHOLD);
      expect(mashed.normalizedResult).toBeLessThanOrEqual(0.5);

      const zeroCorrectFastMash = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 28,
          correctCount: 0,
          wrongCount: 28,
          reactionTimesMs: Array(28).fill(60),
          correctReactionTimesMs: [],
        },
        cfg,
      );
      expect(zeroCorrectFastMash.normalizedResult).toBe(0);

      const perfectFast = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 28,
          correctCount: 28,
          bestStreak: 28,
          reactionTimesMs: Array(28).fill(320),
          correctReactionTimesMs: Array(28).fill(320),
        },
        cfg,
      );
      expect(perfectFast.normalizedResult).toBeCloseTo(1, 10);

      // Clamping checks for forcedNormalized.
      expect(computeSessionSummary(createEmptyStats(), cfg, 1.5).normalizedResult).toBe(1);
      expect(computeSessionSummary(createEmptyStats(), cfg, -0.5).normalizedResult).toBe(0);
    });

    it('awards expression bonus and preserves remaining time & RT across pause/resume', () => {
      const numTrial: ParityTrial = {
        index: 0,
        kind: 'number',
        displayText: '42',
        value: 42,
        expectedParity: 'even',
        operator: null,
        timeLimitMs: 2000,
        tierLevel: 2,
      };
      const exprTrial: ParityTrial = {
        index: 1,
        kind: 'expression',
        displayText: '14 + 9',
        value: 23,
        expectedParity: 'odd',
        operator: '+',
        timeLimitMs: 2000,
        tierLevel: 2,
      };
      expect(
        computePointsForCorrectTrial(exprTrial, 500, 1) -
          computePointsForCorrectTrial(numTrial, 500, 1),
      ).toBe(25);

      let state = createInitialParityDashState();
      state = parityDashReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.trials[0].timeLimitMs;
      state = parityDashReducer(state, { type: 'pause', nowMs: 1_550 });
      expect(state.paused).toBe(true);
      expect(state.trialRemainingMs).toBe(initialLimit - 550);

      // Resume 10 seconds later; remaining window stays exact and RT excludes pause gap.
      state = parityDashReducer(state, { type: 'resume', nowMs: 11_550 });
      expect(state.paused).toBe(false);
      state = parityDashReducer(state, {
        type: 'answer',
        choice: state.trials[0].expectedParity,
        nowMs: 11_750,
      });
      expect(state.lastFeedback?.reactionMs).toBe(750);
    });
  });
});
