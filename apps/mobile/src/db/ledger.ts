import type { SQLiteAdapter } from './adapter';
import type { LedgerEntry } from './types';
import { CURRENCY_WRITE_WITHIN_SAFE_BOUNDS } from './economy-write-bounds';

interface LedgerRow {
  id: number;
  amount: number;
  reason: string;
  session_id: string | null;
  created_at: number;
  operation_id: string | null;
}

const SELECT_ORDERED = `SELECT id, amount, reason, session_id, created_at, operation_id
  FROM currency_ledger ORDER BY id ASC LIMIT ?`;
const SELECT_RECENT = `SELECT id, amount, reason, session_id, created_at, operation_id
  FROM currency_ledger`;
const SELECT_BALANCE = 'SELECT balance FROM currency_balance';
const SELECT_BY_OPERATION =
  'SELECT id, amount, reason, session_id, created_at, operation_id FROM currency_ledger WHERE operation_id = ?';
const INSERT_ENTRY =
  `INSERT OR IGNORE INTO currency_ledger (amount, reason, session_id, created_at, operation_id)
   SELECT ?, ?, ?, ?, ? WHERE ${CURRENCY_WRITE_WITHIN_SAFE_BOUNDS}`;

function requireLedgerInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`ledger ${field} must be a safe integer`);
  }
  return value;
}

function requireLedgerString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`ledger ${field} must be a non-empty string`);
  }
  return value;
}

function mapRow(row: LedgerRow): LedgerEntry {
  return {
    id: row.id,
    amount: row.amount,
    reason: row.reason,
    sessionId: row.session_id,
    createdAt: row.created_at,
  };
}

export class LedgerRepository {
  constructor(
    private readonly adapter: SQLiteAdapter,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async append(
    entry: { amount: number; reason: string; sessionId?: string | null; createdAt?: number; operationId?: string | null },
    txn?: SQLiteAdapter,
  ): Promise<LedgerEntry> {
    const a = txn ?? this.adapter;
    const amount = requireLedgerInteger(entry.amount, 'amount');
    const reason = requireLedgerString(entry.reason, 'reason');
    const createdAt = requireLedgerInteger(entry.createdAt ?? this.now(), 'createdAt');
    const sessionId = entry.sessionId ?? null;
    const operationId = entry.operationId ?? null;
    if (sessionId !== null) {
      requireLedgerString(sessionId, 'sessionId');
    }
    if (operationId !== null) {
      requireLedgerString(operationId, 'operationId');
    }
    if (operationId !== null) {
      const existing = await a.get<LedgerRow>(SELECT_BY_OPERATION, [operationId]);
      if (existing) {
        return mapRow(existing);
      }
    }
    const result = await a.run(INSERT_ENTRY, [amount, reason, sessionId, createdAt, operationId, amount]);
    if (result.changes === 0) {
      const winner = operationId === null ? null : await a.get<LedgerRow>(SELECT_BY_OPERATION, [operationId]);
      if (winner) return mapRow(winner);
      throw new RangeError('ledger balance must remain a safe integer');
    }
    return { id: result.lastInsertRowId, amount, reason, sessionId, createdAt };
  }

  async getBalance(txn?: SQLiteAdapter): Promise<number> {
    const row = await (txn ?? this.adapter).get<{ balance: number }>(SELECT_BALANCE);
    return row?.balance ?? 0;
  }

  async getByOperation(operationId: string, txn?: SQLiteAdapter): Promise<LedgerEntry | null> {
    const row = await (txn ?? this.adapter).get<LedgerRow>(SELECT_BY_OPERATION, [operationId]);
    return row ? mapRow(row) : null;
  }

  async list(limit = 100): Promise<LedgerEntry[]> {
    const rows = await this.adapter.all<LedgerRow>(SELECT_ORDERED, [limit]);
    return rows.map(mapRow);
  }

  async listRecent(limit = 100, throughMs?: number): Promise<LedgerEntry[]> {
    if (throughMs !== undefined && !Number.isSafeInteger(throughMs)) {
      throw new Error('ledger history upper bound must be a safe integer');
    }
    const rows = await this.adapter.all<LedgerRow>(
      `${SELECT_RECENT}${throughMs === undefined ? '' : ' WHERE created_at <= ?'} ORDER BY id DESC LIMIT ?`,
      throughMs === undefined ? [limit] : [throughMs, limit],
    );
    return rows.map(mapRow);
  }

  async listByCreatedAt(limit = 100, throughMs?: number): Promise<LedgerEntry[]> {
    if (throughMs !== undefined && !Number.isSafeInteger(throughMs)) {
      throw new Error('ledger history upper bound must be a safe integer');
    }
    const rows = await this.adapter.all<LedgerRow>(
      `${SELECT_RECENT}${throughMs === undefined ? '' : ' WHERE created_at <= ?'} ORDER BY created_at DESC, CAST(id AS TEXT) DESC LIMIT ?`,
      throughMs === undefined ? [limit] : [throughMs, limit],
    );
    return rows.map(mapRow);
  }
}
