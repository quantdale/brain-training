import { beforeEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds, type DifficultyLevel } from '@/sdk';
import { packVersion } from '@/sdk/version-pack';

import {
  ANALOGY_ADAPTIVE_LEVELS,
  ANALOGY_ADAPTIVE_START_LEVEL,
  ANALOGY_BANK,
  ANALOGY_RELATIONS,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  analogyArchReducer,
  computeAnalogyAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createAnalogyStaircase,
  createInitialAnalogyArchState,
  difficultyConfigFor,
  generateAdaptiveAnalogyRound,
  generateAnalogySession,
  getAnalogyAdaptiveLevel,
  markAnalogyEntriesSeen,
  meanOf,
  type AnalogyArchState,
  type AnalogyRelation,
  type AnalogyTier,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): AnalogyArchState {
  let state = createInitialAnalogyArchState();
  state = analogyArchReducer(state, {
    type: 'select-difficulty',
    level: 'adaptive',
  });
  let now = 1_000;
  state = analogyArchReducer(state, {
    type: 'start-session',
    sessionId: 'sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
    seenIds: [],
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    expect(round.choices).toHaveLength(4);

    now += 1_200;
    const choiceText = answerCorrectly
      ? round.entry.answer
      : round.entry.distractors[0];
    state = analogyArchReducer(state, {
      type: 'answer',
      choiceText,
      nowMs: now,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.bridgeHint).toBe(round.entry.bridgeHint);

    now += 1_000;
    state = analogyArchReducer(state, {
      type: 'advance-round',
      nowMs: now,
    });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  beforeEach(() => {
    clearSeenIds(GAME_ID);
  });

  describe('content bank strict quality invariants', () => {
    it('contains at least 108 unique, well-formed verbal analogies across all 4 tiers and 6 relations', () => {
      expect(ANALOGY_BANK.length).toBeGreaterThanOrEqual(108);

      const seenIds = new Set<string>();
      const seenTuples = new Set<string>();
      const tierCounts: Record<AnalogyTier, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
      const relationCounts: Record<AnalogyRelation, number> = {
        'part-whole': 0,
        'tool-craft': 0,
        degree: 0,
        'cause-effect': 0,
        category: 0,
        contrast: 0,
      };

      for (const item of ANALOGY_BANK) {
        // Unique IDs
        expect(item.id.trim().length).toBeGreaterThan(0);
        expect(seenIds.has(item.id)).toBe(false);
        seenIds.add(item.id);

        // Non-empty fields
        expect(item.a.trim().length).toBeGreaterThan(0);
        expect(item.b.trim().length).toBeGreaterThan(0);
        expect(item.c.trim().length).toBeGreaterThan(0);
        expect(item.answer.trim().length).toBeGreaterThan(0);
        expect(item.bridgeHint.trim().length).toBeGreaterThan(0);
        expect(item.distractors).toHaveLength(3);

        // Unique (a, b, c) tuples (case-insensitive)
        const tupleKey = `${item.a.trim().toLowerCase()}|${item.b.trim().toLowerCase()}|${item.c.trim().toLowerCase()}`;
        expect(seenTuples.has(tupleKey)).toBe(false);
        seenTuples.add(tupleKey);

        // Answer + 3 distractors distinct, non-empty, and disjoint from a, b, c (case-insensitive)
        const promptTerms = new Set([
          item.a.trim().toLowerCase(),
          item.b.trim().toLowerCase(),
          item.c.trim().toLowerCase(),
        ]);
        const options = [item.answer, ...item.distractors];
        const normalizedOptions = new Set<string>();
        for (const opt of options) {
          const norm = opt.trim().toLowerCase();
          expect(norm.length).toBeGreaterThan(0);
          expect(promptTerms.has(norm)).toBe(false);
          expect(normalizedOptions.has(norm)).toBe(false);
          normalizedOptions.add(norm);
        }

        tierCounts[item.tier] += 1;
        relationCounts[item.relation] += 1;
      }

      // At least 25 items per tier (target 27 each)
      for (const tier of [1, 2, 3, 4] as const) {
        expect(tierCounts[tier]).toBeGreaterThanOrEqual(25);
      }

      // All 6 relations represented
      for (const rel of ANALOGY_RELATIONS) {
        expect(relationCounts[rel]).toBeGreaterThan(0);
      }
    });
  });

  describe('version contract and difficulty configs', () => {
    it('exports packed versions matching packVersion', () => {
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(CONTENT_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber(SCORING_VERSION)).toBe(packVersion(SCORING_VERSION));
    });

    it('defines expected round counts and finite configs for all 5 difficulties', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(10);
      expect(difficultyConfigFor('normal').rounds).toBe(12);
      expect(difficultyConfigFor('hard').rounds).toBe(14);
      expect(difficultyConfigFor('expert').rounds).toBe(16);
      expect(difficultyConfigFor('adaptive').rounds).toBe(12);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.roundTimeMs).toBeGreaterThanOrEqual(5000);
        expect(cfg.tiers.length).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('deterministic generation and seen-items LRU integration', () => {
    it('generates identical sessions for identical (seed, difficulty, seenIds) with 4 valid choices per round', () => {
      const a = generateAnalogySession('seed-alpha', 'normal', []);
      const b = generateAnalogySession('seed-alpha', 'normal', []);
      expect(a).toEqual(b);
      expect(a.rounds).toHaveLength(12);

      const ids = new Set<string>();
      for (const round of a.rounds) {
        expect(ids.has(round.entry.id)).toBe(false);
        ids.add(round.entry.id);
        expect(round.choices).toHaveLength(4);
        const correctChoices = round.choices.filter((c) => c.isCorrect);
        expect(correctChoices).toHaveLength(1);
        expect(correctChoices[0].text).toBe(round.entry.answer);
      }
    });

    it('prioritizes unseen analogies across sessions via markAnalogyEntriesSeen', () => {
      const run1 = generateAnalogySession('same-seed', 'easy', getSeenIds(GAME_ID));
      const run1Ids = run1.rounds.map((r) => r.entry.id);
      markAnalogyEntriesSeen(run1Ids);

      const run2 = generateAnalogySession('same-seed', 'easy', getSeenIds(GAME_ID));
      const run2Ids = run2.rounds.map((r) => r.entry.id);

      const overlap = run2Ids.filter((id) => run1Ids.includes(id));
      expect(overlap).toHaveLength(0);
    });
  });

  describe('6-level 2-up/1-down adaptive staircase', () => {
    it('defines 6 monotonic levels (0..5) starting at level 2', () => {
      expect(ANALOGY_ADAPTIVE_LEVELS).toHaveLength(6);
      expect(ANALOGY_ADAPTIVE_START_LEVEL).toBe(2);
      expect(getAnalogyAdaptiveLevel(0)).toMatchObject({
        level: 0,
        tiers: [1],
        roundTimeMs: 9000,
        challengeRating: 0.16,
      });
      expect(getAnalogyAdaptiveLevel(5)).toMatchObject({
        level: 5,
        tiers: [4],
        roundTimeMs: 5800,
        challengeRating: 1.0,
      });
      expect(createAnalogyStaircase().level).toBe(2);
    });

    it('climbs to level 5 on a perfect adaptive session and drops to level 0 on misses without repeating entries', () => {
      const highState = runAdaptiveReducerSession('adaptive-up', true);
      expect(highState.phase).toBe('results');
      expect(highState.staircase.level).toBe(5);
      expect(highState.config.challengeRating).toBeGreaterThan(0.8);
      expect(new Set(highState.usedEntryIds).size).toBe(12);
      // Early rounds start on Tier 2; late rounds climb into Tier 4.
      expect(highState.rounds[0].entry.tier).toBe(2);
      expect(highState.rounds[highState.rounds.length - 1].entry.tier).toBe(4);

      const lowState = runAdaptiveReducerSession('adaptive-down', false);
      expect(lowState.phase).toBe('results');
      expect(lowState.staircase.level).toBe(0);
      expect(lowState.config.challengeRating).toBeLessThan(0.3);
      expect(lowState.config.challengeRating).toBeGreaterThanOrEqual(0.16);
      expect(new Set(lowState.usedEntryIds).size).toBe(12);
      expect(lowState.rounds[lowState.rounds.length - 1].entry.tier).toBe(1);
    });

    it('computes adaptive challenge rating and generates non-repeating adaptive rounds', () => {
      expect(computeAnalogyAdaptiveChallengeRating(2, [])).toBe(0.5);
      const r0 = generateAdaptiveAnalogyRound('s1', 0, 2, [], []);
      const r1 = generateAdaptiveAnalogyRound('s1', 1, 2, [], [r0.entry.id]);
      expect(r1.entry.id).not.toBe(r0.entry.id);
      expect(r0.entry.tier).toBe(2);
      expect(r1.entry.tier).toBe(2);
    });
  });

  describe('reducer pause/resume, timeout, force-complete, and scoring', () => {
    it('freezes remaining time across pause/resume and handles round-timeout', () => {
      let state = createInitialAnalogyArchState();
      state = analogyArchReducer(state, {
        type: 'start-session',
        sessionId: 'p-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
        seenIds: [],
      });

      const initialLimit = state.rounds[0].timeLimitMs;
      state = analogyArchReducer(state, { type: 'tick', nowMs: 3_000 });
      expect(state.roundRemainingMs).toBe(initialLimit - 2_000);

      state = analogyArchReducer(state, { type: 'pause', nowMs: 3_500 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 2_500);

      // Resume 10 seconds later; deadline shifts cleanly.
      state = analogyArchReducer(state, { type: 'resume', nowMs: 13_500 });
      expect(state.paused).toBe(false);
      expect(state.roundDeadlineMs).toBe(13_500 + (initialLimit - 2_500));

      state = analogyArchReducer(state, {
        type: 'round-timeout',
        nowMs: state.roundDeadlineMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
    });

    it('supports force-complete win/lose and computes points and summary cleanly', () => {
      let state = createInitialAnalogyArchState();
      state = analogyArchReducer(state, {
        type: 'select-difficulty',
        level: 'adaptive',
      });
      state = analogyArchReducer(state, {
        type: 'start-session',
        sessionId: 'fc-1',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'fc-seed',
        seenIds: [],
      });

      const points = computePointsForCorrectRound(state.rounds[0], 1_500, 3);
      expect(points).toBeGreaterThan(100);
      expect(meanOf([1000, 2000])).toBe(1500);
      expect(meanOf([])).toBeNull();

      state = analogyArchReducer(state, {
        type: 'force-complete',
        outcome: 'win',
      });
      expect(state.phase).toBe('results');
      expect(state.forced).toBe(true);
      expect(state.config.challengeRating).toBe(1);
      const summary = computeSessionSummary(
        state.stats,
        state.config,
        state.forcedNormalized,
      );
      expect(summary.normalizedResult).toBeCloseTo(0.96, 2);
    });
  });
});
