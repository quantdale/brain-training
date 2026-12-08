/**
 * Retired-game progression attribution tests (Change 081 / AT-14).
 *
 * Verifies that historical `game_sessions` belonging to a retired/merged game
 * retain their domain attribution in quest samples, quest progress sync, and
 * achievement snapshots via `resolveGameMetadata` without rewriting `game_id`.
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { AppDatabase, ProfileRepository } from '@/db';
import { createMigratedDb } from '@/db/__tests__/helpers';
import {
  registerGameDefinitions,
  setRetiredGameMetadataForTests,
} from '@/registry/registry';
import { initializeProgression } from '../index';
import {
  buildAchievementSnapshot,
  buildQuestSamples,
  syncQuestProgress,
} from '../sync';

describe('progression sync with retired-game tombstones (AT-14)', () => {
  beforeEach(() => {
    registerGameDefinitions([]);
    setRetiredGameMetadataForTests({
      'speed-color-match': {
        id: 'speed-color-match',
        name: 'Color Match',
        primaryCategory: 'Speed',
        secondaryDomains: ['Attention'],
        retiredAtVersion: '1.2.0',
      },
      'memory-sequence-memory': {
        id: 'memory-sequence-memory',
        name: 'Sequence Memory',
        primaryCategory: 'Memory',
        retiredAtVersion: '1.2.0',
        supersededByGameId: 'memory',
      },
    });
  });

  afterEach(() => {
    setRetiredGameMetadataForTests(null);
    registerGameDefinitions([]);
  });

  it('attributes historical retired-game sessions to their preserved domains in quests and achievements', async () => {
    const now = new Date('2026-12-08T12:00:00Z');
    const adapter = await createMigratedDb();
    try {
      await new ProfileRepository(adapter, () => now.getTime()).ensureExists();
      const db = new AppDatabase(adapter, { now: () => now.getTime() });
      await initializeProgression(db, now);

      await db.sessions.completeSession({
        session: {
          id: 'sess-retired-speed',
          gameId: 'speed-color-match',
          gameVersion: 1010200,
          generatorVersion: 1010000,
          scoringVersion: 1020000,
          seed: 101,
          difficulty: { level: 'normal' },
          durationMs: 30_000,
          normalizedResult: 0.85,
          rawResult: { score: 85, accuracy: 0.85 },
          xp: 25,
          startedAt: now.getTime() - 31_000,
          completedAt: now.getTime() - 1_000,
          completedLocalDate: '2026-12-08',
        },
      });
      await db.sessions.completeSession({
        session: {
          id: 'sess-retired-memory',
          gameId: 'memory-sequence-memory',
          gameVersion: 1010000,
          generatorVersion: 1010000,
          scoringVersion: 1020000,
          seed: 202,
          difficulty: { level: 'normal' },
          durationMs: 45_000,
          normalizedResult: 0.92,
          rawResult: { score: 92, accuracy: 0.92 },
          xp: 30,
          startedAt: now.getTime() - 45_000,
          completedAt: now.getTime(),
          completedLocalDate: '2026-12-08',
        },
      });

      const samples = await buildQuestSamples(db, 100, now.getTime());
      expect(samples).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            gameId: 'speed-color-match',
            domain: 'Speed',
          }),
          expect.objectContaining({
            gameId: 'memory-sequence-memory',
            domain: 'Memory',
          }),
        ]),
      );

      const questSnapshot = await syncQuestProgress(db, now);
      expect(questSnapshot.sessions.map((s) => s.domain).sort()).toEqual([
        'Memory',
        'Speed',
      ]);

      const achievementSnapshot = await buildAchievementSnapshot(db, now);
      expect(achievementSnapshot.sessionCount).toBe(2);
      expect(achievementSnapshot.distinctGames).toBe(2);
      expect(achievementSnapshot.domainCoverage).toBe(2);
      expect(achievementSnapshot.domainSessions).toEqual({
        Speed: 1,
        Memory: 1,
      });
    } finally {
      await adapter.close();
    }
  });
});
