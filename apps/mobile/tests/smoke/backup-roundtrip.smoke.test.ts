import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AppDatabase,
  initializeConnection,
  runMigrations,
} from '@/db';
import { createRatingPipeline } from '@/rating/pipeline';
import {
  applyImport,
  countLocalData,
  exportLocalDataBundle,
  parseAndValidateBackup,
  previewImport,
  wipeLocalData,
} from '@/data-portability';
import { createNodeSqliteAdapter } from '../helpers/node-sqlite-adapter';

async function createSeededDb() {
  const adapter = createNodeSqliteAdapter(':memory:');
  await initializeConnection(adapter);
  await runMigrations(adapter);
  const now = () => 1_750_000_000_000;
  const rating = createRatingPipeline({
    getDomains: () => ['Attention', 'Speed'],
  });
  const db = new AppDatabase(adapter, { now, rating });
  await db.profile.ensureExists();
  await db.profile.update({
    displayName: 'Explorer',
    settings: { cosmetics: { owned: ['theme-starlight'], equipped: { theme: 'theme-starlight' } } },
  });
  await db.favorites.setFavorite('attention-flanker-arrows');
  await db.workouts.getOrCreate('2026-08-21', {
    gameIds: ['attention-flanker-arrows', 'flexibility-card-sort'],
    seedVersion: 4,
  });
  await db.sessions.completeSession({
    session: {
      id: 'backup-sess-1',
      gameId: 'attention-flanker-arrows',
      gameVersion: 1_100_000,
      generatorVersion: 1_100_000,
      scoringVersion: 1_000_000,
      seed: 1234,
      difficulty: { level: 'normal', challengeRating: 0.5 },
      rawResult: { score: 900 },
      normalizedResult: 0.82,
      xp: 0,
      startedAt: 1_750_000_000_000,
      completedAt: 1_750_000_050_000,
      completedLocalDate: '2026-08-21',
      durationMs: 50_000,
    },
  });
  return { db, adapter };
}

describe('Tier 2 Smoke: Backup Export → Preview → Wipe → Replace & Idempotent Merge', () => {
  it('round-trips full SQLite state losslessly and keeps append-only triggers active', async () => {
    const { db, adapter } = await createSeededDb();
    try {
      const beforeCounts = await countLocalData(db);
      const beforeBalance = await db.ledger.getBalance();
      assert.equal(beforeCounts.gameSessions, 1);
      assert.equal(beforeCounts.gameFavorites, 1);
      assert.equal(beforeCounts.workoutInstances, 1);
      assert.ok(beforeBalance > 0);

      // Single-pass export + validate
      const bundle = await exportLocalDataBundle(db, { now: () => 1_750_000_100_000 });
      const parsed = parseAndValidateBackup(bundle.text);
      assert.equal(parsed.data.gameSessions.length, 1);

      // Wipe all local data
      await wipeLocalData(db);
      const wipedCounts = await countLocalData(db);
      assert.equal(wipedCounts.gameSessions, 0);
      assert.equal(wipedCounts.currencyLedger, 0);
      assert.equal(wipedCounts.hasProfile, false);

      // Dry-run preview must NOT mutate the wiped database
      const preview = await previewImport(db, bundle.text, 'replace');
      assert.equal(preview.valid, true);
      assert.equal((await countLocalData(db)).gameSessions, 0);

      // Replace restore brings back exact counts, profile, balance, and triggers
      const replaceRes = await applyImport(db, parsed, 'replace');
      assert.equal(replaceRes.sessionsAdded, 1);
      assert.equal(await db.ledger.getBalance(), beforeBalance);
      assert.equal((await db.profile.get())?.displayName, 'Explorer');

      // Append-only trigger is re-enabled after replace import
      await assert.rejects(() => adapter.run('DELETE FROM currency_ledger'), /append-only|ABORT/i);

      // Idempotent merge import adds zero duplicates and preserves balance
      const mergeRes = await applyImport(db, parsed, 'merge');
      assert.equal(mergeRes.sessionsAdded, 0);
      assert.equal(mergeRes.ledgerAdded, 0);
      assert.equal(await db.ledger.getBalance(), beforeBalance);
      assert.equal((await countLocalData(db)).gameSessions, 1);
    } finally {
      await adapter.close();
    }
  });
});
