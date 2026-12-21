import { describe, expect, it } from '@jest/globals';
import type { GameSessionRecord } from '@/db';
import {
  computeConfidenceK,
  computeCurrency,
  computeExpectedPerformance,
  computeInactiveDays,
  computeRatingDelta,
  computeRatingOutcome,
  computeXp,
  consumePendingSessionCalibration,
  createRatingPipeline,
  difficultyAnchorFromChallenge,
  DIFFICULTY_EXPECTED_PERFORMANCE,
  DIFFICULTY_RATING_ANCHOR,
  DIFFICULTY_RATING_CEILING,
  DIFFICULTY_XP_MULTIPLIER,
  expectedPerformanceFromChallenge,
  MAX_RATING_DELTA_PER_SESSION,
  RATING_ENGINE_VERSION,
  RATING_INACTIVITY_GRACE_DAYS,
  RATING_INITIAL_ANCHOR,
  RATING_K_FLOOR,
  RATING_K_INITIAL,
  RATING_SCALE,
  sigmoid,
} from '../pipeline';

const T0 = 1_700_000_000_000;

function makeSession(overrides: Partial<GameSessionRecord> = {}): GameSessionRecord {
  return {
    id: 's1',
    gameId: 'memory',
    gameVersion: 1000000,
    generatorVersion: 1000000,
    scoringVersion: 1000000,
    seed: 42,
    difficulty: { level: 'normal', challengeRating: 0.5 },
    rawResult: {},
    normalizedResult: 0.8,
    xp: 0,
    startedAt: T0,
    completedAt: T0 + 60_000,
    durationMs: 60_000,
    ...overrides,
  };
}

describe('computeXp', () => {
  it('rewards poor attempts and bonuses for better play (Normal)', () => {
    expect(computeXp(0, 'normal')).toBe(10);
    expect(computeXp(0.5, 'normal')).toBe(30);
    expect(computeXp(1, 'normal')).toBe(50);
  });

  it('scales by difficulty multiplier and clamps the input', () => {
    expect(computeXp(0, 'easy')).toBe(Math.round(10 * DIFFICULTY_XP_MULTIPLIER.easy));
    expect(computeXp(0, 'hard')).toBe(Math.round(10 * DIFFICULTY_XP_MULTIPLIER.hard));
    expect(computeXp(0, 'expert')).toBe(Math.round(10 * DIFFICULTY_XP_MULTIPLIER.expert));
    expect(computeXp(0, 'adaptive')).toBe(Math.round(10 * DIFFICULTY_XP_MULTIPLIER.adaptive));
    expect(computeXp(-1, 'normal')).toBe(10); // clamped to 0
    expect(computeXp(2, 'normal')).toBe(50); // clamped to 1
  });

  it('falls back to the Normal multiplier for unknown levels', () => {
    expect(computeXp(0.5, 'Insane')).toBe(30);
  });
});

describe('computeRatingDelta', () => {
  it('moves toward the calibrated logistic expected performance (Rating Engine v2)', () => {
    expect(RATING_ENGINE_VERSION).toBe(2);
    // At initial rating 1000 vs Normal anchor 1000, expected = sigmoid(0) = 0.5.
    expect(computeExpectedPerformance(RATING_INITIAL_ANCHOR, 'normal')).toBeCloseTo(0.5, 10);
    expect(computeRatingDelta(1, 'normal')).toBe(MAX_RATING_DELTA_PER_SESSION);
    expect(computeRatingDelta(0.5, 'normal')).toBe(0);
    expect(computeRatingDelta(0, 'normal')).toBe(-MAX_RATING_DELTA_PER_SESSION);
    // At 0.80 Normal from 1000 (sessions = 0, K = 32): round(32 * 0.3) = 10.
    expect(computeRatingDelta(0.8, 'normal')).toBe(Math.round(RATING_K_INITIAL * (0.8 - 0.5)));
  });

  it('harder difficulties reward high performance more (higher monotonic anchor)', () => {
    const easy = computeRatingDelta(1, 'easy');
    const expert = computeRatingDelta(1, 'expert');
    expect(expert).toBeGreaterThan(easy);
    expect(easy).toBe(0);
    expect(DIFFICULTY_RATING_ANCHOR.easy).toBeLessThan(DIFFICULTY_RATING_ANCHOR.normal);
    expect(DIFFICULTY_RATING_ANCHOR.normal).toBeLessThan(DIFFICULTY_RATING_ANCHOR.hard);
    expect(DIFFICULTY_RATING_ANCHOR.hard).toBeLessThan(DIFFICULTY_RATING_ANCHOR.expert);
    expect(DIFFICULTY_EXPECTED_PERFORMANCE.easy).toBeGreaterThan(DIFFICULTY_EXPECTED_PERFORMANCE.normal);
  });

  it('manual Easy never raises a rating at any current rating but can still lower it (constitution section 9)', () => {
    expect(computeRatingDelta(1, 'easy')).toBe(0);
    expect(computeRatingDelta(1, 'easy', 1, 0.2)).toBe(0);
    expect(computeRatingDelta(1, 'easy', 0.5)).toBe(0);
    expect(computeRatingDelta(1, 'easy', 1, undefined, { currentRating: 500, sessionsPlayed: 0 })).toBe(0);
    expect(computeRatingDelta(0, 'easy')).toBeLessThan(0);
  });

  it('Adaptive at a low challenge keeps its earned movement', () => {
    expect(computeRatingDelta(1, 'adaptive', 1, 0.2)).toBeGreaterThan(0);
  });

  it('caps movement at MAX_RATING_DELTA_PER_SESSION per session', () => {
    expect(Math.abs(computeRatingDelta(0, 'expert'))).toBeLessThanOrEqual(MAX_RATING_DELTA_PER_SESSION);
    expect(Math.abs(computeRatingDelta(1, 'expert'))).toBeLessThanOrEqual(MAX_RATING_DELTA_PER_SESSION);
    expect(computeRatingDelta(1, 'expert')).toBe(MAX_RATING_DELTA_PER_SESSION);
  });

  it('applies the secondary-domain half weight', () => {
    const primary = computeRatingDelta(0.8, 'normal', 1);
    const secondary = computeRatingDelta(0.8, 'normal', 0.5);
    expect(secondary).toBe(Math.round(primary / 2));
  });

  it('shrinks confidence-weighted K smoothly toward RATING_K_FLOOR as sessions increase', () => {
    const k0 = computeConfidenceK(0);
    const k10 = computeConfidenceK(10);
    const k100 = computeConfidenceK(100);
    expect(k0).toBe(RATING_K_INITIAL);
    expect(k10).toBeLessThan(k0);
    expect(k100).toBeLessThan(k10);
    expect(k100).toBeGreaterThan(RATING_K_FLOOR);
  });

  it('maps challengeRating monotonically onto difficulty anchors', () => {
    expect(difficultyAnchorFromChallenge(0.2)).toBe(DIFFICULTY_RATING_ANCHOR.easy);
    expect(difficultyAnchorFromChallenge(0.5)).toBe(DIFFICULTY_RATING_ANCHOR.normal);
    expect(difficultyAnchorFromChallenge(0.8)).toBe(DIFFICULTY_RATING_ANCHOR.hard);
    expect(difficultyAnchorFromChallenge(0.95)).toBe(DIFFICULTY_RATING_ANCHOR.expert);
    expect(sigmoid((1200 - 1000) / RATING_SCALE)).toBeGreaterThan(0.5);
  });

  it('caps fixed-difficulty upside so farming Normal or Hard cannot inflate past calibrated ceilings', () => {
    expect(DIFFICULTY_RATING_CEILING.easy).toBe(950);
    expect(DIFFICULTY_RATING_CEILING.normal).toBe(1150);
    expect(DIFFICULTY_RATING_CEILING.hard).toBe(1400);
    expect(DIFFICULTY_RATING_CEILING.expert).toBeUndefined();
    expect(DIFFICULTY_RATING_CEILING.adaptive).toBeUndefined();

    // Farming 100% Normal for 200 sessions stops at 1150 (never inflates to 1687).
    let normalRating = RATING_INITIAL_ANCHOR;
    for (let s = 0; s < 200; s++) {
      normalRating += computeRatingDelta(1, 'normal', 1, undefined, {
        currentRating: normalRating,
        sessionsPlayed: s,
      });
    }
    expect(normalRating).toBe(1150);

    // Farming 100% Hard stops cleanly at 1400.
    let hardRating = RATING_INITIAL_ANCHOR;
    for (let s = 0; s < 200; s++) {
      hardRating += computeRatingDelta(1, 'hard', 1, undefined, {
        currentRating: hardRating,
        sessionsPlayed: s,
      });
    }
    expect(hardRating).toBe(1400);

    // Expert and high-challenge Adaptive remain uncapped above 1400.
    expect(
      computeRatingDelta(1, 'expert', 1, undefined, {
        currentRating: 1450,
        sessionsPlayed: 50,
      }),
    ).toBeGreaterThan(0);
    expect(
      computeRatingDelta(1, 'adaptive', 1, 0.95, {
        currentRating: 1450,
        sessionsPlayed: 50,
      }),
    ).toBeGreaterThan(0);

    // Poor play above a fixed-difficulty ceiling still loses rating normally.
    expect(
      computeRatingDelta(0.1, 'normal', 1, undefined, {
        currentRating: 1300,
        sessionsPlayed: 30,
      }),
    ).toBeLessThan(0);
  });

  it('widens K-factor smoothly after >14 inactive days using updatedAt timestamps', () => {
    const DAY_MS = 86_400_000;
    expect(RATING_INACTIVITY_GRACE_DAYS).toBe(14);
    expect(computeInactiveDays(T0 - 20 * DAY_MS, T0)).toBeCloseTo(20, 6);
    expect(computeInactiveDays(T0, T0 - 5 * DAY_MS)).toBe(0);
    expect(computeInactiveDays(undefined, T0)).toBe(0);

    // Within 14 days: identical to baseline K.
    const kActive = computeConfidenceK(50, 0);
    expect(computeConfidenceK(50, 14)).toBe(kActive);

    // Past 14 days: smoothly widens toward RATING_K_INITIAL without exceeding it.
    const k21 = computeConfidenceK(50, 21);
    const k44 = computeConfidenceK(50, 44);
    const k180 = computeConfidenceK(50, 180);
    expect(k21).toBeGreaterThan(kActive);
    expect(k44).toBeGreaterThan(k21);
    expect(k180).toBeGreaterThan(k44);
    expect(k180).toBeLessThanOrEqual(RATING_K_INITIAL);

    // Returning player after 60 inactive days recalibrates faster than an active veteran.
    const activeDelta = computeRatingDelta(0.85, 'adaptive', 1, 0.7, {
      currentRating: 1000,
      sessionsPlayed: 100,
      lastUpdatedAtMs: T0 - 2 * DAY_MS,
      nowMs: T0,
    });
    const returningDelta = computeRatingDelta(0.85, 'adaptive', 1, 0.7, {
      currentRating: 1000,
      sessionsPlayed: 100,
      lastUpdatedAtMs: T0 - 60 * DAY_MS,
      nowMs: T0,
    });
    expect(returningDelta).toBeGreaterThan(activeDelta);
  });
});

describe('computeCurrency', () => {
  it('awards 1 coin per XP_CURRENCY_RATE XP, floored', () => {
    expect(computeCurrency(0)).toBe(0);
    expect(computeCurrency(4)).toBe(0);
    expect(computeCurrency(5)).toBe(1);
    expect(computeCurrency(42)).toBe(8);
    expect(computeCurrency(-3)).toBe(0);
  });
});

describe('computeRatingOutcome', () => {
  const domains = (gameId: string) => (gameId === 'memory' ? ['Memory', 'Attention'] : []);

  it('produces a deterministic outcome for a fixed session', () => {
    const session = makeSession({ normalizedResult: 0.8, difficulty: { level: 'normal' } });
    const outcome = computeRatingOutcome(session, domains);

    expect(outcome.xp).toBe(42); // round((10 + 32) * 1)
    expect(outcome.currency).toBe(8); // floor(42 / 5)
    expect(outcome.deltas).toEqual([
      { domain: 'Memory', delta: computeRatingDelta(0.8, 'normal', 1) },
      { domain: 'Attention', delta: computeRatingDelta(0.8, 'normal', 0.5) },
    ]);
  });

  it('falls back to Normal when the persisted difficulty has no level', () => {
    const session = makeSession({ difficulty: { mode: 'custom' } });
    const outcome = computeRatingOutcome(session, domains);
    expect(outcome.xp).toBe(computeXp(0.8, 'normal'));
    expect(outcome.deltas[0].delta).toBe(computeRatingDelta(0.8, 'normal'));
  });

  it('clamps out-of-range normalized results', () => {
    const session = makeSession({ normalizedResult: 7 });
    const outcome = computeRatingOutcome(session, domains);
    expect(outcome).toEqual(computeRatingOutcome(makeSession({ normalizedResult: 1 }), domains));
  });

  it('produces no deltas for games without domain mapping', () => {
    const outcome = computeRatingOutcome(makeSession({ gameId: 'unknown' }), domains);
    expect(outcome.deltas).toEqual([]);
    expect(outcome.xp).toBe(42);
  });
});

describe('createRatingPipeline', () => {
  it('is a RatingService whose compute applies the same math', async () => {
    const pipeline = createRatingPipeline({
      getDomains: (id) => (id === 'memory' ? ['Memory'] : []),
    });
    const outcome = await pipeline.compute({ session: makeSession({ normalizedResult: 1 }) });
    expect(outcome.xp).toBe(50);
    expect(outcome.currency).toBe(10);
    expect(outcome.deltas).toEqual([{ domain: 'Memory', delta: computeRatingDelta(1, 'normal') }]);
  });
});

describe('expectedPerformanceFromChallenge', () => {
  it('maps known anchor points correctly', () => {
    expect(expectedPerformanceFromChallenge(0.2)).toBe(0.8);
    expect(expectedPerformanceFromChallenge(0.5)).toBe(0.6);
    expect(expectedPerformanceFromChallenge(0.8)).toBe(0.45);
    expect(expectedPerformanceFromChallenge(0.95)).toBe(0.3);
  });

  it('interpolates linearly between anchors', () => {
    const ep35 = expectedPerformanceFromChallenge(0.35);
    expect(ep35).toBeGreaterThan(0.6);
    expect(ep35).toBeLessThan(0.8);
    expect(ep35).toBeCloseTo(0.7, 2);
  });

  it('extrapolates below the first anchor', () => {
    const ep0 = expectedPerformanceFromChallenge(0);
    expect(ep0).toBeCloseTo(0.9333, 3);
  });

  it('extrapolates above the last anchor', () => {
    const ep1 = expectedPerformanceFromChallenge(1);
    expect(ep1).toBeCloseTo(0.25, 2);
  });

  it('clamps input to [0,1] before mapping', () => {
    expect(expectedPerformanceFromChallenge(-0.1)).toBeCloseTo(expectedPerformanceFromChallenge(0), 5);
    expect(expectedPerformanceFromChallenge(1.1)).toBeCloseTo(expectedPerformanceFromChallenge(1), 5);
  });

  it('falls back to Normal expected performance on non-finite challenge ratings', () => {
    expect(expectedPerformanceFromChallenge(Number.NaN)).toBe(DIFFICULTY_EXPECTED_PERFORMANCE.normal);
    expect(expectedPerformanceFromChallenge(Number.POSITIVE_INFINITY)).toBe(
      DIFFICULTY_EXPECTED_PERFORMANCE.normal,
    );
  });
});

describe('Rating Engine v2 defensive & calibration boundary cases', () => {
  it('handles non-finite and negative sigmoid inputs cleanly', () => {
    expect(sigmoid(Number.NaN)).toBe(0.5);
    expect(sigmoid(Number.POSITIVE_INFINITY)).toBe(0.5);
    expect(sigmoid(Number.NEGATIVE_INFINITY)).toBe(0.5);
    expect(sigmoid(-2)).toBeCloseTo(1 / (1 + Math.exp(2)), 10);
    expect(sigmoid(0)).toBe(0.5);
  });

  it('interpolates, extrapolates, and sanitizes difficultyAnchorFromChallenge', () => {
    expect(difficultyAnchorFromChallenge(Number.NaN)).toBe(DIFFICULTY_RATING_ANCHOR.normal);
    expect(difficultyAnchorFromChallenge(Number.POSITIVE_INFINITY)).toBe(
      DIFFICULTY_RATING_ANCHOR.normal,
    );
    expect(difficultyAnchorFromChallenge(0)).toBeLessThan(DIFFICULTY_RATING_ANCHOR.easy);
    expect(difficultyAnchorFromChallenge(0.35)).toBeCloseTo(900, 5);
    expect(difficultyAnchorFromChallenge(0.65)).toBeCloseTo(1100, 5);
    expect(difficultyAnchorFromChallenge(1)).toBeGreaterThan(DIFFICULTY_RATING_ANCHOR.expert);
  });

  it('sanitizes non-finite currentRating, unknown difficulty, and non-finite K inputs', () => {
    expect(computeExpectedPerformance(Number.NaN, 'unknown-tier')).toBeCloseTo(0.5, 10);
    expect(computeExpectedPerformance(1000, 'normal', 0.8)).toBeLessThan(0.5);
    expect(computeConfidenceK(Number.NaN, Number.NaN)).toBe(RATING_K_INITIAL);
    expect(computeConfidenceK(-5, -10)).toBe(RATING_K_INITIAL);
    expect(
      computeRatingDelta(0.9, 'adaptive', 1, 0.7, {
        currentRating: Number.NaN,
        sessionsPlayed: Number.NaN,
        inactiveDays: 45,
      }),
    ).toBeGreaterThan(0);
  });

  it('populates session.completedAt as nowMs when getDomainContext provides lastUpdatedAtMs and deduplicates domains', () => {
    const DAY_MS = 86_400_000;
    const session = makeSession({
      normalizedResult: 0.85,
      difficulty: { level: 'adaptive', challengeRating: 0.7 },
      completedAt: T0,
    });
    const outcome = computeRatingOutcome(
      session,
      () => ['Memory', 'Memory', 'Attention'],
      (domain) =>
        domain === 'Memory'
          ? { currentRating: 1000, sessionsPlayed: 80, lastUpdatedAtMs: T0 - 60 * DAY_MS }
          : { currentRating: 1000, sessionsPlayed: 80, lastUpdatedAtMs: T0 - 1 * DAY_MS, nowMs: T0 },
    );
    expect(outcome.deltas.map((d) => d.domain)).toEqual(['Memory', 'Attention']);
    expect(outcome.deltas[0].delta).toBeGreaterThan(outcome.deltas[1].delta);
  });

  it('replaces duplicate pending session calibrations and evicts oldest beyond capacity', async () => {
    const pipeline = createRatingPipeline({
      getDomains: () => ['Memory', 'Memory', 'Attention'],
    });
    // Record a session twice to exercise replacement of an existing sessionId.
    await pipeline.compute({ session: makeSession({ id: 'dup-session', normalizedResult: 0.2 }) });
    await pipeline.compute({ session: makeSession({ id: 'dup-session', normalizedResult: 0.9 }) });
    const replaced = consumePendingSessionCalibration('dup-session');
    expect(replaced?.normalized).toBe(0.9);
    expect(consumePendingSessionCalibration('dup-session')).toBeUndefined();

    // Fill past MAX_PENDING_CALIBRATIONS (64) to exercise FIFO eviction.
    for (let i = 0; i < 70; i++) {
      await pipeline.compute({ session: makeSession({ id: `evict-session-${i}` }) });
    }
    expect(consumePendingSessionCalibration('evict-session-0')).toBeUndefined();
    expect(consumePendingSessionCalibration('evict-session-69')).toBeDefined();
    // Clean up remaining entries so tests leave no stale cache entries.
    for (let i = 1; i < 69; i++) {
      consumePendingSessionCalibration(`evict-session-${i}`);
    }
  });
});
