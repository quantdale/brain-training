import type { SQLiteAdapter } from "./adapter";
import { DIFFICULTY_LEVELS } from "@/sdk/types/difficulty";
import type { MasteryInput } from "@/mastery/engine";
import { LOCAL_PROFILE_ID } from "./profile";
import { RatingRepository } from "./rating";
import { advanceForSessionInTx, type WorkoutAdvanceResult } from "./workout";
import { CURRENCY_WRITE_WITHIN_SAFE_BOUNDS, XP_WRITE_WITHIN_SAFE_BOUNDS } from "./economy-write-bounds";
import { localDateForTimestamp } from "@/platform/local-calendar";
import {
  MAX_READ_LIMIT,
  DEFAULT_READ_LIMIT,
  SQL_VARIABLE_CHUNK,
  buildInPlaceholders,
  chunk,
  clampLimit,
  joinAnd,
  normalizeOffset,
  requireFiniteNumber,
} from "./query";
import type {
  AppliedRatingDelta,
  CompleteSessionInput,
  CompletionOutcome,
  GameSessionRecord,
  JsonValue,
  LedgerEntry,
  RatingDelta,
  RatingOutcome,
  RatingService,
  SQLiteValue,
} from "./types";
import {
  attachWorkoutProvenance,
  clearWorkoutSessionLaunch,
  extractWorkoutProvenance,
  isWorkoutSessionProvenance,
  peekWorkoutSessionLaunch,
  type WorkoutSessionProvenance,
} from "@/workout/session-provenance";

interface SessionRow {
  id: string;
  game_id: string;
  game_version: number;
  generator_version: number;
  scoring_version: number;
  seed: number;
  difficulty_json: string;
  raw_result_json: string;
  normalized_result: number;
  xp: number;
  started_at: number;
  completed_at: number;
  completed_local_date?: string | null;
  duration_ms: number;
}

const INSERT_SESSION = `INSERT OR IGNORE INTO game_sessions (
    id, game_id, game_version, generator_version, scoring_version, seed,
    difficulty_json, raw_result_json, normalized_result, xp,
    started_at, completed_at, duration_ms, completed_local_date
  ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE ${XP_WRITE_WITHIN_SAFE_BOUNDS}`;

const SELECT_SESSION_BY_ID = "SELECT * FROM game_sessions WHERE id = ?";
const SELECT_ALL_SESSIONS = "SELECT * FROM game_sessions";
const SELECT_SUMMARY_COLUMNS =
  "SELECT id, game_id AS gameId, xp, normalized_result AS normalizedResult, " +
  "duration_ms AS durationMs, completed_at AS completedAt FROM game_sessions";
const gameplayOperationId = (sessionId: string): string =>
  `gameplay:${sessionId}`;
const SELECT_SESSIONS_BY_GAME =
  "SELECT * FROM game_sessions";
const SELECT_SESSIONS_RECENT = "SELECT * FROM game_sessions";
const SELECT_TOTAL_XP =
  "SELECT COALESCE(SUM(xp), 0) AS total FROM game_sessions";
const SELECT_COUNT = "SELECT COUNT(*) AS n FROM game_sessions";
const SELECT_DISTINCT_GAME_COUNT =
  "SELECT COUNT(DISTINCT game_id) AS n FROM game_sessions";
const SELECT_DISTINCT_ACTIVITY_DATE_COUNT =
  "SELECT COUNT(DISTINCT COALESCE(completed_local_date, DATE(completed_at / 1000.0, 'unixepoch', 'localtime'))) AS n FROM game_sessions";
const SELECT_ACCURACY_SESSION_COUNT =
  "SELECT COUNT(*) AS n FROM game_sessions";
const SELECT_BEST_NORMALIZED =
  "SELECT COALESCE(MAX(normalized_result), 0) AS n FROM game_sessions";
const SELECT_GAME_ID_COUNTS =
  "SELECT game_id AS gameId, COUNT(*) AS n FROM game_sessions";
const SELECT_LIGHTWEIGHT =
  "SELECT game_id AS gameId, xp, completed_at AS completedAt, completed_local_date AS completedLocalDate FROM game_sessions";
const SELECT_AGGREGATES = `
  SELECT game_id AS gameId, COUNT(*) AS count,
         AVG(normalized_result) AS avgNormalized,
         MAX(normalized_result) AS bestNormalized,
         MAX(completed_at) AS lastCompletedAt
  FROM game_sessions`;
const SELECT_AGGREGATE_BY_GAME = `
  SELECT game_id AS gameId, COUNT(*) AS count,
         AVG(normalized_result) AS avgNormalized,
         MAX(normalized_result) AS bestNormalized,
         MAX(completed_at) AS lastCompletedAt
  FROM game_sessions`;
const SELECT_MASTERY_INPUTS = `
  SELECT game_id AS gameId,
         COUNT(*) AS sessions,
         COALESCE(MAX(normalized_result), 0) AS bestNormalized,
         COALESCE(AVG(normalized_result), 0) AS avgNormalized,
         COALESCE(SUM(CASE WHEN ${difficultyLevelExpr()} = 'hard'
                           AND normalized_result >= 0.6 THEN 1 ELSE 0 END), 0) AS hardStrong,
         COALESCE(SUM(CASE WHEN ${difficultyLevelExpr()} = 'expert'
                           AND normalized_result >= 0.65 THEN 1 ELSE 0 END), 0) AS expertStrong,
         COALESCE(MAX(completed_at), 0) AS lastCompletedAt
  FROM game_sessions`;
const SELECT_MASTERY_INPUT_BY_GAME = `
  SELECT game_id AS gameId,
         COUNT(*) AS sessions,
         COALESCE(MAX(normalized_result), 0) AS bestNormalized,
         COALESCE(AVG(normalized_result), 0) AS avgNormalized,
         COALESCE(SUM(CASE WHEN ${difficultyLevelExpr()} = 'hard'
                           AND normalized_result >= 0.6 THEN 1 ELSE 0 END), 0) AS hardStrong,
         COALESCE(SUM(CASE WHEN ${difficultyLevelExpr()} = 'expert'
                           AND normalized_result >= 0.65 THEN 1 ELSE 0 END), 0) AS expertStrong,
         COALESCE(MAX(completed_at), 0) AS lastCompletedAt
  FROM game_sessions`;
const SELECT_BALANCE = "SELECT balance FROM currency_balance";
const INSERT_LEDGER_ENTRY_OP =
  `INSERT INTO currency_ledger (amount, reason, session_id, created_at, operation_id)
   SELECT ?, ?, ?, ?, ? WHERE ${CURRENCY_WRITE_WITHIN_SAFE_BOUNDS}`;
const PROFILE_INSERT_IF_ABSENT =
  "INSERT OR IGNORE INTO profile (id, display_name, settings_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)";
const PROFILE_TOUCH = "UPDATE profile SET updated_at = ? WHERE id = ?";

function toJson(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

function fromJson(raw: string): JsonValue {
  try {
    return JSON.parse(raw);
  } catch {
    // SAFETY: Corrupt JSON must not brick reads; degrade to null so history and export stay readable.
    return null;
  }
}

function completedAtCondition(throughMs: number | undefined): {
  sql: string;
  params: SQLiteValue[];
} {
  if (throughMs === undefined) {
    return { sql: "", params: [] };
  }
  if (!Number.isSafeInteger(throughMs)) {
    throw new Error("completedAt upper bound must be a safe integer");
  }
  return { sql: "completed_at <= ?", params: [throughMs] };
}

function appendWhere(
  condition: string,
  throughMs: number | undefined,
): { sql: string; params: SQLiteValue[] } {
  const bound = completedAtCondition(throughMs);
  return {
    sql: bound.sql ? `${condition} AND ${bound.sql}` : condition,
    params: bound.params,
  };
}

function canonicalInteger(value: unknown, field: string, minimum?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`completeSession: ${field} must be finite`);
  }
  if (minimum !== undefined && value < minimum) {
    throw new Error(`completeSession: ${field} must be >= ${minimum}`);
  }
  const rounded = Math.round(value);
  if (!Number.isSafeInteger(rounded)) {
    throw new Error(`completeSession: ${field} must round to a safe integer`);
  }
  return rounded;
}

function safeInteger(value: unknown, field: string, minimum?: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`completeSession: ${field} must be a safe integer`);
  }
  if (minimum !== undefined && value < minimum) {
    throw new Error(`completeSession: ${field} must be >= ${minimum}`);
  }
  return value;
}

function canonicalNormalizedResult(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error("completeSession: normalizedResult must be a finite number in [0, 1]");
  }
  return value;
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`completeSession: ${field} must be a non-empty string`);
  }
  return value;
}

function normalizeRatingOutcome(outcome: RatingOutcome): RatingOutcome {
  const xp = safeInteger(outcome.xp, "rating.xp", 0);
  const currency = safeInteger(outcome.currency, "rating.currency", 0);
  if (!Array.isArray(outcome.deltas)) {
    throw new Error("completeSession: rating.deltas must be an array");
  }
  const deltas = outcome.deltas.map((delta) => ({
    domain: requireNonEmptyString(delta?.domain, "rating delta domain"),
    delta: safeInteger(delta?.delta, "rating delta"),
  }));
  return { xp, currency, deltas };
}

function mapRow(row: SessionRow): GameSessionRecord {
  const rawResult = fromJson(row.raw_result_json);
  const workoutProvenance = extractWorkoutProvenance(rawResult);
  return {
    id: row.id,
    gameId: row.game_id,
    gameVersion: row.game_version,
    generatorVersion: row.generator_version,
    scoringVersion: row.scoring_version,
    seed: row.seed,
    difficulty: fromJson(row.difficulty_json),
    rawResult,
    normalizedResult: row.normalized_result,
    xp: row.xp,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    ...(row.completed_local_date ? { completedLocalDate: row.completed_local_date } : {}),
    durationMs: row.duration_ms,
    ...(workoutProvenance ? { workoutProvenance } : {}),
  };
}

export interface CompleteSessionResult {
  session: GameSessionRecord;
  ledgerEntry: LedgerEntry | null;
  balance: number;
  rating: {
    xp: number;
    currency: number;
    deltas: readonly RatingDelta[];
    balance: number;
  } | null;
  completionOutcome: CompletionOutcome | null;
  workoutAdvance?: WorkoutAdvanceResult;
}

export class SessionRepository {
  constructor(
    private readonly adapter: SQLiteAdapter,
    private readonly now: () => number = () => Date.now(),
    private readonly rating?: RatingService,
  ) {
    this.ratingRepository = new RatingRepository(adapter, now);
  }

  private readonly ratingRepository: RatingRepository;

  async completeSession(
    input: CompleteSessionInput,
  ): Promise<CompleteSessionResult> {
    const rawSession = (input as CompleteSessionInput | null | undefined)?.session;
    if (
      rawSession === null ||
      typeof rawSession !== "object" ||
      Array.isArray(rawSession)
    ) {
      throw new Error("completeSession: session must be an object");
    }

    const id = requireNonEmptyString(rawSession.id, "session.id");
    const gameId = requireNonEmptyString(rawSession.gameId, "session.gameId");
    const gameVersion = canonicalInteger(rawSession.gameVersion, "session.gameVersion", 0);
    const generatorVersion = canonicalInteger(
      rawSession.generatorVersion,
      "session.generatorVersion",
      0,
    );
    const scoringVersion = canonicalInteger(
      rawSession.scoringVersion,
      "session.scoringVersion",
      0,
    );
    const seed = canonicalInteger(rawSession.seed, "session.seed", 0);
    const normalizedResult = canonicalNormalizedResult(rawSession.normalizedResult);
    const xp = canonicalInteger(rawSession.xp, "session.xp", 0);
    const startedAt = canonicalInteger(rawSession.startedAt, "session.startedAt");
    const completedAt = canonicalInteger(rawSession.completedAt, "session.completedAt");
    const durationMs = canonicalInteger(rawSession.durationMs, "session.durationMs", 0);
    const completedLocalDate = localDateForTimestamp(completedAt);
    if (localDateForTimestamp(startedAt) === null || completedLocalDate === null) {
      throw new RangeError("completeSession: session timestamps must be supported calendar dates");
    }
    if (completedAt < startedAt) {
      throw new Error("completeSession: completedAt must be >= startedAt");
    }

    let requestedCurrency: CompleteSessionInput["currency"];
    if (this.rating === undefined && input?.currency !== undefined) {
      const currency = input.currency;
      if (currency === null || typeof currency !== "object" || Array.isArray(currency)) {
        throw new Error("completeSession: currency must be an object");
      }
      requestedCurrency = {
        amount: safeInteger(currency.amount, "currency.amount"),
        reason: requireNonEmptyString(currency.reason, "currency.reason"),
      };
    }

    const explicitProvenance = isWorkoutSessionProvenance(
      rawSession.workoutProvenance,
    )
      ? rawSession.workoutProvenance
      : undefined;
    const launchProvenance =
      explicitProvenance ?? peekWorkoutSessionLaunch(id);
    const embeddedProvenance = extractWorkoutProvenance(rawSession.rawResult);
    if ([explicitProvenance, launchProvenance, embeddedProvenance].some(
      (provenance) => provenance !== undefined && provenance.gameId !== gameId,
    )) {
      throw new Error("completeSession: workout provenance must match the session's actual game");
    }
    const effectiveProvenance = launchProvenance ?? embeddedProvenance;
    const decoratedSession: GameSessionRecord = launchProvenance
      ? {
          ...rawSession,
          rawResult: attachWorkoutProvenance(
            rawSession.rawResult,
            launchProvenance,
          ),
          workoutProvenance: launchProvenance,
        }
      : rawSession;
    const s: GameSessionRecord = {
      ...decoratedSession,
      id,
      gameId,
      gameVersion,
      generatorVersion,
      scoringVersion,
      seed,
      normalizedResult,
      xp,
      startedAt,
      completedAt,
      completedLocalDate,
      durationMs,
    };

    const result = await this.adapter.transaction(async (txn) => {
      const existingBefore = await txn.get<SessionRow>(SELECT_SESSION_BY_ID, [s.id]);
      if (existingBefore) {
        const balanceRow = await txn.get<{ balance: number }>(SELECT_BALANCE);
        return {
          session: mapRow(existingBefore),
          ledgerEntry: null,
          balance: balanceRow?.balance ?? 0,
          rating: null,
          completionOutcome: null,
        };
      }

      const outcome = this.rating
        ? normalizeRatingOutcome(await this.rating.compute({ session: s }))
        : null;
      const storedXp = outcome?.xp ?? s.xp;

      const insert = await txn.run(INSERT_SESSION, [
        s.id,
        s.gameId,
        gameVersion,
        generatorVersion,
        scoringVersion,
        seed,
        toJson(s.difficulty),
        toJson(s.rawResult),
        s.normalizedResult,
        storedXp,
        startedAt,
        completedAt,
        durationMs,
        completedLocalDate,
        storedXp,
      ]);
      const isNew = insert.changes > 0;

      if (!isNew) {
        const existing = await txn.get<SessionRow>(SELECT_SESSION_BY_ID, [s.id]);
        if (!existing) {
          throw new RangeError('completeSession: combined XP total must remain a safe integer');
        }
        const balanceRow = await txn.get<{ balance: number }>(SELECT_BALANCE);
        return {
          session: mapRow(existing),
          ledgerEntry: null,
          balance: balanceRow?.balance ?? 0,
          rating: null,
          completionOutcome: null,
        };
      }

      let ledgerEntry: LedgerEntry | null = null;
      if (isNew && outcome && outcome.currency > 0) {
        const result = await txn.run(INSERT_LEDGER_ENTRY_OP, [
          outcome.currency,
          "gameplay",
          s.id,
          completedAt,
          gameplayOperationId(s.id),
          outcome.currency,
        ]);
        if (result.changes === 0) throw new RangeError('completeSession: currency balance must remain a safe integer');
        ledgerEntry = {
          id: result.lastInsertRowId,
          amount: outcome.currency,
          reason: "gameplay",
          sessionId: s.id,
          createdAt: completedAt,
        };
      } else if (isNew && !outcome && requestedCurrency) {
        const result = await txn.run(INSERT_LEDGER_ENTRY_OP, [
          requestedCurrency.amount,
          requestedCurrency.reason,
          s.id,
          completedAt,
          gameplayOperationId(s.id),
          requestedCurrency.amount,
        ]);
        if (result.changes === 0) throw new RangeError('completeSession: currency balance must remain a safe integer');
        ledgerEntry = {
          id: result.lastInsertRowId,
          amount: requestedCurrency.amount,
          reason: requestedCurrency.reason,
          sessionId: s.id,
          createdAt: completedAt,
        };
      }

      const deltas: readonly RatingDelta[] = outcome ? outcome.deltas : [];
      let appliedDeltas: readonly AppliedRatingDelta[] = [];
      if (isNew && deltas.length > 0) {
        appliedDeltas = await this.ratingRepository.applyDeltas(txn, s.id, deltas, completedAt);
      }

      const touchAt = this.now();
      await txn.run(PROFILE_INSERT_IF_ABSENT, [
        LOCAL_PROFILE_ID,
        "",
        "{}",
        touchAt,
        touchAt,
      ]);
      await txn.run(PROFILE_TOUCH, [touchAt, LOCAL_PROFILE_ID]);

      let workoutAdvance: WorkoutAdvanceResult | undefined;
      if (effectiveProvenance) {
        workoutAdvance = await advanceForSessionInTx(txn, {
          instanceKey: effectiveProvenance.instanceKey,
          legIndex: effectiveProvenance.legIndex,
          gameId: s.gameId,
          sessionId: s.id,
          nowMs: touchAt,
        });
      }

      const balanceRow = await txn.get<{ balance: number }>(SELECT_BALANCE);
      const balance = balanceRow?.balance ?? 0;
      const stored: GameSessionRecord = { ...s, xp: storedXp };

      const completionOutcome: CompletionOutcome | null =
        outcome
          ? {
              session: stored,
              xp: outcome.xp,
              currency: outcome.currency,
              deltas: appliedDeltas,
              balance,
              ...(workoutAdvance ? { workoutAdvance } : {}),
            }
          : null;

      return {
        session: stored,
        ledgerEntry,
        balance,
        rating:
          outcome
            ? { xp: outcome.xp, currency: outcome.currency, deltas, balance }
            : null,
        completionOutcome,
        ...(workoutAdvance ? { workoutAdvance } : {}),
      };
    });
    if (launchProvenance) {
      clearWorkoutSessionLaunch(s.id);
    }
    return result;
  }

  async getById(id: string): Promise<GameSessionRecord | null> {
    const row = await this.adapter.get<SessionRow>(SELECT_SESSION_BY_ID, [id]);
    return row ? mapRow(row) : null;
  }

  async findSessionOwningWorkoutProvenance(
    provenance: WorkoutSessionProvenance,
  ): Promise<GameSessionRecord | null> {
    if (!isWorkoutSessionProvenance(provenance)) {
      return null;
    }
    let rows: SessionRow[];
    try {
      rows = await this.adapter.all<SessionRow>(
        `SELECT * FROM game_sessions
          WHERE game_id = ?
            AND json_extract(raw_result_json, '$.workoutProvenance.instanceKey') = ?
            AND json_extract(raw_result_json, '$.workoutProvenance.legIndex') = ?
          ORDER BY completed_at DESC
          LIMIT 5`,
        [provenance.gameId, provenance.instanceKey, provenance.legIndex],
      );
    } catch {
      rows = await this.adapter.all<SessionRow>(
        "SELECT * FROM game_sessions WHERE game_id = ? ORDER BY completed_at DESC LIMIT 50",
        [provenance.gameId],
      );
    }
    for (const row of rows) {
      const stored = mapRow(row).workoutProvenance;
      if (
        isWorkoutSessionProvenance(stored) &&
        stored.instanceKey === provenance.instanceKey &&
        stored.legIndex === provenance.legIndex &&
        stored.gameId === provenance.gameId
      ) {
        return mapRow(row);
      }
    }
    return null;
  }

  async listByGame(
    gameId: string,
    limit = 50,
    throughMs?: number,
  ): Promise<GameSessionRecord[]> {
    const where = appendWhere("game_id = ?", throughMs);
    const rows = await this.adapter.all<SessionRow>(
      `${SELECT_SESSIONS_BY_GAME} WHERE ${where.sql} ORDER BY completed_at DESC, id DESC LIMIT ?`,
      [gameId, ...where.params, limit],
    );
    return rows.map(mapRow);
  }

  async listRecent(limit = 50, throughMs?: number): Promise<GameSessionRecord[]> {
    const bound = completedAtCondition(throughMs);
    const rows = await this.adapter.all<SessionRow>(
      `${SELECT_SESSIONS_RECENT}${bound.sql ? ` WHERE ${bound.sql}` : ""} ORDER BY completed_at DESC, id DESC LIMIT ?`,
      [...bound.params, limit],
    );
    return rows.map(mapRow);
  }

  async getTotalXp(throughMs?: number): Promise<number> {
    const bound = completedAtCondition(throughMs);
    const row = await this.adapter.get<{ total: number }>(
      `${SELECT_TOTAL_XP}${bound.sql ? ` WHERE ${bound.sql}` : ""}`,
      bound.params,
    );
    return row?.total ?? 0;
  }

  async getCount(throughMs?: number): Promise<number> {
    const bound = completedAtCondition(throughMs);
    const row = await this.adapter.get<{ n: number }>(
      `${SELECT_COUNT}${bound.sql ? ` WHERE ${bound.sql}` : ""}`,
      bound.params,
    );
    return row?.n ?? 0;
  }

  async getDistinctGameCount(throughMs?: number): Promise<number> {
    const bound = completedAtCondition(throughMs);
    const row = await this.adapter.get<{ n: number }>(
      `${SELECT_DISTINCT_GAME_COUNT}${bound.sql ? ` WHERE ${bound.sql}` : ""}`,
      bound.params,
    );
    return row?.n ?? 0;
  }

  async getDistinctActivityDateCount(throughMs?: number): Promise<number> {
    const bound = completedAtCondition(throughMs);
    const row = await this.adapter.get<{ n: number }>(
      `${SELECT_DISTINCT_ACTIVITY_DATE_COUNT}${bound.sql ? ` WHERE ${bound.sql}` : ""}`,
      bound.params,
    );
    return row?.n ?? 0;
  }

  async getAccuracySessionCount(threshold: number, throughMs?: number): Promise<number> {
    const where = appendWhere("normalized_result >= ?", throughMs);
    const row = await this.adapter.get<{ n: number }>(
      `${SELECT_ACCURACY_SESSION_COUNT} WHERE ${where.sql}`,
      [threshold, ...where.params],
    );
    return row?.n ?? 0;
  }

  async getBestNormalized(throughMs?: number): Promise<number> {
    const bound = completedAtCondition(throughMs);
    const row = await this.adapter.get<{ n: number }>(
      `${SELECT_BEST_NORMALIZED}${bound.sql ? ` WHERE ${bound.sql}` : ""}`,
      bound.params,
    );
    return row?.n ?? 0;
  }

  async getGameIdCounts(throughMs?: number): Promise<Record<string, number>> {
    const bound = completedAtCondition(throughMs);
    const rows = await this.adapter.all<{ gameId: string; n: number }>(
      `${SELECT_GAME_ID_COUNTS}${bound.sql ? ` WHERE ${bound.sql}` : ""} GROUP BY game_id`,
      bound.params,
    );
    const out: Record<string, number> = {};
    for (const row of rows) {
      out[row.gameId] = row.n;
    }
    return out;
  }

  async listLightweight(
    limit = 5000,
    throughMs?: number,
  ): Promise<{ gameId: string; xp: number; completedAt: number; completedLocalDate?: string | null }[]> {
    const bound = completedAtCondition(throughMs);
    return this.adapter.all<{
      gameId: string;
      xp: number;
      completedAt: number;
      completedLocalDate?: string | null;
    }>(
      `${SELECT_LIGHTWEIGHT}${bound.sql ? ` WHERE ${bound.sql}` : ""} ORDER BY completed_at DESC LIMIT ?`,
      [...bound.params, limit],
    );
  }

  async getDistinctActivityDates(
    throughMs?: number,
    txn?: SQLiteAdapter,
  ): Promise<string[]> {
    const bound = completedAtCondition(throughMs);
    const rows = await (txn ?? this.adapter).all<{ date: string | null }>(
      `SELECT DISTINCT COALESCE(completed_local_date, DATE(completed_at / 1000.0, 'unixepoch', 'localtime')) as date
       FROM game_sessions${bound.sql ? ` WHERE ${bound.sql}` : ""}
       ORDER BY date DESC`,
      bound.params,
    );
    return rows.flatMap((row) => row.date === null ? [] : [row.date]);
  }

  async getAggregates(throughMs?: number): Promise<GameAggregate[]> {
    const bound = completedAtCondition(throughMs);
    const rows = await this.adapter.all<GameAggregateRow>(
      `${SELECT_AGGREGATES}${bound.sql ? ` WHERE ${bound.sql}` : ""} GROUP BY game_id ORDER BY lastCompletedAt DESC`,
      bound.params,
    );
    return rows.map(mapAggregateRow);
  }

  async getGameAggregate(gameId: string, throughMs?: number): Promise<GameAggregate | null> {
    const where = appendWhere("game_id = ?", throughMs);
    const row = await this.adapter.get<GameAggregateRow>(
      `${SELECT_AGGREGATE_BY_GAME} WHERE ${where.sql} GROUP BY game_id`,
      [gameId, ...where.params],
    );
    return row ? mapAggregateRow(row) : null;
  }

  async getMasteryInputs(throughMs?: number): Promise<MasteryInput[]> {
    const bound = completedAtCondition(throughMs);
    return this.adapter.all<MasteryInput>(
      `${SELECT_MASTERY_INPUTS}${bound.sql ? ` WHERE ${bound.sql}` : ""} GROUP BY game_id`,
      [
      ...DIFFICULTY_LEVEL_PARAMS,
      ...DIFFICULTY_LEVEL_PARAMS,
      ...DIFFICULTY_LEVEL_PARAMS,
      ...DIFFICULTY_LEVEL_PARAMS,
        ...bound.params,
      ],
    );
  }

  async getMasteryInputByGame(
    gameId: string,
    throughMs?: number,
  ): Promise<MasteryInput | null> {
    const where = appendWhere("game_id = ?", throughMs);
    const row = await this.adapter.get<MasteryInput>(
      `${SELECT_MASTERY_INPUT_BY_GAME} WHERE ${where.sql} GROUP BY game_id`,
      [
        ...DIFFICULTY_LEVEL_PARAMS,
        ...DIFFICULTY_LEVEL_PARAMS,
        ...DIFFICULTY_LEVEL_PARAMS,
        ...DIFFICULTY_LEVEL_PARAMS,
        gameId,
        ...where.params,
      ],
    );
    return row ?? null;
  }

  async listSummaries(query: SessionSummaryQuery = {}): Promise<SessionSummary[]> {
    assertSummaryQuery(query);
    const { whereSql, params } = buildSessionFilter(query);
    const order = query.order === "asc" ? "ASC" : "DESC";
    const limit = clampLimit(query.limit, DEFAULT_READ_LIMIT, MAX_READ_LIMIT);
    const offset = normalizeOffset(query.offset);
    return this.adapter.all<SessionSummary>(
      `${SELECT_SUMMARY_COLUMNS} ${whereSql} ` +
        `ORDER BY completed_at ${order}, id ${order} LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
  }

  async pageSummaries(
    cursor: SessionCursor | null = null,
    limit = DEFAULT_READ_LIMIT,
  ): Promise<SessionPage> {
    if (cursor !== null && !isValidSessionCursor(cursor)) {
      throw new Error(
        "pageSummaries: cursor must be { completedAt: finite number, id: non-empty string }",
      );
    }
    const pageSize = clampLimit(limit, DEFAULT_READ_LIMIT, MAX_READ_LIMIT);
    const conditions: string[] = [];
    const params: SQLiteValue[] = [];
    if (cursor) {
      conditions.push("(completed_at < ? OR (completed_at = ? AND id < ?))");
      params.push(cursor.completedAt, cursor.completedAt, cursor.id);
    }
    const rows = await this.adapter.all<SessionSummary>(
      `${SELECT_SUMMARY_COLUMNS} ${joinAnd(conditions)} ` +
        "ORDER BY completed_at DESC, id DESC LIMIT ?",
      [...params, pageSize + 1],
    );
    const hasMore = rows.length > pageSize;
    const items = hasMore ? rows.slice(0, pageSize) : rows;
    const last = items[items.length - 1];
    return {
      items,
      hasMore,
      nextCursor:
        hasMore && last ? { completedAt: last.completedAt, id: last.id } : null,
    };
  }

  async countSessions(query: SessionFilterQuery = {}): Promise<number> {
    assertSummaryQuery(query);
    const { whereSql, params } = buildSessionFilter(query);
    const row = await this.adapter.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM game_sessions ${whereSql}`,
      params,
    );
    return row?.n ?? 0;
  }

  async getSessionWindowAggregate(
    query: SessionFilterQuery = {},
  ): Promise<WindowedSessionAggregate> {
    assertSummaryQuery(query);
    const { whereSql, params } = buildSessionFilter(query);
    const row = await this.adapter.get<WindowedSessionAggregate>(
      `SELECT COUNT(*) AS count,
              COALESCE(SUM(xp), 0) AS totalXp,
              COALESCE(AVG(normalized_result), 0) AS avgNormalized,
              COALESCE(MAX(normalized_result), 0) AS bestNormalized,
              COALESCE(SUM(duration_ms), 0) AS totalDurationMs,
              COALESCE(MIN(completed_at), 0) AS firstCompletedAt,
              COALESCE(MAX(completed_at), 0) AS lastCompletedAt
       FROM game_sessions ${whereSql}`,
      params,
    );
    return (
      row ?? {
        count: 0,
        totalXp: 0,
        avgNormalized: 0,
        bestNormalized: 0,
        totalDurationMs: 0,
        firstCompletedAt: 0,
        lastCompletedAt: 0,
      }
    );
  }

  async getDailySessionCounts(
    query: SessionDayCountQuery = {},
  ): Promise<DailySessionCount[]> {
    assertSummaryQuery(query);
    if (
      query.dayBoundary !== undefined &&
      query.dayBoundary !== "utc" &&
      query.dayBoundary !== "local"
    ) {
      throw new Error('getDailySessionCounts: dayBoundary must be "utc" or "local"');
    }
    const { whereSql, params } = buildSessionFilter(query);
    const dateExpression = query.dayBoundary === "local"
      ? "COALESCE(completed_local_date, DATE(completed_at / 1000.0, 'unixepoch', 'localtime'))"
      : "DATE(completed_at / 1000.0, 'unixepoch')";
    return this.adapter.all<DailySessionCount>(
      `SELECT ${dateExpression} AS day,
              COUNT(*) AS count
       FROM game_sessions ${whereSql}
       GROUP BY day
       ORDER BY day DESC`,
      params,
    );
  }

  async listProgressProjection(
    limit: number,
    throughMs?: number,
  ): Promise<SessionProgressRow[]> {
    requireFiniteNumber(limit, "limit");
    const bound = completedAtCondition(throughMs);
    const sql = bound.sql
      ? PROJECTED_SESSIONS_ALL_SQL.replace(
          "  ORDER BY",
          "  WHERE completed_at <= ?\n  ORDER BY",
        )
      : PROJECTED_SESSIONS_ALL_SQL;
    return this.adapter.all<SessionProgressRow>(sql, [
      ...DIFFICULTY_LEVEL_PARAMS,
      ...DIFFICULTY_LEVEL_PARAMS,
      ...bound.params,
      Math.floor(limit),
    ]);
  }

  async listProgressProjectionByGame(
    gameId: string,
    limit: number,
    throughMs?: number,
  ): Promise<SessionProgressRow[]> {
    requireFiniteNumber(limit, "limit");
    const bound = completedAtCondition(throughMs);
    const sql = bound.sql
      ? PROJECTED_SESSIONS_BY_GAME_SQL.replace(
          "  ORDER BY",
          "  AND completed_at <= ?\n  ORDER BY",
        )
      : PROJECTED_SESSIONS_BY_GAME_SQL;
    return this.adapter.all<SessionProgressRow>(sql, [
      ...DIFFICULTY_LEVEL_PARAMS,
      ...DIFFICULTY_LEVEL_PARAMS,
      gameId,
      ...bound.params,
      Math.floor(limit),
    ]);
  }

  async listByIds(ids: readonly string[]): Promise<GameSessionRecord[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) {
      return [];
    }
    const byId = new Map<string, GameSessionRecord>();
    for (const chunkIds of chunk(unique, SQL_VARIABLE_CHUNK)) {
      const rows = await this.adapter.all<SessionRow>(
        `${SELECT_ALL_SESSIONS} WHERE id IN (${buildInPlaceholders(chunkIds.length)})`,
        chunkIds,
      );
      for (const row of rows) {
        byId.set(row.id, mapRow(row));
      }
    }
    return unique.flatMap((id) => {
      const record = byId.get(id);
      return record ? [record] : [];
    });
  }
}

export interface GameAggregate {
  gameId: string;
  count: number;
  avgNormalized: number;
  bestNormalized: number;
  lastCompletedAt: number;
}

interface GameAggregateRow {
  gameId: string;
  count: number;
  avgNormalized: number | null;
  bestNormalized: number | null;
  lastCompletedAt: number | null;
}

function mapAggregateRow(row: GameAggregateRow): GameAggregate {
  return {
    gameId: row.gameId,
    count: row.count,
    avgNormalized: row.avgNormalized ?? 0,
    bestNormalized: row.bestNormalized ?? 0,
    lastCompletedAt: row.lastCompletedAt ?? 0,
  };
}

export interface SessionSummary {
  id: string;
  gameId: string;
  xp: number;
  normalizedResult: number;
  durationMs: number;
  completedAt: number;
}

export interface SessionFilterQuery {
  gameIds?: readonly string[];
  fromMs?: number;
  toMs?: number;
  minNormalized?: number;
  maxNormalized?: number;
}

export interface SessionSummaryQuery extends SessionFilterQuery {
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export type SessionDayBoundary = "utc" | "local";

export interface SessionDayCountQuery extends SessionFilterQuery {
  dayBoundary?: SessionDayBoundary;
}

export interface SessionCursor {
  completedAt: number;
  id: string;
}

export interface SessionPage {
  items: SessionSummary[];
  hasMore: boolean;
  nextCursor: SessionCursor | null;
}

export interface WindowedSessionAggregate {
  count: number;
  totalXp: number;
  avgNormalized: number;
  bestNormalized: number;
  totalDurationMs: number;
  firstCompletedAt: number;
  lastCompletedAt: number;
}

export interface DailySessionCount {
  day: string;
  count: number;
}

export function isValidSessionCursor(value: unknown): value is SessionCursor {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<SessionCursor>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.completedAt === "number" &&
    Number.isFinite(candidate.completedAt)
  );
}

function assertSummaryQuery(query: SessionSummaryQuery): void {
  requireFiniteNumber(query.fromMs, "query.fromMs");
  requireFiniteNumber(query.toMs, "query.toMs");
  requireFiniteNumber(query.minNormalized, "query.minNormalized");
  requireFiniteNumber(query.maxNormalized, "query.maxNormalized");
  if (
    query.order !== undefined &&
    query.order !== "asc" &&
    query.order !== "desc"
  ) {
    throw new Error('query.order: must be "asc" or "desc"');
  }
}

function buildSessionFilter(query: SessionFilterQuery): {
  whereSql: string;
  params: SQLiteValue[];
} {
  const conditions: string[] = [];
  const params: SQLiteValue[] = [];

  if (query.gameIds && query.gameIds.length > 0) {
    const unique = [...new Set(query.gameIds)];
    const groups: string[] = [];
    for (const chunkIds of chunk(unique, SQL_VARIABLE_CHUNK)) {
      groups.push(`game_id IN (${buildInPlaceholders(chunkIds.length)})`);
      params.push(...chunkIds);
    }
    conditions.push(`(${groups.join(" OR ")})`);
  }
  if (query.fromMs !== undefined) {
    conditions.push("completed_at >= ?");
    params.push(query.fromMs);
  }
  if (query.toMs !== undefined) {
    conditions.push("completed_at <= ?");
    params.push(query.toMs);
  }
  if (query.minNormalized !== undefined) {
    conditions.push("normalized_result >= ?");
    params.push(query.minNormalized);
  }
  if (query.maxNormalized !== undefined) {
    conditions.push("normalized_result <= ?");
    params.push(query.maxNormalized);
  }

  return { whereSql: joinAnd(conditions), params };
}

export interface SessionProgressRow {
  id: string;
  gameId: string;
  gameVersion: number;
  generatorVersion: number;
  scoringVersion: number;
  seed: number;
  normalizedResult: number;
  xp: number;
  startedAt: number;
  completedAt: number;
  completedLocalDate?: string | null;
  durationMs: number;
  mScore: number | null;
  mAccuracy: number | null;
  mReactionMs: number | null;
  mDifficultyRating: number | null;
  mDifficultyLevel: string | null;
}

const SCORE_FIELDS = ["score", "points", "totalScore"] as const;
const ACCURACY_FIELDS = ["accuracy", "hitRate", "precision"] as const;
const REACTION_MEAN_FIELDS = [
  "avgResponseMs",
  "meanReactionMs",
  "avgReactionMs",
  "averageAnswerMs",
  "avgReactionTimeMs",
  "avgResponseTimeMs",
  "medianReactionMs",
] as const;
const REACTION_BEST_FIELDS = [
  "fastestReactionMs",
  "bestReactionMs",
  "fastestResponseMs",
] as const;

function jsonNumberExpr(doc: string, path: string, positiveOnly = false): string {
  const jsonPath = path.startsWith("$") ? path : `$.${path}`;
  return (
    `CASE WHEN json_type(${doc}, '${jsonPath}') IN ('integer','real') ` +
    (positiveOnly ? `AND json_extract(${doc}, '${jsonPath}') > 0 ` : "") +
    `THEN json_extract(${doc}, '${jsonPath}') END`
  );
}

function coalescedJsonNumbers(doc: string, paths: readonly string[], positiveOnly = false): string {
  const inner = paths.map((path) => jsonNumberExpr(doc, path, positiveOnly));
  const coalesced =
    inner.length > 1 ? `COALESCE(${inner.join(", ")})` : inner[0];
  return `CASE WHEN json_valid(${doc}) THEN ${coalesced} END`;
}

export const DIFFICULTY_LEVEL_PARAMS: readonly SQLiteValue[] = [...DIFFICULTY_LEVELS];

function difficultyLevelExpr(): string {
  const placeholders = DIFFICULTY_LEVELS.map(() => "?").join(", ");
  return (
    "CASE WHEN json_valid(difficulty_json) THEN COALESCE(" +
    `CASE WHEN json_type(difficulty_json, '$.level') = 'text' ` +
    `AND json_extract(difficulty_json, '$.level') IN (${placeholders}) ` +
    `THEN json_extract(difficulty_json, '$.level') END, ` +
    `CASE WHEN json_type(difficulty_json) = 'text' ` +
    `AND json_extract(difficulty_json, '$') IN (${placeholders}) ` +
    `THEN json_extract(difficulty_json, '$') END` +
    ") END"
  );
}

const SESSION_PROGRESS_COLUMNS = [
  "id",
  "game_id AS gameId",
  "game_version AS gameVersion",
  "generator_version AS generatorVersion",
  "scoring_version AS scoringVersion",
  "seed",
  "normalized_result AS normalizedResult",
  "xp",
  "started_at AS startedAt",
  "completed_at AS completedAt",
  "completed_local_date AS completedLocalDate",
  "duration_ms AS durationMs",
  coalescedJsonNumbers("raw_result_json", SCORE_FIELDS) + " AS mScore",
  coalescedJsonNumbers("raw_result_json", ACCURACY_FIELDS) + " AS mAccuracy",
  coalescedJsonNumbers("raw_result_json", [...REACTION_MEAN_FIELDS, ...REACTION_BEST_FIELDS], true) +
    " AS mReactionMs",
  coalescedJsonNumbers("difficulty_json", ["$.challengeRating"]) + " AS mDifficultyRating",
  difficultyLevelExpr() + " AS mDifficultyLevel",
].join(",\n  ");

export const PROJECTED_SESSIONS_ALL_SQL = `
  SELECT ${SESSION_PROGRESS_COLUMNS}
  FROM game_sessions
  ORDER BY completed_at DESC, id DESC
  LIMIT ?`;

export const PROJECTED_SESSIONS_BY_GAME_SQL = `
  SELECT ${SESSION_PROGRESS_COLUMNS}
  FROM game_sessions
  WHERE game_id = ?
  ORDER BY completed_at DESC, id DESC
  LIMIT ?`;
