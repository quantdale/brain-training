import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';

import {
  AFFIX_ADAPTIVE_LEVELS,
  AFFIX_ADAPTIVE_START_LEVEL,
  AFFIX_BANK,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_AFFIX_ITEMS,
  affixShiftReducer,
  computeSessionSummary,
  createAffixStaircase,
  createInitialAffixShiftState,
  difficultyConfigFor,
  generateAdaptiveAffixRound,
  generateAffixShiftSession,
  getAffixAdaptiveLevel,
  markAffixShiftItemsSeen,
  stepAffixAdaptiveStaircase,
  type AffixTier,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Affix Shift content bank integrity', () => {
  it('ships at least 100 unique curated morphological affix items (104 total, 26 per tier)', () => {
    expect(AFFIX_BANK.length).toBeGreaterThanOrEqual(100);
    expect(AFFIX_BANK).toHaveLength(104);

    const tiers: readonly AffixTier[] = [1, 2, 3, 4];
    for (const tier of tiers) {
      const items = AFFIX_BANK.filter((item) => item.tier === tier);
      expect(items).toHaveLength(26);
    }
  });

  it('has unique IDs, unique formedWords, and both prefix and suffix kinds represented', () => {
    const ids = new Set<string>();
    const formedWords = new Set<string>();
    let prefixCount = 0;
    let suffixCount = 0;

    for (const item of AFFIX_BANK) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      const normalizedWord = item.formedWord.trim().toLowerCase();
      expect(normalizedWord.length).toBeGreaterThan(0);
      expect(formedWords.has(normalizedWord)).toBe(false);
      formedWords.add(normalizedWord);

      if (item.kind === 'prefix') {
        prefixCount += 1;
      } else {
        suffixCount += 1;
      }
    }

    expect(prefixCount).toBe(52);
    expect(suffixCount).toBe(52);
  });

  it('guarantees strictly 4 unique affix options and valid morphology on every bank and tutorial item', () => {
    for (const item of [...AFFIX_BANK, ...TUTORIAL_AFFIX_ITEMS]) {
      expect(item.baseWord.trim().length).toBeGreaterThan(0);
      expect(item.baseWord).toBe(item.baseWord.toUpperCase());
      expect(item.goal.trim().length).toBeGreaterThan(0);
      expect(item.formedWord.trim().length).toBeGreaterThan(0);
      expect(item.kind === 'prefix' || item.kind === 'suffix').toBe(true);
      expect(item.distractors).toHaveLength(3);

      const options = [item.answer, ...item.distractors];
      const unique = new Set<string>();
      for (const option of options) {
        const normalized = option.trim().toLowerCase();
        expect(normalized.length).toBeGreaterThan(1);
        if (item.kind === 'prefix') {
          expect(normalized.endsWith('-')).toBe(true);
        } else {
          expect(normalized.startsWith('-')).toBe(true);
        }
        expect(unique.has(normalized)).toBe(false);
        unique.add(normalized);
      }
      expect(unique.size).toBe(4);
    }
  });
});

describe('Affix Shift versions & difficulty configs', () => {
  it('exports canonical versions and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('language-prefix-sense');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(CONTENT_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber(SCORING_VERSION)).toBeGreaterThan(0);
  });

  it('maps all five DifficultyLevels with exact planned round counts and tiers', () => {
    expect(difficultyConfigFor('easy')).toMatchObject({
      level: 'easy',
      rounds: 8,
      tiers: [1],
    });
    expect(difficultyConfigFor('normal')).toMatchObject({
      level: 'normal',
      rounds: 10,
      tiers: [1, 2],
    });
    expect(difficultyConfigFor('hard')).toMatchObject({
      level: 'hard',
      rounds: 12,
      tiers: [2, 3],
    });
    expect(difficultyConfigFor('expert')).toMatchObject({
      level: 'expert',
      rounds: 12,
      tiers: [3, 4],
    });
    expect(difficultyConfigFor('adaptive')).toMatchObject({
      level: 'adaptive',
      rounds: 10,
      tiers: [1, 2, 3, 4],
    });
  });
});

describe('Affix Shift deterministic generation & seen-item LRU', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions and shuffled affix choices for identical seed, level, and seenIds', () => {
    const a = generateAffixShiftSession('observatory-seed-1', 'normal', []);
    const b = generateAffixShiftSession('observatory-seed-1', 'normal', []);

    expect(a.rounds).toHaveLength(10);
    expect(a.rounds.map((r) => r.item.id)).toEqual(b.rounds.map((r) => r.item.id));
    expect(a.rounds.map((r) => r.choices)).toEqual(b.rounds.map((r) => r.choices));
    expect(a.rounds.map((r) => r.correctIndex)).toEqual(b.rounds.map((r) => r.correctIndex));

    for (const round of a.rounds) {
      expect(round.choices[round.correctIndex]).toBe(round.item.answer);
      expect(new Set(round.choices).size).toBe(4);
    }
  });

  it('prioritizes unseen items before recycling previously seen IDs via LRU', () => {
    const first = generateAffixShiftSession('lru-affix-seed', 'easy', []);
    const firstIds = first.rounds.map((r) => r.item.id);
    expect(new Set(firstIds).size).toBe(8);

    markAffixShiftItemsSeen(firstIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstIds);

    // Tier 1 has 26 items and 8 are marked seen -> next 8 must all be unseen.
    const second = generateAffixShiftSession('lru-affix-seed', 'easy');
    const secondIds = second.rounds.map((r) => r.item.id);
    const overlap = secondIds.filter((id) => firstIds.includes(id));
    expect(overlap).toEqual([]);
  });
});

describe('Affix Shift 7-level 2-up/1-down adaptive staircase & reducer lifecycle', () => {
  it('defines all 7 discrete adaptive tiers (0..6) with shrinking roundLimitMs and rising challengeRating', () => {
    expect(AFFIX_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(AFFIX_ADAPTIVE_START_LEVEL).toBe(2);

    expect(getAffixAdaptiveLevel(0)).toMatchObject({
      level: 0,
      tiers: [1],
      roundLimitMs: 15_000,
      challengeRating: 0.22,
    });
    expect(getAffixAdaptiveLevel(1)).toMatchObject({
      level: 1,
      tiers: [1, 2],
      roundLimitMs: 14_000,
      challengeRating: 0.34,
    });
    expect(getAffixAdaptiveLevel(2)).toMatchObject({
      level: 2,
      tiers: [2],
      roundLimitMs: 13_000,
      challengeRating: 0.46,
    });
    expect(getAffixAdaptiveLevel(3)).toMatchObject({
      level: 3,
      tiers: [2, 3],
      roundLimitMs: 12_000,
      challengeRating: 0.58,
    });
    expect(getAffixAdaptiveLevel(4)).toMatchObject({
      level: 4,
      tiers: [3],
      roundLimitMs: 11_200,
      challengeRating: 0.7,
    });
    expect(getAffixAdaptiveLevel(5)).toMatchObject({
      level: 5,
      tiers: [3, 4],
      roundLimitMs: 10_300,
      challengeRating: 0.82,
    });
    expect(getAffixAdaptiveLevel(6)).toMatchObject({
      level: 6,
      tiers: [4],
      roundLimitMs: 9_500,
      challengeRating: 0.94,
    });

    for (let i = 1; i < AFFIX_ADAPTIVE_LEVELS.length; i += 1) {
      expect(AFFIX_ADAPTIVE_LEVELS[i].roundLimitMs).toBeLessThan(
        AFFIX_ADAPTIVE_LEVELS[i - 1].roundLimitMs,
      );
      expect(AFFIX_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        AFFIX_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
    }
  });

  it('climbs +1 after 2 consecutive correct answers and steps down -1 immediately on miss', () => {
    let sc = createAffixStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepAffixAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepAffixAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss drops immediately back to 2, then 1, then clamped at 0.
    sc = stepAffixAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);
    sc = stepAffixAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(1);
    sc = stepAffixAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);
    sc = stepAffixAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    // Climb all the way to max tier 6 and clamp.
    for (let i = 0; i < 14; i += 1) {
      sc = stepAffixAdaptiveStaircase(sc, true);
    }
    expect(sc.level).toBe(6);
  });

  it('tracks meanCorrectRtMs, maxStreak, accuracy, and live adaptive climb through a full session', () => {
    let state = createInitialAffixShiftState();
    state = affixShiftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = affixShiftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-affix-adaptive-1',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'adaptive-climb-seed',
      seenIds: [],
    });

    expect(state.phase).toBe('playing');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.item.tier).toBe(2);

    let nowMs = 0;
    for (let i = 0; i < state.config.rounds; i += 1) {
      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      const stepCfg = getAffixAdaptiveLevel(state.staircase.level);
      expect(stepCfg.tiers).toContain(round.item.tier);

      nowMs += 1_400;
      state = affixShiftReducer(state, {
        type: 'answer',
        choiceIndex: round.correctIndex,
        nowMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.formedWord).toBe(round.item.formedWord);

      nowMs += 850;
      state = affixShiftReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.staircase.level).toBe(6);
    expect(state.config.challengeRating).toBeGreaterThan(0.75);
    expect(new Set(state.usedItemIds).size).toBe(state.config.rounds);
    expect(state.stats.correctCount).toBe(10);
    expect(state.stats.maxStreak).toBe(10);
    expect(state.stats.meanCorrectRtMs).toBe(1_400);
    expect(state.stats.accuracy).toBe(1);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(1);
    expect(summary.meanCorrectRtMs).toBe(1_400);
    expect(summary.maxStreak).toBe(10);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
  });

  it('excludes wrong/timeout rounds from meanCorrectRtMs and preserves normalized [0, 1] accuracy', () => {
    let state = createInitialAffixShiftState();
    state = affixShiftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-affix-mixed',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'mixed-accuracy-seed',
    });

    // Round 0: correct in 1200ms.
    const r0 = state.rounds[0];
    state = affixShiftReducer(state, {
      type: 'answer',
      choiceIndex: r0.correctIndex,
      nowMs: 1_200,
    });
    expect(state.stats.meanCorrectRtMs).toBe(1_200);
    expect(state.stats.accuracy).toBe(1);
    expect(state.stats.maxStreak).toBe(1);

    state = affixShiftReducer(state, { type: 'advance-round', nowMs: 2_100 });

    // Round 1: wrong answer in 4000ms -> meanCorrectRtMs stays 1200, accuracy becomes 0.5.
    const r1 = state.rounds[1];
    state = affixShiftReducer(state, {
      type: 'answer',
      choiceIndex: (r1.correctIndex + 1) % 4,
      nowMs: 6_100,
    });
    expect(state.stats.meanCorrectRtMs).toBe(1_200);
    expect(state.stats.accuracy).toBe(0.5);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.maxStreak).toBe(1);
  });

  it('freezes remaining time across pause/resume and handles timeouts cleanly', () => {
    let state = createInitialAffixShiftState();
    state = affixShiftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-affix-pause',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'pause-seed',
    });

    const initialLimit = state.rounds[0].roundLimitMs;
    state = affixShiftReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.roundRemainingMs).toBe(initialLimit - 1_000);

    state = affixShiftReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 1_500);

    // Ticks while paused are ignored.
    const pausedTick = affixShiftReducer(state, { type: 'tick', nowMs: 9_999 });
    expect(pausedTick).toBe(state);

    state = affixShiftReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(10_000 + (initialLimit - 1_500));

    state = affixShiftReducer(state, { type: 'round-timeout', nowMs: state.roundDeadlineMs });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.stats.accuracy).toBe(0);
  });

  it('supports force-complete win/lose and persist lifecycle transitions', () => {
    let state = createInitialAffixShiftState();
    state = affixShiftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-affix-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'force-seed',
    });

    const won = affixShiftReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = affixShiftReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = affixShiftReducer(started, { type: 'persist-succeeded', xp: 45, coins: 12 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(45);
    expect(saved.persistedCoins).toBe(12);

    const failed = affixShiftReducer(started, {
      type: 'persist-failed',
      xp: 45,
      error: 'disk full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk full');

    const lost = affixShiftReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.15);
  });

  it('recycles cleanly when all items in an adaptive tier pool are already marked seen', () => {
    const tier2Ids = AFFIX_BANK.filter((item) => item.tier === 2).map((item) => item.id);
    const round = generateAdaptiveAffixRound('recycled-affix-seed', 0, 2, tier2Ids, []);
    expect(round.item.tier).toBe(2);
    expect(round.choices[round.correctIndex]).toBe(round.item.answer);
  });
});
