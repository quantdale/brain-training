/**
 * Extended branch & lifecycle coverage tests for `src/db/adapters/expo.web.ts`.
 *
 * Covers the edge paths around IndexedDB absence/lifecycle/aborts,
 * `deserializeDatabase` bounds/fallback/error branches, `PRAGMA quick_check`
 * failure, closed-handle guards, debounced persistence, and browser
 * `pagehide`/`visibilitychange` flush listeners.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { TextDecoder as NodeTextDecoder } from 'node:util';

jest.mock(
  'expo-sqlite/web/wa-sqlite/sqlite-api',
  () =>
    jest.requireActual('../../../node_modules/expo-sqlite/web/wa-sqlite/sqlite-api.js'),
  { virtual: true },
);

jest.mock(
  'expo-sqlite/web/wa-sqlite/wa-sqlite',
  () =>
    jest.requireActual('../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.js'),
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
      '../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm',
    );
    return fs.readFileSync(wasmPath);
  },
  { virtual: true },
);

// eslint-disable-next-line import/first
import { expectConsoleNoise } from '@/test-utils';
// eslint-disable-next-line import/first
import {
  WebSnapshotRestoreError,
  createExpoSqliteAdapter,
  deserializeDatabase,
  openExpoDatabase,
  resetWebSqliteCacheForTests,
  type WebDbHandle,
} from '../adapters/expo.web';

type IdbFault =
  | { kind: 'open-blocked' }
  | { kind: 'open-throw'; error?: Error }
  | { kind: 'tx-throw'; error?: Error }
  | { kind: 'get-abort'; error?: Error }
  | { kind: 'put-error'; error?: Error };

interface FakeDbHandle {
  objectStoreNames: { contains: (name: string) => boolean };
  createObjectStore: (name: string) => unknown;
  close: jest.Mock;
  onclose: (() => void) | null;
  onversionchange: (() => void) | null;
  transaction: (_store: string, _mode: IDBTransactionMode) => unknown;
}

class FaultyIndexedDB {
  readonly records = new Map<string, unknown>();
  readonly storeNames = new Set<string>();
  nextFault: IdbFault | null = null;
  lastDb: FakeDbHandle | null = null;
  openCount = 0;
  putCount = 0;

  private consumeFault<K extends IdbFault['kind']>(
    ...kinds: K[]
  ): Extract<IdbFault, { kind: K }> | null {
    if (this.nextFault && (kinds as string[]).includes(this.nextFault.kind)) {
      const fault = this.nextFault;
      this.nextFault = null;
      return fault as Extract<IdbFault, { kind: K }>;
    }
    return null;
  }

  asIdbFactory(): IDBFactory {
    const self = this;

    const makeDb = (): FakeDbHandle => {
      const db: FakeDbHandle = {
        objectStoreNames: {
          contains: (name: string) => self.storeNames.has(name),
        },
        createObjectStore: (name: string) => {
          self.storeNames.add(name);
          return {};
        },
        close: jest.fn(),
        onclose: null,
        onversionchange: null,
        transaction: () => {
          const txThrow = self.consumeFault('tx-throw');
          if (txThrow) {
            throw txThrow.error ?? new Error('tx threw synchronously');
          }
          const tx: {
            error: Error | null;
            oncomplete: (() => void) | null;
            onerror: (() => void) | null;
            onabort: (() => void) | null;
            objectStore: () => unknown;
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
                } = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  const abortFault = self.consumeFault('get-abort');
                  if (abortFault) {
                    tx.error = abortFault.error ?? null;
                    tx.onabort?.();
                    return;
                  }
                  req.result = self.records.get(key);
                  req.onsuccess?.();
                });
                return req;
              },
              put: (value: unknown, key: string) => {
                const req: {
                  error: Error | null;
                  onerror: (() => void) | null;
                } = { error: null, onerror: null };
                queueMicrotask(() => {
                  const errFault = self.consumeFault('put-error');
                  if (errFault) {
                    req.error = errFault.error ?? null;
                    tx.error = req.error;
                    req.onerror?.();
                    return;
                  }
                  self.putCount += 1;
                  self.records.set(key, value);
                  tx.oncomplete?.();
                });
                return req;
              },
            }),
          };
          return tx;
        },
      };
      self.lastDb = db;
      return db;
    };

    return {
      open: () => {
        self.openCount += 1;
        const throwFault = self.consumeFault('open-throw');
        if (throwFault) {
          throw throwFault.error ?? new Error('open threw synchronously');
        }
        const req: {
          result: FakeDbHandle | null;
          error: Error | null;
          onupgradeneeded: (() => void) | null;
          onsuccess: (() => void) | null;
          onerror: (() => void) | null;
          onblocked: (() => void) | null;
        } = {
          result: null,
          error: null,
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
          onblocked: null,
        };
        queueMicrotask(() => {
          if (self.consumeFault('open-blocked')) {
            req.onblocked?.();
            return;
          }
          const db = makeDb();
          req.result = db;
          if (!self.storeNames.has('snapshots')) {
            req.onupgradeneeded?.();
          }
          req.onsuccess?.();
        });
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;
  }
}

describe('expo.web.ts extended lifecycle, deserialize, and fault coverage', () => {
  const originalIndexedDb = globalThis.indexedDB;
  const originalTextDecoder = globalThis.TextDecoder;
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  beforeAll(() => {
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
  });

  afterEach(() => {
    jest.useRealTimers();
    resetWebSqliteCacheForTests();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
  });

  it('operates in pure in-memory mode when indexedDB is unavailable', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const handle = await openExpoDatabase('no-idb.db');
    const adapter = createExpoSqliteAdapter(handle);
    await adapter.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, val TEXT)');
    await adapter.run('INSERT INTO t (val) VALUES (?)', ['hello']);
    expect(await adapter.get<{ val: string }>('SELECT val FROM t')).toEqual({ val: 'hello' });
    await adapter.close();
    // Second close is an idempotent no-op, and operations after close throw.
    await expect(adapter.close()).resolves.toBeUndefined();
    await expect(adapter.exec('SELECT 1')).rejects.toThrow(/is closed/);
  });

  it('restores an ArrayBuffer snapshot and handles IDB open/tx/abort/lifecycle events', async () => {
    const fakeIdb = new FaultyIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb.asIdbFactory(),
      configurable: true,
      writable: true,
    });

    // Blocked and synchronous open throws clear cache and propagate.
    fakeIdb.nextFault = { kind: 'open-blocked' };
    await expect(openExpoDatabase('blocked.db')).rejects.toThrow(/blocked by another tab/);

    fakeIdb.nextFault = { kind: 'open-throw', error: new Error('idb open sync fail') };
    await expect(openExpoDatabase('throw.db')).rejects.toThrow('idb open sync fail');
    resetWebSqliteCacheForTests();

    // Create a valid snapshot, then store its underlying ArrayBuffer in IDB.
    const h1 = await openExpoDatabase('buf.db');
    const a1 = createExpoSqliteAdapter(h1);
    await a1.transaction(async (txn) => {
      await txn.exec('CREATE TABLE items (name TEXT)');
      await txn.run('INSERT INTO items (name) VALUES (?)', ['saved']);
    });
    await a1.close();

    const storedBytes = fakeIdb.records.get('buf.db') as Uint8Array;
    expect(storedBytes).toBeInstanceOf(Uint8Array);
    const copyBuf = storedBytes.buffer.slice(
      storedBytes.byteOffset,
      storedBytes.byteOffset + storedBytes.byteLength,
    );
    fakeIdb.records.set('buf.db', copyBuf);

    // Exercise `onclose` and `onversionchange` cache invalidation.
    fakeIdb.lastDb?.onclose?.();
    const h2 = await openExpoDatabase('buf.db');
    const a2 = createExpoSqliteAdapter(h2);
    expect(await a2.get<{ name: string }>('SELECT name FROM items')).toEqual({ name: 'saved' });

    fakeIdb.lastDb?.onversionchange?.();
    expect(fakeIdb.lastDb?.close).toHaveBeenCalledTimes(1);
    await a2.close();

    // Exercise read abort & sync transaction throw.
    fakeIdb.nextFault = { kind: 'get-abort' };
    await expect(openExpoDatabase('buf.db')).rejects.toThrow(/aborted/);

    fakeIdb.nextFault = { kind: 'tx-throw' };
    await expect(openExpoDatabase('buf.db')).rejects.toThrow(/tx threw synchronously/);

    // Exercise corrupt snapshot where recovery preservation also fails -> recoveryKey null.
    fakeIdb.records.set('corrupt.db', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
    fakeIdb.nextFault = { kind: 'put-error', error: new Error('disk full') };
    let caught: unknown;
    try {
      await openExpoDatabase('corrupt.db');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(WebSnapshotRestoreError);
    expect((caught as WebSnapshotRestoreError).recoveryKey).toBeNull();
  });

  it('covers deserializeDatabase bounds, malloc failure, sqlite3_deserialize rc errors, and fallbacks', () => {
    const fakeSqlite = {
      deserialize: jest.fn(),
    } as unknown as WebDbHandle['sqlite3'];

    expect(() =>
      deserializeDatabase(undefined, fakeSqlite, 1, 'main', new Uint8Array(0)),
    ).toThrow(/Invalid SQLite snapshot byte length/);

    // Fallback to `sqlite3.deserialize` when 8-arg `_sqlite3_deserialize` is absent.
    const payload = new Uint8Array([1, 2, 3, 4]);
    deserializeDatabase(undefined, fakeSqlite, 1, 'main', payload);
    expect(fakeSqlite.deserialize).toHaveBeenCalledWith(1, 'main', payload);

    // Missing fallback throws cleanly.
    expect(() =>
      deserializeDatabase(
        undefined,
        {} as unknown as WebDbHandle['sqlite3'],
        1,
        'main',
        payload,
      ),
    ).toThrow(/deserialize API is unavailable/);

    // 8-arg `_sqlite3_deserialize` with failed malloc.
    const eightArgFn = function (
      _a: number,
      _b: number,
      _c: number,
      _d: number,
      _e: number,
      _f: number,
      _g: number,
      _h: number,
    ) {
      return 0;
    };
    const mallocFailModule = {
      _sqlite3_deserialize: eightArgFn,
      _sqlite3_malloc: jest.fn(() => 0),
      HEAPU8: new Uint8Array(64),
      cwrap: jest.fn(),
    } as unknown as WebDbHandle['module'];
    expect(() =>
      deserializeDatabase(mallocFailModule, fakeSqlite, 1, 'main', payload),
    ).toThrow(/Failed to allocate/);

    // 8-arg `_sqlite3_deserialize` returning non-zero rc, with and without `ccall`.
    const rcFailWithCcall = {
      _sqlite3_deserialize: eightArgFn,
      _sqlite3_malloc: jest.fn(() => 8),
      HEAPU8: new Uint8Array(64),
      cwrap: jest.fn(() => () => 26),
      ccall: jest.fn(() => 'file is not a database'),
    } as unknown as WebDbHandle['module'];
    expect(() =>
      deserializeDatabase(rcFailWithCcall, fakeSqlite, 1, 'main', payload),
    ).toThrow(/file is not a database/);

    const rcFailNoCcall = {
      _sqlite3_deserialize: eightArgFn,
      _sqlite3_malloc: jest.fn(() => 8),
      HEAPU8: new Uint8Array(64),
      cwrap: jest.fn(() => () => 11),
    } as unknown as WebDbHandle['module'];
    expect(() =>
      deserializeDatabase(rcFailNoCcall, fakeSqlite, 1, 'main', payload),
    ).toThrow(/rc=11/);
  });

  it('covers serializeNow failures, debounced persist timer, and pagehide/visibilitychange flush hooks', async () => {
    const fakeIdb = new FaultyIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb.asIdbFactory(),
      configurable: true,
      writable: true,
    });

    type Listener = () => void;
    const winListeners = new Map<string, Set<Listener>>();
    const docListeners = new Map<string, Set<Listener>>();
    let visibilityState = 'visible';

    Object.defineProperty(globalThis, 'window', {
      value: {
        addEventListener: jest.fn((evt: string, fn: Listener) => {
          if (!winListeners.has(evt)) winListeners.set(evt, new Set());
          winListeners.get(evt)!.add(fn);
        }),
        removeEventListener: jest.fn((evt: string, fn: Listener) => {
          winListeners.get(evt)?.delete(fn);
        }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: {
        get visibilityState() {
          return visibilityState;
        },
        addEventListener: jest.fn((evt: string, fn: Listener) => {
          if (!docListeners.has(evt)) docListeners.set(evt, new Set());
          docListeners.get(evt)!.add(fn);
        }),
        removeEventListener: jest.fn((evt: string, fn: Listener) => {
          docListeners.get(evt)?.delete(fn);
        }),
      },
      configurable: true,
      writable: true,
    });

    const handle = await openExpoDatabase('lifecycle.db');
    const adapter = createExpoSqliteAdapter(handle);
    await adapter.exec('CREATE TABLE log (msg TEXT)');

    // 1. Trigger visibilitychange while visible (no-op) and then hidden (flushes).
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    const putsBefore = fakeIdb.putCount;
    visibilityState = 'hidden';
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    await new Promise((r) => setTimeout(r, 20));
    expect(fakeIdb.putCount).toBeGreaterThan(putsBefore);

    // 2. Trigger debounced persist timer on non-transactional mutation (both success & failure).
    await adapter.run('INSERT INTO log (msg) VALUES (?)', ['debounced']);
    const putsBeforeDebounce = fakeIdb.putCount;
    await new Promise((r) => setTimeout(r, 220));
    expect(fakeIdb.putCount).toBeGreaterThan(putsBeforeDebounce);

    await expectConsoleNoise(/\[db\/web\] debounced snapshot persist failed/, async () => {
      fakeIdb.nextFault = { kind: 'put-error', error: new Error('debounce fail') };
      await adapter.run('INSERT INTO log (msg) VALUES (?)', ['debounce-err']);
      await new Promise((r) => setTimeout(r, 220));
    });

    // 3. Trigger pagehide failure path (logs error cleanly).
    await expectConsoleNoise(/\[db\/web\] pagehide snapshot persist failed/, async () => {
      fakeIdb.nextFault = { kind: 'put-error', error: new Error('pagehide fail') };
      await adapter.run('INSERT INTO log (msg) VALUES (?)', ['pagehide-err']);
      for (const fn of winListeners.get('pagehide') ?? []) fn();
      await new Promise((r) => setTimeout(r, 20));
    });

    // 4. Trigger close when serialize throws (propagates error while still closing handle).
    const origSerialize = handle.sqlite3.serialize;
    handle.sqlite3.serialize = () => new Uint8Array(0);
    await expect(adapter.close()).rejects.toThrow(/Failed to serialize SQLite snapshot/);
    handle.sqlite3.serialize = origSerialize;

    // 5. Missing `sqlite3.serialize` returns null cleanly during flush.
    const handle2 = await openExpoDatabase('no-serialize.db');
    const adapter2 = createExpoSqliteAdapter(handle2);
    const savedSerialize = handle2.sqlite3.serialize;
    delete (handle2.sqlite3 as Partial<typeof handle2.sqlite3>).serialize;
    await adapter2.exec('CREATE TABLE t2 (x INTEGER)');
    await adapter2.close();
    handle2.sqlite3.serialize = savedSerialize;
  });
});
