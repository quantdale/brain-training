import type { AppDatabase, GameSessionRecord, SQLiteAdapter, SQLiteValue } from '@/db';
import {
  DIFFICULTY_LEVEL_PARAMS,
  PROJECTED_SESSIONS_ALL_SQL,
  PROJECTED_SESSIONS_BY_GAME_SQL,
  type SessionProgressRow,
} from '@/db/sessions';
import { trackProgressSnapshotLoad } from '@/sdk/perf';

export { DIFFICULTY_LEVEL_PARAMS, PROJECTED_SESSIONS_ALL_SQL, PROJECTED_SESSIONS_BY_GAME_SQL };
export type ProjectedSessionRow = SessionProgressRow;

let jsonFunctionsSupported: boolean | null = null;

async function supportsJsonFunctions(txn: SQLiteAdapter): Promise<boolean> {
  if (jsonFunctionsSupported !== null) {
    return jsonFunctionsSupported;
  }
  try {
    await txn.get("SELECT json_valid('{}') AS ok");
    jsonFunctionsSupported = true;
  } catch {
    jsonFunctionsSupported = false;
  }
  return jsonFunctionsSupported;
}

export async function tryLoadProjectedSessionRows(
  db: AppDatabase,
  gameId: string | null,
  limit: number,
  throughMs?: number,
): Promise<ProjectedSessionRow[] | null> {
  if (throughMs !== undefined && !Number.isSafeInteger(throughMs)) {
    throw new Error('projection upper bound must be a safe integer');
  }
  const measure = trackProgressSnapshotLoad();
  try {
    const rows =
      gameId === null
        ? await db.sessions.listProgressProjection(limit, throughMs)
        : await db.sessions.listProgressProjectionByGame(gameId, limit, throughMs);
    measure.end({ outcome: 'rows', path: 'repository', rowCount: rows.length });
    return rows;
  } catch {
  }
  try {
    const rows = await db.transaction(async (txn) => {
      if (!(await supportsJsonFunctions(txn))) {
        return null;
      }
      const params: SQLiteValue[] = [
        ...DIFFICULTY_LEVEL_PARAMS,
        ...DIFFICULTY_LEVEL_PARAMS,
        ...(gameId === null ? [] : [gameId]),
        ...(throughMs === undefined ? [] : [throughMs]),
        limit,
      ];
      let sql = gameId === null ? PROJECTED_SESSIONS_ALL_SQL : PROJECTED_SESSIONS_BY_GAME_SQL;
      if (throughMs !== undefined) {
        sql = sql.replace(
          "  ORDER BY",
          gameId === null
            ? "  WHERE completed_at <= ?\n  ORDER BY"
            : "  AND completed_at <= ?\n  ORDER BY",
        );
      }
      return txn.all<ProjectedSessionRow>(sql, params);
    });
    measure.end({
      outcome: rows === null ? 'fallback' : 'rows',
      path: 'transaction',
      rowCount: rows === null ? 0 : rows.length,
    });
    return rows;
  } catch {
    measure.end({ outcome: 'error', path: 'none' });
    return null;
  }
}

export function sessionRecordFromProjection(row: ProjectedSessionRow): GameSessionRecord {
  let rawResult: Record<string, number> | null = null;
  if (row.mScore !== null || row.mAccuracy !== null || row.mReactionMs !== null) {
    rawResult = {};
    if (row.mScore !== null) {
      rawResult.score = row.mScore;
    }
    if (row.mAccuracy !== null) {
      rawResult.accuracy = row.mAccuracy;
    }
    if (row.mReactionMs !== null) {
      rawResult.avgResponseMs = row.mReactionMs;
    }
  }

  let difficulty: Record<string, unknown> | null = null;
  if (row.mDifficultyRating !== null) {
    difficulty = { challengeRating: row.mDifficultyRating };
  } else if (row.mDifficultyLevel !== null) {
    difficulty = { level: row.mDifficultyLevel };
  }

  return {
    id: row.id,
    gameId: row.gameId,
    gameVersion: row.gameVersion,
    generatorVersion: row.generatorVersion,
    scoringVersion: row.scoringVersion,
    seed: row.seed,
    difficulty,
    rawResult,
    normalizedResult: row.normalizedResult,
    xp: row.xp,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    ...(row.completedLocalDate ? { completedLocalDate: row.completedLocalDate } : {}),
    durationMs: row.durationMs,
  };
}
