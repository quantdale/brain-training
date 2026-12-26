import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';

import {
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GRAMMAR_ADAPTIVE_LEVELS,
  GRAMMAR_ADAPTIVE_START_LEVEL,
  GRAMMAR_BANK,
  GRAMMAR_CATEGORIES,
  SCORING_VERSION,
  TUTORIAL_GRAMMAR_ITEMS,
  computeSessionSummary,
  createGrammarStaircase,
  createInitialSyntaxCraftState,
  difficultyConfigFor,
  generateAdaptiveGrammarRound,
  generateSyntaxCraftSession,
  getGrammarAdaptiveLevel,
  grammarCategoryLabel,
  markSyntaxCraftItemsSeen,
  startsWithAttachedPunctuation,
  stepGrammarAdaptiveStaircase,
  syntaxCraftReducer,
  type GrammarTier,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Syntax Craft content quality invariants', () => {
  it('ships at least 100 unique, vetted English grammar & usage items', () => {
    expect(GRAMMAR_BANK.length).toBeGreaterThanOrEqual(100);
  });

  it('has unique IDs and unique sentences across the bank and tutorial', () => {
    const ids = new Set<string>();
    const sentences = new Set<string>();

    for (const item of [...GRAMMAR_BANK, ...TUTORIAL_GRAMMAR_ITEMS]) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      const sentenceKey = `${item.before.trim().toLowerCase()} ___ ${item.after.trim().toLowerCase()}`;
      expect(sentences.has(sentenceKey)).toBe(false);
      sentences.add(sentenceKey);
    }
  });

  it('ensures every item has non-empty sentence parts, ruleTip, and 4 distinct choices', () => {
    for (const item of [...GRAMMAR_BANK, ...TUTORIAL_GRAMMAR_ITEMS]) {
      expect(item.before.trim().length).toBeGreaterThan(0);
      expect(item.after.trim().length).toBeGreaterThan(0);
      expect(item.ruleTip.trim().length).toBeGreaterThan(0);
      expect(item.distractors).toHaveLength(3);

      const allChoices = [item.answer, ...item.distractors];
      const seen = new Set<string>();
      for (const choice of allChoices) {
        const normalized = choice.trim().toLowerCase();
        expect(normalized.length).toBeGreaterThan(0);
        expect(seen.has(normalized)).toBe(false);
        seen.add(normalized);
      }
    }
  });

  it('contains at least 25 items per tier (1..4) and represents all 6 grammar categories', () => {
    const tiers: readonly GrammarTier[] = [1, 2, 3, 4];
    for (const tier of tiers) {
      const items = GRAMMAR_BANK.filter((item) => item.tier === tier);
      expect(items.length).toBeGreaterThanOrEqual(25);
      for (const category of GRAMMAR_CATEGORIES) {
        expect(items.some((item) => item.category === category)).toBe(true);
      }
    }

    for (const category of GRAMMAR_CATEGORIES) {
      const count = GRAMMAR_BANK.filter((item) => item.category === category).length;
      expect(count).toBeGreaterThanOrEqual(16);
      expect(grammarCategoryLabel(category).length).toBeGreaterThan(0);
    }
  });

  it('detects attached punctuation cleanly', () => {
    expect(startsWithAttachedPunctuation(', the puzzle took two tries.')).toBe(true);
    expect(startsWithAttachedPunctuation('.')).toBe(true);
    expect(startsWithAttachedPunctuation('on the shelf.')).toBe(false);
  });
});

describe('Syntax Craft versions & difficulty configs', () => {
  it('exports canonical versions and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('language-grammar-polish');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(CONTENT_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber(SCORING_VERSION)).toBeGreaterThan(0);
  });

  it('maps all five DifficultyLevels with exact planned round counts', () => {
    expect(difficultyConfigFor('easy').rounds).toBe(10);
    expect(difficultyConfigFor('normal').rounds).toBe(12);
    expect(difficultyConfigFor('hard').rounds).toBe(14);
    expect(difficultyConfigFor('expert').rounds).toBe(16);
    expect(difficultyConfigFor('adaptive').rounds).toBe(12);
  });
});

describe('Syntax Craft deterministic generation & seen-item LRU', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions and shuffled choices for identical seed, level, and seenIds', () => {
    const a = generateSyntaxCraftSession('pagoda-syntax-1', 'normal', []);
    const b = generateSyntaxCraftSession('pagoda-syntax-1', 'normal', []);

    expect(a.rounds).toHaveLength(12);
    expect(a.rounds.map((r) => r.item.id)).toEqual(b.rounds.map((r) => r.item.id));
    expect(a.rounds.map((r) => r.choices)).toEqual(b.rounds.map((r) => r.choices));
    expect(a.rounds.map((r) => r.correctIndex)).toEqual(b.rounds.map((r) => r.correctIndex));

    for (const round of a.rounds) {
      expect(round.choices[round.correctIndex]).toBe(round.item.answer);
    }
  });

  it('prioritizes unseen grammar items before recycling previously seen IDs', () => {
    const first = generateSyntaxCraftSession('lru-syntax-seed', 'easy', []);
    const firstIds = first.rounds.map((r) => r.item.id);
    expect(new Set(firstIds).size).toBe(10);

    markSyntaxCraftItemsSeen(firstIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstIds);

    // Tier 1 has 25 items and 10 are marked seen -> next 10 must all be unseen!
    const second = generateSyntaxCraftSession('lru-syntax-seed', 'easy');
    const secondIds = second.rounds.map((r) => r.item.id);
    const overlap = secondIds.filter((id) => firstIds.includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('Syntax Craft 6-level 2-up/1-down adaptive staircase & reducer', () => {
  it('defines the 6 discrete adaptive staircase levels (0..5) with exact timings and challengeRatings', () => {
    expect(GRAMMAR_ADAPTIVE_LEVELS).toHaveLength(6);
    expect(GRAMMAR_ADAPTIVE_START_LEVEL).toBe(2);
    expect(getGrammarAdaptiveLevel(0)).toMatchObject({
      tiers: [1],
      roundTimeMs: 10_000,
      challengeRating: 0.16,
    });
    expect(getGrammarAdaptiveLevel(1)).toMatchObject({
      tiers: [1, 2],
      roundTimeMs: 9_200,
      challengeRating: 0.34,
    });
    expect(getGrammarAdaptiveLevel(2)).toMatchObject({
      tiers: [2],
      roundTimeMs: 8_500,
      challengeRating: 0.5,
    });
    expect(getGrammarAdaptiveLevel(3)).toMatchObject({
      tiers: [2, 3],
      roundTimeMs: 7_800,
      challengeRating: 0.66,
    });
    expect(getGrammarAdaptiveLevel(4)).toMatchObject({
      tiers: [3, 4],
      roundTimeMs: 7_200,
      challengeRating: 0.82,
    });
    expect(getGrammarAdaptiveLevel(5)).toMatchObject({
      tiers: [4],
      roundTimeMs: 6_600,
      challengeRating: 1.0,
    });
  });

  it('climbs +1 after 2 consecutive correct answers and drops -1 immediately on a miss', () => {
    let sc = createGrammarStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepGrammarAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepGrammarAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss drops immediately back to 2.
    sc = stepGrammarAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);
    sc = stepGrammarAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(1);
    sc = stepGrammarAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
    // Clamped at 0.
    sc = stepGrammarAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
  });

  it('draws adaptive rounds from live staircase tiers without repeating items in a session', () => {
    let state = createInitialSyntaxCraftState();
    state = syntaxCraftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = syntaxCraftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-adaptive-syntax',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'adaptive-syntax-climb',
      seenIds: [],
    });

    expect(state.phase).toBe('playing');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.item.tier).toBe(2);

    let nowMs = 0;
    for (let i = 0; i < state.config.rounds; i += 1) {
      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      const expectedTiers = getGrammarAdaptiveLevel(state.staircase.level).tiers;
      expect(expectedTiers).toContain(round.item.tier);

      nowMs += 1_500;
      state = syntaxCraftReducer(state, {
        type: 'answer',
        choiceIndex: round.correctIndex,
        nowMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.ruleTip).toBe(round.item.ruleTip);

      nowMs += 950;
      state = syntaxCraftReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.staircase.level).toBe(5);
    expect(state.config.challengeRating).toBeGreaterThan(0.85);
    expect(new Set(state.usedItemIds).size).toBe(state.config.rounds);
    expect(state.stats.correctCount).toBe(state.config.rounds);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(1);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
  });

  it('freezes remaining time across pause/resume and handles timeouts cleanly', () => {
    let state = createInitialSyntaxCraftState();
    state = syntaxCraftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-pause-syntax',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'pause-syntax-seed',
      seenIds: [],
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = syntaxCraftReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.roundRemainingMs).toBe(initialLimit - 1_000);

    state = syntaxCraftReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

    const pausedTick = syntaxCraftReducer(state, { type: 'tick', nowMs: 9_999 });
    expect(pausedTick).toBe(state);

    state = syntaxCraftReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(10_000 + (initialLimit - 1_500));

    state = syntaxCraftReducer(state, { type: 'round-timeout', nowMs: state.roundDeadlineMs });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
  });

  it('supports force-complete win/lose and persist lifecycle states', () => {
    let state = createInitialSyntaxCraftState();
    state = syntaxCraftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-force-syntax',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'force-syntax-seed',
    });

    const won = syntaxCraftReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = syntaxCraftReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = syntaxCraftReducer(started, { type: 'persist-succeeded', xp: 45, coins: 12 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(45);
    expect(saved.persistedCoins).toBe(12);

    const failed = syntaxCraftReducer(started, {
      type: 'persist-failed',
      xp: 45,
      error: 'disk full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk full');

    const lost = syntaxCraftReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.15);
  });

  it('generates valid adaptive rounds even when seenIds marks a tier pool as seen', () => {
    const tier2Ids = GRAMMAR_BANK.filter((item) => item.tier === 2).map((item) => item.id);
    const round = generateAdaptiveGrammarRound('recycled-syntax', 0, 2, tier2Ids, []);
    expect(round.item.tier).toBe(2);
    expect(round.choices[round.correctIndex]).toBe(round.item.answer);
  });
});
