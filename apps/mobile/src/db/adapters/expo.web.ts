/**
 * Web-only SQLite adapter powered by `wa-sqlite` with durable IndexedDB
 * snapshot persistence.
 *
 * Runs on the main thread (avoiding Expo 57 Metro web-worker chunk resolution
 * issues and iOS Safari SharedArrayBuffer quirks) while preserving full SQLite
 * DDL, indexes, foreign keys, transactions, and repositories across browser
 * reloads, mobile tab closes, and future preview deployments.
 * Native Android and iOS continue to resolve `expo.ts`.
 *
 * WASM DESERIALIZATION FIX:
 * `expo-sqlite/web/wa-sqlite/sqlite-api.js` binds `sqlite3_deserialize` with
 * 6 `cwrap` arguments (`nsnnnn:n`), but `wa-sqlite.wasm` is compiled without
 * `WASM_BIGINT`, so Emscripten legalizes the two `sqlite3_int64` parameters
 * (`szDb`, `szBuf`) into 32-bit `(lo, hi)` pairs — making `_sqlite3_deserialize`
 * an 8-argument export. Passing only 6 arguments corrupted `szDb` to ~terabytes,
 * set `szBuf` to `3`, and dropped `mFlags` (`SQLITE_DESERIALIZE_RESIZEABLE |
 * SQLITE_DESERIALIZE_FREEONCLOSE`) to `0`, causing `RuntimeError: memory access
 * out of bounds` as soon as writes grew past the initial snapshot buffer.
 * We invoke the 8-argument export directly and run `PRAGMA quick_check` before
 * accepting any restored snapshot.
 */
import * as SQLite from 'expo-sqlite/web/wa-sqlite/sqlite-api';
import WaSQLiteFactory from 'expo-sqlite/web/wa-sqlite/wa-sqlite';
// @ts-expect-error -- wasm asset resolved by metro.config.js
import wasmModule from 'expo-sqlite/web/wa-sqlite/wa-sqlite.wasm';
import type { SQLiteAdapter, SQLiteRunResult } from '../adapter';
import { SQL } from '../schema';
import {
  TransactionScopeRegistry,
  type TransactionScopeOptions,
  connectionKeyOf,
  reentrantTransactionError,
  registerReadFencedTransactionRunner,
  runInTransactionScope,
} from '../transaction-scope';
import type { SQLiteValue } from '../types';

const IDB_NAME = 'brain-training-sqlite-v1';
const IDB_STORE = 'snapshots';
const PERSIST_DEBOUNCE_MS = 120;
const MAX_WASM_SNAPSHOT_BYTES = 0x7fffffff;
// Canonical SQLite C API constants (not all re-exported in expo-sqlite's ambient .d.ts).
const SQLITE_OK = 0;
const SQLITE_DESERIALIZE_FREEONCLOSE = 1;
const SQLITE_DESERIALIZE_RESIZEABLE = 2;

/** Minimal Emscripten module surface needed for safe 8-arg deserialization. */
interface WaSqliteModule {
  HEAPU8: Uint8Array;
  _sqlite3_malloc: (bytes: number) => number;
  _sqlite3_free: (ptr: number) => void;
  _sqlite3_deserialize?: (...args: number[]) => number;
  cwrap: (
    ident: string,
    returnType: string | null,
    argTypes: string[],
  ) => (...args: (number | string)[]) => number;
  ccall?: (
    ident: string,
    returnType: string | null,
    argTypes: string[],
    args: (number | string)[],
  ) => unknown;
}

/** Minimal `wa-sqlite` JS API surface used by this adapter. */
interface WaSqliteApi {
  open_v2: (filename: string) => Promise<number>;
  close: (db: number) => Promise<number>;
  exec: (
    db: number,
    sql: string,
    callback?: (row: unknown[], columns: string[]) => void | Promise<void>,
  ) => Promise<number>;
  statements: (db: number, sql: string) => AsyncIterable<number>;
  bind_collection: (stmt: number, params: SQLiteValue[]) => number;
  step: (stmt: number) => Promise<number>;
  column_names: (stmt: number) => string[];
  row: (stmt: number) => unknown[];
  changes: (db: number) => number;
  last_insert_rowid?: (db: number) => number | bigint;
  serialize?: (db: number, schema: string) => Uint8Array | null;
  deserialize?: (db: number, schema: string, data: Uint8Array) => number;
}

export interface WebDbHandle {
  sqlite3: WaSqliteApi;
  module?: WaSqliteModule;
  db: number;
  name: string;
}

/**
 * Thrown when IndexedDB holds a persisted browser database snapshot that
 * cannot be safely restored. Fail-closed: the adapter refuses to boot a blank
 * in-memory database over the user's saved data and preserves the raw bytes
 * under a recovery key before failing.
 */
export class WebSnapshotRestoreError extends Error {
  readonly databaseName: string;
  readonly recoveryKey: string | null;
  readonly cause: unknown;

  constructor(databaseName: string, cause: unknown, recoveryKey: string | null = null) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    const preservedNote = recoveryKey
      ? ` The raw snapshot was preserved under "${recoveryKey}" and the primary snapshot was not overwritten.`
      : ' The existing browser snapshot was not overwritten.';
    super(
      `Saved browser database "${databaseName}" could not be restored (${detail}).${preservedNote}`,
    );
    this.name = 'WebSnapshotRestoreError';
    this.databaseName = databaseName;
    this.recoveryKey = recoveryKey;
    this.cause = cause;
  }
}

interface SqliteRuntime {
  sqlite3: WaSqliteApi;
  module: WaSqliteModule;
}

let cachedRuntime: Promise<SqliteRuntime> | null = null;
let cachedIdb: Promise<IDBDatabase | null> | null = null;
let cachedIdbFactory: IDBFactory | null = null;

/** Test-only helper to reset cached WASM/IDB handles between isolated suites. */
export function resetWebSqliteCacheForTests(): void {
  cachedRuntime = null;
  cachedIdb = null;
  cachedIdbFactory = null;
}

function getIdbFactory(): IDBFactory | null {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  return indexedDB;
}

function openSnapshotStore(): Promise<IDBDatabase | null> {
  const factory = getIdbFactory();
  if (!factory) {
    return Promise.resolve(null);
  }
  if (cachedIdbFactory !== factory) {
    cachedIdb = null;
    cachedIdbFactory = factory;
  }
  if (!cachedIdb) {
    let syncFailed = false;
    const pending = new Promise<IDBDatabase | null>((resolve, reject) => {
      try {
        const req = factory.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const idb = req.result;
          if (!idb.objectStoreNames.contains(IDB_STORE)) {
            idb.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => {
          const idb = req.result;
          idb.onclose = () => {
            if (cachedIdbFactory === factory) {
              cachedIdb = null;
            }
          };
          idb.onversionchange = () => {
            idb.close();
            if (cachedIdbFactory === factory) {
              cachedIdb = null;
            }
          };
          resolve(idb);
        };
        req.onerror = () => {
          if (cachedIdb === pending) {
            cachedIdb = null;
          }
          reject(req.error ?? new Error('Failed to open IndexedDB snapshot store'));
        };
        req.onblocked = () => {
          if (cachedIdb === pending) {
            cachedIdb = null;
          }
          reject(new Error('IndexedDB snapshot store open was blocked by another tab'));
        };
      } catch (err) {
        syncFailed = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    // Only cache when factory.open() did not throw synchronously so a failed
    // open never remains pinned in cachedIdb.
    if (!syncFailed) {
      cachedIdb = pending;
    }
    return pending;
  }
  return cachedIdb;
}

async function loadSnapshot(name: string): Promise<Uint8Array | null> {
  const idb = await openSnapshotStore();
  if (!idb) return null;
  return new Promise<Uint8Array | null>((resolve, reject) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(name);
      req.onsuccess = () => {
        const val = req.result;
        if (val === undefined) {
          resolve(null);
          return;
        }
        if (val instanceof Uint8Array && val.byteLength > 0) {
          resolve(val);
          return;
        }
        if (val instanceof ArrayBuffer && val.byteLength > 0) {
          resolve(new Uint8Array(val));
          return;
        }
        reject(
          new WebSnapshotRestoreError(
            name,
            new Error('Stored IndexedDB snapshot is empty or has an invalid binary format'),
          ),
        );
      };
      req.onerror = () => {
        reject(req.error ?? new Error(`Failed to read IndexedDB snapshot "${name}"`));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error(`IndexedDB read transaction aborted for "${name}"`));
      };
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function saveSnapshot(name: string, bytes: Uint8Array): Promise<void> {
  const idb = await openSnapshotStore();
  if (!idb) return;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(
        err instanceof Error
          ? err
          : new Error(err ? String(err) : `Failed to persist SQLite snapshot "${name}"`),
      );
    };
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(bytes, name);
      req.onerror = () => fail(req.error ?? tx.error);
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      tx.onerror = () => fail(tx.error ?? req.error);
      tx.onabort = () =>
        fail(tx.error ?? new Error(`IndexedDB write transaction aborted for "${name}"`));
    } catch (err) {
      fail(err);
    }
  });
}

async function preserveCorruptSnapshot(
  name: string,
  bytes: Uint8Array,
): Promise<string | null> {
  const recoveryKey = `${name}:recovery:${Date.now()}`;
  try {
    await saveSnapshot(recoveryKey, bytes);
    return recoveryKey;
  } catch {
    return null;
  }
}

async function getSqliteRuntime(): Promise<SqliteRuntime> {
  if (!cachedRuntime) {
    cachedRuntime = (async () => {
      const factoryOpts =
        wasmModule instanceof Uint8Array
          ? { wasmBinary: wasmModule }
          : { locateFile: () => wasmModule };
      const module = (await WaSQLiteFactory(factoryOpts)) as WaSqliteModule;
      const sqlite3 = SQLite.Factory(module) as WaSqliteApi;
      return { sqlite3, module };
    })().catch((err) => {
      cachedRuntime = null;
      throw err;
    });
  }
  return cachedRuntime;
}

/**
 * Safely deserialize a SQLite database image into `db`.
 *
 * Uses the 8-argument Emscripten-legalized `sqlite3_deserialize` export when
 * present so `szDb`, `szBuf`, and `mFlags` (`RESIZEABLE | FREEONCLOSE`) land
 * in their true WASM parameter slots instead of corrupting `memdb` bounds.
 */
export function deserializeDatabase(
  module: WaSqliteModule | undefined,
  sqlite3: WaSqliteApi,
  db: number,
  schema: string,
  bytes: Uint8Array,
): void {
  const size = bytes.byteLength;
  if (size <= 0 || size > MAX_WASM_SNAPSHOT_BYTES) {
    throw new Error(`Invalid SQLite snapshot byte length: ${size}`);
  }

  if (
    module &&
    typeof module._sqlite3_deserialize === 'function' &&
    module._sqlite3_deserialize.length === 8
  ) {
    const ptr = module._sqlite3_malloc(size);
    if (!ptr) {
      throw new Error(`Failed to allocate ${size} bytes in WASM heap for SQLite snapshot`);
    }
    // Read `module.HEAPU8` AFTER `_sqlite3_malloc` in case allocation grew WASM memory.
    module.HEAPU8.set(bytes, ptr);

    const deserialize8 = module.cwrap('sqlite3_deserialize', 'number', [
      'number',
      'string',
      'number',
      'number',
      'number',
      'number',
      'number',
      'number',
    ]);
    const sizeLo = size >>> 0;
    const sizeHi = Math.floor(size / 0x100000000);
    const flags = SQLITE_DESERIALIZE_RESIZEABLE | SQLITE_DESERIALIZE_FREEONCLOSE;
    const rc = deserialize8(db, schema, ptr, sizeLo, sizeHi, sizeLo, sizeHi, flags);
    if (rc !== SQLITE_OK) {
      // With SQLITE_DESERIALIZE_FREEONCLOSE, SQLite frees `ptr` on error too.
      const errmsg =
        typeof module.ccall === 'function'
          ? String(module.ccall('sqlite3_errmsg', 'string', ['number'], [db]))
          : `rc=${rc}`;
      throw new Error(`sqlite3_deserialize failed (code ${rc}): ${errmsg}`);
    }
    return;
  }

  if (typeof sqlite3.deserialize !== 'function') {
    throw new Error('wa-sqlite deserialize API is unavailable');
  }
  sqlite3.deserialize(db, schema, bytes);
}

async function verifyDatabaseIntegrity(sqlite3: WaSqliteApi, db: number): Promise<void> {
  const results: string[] = [];
  await sqlite3.exec(db, 'PRAGMA quick_check', (row) => {
    if (row.length > 0) {
      results.push(String(row[0]));
    }
  });
  if (results.length !== 1 || results[0].toLowerCase() !== 'ok') {
    throw new Error(
      `PRAGMA quick_check failed: ${results.length > 0 ? results.join('; ') : 'no result'}`,
    );
  }
}

export async function openExpoDatabase(
  name: string,
  _runtime?: 'native' | 'expo-web',
): Promise<WebDbHandle> {
  const { sqlite3, module } = await getSqliteRuntime();
  const saved = await loadSnapshot(name);
  const db = await sqlite3.open_v2(':memory:');

  try {
    if (saved) {
      try {
        deserializeDatabase(module, sqlite3, db, 'main', saved);
        await verifyDatabaseIntegrity(sqlite3, db);
      } catch (err) {
        const recoveryKey = await preserveCorruptSnapshot(name, saved);
        throw new WebSnapshotRestoreError(name, err, recoveryKey);
      }
    }
    await sqlite3.exec(db, SQL.foreignKeysOn);
    return { sqlite3, module, db, name };
  } catch (err) {
    await sqlite3.close(db).catch(() => {});
    throw err;
  }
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

interface WebAdapterState {
  dirty: boolean;
  closed: boolean;
  activeOps: number;
  flushTimer: ReturnType<typeof setTimeout> | null;
  persistTail: Promise<void>;
  removeLifecycleListeners: (() => void) | null;
}

const databaseQueues = new WeakMap<object, AsyncQueue>();
const databaseStates = new WeakMap<object, WebAdapterState>();
const transactionScopes = new TransactionScopeRegistry();

function queueForHandle(handle: WebDbHandle): AsyncQueue {
  let queue = databaseQueues.get(handle);
  if (!queue) {
    queue = new AsyncQueue();
    databaseQueues.set(handle, queue);
  }
  return queue;
}

function stateForHandle(handle: WebDbHandle): WebAdapterState {
  let state = databaseStates.get(handle);
  if (!state) {
    state = {
      dirty: false,
      closed: false,
      activeOps: 0,
      flushTimer: null,
      persistTail: Promise.resolve(),
      removeLifecycleListeners: null,
    };
    databaseStates.set(handle, state);
  }
  return state;
}

const SQL_LINE_COMMENT_RE = /--[^\n]*(?:\n|$)/g;
const SQL_BLOCK_COMMENT_RE = /\/\*[\s\S]*?\*\//g;
const MUTATING_STATEMENT_RE =
  /(?:^|;)\s*(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|VACUUM|PRAGMA\s+user_version\s*=)/i;

function isMutatingSql(sql: string): boolean {
  const withoutComments = sql
    .replace(SQL_BLOCK_COMMENT_RE, ' ')
    .replace(SQL_LINE_COMMENT_RE, '\n');
  return MUTATING_STATEMENT_RE.test(withoutComments);
}

export function createExpoSqliteAdapter(
  handle: WebDbHandle,
  options: { scopeLocal?: boolean } = {},
): SQLiteAdapter {
  const { sqlite3, db, name } = handle;
  const isScopeLocal = options.scopeLocal === true;
  const key = connectionKeyOf(handle);
  const queue = queueForHandle(handle);
  const state = stateForHandle(handle);

  function assertOpen(): void {
    if (state.closed) {
      throw new Error(`Web SQLite database "${name}" is closed`);
    }
  }

  async function withActiveOp<T>(op: () => Promise<T>): Promise<T> {
    assertOpen();
    state.activeOps += 1;
    try {
      return await op();
    } finally {
      state.activeOps -= 1;
    }
  }

  function serializeNow(): Uint8Array | null {
    if (state.closed || typeof sqlite3.serialize !== 'function') {
      return null;
    }
    const bytes = sqlite3.serialize(db, 'main');
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
      throw new Error(`Failed to serialize SQLite snapshot for "${name}"`);
    }
    return bytes;
  }

  async function flushPersistNow(): Promise<void> {
    if (state.flushTimer !== null) {
      clearTimeout(state.flushTimer);
      state.flushTimer = null;
    }
    if (!state.dirty || state.closed || transactionScopes.isOpen(key)) {
      await state.persistTail;
      return;
    }
    state.dirty = false;
    let snapshot: Uint8Array | null;
    try {
      snapshot = serializeNow();
    } catch (err) {
      state.dirty = true;
      throw err;
    }
    if (!snapshot) {
      await state.persistTail;
      return;
    }
    const writePromise = state.persistTail.then(
      () => saveSnapshot(name, snapshot),
      () => saveSnapshot(name, snapshot),
    );
    // Keep the shared chain drainable after a rejection while still
    // propagating the error to callers awaiting this flush.
    state.persistTail = writePromise.then(
      () => undefined,
      () => undefined,
    );
    try {
      await writePromise;
    } catch (err) {
      state.dirty = true;
      throw err;
    }
  }

  function schedulePersist(): void {
    state.dirty = true;
    if (transactionScopes.isOpen(key) || state.closed) return;
    if (state.flushTimer !== null) return;
    state.flushTimer = setTimeout(() => {
      state.flushTimer = null;
      void queue
        .enqueue(async () => {
          if (state.closed) return;
          await flushPersistNow();
        })
        .catch((err) => {
          console.error('[db/web] debounced snapshot persist failed', err);
        });
    }, PERSIST_DEBOUNCE_MS);
  }

  // Best-effort flush when the user backgrounds or leaves the mobile browser tab.
  // Never call `sqlite3.serialize` concurrently with an in-flight Asyncify WASM op.
  if (
    !isScopeLocal &&
    !state.removeLifecycleListeners &&
    typeof window !== 'undefined' &&
    typeof document !== 'undefined'
  ) {
    const onHide = () => {
      if (!state.dirty || state.closed || transactionScopes.isOpen(key)) {
        return;
      }
      if (state.activeOps === 0) {
        void flushPersistNow().catch((err) => {
          console.error('[db/web] pagehide snapshot persist failed', err);
        });
      } else {
        void queue
          .enqueue(async () => {
            if (state.closed) return;
            await flushPersistNow();
          })
          .catch((err) => {
            console.error('[db/web] queued pagehide snapshot persist failed', err);
          });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        onHide();
      }
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    state.removeLifecycleListeners = () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }

  async function execRaw(sql: string): Promise<void> {
    await sqlite3.exec(db, sql);
    if (isMutatingSql(sql)) {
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
    if (changes > 0 || isMutatingSql(sql)) {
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

  const runTransaction = async <T>(
    fn: (txn: SQLiteAdapter) => Promise<T>,
    scopeOptions: TransactionScopeOptions = {},
  ): Promise<T> => {
    assertOpen();
    transactionScopes.assertNotPoisoned(key);
    if (transactionScopes.isOpen(key)) {
      throw reentrantTransactionError('transaction');
    }
    const dirtyBeforeTxn = state.dirty;
    const txn = createExpoSqliteAdapter(handle, { scopeLocal: true });
    let result: T;
    try {
      result = await runInTransactionScope(
        transactionScopes,
        key,
        txn,
        async () => {
          // Re-assert FK enforcement BEFORE BEGIN: SQLite ignores
          // `PRAGMA foreign_keys` while a transaction is pending.
          await txn.exec(SQL.foreignKeysOn);
          await txn.exec('BEGIN');
        },
        fn,
        {
          commit: () => txn.exec('COMMIT'),
          // Propagate ROLLBACK failures to `runInTransactionScope` so uncertain
          // rollback marks the connection poisoned (fail closed).
          rollback: () => txn.exec('ROLLBACK'),
        },
        scopeOptions,
      );
    } catch (err) {
      // A rolled-back transaction (including read-fenced dry runs) did not
      // mutate durable state; restore pre-transaction dirty tracking.
      state.dirty = dirtyBeforeTxn;
      if (dirtyBeforeTxn && !state.closed && !transactionScopes.isPoisoned(key)) {
        schedulePersist();
      }
      throw err;
    }
    // Persist committed mutating transactions immediately so progress survives reloads.
    if (state.dirty) {
      await queue.enqueue(() => flushPersistNow());
    }
    return result;
  };

  const adapter: SQLiteAdapter = {
    async exec(sql) {
      assertOpen();
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal && transactionScopes.isOpen(key)) {
        throw reentrantTransactionError('exec');
      }
      await queue.enqueue(() => withActiveOp(() => execRaw(sql)));
    },

    async run(sql, params = []) {
      assertOpen();
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal && transactionScopes.isOpen(key)) {
        throw reentrantTransactionError('run');
      }
      return queue.enqueue(() => withActiveOp(() => runRaw(sql, params)));
    },

    async get<T>(sql: string, params: SQLiteValue[] = []) {
      assertOpen();
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal) {
        await transactionScopes.waitForReadFence(key);
        assertOpen();
        transactionScopes.assertNotPoisoned(key);
      }
      return queue.enqueue(() =>
        withActiveOp(async () => {
          const rows = await allRaw<T>(sql, params);
          return rows[0] ?? null;
        }),
      );
    },

    async all<T>(sql: string, params: SQLiteValue[] = []) {
      assertOpen();
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal) {
        await transactionScopes.waitForReadFence(key);
        assertOpen();
        transactionScopes.assertNotPoisoned(key);
      }
      return queue.enqueue(() => withActiveOp(() => allRaw<T>(sql, params)));
    },

    async transaction<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> {
      return runTransaction(fn);
    },

    async close() {
      if (isScopeLocal) {
        return;
      }
      await queue.enqueue(async () => {
        if (state.closed) {
          return;
        }
        state.removeLifecycleListeners?.();
        state.removeLifecycleListeners = null;
        let flushError: unknown;
        try {
          if (!transactionScopes.isPoisoned(key)) {
            await flushPersistNow();
          }
        } catch (err) {
          flushError = err;
        } finally {
          if (state.flushTimer !== null) {
            clearTimeout(state.flushTimer);
            state.flushTimer = null;
          }
          state.closed = true;
          await sqlite3.close(db);
        }
        if (flushError !== undefined) {
          throw flushError;
        }
      });
    },
  };

  if (!isScopeLocal) {
    registerReadFencedTransactionRunner(adapter, (fn) =>
      runTransaction(fn, { isolateReads: true }),
    );
  }

  return adapter;
}
