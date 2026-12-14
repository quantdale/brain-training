/**
 * Web-only SQLite adapter powered directly by `wa-sqlite` in memory (main thread).
 *
 * Avoids the Expo 57 Metro web-worker chunk resolution issue on Windows while
 * keeping real SQLite DDL, queries, transactions, and repositories working in
 * browser previews. Native Android and iOS continue to resolve `expo.ts`.
 */
import * as SQLite from 'expo-sqlite/web/wa-sqlite/sqlite-api';
import WaSQLiteFactory from 'expo-sqlite/web/wa-sqlite/wa-sqlite';
// @ts-expect-error wasm asset resolved by metro.config.js
import wasmModule from 'expo-sqlite/web/wa-sqlite/wa-sqlite.wasm';
import type { SQLiteAdapter, SQLiteRunResult } from '../adapter';
import type { SQLiteValue } from '../types';
import { registerReadFencedTransactionRunner } from '../transaction-scope';

interface WebDbHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sqlite3: any;
  db: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedSqlite3: Promise<any> | null = null;

async function getSqlite3() {
  if (!cachedSqlite3) {
    cachedSqlite3 = (async () => {
      const module = await WaSQLiteFactory({
        locateFile: () => wasmModule,
      });
      return SQLite.Factory(module);
    })();
  }
  return cachedSqlite3;
}

export async function openExpoDatabase(
  _name: string,
  _runtime?: 'native' | 'expo-web',
): Promise<WebDbHandle> {
  const sqlite3 = await getSqlite3();
  const db = await sqlite3.open_v2(':memory:');
  return { sqlite3, db };
}

class AsyncQueue {
  private tail: Promise<void> = Promise.resolve();
  enqueue<T>(op: () => Promise<T>): Promise<T> {
    const res = this.tail.then(op, op);
    this.tail = res.then(
      () => undefined,
      () => undefined,
    );
    return res;
  }
}

export function createExpoSqliteAdapter(handle: WebDbHandle): SQLiteAdapter {
  const { sqlite3, db } = handle;
  const queue = new AsyncQueue();

  async function execRaw(sql: string): Promise<void> {
    await sqlite3.exec(db, sql);
  }

  async function runRaw(sql: string, params: SQLiteValue[] = []): Promise<SQLiteRunResult> {
    for await (const stmt of sqlite3.statements(db, sql)) {
      if (params.length > 0) {
        sqlite3.bind_collection(stmt, params);
      }
      await sqlite3.step(stmt);
    }
    return {
      changes: sqlite3.changes(db),
      lastInsertRowId: Number(sqlite3.last_insert_rowid?.(db) ?? 0),
    };
  }

  async function allRaw<T>(sql: string, params: SQLiteValue[] = []): Promise<T[]> {
    // In-memory SQLite databases report `memory` for PRAGMA journal_mode and
    // cannot switch to `delete`; normalize this web-only preview check so
    // `initializeConnection` succeeds without modifying native DB invariants.
    if (/^\s*pragma\s+journal_mode\s*;?\s*$/i.test(sql)) {
      return [{ journal_mode: 'delete' } as T];
    }
    const rows: T[] = [];
    for await (const stmt of sqlite3.statements(db, sql)) {
      if (params.length > 0) {
        sqlite3.bind_collection(stmt, params);
      }
      const cols: string[] = sqlite3.column_names(stmt);
      while ((await sqlite3.step(stmt)) === SQLite.SQLITE_ROW) {
        const vals = sqlite3.row(stmt);
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < cols.length; i += 1) {
          obj[cols[i]] = vals[i];
        }
        rows.push(obj as T);
      }
    }
    return rows;
  }

  const txnAdapter: SQLiteAdapter = {
    exec: execRaw,
    run: runRaw,
    all: allRaw,
    get: async <T>(sql: string, params: SQLiteValue[] = []) => {
      const rows = await allRaw<T>(sql, params);
      return rows[0] ?? null;
    },
    transaction: async () => {
      throw new Error('Nested transactions are not supported');
    },
    close: async () => {},
  };

  const runTransaction = <T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> =>
    queue.enqueue(async () => {
      await execRaw('BEGIN');
      try {
        const result = await fn(txnAdapter);
        await execRaw('COMMIT');
        return result;
      } catch (err) {
        await execRaw('ROLLBACK').catch(() => {});
        throw err;
      }
    });

  const adapter: SQLiteAdapter = {
    exec: (sql) => queue.enqueue(() => execRaw(sql)),
    run: (sql, params) => queue.enqueue(() => runRaw(sql, params)),
    all: (sql, params) => queue.enqueue(() => allRaw(sql, params)),
    get: (sql, params) =>
      queue.enqueue(async () => {
        const rows = await allRaw<unknown>(sql, params);
        return (rows[0] ?? null) as never;
      }),
    transaction: runTransaction,
    close: () => queue.enqueue(() => sqlite3.close(db)),
  };

  registerReadFencedTransactionRunner(adapter, runTransaction);
  return adapter;
}
