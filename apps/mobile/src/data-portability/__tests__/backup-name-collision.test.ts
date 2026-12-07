/**
 * WP-03 / PR-04 — an existing backup name is never silently destroyed.
 *
 * ## The defect this pins
 *
 * The Data Management export passed a user-typed name straight to
 * `writeBackup`. Only the GENERATED name was collision-checked
 * (`defaultBackupName` skips names in the inventory), so a typed name that
 * already existed was replaced with no warning: `replaceWithRotation` rotates
 * the old bytes to a private `.prev`, renames the new content into place, and
 * deletes `.prev` once the new content verifies. The user's earlier backup was
 * gone and nothing reported a collision. Robustness spec P4 forbids silent
 * overwrite.
 *
 * ## The contract now
 *
 * `writeBackup` refuses an existing name unless the caller passes
 * `{ overwrite: true }`, and it decides that inside its own serialized
 * operation by reading the directory — so a stale UI inventory, a same-second
 * concurrent save, or a backup written by an earlier session cannot authorize
 * the destruction. The UI turns the refusal into a separate, name-bound
 * "Replace <name>" action.
 */
import { describe, expect, it } from '@jest/globals';

import { BackupNameCollisionError, createMemoryTransport } from '../transport';

describe('WP-03: export name collision', () => {
  it('refuses to overwrite an existing backup and preserves its bytes', async () => {
    const transport = createMemoryTransport();
    await transport.writeBackup('my-backup.json', 'ORIGINAL-USER-DATA');

    await expect(transport.writeBackup('my-backup.json', 'NEW-EXPORT')).rejects.toBeInstanceOf(
      BackupNameCollisionError,
    );

    // The refusal must leave the earlier backup byte-identical and listed once.
    expect(await transport.readBackup('my-backup.json')).toBe('ORIGINAL-USER-DATA');
    expect(await transport.listBackups()).toEqual(['my-backup.json']);
  });

  it('names the colliding file so the UI can bind its replace offer', async () => {
    const transport = createMemoryTransport();
    await transport.writeBackup('chosen.json', 'original');
    const error = await transport
      .writeBackup('chosen.json', 'next')
      .then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(BackupNameCollisionError);
    const collision = error as BackupNameCollisionError;
    // The UI binds its "Replace <name>" offer to this exact value.
    expect(collision.backupName).toBe('chosen.json');
    // `name` stays the error type: shadowing it with data would make the error
    // misreport itself in logs and break generic `err.name` handling.
    expect(collision.name).toBe('BackupNameCollisionError');
  });

  it('replaces only when the caller states explicit overwrite intent', async () => {
    const transport = createMemoryTransport();
    await transport.writeBackup('chosen.json', 'original');

    await transport.writeBackup('chosen.json', 'replacement', { overwrite: true });

    expect(await transport.readBackup('chosen.json')).toBe('replacement');
    // Replacement, not duplication.
    expect(await transport.listBackups()).toEqual(['chosen.json']);
  });

  it('treats overwrite:false and an omitted option identically', async () => {
    const transport = createMemoryTransport();
    await transport.writeBackup('a.json', 'original');

    await expect(
      transport.writeBackup('a.json', 'next', { overwrite: false }),
    ).rejects.toBeInstanceOf(BackupNameCollisionError);
    await expect(transport.writeBackup('a.json', 'next')).rejects.toBeInstanceOf(
      BackupNameCollisionError,
    );
    expect(await transport.readBackup('a.json')).toBe('original');
  });

  it('still writes a free name with no options', async () => {
    const transport = createMemoryTransport();
    await transport.writeBackup('first.json', 'one');
    await transport.writeBackup('second.json', 'two');

    expect(await transport.listBackups()).toEqual(['first.json', 'second.json']);
    expect(await transport.readBackup('first.json')).toBe('one');
  });

  it('does not treat a deleted name as a collision', async () => {
    const transport = createMemoryTransport();
    await transport.writeBackup('recycled.json', 'old');
    await transport.deleteBackup('recycled.json');

    // A name the user removed is free again; refusing here would be wrong.
    await expect(transport.writeBackup('recycled.json', 'new')).resolves.toBeUndefined();
    expect(await transport.readBackup('recycled.json')).toBe('new');
  });

  it('keeps repeated same-name, same-second exports distinguishable', async () => {
    // The scenario the generated-name guard already handled, now also true for
    // a typed name: a second save must not quietly destroy the first.
    const transport = createMemoryTransport();
    await transport.writeBackup('same.json', 'first');

    await expect(transport.writeBackup('same.json', 'second')).rejects.toBeInstanceOf(
      BackupNameCollisionError,
    );
    expect(await transport.readBackup('same.json')).toBe('first');
  });

  it('refuses a name that exists on disk but not in a stale UI inventory', async () => {
    // The UI inventory is a snapshot. The transport is the authority: a file
    // written by an earlier session, or one the screen has not refreshed, must
    // still be protected.
    const transport = createMemoryTransport();
    await transport.writeBackup('from-earlier-session.json', 'precious');

    const staleInventory: string[] = []; // what the screen thinks exists
    expect(staleInventory).not.toContain('from-earlier-session.json');

    await expect(
      transport.writeBackup('from-earlier-session.json', 'new'),
    ).rejects.toBeInstanceOf(BackupNameCollisionError);
    expect(await transport.readBackup('from-earlier-session.json')).toBe('precious');
  });

  it('leaves the original intact when an explicit replace is refused mid-sequence', async () => {
    // Two independent names: refusing one must not disturb the other.
    const transport = createMemoryTransport();
    await transport.writeBackup('keep.json', 'keep');
    await transport.writeBackup('target.json', 'target');

    await expect(transport.writeBackup('target.json', 'new')).rejects.toBeInstanceOf(
      BackupNameCollisionError,
    );

    expect(await transport.readBackup('keep.json')).toBe('keep');
    expect(await transport.readBackup('target.json')).toBe('target');
    expect(await transport.listBackups()).toEqual(['keep.json', 'target.json']);
  });
});
