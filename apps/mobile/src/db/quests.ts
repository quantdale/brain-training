import type { SQLiteAdapter } from './adapter';
import { buildInPlaceholders, chunk } from './query';
import type { JsonValue } from './types';

/**
 * Quest definitions + per-period progress (constitution §18: daily/weekly
 * quests). Definitions are seeded from a versioned app module; progress rows
 * are keyed by period (daily -> local date `YYYY-MM-DD`, weekly -> ISO week
 * `YYYY-Www`). `completed_at` / `claimed_at` gate rewards.
 */

export type QuestKind = 'daily' | 'weekly' | 'longterm';

export interface QuestDefinition {
  id: string;
  kind: QuestKind;
  title: string;
  description: string;
  /** Versioned opaque criteria document owned by the quest engine. */
  criteria: unknown;
  rewardXp: number;
  rewardCurrency: number;
  version: number;
}

export interface QuestProgress {
  questId: string;
  period: string;
  /** Raw progress toward the criteria target (0..target). */
  progress: number;
  /** Unix epoch ms when the target was reached, or null. */
  completedAt: number | null;
  /** Unix epoch ms when the reward was claimed, or null. */
  claimedAt: number | null;
}

export interface QuestProgressUpdate {
  questId: string;
  period: string;
  /** Absolute new progress value (>= 0); the row keeps the max seen. */
  progress: number;
  /** Called when progress first reaches `target` (definitions provide it). */
  completedAt?: number | null;
}

interface QuestRow {
  id: string;
  kind: QuestKind;
  title: string;
  description: string;
  criteria_json: string;
  reward_xp: number;
  reward_currency: number;
  version: number;
}

interface QuestProgressRow {
  quest_id: string;
  period: string;
  progress: number;
  completed_at: number | null;
  claimed_at: number | null;
}

const UPSERT_DEFINITION = `
  INSERT INTO quests (id, kind, title, description, criteria_json, reward_xp, reward_currency, version)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET
    kind = excluded.kind,
    title = excluded.title,
    description = excluded.description,
    criteria_json = excluded.criteria_json,
    reward_xp = excluded.reward_xp,
    reward_currency = excluded.reward_currency,
    version = excluded.version`;
const SELECT_ALL = `SELECT id, kind, title, description, criteria_json, reward_xp, reward_currency, version FROM quests ORDER BY id`;
const SELECT_PROGRESS =
  'SELECT quest_id, period, progress, completed_at, claimed_at FROM quest_progress WHERE quest_id = ? AND period = ?';
const UPSERT_PROGRESS = `
  INSERT INTO quest_progress (quest_id, period, progress, completed_at, claimed_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT (quest_id, period) DO UPDATE SET
    progress = MAX(quest_progress.progress, excluded.progress),
    completed_at = COALESCE(quest_progress.completed_at, excluded.completed_at),
    claimed_at = COALESCE(quest_progress.claimed_at, excluded.claimed_at)`;
const CLAIM_PROGRESS = `
  UPDATE quest_progress SET claimed_at = ?
  WHERE quest_id = ? AND period = ?
    AND claimed_at IS NULL
    AND completed_at IS NOT NULL`;
const SELECT_PERIOD_PROGRESS =
  'SELECT quest_id, period, progress, completed_at, claimed_at FROM quest_progress WHERE period = ? ORDER BY quest_id';
const SELECT_QUEST_PROGRESS =
  'SELECT quest_id, period, progress, completed_at, claimed_at FROM quest_progress WHERE quest_id = ? ORDER BY period';
const SELECT_ALL_PROGRESS =
  'SELECT quest_id, period, progress, completed_at, claimed_at FROM quest_progress ORDER BY quest_id, period';

export class QuestRepository {
  /**
   * @param now Injectable clock (Unix epoch ms) so tests are deterministic.
   */
  constructor(
    private readonly adapter: SQLiteAdapter,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Seed/replace a quest definition (idempotent upsert). */
  async upsertDefinition(definition: QuestDefinition): Promise<void> {
    const id = requireNonEmptyString(definition.id, 'quest definition id');
    const kind = requireQuestKind(definition.kind);
    const title = requireNonEmptyString(definition.title, 'quest definition title');
    const description = requireNonEmptyString(
      definition.description,
      'quest definition description',
    );
    const criteriaJson = serializeCriteria(definition.criteria);
    const rewardXp = requireNonNegativeSafeInteger(
      definition.rewardXp,
      'quest definition rewardXp',
    );
    const rewardCurrency = requireNonNegativeSafeInteger(
      definition.rewardCurrency,
      'quest definition rewardCurrency',
    );
    const version = requirePositiveSafeInteger(definition.version, 'quest definition version');
    await this.adapter.run(UPSERT_DEFINITION, [
      id,
      kind,
      title,
      description,
      criteriaJson,
      rewardXp,
      rewardCurrency,
      version,
    ]);
  }

  /** All quest definitions, in id order. */
  async listDefinitions(): Promise<QuestDefinition[]> {
    const rows = await this.adapter.all<QuestRow>(SELECT_ALL);
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      description: r.description,
      // Corrupt JSON degrades to a null criteria document instead of throwing:
      // definitions are re-seeded (and thus healed) from the versioned app
      // module at startup, so a read must never crash on a bad row.
      criteria: parseJsonOrNull(r.criteria_json),
      rewardXp: r.reward_xp,
      rewardCurrency: r.reward_currency,
      version: r.version,
    }));
  }

  /** Verify every required definition exists, without loading its criteria. */
  async hasAllDefinitionIds(ids: readonly string[]): Promise<boolean> {
    for (const batch of chunk([...new Set(ids)])) {
      const found = await this.adapter.get<{ count: number }>(
        `SELECT COUNT(*) AS count FROM quests WHERE id IN (${buildInPlaceholders(batch.length)})`, batch,
      );
      if (found?.count !== batch.length) return false;
    }
    return true;
  }

  /**
   * Record progress for one quest in a period. Monotonic: a lower value never
   * reduces stored progress; `completedAt` sticks once set. Returns the row.
   */
  async recordProgress(update: QuestProgressUpdate): Promise<QuestProgress> {
    const questId = requireNonEmptyString(update.questId, 'quest progress questId');
    const period = requireNonEmptyString(update.period, 'quest progress period');
    const progress = requireNonNegativeSafeInteger(update.progress, 'quest progress progress');
    const explicitCompletedAt =
      update.completedAt === undefined
        ? undefined
        : requireSafeIntegerOrNull(update.completedAt, 'quest progress completedAt');
    const current = await this.adapter.get<QuestProgressRow>(SELECT_PROGRESS, [
      questId,
      period,
    ]);
    const completedAt =
      explicitCompletedAt !== undefined
        ? explicitCompletedAt
        : (current?.completed_at ?? null);
    await this.adapter.run(UPSERT_PROGRESS, [
      questId,
      period,
      progress,
      completedAt,
      current?.claimed_at ?? null,
    ]);
    const row = await this.adapter.get<QuestProgressRow>(SELECT_PROGRESS, [
      questId,
      period,
    ]);
    if (!row) {
      throw new Error(`quest progress row missing after upsert (${questId}/${period})`);
    }
    return mapProgressRow(row);
  }

  /** Progress for all quests in one period. `txn` reads inside a transaction (task 7.3). */
  async listProgressForPeriod(period: string, txn?: SQLiteAdapter): Promise<QuestProgress[]> {
    const validPeriod = requireNonEmptyString(period, 'quest progress period');
    const rows = await (txn ?? this.adapter).all<QuestProgressRow>(SELECT_PERIOD_PROGRESS, [validPeriod]);
    return rows.map(mapProgressRow);
  }

  /**
   * Progress history for ONE quest across every period it has rows for
   * (engagement V2: quest history). Ordered by period ascending. Additive —
   * existing callers are unaffected.
   */
  async listProgressForQuest(questId: string): Promise<QuestProgress[]> {
    const validQuestId = requireNonEmptyString(questId, 'quest progress questId');
    const rows = await this.adapter.all<QuestProgressRow>(SELECT_QUEST_PROGRESS, [validQuestId]);
    return rows.map(mapProgressRow);
  }

  /** Every progress row ever written (history projection source), period-ascending per quest. */
  async listAllProgress(): Promise<QuestProgress[]> {
    const rows = await this.adapter.all<QuestProgressRow>(SELECT_ALL_PROGRESS);
    return rows.map(mapProgressRow);
  }

  /**
   * Mark a COMPLETED quest's reward as claimed. Returns true when this call
   * performed the claim (the row was not already claimed). Rows whose target
   * was never reached (`completed_at IS NULL`) can never have their claim
   * marker burned — a stale/direct caller cannot permanently destroy a quest
   * reward before it is earned (W13 hardening). `txn` runs it inside a
   * transaction (task 7.3).
   */
  async claim(questId: string, period: string, txn?: SQLiteAdapter): Promise<boolean> {
    const validQuestId = requireNonEmptyString(questId, 'quest claim questId');
    const validPeriod = requireNonEmptyString(period, 'quest claim period');
    const now = this.now();
    if (!Number.isSafeInteger(now)) {
      throw new RangeError('quest claim timestamp must be a safe integer');
    }
    const result = await (txn ?? this.adapter).run(CLAIM_PROGRESS, [now, validQuestId, validPeriod]);
    return result.changes > 0;
  }
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value;
}

function requireQuestKind(value: unknown): QuestKind {
  if (value !== 'daily' && value !== 'weekly' && value !== 'longterm') {
    throw new TypeError('quest definition kind is invalid');
  }
  return value;
}

function requireNonNegativeSafeInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative safe integer`);
  }
  return value;
}

function requirePositiveSafeInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${field} must be a positive safe integer`);
  }
  return value;
}

function requireSafeIntegerOrNull(value: unknown, field: string): number | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`${field} must be a safe integer or null`);
  }
  return value;
}

function serializeCriteria(criteria: unknown): string {
  const serialized = JSON.stringify(criteria);
  if (serialized === undefined) {
    throw new TypeError('quest definition criteria must be JSON-serializable');
  }
  return serialized;
}

function mapProgressRow(row: QuestProgressRow): QuestProgress {
  return {
    questId: row.quest_id,
    period: row.period,
    progress: row.progress,
    completedAt: row.completed_at,
    claimedAt: row.claimed_at,
  };
}

/** Decode the opaque criteria document; malformed text has no criteria. */
function parseJsonOrNull(raw: string): JsonValue {
  try {
    return JSON.parse(raw) as JsonValue;
  } catch {
    return null;
  }
}
