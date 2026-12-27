import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIFFICULTY_RATING_ANCHOR,
  DIFFICULTY_RATING_CEILING,
  MAX_RATING_DELTA_PER_SESSION,
  RATING_INITIAL_ANCHOR,
  RATING_K_FLOOR,
  RATING_K_INITIAL,
  SECONDARY_DOMAIN_WEIGHT,
  XP_CURRENCY_RATE,
  clamp01,
  computeConfidenceK,
  computeCurrency,
  computeExpectedPerformance,
  computeRatingDelta,
  computeRatingOutcome,
  computeXp,
  difficultyAnchorFromChallenge,
} from '@/rating/pipeline';
import { computeComposite } from '@/rating/composite';
import {
  levelForXp,
  levelProgress,
  xpForLevel,
  xpForNextLevel,
  xpIntoLevel,
} from '@/rating/levels';
import type { GameSessionRecord } from '@/db/types';

function makeSession(overrides: Partial<GameSessionRecord> = {}): GameSessionRecord {
  return {
    id: 'sess-1',
    gameId: 'memory-canary',
    gameVersion: 1_000_000,
    generatorVersion: 1_000_000,
    scoringVersion: 1_000_000,
    seed: 42,
    difficulty: { level: 'normal' },
    rawResult: {},
    normalizedResult: 0.8,
    xp: 0,
    startedAt: 1_700_000_000_000,
    completedAt: 1_700_000_060_000,
    durationMs: 60_000,
    ...overrides,
  };
}

describe('Rating Engine v2 calibration & boundaries', () => {
  it('enforces monotonic difficulty anchors and expected performance curves', () => {
    assert.ok(DIFFICULTY_RATING_ANCHOR.easy < DIFFICULTY_RATING_ANCHOR.normal);
    assert.ok(DIFFICULTY_RATING_ANCHOR.normal < DIFFICULTY_RATING_ANCHOR.hard);
    assert.ok(DIFFICULTY_RATING_ANCHOR.hard < DIFFICULTY_RATING_ANCHOR.expert);

    assert.equal(difficultyAnchorFromChallenge(0.2), DIFFICULTY_RATING_ANCHOR.easy);
    assert.equal(difficultyAnchorFromChallenge(0.5), DIFFICULTY_RATING_ANCHOR.normal);
    assert.equal(difficultyAnchorFromChallenge(0.8), DIFFICULTY_RATING_ANCHOR.hard);
    assert.equal(difficultyAnchorFromChallenge(0.95), DIFFICULTY_RATING_ANCHOR.expert);
    assert.equal(difficultyAnchorFromChallenge(Number.NaN), DIFFICULTY_RATING_ANCHOR.normal);

    // At currentRating === anchor, expected performance is exactly 0.5
    assert.equal(computeExpectedPerformance(1000, 'normal'), 0.5);
    assert.ok(computeExpectedPerformance(1200, 'normal') > 0.5);
    assert.ok(computeExpectedPerformance(800, 'normal') < 0.5);
  });

  it('never inflates rating on manual Easy (Constitution §9) and enforces fixed-tier ceilings', () => {
    // Even a perfect 1.0 run on Easy at a low rating cannot increase rating
    assert.ok(computeRatingDelta(1.0, 'easy', 1, undefined, { currentRating: 600 }) <= 0);
    // Normal ceiling caps upside once already at or above ceiling
    const normalCeiling = DIFFICULTY_RATING_CEILING.normal;
    assert.equal(
      computeRatingDelta(1.0, 'normal', 1, undefined, { currentRating: normalCeiling }),
      0,
    );
    // Expert remains uncapped above Hard ceiling while respecting per-session ±15 cap
    const expertGain = computeRatingDelta(1.0, 'expert', 1, undefined, { currentRating: 1450 });
    assert.ok(expertGain > 0 && expertGain <= MAX_RATING_DELTA_PER_SESSION);
    // Downside is also capped at -MAX_RATING_DELTA_PER_SESSION
    const worstLoss = computeRatingDelta(0.0, 'easy', 1, undefined, { currentRating: 1800 });
    assert.equal(worstLoss, -MAX_RATING_DELTA_PER_SESSION);
  });

  it('decays K with lifetime sessions and widens smoothly after inactivity grace window', () => {
    const k0 = computeConfidenceK(0, 0);
    const k20 = computeConfidenceK(20, 0);
    const k200 = computeConfidenceK(200, 0);
    assert.equal(k0, RATING_K_INITIAL);
    assert.ok(k0 > k20 && k20 > k200 && k200 > RATING_K_FLOOR);

    // Inside 14-day grace window, K does not widen
    assert.equal(computeConfidenceK(50, 14), computeConfidenceK(50, 0));
    // Beyond grace window, K recovers smoothly toward RATING_K_INITIAL
    const kStale = computeConfidenceK(50, 60);
    assert.ok(kStale > computeConfidenceK(50, 0) && kStale <= RATING_K_INITIAL);
  });

  it('deduplicates domains, halves secondary weights, and sanitizes non-finite inputs', () => {
    assert.equal(clamp01(Number.NaN), 0);
    assert.equal(clamp01(Number.POSITIVE_INFINITY), 0);
    assert.equal(computeCurrency(Number.NaN), 0);

    // Poor attempt still earns participation XP (Constitution §17)
    assert.ok(computeXp(0, 'normal') > 0);
    assert.ok(computeXp(1, 'expert') > computeXp(1, 'normal'));

    const outcome = computeRatingOutcome(
      makeSession({ normalizedResult: 0.9, difficulty: { level: 'hard' } }),
      () => ['Memory', 'Attention', 'Memory'], // duplicate primary must be ignored
    );
    assert.equal(outcome.deltas.length, 2);
    assert.equal(outcome.deltas[0].domain, 'Memory');
    assert.equal(outcome.deltas[1].domain, 'Attention');
    assert.ok(outcome.deltas[0].delta > outcome.deltas[1].delta);
    assert.equal(outcome.currency, Math.floor(outcome.xp / XP_CURRENCY_RATE));
    assert.equal(SECONDARY_DOMAIN_WEIGHT, 0.5);
  });
});

describe('Composite score & global XP level curve', () => {
  it('treats unseen domains at INITIAL_RATING and never decays stale domains (Constitution §15)', () => {
    const now = 1_750_000_000_000;
    const sixtyDaysAgo = now - 60 * 86_400_000;
    const result = computeComposite(
      [
        { domain: 'Memory', rating: 1200, sessions: 10, updatedAt: sixtyDaysAgo },
        { domain: 'Speed', rating: Number.NaN, sessions: 3, updatedAt: now },
      ],
      ['Memory', 'Speed', 'Math', 'Memory'], // duplicate known domain
      now,
      30,
    );
    // Memory=1200 (stale, full weight), Speed=corrupt->1000, Math=unseen->1000
    assert.equal(result.domainCount, 3);
    assert.equal(result.staleDomainCount, 1);
    assert.equal(result.composite, Math.round((1200 + RATING_INITIAL_ANCHOR * 2) / 3));
  });

  it('inverts xpForLevel / levelForXp cleanly across boundaries and handles corrupt totals', () => {
    assert.equal(xpForLevel(1), 0);
    assert.equal(xpForLevel(2), 100);
    assert.equal(xpForLevel(3), 300);
    assert.throws(() => xpForLevel(0));
    assert.throws(() => xpForLevel(1.5));

    for (const level of [1, 2, 5, 12, 50]) {
      const entryXp = xpForLevel(level);
      assert.equal(levelForXp(entryXp), level);
      assert.equal(xpIntoLevel(entryXp), 0);
      assert.equal(levelProgress(entryXp), 0);
      if (level > 1) {
        assert.equal(levelForXp(entryXp - 1), level - 1);
        const prog = levelProgress(entryXp - 1);
        assert.ok(prog > 0 && prog < 1);
      }
      assert.equal(xpForNextLevel(entryXp), xpForLevel(level + 1) - entryXp);
    }

    assert.equal(levelForXp(-500), 1);
    assert.equal(levelForXp(Number.NaN), 1);
    assert.equal(levelProgress(Number.POSITIVE_INFINITY), 0);
  });
});
