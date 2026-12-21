/**
 * Web SQLite adapter tests (`expo.web.ts`) against the REAL `wa-sqlite.wasm`
 * engine and an in-memory IndexedDB double with fault injection.
 *
 * Covers:
 * - Real 8-arg `sqlite3_deserialize` + 6+ consecutive session persistence
 *   transactions across reload cycles (regression proof for the `wa-sqlite`
 *   6-vs-8 arg `RuntimeError: memory access out of bounds` crash).
 * - Fail-closed IndexedDB snapshot restoration & recovery preservation.
 * - Propagation of IndexedDB `onerror` / `onabort` save failures.
 * - `PRAGMA foreign_keys = ON` enforcement and `TransactionScopeRegistry`
 *   reentrancy / read-fence / rollback-poisoning parity with native `expo.ts`.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TextDecoder as NodeTextDecoder } from 'node:util';

jest.mock(
  'expo-sqlite/web/wa-sqlite/sqlite-api',
  () =>
    jest.requireActual('../../../../node_modules/expo-sqlite/web/wa-sqlite/sqlite-api.js'),
  { virtual: true },
);

jest.mock(
  'expo-sqlite/web/wa-sqlite/wa-sqlite',
  () =>
    jest.requireActual('../../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.js'),
  { virtual: true },
);

jest.mock(
  'expo-sqlite/web/wa-sqlite/wa-sqlite.wasm',
  () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs') as typeof import('node:fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nodePath = require('node:path') as typeof import('node:path');
    const wasmPath = nodePath.resolve(
      __dirname,
      '../../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm',
    );
    return fs.readFileSync(wasmPath);
  },
  { virtual: true },
);

// Keep production imports after the wasm asset mock so `expo.web.ts` boots the
// real `wa-sqlite.wasm` binary directly in Node/Jest.
// eslint-disable-next-line import/first
import {
  AppDatabase,
  ensureSchemaGuards,
  initializeConnection,
  runMigrations,
} from '../../index';
// eslint-disable-next-line import/first
import {
  WebSnapshotRestoreError,
  createExpoSqliteAdapter,
  openExpoDatabase,
  resetWebSqliteCacheForTests,
} from '../expo.web';
// eslint-disable-next-line import/first
import {
  isPoisonedConnectionError,
  isReentrantTransactionError,
  isRollbackFailedError,
  runReadFencedTransaction,
} from '../../transaction-scope';

type FakeIdbFault =
  | { kind: 'open-error'; error?: Error }
  | { kind: 'open-blocked' }
  | { kind: 'get-error'; error?: Error }
  | { kind: 'put-error'; error?: Error }
  | { kind: 'put-abort'; error?: Error };

class FakeIndexedDB {
  readonly records = new Map<string, unknown>();
  nextFault: FakeIdbFault | null = null;
  putCount = 0;

  private consumeFault<K extends FakeIdbFault['kind']>(
    ...kinds: K[]
  ): Extract<FakeIdbFault, { kind: K }> | null {
    if (this.nextFault && (kinds as string[]).includes(this.nextFault.kind)) {
      const fault = this.nextFault;
      this.nextFault = null;
      return fault as Extract<FakeIdbFault, { kind: K }>;
    }
    return null;
  }

  asIdbFactory(): IDBFactory {
    const self = this;
    const storeNames = new Set<string>();

    const fakeDb = {
      objectStoreNames: {
        contains: (name: string) => storeNames.has(name),
      },
      createObjectStore: (name: string) => {
        storeNames.add(name);
        return {};
      },
      close: () => {},
      onclose: null as (() => void) | null,
      onversionchange: null as (() => void) | null,
      transaction: (_storeName: string, _mode: IDBTransactionMode) => {
        const tx: {
          error: Error | null;
          oncomplete: (() => void) | null;
          onerror: (() => void) | null;
          onabort: (() => void) | null;
          objectStore: () => {
            get: (key: string) => {
              result: unknown;
              error: Error | null;
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
            };
            put: (value: unknown, key: string) => {
              error: Error | null;
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
            };
          };
        } = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: () => ({
            get: (key: string) => {
              const req: {
                result: unknown;
                error: Error | null;
                onsuccess: (() => void) | null;
                onerror: (() => void) | null;
              } = {
                result: undefined,
                error: null,
                onsuccess: null,
                onerror: null,
              };
              queueMicrotask(() => {
                const fault = self.consumeFault('get-error');
                if (fault) {
                  req.error = fault.error ?? new Error('IDB get failed');
                  tx.error = req.error;
                  req.onerror?.();
                  return;
                }
                req.result = self.records.get(key);
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            },
            put: (value: unknown, key: string) => {
              const req: {
                error: Error | null;
                onsuccess: (() => void) | null;
                onerror: (() => void) | null;
              } = {
                error: null,
                onsuccess: null,
                onerror: null,
              };
              queueMicrotask(() => {
                const fault = self.consumeFault('put-error', 'put-abort');
                if (fault?.kind === 'put-error') {
                  req.error = fault.error ?? new Error('QuotaExceededError: IDB put failed');
                  tx.error = req.error;
                  req.onerror?.();
                  tx.onerror?.();
                  return;
                }
                if (fault?.kind === 'put-abort') {
                  tx.error = fault.error ?? new Error('Transaction aborted');
                  tx.onabort?.();
                  return;
                }
                self.putCount += 1;
                // Store a defensive clone of binary data just like structured clone in real IDB.
                const stored = value instanceof Uint8Array ? new Uint8Array(value) : value;
                self.records.set(key, stored);
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            },
          }),
        };
        return tx;
      },
    };

    return {
      open: () => {
        const req: {
          result: typeof fakeDb;
          error: Error | null;
          onupgradeneeded: (() => void) | null;
          onsuccess: (() => void) | null;
          onerror: (() => void) | null;
          onblocked: (() => void) | null;
        } = {
          result: fakeDb,
          error: null,
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
          onblocked: null,
        };
        queueMicrotask(() => {
          const fault = self.consumeFault('open-error', 'open-blocked');
          if (fault?.kind === 'open-error') {
            req.error = fault.error ?? new Error('IDB open failed');
            req.onerror?.();
            return;
          }
          if (fault?.kind === 'open-blocked') {
            req.onblocked?.();
            return;
          }
          if (!storeNames.has('snapshots')) {
            req.onupgradeneeded?.();
          }
          req.onsuccess?.();
        });
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;
  }
}

const originalIndexedDb = globalThis.indexedDB;
const originalTextDecoder = globalThis.TextDecoder;

function installFakeIndexedDb(fake: FakeIndexedDB): void {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: fake.asIdbFactory(),
    configurable: true,
    writable: true,
  });
}

async function bootAppDatabase(dbName: string) {
  const handle = await openExpoDatabase(dbName, 'expo-web');
  const adapter = createExpoSqliteAdapter(handle);
  await initializeConnection(adapter, 'expo-web');
  await runMigrations(adapter);
  await ensureSchemaGuards(adapter);
  const app = new AppDatabase(adapter);
  await app.profile.ensureExists();
  return { adapter, app, handle };
}

function makeSessionInput(index: number) {
  const startedAt = 1_760_000_000_000 + index * 60_000;
  return {
    session: {
      id: `web-session-${index}`,
      gameId: 'memory-pair-flip',
      gameVersion: 1,
      generatorVersion: 1,
      scoringVersion: 1,
      seed: 1000 + index,
      difficulty: { level: 2 },
      rawResult: {
        score: 800 + index * 25,
        accuracy: 0.9,
        // Pad payload so consecutive sessions steadily grow SQLite pages
        // past the initial deserialized buffer size.
        summary: `run-${index}-${'x'.repeat(2500)}`,
        streak: index,
      },
      normalizedResult: 0.9,
      xp: 40 + index,
      startedAt,
      completedAt: startedAt + 30_000,
      durationMs: 30_000,
    },
    currency: {
      amount: 15,
      reason: 'session_reward',
    },
  };
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('Expected promise to reject');
}

describe('expo.web.ts (real wa-sqlite.wasm + IndexedDB)', () => {
  let fakeIdb: FakeIndexedDB;

  beforeAll(() => {
    // jest-expo installs Expo's UTF-8-only winter TextDecoder polyfill; Emscripten's
    // wa-sqlite expects browser/Node TextDecoder with utf-16le support.
    Object.defineProperty(globalThis, 'TextDecoder', {
      value: NodeTextDecoder,
      configurable: true,
      writable: true,
    });
  });

  afterAll(() => {
    Object.defineProperty(globalThis, 'TextDecoder', {
      value: originalTextDecoder,
      configurable: true,
      writable: true,
    });
  });

  beforeEach(() => {
    resetWebSqliteCacheForTests();
    fakeIdb = new FakeIndexedDB();
    installFakeIndexedDb(fakeIdb);
  });

  afterEach(() => {
    resetWebSqliteCacheForTests();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
  });

  it('persists 7 consecutive sessions across serialize/deserialize reloads without WASM OOB crash', async () => {
    const dbName = 'brain-training-web-oob-regression.db';

    // Boot #1: fresh DB, migrate full production schema, persist session #1, close (reload).
    const boot1 = await bootAppDatabase(dbName);
    await boot1.app.sessions.completeSession(makeSessionInput(1));
    await boot1.adapter.close();

    const snapAfterBoot1 = fakeIdb.records.get(dbName);
    expect(snapAfterBoot1).toBeInstanceOf(Uint8Array);
    const initialSize = (snapAfterBoot1 as Uint8Array).byteLength;
    expect(initialSize).toBeGreaterThan(0);

    // Boot #2 (reloaded from IndexedDB via 8-arg sqlite3_deserialize):
    // Persist sessions #2 through #7 consecutively — before the fix, the 2nd/3rd
    // session after reload crashed with `RuntimeError: memory access out of bounds`.
    const boot2 = await bootAppDatabase(dbName);
    for (let i = 2; i <= 7; i += 1) {
      await boot2.app.sessions.completeSession(makeSessionInput(i));
    }
    const sessionsBeforeClose = await boot2.app.sessions.listRecent(20);
    expect(sessionsBeforeClose).toHaveLength(7);
    await boot2.adapter.close();

    const snapAfterBoot2 = fakeIdb.records.get(dbName) as Uint8Array;
    expect(snapAfterBoot2.byteLength).toBeGreaterThan(initialSize);

    // Boot #3: verify full reload round-trip preserves all 7 sessions cleanly.
    const boot3 = await bootAppDatabase(dbName);
    const reloaded = await boot3.app.sessions.listRecent(20);
    expect(reloaded).toHaveLength(7);
    expect(reloaded.map((s) => s.id).sort()).toEqual([
      'web-session-1',
      'web-session-2',
      'web-session-3',
      'web-session-4',
      'web-session-5',
      'web-session-6',
      'web-session-7',
    ]);
    await boot3.adapter.close();
  });

  it('fails closed and preserves corrupt IndexedDB snapshot under a recovery key instead of wiping user data', async () => {
    const dbName = 'brain-training-corrupt.db';
    const corruptBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04]);
    fakeIdb.records.set(dbName, corruptBytes);

    let caught: unknown;
    try {
      await openExpoDatabase(dbName, 'expo-web');
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(WebSnapshotRestoreError);
    const restoreErr = caught as WebSnapshotRestoreError;
    expect(restoreErr.databaseName).toBe(dbName);
    expect(restoreErr.recoveryKey).toMatch(/^brain-training-corrupt\.db:recovery:\d+$/);
    // Primary snapshot must NOT be deleted or overwritten by an empty DB.
    expect(Array.from(fakeIdb.records.get(dbName) as Uint8Array)).toEqual(
      Array.from(corruptBytes),
    );
    // Recovery copy holds the exact raw bytes.
    expect(Array.from(fakeIdb.records.get(restoreErr.recoveryKey!) as Uint8Array)).toEqual(
      Array.from(corruptBytes),
    );
  });

  it('catches truncated SQLite snapshots via PRAGMA quick_check and fails closed', async () => {
    const dbName = 'brain-training-truncated.db';
    const boot = await bootAppDatabase(dbName);
    await boot.app.sessions.completeSession(makeSessionInput(1));
    await boot.adapter.close();

    const validSnap = fakeIdb.records.get(dbName) as Uint8Array;
    const truncated = validSnap.slice(0, 200);
    fakeIdb.records.set(dbName, truncated);

    await expect(openExpoDatabase(dbName, 'expo-web')).rejects.toBeInstanceOf(
      WebSnapshotRestoreError,
    );
    expect((fakeIdb.records.get(dbName) as Uint8Array).byteLength).toBe(200);
  });

  it('fails closed when IndexedDB open or read fails instead of silently starting empty', async () => {
    fakeIdb.nextFault = { kind: 'open-error', error: new Error('IDB locked') };
    await expect(openExpoDatabase('err.db', 'expo-web')).rejects.toThrow(/IDB locked/);

    // Cache was cleared on error so a subsequent retry succeeds.
    fakeIdb.nextFault = { kind: 'get-error', error: new Error('IDB read failed') };
    await expect(openExpoDatabase('err.db', 'expo-web')).rejects.toThrow(/IDB read failed/);

    // Invalid non-binary stored payload fails closed too.
    fakeIdb.records.set('err.db', 'not-bytes');
    await expect(openExpoDatabase('err.db', 'expo-web')).rejects.toBeInstanceOf(
      WebSnapshotRestoreError,
    );
  });

  it('propagates IndexedDB save onerror and onabort failures and retries on next flush', async () => {
    const dbName = 'brain-training-save-fault.db';
    const handle = await openExpoDatabase(dbName, 'expo-web');
    const adapter = createExpoSqliteAdapter(handle);
    await adapter.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT)');

    // Inject IDB put onerror during transaction commit flush.
    fakeIdb.nextFault = {
      kind: 'put-error',
      error: new Error('QuotaExceededError: browser storage full'),
    };
    await expect(
      adapter.transaction(async (txn) => {
        await txn.run('INSERT INTO items (label) VALUES (?)', ['first']);
      }),
    ).rejects.toThrow(/QuotaExceededError/);

    // Inject IDB put onabort during second transaction.
    fakeIdb.nextFault = {
      kind: 'put-abort',
      error: new Error('IDB write aborted'),
    };
    await expect(
      adapter.transaction(async (txn) => {
        await txn.run('INSERT INTO items (label) VALUES (?)', ['second']);
      }),
    ).rejects.toThrow(/IDB write aborted/);

    // Once storage recovers, close() retries persisting the still-dirty state.
    await expect(adapter.close()).resolves.toBeUndefined();

    // Reopen and verify both committed rows survived in IndexedDB.
    const reopenedHandle = await openExpoDatabase(dbName, 'expo-web');
    const reopened = createExpoSqliteAdapter(reopenedHandle);
    const rows = await reopened.all<{ label: string }>('SELECT label FROM items ORDER BY id');
    expect(rows.map((r) => r.label)).toEqual(['first', 'second']);
    await reopened.close();
  });

  it('enforces PRAGMA foreign_keys = ON on open and inside transactions', async () => {
    const handle = await openExpoDatabase('fk-check.db', 'expo-web');
    const adapter = createExpoSqliteAdapter(handle);
    await adapter.exec(`
      CREATE TABLE parent (id INTEGER PRIMARY KEY);
      CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent(id));
    `);

    const fkRow = await adapter.get<{ foreign_keys: number }>('PRAGMA foreign_keys');
    expect(fkRow?.foreign_keys).toBe(1);

    // Even if someone toggled foreign_keys off outside, transaction() re-asserts it before BEGIN.
    await adapter.exec('PRAGMA foreign_keys = OFF');
    await expect(
      adapter.transaction(async (txn) => {
        await txn.run('INSERT INTO child (id, parent_id) VALUES (?, ?)', [1, 999]);
      }),
    ).rejects.toThrow(/FOREIGN KEY constraint failed/i);

    await adapter.close();
  });

  it('enforces TransactionScopeRegistry reentrancy, read fence, and rollback poisoning parity', async () => {
    const handle = await openExpoDatabase('reentrancy.db', 'expo-web');
    const adapter = createExpoSqliteAdapter(handle);
    await adapter.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');

    // Nested transaction on root adapter throws SQLiteReentrantTransactionError.
    expect(
      isReentrantTransactionError(
        await captureRejection(
          adapter.transaction(async () => {
            await adapter.transaction(async () => undefined);
          }),
        ),
      ),
    ).toBe(true);

    // Nested transaction on txn adapter also throws SQLiteReentrantTransactionError.
    expect(
      isReentrantTransactionError(
        await captureRejection(
          adapter.transaction(async (txn) => {
            await txn.transaction(async () => undefined);
          }),
        ),
      ),
    ).toBe(true);

    // Root exec() and run() inside a transaction reject pre-enqueue.
    expect(
      isReentrantTransactionError(
        await captureRejection(
          adapter.transaction(async () => {
            await adapter.exec('INSERT INTO t (v) VALUES ("bad")');
          }),
        ),
      ),
    ).toBe(true);

    expect(
      isReentrantTransactionError(
        await captureRejection(
          adapter.transaction(async () => {
            await adapter.run('INSERT INTO t (v) VALUES (?)', ['bad']);
          }),
        ),
      ),
    ).toBe(true);

    // Root get()/all() participate in normal transactions without deadlocking.
    await adapter.transaction(async (txn) => {
      await txn.run('INSERT INTO t (v) VALUES (?)', ['visible']);
      const row = await adapter.get<{ v: string }>('SELECT v FROM t WHERE v = ?', ['visible']);
      expect(row?.v).toBe('visible');
    });

    // Read-fenced transaction blocks external root reads until rollback finishes,
    // and rolled-back dry-run writes are never observed or persisted.
    const putsBeforeFence = fakeIdb.putCount;
    let releaseDryRun!: () => void;
    const dryRunGate = new Promise<void>((resolve) => {
      releaseDryRun = resolve;
    });
    let externalReadDone = false;

    const fenced = runReadFencedTransaction(adapter, async (txn) => {
      await txn.run('INSERT INTO t (v) VALUES (?)', ['uncommitted-preview']);
      await dryRunGate;
      throw new Error('dry-run rollback');
    }).catch(() => 'rolled-back');

    // Wait a tick so the fenced transaction has inserted its row and is waiting on dryRunGate.
    await new Promise((r) => setTimeout(r, 10));
    const externalRead = adapter.all<{ v: string }>('SELECT v FROM t').then((rows) => {
      externalReadDone = true;
      return rows;
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(externalReadDone).toBe(false);

    releaseDryRun();
    expect(await fenced).toBe('rolled-back');
    const observed = await externalRead;
    expect(observed.map((r) => r.v)).toEqual(['visible']);
    expect(fakeIdb.putCount).toBe(putsBeforeFence);

    // Poisoned connection when ROLLBACK itself fails.
    const origExec = handle.sqlite3.exec.bind(handle.sqlite3);
    const spyExec = jest.spyOn(handle.sqlite3, 'exec').mockImplementation(async (dbArg, sql, cb) => {
      if (sql === 'ROLLBACK') {
        throw new Error('forced rollback failure');
      }
      return origExec(dbArg, sql, cb);
    });

    let rollbackErr: unknown;
    try {
      await adapter.transaction(async () => {
        throw new Error('body failure');
      });
    } catch (err) {
      rollbackErr = err;
    }
    spyExec.mockRestore();

    expect(isRollbackFailedError(rollbackErr)).toBe(true);
    expect(isPoisonedConnectionError(await captureRejection(adapter.get('SELECT 1')))).toBe(true);

    await adapter.close();
  });
});
