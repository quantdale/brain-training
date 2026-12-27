/**
 * Node SQLiteAdapter backed by `better-sqlite3` for Tier 2 smoke tests.
 *
 * Mirrors the exact transaction-scope, re-entrancy, poisoned-connection,
 * read-fencing, and foreign-key contract of `src/db/adapters/expo.ts` so
 * real SQLite schema migrations, triggers, ACID rollbacks, and backup
 * round-trips execute faithfully in Node.
 */
import { createRequire } from 'node:module';
import type { SQLiteAdapter, SQLiteRunResult } from '@/db/adapter';
import { SQL } from '@/db/schema';
import {
  TransactionScopeRegistry,
  type TransactionScopeOptions,
  connectionKeyOf,
  reentrantTransactionError,
  registerReadFencedTransactionRunner,
  runInTransactionScope,
} from '@/db/transaction-scope';
import type { SQLiteValue } from '@/db/types';

interface BetterSqliteStatement {
  run(...params: SQLiteValue[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: SQLiteValue[]): unknown;
  all(...params: SQLiteValue[]): unknown[];
}

interface BetterSqliteDatabase {
  exec(sql: string): this;
  prepare(sql: string): BetterSqliteStatement;
  close(): this;
}

type BetterSqliteConstructor = new (filename: string) => BetterSqliteDatabase;

const require = createRequire(import.meta.url);
const BetterSqlite3 = require('better-sqlite3') as BetterSqliteConstructor;

const transactionScopes = new TransactionScopeRegistry();

function buildAdapter(
  db: BetterSqliteDatabase,
  options: { scopeLocal?: boolean } = {},
): SQLiteAdapter {
  const isScopeLocal = options.scopeLocal === true;
  const key = connectionKeyOf(db);

  const runTransaction = <T>(
    fn: (txn: SQLiteAdapter) => Promise<T>,
    scopeOptions: TransactionScopeOptions = {},
  ): Promise<T> => {
    transactionScopes.assertNotPoisoned(key);
    if (transactionScopes.isOpen(key)) {
      throw reentrantTransactionError('transaction');
    }
    const txn = buildAdapter(db, { scopeLocal: true });
    return runInTransactionScope(
      transactionScopes,
      key,
      txn,
      async () => {
        await txn.exec(SQL.foreignKeysOn);
        await txn.exec('BEGIN');
      },
      fn,
      {
        commit: () => txn.exec('COMMIT'),
        rollback: () => txn.exec('ROLLBACK'),
      },
      scopeOptions,
    );
  };

  const adapter: SQLiteAdapter = {
    async exec(sql: string): Promise<void> {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal && transactionScopes.isOpen(key)) {
        throw reentrantTransactionError('exec');
      }
      db.exec(sql);
    },

    async run(sql: string, params: SQLiteValue[] = []): Promise<SQLiteRunResult> {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal && transactionScopes.isOpen(key)) {
        throw reentrantTransactionError('run');
      }
      const res = db.prepare(sql).run(...params);
      return {
        changes: res.changes,
        lastInsertRowId: Number(res.lastInsertRowid),
      };
    },

    async get<T>(sql: string, params: SQLiteValue[] = []): Promise<T | null> {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal) {
        await transactionScopes.waitForReadFence(key);
        transactionScopes.assertNotPoisoned(key);
      }
      const row = db.prepare(sql).get(...params);
      return (row === undefined ? null : row) as T | null;
    },

    async all<T>(sql: string, params: SQLiteValue[] = []): Promise<T[]> {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal) {
        await transactionScopes.waitForReadFence(key);
        transactionScopes.assertNotPoisoned(key);
      }
      return db.prepare(sql).all(...params) as T[];
    },

    async transaction<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> {
      return runTransaction(fn);
    },

    async close(): Promise<void> {
      db.close();
    },
  };

  if (!isScopeLocal) {
    registerReadFencedTransactionRunner(adapter, (fn) =>
      runTransaction(fn, { isolateReads: true }),
    );
  }

  return adapter;
}

/**
 * Open a `better-sqlite3` database wrapped in `SQLiteAdapter`.
 * Defaults to `:memory:`; pass a temp file path when testing file-backed WAL.
 */
export function createNodeSqliteAdapter(filename = ':memory:'): SQLiteAdapter {
  const db = new BetterSqlite3(filename);
  return buildAdapter(db);
}
