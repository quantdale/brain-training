import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';

import {
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  IDIOM_ADAPTIVE_LEVELS,
  IDIOM_ADAPTIVE_START_LEVEL,
  IDIOM_BANK,
  SCORING_VERSION,
  TUTORIAL_IDIOMS,
  computeSessionSummary,
  createIdiomStaircase,
  createInitialProverbLanternState,
  difficultyConfigFor,
  generateAdaptiveIdiomRound,
  generateProverbLanternSession,
  getIdiomAdaptiveLevel,
  markProverbLanternItemsSeen,
  proverbLanternReducer,
  stepIdiomAdaptiveStaircase,
  type IdiomTier,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Proverb Lantern content quality invariants', () => {
  it('ships at least 100 unique, vetted English idioms and proverbs', () => {
    expect(IDIOM_BANK.length).toBeGreaterThanOrEqual(100);
  });

  it('has unique IDs and unique idioms across the entire bank', () => {
    const ids = new Set<string>();
    const idioms = new Set<string>();

    for (const item of IDIOM_BANK) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      const normalizedIdiom = item.idiom.trim().toLowerCase();
      expect(normalizedIdiom.length).toBeGreaterThan(0);
      expect(idioms.has(normalizedIdiom)).toBe(false);
      idioms.add(normalizedIdiom);
    }
  });

  it('ensures every item has distinct concise answer & 3 distractors (<= 65 chars) and originNote', () => {
    for (const item of [...IDIOM_BANK, ...TUTORIAL_IDIOMS]) {
      const normalizedIdiom = item.idiom.trim().toLowerCase();
      expect(normalizedIdiom.length).toBeGreaterThan(0);
      expect(item.originNote.trim().length).toBeGreaterThan(0);
      expect(item.distractors).toHaveLength(3);

      const allChoices = [item.answer, ...item.distractors];
      const seen = new Set<string>();
      for (const choice of allChoices) {
        const trimmed = choice.trim();
        expect(trimmed.length).toBeGreaterThan(0);
        expect(trimmed.length).toBeLessThanOrEqual(65);
        const normalized = trimmed.toLowerCase();
        expect(normalized).not.toBe(normalizedIdiom);
        expect(seen.has(normalized)).toBe(false);
        seen.add(normalized);
      }
    }
  });

  it('contains at least 25 items in every difficulty tier (1..4)', () => {
    const tiers: readonly IdiomTier[] = [1, 2, 3, 4];
    for (const tier of tiers) {
      const items = IDIOM_BANK.filter((item) => item.tier === tier);
      expect(items.length).toBeGreaterThanOrEqual(25);
    }
  });
});

describe('Proverb Lantern versions & difficulty configs', () => {
  it('exports canonical versions and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('language-idiom-sense');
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

describe('Proverb Lantern deterministic generation & seen-item LRU', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions and shuffled choices for identical seed, level, and seenIds', () => {
    const a = generateProverbLanternSession('pagoda-lantern-1', 'normal', []);
    const b = generateProverbLanternSession('pagoda-lantern-1', 'normal', []);

    expect(a.rounds).toHaveLength(12);
    expect(a.rounds.map((r) => r.item.id)).toEqual(b.rounds.map((r) => r.item.id));
    expect(a.rounds.map((r) => r.choices)).toEqual(b.rounds.map((r) => r.choices));
    expect(a.rounds.map((r) => r.correctIndex)).toEqual(b.rounds.map((r) => r.correctIndex));

    for (const round of a.rounds) {
      expect(round.choices[round.correctIndex]).toBe(round.item.answer);
    }
  });

  it('prioritizes unseen idioms before recycling previously seen IDs', () => {
    const first = generateProverbLanternSession('lru-idiom-seed', 'easy', []);
    const firstIds = first.rounds.map((r) => r.item.id);
    expect(new Set(firstIds).size).toBe(10);

    markProverbLanternItemsSeen(firstIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstIds);

    // Tier 1 has 25 items and 10 are marked seen -> next 10 must all be unseen!
    const second = generateProverbLanternSession('lru-idiom-seed', 'easy');
    const secondIds = second.rounds.map((r) => r.item.id);
    const overlap = secondIds.filter((id) => firstIds.includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('Proverb Lantern 6-level 2-up/1-down adaptive staircase & reducer', () => {
  it('defines the 6 discrete adaptive staircase levels (0..5) with monotonic challengeRating', () => {
    expect(IDIOM_ADAPTIVE_LEVELS).toHaveLength(6);
    expect(IDIOM_ADAPTIVE_START_LEVEL).toBe(2);
    expect(getIdiomAdaptiveLevel(0)).toMatchObject({
      tiers: [1],
      roundTimeMs: 10_000,
      challengeRating: 0.16,
    });
    expect(getIdiomAdaptiveLevel(1)).toMatchObject({
      tiers: [1, 2],
      roundTimeMs: 9_200,
      challengeRating: 0.34,
    });
    expect(getIdiomAdaptiveLevel(2)).toMatchObject({
      tiers: [2],
      roundTimeMs: 8_500,
      challengeRating: 0.5,
    });
    expect(getIdiomAdaptiveLevel(3)).toMatchObject({
      tiers: [2, 3],
      roundTimeMs: 7_800,
      challengeRating: 0.66,
    });
    expect(getIdiomAdaptiveLevel(4)).toMatchObject({
      tiers: [3, 4],
      roundTimeMs: 7_200,
      challengeRating: 0.82,
    });
    expect(getIdiomAdaptiveLevel(5)).toMatchObject({
      tiers: [4],
      roundTimeMs: 6_500,
      challengeRating: 1.0,
    });

    for (let i = 1; i < IDIOM_ADAPTIVE_LEVELS.length; i += 1) {
      expect(IDIOM_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        IDIOM_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
      expect(IDIOM_ADAPTIVE_LEVELS[i].roundTimeMs).toBeLessThan(
        IDIOM_ADAPTIVE_LEVELS[i - 1].roundTimeMs,
      );
    }
  });

  it('climbs +1 after 2 consecutive correct answers and drops -1 immediately on a miss', () => {
    let sc = createIdiomStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepIdiomAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepIdiomAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss drops immediately back to 2.
    sc = stepIdiomAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);
    sc = stepIdiomAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(1);
    sc = stepIdiomAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
    // Clamped at 0.
    sc = stepIdiomAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
  });

  it('draws adaptive rounds from live staircase tiers without repeating idioms in a session', () => {
    let state = createInitialProverbLanternState();
    state = proverbLanternReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = proverbLanternReducer(state, {
      type: 'start-session',
      sessionId: 'sess-adaptive-idiom-1',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'adaptive-idiom-climb',
      seenIds: [],
    });

    expect(state.phase).toBe('playing');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.item.tier).toBe(2);

    let nowMs = 0;
    for (let i = 0; i < state.config.rounds; i += 1) {
      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      const stepCfg = getIdiomAdaptiveLevel(state.staircase.level);
      expect(stepCfg.tiers).toContain(round.item.tier);

      nowMs += 1_250;
      state = proverbLanternReducer(state, {
        type: 'answer',
        choiceIndex: round.correctIndex,
        nowMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.originNote).toBe(round.item.originNote);

      nowMs += 850;
      state = proverbLanternReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.staircase.level).toBe(5);
    expect(state.config.challengeRating).toBeGreaterThan(0.8);
    expect(new Set(state.usedIdiomIds).size).toBe(state.config.rounds);
    expect(state.stats.correctCount).toBe(state.config.rounds);
    expect(state.stats.highestTierCleared).toBe(4);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(1);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
  });

  it('freezes remaining time across pause/resume and handles timeouts cleanly', () => {
    let state = createInitialProverbLanternState();
    state = proverbLanternReducer(state, {
      type: 'start-session',
      sessionId: 'sess-idiom-pause',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'idiom-pause-seed',
      seenIds: [],
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = proverbLanternReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.roundRemainingMs).toBe(initialLimit - 1_000);

    state = proverbLanternReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

    // Ticks while paused are ignored.
    const pausedTick = proverbLanternReducer(state, { type: 'tick', nowMs: 9_999 });
    expect(pausedTick).toBe(state);

    state = proverbLanternReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(10_000 + (initialLimit - 1_500));

    state = proverbLanternReducer(state, { type: 'round-timeout', nowMs: state.roundDeadlineMs });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
  });

  it('supports force-complete win/lose and persist lifecycle states', () => {
    let state = createInitialProverbLanternState();
    state = proverbLanternReducer(state, {
      type: 'start-session',
      sessionId: 'sess-idiom-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'idiom-force-seed',
    });

    const won = proverbLanternReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = proverbLanternReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = proverbLanternReducer(started, { type: 'persist-succeeded', xp: 45, coins: 12 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(45);
    expect(saved.persistedCoins).toBe(12);

    const failed = proverbLanternReducer(started, {
      type: 'persist-failed',
      xp: 45,
      error: 'disk full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk full');

    const lost = proverbLanternReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.15);
  });

  it('generates valid adaptive rounds even when seenIds marks a tier pool as seen', () => {
    const tier2Ids = IDIOM_BANK.filter((item) => item.tier === 2).map((item) => item.id);
    const round = generateAdaptiveIdiomRound('recycled-idiom-seed', 0, 2, tier2Ids, []);
    expect(round.item.tier).toBe(2);
    expect(round.choices[round.correctIndex]).toBe(round.item.answer);
  });
});
