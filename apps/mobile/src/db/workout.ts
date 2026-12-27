import type { SQLiteAdapter } from "./adapter";
import type { GameSessionRecord, SQLiteValue } from "./types";
import { applyWorkoutPositionCas } from "./workout-cas";
import { reconcileWorkout } from "@/workout/reconcile";
import {
  parseInstanceKey,
  parseWorkoutMetadata,
  type WorkoutMetadata,
} from "@/workout/metadata";
import {
  buildWorkoutSummary,
  type WorkoutCompletionSummary,
  type WorkoutSessionRef,
} from "@/workout/summary";
import {
  MAX_WORKOUT_GAME_IDS,
} from "@/workout/templates";
import type { WorkoutSelectionReason } from "@/workout/personalize";
import { nextDate } from "@/workout/today";
import {
  isWorkoutSessionProvenance,
  type WorkoutSessionProvenance,
} from "@/workout/session-provenance";

export type WorkoutStatus = "active" | "completed";

export interface RerollBaseline {
  readonly rerollAttempt: number;
  readonly currentIndex: number;
  readonly gameIds: readonly string[];
}

export interface WorkoutRepairObservation {
  readonly date: string;
  readonly gameIdsJson: string;
  readonly status: WorkoutStatus;
  readonly currentIndex: number;
  readonly instance: WorkoutInstance;
}

export class WorkoutWriteConflictError extends Error {
  constructor(key: string) {
    super(`workout changed under write for key ${key}: refresh and retry`);
    this.name = "WorkoutWriteConflictError";
  }
}

export interface WorkoutInstance {
  date: string;
  gameIds: string[];
  status: WorkoutStatus;
  currentIndex: number;
  rerollAttempt: number;
  seedVersion: number;
  createdAt: number;
  updatedAt: number;
  metadata?: WorkoutMetadata;
  skippedIndices: number[];
}

export interface WorkoutAdvanceResult {
  advanced: boolean;
  instance: WorkoutInstance | null;
}

export interface AdvanceForSessionInTxParams {
  instanceKey: string;
  legIndex: number;
  gameId: string;
  sessionId: string;
  nowMs: number;
}

export async function advanceForSessionInTx(
  txn: SQLiteAdapter,
  params: AdvanceForSessionInTxParams,
): Promise<WorkoutAdvanceResult> {
  const provenance: WorkoutSessionProvenance = {
    instanceKey: params.instanceKey,
    legIndex: params.legIndex,
    gameId: params.gameId,
  };
  if (!isWorkoutSessionProvenance(provenance)) {
    return { advanced: false, instance: null };
  }

  const row = await txn.get<WorkoutRow>(
    "SELECT * FROM workout_instances WHERE date = ?",
    [provenance.instanceKey],
  );
  const current = row ? rowToInstance(row) : null;
  if (!row || !current) {
    return { advanced: false, instance: current };
  }
  if (!ownsCurrentLeg(current, provenance)) {
    return { advanced: false, instance: current };
  }
  storedLegList(row);

  const nextIndex = Math.min(
    current.currentIndex + 1,
    current.gameIds.length,
  );
  const status: WorkoutStatus =
    nextIndex >= current.gameIds.length ? "completed" : "active";
  const updatedAt = nextWorkoutUpdateTime(current, params.nowMs);
  const update = await applyWorkoutPositionCas(
    (sql: string, casParams: SQLiteValue[]) => txn.run(sql, [...casParams]),
    {
      date: provenance.instanceKey,
      status: current.status,
      currentIndex: current.currentIndex,
      updatedAt: current.updatedAt,
      rerollAttempt: current.rerollAttempt,
      seedVersion: current.seedVersion,
      gameIdsJson: row.game_ids_json,
    },
    'advance',
    [nextIndex, status, updatedAt],
  );
  if (!update) {
    const latestRow = await txn.get<WorkoutRow>(
      "SELECT * FROM workout_instances WHERE date = ?",
      [provenance.instanceKey],
    );
    return {
      advanced: false,
      instance: latestRow ? rowToInstance(latestRow) : null,
    };
  }
  return {
    advanced: true,
    instance: {
      ...current,
      currentIndex: nextIndex,
      status,
      updatedAt,
    },
  };
}

interface WorkoutRow {
  date: string;
  game_ids_json: string;
  status: WorkoutStatus;
  current_index: number;
  reroll_attempt: number;
  seed_version: number;
  created_at: number;
  updated_at: number;
  metadata_json?: string | null;
  skipped_indices_json?: string | null;
}

function nextWorkoutUpdateTime(current: WorkoutInstance, now: number): number {
  const previous = Math.max(current.createdAt, current.updatedAt);
  return Math.max(now, Math.min(previous + 1, Number.MAX_SAFE_INTEGER));
}

function rowToInstance(row: WorkoutRow): WorkoutInstance {
  let gameIds: string[] = [];
  try {
    const parsed = JSON.parse(row.game_ids_json);
    if (Array.isArray(parsed)) {
      gameIds = parsed.filter((g): g is string => typeof g === "string");
    }
  } catch {
    gameIds = [];
  }
  let metadata: WorkoutMetadata | undefined;
  if (typeof row.metadata_json === "string") {
    try {
      metadata = parseWorkoutMetadata(JSON.parse(row.metadata_json));
    } catch {
      metadata = undefined;
    }
  }
  return {
    date: row.date,
    gameIds,
    status: row.status,
    currentIndex: row.current_index,
    rerollAttempt: row.reroll_attempt,
    seedVersion: row.seed_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    skippedIndices: parseSkippedIndices(row.skipped_indices_json, gameIds.length),
    ...(metadata ? { metadata } : {}),
  };
}

function parseSkippedIndices(
  raw: string | null | undefined,
  legCount: number,
): number[] {
  if (typeof raw !== "string") {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const indices = parsed.filter(
      (value): value is number =>
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= 0 &&
        value < legCount - 1,
    );
    return [...new Set(indices)].sort((a, b) => a - b);
  } catch {
    return [];
  }
}

export async function deleteEmptyWorkoutInstances(
  adapter: SQLiteAdapter,
): Promise<number> {
  return adapter.transaction(async (txn) => {
    const rows = await txn.all<{ date: string; game_ids_json: string }>(
      "SELECT date, game_ids_json FROM workout_instances",
    );
    const emptyDates: string[] = [];
    for (const row of rows) {
      let gameIds: string[] = [];
      try {
        const parsed: unknown = JSON.parse(row.game_ids_json);
        if (Array.isArray(parsed)) {
          gameIds = parsed.filter((g): g is string => typeof g === "string");
        }
      } catch {
        gameIds = [];
      }
      if (gameIds.length === 0) {
        emptyDates.push(row.date);
      }
    }
    for (const date of emptyDates) {
      await txn.run("DELETE FROM workout_instances WHERE date = ?", [date]);
    }
    return emptyDates.length;
  });
}

export async function reconcileWorkoutPositions(
  adapter: SQLiteAdapter,
  now: () => number = () => Date.now(),
): Promise<number> {
  let repaired = 0;
  let afterKey: string | null = null;
  while (true) {
    const rows: WorkoutRow[] = await adapter.all<WorkoutRow>(
      "SELECT * FROM workout_instances WHERE status = 'active' " +
        (afterKey === null ? "" : "AND date > ? ") +
        "ORDER BY date ASC LIMIT 10",
      afterKey === null ? [] : [afterKey],
    );
    if (rows.length === 0) break;
    afterKey = rows[rows.length - 1].date;
    for (const candidate of rows) {
      const outcome = await adapter.transaction(
        async (txn): Promise<"repaired" | "unchanged" | "unsupported"> => {
          const row = await txn.get<WorkoutRow>(
            "SELECT * FROM workout_instances WHERE date = ?",
            [candidate.date],
          );
          if (!row || row.status !== "active") {
            return "unchanged";
          }
          const instance = rowToInstance(row);
          const legCount = instance.gameIds.length;
          if (legCount === 0) {
            return "unchanged";
          }
          try {
            storedLegList(row);
          } catch {
            return "unchanged";
          }
          const played = await loadPlayedLegs(txn, instance.date, instance.gameIds);
          if (played === null) {
            return "unsupported";
          }
          const settled = new Set<number>(played);
          for (const skipped of instance.skippedIndices) {
            settled.add(skipped);
          }
          let position = instance.currentIndex;
          while (position < legCount && settled.has(position)) {
            position += 1;
          }
          if (position === instance.currentIndex) {
            return "unchanged";
          }
          const status: WorkoutStatus = position >= legCount ? "completed" : "active";
          const updatedAt = nextWorkoutUpdateTime(instance, now());
          const applied = await applyWorkoutPositionCas(
            (sql: string, params: SQLiteValue[]) => txn.run(sql, params),
            {
              date: instance.date,
              status: instance.status,
              currentIndex: instance.currentIndex,
              updatedAt: instance.updatedAt,
              rerollAttempt: instance.rerollAttempt,
              seedVersion: instance.seedVersion,
              gameIdsJson: row.game_ids_json,
            },
            'advance',
            [position, status, updatedAt],
          );
          return applied ? "repaired" : "unchanged";
        },
      );
      if (outcome === "unsupported") {
        return repaired;
      }
      if (outcome === "repaired") {
        repaired += 1;
      }
    }
  }
  return repaired;
}

async function loadPlayedLegs(
  adapter: SQLiteAdapter,
  instanceKey: string,
  gameIds: readonly string[],
): Promise<Set<number> | null> {
  try {
    const rows = await adapter.all<{ leg_index: unknown; game_id: unknown; provenance_game_id: unknown }>(
      `SELECT json_extract(raw_result_json, '$.workoutProvenance.legIndex') AS leg_index,
              game_id,
              json_extract(raw_result_json, '$.workoutProvenance.gameId') AS provenance_game_id
         FROM game_sessions
        WHERE (CASE
                 WHEN json_valid(raw_result_json) THEN json_extract(raw_result_json, '$.workoutProvenance.instanceKey')
                 ELSE NULL
               END) = ?`,
      [instanceKey],
    );
    const legs = new Set<number>();
    for (const row of rows) {
      const leg = row.leg_index;
      if (
        typeof leg === "number" &&
        Number.isSafeInteger(leg) &&
        leg >= 0 &&
        leg < gameIds.length &&
        row.game_id === gameIds[leg] &&
        row.provenance_game_id === gameIds[leg]
      ) {
        legs.add(leg);
      }
    }
    return legs;
  } catch {
    return null;
  }
}

function requireValidLegList(gameIds: unknown, field: string): string[] {
  if (!Array.isArray(gameIds) || gameIds.length === 0) {
    throw new Error(`${field} must be a non-empty array of game ids`);
  }
  if (gameIds.length > MAX_WORKOUT_GAME_IDS) {
    throw new Error(
      `${field} has ${gameIds.length} game ids (the maximum is ${MAX_WORKOUT_GAME_IDS})`,
    );
  }
  for (const gameId of gameIds) {
    if (typeof gameId !== "string" || gameId.trim() === "") {
      throw new Error(`${field} must contain only non-empty game id strings`);
    }
  }
  return gameIds as string[];
}

function storedLegList(row: WorkoutRow): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.game_ids_json);
  } catch {
    throw new Error(`workout instance ${row.date} has corrupt game_ids_json`);
  }
  return requireValidLegList(parsed, `workout instance ${row.date} game list`);
}

function ownsCurrentLeg(
  instance: WorkoutInstance | null,
  provenance: WorkoutSessionProvenance,
): boolean {
  return (
    instance !== null &&
    instance.status === "active" &&
    instance.date === provenance.instanceKey &&
    instance.currentIndex === provenance.legIndex &&
    instance.gameIds[provenance.legIndex] === provenance.gameId
  );
}

interface SummarySessionRow {
  id: string;
  game_id: string;
  normalized_result: number;
  xp: number;
  duration_ms: number;
  completed_at: number;
  persisted_order: number;
  workout_provenance?: unknown;
}

function parseSummaryProvenance(
  raw: unknown,
): WorkoutSessionProvenance | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isWorkoutSessionProvenance(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const MAX_SUMMARY_GAME_IDS = 400;

export interface WorkoutHistoryOptions {
  from?: string;
  to?: string;
  limit?: number;
  includeTemplates?: boolean;
}

export class WorkoutRepository {
  private readonly adapter: SQLiteAdapter;
  private readonly now: () => number;
  private metadataColumn: Promise<boolean> | null = null;

  constructor(adapter: SQLiteAdapter, now: () => number = () => Date.now()) {
    this.adapter = adapter;
    this.now = now;
  }

  private hasMetadataColumn(): Promise<boolean> {
    this.metadataColumn ??= this.adapter
      .all<{ name: string }>("PRAGMA table_info(workout_instances)")
      .then(
        (columns) =>
          columns.some((column) => column.name === "metadata_json"),
      )
      .catch(() => false);
    return this.metadataColumn;
  }

  async countCompleted(throughDate?: string): Promise<number> {
    if (
      throughDate !== undefined &&
      !/^\d{4}-\d{2}-\d{2}$/.test(throughDate)
    ) {
      throw new Error(`workout completion upper bound must be YYYY-MM-DD (got ${throughDate})`);
    }
    const dateBound = throughDate === undefined ? "" : " AND date <= ?";
    const row = await this.adapter.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM workout_instances WHERE status = 'completed' AND instr(date, '::') = 0${dateBound}`,
      throughDate === undefined ? [] : [throughDate],
    );
    return row?.n ?? 0;
  }

  async getByDate(date: string): Promise<WorkoutInstance | null> {
    const row = await this.adapter.get<WorkoutRow>(
      "SELECT * FROM workout_instances WHERE date = ?",
      [date],
    );
    return row ? rowToInstance(row) : null;
  }

  async getOrCreate(
    date: string,
    seed: { gameIds: string[]; seedVersion?: number },
    metadata?: WorkoutMetadata,
  ): Promise<WorkoutInstance> {
    const existing = await this.getByDate(date);
    if (existing) {
      return existing;
    }
    const now = this.now();
    const gameIds = seed.gameIds.slice();
    const seedVersion = seed.seedVersion ?? 0;
    const hasMetadataColumn =
      metadata !== undefined && (await this.hasMetadataColumn());
    if (hasMetadataColumn) {
      await this.adapter.run(
        `INSERT OR IGNORE INTO workout_instances
          (date, game_ids_json, status, current_index, reroll_attempt, seed_version, created_at, updated_at, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          date,
          JSON.stringify(gameIds),
          "active",
          0,
          0,
          seedVersion,
          now,
          now,
          JSON.stringify(metadata),
        ],
      );
    } else {
      await this.adapter.run(
        `INSERT OR IGNORE INTO workout_instances
          (date, game_ids_json, status, current_index, reroll_attempt, seed_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [date, JSON.stringify(gameIds), "active", 0, 0, seedVersion, now, now],
      );
    }
    const persisted = await this.getByDate(date);
    if (persisted) {
      return persisted;
    }
    return {
      date,
      gameIds,
      status: "active",
      currentIndex: 0,
      rerollAttempt: 0,
      seedVersion,
      createdAt: now,
      updatedAt: now,
      skippedIndices: [],
      ...(metadata ? { metadata } : {}),
    };
  }

  async advance(date: string): Promise<WorkoutInstance> {
    return this.adapter.transaction(async (txn) => {
      const row = await txn.get<WorkoutRow>(
        "SELECT * FROM workout_instances WHERE date = ?",
        [date],
      );
      const current = row ? rowToInstance(row) : null;
      if (!current) {
        throw new Error(`No workout instance for key ${date}`);
      }
      if (current.status === 'completed') {
        return current;
      }
      if (current.gameIds.length === 0) {
        throw new Error(`Cannot advance an empty workout instance for key ${date}`);
      }
      const nextIndex = Math.min(
        Math.max(current.currentIndex, 0) + 1,
        current.gameIds.length,
      );
      const status: WorkoutStatus =
        nextIndex >= current.gameIds.length ? "completed" : "active";
      const updatedAt = nextWorkoutUpdateTime(current, this.now());
      await txn.run(
        "UPDATE workout_instances SET current_index = ?, status = ?, updated_at = ? WHERE date = ?",
        [nextIndex, status, updatedAt, date],
      );
      return { ...current, currentIndex: nextIndex, status, updatedAt };
    });
  }

  async observeRepair(date: string): Promise<WorkoutRepairObservation | null> {
    const row = await this.adapter.get<WorkoutRow>(
      "SELECT * FROM workout_instances WHERE date = ?",
      [date],
    );
    if (!row) {
      return null;
    }
    return {
      date: row.date,
      gameIdsJson: row.game_ids_json,
      status: row.status,
      currentIndex: row.current_index,
      instance: rowToInstance(row),
    };
  }

  async applyRepair(
    observation: WorkoutRepairObservation,
    eligibleIds: ReadonlySet<string> | readonly string[],
  ): Promise<WorkoutInstance | null> {
    const { instance, changed } = reconcileWorkout(
      observation.instance,
      eligibleIds,
    );
    if (!instance) {
      const deleted = await this.adapter.run(
        `DELETE FROM workout_instances
         WHERE date = ? AND current_index = ? AND status = ? AND game_ids_json = ?`,
        [
          observation.date,
          observation.currentIndex,
          observation.status,
          observation.gameIdsJson,
        ],
      );
      if (deleted.changes > 0) {
        return null;
      }
      return this.getByDate(observation.date);
    }
    if (!changed) {
      return instance;
    }
    const committed = await this.persistRepaired(observation, instance);
    return committed ? instance : this.getByDate(observation.date);
  }

  async reconcile(
    date: string,
    eligibleIds: ReadonlySet<string> | readonly string[],
  ): Promise<WorkoutInstance | null> {
    const observation = await this.observeRepair(date);
    if (!observation) {
      return null;
    }
    return this.applyRepair(observation, eligibleIds);
  }

  private async persistRepaired(
    observation: WorkoutRepairObservation,
    instance: WorkoutInstance,
  ): Promise<boolean> {
    const updatedAt = nextWorkoutUpdateTime(instance, this.now());
    const applied = await this.adapter.run(
      `UPDATE workout_instances
       SET game_ids_json = ?, current_index = ?, status = ?, updated_at = ?
       WHERE date = ? AND current_index = ? AND status = ? AND game_ids_json = ?`,
      [
        JSON.stringify(instance.gameIds),
        instance.currentIndex,
        instance.status,
        updatedAt,
        observation.date,
        observation.currentIndex,
        observation.status,
        observation.gameIdsJson,
      ],
    );
    return applied.changes > 0;
  }

  async applyReroll(
    date: string,
    newGameIds: string[],
    newAttempt: number,
    expected?: RerollBaseline,
  ): Promise<WorkoutInstance> {
    const row = await this.adapter.get<WorkoutRow>(
      "SELECT * FROM workout_instances WHERE date = ?",
      [date],
    );
    if (!row) {
      throw new Error(`No workout instance for key ${date}`);
    }
    const current = rowToInstance(row);
    const storedList = storedLegList(row);
    const incoming = requireValidLegList(newGameIds, 'applyReroll newGameIds');
    if (current.gameIds.length === 0) {
      throw new Error(`Cannot reroll an empty workout instance for key ${date}`);
    }
    const completedPrefix = storedList.slice(0, current.currentIndex);
    const future = incoming.slice(current.currentIndex);
    const merged = [...completedPrefix, ...future];
    const updatedAt = nextWorkoutUpdateTime(current, this.now());
    const baseline = expected ?? current;
    if (
      JSON.stringify(baseline.gameIds) !== JSON.stringify(current.gameIds)
    ) {
      throw new WorkoutWriteConflictError(date);
    }
    const applied = await applyWorkoutPositionCas(
      (sql: string, params: SQLiteValue[]) => this.adapter.run(sql, [...params]),
      {
        date,
        status: current.status,
        currentIndex: baseline.currentIndex,
        updatedAt: current.updatedAt,
        rerollAttempt: baseline.rerollAttempt,
        seedVersion: current.seedVersion,
        gameIdsJson: row.game_ids_json,
      },
      'reroll',
      [JSON.stringify(merged), newAttempt, updatedAt],
    );
    if (!applied) {
      throw new WorkoutWriteConflictError(date);
    }
    return {
      ...current,
      gameIds: merged,
      rerollAttempt: newAttempt,
      updatedAt,
    };
  }

  async listHistory(
    options: WorkoutHistoryOptions = {},
  ): Promise<WorkoutInstance[]> {
    const limit = Math.max(1, options.limit ?? 30);
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (options.from) {
      clauses.push("date >= ?");
      params.push(options.from);
    }
    if (
      options.to &&
      /^\d{4}-\d{2}-\d{2}$/.test(options.to)
    ) {
      clauses.push("date < ?");
      params.push(nextDate(options.to));
    }
    if (options.includeTemplates === false) {
      clauses.push("instr(date, '::') = 0");
    }
    const where =
      clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = await this.adapter.all<WorkoutRow>(
      `SELECT * FROM workout_instances ${where} ORDER BY substr(date, 1, 10) DESC, date ASC LIMIT ?`,
      [...params, limit],
    );
    return rows.map(rowToInstance);
  }

  async listRecent(limit = 30): Promise<WorkoutInstance[]> {
    return this.listHistory({ limit });
  }

  async listActiveInstances(limit = 20): Promise<WorkoutInstance[]> {
    const rows = await this.adapter.all<WorkoutRow>(
      "SELECT * FROM workout_instances WHERE status = 'active' ORDER BY updated_at DESC LIMIT ?",
      [Math.max(1, limit)],
    );
    return rows.map(rowToInstance);
  }

  async findActiveInstanceForSession(
    session: Pick<GameSessionRecord, "gameId" | "workoutProvenance">,
  ): Promise<WorkoutInstance | null> {
    const provenance = session.workoutProvenance;
    if (
      !isWorkoutSessionProvenance(provenance) ||
      provenance.gameId !== session.gameId
    ) {
      return null;
    }
    const instance = await this.getByDate(provenance.instanceKey);
    return ownsCurrentLeg(instance, provenance) ? instance : null;
  }

  async advanceForSession(
    session: Pick<GameSessionRecord, "gameId" | "workoutProvenance">,
  ): Promise<WorkoutAdvanceResult> {
    const provenance = session.workoutProvenance;
    if (
      !isWorkoutSessionProvenance(provenance) ||
      provenance.gameId !== session.gameId
    ) {
      return { advanced: false, instance: null };
    }

    return this.adapter.transaction((txn) =>
      advanceForSessionInTx(txn, {
        instanceKey: provenance.instanceKey,
        legIndex: provenance.legIndex,
        gameId: provenance.gameId,
        sessionId: "",
        nowMs: this.now(),
      }),
    );
  }

  async skipToLeg(date: string, targetIndex: number): Promise<WorkoutInstance | null> {
    return this.adapter.transaction(async (txn) => {
      const row = await txn.get<WorkoutRow>(
        "SELECT * FROM workout_instances WHERE date = ?",
        [date],
      );
      const current = row ? rowToInstance(row) : null;
      if (!row || !current) {
        return null;
      }
      if (current.status !== "active") {
        return current;
      }
      const legCount = storedLegList(row).length;
      if (
        !Number.isSafeInteger(targetIndex) ||
        targetIndex <= current.currentIndex ||
        targetIndex > legCount - 1
      ) {
        throw new Error(
          `skipToLeg: target ${targetIndex} is not a skippable leg of "${date}" ` +
            `(position ${current.currentIndex}, ${legCount} legs)`,
        );
      }
      const skipped = new Set(current.skippedIndices);
      const played =
        (await loadPlayedLegs(txn, date, current.gameIds)) ?? new Set<number>();
      for (let index = current.currentIndex; index < targetIndex; index += 1) {
        if (!played.has(index)) {
          skipped.add(index);
        }
      }
      const skippedJson = JSON.stringify([...skipped].sort((a, b) => a - b));
      const status: WorkoutStatus =
        targetIndex >= legCount ? "completed" : "active";
      const updatedAt = nextWorkoutUpdateTime(current, this.now());
      const update = await applyWorkoutPositionCas(
        (sql: string, params: SQLiteValue[]) => txn.run(sql, [...params]),
        {
          date,
          status: current.status,
          currentIndex: current.currentIndex,
          updatedAt: current.updatedAt,
          rerollAttempt: current.rerollAttempt,
          seedVersion: current.seedVersion,
          gameIdsJson: row.game_ids_json,
        },
        'skipTo',
        [targetIndex, status, skippedJson, updatedAt],
      );
      if (!update) {
        const latestRow = await txn.get<WorkoutRow>(
          "SELECT * FROM workout_instances WHERE date = ?",
          [date],
        );
        return latestRow ? rowToInstance(latestRow) : null;
      }
      return {
        ...current,
        currentIndex: targetIndex,
        status,
        skippedIndices: [...skipped].sort((a, b) => a - b),
        updatedAt,
      };
    });
  }

  async reconcileActiveInstances(
    eligibleIds: ReadonlySet<string> | readonly string[],
    limit = 20,
  ): Promise<WorkoutInstance[]> {
    const actives = await this.listActiveInstances(limit);
    const repaired: WorkoutInstance[] = [];
    for (const instance of actives) {
      const observation = await this.observeRepair(instance.date);
      if (!observation) {
        continue;
      }
      const fixed = await this.applyRepair(observation, eligibleIds);
      if (fixed) {
        repaired.push(fixed);
      }
    }
    return repaired;
  }

  private async sessionsForInstances(
    instances: readonly WorkoutInstance[],
  ): Promise<SummarySessionRow[]> {
    if (instances.length === 0) {
      return [];
    }
    const idSet = new Set<string>();
    const windows = new Map<string, number>();
    for (const instance of instances) {
      const date = parseInstanceKey(instance.date).date;
      windows.set(date, Math.min(windows.get(date) ?? Infinity, instance.createdAt));
      for (const gameId of instance.gameIds) {
        idSet.add(gameId);
      }
    }
    const ids = [...idSet].slice(0, MAX_SUMMARY_GAME_IDS);
    if (ids.length === 0) {
      return [];
    }
    const placeholders = ids.map(() => "?").join(", ");
    const columns =
      "id, game_id, normalized_result, xp, duration_ms, completed_at, rowid AS persisted_order";
    const windowParams: SQLiteValue[] = [];
    const windowSql = [...windows].map(([date, fromMs]) => {
      const [year, month, day] = date.split("-").map(Number);
      const endMs = new Date(year, month - 1, day + 1).getTime();
      windowParams.push(fromMs, endMs);
      return "(completed_at >= ? AND completed_at < ?)";
    }).join(" OR ");
    const fromWhere = `FROM game_sessions
       WHERE game_id IN (${placeholders}) AND (${windowSql})
       ORDER BY completed_at ASC`;
    const keys = [...new Set(instances.map((instance) => instance.date))];
    const keyPlaceholders = keys.map(() => "?").join(", ");
    try {
      return await this.adapter.all<SummarySessionRow>(
        `SELECT ${columns},
                json_extract(raw_result_json, '$.workoutProvenance') AS workout_provenance
         FROM game_sessions
         WHERE game_id IN (${placeholders}) AND (
           json_extract(raw_result_json, '$.workoutProvenance.instanceKey') IN (${keyPlaceholders})
           OR ${windowSql})
         ORDER BY completed_at ASC`,
        [...ids, ...keys, ...windowParams],
      );
    } catch {
      return this.adapter.all<SummarySessionRow>(`SELECT ${columns} ${fromWhere}`, [...ids, ...windowParams]);
    }
  }

  private static toSessionRef(row: SummarySessionRow): WorkoutSessionRef {
    const workoutProvenance = parseSummaryProvenance(row.workout_provenance);
    return {
      gameId: row.game_id,
      normalizedResult: row.normalized_result,
      xp: row.xp,
      durationMs: row.duration_ms,
      completedAt: row.completed_at,
      persistedOrder: row.persisted_order,
      ...(workoutProvenance ? { workoutProvenance } : {}),
    };
  }

  async getWorkoutSummary(
    key: string,
    reasons: readonly WorkoutSelectionReason[] | null = null,
  ): Promise<WorkoutCompletionSummary | null> {
    const instance = await this.getByDate(key);
    if (!instance) {
      return null;
    }
    const rows = await this.sessionsForInstances([instance]);
    return buildWorkoutSummary(
      instance,
      rows.map(WorkoutRepository.toSessionRef),
      reasons,
    );
  }

  async listRecentSummaries(
    limit = 14,
    reasonsForKey?: (key: string) => readonly WorkoutSelectionReason[] | null,
  ): Promise<WorkoutCompletionSummary[]> {
    const instances = await this.listHistory({ limit });
    if (instances.length === 0) {
      return [];
    }
    const rows = await this.sessionsForInstances(instances);
    const records = rows.map(WorkoutRepository.toSessionRef);
    return instances.map((instance) =>
      buildWorkoutSummary(
        instance,
        records,
        reasonsForKey ? reasonsForKey(instance.date) : null,
      ),
    );
  }
}
