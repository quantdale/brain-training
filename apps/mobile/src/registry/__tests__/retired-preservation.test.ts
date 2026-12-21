/**
 * Backward-compatibility & retired-game data preservation regression tests.
 *
 * Exercises the real in-memory SQLite backend (`createNodeSqliteAdapter`) with
 * all 16 schema migrations, tombstone metadata resolution for all 20 retired
 * games (7 prior + 13 newly retired/merged), pre-upgrade workout reconciliation
 * via `db.workouts.reconcile(...)`, and full backup export -> dry-run preview
 * -> apply import round-trips (`replace` and `merge`) with zero data loss.
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import {
  applyImport,
  exportLocalData,
  parseAndValidateBackup,
  previewImport,
  serializeBackup,
} from '@/data-portability';
import {
  AppDatabase,
  MIGRATIONS,
  SCHEMA_VERSION,
  getSchemaVersion,
  initializeConnection,
  runMigrations,
  type SQLiteAdapter,
} from '@/db';
import { createNodeSqliteAdapter } from '@/db/adapters/node';
import {
  RETIRED_GAME_METADATA,
  getPlayableGames,
  registerGameDefinitions,
  resolveGameMetadata,
  setRetiredGameMetadataForTests,
} from '@/registry/registry';
import { registry as generatedRegistry } from '@/registry/registry.generated';

const FIXED_T0 = 1_760_000_000_000;

const PRIOR_RETIRED_IDS = [
  'memory-pattern-tap-back',
  'memory-sequence-memory',
  'speed-color-match',
  'language-word-match',
  'flexibility-cue-shift',
  'flexibility-rule-flip',
  'spatial-transform-match',
] as const;

const NEWLY_RETIRED_IDS = [
  'attention-odd-one-out',
  'spatial-coordinate-turn',
  'flexibility-task-switch',
  'memory-running-order',
  'attention-target-count',
  'speed-quick-compare',
  'speed-reaction-time',
  'speed-tap-rush',
  'math-missing-operator',
  'language-word-scramble',
  'language-sentence-builder',
  'language-word-chain',
  'logic-order-path',
] as const;

const NEWLY_MERGED_SUCCESSORS: Readonly<Record<string, string>> = {
  'attention-odd-one-out': 'attention-visual-search',
  'spatial-coordinate-turn': 'spatial-grid-nav',
  'flexibility-task-switch': 'flexibility-must-sort',
};

const SAMPLED_RETIRED_IDS = [
  'speed-reaction-time',
  'attention-odd-one-out',
  'language-word-scramble',
  'spatial-coordinate-turn',
  'flexibility-task-switch',
  'logic-order-path',
] as const;

async function openMigratedAppDb(): Promise<{ db: AppDatabase; adapter: SQLiteAdapter }> {
  const adapter = createNodeSqliteAdapter(':memory:');
  await initializeConnection(adapter);
  await runMigrations(adapter);
  const db = new AppDatabase(adapter, { now: () => FIXED_T0 });
  await db.profile.ensureExists();
  return { db, adapter };
}

describe('retired-game backward compatibility & SQLite preservation', () => {
  const openAdapters: SQLiteAdapter[] = [];

  beforeEach(() => {
    setRetiredGameMetadataForTests(null);
    registerGameDefinitions(generatedRegistry);
  });

  afterEach(async () => {
    setRetiredGameMetadataForTests(null);
    registerGameDefinitions([]);
    while (openAdapters.length > 0) {
      const adapter = openAdapters.pop();
      await adapter?.close().catch(() => {});
    }
  });

  it('resolves real titles & domains for all 20 retired tombstones and valid active successors for all merged games', () => {
    expect(SCHEMA_VERSION).toBe(16);
    expect(MIGRATIONS).toHaveLength(16);

    const allTombstoneIds = Object.keys(RETIRED_GAME_METADATA);
    expect(allTombstoneIds).toHaveLength(20);
    expect(PRIOR_RETIRED_IDS).toHaveLength(7);
    expect(NEWLY_RETIRED_IDS).toHaveLength(13);

    const playable = getPlayableGames();
    const playableIdSet = new Set(playable.map((game) => game.id));
    expect(playable.length).toBeGreaterThan(0);

    for (const id of [...PRIOR_RETIRED_IDS, ...NEWLY_RETIRED_IDS]) {
      expect(playableIdSet.has(id)).toBe(false);

      const resolved = resolveGameMetadata(id);
      expect(resolved).toBeDefined();
      expect(resolved?.retired).toBe(true);
      expect(resolved?.id).toBe(id);
      expect(resolved?.name.trim().length).toBeGreaterThan(0);
      expect(resolved?.primaryCategory.trim().length).toBeGreaterThan(0);
      expect(resolved?.definition).toBeUndefined();

      if (resolved?.supersededByGameId !== undefined) {
        expect(playableIdSet.has(resolved.supersededByGameId)).toBe(true);
        const successor = resolveGameMetadata(resolved.supersededByGameId);
        expect(successor?.retired).toBe(false);
        expect(successor?.definition?.id).toBe(resolved.supersededByGameId);
      }
    }

    // Explicitly verify all 3 Campaign-081 merged IDs map to their active successors.
    for (const [mergedId, expectedSuccessor] of Object.entries(NEWLY_MERGED_SUCCESSORS)) {
      const resolved = resolveGameMetadata(mergedId);
      expect(resolved?.supersededByGameId).toBe(expectedSuccessor);
      expect(playableIdSet.has(expectedSuccessor)).toBe(true);
    }
  });

  it('safely reconciles pre-upgrade active workouts containing retired IDs without losing completed legs', async () => {
    const { db, adapter } = await openMigratedAppDb();
    openAdapters.push(adapter);
    expect(await getSchemaVersion(adapter)).toBe(SCHEMA_VERSION);

    const eligibleIds = getPlayableGames().map((g) => g.id);
    const eligibleSet = new Set(eligibleIds);

    // Pre-upgrade active daily workout:
    //  - legs 0..1 already completed (retired games)
    //  - leg 2 active playable game ('memory')
    //  - legs 3..4 unplayed retired games
    const activeDate = '2026-10-20';
    const completedDate = '2026-10-19';
    await db.transaction(async (txn) => {
      await txn.run(
        `INSERT INTO workout_instances
          (date, game_ids_json, status, current_index, skipped_indices_json, reroll_attempt, seed_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          activeDate,
          JSON.stringify([
            'speed-reaction-time',
            'attention-odd-one-out',
            'memory',
            'flexibility-task-switch',
            'logic-order-path',
          ]),
          'active',
          2,
          '[]',
          0,
          1,
          FIXED_T0,
          FIXED_T0,
        ],
      );
      await txn.run(
        `INSERT INTO workout_instances
          (date, game_ids_json, status, current_index, skipped_indices_json, reroll_attempt, seed_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          completedDate,
          JSON.stringify([
            'language-word-scramble',
            'spatial-coordinate-turn',
            'flexibility-task-switch',
          ]),
          'completed',
          3,
          '[]',
          0,
          1,
          FIXED_T0 - 86_400_000,
          FIXED_T0 - 86_400_000,
        ],
      );
    });

    const reconciledActive = await db.workouts.reconcile(activeDate, eligibleIds);
    expect(reconciledActive).not.toBeNull();
    expect(reconciledActive?.status).toBe('active');
    expect(reconciledActive?.currentIndex).toBe(2);
    expect(reconciledActive?.gameIds).toHaveLength(5);
    // Completed prefix is preserved verbatim even though those games retired.
    expect(reconciledActive?.gameIds.slice(0, 2)).toEqual([
      'speed-reaction-time',
      'attention-odd-one-out',
    ]);
    // Current playable leg remains intact and retired future legs are replaced with eligible active games.
    expect(reconciledActive?.gameIds[2]).toBe('memory');
    for (const unplayedId of reconciledActive!.gameIds.slice(2)) {
      expect(eligibleSet.has(unplayedId)).toBe(true);
    }
    expect(new Set(reconciledActive!.gameIds).size).toBe(5);

    // Persisted row matches reconciled state.
    const persistedActive = await db.workouts.getByDate(activeDate);
    expect(persistedActive?.gameIds).toEqual(reconciledActive?.gameIds);
    expect(persistedActive?.currentIndex).toBe(2);

    // Completed historical workout retains its retired game IDs verbatim.
    const reconciledCompleted = await db.workouts.reconcile(completedDate, eligibleIds);
    expect(reconciledCompleted?.status).toBe('completed');
    expect(reconciledCompleted?.currentIndex).toBe(3);
    expect(reconciledCompleted?.gameIds).toEqual([
      'language-word-scramble',
      'spatial-coordinate-turn',
      'flexibility-task-switch',
    ]);
  });

  it('round-trips historical retired-game sessions, workouts, and favorites through export, previewImport dry-run, and applyImport without data loss', async () => {
    const { db: srcDb, adapter: srcAdapter } = await openMigratedAppDb();
    openAdapters.push(srcAdapter);
    expect(await getSchemaVersion(srcAdapter)).toBe(16);

    // Seed historical sessions, workouts, and favorites referencing newly retired game IDs.
    await srcDb.transaction(async (txn) => {
      for (let i = 0; i < SAMPLED_RETIRED_IDS.length; i += 1) {
        const gameId = SAMPLED_RETIRED_IDS[i];
        const startedAt = FIXED_T0 + i * 60_000;
        const completedAt = startedAt + 32_000;
        await txn.run(
          `INSERT INTO game_sessions
            (id, game_id, game_version, generator_version, scoring_version, seed, difficulty_json, raw_result_json, normalized_result, xp, started_at, completed_at, duration_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `retired-sess-${i + 1}`,
            gameId,
            1,
            1,
            1,
            100 + i,
            JSON.stringify({ level: 'normal', challengeRating: 0.5 }),
            JSON.stringify({ score: 400 + i * 50, accuracy: 0.9 }),
            0.85,
            30 + i,
            startedAt,
            completedAt,
            32_000,
          ],
        );
        await txn.run('INSERT INTO game_favorites (game_id, created_at) VALUES (?, ?)', [
          gameId,
          FIXED_T0 + i * 1_000,
        ]);
      }

      await txn.run(
        `INSERT INTO workout_instances
          (date, game_ids_json, status, current_index, skipped_indices_json, reroll_attempt, seed_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          '2026-10-18',
          JSON.stringify(['speed-reaction-time', 'attention-odd-one-out', 'logic-order-path']),
          'completed',
          3,
          '[]',
          0,
          1,
          FIXED_T0,
          FIXED_T0 + 5_000,
        ],
      );
      await txn.run(
        `INSERT INTO workout_instances
          (date, game_ids_json, status, current_index, skipped_indices_json, reroll_attempt, seed_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          '2026-10-20',
          JSON.stringify([
            'language-word-scramble',
            'spatial-coordinate-turn',
            'flexibility-task-switch',
          ]),
          'active',
          1,
          '[]',
          0,
          1,
          FIXED_T0 + 10_000,
          FIXED_T0 + 10_000,
        ],
      );
    });

    const envelope = await exportLocalData(srcDb, {
      now: () => FIXED_T0 + 500_000,
      appVersion: '2.1.0',
    });
    const backupText = serializeBackup(envelope);

    // Dry-run preview on a fresh DB must succeed cleanly and leave the target DB untouched.
    const { db: replaceTarget, adapter: replaceAdapter } = await openMigratedAppDb();
    openAdapters.push(replaceAdapter);

    const replacePreview = await previewImport(replaceTarget, backupText, 'replace');
    expect(replacePreview.valid).toBe(true);
    expect(replacePreview.error).toBeUndefined();
    expect(replacePreview.meta.counts.gameSessions).toBe(SAMPLED_RETIRED_IDS.length);
    expect(replacePreview.meta.counts.gameFavorites).toBe(SAMPLED_RETIRED_IDS.length);
    expect(replacePreview.meta.counts.workoutInstances).toBe(2);
    expect(replacePreview.counters.sessionsAdded).toBe(SAMPLED_RETIRED_IDS.length);
    expect(await replaceTarget.sessions.listRecent(20)).toHaveLength(0);
    expect(await replaceTarget.favorites.listFavoriteGameIds()).toHaveLength(0);
    expect(await replaceTarget.workouts.listRecent(20)).toHaveLength(0);

    // Apply replace import and assert zero data loss across all 3 tables.
    const parsed = parseAndValidateBackup(backupText);
    const replaceResult = await applyImport(replaceTarget, parsed, 'replace');
    expect(replaceResult.sessionsAdded).toBe(SAMPLED_RETIRED_IDS.length);

    const restoredSessions = await replaceTarget.sessions.listRecent(20);
    expect(restoredSessions).toHaveLength(SAMPLED_RETIRED_IDS.length);
    for (let i = 0; i < SAMPLED_RETIRED_IDS.length; i += 1) {
      const gameId = SAMPLED_RETIRED_IDS[i];
      const session = await replaceTarget.sessions.getById(`retired-sess-${i + 1}`);
      expect(session?.gameId).toBe(gameId);
      expect(session?.normalizedResult).toBe(0.85);
      expect(session?.xp).toBe(30 + i);
      expect(session?.rawResult).toEqual({ score: 400 + i * 50, accuracy: 0.9 });
      // Every restored historical session still resolves human title & primary domain.
      const meta = resolveGameMetadata(gameId);
      expect(meta?.retired).toBe(true);
      expect(meta?.name.length).toBeGreaterThan(0);
    }

    const restoredFavorites = await replaceTarget.favorites.listFavoriteGameIds();
    expect(new Set(restoredFavorites)).toEqual(new Set(SAMPLED_RETIRED_IDS));

    const restoredCompletedWorkout = await replaceTarget.workouts.getByDate('2026-10-18');
    expect(restoredCompletedWorkout?.status).toBe('completed');
    expect(restoredCompletedWorkout?.gameIds).toEqual([
      'speed-reaction-time',
      'attention-odd-one-out',
      'logic-order-path',
    ]);

    const restoredActiveWorkout = await replaceTarget.workouts.getByDate('2026-10-20');
    expect(restoredActiveWorkout?.status).toBe('active');
    expect(restoredActiveWorkout?.currentIndex).toBe(1);
    expect(restoredActiveWorkout?.gameIds).toEqual([
      'language-word-scramble',
      'spatial-coordinate-turn',
      'flexibility-task-switch',
    ]);

    // Dry-run + apply in merge mode alongside an existing active-game session.
    const { db: mergeTarget, adapter: mergeAdapter } = await openMigratedAppDb();
    openAdapters.push(mergeAdapter);
    await mergeTarget.transaction(async (txn) => {
      await txn.run(
        `INSERT INTO game_sessions
          (id, game_id, game_version, generator_version, scoring_version, seed, difficulty_json, raw_result_json, normalized_result, xp, started_at, completed_at, duration_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'active-sess-1',
          'memory',
          1,
          1,
          1,
          7,
          JSON.stringify({ level: 'normal' }),
          JSON.stringify({ score: 900 }),
          0.95,
          40,
          FIXED_T0 + 900_000,
          FIXED_T0 + 930_000,
          30_000,
        ],
      );
    });

    const mergePreview = await previewImport(mergeTarget, backupText, 'merge');
    expect(mergePreview.valid).toBe(true);
    expect(mergePreview.counters.sessionsAdded).toBe(SAMPLED_RETIRED_IDS.length);
    // Dry-run left only the pre-existing active session in mergeTarget.
    expect(await mergeTarget.sessions.listRecent(20)).toHaveLength(1);

    await applyImport(mergeTarget, parsed, 'merge');
    expect(await mergeTarget.sessions.listRecent(20)).toHaveLength(SAMPLED_RETIRED_IDS.length + 1);
    expect((await mergeTarget.sessions.getById('active-sess-1'))?.gameId).toBe('memory');
    expect(new Set(await mergeTarget.favorites.listFavoriteGameIds())).toEqual(
      new Set(SAMPLED_RETIRED_IDS),
    );
  });
});
