/**
 * Backup transport abstraction.
 *
 * The serialization/import engine is backend-agnostic and produces/consumes a
 * plain string. How that string reaches disk, the cloud-share sheet, or a file
 * picker is deliberately OUT of scope for this branch: native file-picker /
 * sharing dependencies are a shared convergence surface (package manifest) that
 * this wave must not touch. We define a clean `BackupTransport` seam and ship
 * an in-memory implementation for production wiring + tests.
 *
 * PRODUCTION INTEGRATION (owner: merge session) — to make export/import reach
 * the filesystem on device, implement `BackupTransport` with:
 *   - `writeBackup`  -> expo-file-system write to the app's document/backup dir
 *                       (or expo-sharing / DocumentPicker for user-chosen files)
 *   - `readBackup`   -> expo-file-system read, or DocumentPicker.getDocumentAsync
 *   - `listBackups`  -> expo-file-system readdir of the backup dir
 *   - `deleteBackup` -> expo-file-system delete
 * No new npm dependency is required if `expo-file-system`/`expo-sharing`/
 * `expo-document-picker` are already in the Expo SDK; otherwise add them via a
 * dedicated manifest commit (see handoff).
 */

/**
 * Raised when `writeBackup` is asked to save a name that already exists
 * without an explicit replace intent.
 *
 * A distinct error type (not a generic `Error`) is what lets the Data
 * Management screen offer "Replace <name>" as a second, deliberate action
 * while every other caller keeps failing closed.
 *
 * The colliding filename is exposed as `backupName`, NOT as `name`: `name` on
 * an `Error` is the error type by convention, and shadowing it with data
 * makes the error misreport itself in logs and break `err.name === 'Error'`
 * checks in generic handlers.
 */
export class BackupNameCollisionError extends Error {
  constructor(readonly backupName: string) {
    super(`A backup named "${backupName}" already exists.`);
    this.name = 'BackupNameCollisionError';
  }
}

export interface BackupTransport {
  /**
   * Persist backup text under `name` (caller-chosen, e.g. generated filename).
   *
   * WP-03 / PR-04: a name that already exists is REFUSED unless the caller
   * passes `options.overwrite === true`. Previously any caller-supplied name was
   * written unconditionally, so a typed name silently replaced the user's
   * earlier backup. The check runs inside the transport's serialized operation
   * against actual directory state, never against a UI inventory snapshot that
   * may be stale by the time the write runs.
   */
  writeBackup(name: string, contents: string, options?: WriteBackupOptions): Promise<void>;
  /** Read previously-written backup text by `name`. */
  readBackup(name: string): Promise<string>;
  /** List available backup names (newest-first ordering is up to the impl). */
  listBackups(): Promise<string[]>;
  /** Remove a backup by `name`. No-op if it does not exist. */
  deleteBackup(name: string): Promise<void>;
  /** Hidden legacy backups and unresolved files owned by the rotation writer. */
  listStrandedArtifacts?(): Promise<string[]>;
  /** Load a hidden file for normal import validation, without consuming it. */
  readStrandedArtifact?(name: string): Promise<string>;
  /**
   * Delete a stranded artifact by its raw on-disk name.
   *
   * Separate from `deleteBackup` because that one validates names against the
   * listing rule — which is exactly the rule that HIDES a stranded artifact,
   * so routing deletion through it would make the artifact undeletable.
   */
  deleteStrandedArtifact?(name: string): Promise<void>;
}

/** Explicit intent for a write that targets an existing backup name. */
export interface WriteBackupOptions {
  /**
   * Replace an existing backup with the same name. Defaults to `false`: the
   * transport refuses the write and throws `BackupNameCollisionError` instead
   * of destroying the bytes already stored under that name.
   */
  overwrite?: boolean;
}

/** In-memory transport — used by tests and as a placeholder default in the UI. */
export function createMemoryTransport(): BackupTransport {
  const store = new Map<string, string>();
  return {
    async writeBackup(name, contents, options) {
      if (store.has(name) && options?.overwrite !== true) {
        throw new BackupNameCollisionError(name);
      }
      store.set(name, contents);
    },
    async readBackup(name) {
      const found = store.get(name);
      if (found === undefined) {
        throw new Error(`No backup named "${name}" in memory transport`);
      }
      return found;
    },
    async listBackups() {
      return [...store.keys()];
    },
    async deleteBackup(name) {
      store.delete(name);
    },
  };
}

/**
 * Build a stable, human-readable backup filename (local timezone date + time).
 *
 * Collision resistance beyond one-second resolution, without changing the
 * normal single-export name:
 *   - repeated calls within the same clock second (before the transport
 *     inventory refreshes) advance a monotonic suffix: `-2`, `-3`, ...;
 *   - names supplied in `existingNames` (the saved-backup inventory) are
 *     skipped, covering collisions with files from earlier sessions.
 * The first call for a given second stays exactly
 * `brain-training-backup_YYYY-MM-DD_HH-MM-SS.json`.
 */
export function defaultBackupName(
  now: Date = new Date(),
  existingNames: Iterable<string> = [],
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const base = `brain-training-backup_${stamp}.json`;

  const taken = new Set(existingNames);
  // Monotonic only within the same second: a new stamp starts fresh at `-1`
  // (the base name), so ordinary spaced-out exports keep the plain name.
  let index = lastDefaultNameBase === base ? lastDefaultNameIndex + 1 : 1;
  let candidate = collisionSuffix(base, index);
  while (taken.has(candidate)) {
    index += 1;
    candidate = collisionSuffix(base, index);
  }
  lastDefaultNameBase = base;
  lastDefaultNameIndex = index;
  return candidate;
}

/** Last generated base name + suffix index (per process, not persisted). */
let lastDefaultNameBase: string | null = null;
let lastDefaultNameIndex = 0;

/** `-2`, `-3`, ... before the extension; index <= 1 is the unadorned name. */
function collisionSuffix(base: string, index: number): string {
  return index <= 1 ? base : base.replace(/\.json$/, `-${index}.json`);
}
