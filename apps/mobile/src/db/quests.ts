import type { SQLiteAdapter } from './adapter';
import { buildInPlaceholders, chunk } from './query';
import type { JsonValue } from './types';

export type QuestKind = 'daily' | 'weekly' | 'longterm';

export interface QuestDefinition {
  id: string;
  kind: QuestKind;
  title: string;
  description: string;
  criteria: unknown;
  rewardXp: number;
  rewardCurrency: number;
  version: number;
}

export interface QuestProgress {
  questId: string;
  period: string;
  progress: number;
  completedAt: number | null;
  claimedAt: number | null;
}

export interface QuestProgressUpdate {
  questId: string;
  period: string;
  progress: number;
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
  constructor(
    private readonly adapter: SQLiteAdapter,
    private readonly now: () => number = () => Date.now(),
  ) {}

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

  async listDefinitions(): Promise<QuestDefinition[]> {
    const rows = await this.adapter.all<QuestRow>(SELECT_ALL);
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      description: r.description,
      criteria: parseJsonOrNull(r.criteria_json),
      rewardXp: r.reward_xp,
      rewardCurrency: r.reward_currency,
      version: r.version,
    }));
  }

  async hasAllDefinitionIds(ids: readonly string[]): Promise<boolean> {
    for (const batch of chunk([...new Set(ids)])) {
      const found = await this.adapter.get<{ count: number }>(
        `SELECT COUNT(*) AS count FROM quests WHERE id IN (${buildInPlaceholders(batch.length)})`, batch,
      );
      if (found?.count !== batch.length) return false;
    }
    return true;
  }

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

  async listProgressForPeriod(period: string, txn?: SQLiteAdapter): Promise<QuestProgress[]> {
    const validPeriod = requireNonEmptyString(period, 'quest progress period');
    const rows = await (txn ?? this.adapter).all<QuestProgressRow>(SELECT_PERIOD_PROGRESS, [validPeriod]);
    return rows.map(mapProgressRow);
  }

  async listProgressForQuest(questId: string): Promise<QuestProgress[]> {
    const validQuestId = requireNonEmptyString(questId, 'quest progress questId');
    const rows = await this.adapter.all<QuestProgressRow>(SELECT_QUEST_PROGRESS, [validQuestId]);
    return rows.map(mapProgressRow);
  }

  async listAllProgress(): Promise<QuestProgress[]> {
    const rows = await this.adapter.all<QuestProgressRow>(SELECT_ALL_PROGRESS);
    return rows.map(mapProgressRow);
  }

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

function parseJsonOrNull(raw: string): JsonValue {
  try {
    return JSON.parse(raw) as JsonValue;
  } catch {
    return null;
  }
}
