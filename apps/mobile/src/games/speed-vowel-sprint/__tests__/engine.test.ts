import { beforeEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds, type DifficultyLevel } from '@/sdk';

import {
  ANTI_MASH_ACCURACY_CAP_THRESHOLD,
  CONSONANT_LETTERS,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  LETTER_SURGE_ADAPTIVE_LEVELS,
  LETTER_SURGE_ADAPTIVE_START_LEVEL,
  LEXICAL_BANK,
  PSEUDOWORD_ITEMS,
  PSEUDOWORD_TOKENS,
  REAL_WORD_ITEMS,
  REAL_WORD_TOKENS,
  TUTORIAL_LETTER,
  TUTORIAL_PSEUDOWORD,
  VOWEL_LETTERS,
  WRONG_ANSWER_SCORE_PENALTY,
  computeLetterSurgeAdaptiveChallengeRating,
  computePointsForCorrectTrial,
  computeSessionSummary,
  createEmptyStats,
  createInitialLetterSurgeState,
  difficultyConfigFor,
  generateAdaptiveLetterSurgeTrial,
  generateLetterSurgeSession,
  getLetterSurgeAdaptiveLevel,
  letterSurgeReducer,
  markLexicalItemsSeen,
  meanOf,
  modeLabelsFor,
  oppositeSide,
  orderLexicalPoolForSession,
  paddleLabelForTrial,
  stepLetterSurgeAdaptiveStaircase,
  type LetterSurgeState,
  type LetterSurgeTrial,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

const VOWEL_SET = new Set(VOWEL_LETTERS);
const CONSONANT_SET = new Set(CONSONANT_LETTERS);
const REAL_SET = new Set(REAL_WORD_TOKENS);
const FAKE_SET = new Set(PSEUDOWORD_TOKENS);

function assertTrialInvariants(trial: LetterSurgeTrial) {
  expect(trial.timeLimitMs).toBeGreaterThanOrEqual(1150);
  expect(trial.timeLimitMs).toBeLessThanOrEqual(2500);

  if (trial.mode === 'letter') {
    expect(trial.modeHeader).toBe('VOWEL OR CONSONANT');
    expect(trial.leftLabel).toBe('VOWEL');
    expect(trial.rightLabel).toBe('CONSONANT');
    expect(trial.stimulus).not.toBe('Y');
    expect(trial.stimulus).toHaveLength(1);
    if (trial.expectedSide === 'left') {
      expect(VOWEL_SET.has(trial.stimulus)).toBe(true);
    } else {
      expect(CONSONANT_SET.has(trial.stimulus)).toBe(true);
    }
  } else {
    expect(trial.modeHeader).toBe('REAL OR FAKE WORD');
    expect(trial.leftLabel).toBe('REAL WORD');
    expect(trial.rightLabel).toBe('FAKE WORD');
    expect(trial.stimulus).toMatch(/^[A-Z]{4,5}$/);
    if (trial.expectedSide === 'left') {
      expect(REAL_SET.has(trial.stimulus)).toBe(true);
      expect(FAKE_SET.has(trial.stimulus)).toBe(false);
    } else {
      expect(FAKE_SET.has(trial.stimulus)).toBe(true);
      expect(REAL_SET.has(trial.stimulus)).toBe(false);
    }
  }
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
  seenItemIds: readonly string[] = [],
): LetterSurgeState {
  let state = createInitialLetterSurgeState();
  state = letterSurgeReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = letterSurgeReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
    seenItemIds,
  });

  const planned = state.config.trials;
  for (let i = 0; i < planned; i += 1) {
    const trial = state.trials[state.trialIndex];
    expect(trial).toBeDefined();
    assertTrialInvariants(trial);

    const rtMs = trial.mode === 'lexical' ? 480 : 360;
    now += rtMs;
    const choice = answerCorrectly
      ? trial.expectedSide
      : oppositeSide(trial.expectedSide);
    state = letterSurgeReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 220;
    state = letterSurgeReducer(state, { type: 'advance-trial', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  beforeEach(() => {
    clearSeenIds(GAME_ID);
  });

  describe('content bank and orthographic pool integrity', () => {
    it('contains 120 unique uppercase 4-5 letter lexical items with zero real/fake overlap', () => {
      expect(REAL_WORD_ITEMS).toHaveLength(60);
      expect(PSEUDOWORD_ITEMS).toHaveLength(60);
      expect(LEXICAL_BANK.length).toBeGreaterThanOrEqual(120);

      const ids = new Set<string>();
      const tokens = new Set<string>();

      for (const item of LEXICAL_BANK) {
        expect(item.token).toMatch(/^[A-Z]{4,5}$/);
        expect(ids.has(item.id)).toBe(false);
        expect(tokens.has(item.token)).toBe(false);
        ids.add(item.id);
        tokens.add(item.token);
      }

      expect(ids.size).toBe(120);
      expect(tokens.size).toBe(120);

      // 0 overlap between real words and pseudowords.
      for (const fake of PSEUDOWORD_TOKENS) {
        expect(REAL_SET.has(fake)).toBe(false);
      }

      // Tutorial anchor tokens match expected sides.
      expect(VOWEL_SET.has(TUTORIAL_LETTER)).toBe(true);
      expect(FAKE_SET.has(TUTORIAL_PSEUDOWORD)).toBe(true);
    });

    it('never includes ambiguous Y in the letter rune pool', () => {
      expect(VOWEL_LETTERS).toEqual(['A', 'E', 'I', 'O', 'U']);
      expect(CONSONANT_LETTERS).toHaveLength(20);
      expect(VOWEL_LETTERS).not.toContain('Y');
      expect(CONSONANT_LETTERS).not.toContain('Y');

      for (const vowel of VOWEL_LETTERS) {
        expect(CONSONANT_SET.has(vowel)).toBe(false);
      }

      // Confirm across many seeds that Easy (letter mode) never emits Y.
      for (let s = 0; s < 10; s += 1) {
        const session = generateLetterSurgeSession(`no-y-${s}`, 'easy');
        for (const trial of session.trials) {
          expect(trial.mode).toBe('letter');
          expect(trial.stimulus).not.toBe('Y');
        }
      }
    });
  });

  describe('difficulty profiles, versions, and helpers', () => {
    it('defines valid configs and exact trial counts for all 5 difficulties', () => {
      const expectedTrials: Record<DifficultyLevel, number> = {
        easy: 18,
        normal: 22,
        hard: 26,
        expert: 30,
        adaptive: 24,
      };

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.trials).toBe(expectedTrials[level]);
        expect(cfg.roundTimeMs).toBeGreaterThanOrEqual(1150);
        expect(cfg.roundTimeMs).toBeLessThanOrEqual(2500);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').mode).toBe('letter');
      expect(difficultyConfigFor('normal').mode).toBe('lexical');
      expect(difficultyConfigFor('hard').mode).toBe('lexical');
      expect(difficultyConfigFor('expert').mode).toBe('lexical');
      expect(difficultyConfigFor('adaptive').mode).toBe('letter');
    });

    it('packs version numbers and resolves labels cleanly', () => {
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(CONTENT_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);

      expect(modeLabelsFor('letter')).toEqual({
        modeHeader: 'VOWEL OR CONSONANT',
        leftLabel: 'VOWEL',
        rightLabel: 'CONSONANT',
      });
      expect(modeLabelsFor('lexical')).toEqual({
        modeHeader: 'REAL OR FAKE WORD',
        leftLabel: 'REAL WORD',
        rightLabel: 'FAKE WORD',
      });
      expect(oppositeSide('left')).toBe('right');
      expect(oppositeSide('right')).toBe('left');
      expect(meanOf([])).toBeNull();
      expect(meanOf([380, 421])).toBe(401);
    });
  });

  describe('determinism, balanced split, max-3 run rule, and LRU deduplication', () => {
    it('generates deterministic sessions across all 5 difficulties with balanced sides and max 3 repeats', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateLetterSurgeSession('surge-seed-1', level);
        const second = generateLetterSurgeSession('surge-seed-1', level);
        const other = generateLetterSurgeSession('surge-seed-2', level);

        expect(first).toEqual(second);
        expect(first.trials).toHaveLength(first.config.trials);
        expect(first.trials.map((t) => t.itemId)).not.toEqual(
          other.trials.map((t) => t.itemId),
        );

        let sameSideRun = 0;
        let prevSide: string | null = null;
        let prevStimulus: string | null = null;
        let leftCount = 0;
        let rightCount = 0;

        for (const trial of first.trials) {
          assertTrialInvariants(trial);
          expect(trial.stimulus).not.toBe(prevStimulus);
          prevStimulus = trial.stimulus;

          if (trial.expectedSide === 'left') {
            leftCount += 1;
          } else {
            rightCount += 1;
          }

          if (trial.expectedSide === prevSide) {
            sameSideRun += 1;
          } else {
            prevSide = trial.expectedSide;
            sameSideRun = 1;
          }
          expect(sameSideRun).toBeLessThanOrEqual(3);
        }

        // Balanced ~50/50 split (running drift bounded at 3).
        expect(Math.abs(leftCount - rightCount)).toBeLessThanOrEqual(4);
      }
    });

    it('avoids repeating recently seen lexical items via SDK seen-items LRU', () => {
      const seenReal = REAL_WORD_ITEMS.slice(0, 55).map((item) => item.id);
      const seenFake = PSEUDOWORD_ITEMS.slice(0, 55).map((item) => item.id);
      const allSeen = [...seenReal, ...seenFake];

      markLexicalItemsSeen(allSeen);
      expect(getSeenIds(GAME_ID)).toEqual(allSeen);

      const pool = orderLexicalPoolForSession('lru-seed', 'normal', getSeenIds(GAME_ID));
      const unseenRealIds = new Set(REAL_WORD_ITEMS.slice(55).map((item) => item.id));
      const unseenFakeIds = new Set(PSEUDOWORD_ITEMS.slice(55).map((item) => item.id));

      for (let i = 0; i < 5; i += 1) {
        expect(unseenRealIds.has(pool.realOrder[i].id)).toBe(true);
        expect(unseenFakeIds.has(pool.fakeOrder[i].id)).toBe(true);
      }

      // Oldest-seen items are recycled first once unseen items are exhausted.
      expect(pool.realOrder[5].id).toBe(seenReal[0]);
      expect(pool.fakeOrder[5].id).toBe(seenFake[0]);
    });
  });

  describe('7-level adaptive staircase and live challengeRating', () => {
    it('defines all 7 adaptive tiers scaling from letter (0..2) to lexical (3..6)', () => {
      expect(LETTER_SURGE_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(LETTER_SURGE_ADAPTIVE_START_LEVEL).toBe(2);
      expect(LETTER_SURGE_ADAPTIVE_LEVELS.map((l) => l.mode)).toEqual([
        'letter',
        'letter',
        'letter',
        'lexical',
        'lexical',
        'lexical',
        'lexical',
      ]);
      expect(LETTER_SURGE_ADAPTIVE_LEVELS.map((l) => l.roundTimeMs)).toEqual([
        2500, 2200, 1950, 1750, 1550, 1350, 1150,
      ]);
      expect(LETTER_SURGE_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.20, 0.32, 0.45, 0.60, 0.72, 0.84, 0.94,
      ]);

      // 3-up / 1-down staircase transitions.
      const s1 = stepLetterSurgeAdaptiveStaircase(2, 0, true);
      expect(s1).toEqual({ nextLevel: 2, nextCorrectRun: 1 });
      const s2 = stepLetterSurgeAdaptiveStaircase(s1.nextLevel, s1.nextCorrectRun, true);
      expect(s2).toEqual({ nextLevel: 2, nextCorrectRun: 2 });
      const s3 = stepLetterSurgeAdaptiveStaircase(s2.nextLevel, s2.nextCorrectRun, true);
      expect(s3).toEqual({ nextLevel: 3, nextCorrectRun: 0 });
      const miss = stepLetterSurgeAdaptiveStaircase(3, 2, false);
      expect(miss).toEqual({ nextLevel: 2, nextCorrectRun: 0 });

      // Clamped bounds at 0 and 6.
      expect(stepLetterSurgeAdaptiveStaircase(6, 2, true)).toEqual({
        nextLevel: 6,
        nextCorrectRun: 0,
      });
      expect(stepLetterSurgeAdaptiveStaircase(0, 0, false)).toEqual({
        nextLevel: 0,
        nextCorrectRun: 0,
      });

      // Deterministic single adaptive trial generation.
      const pool = orderLexicalPoolForSession('adapt-step', 'adaptive', []);
      const stepA = generateAdaptiveLetterSurgeTrial({
        seed: 'adapt-step',
        trialIndex: 3,
        adaptiveLevel: 3,
        lexicalPool: pool,
        realCursor: 0,
        fakeCursor: 0,
        previousTrials: [
          {
            index: 2,
            mode: 'letter',
            modeHeader: 'VOWEL OR CONSONANT',
            leftLabel: 'VOWEL',
            rightLabel: 'CONSONANT',
            itemId: 'letter:a',
            stimulus: 'A',
            expectedSide: 'left',
            isModeShift: false,
            timeLimitMs: 1950,
            tierLevel: 2,
          },
        ],
      });
      const stepB = generateAdaptiveLetterSurgeTrial({
        seed: 'adapt-step',
        trialIndex: 3,
        adaptiveLevel: 3,
        lexicalPool: pool,
        realCursor: 0,
        fakeCursor: 0,
        previousTrials: [
          {
            index: 2,
            mode: 'letter',
            modeHeader: 'VOWEL OR CONSONANT',
            leftLabel: 'VOWEL',
            rightLabel: 'CONSONANT',
            itemId: 'letter:a',
            stimulus: 'A',
            expectedSide: 'left',
            isModeShift: false,
            timeLimitMs: 1950,
            tierLevel: 2,
          },
        ],
      });
      expect(stepA).toEqual(stepB);
      expect(stepA.trial.mode).toBe('lexical');
      expect(stepA.trial.isModeShift).toBe(true);
      expect(stepA.trial.timeLimitMs).toBe(1750);
    });

    it('climbs from letter to lexical on high accuracy and steps down on low accuracy', () => {
      const high = runAdaptiveReducerSession('adaptive-surge-7', true);
      const low = runAdaptiveReducerSession('adaptive-surge-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(6);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.stats.letterTotal).toBe(3);
      expect(high.stats.lexicalTotal).toBe(21);
      expect(high.stats.lexicalAccuracy).toBe(1);
      expect(high.stats.maxStreak).toBe(24);
      expect(high.stats.meanCorrectRtMs).not.toBeNull();
      expect(high.usedLexicalIds).toHaveLength(21);

      expect(low.stats.letterTotal).toBe(24);
      expect(low.stats.lexicalTotal).toBe(0);
      expect(low.stats.lexicalAccuracy).toBeNull();
      expect(low.stats.maxStreak).toBe(0);

      expect(high.config.roundTimeMs).toBe(1150);
      expect(low.config.roundTimeMs).toBe(2500);
      expect(high.config.challengeRating).toBeGreaterThan(0.84);
      expect(high.config.challengeRating).toBeLessThanOrEqual(0.94);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getLetterSurgeAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(computeLetterSurgeAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(
        0.84,
      );
    });
  });

  describe('reducer lifecycle, scoring, anti-mash cap, pause/resume, and persist states', () => {
    it('tracks score penalties, maxStreak, pause/resume timing, timeouts, and persist lifecycle', () => {
      let state = createInitialLetterSurgeState();
      state = letterSurgeReducer(state, { type: 'tutorial-open' });
      expect(state.tutorialOpen).toBe(true);
      state = letterSurgeReducer(state, { type: 'tutorial-close' });
      expect(state.tutorialOpen).toBe(false);

      state = letterSurgeReducer(state, { type: 'select-difficulty', level: 'normal' });
      state = letterSurgeReducer(state, {
        type: 'start-session',
        sessionId: 'life-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'life-seed',
      });
      expect(state.phase).toBe('playing');

      // Tick countdown.
      state = letterSurgeReducer(state, { type: 'tick', nowMs: 1_250 });
      expect(state.trialRemainingMs).toBe(state.trials[0].timeLimitMs - 250);

      // Pause freezes remaining time; resume preserves elapsed RT.
      state = letterSurgeReducer(state, { type: 'pause', nowMs: 1_450 });
      expect(state.paused).toBe(true);
      expect(state.trialRemainingMs).toBe(state.trials[0].timeLimitMs - 450);

      state = letterSurgeReducer(state, { type: 'resume', nowMs: 11_450 });
      expect(state.paused).toBe(false);

      const t0 = state.trials[0];
      state = letterSurgeReducer(state, {
        type: 'answer',
        choice: t0.expectedSide,
        nowMs: 11_650,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.reactionMs).toBe(650);
      expect(state.stats.maxStreak).toBe(1);
      expect(state.stats.meanCorrectRtMs).toBe(650);
      const scoreAfterHit = state.stats.score;

      state = letterSurgeReducer(state, { type: 'advance-trial', nowMs: 11_900 });
      const t1 = state.trials[1];
      state = letterSurgeReducer(state, {
        type: 'answer',
        choice: oppositeSide(t1.expectedSide),
        nowMs: 12_200,
      });
      expect(state.stats.streak).toBe(0);
      expect(state.stats.maxStreak).toBe(1);
      expect(state.stats.score).toBe(scoreAfterHit - WRONG_ANSWER_SCORE_PENALTY);
      expect(state.lastFeedback?.expectedPaddleLabel).toBe(
        paddleLabelForTrial(t1, t1.expectedSide),
      );

      state = letterSurgeReducer(state, { type: 'advance-trial', nowMs: 12_600 });
      state = letterSurgeReducer(state, { type: 'trial-timeout', nowMs: 15_000 });
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.lastFeedback?.pointsDelta).toBe(0);

      // Force complete + persist lifecycle.
      state = letterSurgeReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(state.phase).toBe('results');
      expect(state.forced).toBe(true);

      state = letterSurgeReducer(state, { type: 'persist-started' });
      expect(state.persistState).toBe('started');
      state = letterSurgeReducer(state, { type: 'persist-succeeded', xp: 45, coins: 10 });
      expect(state.persistState).toBe('succeeded');
      expect(state.persistedXp).toBe(45);
      expect(state.persistedCoins).toBe(10);

      state = letterSurgeReducer(state, {
        type: 'persist-failed',
        xp: 45,
        error: 'DB offline',
      });
      expect(state.persistState).toBe('failed');
      expect(state.lastError).toBe('DB offline');
    });

    it('awards lexical and mode-shift bonuses and enforces anti-mash normalized score cap', () => {
      const letterTrial: LetterSurgeTrial = {
        index: 0,
        mode: 'letter',
        modeHeader: 'VOWEL OR CONSONANT',
        leftLabel: 'VOWEL',
        rightLabel: 'CONSONANT',
        itemId: 'letter:e',
        stimulus: 'E',
        expectedSide: 'left',
        isModeShift: false,
        timeLimitMs: 1950,
        tierLevel: 2,
      };
      const lexicalShiftTrial: LetterSurgeTrial = {
        index: 3,
        mode: 'lexical',
        modeHeader: 'REAL OR FAKE WORD',
        leftLabel: 'REAL WORD',
        rightLabel: 'FAKE WORD',
        itemId: 'fake:blorn',
        stimulus: 'BLORN',
        expectedSide: 'right',
        isModeShift: true,
        timeLimitMs: 1950,
        tierLevel: 3,
      };
      expect(
        computePointsForCorrectTrial(lexicalShiftTrial, 450, 1) -
          computePointsForCorrectTrial(letterTrial, 450, 1),
      ).toBe(50);

      const cfg = difficultyConfigFor('normal');
      const mashed = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 22,
          correctCount: 11,
          wrongCount: 11,
          lexicalTotal: 22,
          lexicalCorrect: 11,
          lexicalAccuracy: 0.5,
          maxStreak: 3,
          reactionTimesMs: Array(22).fill(90),
          correctReactionTimesMs: Array(11).fill(90),
          meanCorrectRtMs: 90,
        },
        cfg,
      );
      expect(mashed.accuracy).toBe(0.5);
      expect(mashed.accuracy).toBeLessThan(ANTI_MASH_ACCURACY_CAP_THRESHOLD);
      expect(mashed.normalizedResult).toBeLessThanOrEqual(0.5);

      const perfect = computeSessionSummary(
        {
          ...createEmptyStats(),
          trialsPlayed: 22,
          correctCount: 22,
          lexicalTotal: 22,
          lexicalCorrect: 22,
          lexicalAccuracy: 1,
          maxStreak: 22,
          reactionTimesMs: Array(22).fill(320),
          correctReactionTimesMs: Array(22).fill(320),
          meanCorrectRtMs: 320,
        },
        cfg,
      );
      expect(perfect.accuracy).toBe(1);
      expect(perfect.lexicalAccuracy).toBe(1);
      expect(perfect.meanCorrectRtMs).toBe(320);
      expect(perfect.normalizedResult).toBeCloseTo(1, 10);
    });
  });
});
