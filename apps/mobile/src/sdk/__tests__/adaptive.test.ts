import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { SQLiteAdapter } from '@/db/adapter';
import { createMigratedDb } from '@/db/__tests__/helpers';
import { SessionRepository } from '@/db/sessions';
import {
  ADAPTIVE_BASELINE,
  computeAdaptiveChallengeRating,
  createStaircaseState,
  readLastChallengeRating,
  stepStaircase,
} from '../index';

const NOW = 1_700_000_000_000;

describe('adaptive staircase helper', () => {
  it('implements 2-up/1-down continuous staircase clamped to [0, 1] without float drift', () => {
    let state = createStaircaseState(0.5, { rule: '2-up-1-down', stepUp: 0.1 });
    expect(state.level).toBe(0.5);
    expect(state.config.upThreshold).toBe(2);

    // 1st pass holds level and increments consecutivePasses
    state = stepStaircase(state, true);
    expect(state.level).toBe(0.5);
    expect(state.consecutivePasses).toBe(1);
    expect(state.trials).toBe(1);

    // 2nd consecutive pass steps up cleanly
    state = stepStaircase(state, true);
    expect(state.level).toBe(0.6);
    expect(state.consecutivePasses).toBe(0);
    expect(state.lastDirection).toBe('up');
    expect(state.reversals).toBe(0);

    // Single failure immediately steps down and records a reversal
    state = stepStaircase(state, false);
    expect(state.level).toBe(0.5);
    expect(state.consecutivePasses).toBe(0);
    expect(state.consecutiveFailures).toBe(1);
    expect(state.lastDirection).toBe('down');
    expect(state.reversals).toBe(1);

    // Passing once then failing resets streak and steps down again
    state = stepStaircase(state, true);
    expect(state.level).toBe(0.5);
    state = stepStaircase(state, false);
    expect(state.level).toBe(0.4);
    expect(state.reversals).toBe(1);

    // Stepping down repeatedly clamps cleanly at 0
    for (let i = 0; i < 10; i++) {
      state = stepStaircase(state, false);
    }
    expect(state.level).toBe(0);

    // Stepping up repeatedly clamps cleanly at 1
    for (let i = 0; i < 30; i++) {
      state = stepStaircase(state, true);
    }
    expect(state.level).toBe(1);
  });

  it('implements 3-up/1-down discrete staircase across [0, maxTier]', () => {
    let state = createStaircaseState(2, { rule: '3-up-1-down', maxTier: 5 });
    expect(state.level).toBe(2);
    expect(state.config.upThreshold).toBe(3);
    expect(state.config.discrete).toBe(true);
    expect(state.config.minLevel).toBe(0);
    expect(state.config.maxLevel).toBe(5);

    // Requires 3 consecutive passes to advance a tier
    state = stepStaircase(state, true);
    expect(state.level).toBe(2);
    state = stepStaircase(state, true);
    expect(state.level).toBe(2);
    state = stepStaircase(state, true);
    expect(state.level).toBe(3);
    expect(state.consecutivePasses).toBe(0);

    // 1 miss drops back to tier 2 and counts reversal
    state = stepStaircase(state, false);
    expect(state.level).toBe(2);
    expect(state.reversals).toBe(1);

    // Clamps at tier 5 on long win streak
    for (let i = 0; i < 20; i++) {
      state = stepStaircase(state, true);
    }
    expect(state.level).toBe(5);
    expect(Number.isInteger(state.level)).toBe(true);
  });

  it('clamps non-finite initial levels and keeps state immutable', () => {
    const init = createStaircaseState(Number.NaN, { maxTier: 4 });
    expect(init.level).toBe(2);

    const low = createStaircaseState(-5, { minLevel: 0, maxLevel: 1 });
    expect(low.level).toBe(0);

    const high = createStaircaseState(99, { maxTier: 3 });
    expect(high.level).toBe(3);

    const next = stepStaircase(init, false);
    expect(init.level).toBe(2);
    expect(init.trials).toBe(0);
    expect(next.level).toBe(1);
    expect(next.trials).toBe(1);
  });
});

describe('computeAdaptiveChallengeRating', () => {
  it('normalizes settled levels across [minLevel, maxLevel] into [0, 1]', () => {
    expect(computeAdaptiveChallengeRating(0, 0, 4)).toBe(0);
    expect(computeAdaptiveChallengeRating(2, 0, 4)).toBe(0.5);
    expect(computeAdaptiveChallengeRating(4, 0, 4)).toBe(1);
    expect(computeAdaptiveChallengeRating(3, 1, 5)).toBe(0.5);
    expect(computeAdaptiveChallengeRating(0.72)).toBeCloseTo(0.72, 10);
  });

  it('clamps out-of-range levels and falls back to ADAPTIVE_BASELINE for invalid inputs', () => {
    expect(computeAdaptiveChallengeRating(-2, 0, 4)).toBe(0);
    expect(computeAdaptiveChallengeRating(10, 0, 4)).toBe(1);
    expect(computeAdaptiveChallengeRating(Number.NaN, 0, 4)).toBe(
      ADAPTIVE_BASELINE.challengeRating,
    );
    expect(computeAdaptiveChallengeRating(2, 4, 4)).toBe(ADAPTIVE_BASELINE.challengeRating);
    expect(computeAdaptiveChallengeRating(2, 5, 1)).toBe(ADAPTIVE_BASELINE.challengeRating);
  });
});

describe('readLastChallengeRating', () => {
  let adapter: SQLiteAdapter;
  let sessions: SessionRepository;

  beforeEach(async () => {
    adapter = await createMigratedDb();
    sessions = new SessionRepository(adapter, () => NOW);
  });

  afterEach(async () => {
    await adapter.close();
  });

  it('returns null when no sessions exist or db handle is missing', async () => {
    expect(await readLastChallengeRating(null, 'memory')).toBeNull();
    expect(await readLastChallengeRating(undefined, 'memory')).toBeNull();
    expect(await readLastChallengeRating({ sessions }, '')).toBeNull();
    expect(await readLastChallengeRating({ sessions }, 'memory')).toBeNull();
    expect(await readLastChallengeRating(adapter, 'memory')).toBeNull();
  });

  it('reads the most recent persisted challengeRating via AppDatabase, SessionRepository, or SQLiteAdapter', async () => {
    await sessions.completeSession({
      session: {
        id: 's-old',
        gameId: 'memory',
        gameVersion: 1_000_000,
        generatorVersion: 1_000_000,
        scoringVersion: 1_000_000,
        seed: 1,
        difficulty: { level: 'adaptive', challengeRating: 0.42 },
        rawResult: {},
        normalizedResult: 0.7,
        xp: 35,
        startedAt: NOW - 20_000,
        completedAt: NOW - 10_000,
        durationMs: 10_000,
      },
    });
    await sessions.completeSession({
      session: {
        id: 's-other',
        gameId: 'speed',
        gameVersion: 1_000_000,
        generatorVersion: 1_000_000,
        scoringVersion: 1_000_000,
        seed: 2,
        difficulty: { level: 'adaptive', challengeRating: 0.91 },
        rawResult: {},
        normalizedResult: 0.9,
        xp: 45,
        startedAt: NOW - 8_000,
        completedAt: NOW - 5_000,
        durationMs: 3_000,
      },
    });
    await sessions.completeSession({
      session: {
        id: 's-new',
        gameId: 'memory',
        gameVersion: 1_000_000,
        generatorVersion: 1_000_000,
        scoringVersion: 1_000_000,
        seed: 3,
        difficulty: { level: 'adaptive', challengeRating: 0.68 },
        rawResult: {},
        normalizedResult: 0.8,
        xp: 40,
        startedAt: NOW - 4_000,
        completedAt: NOW,
        durationMs: 4_000,
      },
    });

    expect(await readLastChallengeRating({ sessions }, 'memory')).toBe(0.68);
    expect(await readLastChallengeRating(sessions, 'memory')).toBe(0.68);
    expect(await readLastChallengeRating(adapter, 'memory')).toBe(0.68);
    expect(await readLastChallengeRating({ sessions }, 'speed')).toBe(0.91);
    expect(await readLastChallengeRating({ sessions }, 'math')).toBeNull();
  });

  it('safely returns null on corrupt or out-of-range persisted challengeRating and failing reads', async () => {
    const badRepo = {
      listByGame: async () => [{ difficulty: { level: 'adaptive', challengeRating: 550 } }],
    };
    expect(await readLastChallengeRating(badRepo, 'memory')).toBeNull();

    const nanRepo = {
      listByGame: async () => [{ difficulty: { level: 'adaptive', challengeRating: Number.NaN } }],
    };
    expect(await readLastChallengeRating(nanRepo, 'memory')).toBeNull();

    const throwingDb = {
      sessions: {
        listByGame: async () => {
          throw new Error('db closed');
        },
      },
    };
    expect(await readLastChallengeRating(throwingDb, 'memory')).toBeNull();
  });
});
