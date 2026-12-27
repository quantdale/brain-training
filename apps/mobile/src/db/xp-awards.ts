import type { SQLiteAdapter } from './adapter';
import { XP_WRITE_WITHIN_SAFE_BOUNDS } from './economy-write-bounds';

export interface XpAward {
  id: number;
  amount: number;
  reason: string;
  source: string;
  createdAt: number;
}

interface XpAwardRow {
  id: number;
  amount: number;
  reason: string;
  source: string;
  created_at: number;
}

const INSERT = `INSERT INTO xp_awards (amount, reason, source, created_at)
  SELECT ?, ?, ?, ? WHERE ${XP_WRITE_WITHIN_SAFE_BOUNDS}`;
const SELECT_TOTAL = 'SELECT COALESCE(SUM(amount), 0) AS total FROM xp_awards';
const SELECT_RECENT =
  'SELECT id, amount, reason, source, created_at FROM xp_awards';

function requireThroughMs(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`xp awards upper bound must be a safe integer (got ${String(value)})`);
  }
  return value;
}

export class XpAwardsRepository {
  constructor(
    private readonly adapter: SQLiteAdapter,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async award(amount: number, reason: string, source: string, txn?: SQLiteAdapter): Promise<XpAward> {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error(`xp award amount must be a positive integer within the safe range, got ${amount}`);
    }
    const createdAt = this.now();
    if (!Number.isSafeInteger(createdAt)) {
      throw new Error(`xp award createdAt must be a safe integer (got ${String(createdAt)})`);
    }
    const a = txn ?? this.adapter;
    const result = await a.run(INSERT, [amount, reason, source, createdAt, amount]);
    if (result.changes === 0) throw new RangeError('combined XP total must remain a safe integer');
    return { id: result.lastInsertRowId, amount, reason, source, createdAt };
  }

  async getTotalAwardedXp(throughMs?: number): Promise<number> {
    const params = throughMs === undefined ? [] : [requireThroughMs(throughMs)];
    const row = await this.adapter.get<{ total: number }>(
      `${SELECT_TOTAL}${throughMs === undefined ? '' : ' WHERE created_at <= ?'}`,
      params,
    );
    return row?.total ?? 0;
  }

  async list(limit = 100, throughMs?: number): Promise<XpAward[]> {
    const bound = throughMs === undefined ? undefined : requireThroughMs(throughMs);
    const rows = await this.adapter.all<XpAwardRow>(
      `${SELECT_RECENT}${bound === undefined ? '' : ' WHERE created_at <= ?'} ORDER BY id DESC LIMIT ?`,
      bound === undefined ? [limit] : [bound, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      amount: r.amount,
      reason: r.reason,
      source: r.source,
      createdAt: r.created_at,
    }));
  }

  async listByCreatedAt(limit = 100, throughMs?: number): Promise<XpAward[]> {
    const bound = throughMs === undefined ? undefined : requireThroughMs(throughMs);
    const rows = await this.adapter.all<XpAwardRow>(
      `${SELECT_RECENT}${bound === undefined ? '' : ' WHERE created_at <= ?'} ORDER BY created_at DESC, CAST(id AS TEXT) DESC LIMIT ?`,
      bound === undefined ? [limit] : [bound, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      amount: r.amount,
      reason: r.reason,
      source: r.source,
      createdAt: r.created_at,
    }));
  }
}
