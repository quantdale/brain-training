/** Exact-name write refused because an existing backup owns the basename. */
export class BackupNameCollisionError extends Error {
  constructor(readonly backupName: string) {
    super(`A backup named "${backupName}" already exists.`);
    this.name = 'BackupNameCollisionError';
  }
}

export interface BackupTransport {
  /**
   * Persist backup text and return its actual basename. `saveNew` allocates
   * a free sibling inside the write queue. Otherwise a collision is refused
   * unless a low-level caller explicitly requests rotation with `overwrite`.
   */
  writeBackup(name: string, contents: string, options?: WriteBackupOptions): Promise<string>;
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
export type WriteBackupOptions =
  | { overwrite?: boolean; saveNew?: false }
  | { overwrite?: false; saveNew: true };

/** Choose a free sibling without guessing from a potentially stale listing. */
export function allocateBackupName(base: string, exists: (name: string) => boolean): string {
  if (!exists(base)) return base;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const extension = dot > 0 ? base.slice(dot) : '';
  for (let index = 2; ; index += 1) {
    const candidate = `${stem}-${index}${extension}`;
    if (!exists(candidate)) return candidate;
  }
}

/** In-memory implementation for tests; the app uses the serialized file transport. */
export function createMemoryTransport(): BackupTransport {
  const store = new Map<string, string>();
  return {
    async writeBackup(name, contents, options) {
      const target = options?.saveNew ? allocateBackupName(name, store.has.bind(store)) : name;
      if (store.has(target) && options?.overwrite !== true) {
        throw new BackupNameCollisionError(target);
      }
      store.set(target, contents);
      return target;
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
