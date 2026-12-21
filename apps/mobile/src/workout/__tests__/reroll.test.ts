import { describe, expect, it } from '@jest/globals';
import type { GameDefinition } from '@/sdk';
import { WORKOUT_ENGINE_VERSION } from '../metadata';
import {
  canAffordReroll,
  canShuffleWorkout,
  MAX_REROLLS_PER_DAY,
  nextWorkoutAfterReroll,
  REROLL_COST_COINS,
  REROLL_FIRST_FREE,
  rerollCost,
  rerollSeedKey,
  selectWeightedRerollWorkout,
  shuffleCost,
  WORKOUT_SHUFFLE_FREE,
} from '../reroll';
import type { DomainRating } from '../personalize';
import { buildWorkoutV3Context, selectWeightedDailyWorkout } from '../v3';
import { MAX_OVERLAP_WITH_YESTERDAY } from '../today';

const CATEGORIES: GameDefinition['primaryCategory'][] = [
  'Memory',
  'Attention',
  'Speed',
  'Math',
  'Language',
  'Logic & Problem Solving',
  'Flexibility',
  'Spatial',
];

function makeGames(count: number): GameDefinition[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `game-${i}`,
    name: `Game ${i}`,
    primaryCategory: CATEGORIES[i % CATEGORIES.length],
    sdkVersion: '0.1.0',
    gameVersion: '1.0.0',
    generatorVersion: null,
    contentVersion: null,
    hasTutorial: false,
  }));
}

const RATINGS: DomainRating[] = CATEGORIES.map((domain) => ({
  domain,
  rating: 1000,
  sessions: 1,
  updatedAt: 1_700_000_000_000,
}));

function ids(games: readonly GameDefinition[]): string[] {
  return games.map((game) => game.id);
}

describe('reroll constants', () => {
  it('pins free daily shuffle and legacy reroll economics constants', () => {
    expect(REROLL_FIRST_FREE).toBe(true);
    expect(WORKOUT_SHUFFLE_FREE).toBe(true);
    expect(REROLL_COST_COINS).toBe(25);
    expect(MAX_REROLLS_PER_DAY).toBe(5);
  });
});

describe('free daily shuffle helpers', () => {
  it('always costs 0 coins for every shuffle attempt', () => {
    expect(shuffleCost(0)).toBe(0);
    expect(shuffleCost(1)).toBe(0);
    expect(shuffleCost(4)).toBe(0);
  });

  it('allows shuffles up to MAX_REROLLS_PER_DAY regardless of coin balance', () => {
    expect(canShuffleWorkout(0)).toBe(true);
    expect(canShuffleWorkout(4)).toBe(true);
    expect(canShuffleWorkout(MAX_REROLLS_PER_DAY)).toBe(false);
    expect(canShuffleWorkout(MAX_REROLLS_PER_DAY + 1)).toBe(false);
  });

  it('formats deterministic V4 reroll salt keys', () => {
    expect(rerollSeedKey('2026-08-16', 1)).toBe('2026-08-16#reroll-1');
    expect(rerollSeedKey('2026-08-16', 3)).toBe('2026-08-16#reroll-3');
  });
});

describe('legacy rerollCost / canAffordReroll', () => {
  it('is free when no reroll has been used yet (first-free)', () => {
    expect(rerollCost(0)).toBe(0);
  });

  it('charges escalating coins from the second reroll on', () => {
    expect(rerollCost(1)).toBe(25);
    expect(rerollCost(2)).toBe(50);
    expect(rerollCost(3)).toBe(75);
    expect(rerollCost(4)).toBe(100);
  });

  it('treats negative attemptsUsed as no rerolls used (free)', () => {
    expect(rerollCost(-1)).toBe(0);
  });

  it('declines when the daily reroll cap is exhausted', () => {
    expect(canAffordReroll(10_000, MAX_REROLLS_PER_DAY)).toBe(false);
    expect(canAffordReroll(10_000, MAX_REROLLS_PER_DAY + 1)).toBe(false);
  });

  it('allows the free first reroll with a zero balance', () => {
    expect(canAffordReroll(0, 0)).toBe(true);
  });

  it('requires the exact coin cost for legacy paid rerolls', () => {
    expect(canAffordReroll(24, 1)).toBe(false);
    expect(canAffordReroll(25, 1)).toBe(true);
    expect(canAffordReroll(49, 2)).toBe(false);
    expect(canAffordReroll(50, 2)).toBe(true);
  });
});

describe('V4 selectWeightedRerollWorkout & nextWorkoutAfterReroll', () => {
  const games = makeGames(16);
  const recent = ['game-2', 'game-5'];

  it('runs Engine V4 with deterministic reroll salt and aligned reasons', () => {
    const ctx = buildWorkoutV3Context({
      ratings: [
        { domain: 'Memory', rating: 810, sessions: 8, updatedAt: 1_700_000_000_000 },
        { domain: 'Spatial', rating: 840, sessions: 8, updatedAt: 1_700_000_000_000 },
      ],
      nowMs: 1_700_000_000_000,
    });
    const result = selectWeightedRerollWorkout({
      games,
      date: '2026-08-16',
      attemptsUsed: 0,
      context: ctx,
      previousGames: [],
    });
    expect(result.seedKey).toBe('2026-08-16#reroll-1');
    expect(result.engineVersion).toBe(WORKOUT_ENGINE_VERSION);
    expect(result.games).toHaveLength(4);
    expect(result.reasons.map((r) => r.gameId)).toEqual(ids(result.games));
    // Weak domains stay prioritized inside V4 shuffle (no V1/V2 downgrade).
    const domains = new Set(result.games.map((g) => g.primaryCategory));
    expect(domains.has('Memory')).toBe(true);
    expect(domains.has('Spatial')).toBe(true);
  });

  it('matches selectWeightedDailyWorkout for the same reroll salt key', () => {
    const ctx = buildWorkoutV3Context({ ratings: RATINGS });
    const next = nextWorkoutAfterReroll(games, '2026-08-16', RATINGS, recent, 1);
    const expected = selectWeightedDailyWorkout({
      games,
      date: '2026-08-16#reroll-2',
      context: ctx,
      attempt: 2,
      previousGames: [],
    }).games;
    expect(ids(next)).toEqual(ids(expected));
  });

  it('is deterministic: same inputs always yield the same selection', () => {
    const a = nextWorkoutAfterReroll(games, '2026-08-16', RATINGS, recent, 0);
    const b = nextWorkoutAfterReroll(games, '2026-08-16', RATINGS, recent, 0);
    expect(ids(a)).toEqual(ids(b));
  });

  it('produces a distinct selection from the prior attempt and honors yesterday avoidance', () => {
    const yesterday = games.slice(0, 4);
    const yesterdayIds = new Set(ids(yesterday));
    const current = nextWorkoutAfterReroll(games, '2026-08-16', RATINGS, recent, 0, [], {
      previousGames: yesterday,
    });
    const next = nextWorkoutAfterReroll(games, '2026-08-16', RATINGS, recent, 1, [], {
      previousGames: yesterday,
    });
    expect(ids(next)).not.toEqual(ids(current));
    const overlap = next.filter((g) => yesterdayIds.has(g.id)).length;
    expect(overlap).toBeLessThanOrEqual(MAX_OVERLAP_WITH_YESTERDAY);
  });

  it('supports default previousGames, explicit context override, and explicit nowMs in reroll helpers', () => {
    const ctx = buildWorkoutV3Context({ ratings: RATINGS, nowMs: 1_700_000_000_000 });
    const direct = selectWeightedRerollWorkout({
      games,
      date: '2026-08-16',
      attemptsUsed: 0,
      context: ctx,
      length: 'short',
    });
    expect(direct.games).toHaveLength(2);

    const withContext = nextWorkoutAfterReroll(games, '2026-08-16', RATINGS, recent, 0, [], {
      context: ctx,
      length: 'short',
    });
    expect(ids(withContext)).toEqual(ids(direct.games));

    const withNowMs = nextWorkoutAfterReroll(games, '2026-08-16', RATINGS, recent, 0, [], {
      nowMs: 1_700_000_000_000,
    });
    expect(withNowMs).toHaveLength(4);
  });
});
