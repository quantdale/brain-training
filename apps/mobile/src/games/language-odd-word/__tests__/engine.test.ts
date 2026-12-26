import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';

import {
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  INTRUDER_ADAPTIVE_LEVELS,
  INTRUDER_ADAPTIVE_START_LEVEL,
  INTRUDER_BANK,
  SCORING_VERSION,
  TUTORIAL_INTRUDERS,
  computeSessionSummary,
  createInitialIntruderWordState,
  createIntruderStaircase,
  difficultyConfigFor,
  generateAdaptiveIntruderRound,
  generateIntruderSession,
  getIntruderAdaptiveLevel,
  intruderWordReducer,
  markIntruderItemsSeen,
  stepIntruderAdaptiveStaircase,
  type IntruderTier,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Intruder Word content quality invariants', () => {
  it('ships at least 108 unique, vetted English intruder items', () => {
    expect(INTRUDER_BANK.length).toBeGreaterThanOrEqual(108);
  });

  it('has unique IDs and unique 4-word sets across the entire bank', () => {
    const ids = new Set<string>();
    const wordSets = new Set<string>();

    for (const item of INTRUDER_BANK) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      const signature = [...item.trio, item.intruder]
        .map((w) => w.trim().toLowerCase())
        .sort()
        .join('|');
      expect(wordSets.has(signature)).toBe(false);
      wordSets.add(signature);
    }
  });

  it('ensures all 4 words in every item are distinct (case-insensitive) and groupReason is non-empty', () => {
    for (const item of [...INTRUDER_BANK, ...TUTORIAL_INTRUDERS]) {
      expect(item.trio).toHaveLength(3);
      expect(item.groupReason.trim().length).toBeGreaterThan(0);

      const allWords = [...item.trio, item.intruder];
      const seen = new Set<string>();
      for (const word of allWords) {
        const normalized = word.trim().toLowerCase();
        expect(normalized.length).toBeGreaterThan(0);
        expect(seen.has(normalized)).toBe(false);
        seen.add(normalized);
      }
    }
  });

  it('contains at least 27 items per tier (1..4)', () => {
    const tiers: readonly IntruderTier[] = [1, 2, 3, 4];
    for (const tier of tiers) {
      const items = INTRUDER_BANK.filter((item) => item.tier === tier);
      expect(items.length).toBeGreaterThanOrEqual(27);
    }
  });
});

describe('Intruder Word versions & difficulty configs', () => {
  it('exports canonical versions and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('language-odd-word');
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

describe('Intruder Word deterministic generation & seen-item LRU', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions and shuffled tiles for identical seed, level, and seenIds', () => {
    const a = generateIntruderSession('pagoda-odd-seed-1', 'normal', []);
    const b = generateIntruderSession('pagoda-odd-seed-1', 'normal', []);

    expect(a.rounds).toHaveLength(12);
    expect(a.rounds.map((r) => r.item.id)).toEqual(b.rounds.map((r) => r.item.id));
    expect(a.rounds.map((r) => r.tiles)).toEqual(b.rounds.map((r) => r.tiles));
    expect(a.rounds.map((r) => r.intruderIndex)).toEqual(b.rounds.map((r) => r.intruderIndex));

    for (const round of a.rounds) {
      expect(round.tiles).toHaveLength(4);
      expect(round.tiles[round.intruderIndex]).toBe(round.item.intruder);
    }
  });

  it('prioritizes unseen items before recycling previously seen IDs', () => {
    const first = generateIntruderSession('lru-odd-seed', 'easy', []);
    const firstIds = first.rounds.map((r) => r.item.id);
    expect(new Set(firstIds).size).toBe(10);

    markIntruderItemsSeen(firstIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstIds);

    // Tier 1 has 27 items and 10 are marked seen -> next 10 must all be unseen.
    const second = generateIntruderSession('lru-odd-seed', 'easy');
    const secondIds = second.rounds.map((r) => r.item.id);
    const overlap = secondIds.filter((id) => firstIds.includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('Intruder Word 6-level 2-up/1-down adaptive staircase & reducer', () => {
  it('defines the 6 discrete adaptive staircase levels (0..5) with exact tiers, timers, and ratings', () => {
    expect(INTRUDER_ADAPTIVE_LEVELS).toHaveLength(6);
    expect(INTRUDER_ADAPTIVE_START_LEVEL).toBe(2);

    expect(getIntruderAdaptiveLevel(0)).toMatchObject({
      tiers: [1],
      roundTimeMs: 9_000,
      challengeRating: 0.16,
    });
    expect(getIntruderAdaptiveLevel(1)).toMatchObject({
      tiers: [1, 2],
      roundTimeMs: 8_200,
      challengeRating: 0.34,
    });
    expect(getIntruderAdaptiveLevel(2)).toMatchObject({
      tiers: [2],
      roundTimeMs: 7_500,
      challengeRating: 0.5,
    });
    expect(getIntruderAdaptiveLevel(3)).toMatchObject({
      tiers: [2, 3],
      roundTimeMs: 6_800,
      challengeRating: 0.66,
    });
    expect(getIntruderAdaptiveLevel(4)).toMatchObject({
      tiers: [3, 4],
      roundTimeMs: 6_200,
      challengeRating: 0.82,
    });
    expect(getIntruderAdaptiveLevel(5)).toMatchObject({
      tiers: [4],
      roundTimeMs: 5_600,
      challengeRating: 1.0,
    });

    for (let i = 1; i < INTRUDER_ADAPTIVE_LEVELS.length; i += 1) {
      expect(INTRUDER_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        INTRUDER_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
      expect(INTRUDER_ADAPTIVE_LEVELS[i].roundTimeMs).toBeLessThan(
        INTRUDER_ADAPTIVE_LEVELS[i - 1].roundTimeMs,
      );
    }
  });

  it('climbs +1 after 2 consecutive correct answers and drops -1 immediately on a miss', () => {
    let sc = createIntruderStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepIntruderAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepIntruderAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss drops immediately back to 2.
    sc = stepIntruderAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);
    sc = stepIntruderAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(1);
    sc = stepIntruderAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
    // Clamped at 0.
    sc = stepIntruderAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
  });

  it('draws adaptive rounds from live staircase tiers without repeating items in a session', () => {
    let state = createInitialIntruderWordState();
    state = intruderWordReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = intruderWordReducer(state, {
      type: 'start-session',
      sessionId: 'sess-adaptive-1',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'adaptive-odd-climb',
      seenIds: [],
    });

    expect(state.phase).toBe('playing');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.item.tier).toBe(2);

    let nowMs = 0;
    for (let i = 0; i < state.config.rounds; i += 1) {
      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      const expectedTiers = getIntruderAdaptiveLevel(state.staircase.level).tiers;
      expect(expectedTiers).toContain(round.item.tier);

      nowMs += 1_100;
      state = intruderWordReducer(state, {
        type: 'answer',
        tileIndex: round.intruderIndex,
        nowMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.groupReason).toBe(round.item.groupReason);

      nowMs += 850;
      state = intruderWordReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.staircase.level).toBe(5);
    expect(state.config.challengeRating).toBeGreaterThan(0.8);
    expect(new Set(state.usedItemIds).size).toBe(state.config.rounds);
    expect(state.stats.correctCount).toBe(state.config.rounds);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(1);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
  });

  it('freezes remaining time across pause/resume and handles timeouts cleanly', () => {
    let state = createInitialIntruderWordState();
    state = intruderWordReducer(state, {
      type: 'start-session',
      sessionId: 'sess-pause',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'pause-odd-seed',
      seenIds: [],
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = intruderWordReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.roundRemainingMs).toBe(initialLimit - 1_000);

    state = intruderWordReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

    // Ticks while paused are ignored.
    const pausedTick = intruderWordReducer(state, { type: 'tick', nowMs: 9_999 });
    expect(pausedTick).toBe(state);

    state = intruderWordReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(10_000 + (initialLimit - 1_500));

    state = intruderWordReducer(state, { type: 'round-timeout', nowMs: state.roundDeadlineMs });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
  });

  it('supports force-complete win/lose and persist lifecycle states', () => {
    let state = createInitialIntruderWordState();
    state = intruderWordReducer(state, {
      type: 'start-session',
      sessionId: 'sess-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'force-odd-seed',
    });

    const won = intruderWordReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = intruderWordReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = intruderWordReducer(started, { type: 'persist-succeeded', xp: 45, coins: 12 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(45);
    expect(saved.persistedCoins).toBe(12);

    const failed = intruderWordReducer(started, {
      type: 'persist-failed',
      xp: 45,
      error: 'disk full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk full');

    const lost = intruderWordReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.15);
  });

  it('generates valid adaptive rounds even when seenIds marks a tier pool as seen', () => {
    const tier2Ids = INTRUDER_BANK.filter((item) => item.tier === 2).map((item) => item.id);
    const round = generateAdaptiveIntruderRound('recycled-odd-seed', 0, 2, tier2Ids, []);
    expect(round.item.tier).toBe(2);
    expect(round.tiles[round.intruderIndex]).toBe(round.item.intruder);
  });
});
