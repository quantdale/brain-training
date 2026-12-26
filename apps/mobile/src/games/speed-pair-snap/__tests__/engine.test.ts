import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ANTI_MASH_ACCURACY_CAP_THRESHOLD,
  CONFUSABLE_MAP,
  GAME_ID,
  PAIR_SNAP_ADAPTIVE_LEVELS,
  PAIR_SNAP_ADAPTIVE_START_LEVEL,
  SAFE_ALPHABET,
  WRONG_ANSWER_SCORE_PENALTY,
  choiceLabel,
  computeDiffIndices,
  computePairSnapAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createEmptyStats,
  createInitialPairSnapState,
  difficultyConfigFor,
  generateAdaptivePairSnapTrial,
  generatePairSnapSession,
  getPairSnapAdaptiveLevel,
  meanOf,
  oppositeChoice,
  pairSnapReducer,
  stepPairSnapAdaptiveStaircase,
  type PairSnapState,
  type PairSnapTrial,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertTrialInvariants(trial: PairSnapTrial) {
  expect(trial.topCode.length).toBe(trial.bottomCode.length);
  expect(trial.topCode.length).toBeGreaterThanOrEqual(3);
  expect(trial.topCode.length).toBeLessThanOrEqual(6);
  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1450);

  // Only crisp unambiguous characters from SAFE_ALPHABET (no O, I, 0, 1).
  for (const ch of `${trial.topCode}${trial.bottomCode}`) {
    expect(SAFE_ALPHABET.includes(ch)).toBe(true);
    expect(['O', 'I', '0', '1']).not.toContain(ch);
  }

  const computedDiffs = computeDiffIndices(trial.topCode, trial.bottomCode);
  expect(trial.diffIndices).toEqual(computedDiffs);

  if (trial.expectedChoice === 'same') {
    expect(trial.topCode).toBe(trial.bottomCode);
    expect(trial.mismatchKind).toBe('none');
    expect(trial.diffIndices).toHaveLength(0);
  } else {
    expect(trial.topCode).not.toBe(trial.bottomCode);
    expect(trial.mismatchKind).not.toBe('none');
    if (trial.mismatchKind === 'transposition') {
      expect(trial.diffIndices).toHaveLength(2);
      const [i, j] = trial.diffIndices;
      expect(j).toBe(i + 1);
      expect(trial.topCode[i]).toBe(trial.bottomCode[j]);
      expect(trial.topCode[j]).toBe(trial.bottomCode[i]);
    } else if (trial.mismatchKind === 'confusable') {
      expect(trial.diffIndices).toHaveLength(1);
      const idx = trial.diffIndices[0];
      expect(CONFUSABLE_MAP[trial.topCode[idx]]).toBe(trial.bottomCode[idx]);
    } else {
      expect(trial.mismatchKind).toBe('clear');
      expect(trial.diffIndices).toHaveLength(1);
      const idx = trial.diffIndices[0];
      expect(CONFUSABLE_MAP[trial.topCode[idx]]).not.toBe(trial.bottomCode[idx]);
    }
  }
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): PairSnapState {
  let state = createInitialPairSnapState();
  state = pairSnapReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = pairSnapReducer(state, {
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

    const rtMs = 460;
    now += rtMs;
    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    state = pairSnapReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 240;
    state = pairSnapReducer(state, { type: 'advance-trial', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles, versions, and helpers', () => {
    it('defines valid finite configs and exact trial counts for all 5 difficulties', () => {
      const expectedTrials: Record<DifficultyLevel, number> = {
        easy: 20,
        normal: 24,
        hard: 28,
        expert: 32,
        adaptive: 24,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.trials).toBe(expectedTrials[level]);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1650).toBe(true);
        expect(cfg.codeLength).toBeGreaterThanOrEqual(3);
        expect(cfg.codeLength).toBeLessThanOrEqual(6);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('packs version numbers and resolves pair helpers accurately', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);

      expect(oppositeChoice('same')).toBe('different');
      expect(oppositeChoice('different')).toBe('same');
      expect(choiceLabel('same')).toBe('Exact Match');
      expect(choiceLabel('different')).toBe('Different');
      expect(computeDiffIndices('K7M4', 'K7M4')).toEqual([]);
      expect(computeDiffIndices('K7M4', 'K7N4')).toEqual([2]);
      expect(computeDiffIndices('K7M4P', 'K74MP')).toEqual([2, 3]);

      expect(meanOf([])).toBeNull();
      expect(meanOf([410, 451])).toBe(431);
    });
  });

  describe('deterministic seeded generation & answer balance', () => {
    it('produces identical sessions for the same seed and prevents 3+ identical answers in a row', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generatePairSnapSession('coral-seed-1', level);
        const second = generatePairSnapSession('coral-seed-1', level);
        const other = generatePairSnapSession('coral-seed-2', level);

        expect(first).toEqual(second);
        expect(first.trials.length).toBe(first.config.trials);
        expect(first.trials.map((t) => `${t.topCode}/${t.bottomCode}`)).not.toEqual(
          other.trials.map((t) => `${t.topCode}/${t.bottomCode}`),
        );

        let sameRun = 0;
        let prevChoice: string | null = null;
        let prevTop: string | null = null;
        let sameCount = 0;
        let diffCount = 0;

        for (const trial of first.trials) {
          assertTrialInvariants(trial);
          expect(trial.topCode).not.toBe(prevTop);
          prevTop = trial.topCode;

          if (trial.expectedChoice === 'same') sameCount += 1;
          else diffCount += 1;

          if (trial.expectedChoice === prevChoice) {
            sameRun += 1;
          } else {
            prevChoice = trial.expectedChoice;
            sameRun = 1;
          }
          // Strictly prevents 3+ identical answers in a row (max consecutive run <= 2).
          expect(sameRun).toBeLessThanOrEqual(2);
        }

        // Balanced ~50% exact match / ~50% mismatch.
        expect(sameCount).toBeGreaterThanOrEqual(Math.floor(first.trials.length * 0.35));
        expect(diffCount).toBeGreaterThanOrEqual(Math.floor(first.trials.length * 0.35));
      }
    });

    it('enforces tier mismatch rules: clear on Easy, confusable on Normal, middle-only on Expert', () => {
      const easy = generatePairSnapSession('tier-easy', 'easy');
      for (const trial of easy.trials) {
        expect(trial.topCode.length).toBe(3);
        if (trial.expectedChoice === 'different') {
          expect(trial.mismatchKind).toBe('clear');
        }
      }

      const normal = generatePairSnapSession('tier-normal', 'normal');
      for (const trial of normal.trials) {
        expect(trial.topCode.length).toBe(4);
        if (trial.expectedChoice === 'different') {
          expect(trial.mismatchKind).toBe('confusable');
        }
      }

      let expertConfusable = 0;
      let expertTransposition = 0;
      for (let s = 0; s < 8; s += 1) {
        const expert = generatePairSnapSession(`tier-expert-${s}`, 'expert');
        for (const trial of expert.trials) {
          expect(trial.topCode.length).toBe(6);
          assertTrialInvariants(trial);
          if (trial.expectedChoice === 'different') {
            if (trial.mismatchKind === 'confusable') expertConfusable += 1;
            if (trial.mismatchKind === 'transposition') expertTransposition += 1;
            // Level 6 / Expert restricts mismatches strictly to interior middle positions (1..4).
            for (const idx of trial.diffIndices) {
              expect(idx).toBeGreaterThanOrEqual(1);
              expect(idx).toBeLessThanOrEqual(4);
            }
          }
        }
      }
      expect(expertConfusable).toBeGreaterThan(10);
      expect(expertTransposition).toBeGreaterThan(10);
    });

    it('matches the exact 7-step adaptive staircase specification', () => {
      expect(PAIR_SNAP_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(PAIR_SNAP_ADAPTIVE_LEVELS.map((l) => l.codeLength)).toEqual([
        3, 4, 4, 5, 5, 6, 6,
      ]);
      expect(PAIR_SNAP_ADAPTIVE_LEVELS.map((l) => l.roundTimeMs)).toEqual([
        2800, 2500, 2250, 2100, 1950, 1850, 1650,
      ]);
      expect(PAIR_SNAP_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.16, 0.30, 0.46, 0.62, 0.76, 0.88, 1.0,
      ]);

      const t0a = generateAdaptivePairSnapTrial(
        'adapt-1',
        0,
        PAIR_SNAP_ADAPTIVE_START_LEVEL,
        [],
      );
      const t0b = generateAdaptivePairSnapTrial(
        'adapt-1',
        0,
        PAIR_SNAP_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(t0a).toEqual(t0b);
      expect(t0a.topCode.length).toBe(4);
      expect(t0a.timeLimitMs).toBe(2250);
      assertTrialInvariants(t0a);

      const tHigh = generateAdaptivePairSnapTrial('adapt-1', 12, 6, [t0a]);
      expect(tHigh.topCode.length).toBe(6);
      expect(tHigh.timeLimitMs).toBe(1650);
      assertTrialInvariants(tHigh);
    });
  });

  describe('real adaptive 3-up / 1-down staircase and dynamic challengeRating', () => {
    it('steps up on 3 consecutive correct answers and steps down immediately on a miss', () => {
      const s1 = stepPairSnapAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepPairSnapAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });

      const s3 = stepPairSnapAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepPairSnapAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      expect(
        stepPairSnapAdaptiveStaircase(PAIR_SNAP_ADAPTIVE_LEVELS.length - 1, 2, true),
      ).toEqual({ nextLevel: PAIR_SNAP_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepPairSnapAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-reef-9', true);
      const low = runAdaptiveReducerSession('adaptive-reef-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(PAIR_SNAP_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.codeLength).toBeGreaterThan(low.config.codeLength);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getPairSnapAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computePairSnapAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(
        0.85,
      );
      expect(computePairSnapAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('anti-exploit integrity, penalties, and pause safety', () => {
    it('penalizes wrong answers by breaking streak and subtracting score (clamped at 0)', () => {
      let state = createInitialPairSnapState();
      state = pairSnapReducer(state, {
        type: 'start-session',
        sessionId: 'pen-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'penalty-seed',
      });

      const t0 = state.trials[0];
      state = pairSnapReducer(state, {
        type: 'answer',
        choice: t0.expectedChoice,
        nowMs: 1_480,
      });
      const scoreAfterHit = state.stats.score;
      expect(scoreAfterHit).toBeGreaterThan(100);
      expect(state.stats.streak).toBe(1);

      state = pairSnapReducer(state, { type: 'advance-trial', nowMs: 1_750 });

      const t1 = state.trials[1];
      state = pairSnapReducer(state, {
        type: 'answer',
        choice: oppositeChoice(t1.expectedChoice),
        nowMs: 2_100,
      });
      expect(state.stats.streak).toBe(0);
      expect(state.stats.score).toBe(scoreAfterHit - WRONG_ANSWER_SCORE_PENALTY);
      expect(state.lastFeedback?.pointsDelta).toBe(-WRONG_ANSWER_SCORE_PENALTY);
    });

    it('caps normalizedResult <= accuracy when accuracy < 0.65 so blind mashing cannot score high', () => {
      const cfg = difficultyConfigFor('normal');
      const mashed = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 24,
          correctCount: 12, // 50% accuracy
          wrongCount: 12,
          bestStreak: 4,
          reactionTimesMs: Array(24).fill(90),
          correctReactionTimesMs: Array(12).fill(90),
        },
        cfg,
      );
      expect(mashed.accuracy).toBe(0.5);
      expect(mashed.accuracy).toBeLessThan(ANTI_MASH_ACCURACY_CAP_THRESHOLD);
      expect(mashed.normalizedResult).toBeLessThanOrEqual(0.5);

      const zeroCorrectFastMash = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 24,
          correctCount: 0,
          wrongCount: 24,
          reactionTimesMs: Array(24).fill(60),
          correctReactionTimesMs: [],
        },
        cfg,
      );
      expect(zeroCorrectFastMash.normalizedResult).toBe(0);

      const perfectFast = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 24,
          correctCount: 24,
          bestStreak: 24,
          reactionTimesMs: Array(24).fill(350),
          correctReactionTimesMs: Array(24).fill(350),
        },
        cfg,
      );
      expect(perfectFast.normalizedResult).toBeCloseTo(1, 10);

      expect(computeSessionSummary(createEmptyStats(), cfg, 1.5).normalizedResult).toBe(1);
      expect(computeSessionSummary(createEmptyStats(), cfg, -0.5).normalizedResult).toBe(0);
    });

    it('awards subtle-mismatch bonus and preserves remaining time & RT across pause/resume', () => {
      const sameTrial: PairSnapTrial = {
        index: 0,
        topCode: 'K7M4',
        bottomCode: 'K7M4',
        expectedChoice: 'same',
        mismatchKind: 'none',
        diffIndices: [],
        timeLimitMs: 2250,
        tierLevel: 2,
      };
      const confusableTrial: PairSnapTrial = {
        index: 1,
        topCode: 'K7M4',
        bottomCode: 'K7N4',
        expectedChoice: 'different',
        mismatchKind: 'confusable',
        diffIndices: [2],
        timeLimitMs: 2250,
        tierLevel: 2,
      };
      expect(
        computePointsForCorrectTrial(confusableTrial, 500, 1) -
          computePointsForCorrectTrial(sameTrial, 500, 1),
      ).toBe(25);

      let state = createInitialPairSnapState();
      state = pairSnapReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.trials[0].timeLimitMs;
      state = pairSnapReducer(state, { type: 'pause', nowMs: 1_550 });
      expect(state.paused).toBe(true);
      expect(state.trialRemainingMs).toBe(initialLimit - 550);

      // Resume 10 seconds later; remaining window stays exact and RT excludes pause gap.
      state = pairSnapReducer(state, { type: 'resume', nowMs: 11_550 });
      expect(state.paused).toBe(false);
      state = pairSnapReducer(state, {
        type: 'answer',
        choice: state.trials[0].expectedChoice,
        nowMs: 11_750,
      });
      expect(state.lastFeedback?.reactionMs).toBe(750);
    });
  });
});
