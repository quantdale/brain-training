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
  storageBytes: number;
}

export async function countLocalData(
  db: AppDatabase,
): Promise<LocalDataCounts> {
  return db.transaction(async (txn) => {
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

export async function wipeLocalData(db: AppDatabase): Promise<void> {
  await db.transaction(clearLocalDataInTransaction);
}
