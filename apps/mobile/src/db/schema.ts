/**
 * Versioned schema + migration definitions.
 *
 * Version tracking uses `PRAGMA user_version`; each migration runs in its own
 * transaction together with the `user_version` bump, so a failed migration
 * leaves the database untouched at the previous version. All SQL stays in the
 * common dialect shared by expo-sqlite and better-sqlite3.
 */

import type { SQLiteAdapter } from "./adapter";

export const SCHEMA_VERSION = 16;

/**
 * Ordered `user_version` of the migration that first backfills
 * `game_sessions.completed_local_date`.
 *
 * Any database whose recorded version is below this value can still hold the
 * legacy REAL-storage shape described in `normalizeLegacyIntegerStorage`, and
 * that shape makes the backfill's `UPDATE` abort. The repair therefore has to
 * run before the runner reaches this version, not after it — a new migration
 * appended at v16 could never reach an installation that fails at v14.
 */
export const FIRST_BACKFILLING_MIGRATION_VERSION = 14;

/**
 * INTEGER-declared `game_sessions` columns that historical writers could store
 * with a REAL storage class.
 *
 * `e8afabfe` ("coerce INTEGER-declared session columns at the persistence
 * boundary") rounded these at the write boundary. Before that commit the SDK
 * monotonic clock is fractional-millisecond, so `duration_ms` (and, on the
 * same code path, the other listed columns) reached SQLite as REAL and were
 * stored losslessly in the INTEGER-affinity columns. v11 added the storage
 * triggers that prevent this going forward, but it deliberately left existing
 * rows untouched, so a database frozen at v11..v13 can still carry them.
 */
export const LEGACY_INTEGER_COLUMNS = [
  'game_version',
  'generator_version',
  'scoring_version',
  'seed',
  'xp',
  'started_at',
  'completed_at',
  'duration_ms',
] as const;

/**
 * Connection-level invariant: how long a statement waits for a lock held by
 * another connection before failing.
 *
 * 068 — `expo-sqlite` opens with `busy_timeout = 0` (fail instantly) and
 * `better-sqlite3` with 5000 ms. The application depends on *not* failing
 * instantly, and the test backend could not have detected the difference, so
 * both backends are set to this value explicitly and the effective value is
 * read back at startup. The in-app per-connection operation queue already
 * serializes this app's own writers, so this is defense against an EXTERNAL
 * writer rather than a load-bearing mechanism — which is why a modest value is
 * correct and a long one would only hide real contention.
 */
export const REQUIRED_BUSY_TIMEOUT_MS = 5000;

/** Connection-level invariant: journal mode, applied and asserted on open. */
export const REQUIRED_JOURNAL_MODE = 'wal';

/**
 * Connection-level invariant: `synchronous` mode, applied and asserted on open.
 * `1` is SQLite's `NORMAL`.
 */
export const REQUIRED_SYNCHRONOUS = 1;

/** A single ordered schema migration. `version` must be unique and > 0. */
export interface Migration {
  version: number;
  /**
   * Apply the migration. `txn` is the transaction connection: it exposes
   * `exec` for DDL plus `get`/`all`/`run` so a migration can inspect schema
   * state (e.g. add a column only when it is missing) and stay replay-safe.
   */
  up: (txn: SQLiteAdapter) => Promise<void>;
}

/** SQL statement chunks shared by migrations and the runner. */
export const SQL = {
  /**
   * Enforce foreign keys on every connection (SQLite defaults them off).
   *
   * 068 — the four settings below are no longer best effort. They are the
   * connection-level invariants the persistence layer actually depends on, and
   * `initializeConnection` reads each one back and fails startup if it did not
   * take effect. Declaring a pragma without asserting it is precisely how the
   * device ended up running with `busy_timeout = 0` and a journal mode nothing
   * in the repository had ever checked.
   */
  foreignKeysOn: "PRAGMA foreign_keys = ON",

  /**
   * Wait instead of failing instantly when another connection holds a lock.
   * Set identically on both backends so the EFFECTIVE value is comparable
   * rather than inherited from two different driver defaults.
   */
  busyTimeout: `PRAGMA busy_timeout = ${REQUIRED_BUSY_TIMEOUT_MS}`,

  /**
   * Explicit journal mode.
   *
   * MEASURED 2026-09-30: the rollback journal (`delete`) was SQLite's default on
   * BOTH backends, so WAL is a NEW decision this makes explicit — not a
   * convergence with something a driver already did. It is chosen because this
   * app's writes are short, single-connection transactions over a local file
   * with no concurrent reader process, where WAL removes the whole-file
   * rollback-journal write from every commit and that write dominates per-commit
   * I/O.
   *
   * FILE-FORMAT CONSEQUENCE: WAL is a persistent property of the database file
   * and creates `-wal` / `-shm` sidecars (measured: the `-wal` file appears on
   * the first write and is checkpointed away on close). A reader that cannot
   * create those sidecars sees an unreadable database. Consequences recorded
   * here so the next reader of this file is not surprised:
   * - the backup path exports through the logical backup API rather than
   *   copying the file, so the exported envelope is unaffected;
   * - the on-device SQLite audit in the certification ledger must expect the
   *   sidecars, and a "just the .db file" copy of a live database is invalid.
   */
  journalModeWal: 'PRAGMA journal_mode = WAL',

  /**
   * `NORMAL` (rather than SQLite's `FULL` default) is the standard companion
   * to WAL: WAL already makes commits atomic and durable against process
   * crash, and `NORMAL` only relaxes durability against an OS/power failure.
   * The app is a local, single-device, offline-first product, so trading
   * power-loss durability for commit latency is the right trade — and it is
   * asserted rather than assumed, so a runtime that refuses it is caught.
   */
  synchronousNormal: `PRAGMA synchronous = ${REQUIRED_SYNCHRONOUS}`,

  /** Probes used to read the effective values back after initialization. */
  foreignKeysProbe: 'PRAGMA foreign_keys',
  busyTimeoutProbe: 'PRAGMA busy_timeout',
  journalModeProbe: 'PRAGMA journal_mode',
  synchronousProbe: 'PRAGMA synchronous',

  /**
   * Singleton local profile (constitution §6: "One persistent local profile
   * per device"). `settings_json` is an opaque JSON object; `created_at` /
   * `updated_at` are Unix epoch milliseconds.
   */
  createProfile: `
    CREATE TABLE IF NOT EXISTS profile (
      id            TEXT    PRIMARY KEY,
      display_name  TEXT    NOT NULL DEFAULT '',
      settings_json TEXT    NOT NULL DEFAULT '{}',
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL
    );
  `,

  /**
   * Completed game sessions (constitution §9: "Completed sessions persist
   * atomically"). `difficulty_json` / `raw_result_json` are opaque JSON
   * payloads owned by the game; seeds and versions are integers for exact
   * replay. Timestamps are Unix epoch milliseconds.
   */
  createGameSessions: `
    CREATE TABLE IF NOT EXISTS game_sessions (
      id                 TEXT    PRIMARY KEY,
      game_id            TEXT    NOT NULL,
      game_version       INTEGER NOT NULL,
      generator_version  INTEGER NOT NULL,
      scoring_version    INTEGER NOT NULL,
      seed               INTEGER NOT NULL,
      difficulty_json    TEXT    NOT NULL,
      raw_result_json    TEXT    NOT NULL,
      normalized_result  REAL    NOT NULL,
      xp                 INTEGER NOT NULL,
      started_at         INTEGER NOT NULL,
      completed_at       INTEGER NOT NULL,
      duration_ms        INTEGER NOT NULL,
      CHECK (completed_at >= started_at),
      CHECK (duration_ms >= 0)
    );
    CREATE INDEX IF NOT EXISTS idx_game_sessions_game_id
      ON game_sessions (game_id, completed_at);
  `,

  /**
   * Append-only currency ledger (constitution §17: "Currency uses an
   * append-only transaction ledger, not only a mutable balance"). `id` uses
   * AUTOINCREMENT so ids are strictly monotonic and never reused; triggers
   * below reject UPDATE/DELETE outright.
   */
  createCurrencyLedger: `
    CREATE TABLE IF NOT EXISTS currency_ledger (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      amount     INTEGER NOT NULL,
      reason     TEXT    NOT NULL,
      session_id TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES game_sessions (id)
    );
    CREATE INDEX IF NOT EXISTS idx_currency_ledger_created_at
      ON currency_ledger (created_at);

    CREATE TRIGGER IF NOT EXISTS trg_currency_ledger_no_update
    BEFORE UPDATE ON currency_ledger
    BEGIN
      SELECT RAISE(ABORT, 'currency_ledger is append-only: UPDATE forbidden');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_currency_ledger_no_delete
    BEFORE DELETE ON currency_ledger
    BEGIN
      SELECT RAISE(ABORT, 'currency_ledger is append-only: DELETE forbidden');
    END;
  `,

  /** Balance derivation view: single aggregate over the whole ledger. */
  createCurrencyBalanceView: `
    CREATE VIEW IF NOT EXISTS currency_balance AS
      SELECT COALESCE(SUM(amount), 0) AS balance FROM currency_ledger;
  `,

  /**
   * Current rating per cognitive domain (constitution §15: separate domain
   * ratings + overall composite; §15 "Inactivity should not directly decay
   * ratings; instead reduce confidence/mark stale" — staleness is computed on
   * read from `updated_at`, never decayed here). `sessions` counts how many
   * completed sessions contributed, so consumers can weight confidence.
   */
  createDomainRatings: `
    CREATE TABLE IF NOT EXISTS domain_ratings (
      domain     TEXT    PRIMARY KEY,
      rating     INTEGER NOT NULL,
      sessions   INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `,

  /**
   * Append-only per-session rating movement (constitution §15: ratings move
   * gradually; history keeps the evidence chain). Every completed session
   * that moved a domain appends one row; triggers reject UPDATE/DELETE.
   */
  createRatingHistory: `
    CREATE TABLE IF NOT EXISTS rating_history (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id   TEXT    NOT NULL,
      domain       TEXT    NOT NULL,
      delta        INTEGER NOT NULL,
      rating_after INTEGER NOT NULL,
      created_at   INTEGER NOT NULL,
      FOREIGN KEY (session_id) REFERENCES game_sessions (id)
    );
    CREATE INDEX IF NOT EXISTS idx_rating_history_domain
      ON rating_history (domain, created_at);
    CREATE INDEX IF NOT EXISTS idx_rating_history_session
      ON rating_history (session_id);

    CREATE TRIGGER IF NOT EXISTS trg_rating_history_no_update
    BEFORE UPDATE ON rating_history
    BEGIN
      SELECT RAISE(ABORT, 'rating_history is append-only: UPDATE forbidden');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_rating_history_no_delete
    BEFORE DELETE ON rating_history
    BEGIN
      SELECT RAISE(ABORT, 'rating_history is append-only: DELETE forbidden');
    END;
  `,

  /** User favorites (constitution §21: support favorites in discovery). */
  createGameFavorites: `
    CREATE TABLE IF NOT EXISTS game_favorites (
      game_id    TEXT    PRIMARY KEY,
      created_at INTEGER NOT NULL
    );
  `,

  /**
   * XP earned outside sessions (constitution §17: one global level driven by
   * XP; quests/achievements award XP). Append-only like the currency ledger —
   * rewards are never mutated or deleted once granted.
   */
  createXpAwards: `
    CREATE TABLE IF NOT EXISTS xp_awards (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      amount     INTEGER NOT NULL CHECK (amount > 0),
      reason     TEXT    NOT NULL,
      source     TEXT    NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_xp_awards_created_at
      ON xp_awards (created_at);

    CREATE TRIGGER IF NOT EXISTS trg_xp_awards_no_update
    BEFORE UPDATE ON xp_awards
    BEGIN
      SELECT RAISE(ABORT, 'xp_awards is append-only: UPDATE forbidden');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_xp_awards_no_delete
    BEFORE DELETE ON xp_awards
    BEGIN
      SELECT RAISE(ABORT, 'xp_awards is append-only: DELETE forbidden');
    END;
  `,

  /**
   * Quest definitions (constitution §18: daily/weekly quests). Seeded by the
   * app from a versioned definition module (`src/quests/definitions.ts`);
   * `criteria_json` is an opaque versioned criteria document owned by the
   * quest engine.
   */
  createQuests: `
    CREATE TABLE IF NOT EXISTS quests (
      id              TEXT    PRIMARY KEY,
      kind            TEXT    NOT NULL CHECK (kind IN ('daily', 'weekly', 'longterm')),
      title           TEXT    NOT NULL,
      description     TEXT    NOT NULL,
      criteria_json   TEXT    NOT NULL,
      reward_xp       INTEGER NOT NULL CHECK (reward_xp >= 0),
      reward_currency INTEGER NOT NULL CHECK (reward_currency >= 0),
      version         INTEGER NOT NULL
    );
  `,

  /**
   * Quest progress per period (daily -> local date, weekly -> ISO week key).
   * `progress` is the raw criteria count (0..target); `completed_at` is set
   * when the target is reached; `claimed_at` marks the reward as claimed.
   */
  createQuestProgress: `
    CREATE TABLE IF NOT EXISTS quest_progress (
      quest_id     TEXT    NOT NULL,
      period       TEXT    NOT NULL,
      progress     REAL    NOT NULL DEFAULT 0,
      completed_at INTEGER,
      claimed_at   INTEGER,
      PRIMARY KEY (quest_id, period),
      FOREIGN KEY (quest_id) REFERENCES quests (id)
    );
  `,

  /** Long-term achievement definitions (constitution §18). */
  createAchievements: `
    CREATE TABLE IF NOT EXISTS achievements (
      id              TEXT    PRIMARY KEY,
      title           TEXT    NOT NULL,
      description     TEXT    NOT NULL,
      criteria_json   TEXT    NOT NULL,
      reward_xp       INTEGER NOT NULL CHECK (reward_xp >= 0),
      reward_currency INTEGER NOT NULL CHECK (reward_currency >= 0),
      version         INTEGER NOT NULL
    );
  `,

  /** Unlocked achievements (once per achievement; claimed_at marks reward). */
  createAchievementUnlocks: `
    CREATE TABLE IF NOT EXISTS achievement_unlocks (
      achievement_id TEXT    PRIMARY KEY,
      unlocked_at    INTEGER NOT NULL,
      claimed_at     INTEGER,
      FOREIGN KEY (achievement_id) REFERENCES achievements (id)
    );
  `,

  /** Tutorial completion state keyed by game ID. */
  createTutorialState: `
    CREATE TABLE IF NOT EXISTS tutorial_state (
      game_id        TEXT    PRIMARY KEY,
      completed      INTEGER NOT NULL DEFAULT 0,
      replay_requested INTEGER NOT NULL DEFAULT 0,
      version        TEXT,
      updated_at     INTEGER NOT NULL
    );
  `,

  /**
   * Persistent daily workout instance (constitution §14; 006R task 6.1). One
   * row per local calendar date. `game_ids_json` is the ordered four-game
   * selection; `current_index` is the next game to play (resume point);
   * `status` is 'active' until the fourth game is durably completed;
   * `reroll_attempt` counts rerolls applied today (0 = base, persisted for
   * 006R task 6.5); `seed_version` records the selector/profile version for
   * provenance. Existing completed positions are immutable across rerolls
   * (006R task 6.6).
   */
  createWorkoutInstances: `
    CREATE TABLE IF NOT EXISTS workout_instances (
      date           TEXT    PRIMARY KEY,
      game_ids_json  TEXT    NOT NULL,
      status         TEXT    NOT NULL DEFAULT 'active',
      current_index  INTEGER NOT NULL DEFAULT 0,
      reroll_attempt INTEGER NOT NULL DEFAULT 0,
      seed_version   INTEGER NOT NULL DEFAULT 0,
      created_at     INTEGER NOT NULL,
      updated_at     INTEGER NOT NULL
    );
  `,

  /**
   * Performance index for the most common read paths (task G): recent-session
   * lists, per-game history, aggregate `lastCompletedAt`, and the distinct
   * activity-date scan used by streak calculation. All order by / filter on
   * `completed_at`, which had no dedicated index before v8.
   */
  createGameSessionsCompletedAtIndex: `
    CREATE INDEX IF NOT EXISTS idx_game_sessions_completed_at
      ON game_sessions (completed_at);
  `,

  /**
   * Change 081 (PR-09) — SCHEMA CHANGE v16. Expression index on workout
   * provenance instanceKey so `loadPlayedLegs` resolves owning workout sessions
   * in bounded indexed time without a `LIMIT 500` cutoff on deep histories.
   * Guarded with `json_valid(raw_result_json)` so corrupt legacy blobs never
   * abort `INSERT`/`UPDATE` or v16 migration index builds with `malformed JSON`.
   */
  createGameSessionsWorkoutInstanceIndex: `
    CREATE INDEX IF NOT EXISTS idx_game_sessions_workout_instance
      ON game_sessions (
        CASE
          WHEN json_valid(raw_result_json) THEN json_extract(raw_result_json, '$.workoutProvenance.instanceKey')
          ELSE NULL
        END
      )
      WHERE CASE
        WHEN json_valid(raw_result_json) THEN json_extract(raw_result_json, '$.workoutProvenance.instanceKey')
        ELSE NULL
      END IS NOT NULL;
  `,

  /**
   * Campaign 010 (W11) — SCHEMA CHANGE v9, documented per the worker packet's
   * granted exception. Append-only and collision-safe (`IF NOT EXISTS`); no
   * table, column, or row is touched, so existing installs migrate forward
   * with zero data impact and backups stay compatible (backup `schemaVersion`
   * is informational only).
   *
   * Why: the new windowed rating-history read (`RatingRepository
   * .getHistoryWindowed`) orders by `created_at` when no domain filter is
   * present. Before this index that ordering was a full scan + sort of the
   * append-only history — the same gap v8 closed for `game_sessions
   * .completed_at`. Domain-scoped windowed reads were already covered by
   * `idx_rating_history_domain (domain, created_at)`.
   */
  createRatingHistoryCreatedAtIndex: `
    CREATE INDEX IF NOT EXISTS idx_rating_history_created_at
      ON rating_history (created_at);
  `,

  /**
   * One rating movement per `(session_id, domain)` is the identity contract
   * used by restore and future sync. A completed session cannot legitimately
   * contribute the same domain twice; without this index a replayed or
   * hand-merged backup could append duplicate evidence forever.
   */
  createRatingHistorySessionDomainIndex: `
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rating_history_session_domain
      ON rating_history (session_id, domain);
  `,

  /** Recreate the delete guard after migration-time duplicate cleanup. */
  createRatingHistoryNoDeleteTrigger: `
    CREATE TRIGGER IF NOT EXISTS trg_rating_history_no_delete
    BEFORE DELETE ON rating_history
    BEGIN
      SELECT RAISE(ABORT, 'rating_history is append-only: DELETE forbidden');
    END;
  `,

  /**
   * Campaign 012/013 — SCHEMA CHANGE v10. Optional Workout V2 metadata
   * (versioned JSON: kind/templateId/length/focus + generation inputs +
   * recorded selection reasons). Additive and nullable; readers/writers
   * already tolerate its absence (legacy installs pre-v10 keep working).
   */
  addWorkoutMetadataColumn: `
    ALTER TABLE workout_instances ADD COLUMN metadata_json TEXT;
  `,

  /**
   * Change 073 (task 3.1) — SCHEMA CHANGE v13. Additive per-leg skip record:
   * the JSON array of leg indices the player deliberately skipped. Nullable
   * and tolerant like v10's `metadata_json`: legacy rows read as "no skipped
   * legs" and every existing row is left unchanged. Skip is a distinct leg
   * outcome from completion — it must never be displayed as "Done" and must
   * never award the leg's completion reward — so it needs its own durable
   * record rather than being inferred from the resume position.
   */
  addWorkoutSkippedIndicesColumn: `
    ALTER TABLE workout_instances ADD COLUMN skipped_indices_json TEXT;
  `,

  /**
   * Backfill a stable idempotency key onto legacy gameplay currency rows that
   * predate v8 (task A/idempotency). Newer rows already carry
   * `gameplay:<sessionId>` from `completeSession`. Two guards keep the
   * backfill conflict-free with the partial unique index on `operation_id`, so
   * the migration can never fail on historical data:
   *
   * 1. `NOT EXISTS` skips any row whose derived key is already committed.
   * 2. Only the EARLIEST legacy row per session is keyed. If historical data
   *    contains several `gameplay` rows for one session (e.g. a merge of two
   *    pre-v6 exports), keying them all would collide on the unique index and
   *    abort this migration — bricking startup for that database. The extra
   *    duplicate rows stay NULL: they remain visible as historical evidence of
   *    the double award instead of blocking the upgrade.
   */
  backfillGameplayOperationIds: `
    UPDATE currency_ledger
    SET operation_id = 'gameplay:' || session_id
    WHERE session_id IS NOT NULL
      AND operation_id IS NULL
      AND reason = 'gameplay'
      AND id = (
        SELECT MIN(first.id) FROM currency_ledger AS first
        WHERE first.session_id = currency_ledger.session_id
          AND first.reason = 'gameplay'
          AND first.operation_id IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM currency_ledger AS other
        WHERE other.operation_id = 'gameplay:' || currency_ledger.session_id
      );
  `,

  /**
   * Recreates the currency-ledger append-only UPDATE guard. Must mirror the
   * definition embedded in `createCurrencyLedger` (v1) exactly. Migration v8
   * needs it because that very trigger rejects the backfill UPDATE below —
   * the drop/backfill/recreate trio runs inside one transaction, so the
   * protection is never absent from a committed state.
   */
  createCurrencyLedgerNoUpdateTrigger: `
    CREATE TRIGGER IF NOT EXISTS trg_currency_ledger_no_update
    BEFORE UPDATE ON currency_ledger
    BEGIN
      SELECT RAISE(ABORT, 'currency_ledger is append-only: UPDATE forbidden');
    END;
  `,

  /** CHECK constraints for data integrity (task 8.1). */
  addCheckConstraints: `
    -- Ensure normalized_result is in [0, 1]
    CREATE TRIGGER IF NOT EXISTS trg_game_sessions_normalized_check
    BEFORE INSERT ON game_sessions
    BEGIN
      SELECT CASE
        WHEN NEW.normalized_result < 0 OR NEW.normalized_result > 1 THEN
          RAISE(ABORT, 'normalized_result must be in [0, 1]')
      END;
    END;

    -- Ensure xp is nonnegative
    CREATE TRIGGER IF NOT EXISTS trg_game_sessions_xp_check
    BEFORE INSERT ON game_sessions
    BEGIN
      SELECT CASE
        WHEN NEW.xp < 0 THEN
          RAISE(ABORT, 'xp must be nonnegative')
      END;
    END;

    -- Ensure rating is nonnegative
    CREATE TRIGGER IF NOT EXISTS trg_domain_ratings_rating_check
    BEFORE INSERT ON domain_ratings
    BEGIN
      SELECT CASE
        WHEN NEW.rating < 0 THEN
          RAISE(ABORT, 'rating must be nonnegative')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_domain_ratings_rating_update_check
    BEFORE UPDATE ON domain_ratings
    BEGIN
      SELECT CASE
        WHEN NEW.rating < 0 THEN
          RAISE(ABORT, 'rating must be nonnegative')
      END;
    END;
  `,

  /** Reject REAL/TEXT values in INTEGER-declared persistence columns. */
  addIntegerStorageChecks: `
    CREATE TRIGGER IF NOT EXISTS trg_game_sessions_integer_storage_insert
    BEFORE INSERT ON game_sessions
    BEGIN
      SELECT CASE
        WHEN typeof(NEW.game_version) <> 'integer'
          OR typeof(NEW.generator_version) <> 'integer'
          OR typeof(NEW.scoring_version) <> 'integer'
          OR typeof(NEW.seed) <> 'integer'
          OR typeof(NEW.xp) <> 'integer'
          OR typeof(NEW.started_at) <> 'integer'
          OR typeof(NEW.completed_at) <> 'integer'
          OR typeof(NEW.duration_ms) <> 'integer'
        THEN RAISE(ABORT, 'game_sessions INTEGER columns must contain integers')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_game_sessions_integer_storage_update
    BEFORE UPDATE ON game_sessions
    BEGIN
      SELECT CASE
        WHEN typeof(NEW.game_version) <> 'integer'
          OR typeof(NEW.generator_version) <> 'integer'
          OR typeof(NEW.scoring_version) <> 'integer'
          OR typeof(NEW.seed) <> 'integer'
          OR typeof(NEW.xp) <> 'integer'
          OR typeof(NEW.started_at) <> 'integer'
          OR typeof(NEW.completed_at) <> 'integer'
          OR typeof(NEW.duration_ms) <> 'integer'
        THEN RAISE(ABORT, 'game_sessions INTEGER columns must contain integers')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_game_sessions_normalized_update_check
    BEFORE UPDATE ON game_sessions
    BEGIN
      SELECT CASE
        WHEN NEW.normalized_result < 0 OR NEW.normalized_result > 1
        THEN RAISE(ABORT, 'normalized_result must be in [0, 1]')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_game_sessions_xp_update_check
    BEFORE UPDATE ON game_sessions
    BEGIN
      SELECT CASE
        WHEN NEW.xp < 0 THEN RAISE(ABORT, 'xp must be nonnegative')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_currency_ledger_integer_storage_insert
    BEFORE INSERT ON currency_ledger
    BEGIN
      SELECT CASE
        WHEN typeof(NEW.amount) <> 'integer' OR typeof(NEW.created_at) <> 'integer'
        THEN RAISE(ABORT, 'currency_ledger INTEGER columns must contain integers')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_rating_history_integer_storage_insert
    BEFORE INSERT ON rating_history
    BEGIN
      SELECT CASE
        WHEN typeof(NEW.delta) <> 'integer'
          OR typeof(NEW.rating_after) <> 'integer'
          OR typeof(NEW.created_at) <> 'integer'
        THEN RAISE(ABORT, 'rating_history INTEGER columns must contain integers')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_domain_ratings_integer_storage_insert
    BEFORE INSERT ON domain_ratings
    BEGIN
      SELECT CASE
        WHEN typeof(NEW.rating) <> 'integer'
          OR typeof(NEW.sessions) <> 'integer'
          OR typeof(NEW.updated_at) <> 'integer'
        THEN RAISE(ABORT, 'domain_ratings INTEGER columns must contain integers')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_domain_ratings_integer_storage_update
    BEFORE UPDATE ON domain_ratings
    BEGIN
      SELECT CASE
        WHEN typeof(NEW.rating) <> 'integer'
          OR typeof(NEW.sessions) <> 'integer'
          OR typeof(NEW.updated_at) <> 'integer'
        THEN RAISE(ABORT, 'domain_ratings INTEGER columns must contain integers')
      END;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_xp_awards_integer_storage_insert
    BEFORE INSERT ON xp_awards
    BEGIN
      SELECT CASE
        WHEN typeof(NEW.amount) <> 'integer' OR typeof(NEW.created_at) <> 'integer'
        THEN RAISE(ABORT, 'xp_awards INTEGER columns must contain integers')
      END;
    END;
  `,
};

/**
 * Extract every complete `CREATE TRIGGER IF NOT EXISTS ... END;` statement
 * from a SQL script. Balanced-token scan: `BEGIN` and `CASE` open, `END`
 * closes; the statement ends at the `END` that returns depth to zero plus
 * its terminating `;`. (A naive non-greedy `[\s\S]*?END;` would truncate
 * every CASE-style CHECK trigger at the CASE's own `END;`.)
 */
function extractCreateTriggerStatements(sqlText: string): string[] {
  const out: string[] = [];
  const openRe = /\b(CREATE TRIGGER IF NOT EXISTS|BEGIN|CASE)\b/g;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(sqlText)) !== null) {
    if (m[1] !== 'CREATE TRIGGER IF NOT EXISTS') continue;
    let depth = 0;
    const tok = /\b(BEGIN|CASE|END)\b/g;
    tok.lastIndex = m.index;
    let t: RegExpExecArray | null;
    while ((t = tok.exec(sqlText)) !== null) {
      if (t[1] === 'END') {
        depth -= 1;
        if (depth === 0) {
          const semi = sqlText.indexOf(';', t.index + t[0].length);
          if (semi === -1) break;
          out.push(sqlText.slice(m.index, semi + 1));
          openRe.lastIndex = semi + 1;
          break;
        }
      } else {
        depth += 1;
      }
    }
  }
  return out;
}

/**
 * Every append-only / CHECK / INTEGER-storage trigger declared in `SQL`,
 * deduplicated by trigger name (a few are intentionally restated for
 * migration drop/recreate pairs). DERIVED from `SQL` at module load — it can
 * never drift from the schema, which is why there is no hand-maintained list.
 *
 * Consumed by `ensureSchemaGuards()` at steady-state startup so a crash
 * between the replace-import/wipe `DROP TRIGGER` phase and its recreate
 * self-heals on the next boot instead of leaving the connection permanently
 * without its append-only guarantees (campaign 021 whole-codebase audit).
 */
export const CANONICAL_TRIGGER_DDL: readonly string[] = (() => {
  const byName = new Map<string, string>();
  for (const value of Object.values(SQL)) {
    for (const ddl of extractCreateTriggerStatements(value)) {
      const name = /IF NOT EXISTS (\w+)/.exec(ddl)?.[1];
      if (name && !byName.has(name)) byName.set(name, ddl);
    }
  }
  return Object.freeze([...byName.values()]);
})();

/** Ordered migrations from version 0 to SCHEMA_VERSION. Never reorder/patch old entries. */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up: async (txn) => {
      await txn.exec(SQL.createProfile);
      await txn.exec(SQL.createGameSessions);
      await txn.exec(SQL.createCurrencyLedger);
      await txn.exec(SQL.createCurrencyBalanceView);
    },
  },
  {
    version: 2,
    up: async (txn) => {
      await txn.exec(SQL.createDomainRatings);
      await txn.exec(SQL.createRatingHistory);
      await txn.exec(SQL.createGameFavorites);
    },
  },
  {
    version: 3,
    up: async (txn) => {
      await txn.exec(SQL.createXpAwards);
      await txn.exec(SQL.createQuests);
      await txn.exec(SQL.createQuestProgress);
      await txn.exec(SQL.createAchievements);
      await txn.exec(SQL.createAchievementUnlocks);
    },
  },
  {
    version: 4,
    up: async (txn) => {
      await txn.exec(SQL.createTutorialState);
    },
  },
  {
    version: 5,
    up: async (txn) => {
      await txn.exec(SQL.addCheckConstraints);
    },
  },
  {
    version: 6,
    up: async (txn) => {
      // `ALTER TABLE ... ADD COLUMN` is not idempotent in SQLite, so guard it
      // against a column that already exists (e.g. a database replayed after a
      // downgrade, or migrations re-run after a partial apply). The unique
      // index is already guarded with IF NOT EXISTS.
      const cols = await txn.all<{ name: string }>(
        "PRAGMA table_info(currency_ledger)",
      );
      if (!cols.some((c) => c.name === "operation_id")) {
        await txn.exec(
          "ALTER TABLE currency_ledger ADD COLUMN operation_id TEXT",
        );
      }
      await txn.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_currency_ledger_operation_id " +
          "ON currency_ledger (operation_id) WHERE operation_id IS NOT NULL",
      );
    },
  },
  {
    version: 7,
    up: async (txn) => {
      await txn.exec(SQL.createWorkoutInstances);
    },
  },
  {
    version: 8,
    up: async (txn) => {
      // Index for scale (recent lists / aggregates / activity-date scan).
      await txn.exec(SQL.createGameSessionsCompletedAtIndex);
      // Backfill idempotency keys on legacy gameplay currency rows. The
      // append-only guard trigger rejects UPDATE outright, so it is dropped
      // and recreated around the backfill — all inside this transaction, so
      // a failure rolls the drop back too and the trigger never disappears
      // from a committed database.
      await txn.exec("DROP TRIGGER IF EXISTS trg_currency_ledger_no_update");
      await txn.exec(SQL.backfillGameplayOperationIds);
      await txn.exec(SQL.createCurrencyLedgerNoUpdateTrigger);
    },
  },
  {
    version: 9,
    up: async (txn) => {
      // Index for the windowed rating-history read (campaign 010 W11). See
      // SQL.createRatingHistoryCreatedAtIndex for rationale; append-only,
      // collision-safe, no data change.
      await txn.exec(SQL.createRatingHistoryCreatedAtIndex);
    },
  },
  {
    version: 10,
    up: async (txn) => {
      // Campaign 012 closeout / 013 hardening — SCHEMA CHANGE v10: persist
      // Workout Engine V2 instance metadata (template id, length, focus,
      // generation inputs, recorded personalization REASONS). Additive NULL
      // column only — no row is rewritten and legacy rows read back with
      // metadata undefined exactly as before. The repository has always
      // written this column opportunistically when present (runtime PRAGMA
      // probe); shipping it in the schema makes that path real instead of
      // permanently dormant.
      //
      // Column-existence guard: ALTER TABLE ADD COLUMN is not idempotent, so
      // a database whose user_version was rolled back below 10 while the
      // column already exists (header corruption / botched downgrade) must
      // not brick startup on a duplicate-column error.
      const columns = await txn.all<{ name: string }>(
        "PRAGMA table_info(workout_instances)",
      );
      if (!columns.some((column) => column.name === "metadata_json")) {
        await txn.exec(SQL.addWorkoutMetadataColumn);
      }
    },
  },
  {
    version: 11,
    up: async (txn) => {
      // Keep SQLite's dynamic typing from silently turning fractional JS
      // values into REAL rows in INTEGER-affinity columns. Existing legacy
      // rows are left untouched; all new writes are validated at the boundary.
      await txn.exec(SQL.addIntegerStorageChecks);
    },
  },
  {
    version: 12,
    up: async (txn) => {
      // Repair the only known invalid shape before adding the natural-key
      // index. Keep the earliest physical row for each session/domain pair so
      // the repair is deterministic and preserves the original evidence
      // ordering. The delete guard is absent only inside this transaction;
      // rollback restores both rows and trigger DDL together.
      const duplicateRows = await txn.all<{ id: number }>(`
        SELECT duplicate.id
        FROM rating_history AS duplicate
        WHERE EXISTS (
          SELECT 1
          FROM rating_history AS keeper
          WHERE keeper.session_id = duplicate.session_id
            AND keeper.domain = duplicate.domain
            AND keeper.id < duplicate.id
        )
        ORDER BY duplicate.id ASC
      `);
      await txn.exec("DROP TRIGGER IF EXISTS trg_rating_history_no_delete");
      for (const row of duplicateRows) {
        await txn.run("DELETE FROM rating_history WHERE id = ?", [row.id]);
      }
      await txn.exec(SQL.createRatingHistorySessionDomainIndex);
      await txn.exec(SQL.createRatingHistoryNoDeleteTrigger);
    },
  },
  {
    version: 13,
    up: async (txn) => {
      // 073 task 3.1 — additive per-leg skip record. Nullable, so every
      // existing row keeps its exact meaning ("no skipped legs") and the
      // migration cannot fail on historical data. Readers tolerate its
      // absence on legacy adapter fixtures the same way v10 metadata does.
      //
      // Replay-safe: the column is added only when absent. A migration is
      // re-applied whenever a database's recorded version lags its real
      // shape (the db-integrity "older schema" case replays the last step by
      // rewinding `user_version`), and SQLite has no `ADD COLUMN IF NOT
      // EXISTS`, so the guard lives here — the same idempotency contract
      // `ensureSchemaGuards` enforces for triggers and indexes.
      const columns = await txn.all<{ name: string }>(
        "PRAGMA table_info(workout_instances)",
      );
      if (!columns.some((column) => column.name === "skipped_indices_json")) {
        await txn.exec(SQL.addWorkoutSkippedIndicesColumn);
      }
    },
  },
  {
    version: 14,
    up: async (txn) => {
      const columns = await txn.all<{ name: string }>("PRAGMA table_info(game_sessions)");
      if (!columns.some((column) => column.name === "completed_local_date")) {
        await txn.exec("ALTER TABLE game_sessions ADD COLUMN completed_local_date TEXT");
      }
      // Historical timezone was never recorded. Infer ONCE using the upgrade
      // timezone, retain original instants, and never rewrite attributed days
      // on migration replay. Invalid legacy instants remain explicitly null.
      // Real division is intentional: integer division truncates negative
      // milliseconds toward zero and can move a pre-epoch midnight forward.
      await txn.exec(`UPDATE game_sessions
        SET completed_local_date = DATE(completed_at / 1000.0, 'unixepoch', 'localtime')
        WHERE completed_local_date IS NULL`);
      await txn.exec(`CREATE INDEX IF NOT EXISTS idx_game_sessions_local_date
        ON game_sessions (completed_local_date)`);
    },
  },
  {
    version: 15,
    up: async (txn) => {
      // Reward history limits by event time before merging, with its existing
      // lexical row-id tie break. Match both ORDER BY expressions so equal-
      // timestamp imports do not require sorting the complete reward history.
      await txn.exec(`CREATE INDEX IF NOT EXISTS idx_currency_ledger_event_time
        ON currency_ledger (created_at DESC, CAST(id AS TEXT) DESC)`);
      await txn.exec(`CREATE INDEX IF NOT EXISTS idx_xp_awards_event_time
        ON xp_awards (created_at DESC, CAST(id AS TEXT) DESC)`);
    },
  },
  {
    version: 16,
    up: async (txn) => {
      // Change 081 (PR-09): Index workout provenance instanceKey lookups so
      // deep session histories (>500 sessions) never drop valid leg settlements
      // and never require a full table scan. Replay-safe via IF NOT EXISTS.
      await txn.exec(SQL.createGameSessionsWorkoutInstanceIndex);
    },
  },
];
