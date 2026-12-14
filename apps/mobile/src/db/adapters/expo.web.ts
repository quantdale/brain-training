/**
 * Web-only SQLite adapter powered by `wa-sqlite` with durable IndexedDB
 * snapshot persistence.
 *
 * Runs on the main thread (avoiding Expo 57 Metro web-worker chunk resolution
 * issues and iOS Safari SharedArrayBuffer quirks) while preserving full SQLite
 * DDL, indexes, foreign keys, transactions, and repositories across browser
 * reloads, mobile tab closes, and future preview deployments.
 * Native Android and iOS continue to resolve `expo.ts`.
 */
import * as SQLite from 'expo-sqlite/web/wa-sqlite/sqlite-api';
import WaSQLiteFactory from 'expo-sqlite/web/wa-sqlite/wa-sqlite';
// @ts-expect-error wasm asset resolved by metro.config.js
import wasmModule from 'expo-sqlite/web/wa-sqlite/wa-sqlite.wasm';
import type { SQLiteAdapter, SQLiteRunResult } from '../adapter';
import type { SQLiteValue } from '../types';
import { registerReadFencedTransactionRunner } from '../transaction-scope';

const IDB_NAME = 'brain-training-sqlite-v1';
const IDB_STORE = 'snapshots';
const PERSIST_DEBOUNCE_MS = 120;

interface WebDbHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sqlite3: any;
  db: number;
  name: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedSqlite3: Promise<any> | null = null;
let cachedIdb: Promise<IDBDatabase | null> | null = null;

function openSnapshotStore(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!cachedIdb) {
    cachedIdb = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return cachedIdb;
}

async function loadSnapshot(name: string): Promise<Uint8Array | null> {
  const idb = await openSnapshotStore();
  if (!idb) return null;
  return new Promise<Uint8Array | null>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(name);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Uint8Array && val.byteLength > 0) {
          resolve(val);
        } else if (val instanceof ArrayBuffer && val.byteLength > 0) {
          resolve(new Uint8Array(val));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveSnapshot(name: string, bytes: Uint8Array): Promise<void> {
  const idb = await openSnapshotStore();
  if (!idb) return;
  return new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(bytes, name);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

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
  name: string,
  _runtime?: 'native' | 'expo-web',
): Promise<WebDbHandle> {
  const sqlite3 = await getSqlite3();
  const db = await sqlite3.open_v2(':memory:');

  // Hydrate previously persisted browser SQLite snapshot (if present).
  try {
    const saved = await loadSnapshot(name);
    if (saved && saved.byteLength > 0 && typeof sqlite3.deserialize === 'function') {
      sqlite3.deserialize(db, 'main', saved);
    }
  } catch (err) {
    console.warn('[db/web] failed to restore persisted SQLite snapshot; starting fresh', err);
  }

  return { sqlite3, db, name };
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

const MUTATING_SQL_RE = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|VACUUM|PRAGMA\s+user_version\s*=)/i;

export function createExpoSqliteAdapter(handle: WebDbHandle): SQLiteAdapter {
  const { sqlite3, db, name } = handle;
  const queue = new AsyncQueue();
  let inTransaction = false;
  let dirty = false;
  let closed = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let persistChain: Promise<void> = Promise.resolve();

  function serializeNow(): Uint8Array | null {
    if (closed || typeof sqlite3.serialize !== 'function') return null;
    try {
      const bytes = sqlite3.serialize(db, 'main');
      return bytes instanceof Uint8Array && bytes.byteLength > 0 ? bytes : null;
    } catch {
      return null;
    }
  }

  function flushPersistNow(): Promise<void> {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!dirty || closed || inTransaction) {
      return persistChain;
    }
    dirty = false;
    const snapshot = serializeNow();
    if (!snapshot) return persistChain;
    persistChain = persistChain.then(
      () => saveSnapshot(name, snapshot),
      () => saveSnapshot(name, snapshot),
    );
    return persistChain;
  }

  function schedulePersist(): void {
    dirty = true;
    if (inTransaction || closed) return;
    if (flushTimer !== null) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void queue.enqueue(async () => {
        await flushPersistNow();
      });
    }, PERSIST_DEBOUNCE_MS);
  }

  // Best-effort flush when the user backgrounds or leaves the mobile browser tab.
  let removeLifecycleListeners: (() => void) | null = null;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const onHide = () => {
      if (dirty && !inTransaction && !closed) {
        void flushPersistNow();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        onHide();
      }
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    removeLifecycleListeners = () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }

  async function execRaw(sql: string): Promise<void> {
    await sqlite3.exec(db, sql);
    if (MUTATING_SQL_RE.test(sql)) {
      schedulePersist();
    }
  }

  async function runRaw(sql: string, params: SQLiteValue[] = []): Promise<SQLiteRunResult> {
    for await (const stmt of sqlite3.statements(db, sql)) {
      if (params.length > 0) {
        sqlite3.bind_collection(stmt, params);
      }
      await sqlite3.step(stmt);
    }
    const changes = sqlite3.changes(db);
    if (changes > 0 || MUTATING_SQL_RE.test(sql)) {
      schedulePersist();
    }
    return {
      changes,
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
      inTransaction = true;
      await sqlite3.exec(db, 'BEGIN');
      try {
        const result = await fn(txnAdapter);
        await sqlite3.exec(db, 'COMMIT');
        inTransaction = false;
        // Persist committed transaction immediately so progress survives reloads.
        dirty = true;
        await flushPersistNow();
        return result;
      } catch (err) {
        await sqlite3.exec(db, 'ROLLBACK').catch(() => {});
        inTransaction = false;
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
    close: () =>
      queue.enqueue(async () => {
        removeLifecycleListeners?.();
        removeLifecycleListeners = null;
        await flushPersistNow();
        closed = true;
        await sqlite3.close(db);
      }),
  };

  registerReadFencedTransactionRunner(adapter, runTransaction);
  return adapter;
}
