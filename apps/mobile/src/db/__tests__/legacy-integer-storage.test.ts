/**
 * WP-02 / PR-03 — legacy INTEGER-storage upgrade repair.
 *
 * ## The defect this pins
 *
 * `e8afabfe` began rounding every INTEGER-declared `game_sessions` column at
 * the write boundary, because the SDK monotonic clock is fractional-millisecond
 * and SQLite stores a lossless-inconvertible float as REAL even in an
 * INTEGER-affinity column. Schema v11 added the storage triggers that prevent
 * the shape going forward, but it deliberately left existing rows untouched.
 *
 * v14 then backfills `completed_local_date` with an unconditional `UPDATE`.
 * Its `BEFORE UPDATE` trigger inspects the NEW row, sees `typeof(duration_ms) =
 * 'real'`, raises ABORT, and the whole migration rolls back — stranding a
 * perfectly readable database at v13 forever. A repair appended at v16 could
 * never reach such an installation.
 *
 * ## What is asserted here
 *
 * The repair runs immediately before the first backfilling migration. These
 * tests are red against the pre-repair runner (the first case aborts at v14
 * and the database stays at 13) and green after it.
 *
 * Row identity, instants, keys, totals and the exact logical integer value are
 * preserved; no trigger is dropped; the guards are intact afterwards; and the
 * repair is a no-op on clean, fresh and already-upgraded databases.
 */
import { describe, expect, it } from '@jest/globals';
import type { SQLiteAdapter } from '../adapter';
import { createNodeSqliteAdapter } from '../adapters/node';
import {
  getSchemaVersion,
  initializeConnection,
  normalizeLegacyIntegerStorage,
  runMigrations,
} from '../migrate';
import { LEGACY_INTEGER_COLUMNS, SCHEMA_VERSION } from '../schema';

const T0 = 1_700_000_000_000;

/**
 * Insert a session row whose INTEGER-declared columns are stored as REAL.
 *
 * The storage triggers reject this from v11 onward, so the INSERT has to drop
 * them first — which is exactly what a pre-`e8afabfe` writer produced on disk
 * and what v11's "leave existing rows untouched" step preserved.
 */
async function insertLegacyRow(
  adapter: SQLiteAdapter,
  row: {
    id: string;
    durationMs: number;
    startedAt?: number;
    completedAt?: number;
    xp?: number;
    seed?: number;
  },
): Promise<void> {
  await adapter.exec('DROP TRIGGER IF EXISTS trg_game_sessions_integer_storage_insert');
  await adapter.run(
    `INSERT INTO game_sessions (id,game_id,game_version,generator_version,scoring_version,seed,
       difficulty_json,raw_result_json,normalized_result,xp,started_at,completed_at,duration_ms)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      row.id, 'memory', 1, 1, 1, row.seed ?? 1, '{}', '{}', 0.5,
      row.xp ?? 10, row.startedAt ?? T0, row.completedAt ?? T0 + 100, row.durationMs,
    ],
  );
  await adapter.exec(SQL_RESTORE_INSERT_TRIGGER);
}

/** Re-create the v11 INSERT guard the fixture had to drop. */
const SQL_RESTORE_INSERT_TRIGGER = `
  CREATE TRIGGER IF NOT EXISTS trg_game_sessions_integer_storage_insert
  BEFORE INSERT ON game_sessions
  BEGIN
    SELECT CASE
      WHEN typeof(NEW.game_version) <> 'integer'
        OR typeof(NEW.generator_version) <> 'integer'
        OR typeof(NEW.scoring_version) <> 'integer'
        OR typeof(NEW.seed) <> 'integer'
        OR typeof(NEW.xp) <> 'integer'
        OR typeof(NEW.started_at) <> 'integer'
        OR typeof(NEW.completed_at) <> 'integer'
        OR typeof(NEW.duration_ms) <> 'integer'
      THEN RAISE(ABORT, 'game_sessions INTEGER columns must contain integers')
    END;
  END;
`;

async function storageClasses(
  adapter: SQLiteAdapter,
  id: string,
): Promise<Record<string, string>> {
  const row = await adapter.get<Record<string, string>>(
    `SELECT ${LEGACY_INTEGER_COLUMNS.map((c) => `typeof(${c}) AS ${c}`).join(', ')}
     FROM game_sessions WHERE id = ?`,
    [id],
  );
  return row ?? {};
}

describe('WP-02: legacy REAL storage in INTEGER-declared columns', () => {
  it('upgrades a v13 database carrying the historical fractional shape', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    await insertLegacyRow(adapter, { id: 'legacy', durationMs: 27646.5688 });

    expect((await storageClasses(adapter, 'legacy')).duration_ms).toBe('real');

    // Pre-repair this rejects and leaves the database stranded at 13.
    await expect(runMigrations(adapter)).resolves.toBeUndefined();
    expect(await getSchemaVersion(adapter)).toBe(SCHEMA_VERSION);

    const classes = await storageClasses(adapter, 'legacy');
    for (const column of LEGACY_INTEGER_COLUMNS) {
      expect(classes[column]).toBe('integer');
    }
    await adapter.close();
  });

  it('preserves the exact logical values the fixed writer would have stored', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    // The device-observed shape from e8afabfe: a fractional monotonic clock.
    await insertLegacyRow(adapter, {
      id: 'exact',
      durationMs: 27646.568800000474,
      startedAt: T0 + 0.25,
      completedAt: T0 + 27646.818800000474,
      xp: 12.6,
      seed: 987.6,
    });

    await runMigrations(adapter);

    const row = await adapter.get<{
      duration_ms: number; started_at: number; completed_at: number; xp: number; seed: number;
    }>('SELECT duration_ms, started_at, completed_at, xp, seed FROM game_sessions WHERE id = ?', ['exact']);
    // Math.round semantics of the post-fix write boundary.
    expect(row?.duration_ms).toBe(27647);
    expect(row?.started_at).toBe(T0);
    expect(row?.completed_at).toBe(T0 + 27647);
    expect(row?.xp).toBe(13);
    expect(row?.seed).toBe(988);
    // The table CHECK constraints still hold against the rounded pair.
    expect(row!.completed_at).toBeGreaterThanOrEqual(row!.started_at);
    expect(row!.duration_ms).toBeGreaterThanOrEqual(0);
    await adapter.close();
  });

  it('rounds half-way values the same way the write boundary does', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    await insertLegacyRow(adapter, { id: 'half', durationMs: 0.5, xp: 10.5 });
    await runMigrations(adapter);
    const row = await adapter.get<{ duration_ms: number; xp: number }>(
      'SELECT duration_ms, xp FROM game_sessions WHERE id = ?', ['half'],
    );
    // Math.round(0.5) === 1 and Math.round(10.5) === 11; a bare CAST would
    // truncate both to 0 and 10 and silently lose the recorded half-millisecond.
    expect(row?.duration_ms).toBe(1);
    expect(row?.xp).toBe(11);
    await adapter.close();
  });

  it('backfills the completion day for the normalized legacy row', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    const completedAt = new Date(2026, 10, 16, 0, 15).getTime();
    await insertLegacyRow(adapter, {
      id: 'day', durationMs: 100.5, startedAt: completedAt - 100, completedAt,
    });
    await runMigrations(adapter);
    const row = await adapter.get<{ completed_local_date: string; completed_at: number }>(
      'SELECT completed_local_date, completed_at FROM game_sessions WHERE id = ?', ['day'],
    );
    expect(row?.completed_local_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The instant itself is never rewritten by the backfill.
    expect(row?.completed_at).toBe(completedAt);
    await adapter.close();
  });

  it('leaves a clean database completely untouched', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    await adapter.run(
      `INSERT INTO game_sessions (id,game_id,game_version,generator_version,scoring_version,seed,
         difficulty_json,raw_result_json,normalized_result,xp,started_at,completed_at,duration_ms)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ['clean', 'memory', 1, 1, 1, 1, '{}', '{}', 0.5, 10, T0, T0 + 100, 100],
    );
    const before = await adapter.get(
      `SELECT ${LEGACY_INTEGER_COLUMNS.join(', ')} FROM game_sessions WHERE id = ?`, ['clean'],
    );

    const report = await normalizeLegacyIntegerStorage(adapter);
    expect(report).toEqual({ applicable: true, normalizedRows: 0 });

    await runMigrations(adapter);
    // Only the INTEGER-declared columns are compared: v14 legitimately adds
    // the backfilled completed_local_date, which is the migration's purpose.
    const after = await adapter.get(
      `SELECT ${LEGACY_INTEGER_COLUMNS.join(', ')} FROM game_sessions WHERE id = ?`, ['clean'],
    );
    expect(after).toEqual(before);
    await adapter.close();
  });

  it('is a no-op on fresh and already-upgraded databases', async () => {
    const fresh = createNodeSqliteAdapter(':memory:');
    await initializeConnection(fresh);
    expect(await normalizeLegacyIntegerStorage(fresh)).toEqual({
      applicable: false, normalizedRows: 0,
    });

    await runMigrations(fresh);
    expect(await normalizeLegacyIntegerStorage(fresh)).toEqual({
      applicable: false, normalizedRows: 0,
    });
    // A second full open is also a no-op.
    await runMigrations(fresh);
    expect(await getSchemaVersion(fresh)).toBe(SCHEMA_VERSION);
    await fresh.close();
  });

  it('keeps every storage guard in place after the repair', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    await insertLegacyRow(adapter, { id: 'guarded', durationMs: 100.5 });
    await runMigrations(adapter);

    const triggers = await adapter.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'trigger'",
    );
    const names = triggers.map((t) => t.name);
    expect(names).toContain('trg_game_sessions_integer_storage_insert');
    expect(names).toContain('trg_game_sessions_integer_storage_update');

    // The guard still rejects a new non-integer write: the repair normalized
    // storage, it did not weaken the boundary.
    await expect(
      adapter.run(
        `INSERT INTO game_sessions (id,game_id,game_version,generator_version,scoring_version,seed,
           difficulty_json,raw_result_json,normalized_result,xp,started_at,completed_at,duration_ms)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ['bad', 'memory', 1, 1, 1, 1, '{}', '{}', 0.5, 10, T0, T0 + 100, 100.5],
      ),
    ).rejects.toThrow(/must contain integers/);
    await adapter.close();
  });

  it('reports how many rows it normalized without exposing row contents', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    await insertLegacyRow(adapter, { id: 'a', durationMs: 1.5 });
    await insertLegacyRow(adapter, { id: 'b', durationMs: 2.5 });
    await adapter.run(
      `INSERT INTO game_sessions (id,game_id,game_version,generator_version,scoring_version,seed,
         difficulty_json,raw_result_json,normalized_result,xp,started_at,completed_at,duration_ms)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ['c', 'memory', 1, 1, 1, 1, '{}', '{}', 0.5, 10, T0, T0 + 100, 100],
    );

    const report = await normalizeLegacyIntegerStorage(adapter);
    expect(report.applicable).toBe(true);
    expect(report.normalizedRows).toBe(2);
    // Idempotent: a replay finds nothing left to repair.
    expect((await normalizeLegacyIntegerStorage(adapter)).normalizedRows).toBe(0);
    await adapter.close();
  });

  it('refuses a non-numeric value instead of silently casting it to zero', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    await adapter.exec('DROP TRIGGER IF EXISTS trg_game_sessions_integer_storage_insert');
    await adapter.run(
      `INSERT INTO game_sessions (id,game_id,game_version,generator_version,scoring_version,seed,
         difficulty_json,raw_result_json,normalized_result,xp,started_at,completed_at,duration_ms)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ['corrupt', 'memory', 1, 1, 1, 1, '{}', '{}', 0.5, 10, T0, T0 + 100, 'not-a-number'],
    );

    // A numeric cast would rewrite this as 0 and invent data.
    await expect(runMigrations(adapter)).rejects.toThrow(/non-numeric/);
    expect(await getSchemaVersion(adapter)).toBe(13);
    await adapter.close();
  });

  it('upgrades from every version that can hold the legacy shape', async () => {
    // v1..v10 predate the storage triggers entirely; v11..v13 preserve them.
    for (const start of [1, 5, 10, 11, 12, 13]) {
      const adapter = createNodeSqliteAdapter(':memory:');
      await initializeConnection(adapter);
      await runMigrations(adapter, { targetVersion: start });
      await insertLegacyRow(adapter, { id: `from-v${start}`, durationMs: 100.5 });

      await expect(runMigrations(adapter)).resolves.toBeUndefined();
      expect(await getSchemaVersion(adapter)).toBe(SCHEMA_VERSION);
      const classes = await storageClasses(adapter, `from-v${start}`);
      expect(classes.duration_ms).toBe('integer');
      const day = await adapter.get<{ completed_local_date: string }>(
        'SELECT completed_local_date FROM game_sessions WHERE id = ?', [`from-v${start}`],
      );
      expect(day?.completed_local_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      await adapter.close();
    }
  });

  it('survives an interrupted upgrade and completes on retry', async () => {
    const adapter = createNodeSqliteAdapter(':memory:');
    await initializeConnection(adapter);
    await runMigrations(adapter, { targetVersion: 13 });
    await insertLegacyRow(adapter, { id: 'retry', durationMs: 100.5 });

    // Simulate an upgrade that died after the repair but before v14 committed.
    await normalizeLegacyIntegerStorage(adapter);
    await adapter.exec('PRAGMA user_version = 13');

    await expect(runMigrations(adapter)).resolves.toBeUndefined();
    expect(await getSchemaVersion(adapter)).toBe(SCHEMA_VERSION);
    expect((await storageClasses(adapter, 'retry')).duration_ms).toBe('integer');
    await adapter.close();
  });
});
