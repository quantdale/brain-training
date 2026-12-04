/**
 * Backup replacement and restart recovery.
 *
 * Do not use an overwrite move: SDK 57 expo-file-system prepares a destination
 * by deleting it before moving (Android fsops/CopyMoveStrategy.kt:86–112).
 * Even a non-overwrite move can fall back to copy+delete (:33–41). Existence,
 * nonempty content, and a successful move therefore do not establish integrity.
 *
 * Keep the original live file while writing and verifying its `.prev` copy.
 * Only then remove the live name and move the verified temp into place. Recovery
 * likewise verifies the restored bytes before consuming the previous copy.
 * Only the private rotation directory proves ownership. Legacy dotfiles in
 * the user backup directory are ambiguous and must never be swept.
 *
 * This is logical recovery, NOT physical durability: Expo exposes no fsync.
 */
import { parseAndValidateBackup } from './deserialize';

/** A sibling of the user backup directory, not a reserved user filename. */
export const ROTATION_DIRECTORY_NAME = 'backups-rotation-v1';
const ROTATION_PREFIX = `${ROTATION_DIRECTORY_NAME}/`;

export function isStructurallyValidBackupName(name: string): boolean {
  return typeof name === 'string' && name.length > 0 && name !== '.' && name !== '..' &&
    !name.includes('/') && !name.includes('\\') && !name.includes('\u0000');
}

/** Legacy user filenames can be hidden, but that says nothing about ownership. */
export function isInternalBackupArtifact(name: string): boolean {
  return name.startsWith('.') || name.endsWith('.tmp');
}

export function previousBackupName(name: string): string {
  return `${ROTATION_PREFIX}${name}.prev`;
}

export function pendingBackupName(name: string): string {
  return `${ROTATION_PREFIX}${name}.pending`;
}

function rotationArtifactOwner(fileName: string, suffix: '.prev' | '.pending'): string | null {
  if (!fileName.startsWith(ROTATION_PREFIX) || !fileName.endsWith(suffix)) return null;
  const owner = fileName.slice(ROTATION_PREFIX.length, -suffix.length);
  return isStructurallyValidBackupName(owner) && !isInternalBackupArtifact(owner) ? owner : null;
}

export function isPreviousBackupName(fileName: string): boolean {
  return rotationArtifactOwner(fileName, '.prev') !== null;
}

export function isRotationArtifact(fileName: string): boolean {
  return isPreviousBackupName(fileName) || rotationArtifactOwner(fileName, '.pending') !== null;
}

/** Live basenames and explicitly owned rotation paths; see `rotationFsFor`. */
export interface RotationFileSystem {
  exists(name: string): boolean;
  write(name: string, contents: string): void;
  /** Must refuse an existing destination; never request overwrite semantics. */
  move(from: string, to: string): Promise<void>;
  delete(name: string): void;
  read(name: string): Promise<string>;
  listNames(): string[];
}

export type ReplacementStep =
  | 'write-temp'
  | 'rotate-existing'
  | 'rename-into-place'
  | 'verify'
  | 'delete-previous';

/** Caught-fault hooks. Process-death tests must instead plant restart states. */
export interface ReplacementHooks {
  beforeStep?(step: ReplacementStep): void;
}

/**
 * Replace a backup, verifying every copy before discarding its alternative.
 * Failed cleanup never masks the original storage error. The file transport
 * serializes its calls; this port does not provide inter-process locks.
 */
export async function replaceWithRotation(
  fs: RotationFileSystem,
  name: string,
  contents: string,
  hooks: ReplacementHooks = {},
): Promise<void> {
  const previous = previousBackupName(name);
  const temporary = pendingBackupName(name);

  // Never rotate a truncated live file over an unresolved complete `.prev`.
  // The transport normally sweeps first, but the sequence defends itself too.
  if (fs.exists(previous)) {
    if (await liveIsUsable(fs, name)) {
      fs.delete(previous);
    } else if (!(await restorePrevious(fs, name, previous))) {
      throw new Error(`Backup recovery for "${name}" is unresolved; retained "${previous}"`);
    }
  }
  if (fs.exists(temporary) && !(await liveIsUsable(fs, name))) {
    throw new Error(`Backup recovery for "${name}" is unresolved; retained "${temporary}"`);
  }

  const runStep = (step: ReplacementStep): void => { hooks.beforeStep?.(step); };
  try {
    runStep('write-temp');
    fs.write(temporary, contents);
    // A short temp write must not lead to destruction of either complete copy.
    await verifyBackupContent(fs, temporary, contents);

    if (fs.exists(name)) {
      runStep('rotate-existing');
      const original = await fs.read(name);
      // Copy, not move: even the rotation itself may be interrupted mid-copy.
      fs.write(previous, original);
      if (!(await holdsContent(fs, previous, original))) {
        throw new Error(`Backup rotation of "${name}" did not preserve the original content`);
      }
      fs.delete(name);
    }

    runStep('rename-into-place');
    await fs.move(temporary, name);
    runStep('verify');
    await verifyBackupContent(fs, name, contents);

    runStep('delete-previous');
    if (fs.exists(previous)) fs.delete(previous);
  } catch (error) {
    await recover(fs, { name, previous, temporary }, contents);
    throw error;
  }
}

interface RecoveryState {
  name: string;
  previous: string;
  temporary: string;
}

/** Restore a known-good sibling; only reclaim temps once a valid live copy exists. */
async function recover(
  fs: RotationFileSystem,
  { name, previous, temporary }: RecoveryState,
  expected: string,
): Promise<void> {
  try {
    if (fs.exists(previous) && !(await holdsContent(fs, name, expected))) {
      // A short rotation copy must not overwrite the still-complete live file.
      if (!(await liveIsUsable(fs, name))) await restorePrevious(fs, name, previous);
    }
    if ((await liveIsUsable(fs, name)) && fs.exists(temporary)) fs.delete(temporary);
  } catch {
    // Keep all uncertain artifacts. The sweep/report path can retry next access.
  }
}

/** Exact byte identity is needed in addition to format integrity during a copy. */
async function holdsContent(
  fs: RotationFileSystem,
  name: string,
  expected: string,
): Promise<boolean> {
  if (!fs.exists(name)) return false;
  try {
    return (await fs.read(name)) === expected;
  } catch {
    return false;
  }
}

async function verifyBackupContent(
  fs: RotationFileSystem,
  name: string,
  expected: string,
): Promise<void> {
  const written = await fs.read(name);
  if (written !== expected) {
    throw new Error(`Backup replacement of "${name}" did not produce the expected content ` +
      `(read ${written.length} chars, expected ${expected.length})`);
  }
  parseAndValidateBackup(written);
}

/** Positive validation, never a presence/nonempty heuristic. Unknown means retain. */
async function liveIsUsable(fs: RotationFileSystem, name: string): Promise<boolean> {
  if (!fs.exists(name)) return false;
  // Propagate read errors. An unreadable file isn't proof that it is corrupt;
  // the caller must retain both copies rather than writing over either one.
  const text = await fs.read(name);
  try {
    parseAndValidateBackup(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copy a validated sibling while retaining the recovery source. A failed/short
 * write or failed readback must leave `.prev` available for another restart.
 */
async function restorePrevious(
  fs: RotationFileSystem,
  name: string,
  previous: string,
): Promise<boolean> {
  try {
    const original = await fs.read(previous);
    parseAndValidateBackup(original);
    fs.write(name, original);
    await verifyBackupContent(fs, name, original);
    fs.delete(previous);
    return true;
  } catch {
    return false;
  }
}

/**
 * Repair rotation siblings, then reclaim writer temps only beside a validated
 * live backup. Returns every recognized artifact that could not be reclaimed;
 * the transport also lists hidden files so uncertain copies remain discoverable.
 */
export async function sweepRotationLeftovers(fs: RotationFileSystem): Promise<string[]> {
  const unreclaimed: string[] = [];
  for (const fileName of [...fs.listNames()]) {
    const owner = rotationArtifactOwner(fileName, '.prev');
    if (owner === null) continue;
    try {
      if (await liveIsUsable(fs, owner)) {
        fs.delete(fileName);
        continue;
      }
      if (await restorePrevious(fs, owner, fileName)) continue;
      unreclaimed.push(fileName);
    } catch {
      unreclaimed.push(fileName);
    }
  }
  // A restored sibling can now justify removal of its owner's abandoned temp.
  for (const fileName of [...fs.listNames()]) {
    const owner = rotationArtifactOwner(fileName, '.pending');
    if (owner === null) continue;
    try {
      if (await liveIsUsable(fs, owner)) {
        fs.delete(fileName);
      } else {
        unreclaimed.push(fileName);
      }
    } catch {
      unreclaimed.push(fileName);
    }
  }
  return unreclaimed;
}
