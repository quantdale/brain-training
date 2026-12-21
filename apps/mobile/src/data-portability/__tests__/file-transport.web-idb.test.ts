/**
 * Web IndexedDB & browser file-picker coverage tests for `file-transport.ts`.
 *
 * Exercises the browser IndexedDB persistence layer, DOM download fallbacks,
 * FileReader fallback, window-focus cancel heuristics, and IDB error/abort
 * handling that are skipped when `indexedDB` is undefined in Node.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Platform } from 'react-native';

import {
  createFileBackupTransport,
  pickBackupFile,
  resetWebBackupTransportForTests,
  shareBackupFile,
} from '../file-transport';
import { BackupNameCollisionError } from '../transport';
import { previousBackupName } from '../replacement';
import { buildEnvelope, emptyData } from './helpers';

function sampleBackup(label: string): string {
  return JSON.stringify(buildEnvelope({ ...emptyData(), webFixture: label }));
}

type IdbFault =
  | { kind: 'open-error'; error?: Error }
  | { kind: 'open-blocked' }
  | { kind: 'open-throw'; error?: Error }
  | { kind: 'tx-throw'; error?: Error }
  | { kind: 'list-error'; error?: Error }
  | { kind: 'list-abort'; error?: Error }
  | { kind: 'get-error'; error?: Error }
  | { kind: 'get-abort'; error?: Error }
  | { kind: 'put-req-error'; error?: Error }
  | { kind: 'put-tx-error'; error?: Error }
  | { kind: 'put-abort'; error?: Error }
  | { kind: 'delete-req-error'; error?: Error }
  | { kind: 'delete-tx-error'; error?: Error }
  | { kind: 'delete-abort'; error?: Error };

interface FakeIdbDbHandle {
  objectStoreNames: { contains: (name: string) => boolean };
  createObjectStore: (name: string) => unknown;
  close: jest.Mock;
  onclose: (() => void) | null;
  onversionchange: (() => void) | null;
  transaction: (_store: string, _mode: IDBTransactionMode) => unknown;
}

class FakeWebBackupIndexedDB {
  readonly records = new Map<string, string>();
  readonly storeNames = new Set<string>();
  nextFault: IdbFault | null = null;
  lastDb: FakeIdbDbHandle | null = null;
  openCount = 0;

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

    const makeDb = (): FakeIdbDbHandle => {
      const db: FakeIdbDbHandle = {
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
        transaction: (_storeName: string, _mode: IDBTransactionMode) => {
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
              getAllKeys: () => {
                const req: {
                  result: unknown;
                  error: Error | null;
                  onsuccess: (() => void) | null;
                  onerror: (() => void) | null;
                } = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  const errFault = self.consumeFault('list-error');
                  if (errFault) {
                    req.error = errFault.error ?? null;
                    req.onerror?.();
                    return;
                  }
                  const abortFault = self.consumeFault('list-abort');
                  if (abortFault) {
                    tx.error = abortFault.error ?? null;
                    tx.onabort?.();
                    return;
                  }
                  req.result = [...self.records.keys()];
                  req.onsuccess?.();
                });
                return req;
              },
              get: (key: string) => {
                const req: {
                  result: unknown;
                  error: Error | null;
                  onsuccess: (() => void) | null;
                  onerror: (() => void) | null;
                } = { result: undefined, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  const errFault = self.consumeFault('get-error');
                  if (errFault) {
                    req.error = errFault.error ?? null;
                    req.onerror?.();
                    return;
                  }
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
              put: (value: string, key: string) => {
                const req: {
                  error: Error | null;
                  onerror: (() => void) | null;
                } = { error: null, onerror: null };
                queueMicrotask(() => {
                  const reqErr = self.consumeFault('put-req-error');
                  if (reqErr) {
                    req.error = reqErr.error ?? null;
                    req.onerror?.();
                    return;
                  }
                  const txErr = self.consumeFault('put-tx-error');
                  if (txErr) {
                    tx.error = txErr.error ?? null;
                    tx.onerror?.();
                    return;
                  }
                  const abortFault = self.consumeFault('put-abort');
                  if (abortFault) {
                    tx.error = abortFault.error ?? null;
                    tx.onabort?.();
                    return;
                  }
                  self.records.set(key, value);
                  tx.oncomplete?.();
                });
                return req;
              },
              delete: (key: string) => {
                const req: {
                  error: Error | null;
                  onerror: (() => void) | null;
                } = { error: null, onerror: null };
                queueMicrotask(() => {
                  const reqErr = self.consumeFault('delete-req-error');
                  if (reqErr) {
                    req.error = reqErr.error ?? null;
                    req.onerror?.();
                    return;
                  }
                  const txErr = self.consumeFault('delete-tx-error');
                  if (txErr) {
                    tx.error = txErr.error ?? null;
                    tx.onerror?.();
                    return;
                  }
                  const abortFault = self.consumeFault('delete-abort');
                  if (abortFault) {
                    tx.error = abortFault.error ?? null;
                    tx.onabort?.();
                    return;
                  }
                  self.records.delete(key);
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
          result: FakeIdbDbHandle | null;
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
          const openErr = self.consumeFault('open-error');
          if (openErr) {
            req.error = openErr.error ?? null;
            req.onerror?.();
            return;
          }
          if (self.consumeFault('open-blocked')) {
            req.onblocked?.();
            return;
          }
          const db = makeDb();
          req.result = db;
          if (!self.storeNames.has('backups')) {
            req.onupgradeneeded?.();
          }
          req.onsuccess?.();
        });
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;
  }
}

describe('file-transport web IndexedDB & DOM fallback paths', () => {
  const originalPlatformOs = Platform.OS;
  const originalIndexedDb = globalThis.indexedDB;
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalFileReader = globalThis.FileReader;
  const originalCreateObjectUrl = URL.createObjectURL;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    resetWebBackupTransportForTests();
  });

  afterEach(() => {
    jest.useRealTimers();
    resetWebBackupTransportForTests();
    Object.defineProperty(Platform, 'OS', { value: originalPlatformOs, configurable: true });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'FileReader', {
      value: originalFileReader,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'createObjectURL', {
      value: originalCreateObjectUrl,
      configurable: true,
      writable: true,
    });
  });

  it('persists, lists, allocates, reads, overwrites, and deletes backups via IndexedDB', async () => {
    const fakeIdb = new FakeWebBackupIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb.asIdbFactory(),
      configurable: true,
      writable: true,
    });

    const transport = createFileBackupTransport();
    const first = sampleBackup('idb-1');
    const second = sampleBackup('idb-2');

    await expect(transport.writeBackup('daily', first)).resolves.toBe('daily');
    await expect(transport.writeBackup('daily', second)).rejects.toThrow(
      BackupNameCollisionError,
    );
    await expect(transport.writeBackup('daily', second, { saveNew: true })).resolves.toBe(
      'daily-2',
    );
    await expect(transport.writeBackup('daily', second, { overwrite: true })).resolves.toBe(
      'daily',
    );

    await expect(transport.readBackup('daily')).resolves.toBe(second);
    await expect(transport.readBackup('missing')).rejects.toThrow(/No backup named "missing"/);
    await expect(transport.listBackups()).resolves.toEqual(['daily-2', 'daily']);

    // Stranded artifact APIs are safe no-ops / not-found on web.
    await expect(transport.listStrandedArtifacts!()).resolves.toEqual([]);
    await expect(transport.readStrandedArtifact!(previousBackupName('daily'))).rejects.toThrow(
      /No hidden backup/,
    );
    await expect(
      transport.deleteStrandedArtifact!(previousBackupName('daily')),
    ).resolves.toBeUndefined();

    // Closing or version-changing the cached IDB invalidates cache and reopens cleanly.
    expect(fakeIdb.openCount).toBe(1);
    fakeIdb.lastDb?.onclose?.();
    await expect(transport.listBackups()).resolves.toEqual(['daily-2', 'daily']);
    expect(fakeIdb.openCount).toBe(2);

    fakeIdb.lastDb?.onversionchange?.();
    expect(fakeIdb.lastDb?.close).toHaveBeenCalledTimes(1);
    await transport.deleteBackup('daily-2');
    expect(fakeIdb.openCount).toBe(3);
    await expect(transport.listBackups()).resolves.toEqual(['daily']);
  });

  it('propagates IndexedDB open, list, read, put, and delete errors/aborts cleanly', async () => {
    const fakeIdb = new FakeWebBackupIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb.asIdbFactory(),
      configurable: true,
      writable: true,
    });
    const transport = createFileBackupTransport();

    fakeIdb.nextFault = { kind: 'open-error' };
    await expect(transport.listBackups()).rejects.toThrow(/Could not open browser backup storage/);

    fakeIdb.nextFault = { kind: 'open-blocked' };
    await expect(transport.listBackups()).rejects.toThrow(/blocked by another tab/);

    fakeIdb.nextFault = { kind: 'open-throw', error: new Error('open sync boom') };
    await expect(transport.listBackups()).rejects.toThrow('open sync boom');
    resetWebBackupTransportForTests();

    // Open succeeds now.
    await expect(transport.listBackups()).resolves.toEqual([]);

    fakeIdb.nextFault = { kind: 'list-error' };
    await expect(transport.listBackups()).rejects.toThrow(/Could not list browser backups/);

    fakeIdb.nextFault = { kind: 'list-abort' };
    await expect(transport.listBackups()).rejects.toThrow(/Browser backup list aborted/);

    fakeIdb.nextFault = { kind: 'tx-throw' };
    await expect(transport.listBackups()).rejects.toThrow(/tx threw synchronously/);

    fakeIdb.nextFault = { kind: 'get-error' };
    await expect(transport.readBackup('a')).rejects.toThrow(/Could not read browser backup/);

    fakeIdb.nextFault = { kind: 'get-abort' };
    await expect(transport.readBackup('a')).rejects.toThrow(/aborted/);

    fakeIdb.nextFault = { kind: 'tx-throw' };
    await expect(transport.readBackup('a')).rejects.toThrow(/tx threw synchronously/);

    fakeIdb.nextFault = { kind: 'put-req-error' };
    await expect(transport.writeBackup('a', sampleBackup('p1'))).rejects.toThrow(
      /Could not save browser backup/,
    );

    fakeIdb.nextFault = { kind: 'put-tx-error', error: new Error('quota exceeded') };
    await expect(transport.writeBackup('a', sampleBackup('p2'))).rejects.toThrow('quota exceeded');

    fakeIdb.nextFault = { kind: 'put-abort' };
    await expect(transport.writeBackup('a', sampleBackup('p3'))).rejects.toThrow(/aborted/);

    fakeIdb.nextFault = { kind: 'tx-throw' };
    await expect(transport.writeBackup('a', sampleBackup('p4'))).rejects.toThrow(
      /tx threw synchronously/,
    );

    // Put a real backup, then exercise delete faults.
    await transport.writeBackup('del', sampleBackup('d'));

    fakeIdb.nextFault = { kind: 'delete-req-error' };
    await expect(transport.deleteBackup('del')).rejects.toThrow(/Could not delete browser backup/);

    fakeIdb.nextFault = { kind: 'delete-tx-error', error: new Error('delete tx fail') };
    await expect(transport.deleteBackup('del')).rejects.toThrow('delete tx fail');

    fakeIdb.nextFault = { kind: 'delete-abort' };
    await expect(transport.deleteBackup('del')).rejects.toThrow(/aborted/);

    fakeIdb.nextFault = { kind: 'tx-throw' };
    await expect(transport.deleteBackup('del')).rejects.toThrow(/tx threw synchronously/);
  });

  it('handles web shareBackupFile missing backup and unavailable DOM download', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    const transport = createFileBackupTransport();

    await expect(shareBackupFile('does-not-exist')).rejects.toThrow(
      /No backup named "does-not-exist"/,
    );

    await transport.writeBackup('export.json', sampleBackup('dl'));
    Object.defineProperty(globalThis, 'document', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    await expect(shareBackupFile('export.json')).resolves.toBe(false);
  });

  it('handles web pickBackupFile edge cases: missing DOM, FileReader fallback, focus cancel, empty selection, and click throw', async () => {
    // 1. Missing document rejects cleanly.
    Object.defineProperty(globalThis, 'document', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    await expect(pickBackupFile()).rejects.toThrow(/unavailable in this browser environment/);

    type Listener = () => void;
    const makeFakeInput = () => {
      const listeners = new Map<string, Set<Listener>>();
      return {
        type: '',
        accept: '',
        multiple: true,
        style: { display: '' },
        files: null as unknown[] | null,
        addEventListener: jest.fn((event: string, fn: Listener) => {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event)!.add(fn);
        }),
        removeEventListener: jest.fn((event: string, fn: Listener) => {
          listeners.get(event)?.delete(fn);
        }),
        dispatch: (event: string) => {
          for (const fn of listeners.get(event) ?? []) fn();
        },
        click: jest.fn(),
        remove: jest.fn(),
      };
    };

    const windowListeners = new Map<string, Set<Listener>>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        addEventListener: jest.fn((event: string, fn: Listener) => {
          if (!windowListeners.has(event)) windowListeners.set(event, new Set());
          windowListeners.get(event)!.add(fn);
        }),
        removeEventListener: jest.fn((event: string, fn: Listener) => {
          windowListeners.get(event)?.delete(fn);
        }),
      },
      configurable: true,
      writable: true,
    });

    // 2. FileReader fallback success when `file.text` is missing.
    class FakeFileReader {
      result: string | null = null;
      error: Error | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsText(file: { __content?: string; __fail?: boolean }): void {
        queueMicrotask(() => {
          if (file.__fail) {
            this.error = new Error('reader boom');
            this.onerror?.();
            return;
          }
          this.result = file.__content ?? '';
          this.onload?.();
        });
      }
    }
    Object.defineProperty(globalThis, 'FileReader', {
      value: FakeFileReader,
      configurable: true,
      writable: true,
    });

    const inputReader = makeFakeInput();
    inputReader.click.mockImplementation(() => {
      // Trigger window focus first, then change cancels the pending focus timer.
      for (const fn of windowListeners.get('focus') ?? []) fn();
      inputReader.files = [{ name: 'legacy.json', size: 12, __content: '{"ok":true}' }];
      inputReader.dispatch('change');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { documentElement: { appendChild: jest.fn() }, createElement: jest.fn(() => inputReader) },
      configurable: true,
      writable: true,
    });
    await expect(pickBackupFile()).resolves.toEqual({
      name: 'legacy.json',
      text: '{"ok":true}',
    });

    // 3. FileReader error rejects cleanly.
    const inputReaderFail = makeFakeInput();
    inputReaderFail.click.mockImplementation(() => {
      inputReaderFail.files = [{ name: 'bad.json', size: 10, __fail: true }];
      inputReaderFail.dispatch('change');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => inputReaderFail) },
      configurable: true,
      writable: true,
    });
    await expect(pickBackupFile()).rejects.toThrow('reader boom');

    // 4. Neither `file.text` nor `FileReader` available rejects cleanly.
    Object.defineProperty(globalThis, 'FileReader', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    const inputNoReader = makeFakeInput();
    inputNoReader.click.mockImplementation(() => {
      inputNoReader.files = [{ name: 'unreadable.json', size: 10 }];
      inputNoReader.dispatch('change');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => inputNoReader) },
      configurable: true,
      writable: true,
    });
    await expect(pickBackupFile()).rejects.toThrow(/Could not read picked file/);

    // 5. Empty file selection on change resolves null.
    const inputEmpty = makeFakeInput();
    inputEmpty.click.mockImplementation(() => {
      inputEmpty.files = [];
      inputEmpty.dispatch('change');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => inputEmpty) },
      configurable: true,
      writable: true,
    });
    await expect(pickBackupFile()).resolves.toBeNull();

    // 6. `input.click()` throwing rejects cleanly.
    const inputClickThrow = makeFakeInput();
    inputClickThrow.click.mockImplementation(() => {
      throw new Error('popup blocked');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => inputClickThrow) },
      configurable: true,
      writable: true,
    });
    await expect(pickBackupFile()).rejects.toThrow('popup blocked');

    // 7. Window focus cancel fallback resolves null after the cancel delay.
    jest.useFakeTimers();
    const inputFocusCancel = makeFakeInput();
    inputFocusCancel.click.mockImplementation(() => {
      for (const fn of windowListeners.get('focus') ?? []) fn();
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => inputFocusCancel) },
      configurable: true,
      writable: true,
    });
    const pendingPick = pickBackupFile();
    jest.advanceTimersByTime(600);
    await expect(pendingPick).resolves.toBeNull();
  });
});
