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

/**
 * Migration runner driven by `PRAGMA user_version`.
 *
 * Each pending migration is applied inside its own transaction together with
 * the `user_version` bump: a failure rolls the DDL back and leaves the
 * database at the previous version (and still usable). Re-running against an
 * already-migrated database is a no-op.
 */

/** Current schema version recorded in the database, 0 for a fresh database. */
export async function getSchemaVersion(adapter: SQLiteAdapter): Promise<number> {
  const row = await adapter.get<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

/** Rows this repair normalized, for sanitized diagnostics (never row contents). */
export interface LegacyIntegerStorageReport {
  /** True when the database's recorded version made the repair reachable. */
  applicable: boolean;
  /** Count of rows whose INTEGER-declared columns held a REAL storage class. */
  normalizedRows: number;
}

/**
 * Lexical shape every interpolated column identifier must match before it is
 * placed into a statement. The repair also re-checks membership in
 * `LEGACY_INTEGER_COLUMNS`, so this is a second, independent barrier.
 */
const SAFE_IDENTIFIER = /^[a-z][a-z0-9_]*$/;

/**
 * The three statements the repair issues, built ONCE at module load from the
 * frozen `LEGACY_INTEGER_COLUMNS` constant.
 *
 * SQL identifiers cannot be bound as parameters, so the only sound way to
 * avoid runtime string building is to keep the column list fixed and compile
 * the statements ahead of time. Module load throws if any identifier is not a
 * plain lowercase identifier, so a bad edit fails at import rather than at
 * first use against a user database.
 */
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

/**
 * Normalize the one documented legacy storage shape that strands the v14
 * backfill (WP-02 / PR-03).
 *
 * ## Why this must run before v14
 *
 * v11 added `trg_game_sessions_integer_storage_update`, a `BEFORE UPDATE`
 * trigger that aborts unless every INTEGER-declared column of the NEW row has
 * integer storage. It validates writes, not the rows already on disk, so the
 * REAL rows written before `e8afabfe` survived it untouched.
 *
 * v14 then runs an unconditional
 * `UPDATE game_sessions SET completed_local_date = ... WHERE
 * completed_local_date IS NULL`. SQLite evaluates the BEFORE UPDATE trigger
 * with the untouched NEW row, `typeof(NEW.duration_ms)` is still `'real'`, the
 * trigger raises ABORT, the migration transaction rolls back and the database
 * stays at v13 — readable, but permanently unable to upgrade. A repair
 * appended at v16 could never reach that installation.
 *
 * ## Why no trigger is dropped
 *
 * The repair normalizes in the same statement that satisfies the guard: the
 * `SET` clause rewrites each INTEGER-declared column to an integer storage
 * class, so the trigger sees a compliant NEW row. Dropping the trigger would
 * open a window in which an unrelated write could persist a non-integer value
 * and would leave `ensureSchemaGuards` to recreate it on the next boot.
 *
 * ## What is preserved
 *
 * Only the storage class changes. `FLOOR(x + 0.5)` reproduces the write
 * boundary's `Math.round` for the non-negative values these columns hold
 * (durations, monotonic instants, versions, seeds, XP), so the logical value is
 * the one the fixed writer would have stored. Instants, keys, totals and row
 * identity are untouched, and `completed_at >= started_at` /
 * `duration_ms >= 0` are re-evaluated against the rounded pair by SQLite.
 *
 * Rows whose storage class is already `integer` are not matched by the WHERE
 * clause, so a clean database and a replayed migration are both no-ops.
 */
export async function normalizeLegacyIntegerStorage(
  adapter: SQLiteAdapter,
): Promise<LegacyIntegerStorageReport> {
  const version = await getSchemaVersion(adapter);

  // Fresh and already-upgraded databases cannot hold the legacy shape: the
  // triggers exist from v11 onward and every v14+ row was written under them.
  if (version < 1 || version >= FIRST_BACKFILLING_MIGRATION_VERSION) {
    return { applicable: false, normalizedRows: 0 };
  }

  // A database at v1..v10 predates the storage triggers, so a legacy REAL row
  // is expected there too — but only if the table exists yet.
  const table = await adapter.get<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game_sessions'",
  );
  if (!table) return { applicable: false, normalizedRows: 0 };

  // Prove the frozen column list matches this database's actual shape before
  // issuing the repair. `PRAGMA table_info` is the authority; a mismatch means
  // the schema is not the one this repair was written for.
  const columns = await adapter.all<{ name: string }>('PRAGMA table_info(game_sessions)');
  const present = new Set(columns.map((column) => column.name));
  const missing = LEGACY_INTEGER_COLUMNS.filter((column) => !present.has(column));
  if (missing.length > 0) {
    throw new Error(
      `Cannot normalize legacy game_sessions storage: expected columns missing (${missing.join(', ')}).`,
    );
  }

  // Guard against a shape this repair does not understand: a legacy row may be
  // REAL, but a TEXT value in an INTEGER-declared column is corruption that a
  // numeric cast would silently rewrite as 0. Refuse and let the caller fail
  // explicitly rather than invent data.
  const unexpected = await adapter.get<{ n: number }>(LEGACY_STORAGE_SQL.corruptCount);
  if ((unexpected?.n ?? 0) > 0) {
    throw new Error(
      'Cannot upgrade: game_sessions holds a non-numeric value in an ' +
        'INTEGER-declared column. This is not the documented legacy shape; ' +
        'export a backup and repair the database before retrying.',
    );
  }

  // Atomic with respect to the statement: SQLite applies row-by-row within one
  // statement, and the BEFORE UPDATE trigger sees the already-normalized NEW
  // row. The CHECK constraints are re-evaluated against the rounded pair.
  const result = await adapter.run(LEGACY_STORAGE_SQL.normalize);
  return { applicable: true, normalizedRows: result.changes };
}

export interface RunMigrationsOptions {
  /** Override the migration set (tests use this to inject failures). */
  migrations?: readonly Migration[];
  /** Migrate only up to this version (defaults to SCHEMA_VERSION). */
  targetVersion?: number;
}

export async function runMigrations(
  adapter: SQLiteAdapter,
  options: RunMigrationsOptions = {},
): Promise<void> {
  const migrations = [...(options.migrations ?? MIGRATIONS)];
  const target = options.targetVersion ?? SCHEMA_VERSION;

  // Migrations must be a well-formed ordered sequence: unique versions > 0.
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

  // Task 8.2: Reject if database has newer schema than code supports
  if (current > target) {
    throw new Error(
      `Database schema version ${current} is newer than supported version ${target}. ` +
      `Cannot open database with older code. Please update the application.`
    );
  }

  // A negative user_version cannot be produced by this runner; seeing one means
  // header corruption. Treat the database as unopenable rather than silently
  // replaying the whole migration chain over live data.
  if (!Number.isInteger(current) || current < 0) {
    throw new Error(
      `Database schema version ${current} is corrupt (expected a non-negative integer).`
    );
  }

  const pending = migrations.filter((m) => m.version > current && m.version <= target);

  // 059: the applied range must be gap-free. Without this, a gappy set
  // would silently skip a version while user_version advances past it,
  // leaving the database reporting a version whose objects were never
  // created. Single-migration custom sets (e.g. a lone v6 over a v5
  // database) and partial targets keep working — only versions inside the
  // range this run would apply are required to be contiguous. Fail fast
  // before touching the database.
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
    // WP-02 / PR-03: the v14 backfill's unconditional UPDATE cannot commit
    // against a legacy REAL-storage row, and the abort rolls the whole step
    // back. Repair the storage class immediately before the first backfilling
    // migration would run, so the upgrade is reachable from any earlier
    // version. A no-op on clean and already-upgraded databases.
    if (migration.version === FIRST_BACKFILLING_MIGRATION_VERSION) {
      await normalizeLegacyIntegerStorage(adapter);
    }
    await adapter.transaction(async (txn) => {
      await migration.up(txn);
      // user_version lives in the database header, so the bump is part of the
      // same transaction as the DDL and rolls back with it.
      await txn.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
}

/**
 * Re-create every schema guard (append-only / CHECK / INTEGER-storage
 * trigger) that is currently missing. `IF NOT EXISTS` makes existing guards
 * a cheap no-op, so this is safe on every boot.
 *
 * Older builds dropped guards outside the restore transaction. A process exit
 * between drop and recreation could remove guards without changing the schema
 * version. Keep this startup check to repair such existing databases; current
 * clears commit data and guards together.
 */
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

/** One connection invariant and the value the app requires it to hold. */
export interface ConnectionInvariant {
  name: string;
  apply: string;
  probe: string;
  /** Value the invariant must hold; `null` means "must be a number > 0". */
  equals: number | string | null;
  /**
   * Additional values that are correct for a purely in-memory database, where
   * the setting has no file to apply to. Empty for invariants that behave
   * identically either way.
   */
  inMemoryAccepts: readonly string[];
  describe: (value: unknown) => string;
}

/**
 * The connection-level invariants every backend must satisfy, in apply order
 * (Change 068).
 *
 * These are asserted rather than assumed. The audit found the device running
 * with `busy_timeout = 0` and an implicit rollback journal because no pragma
 * was ever issued for them, and the test backend could not see the difference
 * because it inherits a different driver default. A setting that is applied but
 * never read back is the same defect with an extra line of code, so
 * `initializeConnection` fails startup rather than proceeding on an assumption.
 */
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
    // `null` = "must be a number greater than zero". A timeout of 0 means
    // "fail instantly", which is the device's inherited default and the exact
    // divergence being closed, so a hardcoded expectation would be a weaker
    // check than "the app's stated requirement is in force".
    equals: null,
    inMemoryAccepts: [],
    describe: (v) => String(v),
  },
  {
    name: 'journal_mode',
    apply: SQL.journalModeWal,
    probe: SQL.journalModeProbe,
    equals: REQUIRED_JOURNAL_MODE,
    // A `:memory:` database has no file, so SQLite has nowhere to put a WAL and
    // `memory` is the only value it can possibly report. Treating that as a
    // violation would mean the invariant could not be asserted at all for the
    // entire test suite — the assertion is the point, so the exception is
    // explicit and narrow instead of the check being disabled.
    inMemoryAccepts: ['memory'],
    describe: (v) => String(v),
  },
  {
    name: 'synchronous',
    apply: SQL.synchronousNormal,
    probe: SQL.synchronousProbe,
    // 1 = NORMAL. `FULL` (2) is SQLite's default and forces an fsync on every
    // commit; with WAL already providing crash-atomicity, NORMAL is the
    // standard companion and is asserted rather than assumed. Reported as the
    // integer SQLite's probe returns, so the expectation is the engine's own
    // encoding rather than a name it may not echo back.
    equals: 1,
    inMemoryAccepts: [],
    describe: (v) => String(v),
  },
] as const;

/** One invariant whose effective value did not meet the requirement. */
export interface ConnectionInvariantViolation {
  invariant: string;
  expected: string;
  actual: string;
}

/** Normalize a probed pragma value for comparison and reporting. */
function normalizeInvariantValue(value: unknown): string {
  if (typeof value === 'string') return value.trim().toLowerCase();
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (value === null || value === undefined) return 'null';
  // Drivers disagree on pragma row shape (column name and numeric type), so
  // read the first value in the row: the comparison must depend on the
  // engine's answer, not on which driver produced it.
  if (typeof value === 'object') {
    const first = Object.values(value as Record<string, unknown>)[0];
    return normalizeInvariantValue(first);
  }
  return String(value);
}

/**
 * True when the `main` database has no backing file.
 *
 * `PRAGMA database_list` reports an empty `file` column for a `:memory:`
 * database and a path for a file-backed one. This is the engine's own answer
 * rather than an assumption about how the adapter was constructed, so a future
 * backend that opens a different kind of store is classified correctly.
 */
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

/** Read one invariant's effective value; null when the probe returns no row. */
async function probeInvariant(
  adapter: SQLiteAdapter,
  invariant: ConnectionInvariant,
): Promise<string | null> {
  const row = await adapter.get<Record<string, unknown>>(invariant.probe);
  if (row === null) return null;
  return normalizeInvariantValue(row);
}

/**
 * True when `actual` (already normalized) satisfies `invariant`.
 *
 * `inMemory` widens only the explicitly declared `inMemoryAccepts` values; it
 * never relaxes `foreign_keys` or `busy_timeout`, which the app needs in both
 * modes.
 */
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

/**
 * Connection-level pragmas every database needs before migrations run, plus a
 * read-back assertion (Change 068).
 *
 * Applying a pragma is not evidence that it took effect: an open transaction, a
 * busy database, or a runtime that does not implement the setting can all turn
 * `PRAGMA journal_mode = WAL` into a silently ignored statement. The read-back
 * is what makes the invariant real, and the throw is deliberate — continuing on
 * a connection that silently lost foreign-key enforcement or lock tolerance
 * would trade a loud startup failure for a quiet data-integrity bug later.
 */
export async function initializeConnection(
  adapter: SQLiteAdapter,
  runtime: 'native' | 'expo-web' = 'native',
): Promise<void> {
  const violations: ConnectionInvariantViolation[] = [];
  // Resolved once from the engine itself, before the loop, so a probe failure
  // cannot leave different invariants judged against different notions of what
  // kind of database this is.
  const inMemory = await isInMemoryDatabase(adapter);

  for (const nativeInvariant of CONNECTION_INVARIANTS) {
    // SDK 57's browser OPFS VFS does not provide WAL shared-memory locking.
    // Require a persistent rollback journal at FULL sync only on this backend;
    // the native WAL contract and the Node in-memory test policy are unchanged.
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
    // `journal_mode` answers with the mode the engine actually chose, so the
    // probe — not the statement we sent — is the authoritative read.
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
