import type { SQLiteAdapter } from "./adapter";

export const SCHEMA_VERSION = 16;

export const FIRST_BACKFILLING_MIGRATION_VERSION = 14;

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

export const REQUIRED_BUSY_TIMEOUT_MS = 5000;

export const REQUIRED_JOURNAL_MODE = 'wal';

export const REQUIRED_SYNCHRONOUS = 1;

export interface Migration {
  version: number;
  up: (txn: SQLiteAdapter) => Promise<void>;
}

export const SQL = {
  foreignKeysOn: "PRAGMA foreign_keys = ON",

  busyTimeout: `PRAGMA busy_timeout = ${REQUIRED_BUSY_TIMEOUT_MS}`,

  journalModeWal: 'PRAGMA journal_mode = WAL',

  synchronousNormal: `PRAGMA synchronous = ${REQUIRED_SYNCHRONOUS}`,

  foreignKeysProbe: 'PRAGMA foreign_keys',
  busyTimeoutProbe: 'PRAGMA busy_timeout',
  journalModeProbe: 'PRAGMA journal_mode',
  synchronousProbe: 'PRAGMA synchronous',

  createProfile: `
    CREATE TABLE IF NOT EXISTS profile (
      id            TEXT    PRIMARY KEY,
      display_name  TEXT    NOT NULL DEFAULT '',
      settings_json TEXT    NOT NULL DEFAULT '{}',
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL
    );
  `,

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

  createCurrencyBalanceView: `
    CREATE VIEW IF NOT EXISTS currency_balance AS
      SELECT COALESCE(SUM(amount), 0) AS balance FROM currency_ledger;
  `,

  createDomainRatings: `
    CREATE TABLE IF NOT EXISTS domain_ratings (
      domain     TEXT    PRIMARY KEY,
      rating     INTEGER NOT NULL,
      sessions   INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `,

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

  createGameFavorites: `
    CREATE TABLE IF NOT EXISTS game_favorites (
      game_id    TEXT    PRIMARY KEY,
      created_at INTEGER NOT NULL
    );
  `,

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

  createAchievementUnlocks: `
    CREATE TABLE IF NOT EXISTS achievement_unlocks (
      achievement_id TEXT    PRIMARY KEY,
      unlocked_at    INTEGER NOT NULL,
      claimed_at     INTEGER,
      FOREIGN KEY (achievement_id) REFERENCES achievements (id)
    );
  `,

  createTutorialState: `
    CREATE TABLE IF NOT EXISTS tutorial_state (
      game_id        TEXT    PRIMARY KEY,
      completed      INTEGER NOT NULL DEFAULT 0,
      replay_requested INTEGER NOT NULL DEFAULT 0,
      version        TEXT,
      updated_at     INTEGER NOT NULL
    );
  `,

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

  createGameSessionsCompletedAtIndex: `
    CREATE INDEX IF NOT EXISTS idx_game_sessions_completed_at
      ON game_sessions (completed_at);
  `,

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

  createRatingHistoryCreatedAtIndex: `
    CREATE INDEX IF NOT EXISTS idx_rating_history_created_at
      ON rating_history (created_at);
  `,

  createRatingHistorySessionDomainIndex: `
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rating_history_session_domain
      ON rating_history (session_id, domain);
  `,

  createRatingHistoryNoDeleteTrigger: `
    CREATE TRIGGER IF NOT EXISTS trg_rating_history_no_delete
    BEFORE DELETE ON rating_history
    BEGIN
      SELECT RAISE(ABORT, 'rating_history is append-only: DELETE forbidden');
    END;
  `,

  addWorkoutMetadataColumn: `
    ALTER TABLE workout_instances ADD COLUMN metadata_json TEXT;
  `,

  addWorkoutSkippedIndicesColumn: `
    ALTER TABLE workout_instances ADD COLUMN skipped_indices_json TEXT;
  `,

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

  createCurrencyLedgerNoUpdateTrigger: `
    CREATE TRIGGER IF NOT EXISTS trg_currency_ledger_no_update
    BEFORE UPDATE ON currency_ledger
    BEGIN
      SELECT RAISE(ABORT, 'currency_ledger is append-only: UPDATE forbidden');
    END;
  `,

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
      await txn.exec(SQL.createGameSessionsCompletedAtIndex);
      await txn.exec("DROP TRIGGER IF EXISTS trg_currency_ledger_no_update");
      await txn.exec(SQL.backfillGameplayOperationIds);
      await txn.exec(SQL.createCurrencyLedgerNoUpdateTrigger);
    },
  },
  {
    version: 9,
    up: async (txn) => {
      await txn.exec(SQL.createRatingHistoryCreatedAtIndex);
    },
  },
  {
    version: 10,
    up: async (txn) => {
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
      await txn.exec(SQL.addIntegerStorageChecks);
    },
  },
  {
    version: 12,
    up: async (txn) => {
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
      await txn.exec(`CREATE INDEX IF NOT EXISTS idx_currency_ledger_event_time
        ON currency_ledger (created_at DESC, CAST(id AS TEXT) DESC)`);
      await txn.exec(`CREATE INDEX IF NOT EXISTS idx_xp_awards_event_time
        ON xp_awards (created_at DESC, CAST(id AS TEXT) DESC)`);
    },
  },
  {
    version: 16,
    up: async (txn) => {
      await txn.exec(SQL.createGameSessionsWorkoutInstanceIndex);
    },
  },
];
