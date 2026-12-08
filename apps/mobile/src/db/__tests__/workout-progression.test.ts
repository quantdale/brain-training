import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type { SQLiteAdapter } from '../adapter';
import { getSchemaVersion, runMigrations } from '../migrate';
import { SCHEMA_VERSION } from '../schema';
import type { SQLiteValue } from '../types';
import { WorkoutRepository, reconcileWorkoutPositions } from '../workout';
import { SessionRepository } from '../sessions';
import { createMigratedDb } from './helpers';

const DAY = '2026-11-16';
const T0 = new Date(2026, 10, 16, 9).getTime();
let adapter: SQLiteAdapter;
let workouts: WorkoutRepository;

async function session(id: string, gameId: string, completedAt: number, instanceKey: string | null) {
  await new SessionRepository(adapter).completeSession({ session: {
    id, gameId, completedAt, startedAt: completedAt - 1, durationMs: 1,
    gameVersion: 1, generatorVersion: 1, scoringVersion: 1, seed: 1,
    difficulty: {}, normalizedResult: 0.5, xp: 7,
    rawResult: instanceKey ? { workoutProvenance: { instanceKey, legIndex: 0, gameId } } : {},
  } });
}

beforeEach(async () => {
  adapter = await createMigratedDb();
  workouts = new WorkoutRepository(adapter, () => T0);
});
afterEach(async () => { await adapter.close(); });

describe('workout progression audit regressions', () => {
  it('reconciles all eleven active instances without starving older rows or revisiting moved rows', async () => {
    const keys = Array.from({ length: 11 }, (_, i) => `${DAY}::probe-${i}::short`);
    for (const [i, key] of keys.entries()) {
      await workouts.getOrCreate(key, { gameIds: i === 0 ? ['a'] : ['a', 'b'] });
      await adapter.run('UPDATE workout_instances SET updated_at = ? WHERE date = ?', [T0 + i, key]);
      // Seed legacy/restored lagged session rows directly (completeSession now
      // advances atomically in-tx, so boot reconciliation targets legacy rows).
      await adapter.run(
        `INSERT INTO game_sessions
          (id, game_id, game_version, generator_version, scoring_version, seed,
           difficulty_json, raw_result_json, normalized_result, xp, started_at,
           completed_at, duration_ms)
         VALUES (?, 'a', 1, 1, 1, 1, '{}', ?, 0.5, 7, ?, ?, 1)`,
        [
          `s-${i}`,
          JSON.stringify({ workoutProvenance: { instanceKey: key, legIndex: 0, gameId: 'a' } }),
          T0,
          T0 + 1,
        ],
      );
    }
    expect(await reconcileWorkoutPositions(adapter, () => T0 + 100)).toBe(11);
    for (const key of keys) expect((await workouts.getByDate(key))?.currentIndex).toBe(1);
    expect(await reconcileWorkoutPositions(adapter)).toBe(0);
  });

  it('does not settle a final leg from provenance naming another physical game', async () => {
    await workouts.getOrCreate(DAY, { gameIds: ['a', 'b', 'c', 'd'] });
    await workouts.skipToLeg(DAY, 3);
    await session('mismatch', 'a', T0 + 1, null);
    // Imported opaque raw results can disagree with the physical session game.
    await adapter.run('UPDATE game_sessions SET raw_result_json = ? WHERE id = ?', [
      JSON.stringify({ workoutProvenance: { instanceKey: DAY, legIndex: 3, gameId: 'd' } }), 'mismatch',
    ]);
    expect(await reconcileWorkoutPositions(adapter)).toBe(0);
    expect(await workouts.getByDate(DAY)).toMatchObject({ status: 'active', currentIndex: 3 });
  });

  it.each([false, true])('bounds summary rows to requested keys and local fallback windows (JSON1 unavailable: %s)', async (withoutJson) => {
    await workouts.getOrCreate(DAY, { gameIds: ['a'] });
    await workouts.advance(DAY);
    for (let i = 0; i < 100; i += 1) await session(`old-${i}`, 'a', T0 - 86_400_000, `2026-11-15::other-${i}::short`);
    // Even a recent foreign owner must not enter the projection.
    await session('foreign-recent', 'a', T0 + 1, '2026-11-16::other::short');
    await session('future-standalone', 'a', new Date(2026, 10, 17, 1).getTime(), null);
    await session('fallback', 'a', T0 + 2, null);
    await session('clock-backward-owner', 'a', T0 - 1000, DAY);
    const realAll = adapter.all.bind(adapter);
    const projected: number[] = [];
    adapter.all = async <T>(sql: string, params?: SQLiteValue[]): Promise<T[]> => {
      if (withoutJson && sql.includes('AS workout_provenance')) throw new Error('no such function: json_extract');
      const rows = await realAll<T>(sql, params);
      if (sql.includes('rowid AS persisted_order')) projected.push(rows.length);
      return rows;
    };
    const summary = await workouts.getWorkoutSummary(DAY);
    expect(summary?.outcomes[0].session?.completedAt).toBe(withoutJson ? T0 + 2 : T0 - 1000);
    // The bounded same-day candidate branch may include a foreign owner;
    // summary matching still rejects it. Without JSON1 only time is available.
    expect(projected).toEqual([withoutJson ? 2 : 3]);
  });

  it('reconciles active workout legs accurately on deep histories (>550 sessions) using the v16 provenance index', async () => {
    // Verify schema v16 migration & replay safety.
    expect(SCHEMA_VERSION).toBe(16);
    expect(await getSchemaVersion(adapter)).toBe(16);
    await adapter.exec('PRAGMA user_version = 15');
    await runMigrations(adapter);
    expect(await getSchemaVersion(adapter)).toBe(16);

    // Verify the v16 expression index exists and is used by EXPLAIN QUERY PLAN.
    const indexRow = await adapter.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_game_sessions_workout_instance'",
    );
    expect(indexRow?.name).toBe('idx_game_sessions_workout_instance');

    const planRows = await adapter.all<{ detail: string }>(
      `EXPLAIN QUERY PLAN
       SELECT json_extract(raw_result_json, '$.workoutProvenance.legIndex') AS leg_index,
              game_id,
              json_extract(raw_result_json, '$.workoutProvenance.gameId') AS provenance_game_id
         FROM game_sessions
        WHERE (CASE
                 WHEN json_valid(raw_result_json) THEN json_extract(raw_result_json, '$.workoutProvenance.instanceKey')
                 ELSE NULL
               END) = ?`,
      [DAY],
    );
    const planText = planRows.map((r) => r.detail).join(' | ');
    expect(planText).toContain('idx_game_sessions_workout_instance');

    // Create an active 3-leg workout, insert >550 sessions carrying the SAME
    // instanceKey (e.g. legacy retries/noise plus valid legs placed after row 550)
    // so an old `LIMIT 500` query would have dropped the valid settlements.
    await workouts.getOrCreate(DAY, { gameIds: ['a', 'b', 'c'] });
    await adapter.transaction(async (txn) => {
      for (let i = 0; i < 560; i += 1) {
        const ts = T0 + i * 10;
        await txn.run(
          `INSERT INTO game_sessions
            (id, game_id, game_version, generator_version, scoring_version, seed,
             difficulty_json, raw_result_json, normalized_result, xp, started_at,
             completed_at, duration_ms)
           VALUES (?, ?, 1, 1, 1, ?, '{}', ?, 0.5, 5, ?, ?, 10)`,
          [
            `noise-${i}`,
            'other-game',
            i + 1,
            JSON.stringify({
              workoutProvenance: { instanceKey: DAY, legIndex: 99, gameId: 'other-game' },
            }),
            ts - 10,
            ts,
          ],
        );
      }
      // Valid owning sessions for legs 0 and 1 placed AFTER 560 earlier rows.
      await txn.run(
        `INSERT INTO game_sessions
          (id, game_id, game_version, generator_version, scoring_version, seed,
           difficulty_json, raw_result_json, normalized_result, xp, started_at,
           completed_at, duration_ms)
         VALUES (?, ?, 1, 1, 1, ?, '{}', ?, 0.8, 10, ?, ?, 10)`,
        [
          'valid-leg-0',
          'a',
          1000,
          JSON.stringify({
            workoutProvenance: { instanceKey: DAY, legIndex: 0, gameId: 'a' },
          }),
          T0 + 10_000,
          T0 + 10_010,
        ],
      );
      await txn.run(
        `INSERT INTO game_sessions
          (id, game_id, game_version, generator_version, scoring_version, seed,
           difficulty_json, raw_result_json, normalized_result, xp, started_at,
           completed_at, duration_ms)
         VALUES (?, ?, 1, 1, 1, ?, '{}', ?, 0.9, 10, ?, ?, 10)`,
        [
          'valid-leg-1',
          'b',
          1001,
          JSON.stringify({
            workoutProvenance: { instanceKey: DAY, legIndex: 1, gameId: 'b' },
          }),
          T0 + 10_020,
          T0 + 10_030,
        ],
      );
    });

    expect(await reconcileWorkoutPositions(adapter, () => T0 + 20_000)).toBe(1);
    const after = await workouts.getByDate(DAY);
    expect(after).toMatchObject({ status: 'active', currentIndex: 2 });
  });
});
