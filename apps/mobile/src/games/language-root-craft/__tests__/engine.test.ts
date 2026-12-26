import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';

import {
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  ROOT_ADAPTIVE_LEVELS,
  ROOT_ADAPTIVE_START_LEVEL,
  ROOT_BANK,
  SCORING_VERSION,
  TUTORIAL_ROOTS,
  computeSessionSummary,
  createInitialRootWeaverState,
  createRootStaircase,
  difficultyConfigFor,
  generateAdaptiveRootRound,
  generateRootWeaverSession,
  getRootAdaptiveLevel,
  markRootWeaverItemsSeen,
  rootWeaverReducer,
  stepRootAdaptiveStaircase,
  type RootTier,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Root Weaver content quality invariants', () => {
  it('ships at least 100 unique, vetted Latin and Greek root items', () => {
    expect(ROOT_BANK.length).toBeGreaterThanOrEqual(100);
  });

  it('has unique IDs and unique root strings across the entire bank', () => {
    const ids = new Set<string>();
    const roots = new Set<string>();

    for (const item of ROOT_BANK) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      const normalizedRoot = item.root.trim().toUpperCase();
      expect(normalizedRoot.length).toBeGreaterThan(0);
      expect(roots.has(normalizedRoot)).toBe(false);
      roots.add(normalizedRoot);
    }
  });

  it('ensures every item has distinct non-empty answer, 3 distractors, 2 example words, and note', () => {
    for (const item of [...ROOT_BANK, ...TUTORIAL_ROOTS]) {
      const normalizedRoot = item.root.trim().toLowerCase();
      expect(normalizedRoot.length).toBeGreaterThan(0);
      expect(item.note.trim().length).toBeGreaterThan(0);
      expect(item.origin === 'Greek' || item.origin === 'Latin').toBe(true);
      expect(item.exampleWords).toHaveLength(2);
      expect(item.exampleWords[0].trim().length).toBeGreaterThan(0);
      expect(item.exampleWords[1].trim().length).toBeGreaterThan(0);
      expect(item.exampleWords[0].toLowerCase()).not.toBe(item.exampleWords[1].toLowerCase());
      expect(item.distractors).toHaveLength(3);

      const allChoices = [item.answer, ...item.distractors];
      const seen = new Set<string>();
      for (const choice of allChoices) {
        const normalized = choice.trim().toLowerCase();
        expect(normalized.length).toBeGreaterThan(0);
        expect(normalized).not.toBe(normalizedRoot);
        expect(seen.has(normalized)).toBe(false);
        seen.add(normalized);
      }
    }
  });

  it('contains at least 25 items per tier (1..4) with both Greek and Latin roots in every tier', () => {
    const tiers: readonly RootTier[] = [1, 2, 3, 4];
    for (const tier of tiers) {
      const items = ROOT_BANK.filter((item) => item.tier === tier);
      const greek = items.filter((item) => item.origin === 'Greek');
      const latin = items.filter((item) => item.origin === 'Latin');
      expect(items.length).toBeGreaterThanOrEqual(25);
      expect(greek.length).toBeGreaterThan(0);
      expect(latin.length).toBeGreaterThan(0);
    }
  });
});

describe('Root Weaver versions & difficulty configs', () => {
  it('exports canonical versions and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('language-root-craft');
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

  it('shows 1-2 example hints on Tier 1-2 and hides hints on Tier 3-4 before feedback', () => {
    const easySession = generateRootWeaverSession('hint-check', 'easy', []);
    for (const round of easySession.rounds) {
      expect(round.item.tier).toBe(1);
      expect(round.visibleExampleWords).toHaveLength(2);
    }

    const normalSession = generateRootWeaverSession('hint-check', 'normal', []);
    for (const round of normalSession.rounds) {
      if (round.item.tier === 1) {
        expect(round.visibleExampleWords).toHaveLength(2);
      } else {
        expect(round.visibleExampleWords).toHaveLength(1);
      }
    }

    const expertSession = generateRootWeaverSession('hint-check', 'expert', []);
    for (const round of expertSession.rounds) {
      expect(round.item.tier).toBeGreaterThanOrEqual(3);
      expect(round.visibleExampleWords).toHaveLength(0);
    }
  });
});

describe('Root Weaver deterministic generation & seen-item LRU', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions and shuffled choices for identical seed, level, and seenIds', () => {
    const a = generateRootWeaverSession('pagoda-root-1', 'normal', []);
    const b = generateRootWeaverSession('pagoda-root-1', 'normal', []);

    expect(a.rounds).toHaveLength(12);
    expect(a.rounds.map((r) => r.item.id)).toEqual(b.rounds.map((r) => r.item.id));
    expect(a.rounds.map((r) => r.choices)).toEqual(b.rounds.map((r) => r.choices));
    expect(a.rounds.map((r) => r.correctIndex)).toEqual(b.rounds.map((r) => r.correctIndex));

    for (const round of a.rounds) {
      expect(round.choices[round.correctIndex]).toBe(round.item.answer);
    }
  });

  it('prioritizes unseen roots before recycling previously seen IDs', () => {
    const first = generateRootWeaverSession('lru-root-seed', 'easy', []);
    const firstIds = first.rounds.map((r) => r.item.id);
    expect(new Set(firstIds).size).toBe(10);

    markRootWeaverItemsSeen(firstIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstIds);

    // Tier 1 has 25 items and 10 are marked seen -> next 10 must all be unseen!
    const second = generateRootWeaverSession('lru-root-seed', 'easy');
    const secondIds = second.rounds.map((r) => r.item.id);
    const overlap = secondIds.filter((id) => firstIds.includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('Root Weaver 6-level 2-up/1-down adaptive staircase & reducer', () => {
  it('defines the 6 discrete adaptive staircase levels (0..5) with monotonic challengeRating', () => {
    expect(ROOT_ADAPTIVE_LEVELS).toHaveLength(6);
    expect(ROOT_ADAPTIVE_START_LEVEL).toBe(2);
    expect(getRootAdaptiveLevel(0)).toMatchObject({
      tiers: [1],
      hintCount: 2,
      roundTimeMs: 9_000,
      challengeRating: 0.16,
    });
    expect(getRootAdaptiveLevel(1)).toMatchObject({
      tiers: [1, 2],
      hintCount: 2,
      roundTimeMs: 8_200,
      challengeRating: 0.34,
    });
    expect(getRootAdaptiveLevel(2)).toMatchObject({
      tiers: [2],
      hintCount: 1,
      roundTimeMs: 7_600,
      challengeRating: 0.5,
    });
    expect(getRootAdaptiveLevel(3)).toMatchObject({
      tiers: [2, 3],
      hintCount: 0,
      roundTimeMs: 7_000,
      challengeRating: 0.66,
    });
    expect(getRootAdaptiveLevel(4)).toMatchObject({
      tiers: [3, 4],
      hintCount: 0,
      roundTimeMs: 6_400,
      challengeRating: 0.82,
    });
    expect(getRootAdaptiveLevel(5)).toMatchObject({
      tiers: [4],
      hintCount: 0,
      roundTimeMs: 5_800,
      challengeRating: 1.0,
    });

    for (let i = 1; i < ROOT_ADAPTIVE_LEVELS.length; i += 1) {
      expect(ROOT_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        ROOT_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
      expect(ROOT_ADAPTIVE_LEVELS[i].roundTimeMs).toBeLessThan(
        ROOT_ADAPTIVE_LEVELS[i - 1].roundTimeMs,
      );
    }
  });

  it('climbs +1 after 2 consecutive correct answers and drops -1 immediately on a miss', () => {
    let sc = createRootStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepRootAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepRootAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss drops immediately back to 2.
    sc = stepRootAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);
    sc = stepRootAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(1);
    sc = stepRootAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
    // Clamped at 0.
    sc = stepRootAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
  });

  it('draws adaptive rounds from live staircase tiers without repeating roots in a session', () => {
    let state = createInitialRootWeaverState();
    state = rootWeaverReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = rootWeaverReducer(state, {
      type: 'start-session',
      sessionId: 'sess-adaptive-root-1',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'adaptive-root-climb',
      seenIds: [],
    });

    expect(state.phase).toBe('playing');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.item.tier).toBe(2);
    expect(state.rounds[0]?.visibleExampleWords).toHaveLength(1);

    let nowMs = 0;
    for (let i = 0; i < state.config.rounds; i += 1) {
      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      const stepCfg = getRootAdaptiveLevel(state.staircase.level);
      expect(stepCfg.tiers).toContain(round.item.tier);
      if (state.staircase.level >= 3) {
        expect(round.visibleExampleWords).toHaveLength(0);
      }

      nowMs += 1_050;
      state = rootWeaverReducer(state, {
        type: 'answer',
        choiceIndex: round.correctIndex,
        nowMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.note).toBe(round.item.note);
      expect(state.lastFeedback?.exampleWords).toEqual(round.item.exampleWords);

      nowMs += 750;
      state = rootWeaverReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.staircase.level).toBe(5);
    expect(state.config.challengeRating).toBeGreaterThan(0.8);
    expect(new Set(state.usedRootIds).size).toBe(state.config.rounds);
    expect(state.stats.correctCount).toBe(state.config.rounds);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(1);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
  });

  it('freezes remaining time across pause/resume and handles timeouts cleanly', () => {
    let state = createInitialRootWeaverState();
    state = rootWeaverReducer(state, {
      type: 'start-session',
      sessionId: 'sess-root-pause',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'root-pause-seed',
      seenIds: [],
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = rootWeaverReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.roundRemainingMs).toBe(initialLimit - 1_000);

    state = rootWeaverReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

    // Ticks while paused are ignored.
    const pausedTick = rootWeaverReducer(state, { type: 'tick', nowMs: 9_999 });
    expect(pausedTick).toBe(state);

    state = rootWeaverReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(10_000 + (initialLimit - 1_500));

    state = rootWeaverReducer(state, { type: 'round-timeout', nowMs: state.roundDeadlineMs });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
  });

  it('supports force-complete win/lose and persist lifecycle states', () => {
    let state = createInitialRootWeaverState();
    state = rootWeaverReducer(state, {
      type: 'start-session',
      sessionId: 'sess-root-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'root-force-seed',
    });

    const won = rootWeaverReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = rootWeaverReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = rootWeaverReducer(started, { type: 'persist-succeeded', xp: 45, coins: 12 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(45);
    expect(saved.persistedCoins).toBe(12);

    const failed = rootWeaverReducer(started, {
      type: 'persist-failed',
      xp: 45,
      error: 'disk full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk full');

    const lost = rootWeaverReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.15);
  });

  it('generates valid adaptive rounds even when seenIds marks a tier pool as seen', () => {
    const tier2Ids = ROOT_BANK.filter((item) => item.tier === 2).map((item) => item.id);
    const round = generateAdaptiveRootRound('recycled-root-seed', 0, 2, tier2Ids, []);
    expect(round.item.tier).toBe(2);
    expect(round.choices[round.correctIndex]).toBe(round.item.answer);
  });
});
