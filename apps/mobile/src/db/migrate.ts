import type { SQLiteAdapter } from './adapter';
import {
  CANONICAL_TRIGGER_DDL,
  FIRST_BACKFILLING_MIGRATION_VERSION,
  LEGACY_INTEGER_COLUMNS,
  MIGRATIONS,
  REQUIRED_JOURNAL_MODE,
  SCHEMA_VERSION,
  SQL,
  type Migration,
} from './schema';

export async function getSchemaVersion(adapter: SQLiteAdapter): Promise<number> {
  const row = await adapter.get<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

export interface LegacyIntegerStorageReport {
  applicable: boolean;
  normalizedRows: number;
}

const SAFE_IDENTIFIER = /^[a-z][a-z0-9_]*$/;

// INVARIANT: Compile legacy repair SQL once at import from the frozen identifier list so bad edits fail immediately.
const LEGACY_STORAGE_SQL = (() => {
  for (const column of LEGACY_INTEGER_COLUMNS) {
    if (!SAFE_IDENTIFIER.test(column)) {
      throw new Error(`Unsafe column identifier in LEGACY_INTEGER_COLUMNS: ${column}`);
    }
  }
  const realAny = LEGACY_INTEGER_COLUMNS.map((c) => `typeof(${c}) = 'real'`).join(' OR ');
  const notNumeric = LEGACY_INTEGER_COLUMNS.map(
    (c) => `typeof(${c}) NOT IN ('integer', 'real')`,
  ).join(' OR ');
  const normalize = LEGACY_INTEGER_COLUMNS.map(
    (c) => `${c} = CAST(FLOOR(${c} + 0.5) AS INTEGER)`,
  ).join(', ');
  return Object.freeze({
    corruptCount: `SELECT COUNT(*) AS n FROM game_sessions WHERE ${notNumeric}`,
    normalize: `UPDATE game_sessions SET ${normalize} WHERE ${realAny}`,
  });
})();

// INVARIANT: Normalize pre-v11 REAL values to INTEGER before v14 backfill without dropping triggers so the
// v11 BEFORE UPDATE guard never aborts upgrades.
export async function normalizeLegacyIntegerStorage(
  adapter: SQLiteAdapter,
): Promise<LegacyIntegerStorageReport> {
  const version = await getSchemaVersion(adapter);

  if (version < 1 || version >= FIRST_BACKFILLING_MIGRATION_VERSION) {
    return { applicable: false, normalizedRows: 0 };
  }

  const table = await adapter.get<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game_sessions'",
  );
  if (!table) return { applicable: false, normalizedRows: 0 };

  const columns = await adapter.all<{ name: string }>('PRAGMA table_info(game_sessions)');
  const present = new Set(columns.map((column) => column.name));
  const missing = LEGACY_INTEGER_COLUMNS.filter((column) => !present.has(column));
  if (missing.length > 0) {
    throw new Error(
      `Cannot normalize legacy game_sessions storage: expected columns missing (${missing.join(', ')}).`,
    );
  }

  const unexpected = await adapter.get<{ n: number }>(LEGACY_STORAGE_SQL.corruptCount);
  if ((unexpected?.n ?? 0) > 0) {
    throw new Error(
      'Cannot upgrade: game_sessions holds a non-numeric value in an ' +
        'INTEGER-declared column. This is not the documented legacy shape; ' +
        'export a backup and repair the database before retrying.',
    );
  }

  const result = await adapter.run(LEGACY_STORAGE_SQL.normalize);
  return { applicable: true, normalizedRows: result.changes };
}

export interface RunMigrationsOptions {
  migrations?: readonly Migration[];
  targetVersion?: number;
}

export async function runMigrations(
  adapter: SQLiteAdapter,
  options: RunMigrationsOptions = {},
): Promise<void> {
  const migrations = [...(options.migrations ?? MIGRATIONS)];
  const target = options.targetVersion ?? SCHEMA_VERSION;

  migrations.sort((a, b) => a.version - b.version);
  for (let i = 0; i < migrations.length; i++) {
    if (migrations[i].version <= 0) {
      throw new Error(`Migration version must be > 0 (got ${migrations[i].version})`);
    }
    if (i > 0 && migrations[i].version === migrations[i - 1].version) {
      throw new Error(`Duplicate migration version ${migrations[i].version}`);
    }
  }
  const current = await getSchemaVersion(adapter);

  if (current > target) {
    throw new Error(
      `Database schema version ${current} is newer than supported version ${target}. ` +
      `Cannot open database with older code. Please update the application.`
    );
  }

  if (!Number.isInteger(current) || current < 0) {
    throw new Error(
      `Database schema version ${current} is corrupt (expected a non-negative integer).`
    );
  }

  const pending = migrations.filter((m) => m.version > current && m.version <= target);

  if (pending.length > 0) {
    const applied = new Set(pending.map((m) => m.version));
    const maxApplied = Math.max(...applied);
    for (let v = current + 1; v <= maxApplied; v++) {
      if (!applied.has(v)) {
        throw new Error(
          `Migration set gap: missing version ${v} inside the applied range ` +
            `(${current + 1}..${maxApplied}). Versions applied by one run must be contiguous.`,
        );
      }
    }
  }

  for (const migration of pending) {
    if (migration.version === FIRST_BACKFILLING_MIGRATION_VERSION) {
      await normalizeLegacyIntegerStorage(adapter);
    }
    await adapter.transaction(async (txn) => {
      await migration.up(txn);
      await txn.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
}

export async function ensureSchemaGuards(adapter: SQLiteAdapter): Promise<void> {
  const present = await adapter.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'trigger'",
  );
  const existing = new Set(present.map((r) => r.name));
  for (const ddl of CANONICAL_TRIGGER_DDL) {
    const name = /IF NOT EXISTS (\w+)/.exec(ddl)?.[1];
    if (name && !existing.has(name)) {
      await adapter.exec(ddl);
    }
  }
}

export interface ConnectionInvariant {
  name: string;
  apply: string;
  probe: string;
  equals: number | string | null;
  inMemoryAccepts: readonly string[];
  describe: (value: unknown) => string;
}

export const CONNECTION_INVARIANTS: readonly ConnectionInvariant[] = [
  {
    name: 'foreign_keys',
    apply: SQL.foreignKeysOn,
    probe: SQL.foreignKeysProbe,
    equals: 1,
    inMemoryAccepts: [],
    describe: (v) => String(v),
  },
  {
    name: 'busy_timeout',
    apply: SQL.busyTimeout,
    probe: SQL.busyTimeoutProbe,
    equals: null,
    inMemoryAccepts: [],
    describe: (v) => String(v),
  },
  {
    name: 'journal_mode',
    apply: SQL.journalModeWal,
    probe: SQL.journalModeProbe,
    equals: REQUIRED_JOURNAL_MODE,
    inMemoryAccepts: ['memory'],
    describe: (v) => String(v),
  },
  {
    name: 'synchronous',
    apply: SQL.synchronousNormal,
    probe: SQL.synchronousProbe,
    equals: 1,
    inMemoryAccepts: [],
    describe: (v) => String(v),
  },
] as const;

export interface ConnectionInvariantViolation {
  invariant: string;
  expected: string;
  actual: string;
}

function normalizeInvariantValue(value: unknown): string {
  if (typeof value === 'string') return value.trim().toLowerCase();
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'object') {
    const first = Object.values(value as Record<string, unknown>)[0];
    return normalizeInvariantValue(first);
  }
  return String(value);
}

export async function isInMemoryDatabase(adapter: SQLiteAdapter): Promise<boolean> {
  const rows = await adapter.all<{ name: string; file: string | null }>('PRAGMA database_list');
  const main = rows.find((r) => r.name === 'main') ?? rows[0];
  if (!main) return false;
  return main.file === null || main.file === undefined || main.file === '';
}

function browserConnectionInvariant(invariant: ConnectionInvariant): ConnectionInvariant {
  if (invariant.name === 'journal_mode') {
    return { ...invariant, apply: 'PRAGMA journal_mode = DELETE', equals: 'delete', inMemoryAccepts: [] };
  }
  if (invariant.name === 'synchronous') {
    return { ...invariant, apply: 'PRAGMA synchronous = FULL', equals: 2 };
  }
  return invariant;
}

async function probeInvariant(
  adapter: SQLiteAdapter,
  invariant: ConnectionInvariant,
): Promise<string | null> {
  const row = await adapter.get<Record<string, unknown>>(invariant.probe);
  if (row === null) return null;
  return normalizeInvariantValue(row);
}

export function invariantSatisfied(
  invariant: ConnectionInvariant,
  actual: string,
  inMemory = false,
): boolean {
  if (invariant.equals === null) {
    const numeric = Number(actual);
    return Number.isFinite(numeric) && numeric > 0;
  }
  if (inMemory && invariant.inMemoryAccepts.includes(actual)) return true;
  return actual === normalizeInvariantValue(invariant.equals);
}

export async function initializeConnection(
  adapter: SQLiteAdapter,
  runtime: 'native' | 'expo-web' = 'native',
): Promise<void> {
  const violations: ConnectionInvariantViolation[] = [];
  const inMemory = await isInMemoryDatabase(adapter);

  for (const nativeInvariant of CONNECTION_INVARIANTS) {
    const invariant = runtime === 'expo-web'
      ? browserConnectionInvariant(nativeInvariant)
      : nativeInvariant;
    try {
      await adapter.exec(invariant.apply);
    } catch (error) {
      violations.push({
        invariant: invariant.name,
        expected: `the statement to apply (${invariant.apply})`,
        actual: `it threw: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }
    const actual = await probeInvariant(adapter, invariant);
    if (actual === null) {
      violations.push({
        invariant: invariant.name,
        expected: 'a probeable effective value',
        actual: 'the probe returned no row',
      });
      continue;
    }
    if (!invariantSatisfied(invariant, actual, inMemory)) {
      violations.push({
        invariant: invariant.name,
        expected:
          invariant.equals === null
            ? 'a value greater than zero'
            : normalizeInvariantValue(invariant.equals),
        actual: invariant.describe(actual),
      });
    }
  }

  if (violations.length > 0) {
    const details = violations
      .map((v) => `  - ${v.invariant}: expected ${v.expected}, got ${v.actual}`)
      .join('\n');
    throw new Error(
      'Database connection invariants not satisfied. The app relies on these ' +
        'connection-level settings, so it refuses to start rather than run on an ' +
        `unverified connection:\n${details}`,
    );
  }
}
