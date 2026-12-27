import type {
  AppDatabase,
  DomainRating,
  GameAggregate,
  GameSessionRecord,
  RatingHistoryEntry,
} from '@/db';

import { sessionRecordFromProjection, tryLoadProjectedSessionRows } from './projections';

export const ALL_SESSIONS_LIMIT = 1_000_000;

export interface ProgressSnapshot {
  ratings: DomainRating[];
  ratingHistory: RatingHistoryEntry[];
  sessions: GameSessionRecord[];
  aggregates: GameAggregate[];
  totalXp: number;
  balance: number;
}

export async function loadProgressSnapshot(
  db: AppDatabase,
  throughMs?: number,
): Promise<ProgressSnapshot> {
  const [ratings, ratingHistory, projectedSessions, aggregates, sessionXp, awardsXp, balance] =
    await Promise.all([
      db.ratings.getRatings(),
      db.ratings.getHistory(ALL_SESSIONS_LIMIT, throughMs),
      tryLoadProjectedSessionRows(db, null, ALL_SESSIONS_LIMIT, throughMs),
      db.sessions.getAggregates(throughMs),
      db.sessions.getTotalXp(throughMs),
      db.xpAwards.getTotalAwardedXp(throughMs),
      db.ledger.getBalance(),
    ]);
  const sessions =
    projectedSessions !== null
      ? projectedSessions.map(sessionRecordFromProjection)
      : await db.sessions.listRecent(ALL_SESSIONS_LIMIT, throughMs);
  return { ratings, ratingHistory, sessions, aggregates, totalXp: sessionXp + awardsXp, balance };
}

export async function loadGameSessions(
  db: AppDatabase,
  gameId: string,
  throughMs?: number,
): Promise<GameSessionRecord[]> {
  const projected = await tryLoadProjectedSessionRows(
    db,
    gameId,
    ALL_SESSIONS_LIMIT,
    throughMs,
  );
  if (projected !== null) {
    return projected.map(sessionRecordFromProjection);
  }
  return db.sessions.listByGame(gameId, ALL_SESSIONS_LIMIT, throughMs);
}
