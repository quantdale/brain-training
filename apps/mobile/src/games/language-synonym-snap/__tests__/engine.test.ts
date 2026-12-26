import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';

import {
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  SYNONYM_ADAPTIVE_LEVELS,
  SYNONYM_ADAPTIVE_START_LEVEL,
  TUTORIAL_WORDS,
  WORD_BANK,
  computeSessionSummary,
  createInitialWordKinState,
  createSynonymStaircase,
  difficultyConfigFor,
  generateAdaptiveWordRound,
  generateWordKinSession,
  getSynonymAdaptiveLevel,
  markWordKinItemsSeen,
  stepSynonymAdaptiveStaircase,
  wordKinReducer,
  type WordTier,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Word Kin content quality invariants', () => {
  it('ships at least 120 unique, vetted English word items', () => {
    expect(WORD_BANK.length).toBeGreaterThanOrEqual(120);
  });

  it('has unique IDs and unique (word, mode) pairs across the entire bank', () => {
    const ids = new Set<string>();
    const wordModePairs = new Set<string>();

    for (const item of WORD_BANK) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      const pairKey = `${item.word.trim().toLowerCase()}::${item.mode}`;
      expect(wordModePairs.has(pairKey)).toBe(false);
      wordModePairs.add(pairKey);
    }
  });

  it('ensures every item has distinct, non-empty answer + 3 distractors that never equal word', () => {
    for (const item of [...WORD_BANK, ...TUTORIAL_WORDS]) {
      const normalizedWord = item.word.trim().toLowerCase();
      expect(normalizedWord.length).toBeGreaterThan(0);
      expect(item.note.trim().length).toBeGreaterThan(0);
      expect(item.distractors).toHaveLength(3);

      const allChoices = [item.answer, ...item.distractors];
      const seen = new Set<string>();
      for (const choice of allChoices) {
        const normalized = choice.trim().toLowerCase();
        expect(normalized.length).toBeGreaterThan(0);
        expect(normalized).not.toBe(normalizedWord);
        expect(seen.has(normalized)).toBe(false);
        seen.add(normalized);
      }
    }
  });

  it('contains at least 30 items per tier (1..4) with both synonym and antonym modes in every tier', () => {
    const tiers: readonly WordTier[] = [1, 2, 3, 4];
    for (const tier of tiers) {
      const items = WORD_BANK.filter((item) => item.tier === tier);
      const synonyms = items.filter((item) => item.mode === 'synonym');
      const antonyms = items.filter((item) => item.mode === 'antonym');
      expect(items.length).toBeGreaterThanOrEqual(30);
      expect(synonyms.length).toBeGreaterThan(0);
      expect(antonyms.length).toBeGreaterThan(0);
    }

    const totalSynonyms = WORD_BANK.filter((i) => i.mode === 'synonym').length;
    const totalAntonyms = WORD_BANK.filter((i) => i.mode === 'antonym').length;
    expect(totalSynonyms).toBeGreaterThan(totalAntonyms);
    expect(totalAntonyms).toBeGreaterThanOrEqual(Math.floor(WORD_BANK.length * 0.35));
  });
});

describe('Word Kin versions & difficulty configs', () => {
  it('exports canonical versions and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('language-synonym-snap');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(CONTENT_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber(SCORING_VERSION)).toBeGreaterThan(0);
  });

  it('maps all five DifficultyLevels with exact planned round counts', () => {
    expect(difficultyConfigFor('easy').rounds).toBe(12);
    expect(difficultyConfigFor('normal').rounds).toBe(14);
    expect(difficultyConfigFor('hard').rounds).toBe(16);
    expect(difficultyConfigFor('expert').rounds).toBe(18);
    expect(difficultyConfigFor('adaptive').rounds).toBe(14);
  });
});

describe('Word Kin deterministic generation & seen-item LRU', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions and shuffled choices for identical seed, level, and seenIds', () => {
    const a = generateWordKinSession('pagoda-seed-1', 'normal', []);
    const b = generateWordKinSession('pagoda-seed-1', 'normal', []);

    expect(a.rounds).toHaveLength(14);
    expect(a.rounds.map((r) => r.item.id)).toEqual(b.rounds.map((r) => r.item.id));
    expect(a.rounds.map((r) => r.choices)).toEqual(b.rounds.map((r) => r.choices));
    expect(a.rounds.map((r) => r.correctIndex)).toEqual(b.rounds.map((r) => r.correctIndex));

    // All choices are valid and correctIndex always points to item.answer.
    for (const round of a.rounds) {
      expect(round.choices[round.correctIndex]).toBe(round.item.answer);
    }
  });

  it('prioritizes unseen words before recycling previously seen IDs', () => {
    const first = generateWordKinSession('lru-seed', 'easy', []);
    const firstIds = first.rounds.map((r) => r.item.id);
    expect(new Set(firstIds).size).toBe(12);

    markWordKinItemsSeen(firstIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstIds);

    // Tier 1 has 30 items and 12 are marked seen -> next 12 must all be unseen!
    const second = generateWordKinSession('lru-seed', 'easy');
    const secondIds = second.rounds.map((r) => r.item.id);
    const overlap = secondIds.filter((id) => firstIds.includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('Word Kin 6-level 3-up/1-down adaptive staircase & reducer', () => {
  it('defines the 6 discrete adaptive staircase levels (0..5) with monotonic challengeRating', () => {
    expect(SYNONYM_ADAPTIVE_LEVELS).toHaveLength(6);
    expect(SYNONYM_ADAPTIVE_START_LEVEL).toBe(2);
    expect(getSynonymAdaptiveLevel(0)).toMatchObject({
      tiers: [1],
      roundTimeMs: 7_000,
      challengeRating: 0.16,
    });
    expect(getSynonymAdaptiveLevel(2)).toMatchObject({
      tiers: [2],
      roundTimeMs: 5_600,
      challengeRating: 0.5,
    });
    expect(getSynonymAdaptiveLevel(5)).toMatchObject({
      tiers: [4],
      roundTimeMs: 4_200,
      challengeRating: 1.0,
    });

    for (let i = 1; i < SYNONYM_ADAPTIVE_LEVELS.length; i += 1) {
      expect(SYNONYM_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        SYNONYM_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
      expect(SYNONYM_ADAPTIVE_LEVELS[i].roundTimeMs).toBeLessThan(
        SYNONYM_ADAPTIVE_LEVELS[i - 1].roundTimeMs,
      );
    }
  });

  it('climbs +1 after 3 consecutive correct answers and drops -1 immediately on a miss', () => {
    let sc = createSynonymStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepSynonymAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepSynonymAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepSynonymAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss drops immediately back to 2.
    sc = stepSynonymAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);
    sc = stepSynonymAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(1);
    sc = stepSynonymAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
    // Clamped at 0.
    sc = stepSynonymAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
  });

  it('draws adaptive rounds from live staircase tiers without repeating words in a session', () => {
    let state = createInitialWordKinState();
    state = wordKinReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = wordKinReducer(state, {
      type: 'start-session',
      sessionId: 'sess-adaptive-1',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'adaptive-climb',
      seenIds: [],
    });

    expect(state.phase).toBe('playing');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.item.tier).toBe(2);

    let nowMs = 0;
    for (let i = 0; i < state.config.rounds; i += 1) {
      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      const expectedTiers = getSynonymAdaptiveLevel(state.staircase.level).tiers;
      expect(expectedTiers).toContain(round.item.tier);

      nowMs += 950;
      state = wordKinReducer(state, {
        type: 'answer',
        choiceIndex: round.correctIndex,
        nowMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.note).toBe(round.item.note);

      nowMs += 650;
      state = wordKinReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.staircase.level).toBe(5);
    expect(state.config.challengeRating).toBeGreaterThan(0.8);
    expect(new Set(state.usedWordIds).size).toBe(state.config.rounds);
    expect(state.stats.correctCount).toBe(state.config.rounds);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(1);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
  });

  it('freezes remaining time across pause/resume and handles timeouts cleanly', () => {
    let state = createInitialWordKinState();
    state = wordKinReducer(state, {
      type: 'start-session',
      sessionId: 'sess-pause',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'pause-seed',
      seenIds: [],
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = wordKinReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.roundRemainingMs).toBe(initialLimit - 1_000);

    state = wordKinReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

    // Ticks while paused are ignored.
    const pausedTick = wordKinReducer(state, { type: 'tick', nowMs: 9_999 });
    expect(pausedTick).toBe(state);

    state = wordKinReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(10_000 + (initialLimit - 1_500));

    state = wordKinReducer(state, { type: 'round-timeout', nowMs: state.roundDeadlineMs });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
  });

  it('supports force-complete win/lose and persist lifecycle states', () => {
    let state = createInitialWordKinState();
    state = wordKinReducer(state, {
      type: 'start-session',
      sessionId: 'sess-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'force-seed',
    });

    const won = wordKinReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = wordKinReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = wordKinReducer(started, { type: 'persist-succeeded', xp: 45, coins: 12 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(45);
    expect(saved.persistedCoins).toBe(12);

    const failed = wordKinReducer(started, {
      type: 'persist-failed',
      xp: 45,
      error: 'disk full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk full');

    const lost = wordKinReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.15);
  });

  it('generates valid adaptive rounds even when seenIds marks a tier pool as seen', () => {
    const tier2Ids = WORD_BANK.filter((item) => item.tier === 2).map((item) => item.id);
    const round = generateAdaptiveWordRound('recycled-seed', 0, 2, tier2Ids, []);
    expect(round.item.tier).toBe(2);
    expect(round.choices[round.correctIndex]).toBe(round.item.answer);
  });
});
