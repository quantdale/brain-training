import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ANTI_MASH_ACCURACY_CAP_THRESHOLD,
  CHROMA_FLASH_ADAPTIVE_LEVELS,
  CHROMA_FLASH_ADAPTIVE_START_LEVEL,
  GAME_ID,
  MAX_CONSECUTIVE_IDENTICAL_ANSWERS,
  REEF_COLORS,
  WRONG_ANSWER_SCORE_PENALTY,
  activePaletteForSize,
  choiceLabel,
  chromaFlashReducer,
  computeChromaFlashAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createEmptyStats,
  createInitialChromaFlashState,
  difficultyConfigFor,
  generateAdaptiveChromaFlashTrial,
  generateChromaFlashSession,
  getChromaFlashAdaptiveLevel,
  getReefColor,
  meanOf,
  minOf,
  oppositeChoice,
  stepChromaFlashAdaptiveStaircase,
  type ChromaFlashState,
  type ChromaFlashTrial,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertTrialInvariants(trial: ChromaFlashTrial) {
  const activeIds = new Set(activePaletteForSize(trial.paletteSize).map((c) => c.id));
  expect(activeIds.has(trial.swatchColorId)).toBe(true);
  expect(activeIds.has(trial.labelColorId)).toBe(true);
  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1050);
  expect(trial.timeLimitMs).toBeLessThanOrEqual(2600);

  if (trial.expectedChoice === 'match') {
    expect(trial.swatchColorId).toBe(trial.labelColorId);
    expect(trial.lureKind).toBe('match');
  } else {
    expect(trial.swatchColorId).not.toBe(trial.labelColorId);
    expect(trial.lureKind === 'close' || trial.lureKind === 'far').toBe(true);
    if (trial.lureKind === 'close') {
      expect(getReefColor(trial.swatchColorId).closeLures).toContain(trial.labelColorId);
    }
  }
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): ChromaFlashState {
  let state = createInitialChromaFlashState();
  state = chromaFlashReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = chromaFlashReducer(state, {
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

    const rtMs = 360 + (i % 4) * 40;
    now += rtMs;
    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    state = chromaFlashReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 220;
    state = chromaFlashReducer(state, { type: 'advance-trial', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles, Reef palette, versions, and helpers', () => {
    it('defines valid finite configs and exact trial counts for all 5 difficulties', () => {
      const expectedTrials: Record<DifficultyLevel, number> = {
        easy: 18,
        normal: 22,
        hard: 26,
        expert: 30,
        adaptive: 24,
      };
      const expectedPaletteSizes: Record<DifficultyLevel, number> = {
        easy: 4,
        normal: 5,
        hard: 6,
        expert: 6,
        adaptive: 5,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.trials).toBe(expectedTrials[level]);
        expect(cfg.paletteSize).toBe(expectedPaletteSizes[level]);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1050).toBe(true);
        expect(cfg.closeLureProbability).toBeGreaterThanOrEqual(0.25);
        expect(cfg.closeLureProbability).toBeLessThanOrEqual(0.8);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('defines 6 distinct Reef hues paired with unique CVD-safe emblems', () => {
      expect(REEF_COLORS).toHaveLength(6);
      expect(REEF_COLORS.map((c) => c.label)).toEqual([
        'CORAL',
        'OCEAN',
        'AMBER',
        'EMERALD',
        'VIOLET',
        'SLATE',
      ]);
      expect(REEF_COLORS.map((c) => c.symbol)).toEqual(['●', '▲', '■', '◆', '★', '⬡']);
      expect(new Set(REEF_COLORS.map((c) => c.emblem)).size).toBe(6);
      expect(new Set(REEF_COLORS.map((c) => c.swatchHex)).size).toBe(6);

      // Every active subset (4, 5, 6) has at least one close lure for each color.
      for (const size of [4, 5, 6] as const) {
        const subset = activePaletteForSize(size);
        const ids = new Set(subset.map((c) => c.id));
        for (const color of subset) {
          const availableClose = color.closeLures.filter((id) => ids.has(id));
          expect(availableClose.length).toBeGreaterThanOrEqual(1);
        }
      }
    });

    it('packs version numbers and resolves choice/math helpers accurately', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);

      expect(oppositeChoice('match')).toBe('mismatch');
      expect(oppositeChoice('mismatch')).toBe('match');
      expect(choiceLabel('match')).toBe('Match');
      expect(choiceLabel('mismatch')).toBe('Mismatch');
      expect(meanOf([])).toBeNull();
      expect(meanOf([340, 460])).toBe(400);
      expect(minOf([])).toBeNull();
      expect(minOf([510, 320, 440])).toBe(320);
    });
  });

  describe('deterministic seeded generation, ~50/50 balance, and max 3 consecutive run', () => {
    it('produces identical sessions for the same seed, ~50/50 match balance, and max 3 consecutive identical answers', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateChromaFlashSession('reef-flash-1', level);
        const second = generateChromaFlashSession('reef-flash-1', level);
        const other = generateChromaFlashSession('reef-flash-2', level);

        expect(first).toEqual(second);
        expect(first.trials.length).toBe(first.config.trials);
        expect(
          first.trials.map((t) => `${t.swatchColorId}:${t.labelColorId}`),
        ).not.toEqual(other.trials.map((t) => `${t.swatchColorId}:${t.labelColorId}`));

        let run = 0;
        let prevChoice: string | null = null;
        let matchCount = 0;
        let mismatchCount = 0;

        for (let i = 0; i < first.trials.length; i += 1) {
          const trial = first.trials[i];
          assertTrialInvariants(trial);

          if (i > 0) {
            const prev = first.trials[i - 1];
            expect(
              trial.swatchColorId === prev.swatchColorId &&
                trial.labelColorId === prev.labelColorId,
            ).toBe(false);
          }

          if (trial.expectedChoice === 'match') matchCount += 1;
          else mismatchCount += 1;

          if (trial.expectedChoice === prevChoice) {
            run += 1;
          } else {
            prevChoice = trial.expectedChoice;
            run = 1;
          }
          expect(run).toBeLessThanOrEqual(MAX_CONSECUTIVE_IDENTICAL_ANSWERS);
        }

        // Balanced ~50% MATCH / ~50% MISMATCH.
        expect(matchCount).toBeGreaterThanOrEqual(Math.floor(first.trials.length * 0.35));
        expect(mismatchCount).toBeGreaterThanOrEqual(
          Math.floor(first.trials.length * 0.35),
        );
      }
    });

    it('matches the exact 7-level adaptive staircase table', () => {
      expect(CHROMA_FLASH_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(CHROMA_FLASH_ADAPTIVE_LEVELS.map((l) => l.paletteSize)).toEqual([
        4, 4, 5, 5, 6, 6, 6,
      ]);
      expect(CHROMA_FLASH_ADAPTIVE_LEVELS.map((l) => l.roundTimeMs)).toEqual([
        2600, 2300, 2000, 1750, 1500, 1250, 1050,
      ]);
      expect(CHROMA_FLASH_ADAPTIVE_LEVELS.map((l) => l.closeLureProbability)).toEqual([
        0.25, 0.35, 0.45, 0.55, 0.65, 0.72, 0.8,
      ]);
      expect(CHROMA_FLASH_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.2, 0.32, 0.46, 0.6, 0.73, 0.84, 0.94,
      ]);

      const t0a = generateAdaptiveChromaFlashTrial(
        'adapt-1',
        0,
        CHROMA_FLASH_ADAPTIVE_START_LEVEL,
        [],
      );
      const t0b = generateAdaptiveChromaFlashTrial(
        'adapt-1',
        0,
        CHROMA_FLASH_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(t0a).toEqual(t0b);
      expect(t0a.paletteSize).toBe(5);
      expect(t0a.timeLimitMs).toBe(2000);
      assertTrialInvariants(t0a);

      const tMax = generateAdaptiveChromaFlashTrial('adapt-1', 14, 6, [t0a]);
      expect(tMax.paletteSize).toBe(6);
      expect(tMax.timeLimitMs).toBe(1050);
      assertTrialInvariants(tMax);
    });
  });

  describe('3-up-1-down adaptive staircase and live challengeRating', () => {
    it('steps up on 3 consecutive correct answers and steps down immediately on a miss', () => {
      const s1 = stepChromaFlashAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });

      const s2 = stepChromaFlashAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });

      const s3 = stepChromaFlashAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });

      const miss = stepChromaFlashAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      expect(
        stepChromaFlashAdaptiveStaircase(
          CHROMA_FLASH_ADAPTIVE_LEVELS.length - 1,
          2,
          true,
        ),
      ).toEqual({ nextLevel: CHROMA_FLASH_ADAPTIVE_LEVELS.length - 1, nextCorrectRun: 0 });
      expect(stepChromaFlashAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });
    });

    it('climbs on high accuracy and steps down on low accuracy with live challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-chroma-7', true);
      const low = runAdaptiveReducerSession('adaptive-chroma-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(CHROMA_FLASH_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.paletteSize).toBeGreaterThan(low.config.paletteSize);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(0.94);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getChromaFlashAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.28);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      // Verify tracked telemetry stats on completed high-accuracy run.
      expect(high.stats.maxStreak).toBe(24);
      expect(high.stats.fastestRtMs).toBe(360);
      expect(high.stats.meanCorrectRtMs).toBe(420);

      expect(
        computeChromaFlashAdaptiveChallengeRating(6, [2, 3, 4, 5, 6]),
      ).toBeGreaterThan(0.8);
      expect(
        computeChromaFlashAdaptiveChallengeRating(0, [2, 1, 0, 0, 0]),
      ).toBeLessThan(0.28);
    });
  });

  describe('reducer lifecycle: pause/resume, timeout, completion, penalties, anti-mash', () => {
    it('preserves remaining time and excludes pause gap from reaction time across pause/resume', () => {
      let state = createInitialChromaFlashState();
      state = chromaFlashReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.trials[0].timeLimitMs;

      state = chromaFlashReducer(state, { type: 'tick', nowMs: 1_300 });
      expect(state.trialRemainingMs).toBe(initialLimit - 300);

      state = chromaFlashReducer(state, { type: 'pause', nowMs: 1_550 });
      expect(state.paused).toBe(true);
      expect(state.trialRemainingMs).toBe(initialLimit - 550);

      // Tick and answer are ignored while paused.
      expect(chromaFlashReducer(state, { type: 'tick', nowMs: 5_000 })).toBe(state);
      expect(
        chromaFlashReducer(state, {
          type: 'answer',
          choice: state.trials[0].expectedChoice,
          nowMs: 5_100,
        }),
      ).toBe(state);

      // Resume 10 seconds later; remaining time and RT exclude the 10s pause gap.
      state = chromaFlashReducer(state, { type: 'resume', nowMs: 11_550 });
      expect(state.paused).toBe(false);
      state = chromaFlashReducer(state, {
        type: 'answer',
        choice: state.trials[0].expectedChoice,
        nowMs: 11_750,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.reactionMs).toBe(750);
      expect(state.stats.fastestRtMs).toBe(750);
      expect(state.stats.meanCorrectRtMs).toBe(750);
    });

    it('handles trial-timeout, wrong-answer penalty, and completion transitions cleanly', () => {
      let state = createInitialChromaFlashState();
      state = chromaFlashReducer(state, { type: 'select-difficulty', level: 'easy' });
      state = chromaFlashReducer(state, {
        type: 'start-session',
        sessionId: 'life-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'life-seed',
      });

      // Trial 0: correct answer.
      const t0 = state.trials[0];
      state = chromaFlashReducer(state, {
        type: 'answer',
        choice: t0.expectedChoice,
        nowMs: 1_450,
      });
      const scoreAfterHit = state.stats.score;
      expect(scoreAfterHit).toBeGreaterThan(100);
      expect(state.stats.maxStreak).toBe(1);

      state = chromaFlashReducer(state, { type: 'advance-trial', nowMs: 1_700 });

      // Trial 1: wrong answer deducts WRONG_ANSWER_SCORE_PENALTY and resets streak.
      const t1 = state.trials[1];
      state = chromaFlashReducer(state, {
        type: 'answer',
        choice: oppositeChoice(t1.expectedChoice),
        nowMs: 2_100,
      });
      expect(state.stats.streak).toBe(0);
      expect(state.stats.wrongCount).toBe(1);
      expect(state.stats.score).toBe(scoreAfterHit - WRONG_ANSWER_SCORE_PENALTY);
      expect(state.lastFeedback?.pointsDelta).toBe(-WRONG_ANSWER_SCORE_PENALTY);

      state = chromaFlashReducer(state, { type: 'advance-trial', nowMs: 2_600 });

      // Trial 2: timeout records timeoutCount and zero pointsDelta.
      state = chromaFlashReducer(state, { type: 'trial-timeout', nowMs: 5_200 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.lastFeedback?.chosenChoice).toBeNull();
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.trialRemainingMs).toBe(0);

      // Force-complete transitions straight to results with normalized score.
      state = chromaFlashReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(state.phase).toBe('results');
      expect(state.forced).toBe(true);
      expect(state.forcedNormalized).toBe(0.96);

      // Persist lifecycle transitions.
      state = chromaFlashReducer(state, { type: 'persist-started' });
      expect(state.persistState).toBe('started');
      state = chromaFlashReducer(state, {
        type: 'persist-failed',
        xp: 20,
        error: 'disk full',
      });
      expect(state.persistState).toBe('failed');
      expect(state.lastError).toBe('disk full');
      state = chromaFlashReducer(state, {
        type: 'persist-succeeded',
        xp: 45,
        coins: 5,
      });
      expect(state.persistState).toBe('succeeded');
      expect(state.persistedXp).toBe(45);
      expect(state.persistedCoins).toBe(5);
      expect(state.lastError).toBeNull();
    });

    it('awards close-lure bonus and caps normalizedResult <= accuracy below 0.65', () => {
      const farTrial: ChromaFlashTrial = {
        index: 0,
        swatchColorId: 'coral',
        labelColorId: 'ocean',
        expectedChoice: 'mismatch',
        lureKind: 'far',
        paletteSize: 5,
        timeLimitMs: 2000,
        tierLevel: 2,
      };
      const closeTrial: ChromaFlashTrial = {
        ...farTrial,
        labelColorId: 'amber',
        lureKind: 'close',
      };
      expect(
        computePointsForCorrectTrial(closeTrial, 480, 1) -
          computePointsForCorrectTrial(farTrial, 480, 1),
      ).toBe(20);

      const cfg = difficultyConfigFor('normal');
      const mashed = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 22,
          correctCount: 11, // 50% blind mashing
          wrongCount: 11,
          maxStreak: 4,
          reactionTimesMs: Array(22).fill(95),
          correctReactionTimesMs: Array(11).fill(95),
          meanCorrectRtMs: 95,
          fastestRtMs: 95,
        },
        cfg,
      );
      expect(mashed.accuracy).toBe(0.5);
      expect(mashed.accuracy).toBeLessThan(ANTI_MASH_ACCURACY_CAP_THRESHOLD);
      expect(mashed.normalizedResult).toBeLessThanOrEqual(0.5);

      const perfectFast = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 22,
          correctCount: 22,
          maxStreak: 22,
          reactionTimesMs: Array(22).fill(320),
          correctReactionTimesMs: Array(22).fill(320),
          meanCorrectRtMs: 320,
          fastestRtMs: 320,
        },
        cfg,
      );
      expect(perfectFast.accuracy).toBe(1);
      expect(perfectFast.normalizedResult).toBeCloseTo(1, 10);
      expect(computeSessionSummary(createEmptyStats(), cfg, 1.5).normalizedResult).toBe(1);
      expect(computeSessionSummary(createEmptyStats(), cfg, -0.5).normalizedResult).toBe(0);
    });
  });
});
