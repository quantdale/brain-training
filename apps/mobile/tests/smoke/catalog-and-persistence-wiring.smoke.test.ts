import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AppDatabase,
  initializeConnection,
  runMigrations,
} from '@/db';
import { computeMastery } from '@/mastery/engine';
import { readLastChallengeRating } from '@/sdk';
import {
  getAllGameDefinitions,
  registerGameDefinitions,
  resetGameModuleValidationForTests,
  resolveGameMetadata,
} from '@/registry/registry';
import { registry } from '@/registry/registry.generated';
import { createNodeSqliteAdapter } from '../helpers/node-sqlite-adapter';

describe('Tier 2 Smoke: Generated catalog + SQLite mastery & adaptive warm-start seam', () => {
  it('registers the full catalog and runs SQLite mastery pushdown + adaptive warm-start reads', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter);
    registerGameDefinitions(registry);

    try {
      const allGames = getAllGameDefinitions();
      assert.ok(allGames.length >= 90);
      const canary = allGames[0];
      assert.equal(resolveGameMetadata(canary.id)?.retired, false);

      const db = new AppDatabase(adapter, { now: () => 1_750_000_000_000 });
      await db.profile.ensureExists();

      // Persist 6 sessions (including 2 strong Hard clears) for the canary game
      for (let i = 0; i < 6; i += 1) {
        const isHard = i >= 4;
        await db.sessions.completeSession({
          session: {
            id: `mastery-sess-${i}`,
            gameId: canary.id,
            gameVersion: 1_000_000,
            generatorVersion: 1_000_000,
            scoringVersion: 1_000_000,
            seed: i + 1,
            difficulty: {
              level: isHard ? 'hard' : 'normal',
              challengeRating: isHard ? 0.78 : 0.5,
            },
            rawResult: { score: 1000 + i * 50 },
            normalizedResult: isHard ? 0.8 : 0.65,
            xp: 40,
            startedAt: 1_750_000_000_000 + i * 100_000,
            completedAt: 1_750_000_050_000 + i * 100_000,
            completedLocalDate: '2026-08-21',
            durationMs: 50_000,
          },
        });
      }

      // SQLite GROUP BY pushdown feeds pure computeMastery() cleanly
      const masteryInput = await db.sessions.getMasteryInputByGame(canary.id);
      assert.ok(masteryInput);
      const summary = computeMastery(masteryInput);
      assert.equal(summary.tier, 'proficient');

      // Cross-session adaptive warm-start reads most recent persisted challengeRating
      const lastCr = await readLastChallengeRating(db, canary.id);
      assert.equal(lastCr, 0.78);
    } finally {
      resetGameModuleValidationForTests();
      registerGameDefinitions([]);
      await adapter.close();
    }
  });
});
