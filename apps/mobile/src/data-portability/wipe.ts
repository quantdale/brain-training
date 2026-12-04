/**
 * Local-data deletion workflow (constitution §7: "complete deletion with
 * backup offered first"). The destructive clear is transactionally safe and
 * re-enables append-only triggers even on failure. The UI is responsible for
 * the explicit confirmation semantics (e.g. type-to-confirm) — this module
 * only performs the irreversible clear once asked.
 */

import { LOCAL_PROFILE_ID, type AppDatabase } from "@/db";
import { clearLocalDataInTransaction } from "./triggers";

export interface LocalDataCounts {
  gameSessions: number;
  domainRatings: number;
  ratingHistory: number;
  currencyLedger: number;
  gameFavorites: number;
  xpAwards: number;
  tutorialState: number;
  workoutInstances: number;
  questDefinitions: number;
  questProgress: number;
  achievementDefinitions: number;
  achievementUnlocks: number;
  hasProfile: boolean;
  /**
   * On-disk database size in bytes (Campaign 014 W13 storage visibility):
   * `page_count × page_size` via PRAGMA, so the Data Management screen can
   * show how much local space the store actually occupies. 0 when the
   * backend cannot report it.
   */
  storageBytes: number;
}

/**
 * Count everything that `wipeLocalData` would remove (for confirmation UI).
 * Uses raw `COUNT(*)` per table rather than repository list calls so the
 * numbers stay EXACT for large stores (repository lists cap at a limit and
 * would undercount, e.g. a user with more than 10k sessions).
 */
export async function countLocalData(
  db: AppDatabase,
): Promise<LocalDataCounts> {
  return db.transaction(async (txn) => {
    // One native bridge call for the entire count snapshot. Scalar subqueries
    // keep SQLite's table counts exact without joining or materializing rows.
    const counts = await txn.get<Omit<LocalDataCounts, 'hasProfile' | 'storageBytes'> & { hasProfile: number }>(`
      SELECT
        (SELECT COUNT(*) FROM game_sessions) AS gameSessions,
        (SELECT COUNT(*) FROM domain_ratings) AS domainRatings,
        (SELECT COUNT(*) FROM rating_history) AS ratingHistory,
        (SELECT COUNT(*) FROM currency_ledger) AS currencyLedger,
        (SELECT COUNT(*) FROM game_favorites) AS gameFavorites,
        (SELECT COUNT(*) FROM xp_awards) AS xpAwards,
        (SELECT COUNT(*) FROM tutorial_state) AS tutorialState,
        (SELECT COUNT(*) FROM workout_instances) AS workoutInstances,
        (SELECT COUNT(*) FROM quests) AS questDefinitions,
        (SELECT COUNT(*) FROM quest_progress) AS questProgress,
        (SELECT COUNT(*) FROM achievements) AS achievementDefinitions,
        (SELECT COUNT(*) FROM achievement_unlocks) AS achievementUnlocks,
        EXISTS(SELECT 1 FROM profile WHERE id = ?) AS hasProfile
    `, [LOCAL_PROFILE_ID]);
    if (!counts) throw new Error('SQLite did not return the local data counts');
    // Storage visibility (Campaign 014): page metrics never throw the count
    // pass — a backend without PRAGMA support degrades to 0 bytes.
    let storageBytes = 0;
    try {
      const pages = await txn.get<{ page_count: number }>("PRAGMA page_count");
      const size = await txn.get<{ page_size: number }>("PRAGMA page_size");
      storageBytes = (pages?.page_count ?? 0) * (size?.page_size ?? 0);
    } catch {
      storageBytes = 0;
    }
    return { ...counts, hasProfile: counts.hasProfile === 1, storageBytes };
  });
}

/**
 * Irreversibly delete all local user data. Runs inside one transaction; on
 * failure the data is left intact. Append-only DELETE triggers are disabled
 * for the clear only and re-enabled even when the transaction rolls back.
 */
export async function wipeLocalData(db: AppDatabase): Promise<void> {
  await db.transaction(clearLocalDataInTransaction);
}
