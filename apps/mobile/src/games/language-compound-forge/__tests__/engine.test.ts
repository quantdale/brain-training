import { afterEach, describe, expect, it } from '@jest/globals';
import { clearSeenIds, getSeenIds } from '@/sdk';
import { packVersion } from '@/sdk/version-pack';

import {
  COMPOUND_ADAPTIVE_LEVELS,
  COMPOUND_ADAPTIVE_START_LEVEL,
  COMPOUND_BANK,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_COMPOUNDS,
  computeSessionSummary,
  createInitialWordForgeState,
  createWordForgeStaircase,
  difficultyConfigFor,
  generateAdaptiveWordForgeRound,
  generateWordForgeSession,
  getWordForgeAdaptiveLevel,
  markWordForgeItemsSeen,
  stepWordForgeAdaptiveStaircase,
  wordForgeReducer,
  type CompoundTier,
} from '../engine';
import { versionToNumber } from '../versions';

const SINGLE_UPPERCASE_WORD = /^[A-Z]+$/;

describe('Word Forge content bank quality invariants', () => {
  it('ships at least 100 unique curated compound-bridge puzzles across all 4 tiers', () => {
    expect(COMPOUND_BANK.length).toBeGreaterThanOrEqual(100);
    expect(COMPOUND_BANK.length).toBe(104);

    const tiers: readonly CompoundTier[] = [1, 2, 3, 4];
    for (const tier of tiers) {
      const items = COMPOUND_BANK.filter((item) => item.tier === tier);
      expect(items.length).toBe(26);
    }
  });

  it('has unique IDs and unique linking answer words across the bank and tutorial', () => {
    const ids = new Set<string>();
    const answers = new Set<string>();

    for (const item of [...COMPOUND_BANK, ...TUTORIAL_COMPOUNDS]) {
      expect(item.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(item.id)).toBe(false);
      ids.add(item.id);

      expect(SINGLE_UPPERCASE_WORD.test(item.answer)).toBe(true);
      expect(answers.has(item.answer)).toBe(false);
      answers.add(item.answer);
    }
  });

  it('enforces 3 distinct single-word clues, 4 unique uppercase options, and 3 matching examples per item', () => {
    for (const item of [...COMPOUND_BANK, ...TUTORIAL_COMPOUNDS]) {
      expect(item.clues).toHaveLength(3);
      expect(item.distractors).toHaveLength(3);
      expect(item.examples).toHaveLength(3);

      const clueSet = new Set<string>();
      for (const clue of item.clues) {
        expect(SINGLE_UPPERCASE_WORD.test(clue)).toBe(true);
        expect(clueSet.has(clue)).toBe(false);
        clueSet.add(clue);
      }

      const options = [item.answer, ...item.distractors];
      const optionSet = new Set<string>();
      for (const option of options) {
        expect(SINGLE_UPPERCASE_WORD.test(option)).toBe(true);
        expect(optionSet.has(option)).toBe(false);
        expect(clueSet.has(option)).toBe(false);
        optionSet.add(option);
      }
      expect(optionSet.size).toBe(4);

      for (let i = 0; i < 3; i += 1) {
        const exampleLower = item.examples[i].trim().toLowerCase();
        expect(exampleLower.length).toBeGreaterThan(0);
        expect(exampleLower).toContain(item.clues[i].toLowerCase());
        expect(exampleLower).toContain(item.answer.toLowerCase());
      }
    }
  });
});

describe('Word Forge versions & difficulty configs', () => {
  it('exports canonical versions and delegates versionToNumber to packVersion', () => {
    expect(GAME_ID).toBe('language-compound-forge');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(CONTENT_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber(SCORING_VERSION)).toBe(packVersion(SCORING_VERSION));
    expect(versionToNumber('2.3.4')).toBe(packVersion('2.3.4'));
    expect(versionToNumber(null)).toBe(0);
  });

  it('handles all 5 DifficultyLevels with exact planned round counts and limits', () => {
    expect(difficultyConfigFor('easy')).toMatchObject({
      level: 'easy',
      rounds: 8,
      roundLimitMs: 16_000,
      tiers: [1],
    });
    expect(difficultyConfigFor('normal')).toMatchObject({
      level: 'normal',
      rounds: 10,
      roundLimitMs: 13_600,
      tiers: [1, 2],
    });
    expect(difficultyConfigFor('hard')).toMatchObject({
      level: 'hard',
      rounds: 12,
      roundLimitMs: 11_400,
      tiers: [2, 3],
    });
    expect(difficultyConfigFor('expert')).toMatchObject({
      level: 'expert',
      rounds: 12,
      roundLimitMs: 9_500,
      tiers: [3, 4],
    });
    expect(difficultyConfigFor('adaptive')).toMatchObject({
      level: 'adaptive',
      rounds: 10,
      roundLimitMs: 13_600,
      tiers: [1, 2, 3, 4],
    });
  });
});

describe('Word Forge determinism & seen-item LRU deduplication', () => {
  afterEach(() => {
    clearSeenIds(GAME_ID);
  });

  it('generates identical sessions and choice shuffles for identical seed, difficulty, and seenIds', () => {
    const a = generateWordForgeSession('forge-seed-1', 'normal', []);
    const b = generateWordForgeSession('forge-seed-1', 'normal', []);

    expect(a.rounds).toHaveLength(10);
    expect(a.rounds.map((r) => r.item.id)).toEqual(b.rounds.map((r) => r.item.id));
    expect(a.rounds.map((r) => r.choices)).toEqual(b.rounds.map((r) => r.choices));
    expect(a.rounds.map((r) => r.correctIndex)).toEqual(b.rounds.map((r) => r.correctIndex));

    for (const round of a.rounds) {
      expect(round.choices[round.correctIndex]).toBe(round.item.answer);
      expect(new Set(round.choices).size).toBe(4);
    }
  });

  it('exhausts unseen items before recycling seen IDs via LRU helpers', () => {
    const first = generateWordForgeSession('lru-forge-seed', 'easy', []);
    const firstIds = first.rounds.map((r) => r.item.id);
    expect(new Set(firstIds).size).toBe(8);

    markWordForgeItemsSeen(firstIds);
    expect(getSeenIds(GAME_ID)).toEqual(firstIds);

    // Tier 1 has 26 items and 8 are marked seen -> next 8 must all be unseen.
    const second = generateWordForgeSession('lru-forge-seed', 'easy');
    const secondIds = second.rounds.map((r) => r.item.id);
    const overlap = secondIds.filter((id) => firstIds.includes(id));
    expect(overlap).toEqual([]);

    markWordForgeItemsSeen(secondIds);
    const third = generateWordForgeSession('lru-forge-seed', 'easy');
    const thirdIds = third.rounds.map((r) => r.item.id);
    const combinedPrevious = new Set([...firstIds, ...secondIds]);
    expect(thirdIds.filter((id) => combinedPrevious.has(id))).toEqual([]);
  });
});

describe('Word Forge 7-level 2-up/1-down adaptive staircase & reducer lifecycle', () => {
  it('defines all 7 discrete adaptive levels (0..6, start 2) with shrinking roundLimitMs and monotonic challengeRating', () => {
    expect(COMPOUND_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(COMPOUND_ADAPTIVE_START_LEVEL).toBe(2);

    expect(getWordForgeAdaptiveLevel(0)).toMatchObject({
      level: 0,
      tiers: [1],
      roundLimitMs: 16_000,
      challengeRating: 0.22,
    });
    expect(getWordForgeAdaptiveLevel(1)).toMatchObject({
      level: 1,
      tiers: [1, 2],
      roundLimitMs: 14_800,
      challengeRating: 0.34,
    });
    expect(getWordForgeAdaptiveLevel(2)).toMatchObject({
      level: 2,
      tiers: [2],
      roundLimitMs: 13_600,
      challengeRating: 0.46,
    });
    expect(getWordForgeAdaptiveLevel(3)).toMatchObject({
      level: 3,
      tiers: [2, 3],
      roundLimitMs: 12_500,
      challengeRating: 0.58,
    });
    expect(getWordForgeAdaptiveLevel(4)).toMatchObject({
      level: 4,
      tiers: [3],
      roundLimitMs: 11_400,
      challengeRating: 0.7,
    });
    expect(getWordForgeAdaptiveLevel(5)).toMatchObject({
      level: 5,
      tiers: [3, 4],
      roundLimitMs: 10_400,
      challengeRating: 0.82,
    });
    expect(getWordForgeAdaptiveLevel(6)).toMatchObject({
      level: 6,
      tiers: [4],
      roundLimitMs: 9_500,
      challengeRating: 0.94,
    });

    for (let i = 1; i < COMPOUND_ADAPTIVE_LEVELS.length; i += 1) {
      expect(COMPOUND_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        COMPOUND_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
      expect(COMPOUND_ADAPTIVE_LEVELS[i].roundLimitMs).toBeLessThan(
        COMPOUND_ADAPTIVE_LEVELS[i - 1].roundLimitMs,
      );
    }
  });

  it('climbs +1 on 2 consecutive corrects and drops -1 immediately on a miss, clamped to [0, 6]', () => {
    let sc = createWordForgeStaircase(2);
    expect(sc.level).toBe(2);

    // 2 consecutive correct -> 3.
    sc = stepWordForgeAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepWordForgeAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    // Climb all the way to 6 and verify ceiling clamp.
    for (let i = 0; i < 8; i += 1) {
      sc = stepWordForgeAdaptiveStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    // Single miss drops immediately.
    sc = stepWordForgeAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(5);

    // Repeated misses clamp at 0.
    for (let i = 0; i < 8; i += 1) {
      sc = stepWordForgeAdaptiveStaircase(sc, false);
    }
    expect(sc.level).toBe(0);
  });

  it('runs a full adaptive climb tracking meanCorrectRtMs, maxStreak, and normalized accuracy', () => {
    let state = createInitialWordForgeState();
    state = wordForgeReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = wordForgeReducer(state, {
      type: 'start-session',
      sessionId: 'sess-forge-adaptive-climb',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'forge-adaptive-climb',
      seenIds: [],
    });

    expect(state.phase).toBe('playing');
    expect(state.staircase.level).toBe(2);
    expect(state.rounds[0]?.item.tier).toBe(2);

    let nowMs = 0;
    for (let i = 0; i < state.config.rounds; i += 1) {
      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();
      const stepCfg = getWordForgeAdaptiveLevel(state.staircase.level);
      expect(stepCfg.tiers).toContain(round.item.tier);
      expect(round.roundLimitMs).toBe(stepCfg.roundLimitMs);

      nowMs += 1_800;
      state = wordForgeReducer(state, {
        type: 'answer',
        choiceIndex: round.correctIndex,
        nowMs,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.examples).toEqual(round.item.examples);

      nowMs += 900;
      state = wordForgeReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    // 10 consecutive corrects from level 2 -> climbs +5, clamped at level 6.
    expect(state.staircase.level).toBe(6);
    expect(state.config.challengeRating).toBeGreaterThan(0.75);
    expect(state.config.challengeRating).toBeLessThanOrEqual(0.94);
    expect(new Set(state.usedItemIds).size).toBe(state.config.rounds);
    expect(state.stats.correctCount).toBe(10);
    expect(state.stats.maxStreak).toBe(10);
    expect(state.stats.meanCorrectRtMs).toBe(1_800);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(1);
    expect(summary.meanCorrectRtMs).toBe(1_800);
    expect(summary.normalizedResult).toBeGreaterThan(0.9);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });

  it('tracks meanCorrectRtMs strictly from correct answers and handles pause/resume/timeout', () => {
    let state = createInitialWordForgeState();
    state = wordForgeReducer(state, {
      type: 'start-session',
      sessionId: 'sess-forge-pause',
      startedAtMs: 5_000,
      nowMs: 100,
      seed: 'forge-pause-seed',
      seenIds: [],
    });

    const round0 = state.rounds[0];
    const limit0 = round0.roundLimitMs;

    state = wordForgeReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.roundRemainingMs).toBe(limit0 - 1_000);

    state = wordForgeReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(limit0 - 1_500);

    // Ticks while paused are no-ops.
    expect(wordForgeReducer(state, { type: 'tick', nowMs: 9_999 })).toBe(state);

    state = wordForgeReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(10_000 + (limit0 - 1_500));

    // Answer round 0 correctly (active elapsed = 1_500 + 500 = 2_000ms).
    state = wordForgeReducer(state, {
      type: 'answer',
      choiceIndex: round0.correctIndex,
      nowMs: 10_500,
    });
    expect(state.stats.meanCorrectRtMs).toBe(2_000);
    expect(state.stats.maxStreak).toBe(1);

    // Advance to round 1 and answer wrong -> meanCorrectRtMs stays 2_000, streak resets.
    state = wordForgeReducer(state, { type: 'advance-round', nowMs: 11_400 });
    const round1 = state.rounds[1];
    state = wordForgeReducer(state, {
      type: 'answer',
      choiceIndex: (round1.correctIndex + 1) % 4,
      nowMs: 15_400,
    });
    expect(state.stats.wrongCount).toBe(1);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.maxStreak).toBe(1);
    expect(state.stats.meanCorrectRtMs).toBe(2_000);

    // Advance to round 2 and time out.
    state = wordForgeReducer(state, { type: 'advance-round', nowMs: 16_800 });
    state = wordForgeReducer(state, { type: 'round-timeout', nowMs: state.roundDeadlineMs });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
  });

  it('supports force-complete win/lose and persist lifecycle transitions', () => {
    let state = createInitialWordForgeState();
    state = wordForgeReducer(state, {
      type: 'start-session',
      sessionId: 'sess-forge-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'forge-force-seed',
    });

    const won = wordForgeReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = wordForgeReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = wordForgeReducer(started, { type: 'persist-succeeded', xp: 48, coins: 14 });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(48);
    expect(saved.persistedCoins).toBe(14);

    const failed = wordForgeReducer(started, {
      type: 'persist-failed',
      xp: 48,
      error: 'disk full',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk full');

    const lost = wordForgeReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.15);
  });

  it('recycles gracefully when all items in a tier pool are marked seen', () => {
    const tier2Ids = COMPOUND_BANK.filter((item) => item.tier === 2).map((item) => item.id);
    const round = generateAdaptiveWordForgeRound('recycled-forge-seed', 0, 2, tier2Ids, []);
    expect(round.item.tier).toBe(2);
    expect(round.choices[round.correctIndex]).toBe(round.item.answer);
  });
});
