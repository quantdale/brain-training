import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ANTI_MASH_ACCURACY_CAP_THRESHOLD,
  GAME_ID,
  HIGH_LOW_ADAPTIVE_LEVELS,
  HIGH_LOW_ADAPTIVE_START_LEVEL,
  WRONG_ANSWER_SCORE_PENALTY,
  choiceLabel,
  compareRelative,
  computeHighLowAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createEmptyStats,
  createInitialTideSurgeState,
  difficultyConfigFor,
  generateAdaptiveHighLowTrial,
  generateHighLowSession,
  getHighLowAdaptiveLevel,
  meanOf,
  oppositeChoice,
  stepHighLowAdaptiveStaircase,
  tideSurgeReducer,
  type HighLowTrial,
  type TideSurgeState,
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
  throw new Error(`Unexpected operator "${op}" in "${displayText}"`);
}

function assertTrialInvariants(trial: HighLowTrial) {
  expect(Number.isSafeInteger(trial.previousValue)).toBe(true);
  expect(Number.isSafeInteger(trial.value)).toBe(true);
  expect(trial.value).not.toBe(trial.previousValue);
  expect(evaluateDisplayText(trial.displayText)).toBe(trial.value);
  const expected = trial.value > trial.previousValue ? 'higher' : 'lower';
  expect(trial.expectedChoice).toBe(expected);
  expect(trial.gap).toBe(Math.abs(trial.value - trial.previousValue));
  expect(trial.gap).toBeGreaterThanOrEqual(1);
  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1150);

  if (trial.kind === 'number') {
    expect(trial.operator).toBeNull();
    expect(trial.displayText).toBe(String(trial.value));
  } else {
    expect(trial.operator === '+' || trial.operator === '-').toBe(true);
    const leftOperand = Number.parseInt(trial.displayText.split(' ')[0], 10);
    expect(leftOperand).not.toBe(trial.previousValue);
  }
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): TideSurgeState {
  let state = createInitialTideSurgeState();
  state = tideSurgeReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = tideSurgeReducer(state, {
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
    if (i > 0) {
      expect(trial.previousValue).toBe(state.trials[i - 1].value);
    }

    const rtMs = trial.kind === 'expression' ? 520 : 380;
    now += rtMs;
    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    state = tideSurgeReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 220;
    state = tideSurgeReducer(state, { type: 'advance-trial', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles, versions, and helpers', () => {
    it('defines valid finite configs and exact trial counts for all 5 difficulties', () => {
      const expectedTrials: Record<DifficultyLevel, number> = {
        easy: 22,
        normal: 26,
        hard: 30,
        expert: 34,
        adaptive: 26,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.trials).toBe(expectedTrials[level]);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1300).toBe(true);
        expect(cfg.minValue).toBeGreaterThanOrEqual(1);
        expect(cfg.maxValue).toBeLessThanOrEqual(999);
        expect(cfg.minValue).toBeLessThan(cfg.maxValue);
        expect(cfg.minGap).toBeGreaterThanOrEqual(1);
        expect(cfg.minGap).toBeLessThanOrEqual(cfg.maxGap);
        expect(cfg.expressionRate).toBeGreaterThanOrEqual(0);
        expect(cfg.expressionRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('packs version numbers and resolves comparison helpers accurately', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);

      expect(compareRelative(53, 47)).toBe('higher');
      expect(compareRelative(41, 47)).toBe('lower');
      expect(oppositeChoice('higher')).toBe('lower');
      expect(oppositeChoice('lower')).toBe('higher');
      expect(choiceLabel('higher')).toBe('Higher');
      expect(choiceLabel('lower')).toBe('Lower');

      expect(meanOf([])).toBeNull();
      expect(meanOf([380, 421])).toBe(401);
    });
  });

  describe('deterministic seeded generation and continuous chain invariants', () => {
    it('produces identical continuous chains for the same seed and blocks 4+ monotonic streaks', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateHighLowSession('tide-seed-1', level);
        const second = generateHighLowSession('tide-seed-1', level);
        const other = generateHighLowSession('tide-seed-2', level);

        expect(first).toEqual(second);
        expect(first.trials.length).toBe(first.config.trials);
        expect(first.trials.map((t) => t.displayText)).not.toEqual(
          other.trials.map((t) => t.displayText),
        );

        let sameChoiceRun = 0;
        let prevChoice: string | null = null;
        for (let i = 0; i < first.trials.length; i += 1) {
          const trial = first.trials[i];
          assertTrialInvariants(trial);

          // Strict continuous chain: PREVIOUS equals last beat's resolved NOW value.
          if (i > 0) {
            expect(trial.previousValue).toBe(first.trials[i - 1].value);
          }

          // Strict range and gap adherence on fixed sessions.
          expect(trial.value).toBeGreaterThanOrEqual(first.config.minValue);
          expect(trial.value).toBeLessThanOrEqual(first.config.maxValue);
          expect(trial.gap).toBeGreaterThanOrEqual(first.config.minGap);
          expect(trial.gap).toBeLessThanOrEqual(first.config.maxGap);

          if (trial.expectedChoice === prevChoice) {
            sameChoiceRun += 1;
          } else {
            prevChoice = trial.expectedChoice;
            sameChoiceRun = 1;
          }
          expect(sameChoiceRun).toBeLessThanOrEqual(3);
        }
      }
    });

    it('keeps ~50/50 Higher/Lower balance and emits quick add/sub expressions on Hard & Expert', () => {
      const easy = generateHighLowSession('easy-tide', 'easy');
      for (const trial of easy.trials) {
        expect(trial.kind).toBe('number');
        expect(trial.value).toBeGreaterThanOrEqual(1);
        expect(trial.value).toBeLessThanOrEqual(99);
        expect(trial.gap).toBeGreaterThanOrEqual(10);
        expect(trial.gap).toBeLessThanOrEqual(30);
      }

      let higherCount = 0;
      let lowerCount = 0;
      let exprAdd = 0;
      let exprSub = 0;

      for (let s = 0; s < 16; s += 1) {
        const expert = generateHighLowSession(`expert-balance-${s}`, 'expert');
        for (const trial of expert.trials) {
          assertTrialInvariants(trial);
          if (trial.expectedChoice === 'higher') higherCount += 1;
          else lowerCount += 1;
          if (trial.operator === '+') exprAdd += 1;
          if (trial.operator === '-') exprSub += 1;
        }
      }

      const total = higherCount + lowerCount;
      const higherRatio = higherCount / total;
      expect(higherRatio).toBeGreaterThan(0.4);
      expect(higherRatio).toBeLessThan(0.6);
      expect(exprAdd).toBeGreaterThan(25);
      expect(exprSub).toBeGreaterThan(25);
    });

    it('defines all 7 exact adaptive staircase levels and deterministic single trials', () => {
      expect(HIGH_LOW_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(HIGH_LOW_ADAPTIVE_LEVELS.map((l) => l.roundTimeMs)).toEqual([
        2500, 2150, 1900, 1700, 1550, 1420, 1300,
      ]);
      expect(HIGH_LOW_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.16, 0.30, 0.46, 0.62, 0.76, 0.88, 1.0,
      ]);
      expect(HIGH_LOW_ADAPTIVE_LEVELS.map((l) => l.expressionRate)).toEqual([
        0, 0, 0, 0, 0.2, 0.35, 0.5,
      ]);

      const t0a = generateAdaptiveHighLowTrial('adapt-1', 0, HIGH_LOW_ADAPTIVE_START_LEVEL, []);
      const t0b = generateAdaptiveHighLowTrial('adapt-1', 0, HIGH_LOW_ADAPTIVE_START_LEVEL, []);
      expect(t0a).toEqual(t0b);
      expect(t0a.kind).toBe('number');
      assertTrialInvariants(t0a);

      const t1 = generateAdaptiveHighLowTrial('adapt-1', 1, 6, [t0a]);
      expect(t1.previousValue).toBe(t0a.value);
      expect(t1.timeLimitMs).toBe(1300);
      assertTrialInvariants(t1);
    });
  });

  describe('real adaptive 3-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 3 consecutive correct answers and steps down immediately on a miss', () => {
      const s1 = stepHighLowAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepHighLowAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });

      const s3 = stepHighLowAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepHighLowAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      // Boundary clamping at top and floor.
      expect(
        stepHighLowAdaptiveStaircase(HIGH_LOW_ADAPTIVE_LEVELS.length - 1, 2, true),
      ).toEqual({ nextLevel: HIGH_LOW_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepHighLowAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-tide-9', true);
      const low = runAdaptiveReducerSession('adaptive-tide-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(HIGH_LOW_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.expressionRate).toBeGreaterThan(low.config.expressionRate);
      expect(high.stats.expressionTotal).toBeGreaterThan(0);

      expect(high.config.challengeRating).toBeGreaterThan(0.82);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getHighLowAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeHighLowAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeHighLowAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('anti-exploit integrity, penalties, timeout, and pause safety', () => {
    it('penalizes wrong answers by breaking streak and subtracting score (clamped at 0)', () => {
      let state = createInitialTideSurgeState();
      state = tideSurgeReducer(state, {
        type: 'start-session',
        sessionId: 'pen-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'penalty-seed',
      });

      const t0 = state.trials[0];
      state = tideSurgeReducer(state, {
        type: 'answer',
        choice: t0.expectedChoice,
        nowMs: 1_420,
      });
      const scoreAfterHit = state.stats.score;
      expect(scoreAfterHit).toBeGreaterThan(100);
      expect(state.stats.streak).toBe(1);

      state = tideSurgeReducer(state, { type: 'advance-trial', nowMs: 1_650 });

      const t1 = state.trials[1];
      state = tideSurgeReducer(state, {
        type: 'answer',
        choice: oppositeChoice(t1.expectedChoice),
        nowMs: 1_950,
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
          trialsPlayed: 26,
          correctCount: 13,
          wrongCount: 13,
          bestStreak: 4,
          reactionTimesMs: Array(26).fill(80),
          correctReactionTimesMs: Array(13).fill(80),
        },
        cfg,
      );
      expect(mashed.accuracy).toBe(0.5);
      expect(mashed.accuracy).toBeLessThan(ANTI_MASH_ACCURACY_CAP_THRESHOLD);
      expect(mashed.normalizedResult).toBeLessThanOrEqual(0.5);

      const zeroCorrectFastMash = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 26,
          correctCount: 0,
          wrongCount: 26,
          reactionTimesMs: Array(26).fill(60),
          correctReactionTimesMs: [],
        },
        cfg,
      );
      expect(zeroCorrectFastMash.normalizedResult).toBe(0);

      const perfectFast = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 26,
          correctCount: 26,
          bestStreak: 26,
          reactionTimesMs: Array(26).fill(320),
          correctReactionTimesMs: Array(26).fill(320),
        },
        cfg,
      );
      expect(perfectFast.normalizedResult).toBeCloseTo(1, 10);

      expect(computeSessionSummary(createEmptyStats(), cfg, 1.5).normalizedResult).toBe(1);
      expect(computeSessionSummary(createEmptyStats(), cfg, -0.5).normalizedResult).toBe(0);
    });

    it('awards expression bonus, handles timeouts, and preserves remaining time & RT across pause/resume', () => {
      const numTrial: HighLowTrial = {
        index: 0,
        previousValue: 42,
        kind: 'number',
        displayText: '45',
        value: 45,
        expectedChoice: 'higher',
        operator: null,
        gap: 3,
        timeLimitMs: 1550,
        tierLevel: 4,
      };
      const exprTrial: HighLowTrial = {
        index: 1,
        previousValue: 42,
        kind: 'expression',
        displayText: '38 + 7',
        value: 45,
        expectedChoice: 'higher',
        operator: '+',
        gap: 3,
        timeLimitMs: 1550,
        tierLevel: 4,
      };
      expect(
        computePointsForCorrectTrial(exprTrial, 500, 1) -
          computePointsForCorrectTrial(numTrial, 500, 1),
      ).toBe(25);

      let state = createInitialTideSurgeState();
      state = tideSurgeReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.trials[0].timeLimitMs;
      state = tideSurgeReducer(state, { type: 'pause', nowMs: 1_550 });
      expect(state.paused).toBe(true);
      expect(state.trialRemainingMs).toBe(initialLimit - 550);

      // Resume 10 seconds later; remaining window stays exact and RT excludes pause gap.
      state = tideSurgeReducer(state, { type: 'resume', nowMs: 11_550 });
      expect(state.paused).toBe(false);
      state = tideSurgeReducer(state, {
        type: 'answer',
        choice: state.trials[0].expectedChoice,
        nowMs: 11_750,
      });
      expect(state.lastFeedback?.reactionMs).toBe(750);

      // Advance to next trial and verify timeout records timeoutCount cleanly.
      state = tideSurgeReducer(state, { type: 'advance-trial', nowMs: 12_000 });
      state = tideSurgeReducer(state, { type: 'trial-timeout', nowMs: 14_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.stats.streak).toBe(0);
    });
  });
});
