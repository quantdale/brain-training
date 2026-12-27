import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SCHEMA_VERSION,
  ensureSchemaGuards,
  getSchemaVersion,
  initializeConnection,
  runMigrations,
} from '@/db';
import { normalizeLegacyIntegerStorage } from '@/db/migrate';
import { createNodeSqliteAdapter } from '../helpers/node-sqlite-adapter';

describe('Tier 2 Smoke: SQLite migrations, WAL invariants, and append-only triggers', () => {
  it('migrates a file-backed SQLite DB from v0 to SCHEMA_VERSION with verified WAL + FK + guards', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brio-smoke-db-'));
    const dbPath = path.join(tmpDir, 'smoke.db');
    const adapter = createNodeSqliteAdapter(dbPath);
    try {
      await initializeConnection(adapter);
      assert.equal(await getSchemaVersion(adapter), 0);

      await runMigrations(adapter);
      assert.equal(await getSchemaVersion(adapter), SCHEMA_VERSION);

      // Re-running migrations is a safe no-op
      await runMigrations(adapter);
      assert.equal(await getSchemaVersion(adapter), SCHEMA_VERSION);

      // Connection invariants hold on file-backed DB (WAL, foreign_keys=1)
      const journal = await adapter.get<{ journal_mode: string }>('PRAGMA journal_mode');
      assert.equal(journal?.journal_mode.toLowerCase(), 'wal');
      const fk = await adapter.get<{ foreign_keys: number }>('PRAGMA foreign_keys');
      assert.equal(fk?.foreign_keys, 1);

      // Append-only triggers block UPDATE/DELETE on currency_ledger
      await adapter.run(
        'INSERT INTO currency_ledger (amount, reason, session_id, created_at) VALUES (?, ?, ?, ?)',
        [25, 'smoke_credit', null, 1_750_000_000_000],
      );
      await assert.rejects(
        () => adapter.run('UPDATE currency_ledger SET amount = 999'),
        /append-only|ABORT/i,
      );
      await assert.rejects(
        () => adapter.run('DELETE FROM currency_ledger'),
        /append-only|ABORT/i,
      );

      // ensureSchemaGuards heals a missing trigger idempotently
      await ensureSchemaGuards(adapter);

      // Opening a newer schema version fails closed
      await assert.rejects(
        () => runMigrations(adapter, { targetVersion: SCHEMA_VERSION - 1 }),
        /newer than supported/,
      );
    } finally {
      await adapter.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('normalizes legacy REAL storage in game_sessions before v14 backfill', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    try {
      await initializeConnection(adapter);
      // Migrate to v10 (before v11 integer-storage triggers and v14 backfill)
      await runMigrations(adapter, { targetVersion: 10 });
      await adapter.run(
        `INSERT INTO game_sessions
          (id, game_id, game_version, generator_version, scoring_version, seed,
           difficulty_json, raw_result_json, normalized_result, xp,
           started_at, completed_at, duration_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'legacy-real-1',
          'flexibility-card-sort',
          1_000_000,
          1_000_000,
          1_000_000,
          42,
          '{"level":"normal"}',
          '{}',
          0.75,
          35,
          1_750_000_000_000,
          1_750_000_030_000,
          30_000.4, // legacy REAL value
        ],
      );

      // Migrate up to v13 (v11 triggers now active while legacy REAL row exists)
      await runMigrations(adapter, { targetVersion: 13 });
      const report = await normalizeLegacyIntegerStorage(adapter);
      assert.equal(report.applicable, true);
      assert.equal(report.normalizedRows, 1);

      // Complete migration through v14..SCHEMA_VERSION cleanly
      await runMigrations(adapter);
      assert.equal(await getSchemaVersion(adapter), SCHEMA_VERSION);
      const row = await adapter.get<{ duration_ms: number; t: string }>(
        'SELECT duration_ms, typeof(duration_ms) AS t FROM game_sessions WHERE id = ?',
        ['legacy-real-1'],
      );
      assert.equal(row?.t, 'integer');
      assert.equal(row?.duration_ms, 30_000);
    } finally {
      await adapter.close();
    }
  });
});
