import { beforeEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds, type DifficultyLevel } from '@/sdk';

import {
  ANTI_MASH_ACCURACY_CAP_THRESHOLD,
  CATEGORY_ADAPTIVE_LEVELS,
  CATEGORY_ADAPTIVE_START_LEVEL,
  CATEGORY_PAIRS,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  TUTORIAL_PAIR,
  WRONG_ANSWER_SCORE_PENALTY,
  binLabelForTrial,
  categoryDashReducer,
  computeCategoryAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createEmptyStats,
  createInitialCategoryDashState,
  difficultyConfigFor,
  generateAdaptiveCategoryTrial,
  generateCategorySession,
  getCategoryAdaptiveLevel,
  markCategoryPairsSeen,
  meanOf,
  oppositeSide,
  orderCategoryPairsForSession,
  stepCategoryAdaptiveStaircase,
  type CategoryDashState,
  type CategoryTrial,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertTrialInvariants(trial: CategoryTrial) {
  const pair = CATEGORY_PAIRS.find((p) => p.id === trial.pairId);
  expect(pair).toBeDefined();
  if (!pair) return;

  expect(trial.leftLabel).toBe(pair.leftLabel);
  expect(trial.rightLabel).toBe(pair.rightLabel);
  const item = pair.items.find((entry) => entry.id === trial.itemId);
  expect(item).toBeDefined();
  expect(item?.word).toBe(trial.word);
  expect(item?.side).toBe(trial.expectedSide);
  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1200);
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
  seenPairIds: readonly string[] = [],
): CategoryDashState {
  let state = createInitialCategoryDashState();
  state = categoryDashReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = categoryDashReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
    seenPairIds,
  });

  const planned = state.config.trials;
  for (let i = 0; i < planned; i += 1) {
    const trial = state.trials[state.trialIndex];
    expect(trial).toBeDefined();
    assertTrialInvariants(trial);

    const rtMs = trial.isBlockSwitch ? 560 : 410;
    now += rtMs;
    const choice = answerCorrectly
      ? trial.expectedSide
      : oppositeSide(trial.expectedSide);
    state = categoryDashReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 220;
    state = categoryDashReducer(state, { type: 'advance-trial', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  beforeEach(() => {
    clearSeenIds(GAME_ID);
  });

  describe('content bank integrity (8 pairs x 16 unique nouns = 128)', () => {
    it('contains 8 opposing pairs with 8 left + 8 right globally unique nouns and IDs', () => {
      expect(CATEGORY_PAIRS).toHaveLength(8);

      const pairIds = new Set<string>();
      const itemIds = new Set<string>();
      const words = new Set<string>();

      for (const pair of CATEGORY_PAIRS) {
        expect(pair.id.length).toBeGreaterThan(0);
        expect(pair.leftLabel.length).toBeGreaterThan(0);
        expect(pair.rightLabel.length).toBeGreaterThan(0);
        expect(pairIds.has(pair.id)).toBe(false);
        pairIds.add(pair.id);

        expect(pair.items).toHaveLength(16);
        const leftCount = pair.items.filter((item) => item.side === 'left').length;
        const rightCount = pair.items.filter((item) => item.side === 'right').length;
        expect(leftCount).toBe(8);
        expect(rightCount).toBe(8);

        for (const item of pair.items) {
          expect(itemIds.has(item.id)).toBe(false);
          itemIds.add(item.id);
          const key = item.word.trim().toLowerCase();
          expect(key.length).toBeGreaterThan(0);
          expect(words.has(key)).toBe(false);
          words.add(key);
        }
      }

      expect(itemIds.size).toBe(128);
      expect(words.size).toBe(128);

      // Verify tutorial anchor words exist on the expected sides of TUTORIAL_PAIR.
      expect(TUTORIAL_PAIR.id).toBe('living-object');
      expect(
        TUTORIAL_PAIR.items.find((item) => item.word === 'Falcon')?.side,
      ).toBe('left');
      expect(
        TUTORIAL_PAIR.items.find((item) => item.word === 'Kettle')?.side,
      ).toBe('right');
    });
  });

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
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1380).toBe(true);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('packs version numbers and resolves helpers accurately', () => {
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(CONTENT_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);

      expect(oppositeSide('left')).toBe('right');
      expect(oppositeSide('right')).toBe('left');
      expect(meanOf([])).toBeNull();
      expect(meanOf([380, 421])).toBe(401);
    });
  });

  describe('deterministic seeded generation and seen-items LRU rotation', () => {
    it('produces identical sessions for the same seed and distinct prompts for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateCategorySession('rush-seed-1', level);
        const second = generateCategorySession('rush-seed-1', level);
        const other = generateCategorySession('rush-seed-2', level);

        expect(first).toEqual(second);
        expect(first.trials.length).toBe(first.config.trials);
        expect(first.trials.map((t) => t.itemId)).not.toEqual(
          other.trials.map((t) => t.itemId),
        );

        let sameSideRun = 0;
        let prevSide: string | null = null;
        let prevWord: string | null = null;
        for (const trial of first.trials) {
          assertTrialInvariants(trial);
          expect(trial.word).not.toBe(prevWord);
          prevWord = trial.word;

          if (trial.expectedSide === prevSide) {
            sameSideRun += 1;
          } else {
            prevSide = trial.expectedSide;
            sameSideRun = 1;
          }
          expect(sameSideRun).toBeLessThanOrEqual(3);
        }
      }
    });

    it('keeps Easy on 1 category pair and shifts bins on Hard and Expert', () => {
      const easy = generateCategorySession('easy-pair', 'easy');
      const easyPairIds = new Set(easy.trials.map((t) => t.pairId));
      expect(easyPairIds.size).toBe(1);
      expect(easy.trials.some((t) => t.isBlockSwitch)).toBe(false);

      const hard = generateCategorySession('hard-shift', 'hard');
      const hardSwitches = hard.trials.filter((t) => t.isBlockSwitch);
      expect(hardSwitches.length).toBe(3); // 28 trials / 7 per block => 4 blocks, 3 shifts
      expect(new Set(hard.trials.map((t) => t.pairId)).size).toBe(4);

      const expert = generateCategorySession('expert-shift', 'expert');
      const expertSwitches = expert.trials.filter((t) => t.isBlockSwitch);
      expect(expertSwitches.length).toBe(7); // 32 trials / 4 per block => 8 blocks, 7 shifts
      expect(new Set(expert.trials.map((t) => t.pairId)).size).toBe(8);
    });

    it('rotates unseen category pairs first via SDK seen-items LRU', () => {
      const seen = CATEGORY_PAIRS.slice(0, 6).map((p) => p.id);
      markCategoryPairsSeen(seen);
      expect(getSeenIds(GAME_ID)).toEqual(seen);

      const ordered = orderCategoryPairsForSession('lru-seed', 'easy', getSeenIds(GAME_ID));
      const expectedUnseen = new Set(CATEGORY_PAIRS.slice(6).map((p) => p.id));
      expect(expectedUnseen.has(ordered[0].id)).toBe(true);
      expect(expectedUnseen.has(ordered[1].id)).toBe(true);
      // Oldest-seen pair is recycled first after unseen pairs are exhausted.
      expect(ordered[2].id).toBe(seen[0]);
    });
  });

  describe('real 7-level adaptive staircase and dynamic challengeRating', () => {
    it('matches the exact 7-level staircase table and 3-up / 1-down transitions', () => {
      expect(CATEGORY_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(CATEGORY_ADAPTIVE_LEVELS.map((l) => l.switchEvery)).toEqual([
        null,
        null,
        10,
        8,
        6,
        5,
        4,
      ]);
      expect(CATEGORY_ADAPTIVE_LEVELS.map((l) => l.roundTimeMs)).toEqual([
        2700, 2350, 2100, 1900, 1700, 1520, 1380,
      ]);
      expect(CATEGORY_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.16, 0.30, 0.46, 0.62, 0.76, 0.88, 1.0,
      ]);

      const s1 = stepCategoryAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });
      const s2 = stepCategoryAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });
      const s3 = stepCategoryAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });
      const miss = stepCategoryAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      expect(
        stepCategoryAdaptiveStaircase(CATEGORY_ADAPTIVE_LEVELS.length - 1, 2, true),
      ).toEqual({ nextLevel: CATEGORY_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepCategoryAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });

      // Deterministic single adaptive trial step check.
      const order = orderCategoryPairsForSession('adapt-step', 'adaptive', []);
      const stepA = generateAdaptiveCategoryTrial({
        seed: 'adapt-step',
        trialIndex: 0,
        adaptiveLevel: CATEGORY_ADAPTIVE_START_LEVEL,
        pairOrder: order,
        pairCursor: 0,
        blockIndex: 0,
        trialsInBlock: 0,
        previousTrials: [],
      });
      const stepB = generateAdaptiveCategoryTrial({
        seed: 'adapt-step',
        trialIndex: 0,
        adaptiveLevel: CATEGORY_ADAPTIVE_START_LEVEL,
        pairOrder: order,
        pairCursor: 0,
        blockIndex: 0,
        trialsInBlock: 0,
        previousTrials: [],
      });
      expect(stepA).toEqual(stepB);
      expect(stepA.trial.timeLimitMs).toBe(2100);
      expect(stepA.trial.isBlockSwitch).toBe(false);
    });

    it('climbs on high accuracy with dynamic bin shifts and steps down on low accuracy', () => {
      const high = runAdaptiveReducerSession('adaptive-word-rush-9', true);
      const low = runAdaptiveReducerSession('adaptive-word-rush-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(CATEGORY_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.stats.switchTotal).toBeGreaterThanOrEqual(3);
      expect(low.stats.switchTotal).toBe(0);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getCategoryAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeCategoryAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeCategoryAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('anti-exploit integrity, penalties, switch bonus, and pause safety', () => {
    it('penalizes wrong answers by breaking streak and subtracting score (floor 0)', () => {
      let state = createInitialCategoryDashState();
      state = categoryDashReducer(state, {
        type: 'start-session',
        sessionId: 'pen-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'penalty-seed',
      });

      const t0 = state.trials[0];
      state = categoryDashReducer(state, {
        type: 'answer',
        choice: t0.expectedSide,
        nowMs: 1_450,
      });
      const scoreAfterHit = state.stats.score;
      expect(scoreAfterHit).toBeGreaterThan(100);
      expect(state.stats.streak).toBe(1);

      state = categoryDashReducer(state, { type: 'advance-trial', nowMs: 1_700 });

      const t1 = state.trials[1];
      state = categoryDashReducer(state, {
        type: 'answer',
        choice: oppositeSide(t1.expectedSide),
        nowMs: 2_000,
      });
      expect(state.stats.streak).toBe(0);
      expect(state.stats.score).toBe(scoreAfterHit - WRONG_ANSWER_SCORE_PENALTY);
      expect(state.lastFeedback?.pointsDelta).toBe(-WRONG_ANSWER_SCORE_PENALTY);
      expect(state.lastFeedback?.expectedBinLabel).toBe(
        binLabelForTrial(t1, t1.expectedSide),
      );
    });

    it('caps normalizedResult <= accuracy when accuracy < 0.65 so 50% mashing cannot score high', () => {
      const cfg = difficultyConfigFor('normal');
      const mashed = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 24,
          correctCount: 12,
          wrongCount: 12,
          bestStreak: 4,
          reactionTimesMs: Array(24).fill(80),
          correctReactionTimesMs: Array(12).fill(80),
        },
        cfg,
      );
      expect(mashed.accuracy).toBe(0.5);
      expect(mashed.accuracy).toBeLessThan(ANTI_MASH_ACCURACY_CAP_THRESHOLD);
      expect(mashed.normalizedResult).toBeLessThanOrEqual(0.5);

      const zeroCorrect = computeSessionSummary(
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
      expect(zeroCorrect.normalizedResult).toBe(0);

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

    it('awards switch bonus on NEW BINS trials and preserves remaining time & RT across pause/resume', () => {
      const normalTrial: CategoryTrial = {
        index: 0,
        pairId: 'living-object',
        leftLabel: 'LIVING',
        rightLabel: 'OBJECT',
        itemId: 'living-object:falcon',
        word: 'Falcon',
        expectedSide: 'left',
        blockIndex: 0,
        isBlockSwitch: false,
        timeLimitMs: 2100,
        tierLevel: 2,
      };
      const switchTrial: CategoryTrial = {
        ...normalTrial,
        index: 10,
        blockIndex: 1,
        isBlockSwitch: true,
      };
      expect(
        computePointsForCorrectTrial(switchTrial, 500, 1) -
          computePointsForCorrectTrial(normalTrial, 500, 1),
      ).toBe(30);

      let state = createInitialCategoryDashState();
      state = categoryDashReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.trials[0].timeLimitMs;
      state = categoryDashReducer(state, { type: 'pause', nowMs: 1_550 });
      expect(state.paused).toBe(true);
      expect(state.trialRemainingMs).toBe(initialLimit - 550);

      state = categoryDashReducer(state, { type: 'resume', nowMs: 11_550 });
      expect(state.paused).toBe(false);
      state = categoryDashReducer(state, {
        type: 'answer',
        choice: state.trials[0].expectedSide,
        nowMs: 11_750,
      });
      expect(state.lastFeedback?.reactionMs).toBe(750);
    });

    it('handles trial-timeout cleanly without deducting points and steps down adaptive level', () => {
      let state = createInitialCategoryDashState();
      state = categoryDashReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = categoryDashReducer(state, {
        type: 'start-session',
        sessionId: 'to-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'timeout-seed',
      });
      const startLevel = state.adaptiveLevel;

      state = categoryDashReducer(state, { type: 'trial-timeout', nowMs: 3_500 });
      expect(state.phase).toBe('feedback');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.lastFeedback?.pointsDelta).toBe(0);
      expect(state.adaptiveLevel).toBe(startLevel - 1);
    });
  });
});
