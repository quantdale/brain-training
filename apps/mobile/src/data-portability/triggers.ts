import type { SQLiteAdapter } from '@/db';

const DROP_DELETE_GUARDS = {
  trg_currency_ledger_no_delete: 'DROP TRIGGER main.trg_currency_ledger_no_delete',
  trg_rating_history_no_delete: 'DROP TRIGGER main.trg_rating_history_no_delete',
  trg_xp_awards_no_delete: 'DROP TRIGGER main.trg_xp_awards_no_delete',
};

const DELETE_IN_FK_ORDER = [
  'DELETE FROM rating_history',
  'DELETE FROM currency_ledger',
  'DELETE FROM quest_progress',
  'DELETE FROM achievement_unlocks',
  'DELETE FROM xp_awards',
  'DELETE FROM game_favorites',
  'DELETE FROM tutorial_state',
  'DELETE FROM workout_instances',
  'DELETE FROM domain_ratings',
  'DELETE FROM game_sessions',
  'DELETE FROM quests',
  'DELETE FROM achievements',
  'DELETE FROM profile',
];

export async function clearLocalDataInTransaction(txn: SQLiteAdapter): Promise<void> {
  const guards = await txn.all<{ name: keyof typeof DROP_DELETE_GUARDS; sql: string }>(
    `SELECT name, sql FROM main.sqlite_schema
     WHERE type = 'trigger' AND name IN (?, ?, ?)`,
    Object.keys(DROP_DELETE_GUARDS),
  );
  for (const { name } of guards) await txn.exec(DROP_DELETE_GUARDS[name]);
  for (const sql of DELETE_IN_FK_ORDER) await txn.exec(sql);
  for (const { sql } of guards) await txn.exec(sql);
}
