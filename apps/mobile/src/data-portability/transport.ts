export class BackupNameCollisionError extends Error {
  constructor(readonly backupName: string) {
    super(`A backup named "${backupName}" already exists.`);
    this.name = 'BackupNameCollisionError';
  }
}

export interface BackupTransport {
  writeBackup(name: string, contents: string, options?: WriteBackupOptions): Promise<string>;
  readBackup(name: string): Promise<string>;
  listBackups(): Promise<string[]>;
  deleteBackup(name: string): Promise<void>;
  listStrandedArtifacts?(): Promise<string[]>;
  readStrandedArtifact?(name: string): Promise<string>;
  deleteStrandedArtifact?(name: string): Promise<void>;
}

export type WriteBackupOptions =
  | { overwrite?: boolean; saveNew?: false }
  | { overwrite?: false; saveNew: true };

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

let lastDefaultNameBase: string | null = null;
let lastDefaultNameIndex = 0;

function collisionSuffix(base: string, index: number): string {
  return index <= 1 ? base : base.replace(/\.json$/, `-${index}.json`);
}
