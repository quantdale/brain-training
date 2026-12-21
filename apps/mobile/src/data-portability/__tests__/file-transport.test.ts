/**
 * FileBackupTransport seam tests (campaign 011, W12).
 *
 * `file-transport.ts` owns the real device-storage wiring: expo-file-system
 * (SDK 57 object-oriented API), the system document picker, and the share
 * sheet. These tests pin its SEMANTICS against in-memory doubles of those
 * native modules:
 *
 *   - write/read/list/delete round-trips inside a dedicated backups folder;
 *   - overwrite replaces content and never duplicates the listing;
 *   - missing-name reads throw; missing-name deletes are no-ops;
 *   - picker cancel resolves null; picked files are read from their URI;
 *   - share unavailability degrades to `false`; missing files throw.
 *
 * Real device flows (SAF quirks, permissions) belong to the parent's device
 * pass — per packet W12 this file owns the mocked seam only.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Platform } from 'react-native';

import {
  createFileBackupTransport,
  isInternalBackupArtifact,
  pickBackupFile,
  resetWebBackupTransportForTests,
  shareBackupFile,
} from '../file-transport';
import { MAX_BACKUP_TEXT_LENGTH, parseAndValidateBackup } from '../deserialize';
import { pendingBackupName, previousBackupName } from '../replacement';
import { buildEnvelope, emptyData } from './helpers';

function backupText(label: string): string {
  return JSON.stringify(buildEnvelope({ ...emptyData(), recoveryFixture: label }));
}

/* ------------------------------------------------------------------ */
/* In-memory expo-file-system double                                   */
/* ------------------------------------------------------------------ */

interface MockEntry {
  kind: 'dir' | 'file';
  content?: string;
}

/** `mock*` prefix keeps jest.mock factories allowed to close over these. */
const mockStore = new Map<string, MockEntry>();

/** Number of times the mocked expo File.text() was invoked (pre-read proofs). */
let mockTextReads = 0;

/**
 * One-shot storage fault injected through the mocked native seam. `op` selects
 * the failing call (a fresh write vs. the atomic overwrite move); the fault is
 * consumed so a single test can prove both propagation and recovery.
 */
let mockFsFault: { op: 'write' | 'move'; error: Error } | null = null;

function mockJoinUri(parent: string, name: string): string {
  return `${parent.replace(/\/+$/, '')}/${name}`;
}
function mockBaseName(uri: string): string {
  return uri.slice(uri.lastIndexOf('/') + 1);
}

jest.mock('expo-file-system', () => {
  const Paths = {
    document: { uri: 'file:///mock-documents' },
    cache: { uri: 'file:///cache' },
  };

  class Directory {
    uri: string;
    constructor(parent: { uri: string } | string, name?: string) {
      // Join whenever a child name is given; a bare string parent with no
      // name is an absolute URI (e.g. `new File(asset.uri)`).
      const base = typeof parent === 'string' ? parent : parent.uri;
      this.uri = name === undefined ? base : mockJoinUri(base, name);
    }
    get name(): string {
      return mockBaseName(this.uri);
    }
    get exists(): boolean {
      return mockStore.get(this.uri)?.kind === 'dir';
    }
    create(_opts?: unknown): void {
      mockStore.set(this.uri, { kind: 'dir' });
    }
    list(): (File | Directory)[] {
      const out: (File | Directory)[] = [];
      for (const [uri, entry] of mockStore) {
        if (!uri.startsWith(`${this.uri}/`) || entry.kind !== 'file') continue;
        if (uri.slice(this.uri.length + 1).includes('/')) continue; // nested dirs skipped
        out.push(new File(this, mockBaseName(uri)));
      }
      return out;
    }
  }

  class File extends Directory {
    // `exists` must reflect FILE entries specifically.
    get exists(): boolean {
      return mockStore.get(this.uri)?.kind === 'file';
    }
    // Content length in code units (062: stands in for the native byte
    // size for the ASCII fixtures used here; the seam under test only
    // needs a size signal, and byte-vs-char direction is documented in
    // the change notes).
    get size(): number {
      const entry = mockStore.get(this.uri);
      if (!entry || entry.kind !== 'file') {
        return 0;
      }
      return (entry.content as string).length;
    }
    write(contents: string): void {
      if (mockFsFault?.op === 'write') {
        const { error } = mockFsFault;
        mockFsFault = null;
        throw error;
      }
      mockStore.set(this.uri, { kind: 'file', content: contents });
    }
    text(): string {
      mockTextReads += 1;
      const entry = mockStore.get(this.uri);
      if (!entry || entry.kind !== 'file') {
        throw new Error(`ENOENT: no such file "${this.uri}"`);
      }
      return entry.content as string;
    }
    delete(): void {
      mockStore.delete(this.uri);
    }
    async move(destination: File, options?: { overwrite?: boolean }): Promise<void> {
      if (mockFsFault?.op === 'move') {
        const { error } = mockFsFault;
        mockFsFault = null;
        throw error;
      }
      const entry = mockStore.get(this.uri);
      if (!entry || entry.kind !== 'file') {
        throw new Error(`ENOENT: no such file "${this.uri}"`);
      }
      if (mockStore.has(destination.uri) && !options?.overwrite) {
        throw new Error(`EEXIST: file already exists "${destination.uri}"`);
      }
      mockStore.set(destination.uri, entry);
      mockStore.delete(this.uri);
      this.uri = destination.uri;
    }
  }

  return { Directory, File, Paths };
});

type MockPickerResult = {
  canceled: boolean;
  assets: { uri: string; name: string; size?: number }[];
};

const mockGetDocumentAsync = jest.fn(
  (): Promise<MockPickerResult> => Promise.resolve({ canceled: true, assets: [] }),
);
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (
    ...args: Parameters<typeof mockGetDocumentAsync>
  ) => mockGetDocumentAsync(...args),
}));

const mockIsAvailableAsync = jest.fn((): Promise<boolean> => Promise.resolve(false));
const mockShareAsync = jest.fn(
  (_uri: string, _options?: Record<string, unknown>): Promise<void> => Promise.resolve(),
);
jest.mock('expo-sharing', () => ({
  isAvailableAsync: (
    ...args: Parameters<typeof mockIsAvailableAsync>
  ) => mockIsAvailableAsync(...args),
  shareAsync: (...args: Parameters<typeof mockShareAsync>) => mockShareAsync(...args),
}));

beforeEach(() => {
  mockStore.clear();
  mockTextReads = 0;
  mockFsFault = null;
  mockGetDocumentAsync.mockReset();
  mockIsAvailableAsync.mockReset();
  mockShareAsync.mockReset();
});

describe('createFileBackupTransport (mocked expo-file-system)', () => {
  it('write/read/list/delete round-trips and auto-creates the backups dir', async () => {
    // listBackups()/writeBackup() lazily create the folder (ensureBackupDirectory),
    // so the "not created yet" assertion must precede any transport call.
    expect(mockStore.has('file:///mock-documents/backups')).toBe(false);

    const t = createFileBackupTransport();
    expect(await t.listBackups()).toEqual([]);
    expect(mockStore.has('file:///mock-documents/backups')).toBe(true); // created by listing

    await t.writeBackup('b1.json', backupText('one'));
    await t.writeBackup('b2.json', backupText('two'));
    expect((await t.listBackups()).sort()).toEqual(['b1.json', 'b2.json']);
    expect(await t.readBackup('b1.json')).toBe(backupText('one'));

    await t.deleteBackup('b2.json');
    expect(await t.listBackups()).toEqual(['b1.json']);
  });

  it('allocates separate copies for concurrent saves without using a cached inventory', async () => {
    const first = createFileBackupTransport();
    const second = createFileBackupTransport();
    const original = backupText('original');
    const one = backupText('one');
    const two = backupText('two');
    await first.writeBackup('training.json', original);

    await expect(Promise.all([
      first.writeBackup('training.json', one, { saveNew: true }),
      second.writeBackup('training.json', two, { saveNew: true }),
    ])).resolves.toEqual(['training-2.json', 'training-3.json']);
    expect(await first.readBackup('training.json')).toBe(original);
    expect(await first.readBackup('training-2.json')).toBe(one);
    expect(await first.readBackup('training-3.json')).toBe(two);
  });

  it('rejects an over-budget Unicode export before creating or replacing any backup', async () => {
    const transport = createFileBackupTransport();
    const original = backupText('original');
    await transport.writeBackup('training.json', original);
    const text = '界'.repeat(Math.floor(MAX_BACKUP_TEXT_LENGTH / 3) + 1);
    await expect(transport.writeBackup('training.json', text, { saveNew: true }))
      .rejects.toThrow(/too large.*bytes/i);
    expect(await transport.listBackups()).toEqual(['training.json']);
    expect(await transport.readBackup('training.json')).toBe(original);
    expect(await transport.listStrandedArtifacts?.()).toEqual([]);
  });

  it('overwrite replaces content and keeps a single listing entry', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('same.json', backupText('first'));
    // WP-03 / PR-04: replacing an existing name now requires explicit intent.
    await t.writeBackup('same.json', backupText('second'), { overwrite: true });

    expect(await t.readBackup('same.json')).toBe(backupText('second'));
    expect(await t.listBackups()).toEqual(['same.json']);
  });

  it('read of a missing name throws with a readable message', async () => {
    const t = createFileBackupTransport();
    await expect(t.readBackup('nope.json')).rejects.toThrow(/No backup named "nope\.json"/);
  });

  it('delete of a missing name is a no-op', async () => {
    const t = createFileBackupTransport();
    await expect(t.deleteBackup('ghost.json')).resolves.toBeUndefined();
  });

  it('rejects path traversal names before touching storage', async () => {
    const t = createFileBackupTransport();
    await expect(t.writeBackup('../escape.json', backupText('bad'))).rejects.toThrow(/file name inside/);
    await expect(t.readBackup('nested/backup.json')).rejects.toThrow(/file name inside/);
    await expect(t.deleteBackup('..')).rejects.toThrow(/file name inside/);
  });

  it('rejects names the listing could never show (R1 write/list symmetry)', async () => {
    const t = createFileBackupTransport();
    // Dotfiles and `*.tmp` partials are hidden by listBackups; a successful
    // write under such a name would be invisible in the restore list.
    //
    // 070: the two failure classes now have DISTINCT messages. "Not a file
    // name" and "structurally fine but unlistable" send a user to different
    // fixes, and collapsing them into one message is how a reserved name ends
    // up being retried forever.
    await expect(t.writeBackup('.hidden.json', backupText('{}'))).rejects.toThrow(/reserved for internal backup files/);
    await expect(t.writeBackup('run.tmp', backupText('{}'))).rejects.toThrow(/reserved for internal backup files/);
    await expect(t.readBackup('.hidden.json')).rejects.toThrow(/reserved for internal backup files/);
    await expect(t.deleteBackup('run.tmp')).rejects.toThrow(/reserved for internal backup files/);
    // The name in the message is what lets the user work out which of their
    // own filenames was the problem.
    await expect(t.writeBackup('.hidden.json', backupText('{}'))).rejects.toThrow(/".hidden.json"/);
    expect(await t.listBackups()).toEqual([]);
  });

  it('rejects structurally invalid names with the structural message', async () => {
    const t = createFileBackupTransport();
    for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'a\u0000b']) {
      await expect(t.writeBackup(bad, backupText('{}'))).rejects.toThrow(/file name inside/);
    }
    expect(await t.listBackups()).toEqual([]);
  });

  it('the write-time validator and the listing predicate agree on every class', async () => {
    // The two rules used to be written separately with the same intent, so they
    // could drift: a name the writer accepted but the lister hid was a backup
    // the app reported as saved and could never show. One predicate is used by
    // both; this proves the agreement across the classes that matter, rather
    // than trusting they were written from the same list.
    const t = createFileBackupTransport();
    const candidates = [
      'normal.json',
      'with space.json',
      'UPPER.JSON',
      'dots.in.the.middle.json',
      '.hidden.json',
      '..double.json',
      'trailing.tmp',
      '.tmp',
      'a.tmp.json',
      'name.tmp.tmp',
    ];
    for (const name of candidates) {
      const accepted = await t.writeBackup(name, backupText('{"probe":true}')).then(
        () => true,
        () => false,
      );
      const listed = (await t.listBackups()).includes(name);
      // THE invariant, and the one that protects the user: a successful write
      // is always listable, and a rejected name is never written at all.
      expect(listed).toBe(accepted);
      // Reserved names are rejected for exactly the reason they would be
      // hidden — the reservation rule and the visibility rule are one rule.
      expect(accepted).toBe(!isInternalBackupArtifact(name));
    }
    // Every name that was accepted is visible; none of the reserved ones is.
    expect((await t.listBackups()).sort()).toEqual(
      ['UPPER.JSON', 'a.tmp.json', 'dots.in.the.middle.json', 'normal.json', 'with space.json'].sort(),
    );
  });

  it('writes no file at all for a rejected name', async () => {
    // A rejected name must not leave a partial or hidden artifact behind: the
    // whole point of rejecting is that the user ends up with nothing rather
    // than something they cannot see.
    const t = createFileBackupTransport();
    for (const bad of ['', '.', '..', '.hidden.json', 'run.tmp', 'a/b', 'a\\b', 'a\u0000b']) {
      await expect(t.writeBackup(bad, backupText('{}'))).rejects.toThrow();
    }
    expect(await t.listBackups()).toEqual([]);
  });

  /**
   * Plant a raw file in the mocked backup directory. The mock store is keyed by
   * URI, and the directory entry is the first key written by
   * `ensureBackupDirectory`, so its parent gives the document root.
   */
  function plantHiddenFile(fileName: string, content: string): void {
    mockStore.set(`file:///mock-documents/backups/${fileName}`, { kind: 'file', content });
  }

  it('070: repairs an interrupted replacement by promoting the rotation copy', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('unrelated.json', backupText('{}'));

    // An interrupted replacement: the old content survives ONLY at the rotation
    // sibling, because the process died between the rotation and the rename and
    // the live name is therefore absent. A banner is not a fix here — the
    // contract is that a read of the NAME yields complete content — so the
    // sweep promotes the sibling back to the live name on the next access.
    plantOwnedArtifact(previousBackupName('interrupted.json'), backupText('PREVIOUS-ONLY-COPY'));

    expect(await t.listStrandedArtifacts?.()).toEqual([]);
    // The user's backup is back under the name they saved it as.
    expect(await t.readBackup('interrupted.json')).toBe(backupText('PREVIOUS-ONLY-COPY'));
    expect(await t.listBackups()).toContain('interrupted.json');
    // The hidden sibling is gone: promoted, not duplicated.
    expect([...mockStore.values()].filter((e) => e.content === backupText('PREVIOUS-ONLY-COPY'))).toHaveLength(1);
  });

  it('keeps a writer temp private until the write and readback finish, even across transport instances', async () => {
    const writer = createFileBackupTransport();
    const observer = createFileBackupTransport();
    const old = backupText('old');
    const next = backupText('next');
    await writer.writeBackup('shared.json', old);

    // Listing runs the real recovery sweep. It must not reclaim a live
    // writer's temp while the writer is awaiting filesystem readback.
    const writing = writer.writeBackup('shared.json', next, { overwrite: true });
    const listing = observer.listBackups();
    await expect(listing).resolves.toEqual(['shared.json']);
    await expect(writing).resolves.toBe('shared.json');
    expect(await observer.readBackup('shared.json')).toBe(next);
    expect(await observer.listStrandedArtifacts?.()).toEqual([]);
  });

  it('allocates a single sequence for concurrent writes to the same backup', async () => {
    const first = createFileBackupTransport();
    const second = createFileBackupTransport();
    const middle = backupText('middle');
    const latest = backupText('latest');
    await first.writeBackup('shared.json', backupText('old'));

    await expect(Promise.all([
      first.writeBackup('shared.json', middle, { overwrite: true }),
      second.writeBackup('shared.json', latest, { overwrite: true }),
    ])).resolves.toEqual(['shared.json', 'shared.json']);
    expect(await first.readBackup('shared.json')).toBe(latest);
    expect(await first.listStrandedArtifacts?.()).toEqual([]);
  });

  it('D05: recovers a truncated live backup on the transport read/list seams', async () => {
    const t = createFileBackupTransport();
    await t.listBackups();
    plantHiddenFile('interrupted.json', '{"format":');
    plantOwnedArtifact(previousBackupName('interrupted.json'), backupText('previous'));
    const restored = await t.readBackup('interrupted.json');
    expect(restored).toBe(backupText('previous'));
    expect(() => parseAndValidateBackup(restored)).not.toThrow();
    expect(await t.listBackups()).toEqual(['interrupted.json']);
    expect(await t.listStrandedArtifacts?.()).toEqual([]);
  });

  it('D05: retains and reports a complete temp beside a corrupt live file', async () => {
    const t = createFileBackupTransport();
    await t.listBackups();
    plantHiddenFile('interrupted.json', '{"format":');
    const pending = pendingBackupName('interrupted.json');
    plantOwnedArtifact(pending, backupText('pending'));
    expect(await t.listStrandedArtifacts?.()).toEqual([pending]);
    expect(await t.readStrandedArtifact?.(pending)).toBe(backupText('pending'));
    expect(await t.listStrandedArtifacts?.()).toEqual([pending]);
  });

  it('070: reports a file an earlier build saved under a now-hidden name', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('unrelated.json', backupText('{}'));
    // A dotfile under the current rule, written by a build that accepted it.
    // The app once reported it as saved and can now neither show nor restore
    // it, so it must be surfaced rather than quietly swept.
    const legacy = '.legacy-backup.json';
    plantHiddenFile(legacy, '{}');

    expect(await t.listStrandedArtifacts?.()).toContain(legacy);
    expect(await t.listBackups()).not.toContain(legacy);
  });

  it('never sweeps or deletes older user backups with rotation-shaped names', async () => {
    const t = createFileBackupTransport();
    const old = backupText('legacy export 1');
    const other = backupText('legacy export 2');
    await t.writeBackup('training.json', backupText('visible'));
    plantHiddenFile('.training.json.prev', old);
    plantHiddenFile('.training.json.abc-123.tmp', other);

    expect(await t.listBackups()).toEqual(['training.json']);
    expect(await t.listStrandedArtifacts?.()).toEqual(['.training.json.abc-123.tmp', '.training.json.prev']);
    await t.writeBackup('training.json', backupText('replacement'), { overwrite: true });
    await t.deleteBackup('training.json');
    expect(await t.listBackups()).toEqual([]);
    expect(await t.readStrandedArtifact?.('.training.json.prev')).toBe(old);
    expect(await t.readStrandedArtifact?.('.training.json.abc-123.tmp')).toBe(other);
    // Deletion now requires consent tied to this exact hidden file.
    await t.deleteStrandedArtifact?.('.training.json.prev');
    expect(await t.listStrandedArtifacts?.()).toEqual(['.training.json.abc-123.tmp']);
  });

  it('070: deletion of a stranded artifact goes through its own seam', async () => {
    // `deleteBackup` validates against the listing rule — the very rule that
    // hid the file — so routing deletion through it would make the artifact
    // permanently undeletable. Hence a separate method.
    const t = createFileBackupTransport();
    await expect(t.deleteBackup('.hidden.json')).rejects.toThrow(
      /reserved for internal backup files/,
    );
    await expect(t.deleteStrandedArtifact?.('.hidden.json')).resolves.toBeUndefined();
  });

  it('070: stranded-artifact deletion refuses a visible backup name', async () => {
    // The seam is for hidden files only; a visible name must go through the
    // normal (two-tap, confirm-guarded) delete control.
    const t = createFileBackupTransport();
    await t.writeBackup('visible.json', backupText('{}'));
    for (const name of ['visible.json', 'backups-rotation-v1/../visible.json.prev', '..\\other.tmp']) {
      await expect(t.readStrandedArtifact?.(name)).rejects.toThrow(/not a hidden backup artifact/);
      await expect(t.deleteStrandedArtifact?.(name)).rejects.toThrow(/not a hidden backup artifact/);
    }
    expect(await t.listBackups()).toContain('visible.json');
  });

  it('does not resurrect a deleted live backup from an owned previous copy', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('live.json', backupText('new'));
    plantOwnedArtifact(previousBackupName('live.json'), backupText('previous'));
    await t.deleteBackup('live.json');
    expect(await t.listBackups()).toEqual([]);
    expect(await t.listStrandedArtifacts?.()).toEqual([]);
  });

  it('070: a pure-litter leftover is reclaimed, not reported', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('live.json', backupText('NEW'));
    // This `.prev` is in the private directory, not just a matching name.
    plantOwnedArtifact(previousBackupName('live.json'), backupText('OLD'));

    expect(await t.listStrandedArtifacts?.()).toEqual([]);
    // ...and it is actually gone, not merely unreported.
    expect([...mockStore.values()].filter((e) => e.content === backupText('OLD'))).toHaveLength(0);
  });

  it('listBackups orders newest-first (descending names)', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('brain-training-backup_2026-08-20_09-00-00.json', backupText('a'));
    await t.writeBackup('brain-training-backup_2026-08-21_10-00-00.json', backupText('b'));
    expect(await t.listBackups()).toEqual([
      'brain-training-backup_2026-08-21_10-00-00.json',
      'brain-training-backup_2026-08-20_09-00-00.json',
    ]);
  });

  it('hides dotfiles and leftover .tmp partials from the listing', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('real.json', backupText('complete'));
    // An aborted atomic write can leave the writer's `.<name>.<nonce>.tmp`
    // partial behind, and platform metadata files are dotfiles; neither is a
    // restorable backup and neither may be selectable in the UI.
    mockStore.set('file:///mock-documents/backups/.real.json.abc123.tmp', {
      kind: 'file',
      content: 'partial',
    });
    mockStore.set('file:///mock-documents/backups/.hidden.json', {
      kind: 'file',
      content: '{}',
    });
    expect(await t.listBackups()).toEqual(['real.json']);
  });
});

function plantOwnedArtifact(path: string, content: string): void {
  const uri = `file:///mock-documents/${path}`;
  mockStore.set(uri.slice(0, uri.lastIndexOf('/')), { kind: 'dir' });
  mockStore.set(uri, { kind: 'file', content });
}

describe('write failures (mocked ENOSPC/EACCES)', () => {
  const BACKUPS_DIR = 'file:///mock-documents/backups';

  it('surfaces the storage error verbatim and never reports a successful export', async () => {
    const t = createFileBackupTransport();
    const fault = Object.assign(new Error('ENOSPC: no space left on device'), {
      code: 'ENOSPC',
    });
    mockFsFault = { op: 'write', error: fault };

    let caught: unknown;
    try {
      await t.writeBackup('doomed.json', backupText('{"export":true}'));
    } catch (error) {
      caught = error;
    }

    // The caller receives the ORIGINAL typed failure — not swallowed and not
    // re-wrapped into a generic message.
    expect(caught).toBe(fault);
    // No in-memory export exists: no destination file, no listing entry, and
    // no orphaned temp file.
    expect(mockStore.has(`${BACKUPS_DIR}/doomed.json`)).toBe(false);
    expect(await t.listBackups()).toEqual([]);
    expect(await t.listStrandedArtifacts?.()).toEqual([]);
  });

  it('keeps the previous complete backup when the overwrite move fails (EACCES)', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('keep.json', backupText('old-complete'));
    const fault = Object.assign(new Error('EACCES: permission denied'), {
      code: 'EACCES',
    });
    mockFsFault = { op: 'move', error: fault };

    await expect(
      t.writeBackup('keep.json', backupText('new-partial'), { overwrite: true }),
    ).rejects.toBe(fault);

    // Atomicity contract: the prior complete backup is untouched, listed
    // exactly once, and the failed write's temp file was cleaned up.
    expect(await t.readBackup('keep.json')).toBe(backupText('old-complete'));
    expect((await t.listBackups()).filter((name) => name === 'keep.json')).toHaveLength(
      1,
    );
    expect(
      [...mockStore.keys()].filter((uri) => uri.endsWith('.pending')),
    ).toEqual([]);
  });
});

describe('pickBackupFile (mocked expo-document-picker)', () => {
  it('resolves null when the user cancels the picker', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: true, assets: [] });
    await expect(pickBackupFile()).resolves.toBeNull();
    expect(mockGetDocumentAsync).toHaveBeenCalledTimes(1);
  });

  it('reads the picked file text from its URI', async () => {
    mockStore.set('file:///cache/picked.json', { kind: 'file', content: '{"format":"x"}' });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/picked.json', name: 'picked.json' }],
    });
    await expect(pickBackupFile()).resolves.toEqual({
      name: 'picked.json',
      text: '{"format":"x"}',
    });
  });

  it('throws when the picked URI cannot be opened', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/vanished.json', name: 'vanished.json' }],
    });
    await expect(pickBackupFile()).rejects.toThrow(/could not be opened/);
  });

  it('rejects an oversized picked asset BEFORE reading its text', async () => {
    // The file itself is readable; only the picker-reported size is hostile.
    // The guard must fire before `file.text()` ever materializes the document.
    mockStore.set('file:///cache/huge.json', { kind: 'file', content: '{}' });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///cache/huge.json',
          name: 'huge.json',
          size: MAX_BACKUP_TEXT_LENGTH + 1,
        },
      ],
    });

    await expect(pickBackupFile()).rejects.toThrow(/too large/i);
    expect(mockTextReads).toBe(0);
  });

  it('062: rejects a size-absent hostile file via its stat size, unread', async () => {
    // Providers that omit `asset.size` used to bypass the gate entirely.
    // The content is large; only the picker report is silent.
    mockStore.set('file:///cache/nosize-huge.json', {
      kind: 'file',
      content: 'x'.repeat(MAX_BACKUP_TEXT_LENGTH + 1),
    });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/nosize-huge.json', name: 'nosize-huge.json' }],
    });

    await expect(pickBackupFile()).rejects.toThrow(/too large/i);
    expect(mockTextReads).toBe(0);
  });

  it('uses the copied file size when picker metadata understates it, before reading any text', async () => {
    mockStore.set('file:///cache/stale-size.json', {
      kind: 'file',
      content: 'x'.repeat(MAX_BACKUP_TEXT_LENGTH + 1),
    });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/stale-size.json', name: 'stale-size.json', size: 1 }],
    });

    await expect(pickBackupFile()).rejects.toThrow(/too large/i);
    expect(mockTextReads).toBe(0);
  });

  it('062: reads a size-absent file that fits within the cap', async () => {
    mockStore.set('file:///cache/nosize-ok.json', { kind: 'file', content: '{"format":"x"}' });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/nosize-ok.json', name: 'nosize-ok.json' }],
    });

    await expect(pickBackupFile()).resolves.toEqual({
      name: 'nosize-ok.json',
      text: '{"format":"x"}',
    });
    expect(mockTextReads).toBe(1);
  });

  it('still reads an asset whose reported size is within the cap', async () => {
    mockStore.set('file:///cache/ok.json', { kind: 'file', content: '{"format":"x"}' });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///cache/ok.json', name: 'ok.json', size: MAX_BACKUP_TEXT_LENGTH },
      ],
    });

    await expect(pickBackupFile()).resolves.toEqual({
      name: 'ok.json',
      text: '{"format":"x"}',
    });
    expect(mockTextReads).toBe(1);
    expect(mockStore.has('file:///cache/ok.json')).toBe(false);
  });

  it('PR-24: deletes app-owned cache copy after successful read', async () => {
    mockStore.set('file:///cache/DocumentPicker/copied.json', {
      kind: 'file',
      content: '{"format":"ok"}',
    });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///cache/DocumentPicker/copied.json',
          name: 'copied.json',
        },
      ],
    });

    await expect(pickBackupFile()).resolves.toEqual({
      name: 'copied.json',
      text: '{"format":"ok"}',
    });
    expect(mockStore.has('file:///cache/DocumentPicker/copied.json')).toBe(false);
  });

  it('PR-24: deletes app-owned cache copy when picker returns canceled with leftover assets', async () => {
    mockStore.set('file:///cache/DocumentPicker/canceled.json', {
      kind: 'file',
      content: '{"format":"canceled"}',
    });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: true,
      assets: [
        {
          uri: 'file:///cache/DocumentPicker/canceled.json',
          name: 'canceled.json',
        },
      ],
    });

    await expect(pickBackupFile()).resolves.toBeNull();
    expect(mockStore.has('file:///cache/DocumentPicker/canceled.json')).toBe(false);
  });

  it('PR-24: deletes app-owned cache copy when reading or size validation throws', async () => {
    mockStore.set('file:///cache/DocumentPicker/too-big.json', {
      kind: 'file',
      content: '{}',
    });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///cache/DocumentPicker/too-big.json',
          name: 'too-big.json',
          size: MAX_BACKUP_TEXT_LENGTH + 1,
        },
      ],
    });

    await expect(pickBackupFile()).rejects.toThrow(/too large/i);
    expect(mockStore.has('file:///cache/DocumentPicker/too-big.json')).toBe(false);
  });

  it('PR-24: never deletes user-owned external URIs or path-traversal targets', async () => {
    const externalUris = [
      'file:///storage/emulated/0/Download/backup.json',
      'file:///mock-documents/backups/user-backup.json',
      'file:///cache-sibling/backup.json',
      'file:///cache/../mock-documents/backups/traversal.json',
      'content://com.android.providers.downloads/document/42',
    ];

    for (const uri of externalUris) {
      mockStore.set(uri, { kind: 'file', content: '{"format":"external"}' });
      mockGetDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri, name: 'external.json' }],
      });

      await expect(pickBackupFile()).resolves.toEqual({
        name: 'external.json',
        text: '{"format":"external"}',
      });
      expect(mockStore.has(uri)).toBe(true);
    }

    // Also verify external URI is never deleted on error path.
    const oversizedExternal = 'file:///storage/emulated/0/Download/huge.json';
    mockStore.set(oversizedExternal, { kind: 'file', content: '{}' });
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: oversizedExternal,
          name: 'huge.json',
          size: MAX_BACKUP_TEXT_LENGTH + 1,
        },
      ],
    });
    await expect(pickBackupFile()).rejects.toThrow(/too large/i);
    expect(mockStore.has(oversizedExternal)).toBe(true);
  });
});

describe('shareBackupFile (mocked expo-sharing)', () => {
  it('throws for a genuinely missing backup', async () => {
    await expect(shareBackupFile('missing.json')).rejects.toThrow(
      /No backup named "missing\.json"/,
    );
    expect(mockIsAvailableAsync).not.toHaveBeenCalled();
  });

  it('returns false without opening the share sheet when sharing is unavailable', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('b.json', backupText('content'));
    mockIsAvailableAsync.mockResolvedValue(false);

    await expect(shareBackupFile('b.json')).resolves.toBe(false);
    expect(mockShareAsync).not.toHaveBeenCalled();
  });

  it('recovers an interrupted replacement before sharing its saved name', async () => {
    const transport = createFileBackupTransport();
    await transport.listBackups();
    plantOwnedArtifact(previousBackupName('recover.json'), backupText('previous'));
    mockIsAvailableAsync.mockResolvedValue(true);
    mockShareAsync.mockResolvedValue(undefined);

    await expect(shareBackupFile('recover.json')).resolves.toBe(true);
    expect(mockShareAsync).toHaveBeenCalledWith('file:///mock-documents/backups/recover.json', expect.any(Object));
    expect(await transport.readBackup('recover.json')).toBe(backupText('previous'));
  });

  it('hands the saved file URI to the share sheet when available', async () => {
    const t = createFileBackupTransport();
    await t.writeBackup('b.json', backupText('content'));
    mockIsAvailableAsync.mockResolvedValue(true);
    mockShareAsync.mockResolvedValue(undefined);

    await expect(shareBackupFile('b.json', 'Send it')).resolves.toBe(true);
    expect(mockShareAsync).toHaveBeenCalledWith(
      'file:///mock-documents/backups/b.json',
      expect.objectContaining({ dialogTitle: 'Send it' }),
    );
  });
});

describe('web backup transport (Platform.OS === "web")', () => {
  const originalPlatformOs = Platform.OS;
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    resetWebBackupTransportForTests();
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  });

  afterEach(() => {
    resetWebBackupTransportForTests();
    Object.defineProperty(Platform, 'OS', { value: originalPlatformOs, configurable: true });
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
    Object.defineProperty(URL, 'createObjectURL', {
      value: originalCreateObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: originalRevokeObjectURL,
      configurable: true,
      writable: true,
    });
  });

  it('round-trips backups in browser storage without touching expo-file-system', async () => {
    const t = createFileBackupTransport();
    expect(await t.listBackups()).toEqual([]);
    expect(await t.listStrandedArtifacts?.()).toEqual([]);

    const first = backupText('web-one');
    const second = backupText('web-two');
    await expect(t.writeBackup('b1.json', first)).resolves.toBe('b1.json');
    await expect(t.writeBackup('b1.json', second, { saveNew: true })).resolves.toBe('b1-2.json');
    await expect(t.writeBackup('b1.json', second)).rejects.toThrow(/already exists/i);
    expect(await t.listBackups()).toEqual(['b1.json', 'b1-2.json']);
    expect(await t.readBackup('b1.json')).toBe(first);
    expect(await t.readBackup('b1-2.json')).toBe(second);

    await t.deleteBackup('b1.json');
    expect(await t.listBackups()).toEqual(['b1-2.json']);
    // Native expo-file-system mock store must remain untouched.
    expect(mockStore.size).toBe(0);
  });

  it('downloads a saved backup as a JSON Blob via <a download> on web', async () => {
    const t = createFileBackupTransport();
    const payload = backupText('download-me');
    await t.writeBackup('export-run', payload);

    const anchor = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      click: jest.fn(),
      remove: jest.fn(),
    };
    const appendChild = jest.fn();
    Object.defineProperty(globalThis, 'document', {
      value: {
        body: { appendChild },
        createElement: jest.fn(() => anchor),
      },
      configurable: true,
      writable: true,
    });
    const createObjectURL = jest.fn((_blob: Blob) => 'blob:mock-backup-url');
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    await expect(shareBackupFile('export-run')).resolves.toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const createdBlob = createObjectURL.mock.calls[0][0];
    expect(createdBlob).toBeInstanceOf(Blob);
    expect(createdBlob.type).toBe('application/json');
    expect(anchor.href).toBe('blob:mock-backup-url');
    expect(anchor.download).toBe('export-run.json');
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.remove).toHaveBeenCalledTimes(1);
    expect(mockShareAsync).not.toHaveBeenCalled();

    // Wait one timer tick so URL.revokeObjectURL fires cleanly.
    await new Promise((r) => setTimeout(r, 5));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-backup-url');
  });

  it('picks a JSON file via <input type="file"> on web and enforces size cap before reading', async () => {
    type Listener = () => void;
    const makeFakeInput = () => {
      const listeners = new Map<string, Set<Listener>>();
      const el = {
        type: '',
        accept: '',
        multiple: true,
        style: { display: '' },
        files: null as { name: string; size: number; text: () => Promise<string> }[] | null,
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
      return el;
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

    // 1. Successful file selection
    const input1 = makeFakeInput();
    input1.click.mockImplementation(() => {
      input1.files = [
        {
          name: 'browser-backup.json',
          size: 24,
          text: async () => '{"format":"web-picked"}',
        },
      ];
      input1.dispatch('change');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => input1) },
      configurable: true,
      writable: true,
    });

    await expect(pickBackupFile()).resolves.toEqual({
      name: 'browser-backup.json',
      text: '{"format":"web-picked"}',
    });
    expect(input1.type).toBe('file');
    expect(input1.accept).toBe('.json,application/json');
    expect(input1.remove).toHaveBeenCalledTimes(1);
    expect(mockGetDocumentAsync).not.toHaveBeenCalled();

    // 2. Oversized file rejected BEFORE reading text
    const input2 = makeFakeInput();
    const readTextSpy = jest.fn(async () => 'should-not-read');
    input2.click.mockImplementation(() => {
      input2.files = [
        {
          name: 'too-big.json',
          size: MAX_BACKUP_TEXT_LENGTH + 1,
          text: readTextSpy,
        },
      ];
      input2.dispatch('change');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => input2) },
      configurable: true,
      writable: true,
    });

    await expect(pickBackupFile()).rejects.toThrow(/too large/i);
    expect(readTextSpy).not.toHaveBeenCalled();

    // 3. Cancel resolves null
    const input3 = makeFakeInput();
    input3.click.mockImplementation(() => {
      input3.dispatch('cancel');
    });
    Object.defineProperty(globalThis, 'document', {
      value: { body: { appendChild: jest.fn() }, createElement: jest.fn(() => input3) },
      configurable: true,
      writable: true,
    });

    await expect(pickBackupFile()).resolves.toBeNull();
  });
});
