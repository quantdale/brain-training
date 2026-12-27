import type { SyncTableName } from './types';

export type ChangeOperation = 'upsert' | 'delete';

export interface ChangeLogEntry {
  readonly seq: number;
  readonly table: SyncTableName;
  readonly rowId: string;
  readonly op: ChangeOperation;
  readonly changedAt: number;
}

export interface ChangeLogCursor {
  readonly lastSeq: number;
}

export type ChangeLogInput = Omit<ChangeLogEntry, 'seq' | 'changedAt'> & {
  readonly changedAt?: number;
};

export interface ChangeTracker {
  record(input: ChangeLogInput): number;
  head(): ChangeLogCursor;
  since(cursor: ChangeLogCursor): ChangeLogEntry[];
}

export function createInMemoryChangeTracker(now: () => number = Date.now): ChangeTracker {
  let seq = 0;
  const entries: ChangeLogEntry[] = [];

  return {
    record(input: ChangeLogInput): number {
      seq += 1;
      entries.push({
        seq,
        table: input.table,
        rowId: input.rowId,
        op: input.op,
        changedAt: input.changedAt ?? now(),
      });
      return seq;
    },
    head(): ChangeLogCursor {
      return { lastSeq: seq };
    },
    since(cursor: ChangeLogCursor): ChangeLogEntry[] {
      return entries.filter((e) => e.seq > cursor.lastSeq);
    },
  };
}

export function coalesceByRow(
  entries: readonly ChangeLogEntry[],
): ChangeLogEntry[] {
  const latest = new Map<string, ChangeLogEntry>();
  for (const entry of entries) {
    const key = `${entry.table}\u0000${entry.rowId}`;
    const current = latest.get(key);
    if (current === undefined || entry.seq > current.seq) {
      latest.set(key, entry);
    }
  }
  return [...latest.values()].sort((a, b) =>
    a.table === b.table
      ? a.rowId < b.rowId
        ? -1
        : a.rowId > b.rowId
          ? 1
          : 0
      : a.table < b.table
        ? -1
        : 1,
  );
}
