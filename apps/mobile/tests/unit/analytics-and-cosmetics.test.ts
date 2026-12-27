import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPersonalBestHistory } from '@/analytics/personal-best';
import {
  buildRollingAverageSeries,
  compareRates,
  rollingAverages,
} from '@/analytics/rolling-windows';
import {
  equipCosmetic,
  grantOwned,
  isCosmeticOwned,
  readCosmeticSettings,
  resolveEquipped,
} from '@/cosmetics/state';
import type { CosmeticDef, CosmeticProgression } from '@/cosmetics/types';
import type { GameSessionRecord } from '@/db/types';

function makeSession(id: string, completedAt: number, normalizedResult = 0.7): GameSessionRecord {
  return {
    id,
    gameId: 'memory-canary',
    gameVersion: 1_000_000,
    generatorVersion: 1_000_000,
    scoringVersion: 1_000_000,
    seed: 1,
    difficulty: { level: 'normal' },
    rawResult: {},
    normalizedResult,
    xp: 30,
    startedAt: completedAt - 30_000,
    completedAt,
    durationMs: 30_000,
  };
}

describe('Analytics personal-best chain & rolling-window rates', () => {
  it('builds strictly improving PB chain independent of input order and equal-timestamp collisions', () => {
    const day = 86_400_000;
    const now = 10 * day;
    const points = [
      { t: 5 * day, value: 0.85, sessionId: 's4' },
      { t: 1 * day, value: 0.6, sessionId: 's1' },
      { t: 3 * day, value: 0.6, sessionId: 's2-tie' }, // tie keeps earliest holder
      { t: 5 * day, value: 0.7, sessionId: 's3-same-ts-lower' },
      { t: 7 * day, value: 0.92, sessionId: 's5' },
    ];
    const pb = buildPersonalBestHistory(points, now);
    const pbReversed = buildPersonalBestHistory([...points].reverse(), now);

    assert.deepEqual(pb, pbReversed);
    assert.deepEqual(
      pb.events.map((e) => e.sessionId),
      ['s1', 's4', 's5'],
    );
    assert.equal(pb.timesBeaten, 2);
    assert.equal(pb.current?.sessionId, 's5');
    assert.equal(pb.previous?.sessionId, 's4');
    assert.equal(pb.standingDays, 3);
  });

  it('computes trailing rolling averages and excludes future-dated sessions from rate comparison', () => {
    assert.deepEqual(rollingAverages([2, 4, 6, 8], 2), [null, 3, 5, 7]);
    assert.deepEqual(rollingAverages([1, 2], 0), [null, null]);

    const series = buildRollingAverageSeries(
      [
        { t: 1, value: 10 },
        { t: 2, value: 20 },
        { t: 3, value: 30 },
      ],
      2,
    );
    assert.deepEqual(series, [
      { t: 2, value: 15 },
      { t: 3, value: 25 },
    ]);

    const day = 86_400_000;
    const now = 30 * day;
    const sessions = [
      makeSession('old', 2 * day),
      makeSession('recent-1', 28 * day),
      makeSession('recent-2', 29 * day),
      makeSession('future-skew', 45 * day), // must be excluded
    ];
    const rates = compareRates(sessions, now, '7d');
    assert.equal(rates.recentPerWeek, 2);
    assert.ok(rates.lifetimePerWeek !== null && rates.lifetimePerWeek < 2);
    assert.ok(rates.deltaPerWeek !== null && rates.deltaPerWeek > 0);
  });
});

describe('Cosmetics ownership & equipped slot fallback', () => {
  const defs: CosmeticDef[] = [
    {
      id: 'accent-default',
      name: 'Daylight',
      description: 'Default accent',
      slot: 'accent',
      unlock: { type: 'default' },
      preview: { color: '#4A7C59' },
    },
    {
      id: 'accent-starlight',
      name: 'Starlight',
      description: 'Purchased accent',
      slot: 'accent',
      unlock: { type: 'purchase' },
      price: 200,
      preview: { color: '#6366F1' },
    },
    {
      id: 'frame-streak',
      name: '7-Day Frame',
      description: 'Streak milestone',
      slot: 'avatarFrame',
      unlock: { type: 'streakMilestone', days: 7 },
      preview: { emoji: '✨' },
    },
  ];

  const progression: CosmeticProgression = {
    claimedAchievements: new Set(),
    claimedQuests: new Set(),
    longestStreak: 10,
  };

  it('enforces ownership rules and falls back to slot default when equipped item is unowned', () => {
    // Equipping an unowned purchased item falls back to slot default
    const unownedEquipped = equipCosmetic({}, 'accent', 'accent-starlight');
    assert.equal(isCosmeticOwned(defs[1], progression, unownedEquipped), false);
    assert.equal(isCosmeticOwned(defs[2], progression, unownedEquipped), true);

    const resolvedUnowned = resolveEquipped(defs, unownedEquipped, progression);
    assert.equal(resolvedUnowned.accent?.id, 'accent-default');

    // Granting ownership makes the equipped cosmetic active and is idempotent
    const owned = grantOwned(grantOwned(unownedEquipped, 'accent-starlight'), 'accent-starlight');
    assert.deepEqual(readCosmeticSettings(owned).owned, ['accent-starlight']);
    const resolvedOwned = resolveEquipped(defs, owned, progression);
    assert.equal(resolvedOwned.accent?.id, 'accent-starlight');
  });
});
