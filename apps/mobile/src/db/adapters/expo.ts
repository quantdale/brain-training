import * as SQLite from 'expo-sqlite';
import type { SQLiteAdapter } from '../adapter';
import { SQL } from '../schema';
import {
  TransactionScopeRegistry,
  type TransactionScopeOptions,
  connectionKeyOf,
  reentrantTransactionError,
  registerReadFencedTransactionRunner,
  runInTransactionScope,
} from '../transaction-scope';

class AsyncOperationQueue {
  private tail: Promise<void> = Promise.resolve();

  enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation, operation);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

const databaseQueues = new WeakMap<object, AsyncOperationQueue>();

const transactionScopes = new TransactionScopeRegistry();

function nativeKey(db: SQLite.SQLiteDatabase) {
  // SAFETY: mirrors `queueForDatabase`'s key exactly. The value is an opaque
  // native object used only as a WeakMap key; no property of it is read.
  return connectionKeyOf((db.nativeDatabase ?? db) as unknown);
}

function queueForDatabase(db: SQLite.SQLiteDatabase): AsyncOperationQueue {
  // SAFETY: `nativeDatabase` and the wrapper are both opaque native-backed
  // objects; the cast only re-types an already-object value for the WeakMap
  // key, which stores no properties of it.
  const key = (db.nativeDatabase ?? db) as unknown as object;
  let queue = databaseQueues.get(key);
  if (!queue) {
    queue = new AsyncOperationQueue();
    databaseQueues.set(key, queue);
  }
  return queue;
}

export function createExpoSqliteAdapter(
  db: SQLite.SQLiteDatabase,
  queue: AsyncOperationQueue = queueForDatabase(db),
  options: { scopeLocal?: boolean } = {},
): SQLiteAdapter {
  const isScopeLocal = options.scopeLocal === true;
  const key = nativeKey(db);

  const runTransaction = <T>(
    fn: (txn: SQLiteAdapter) => Promise<T>,
    scopeOptions: TransactionScopeOptions = {},
  ): Promise<T> => {
    transactionScopes.assertNotPoisoned(key);
    if (transactionScopes.isOpen(key)) {
      throw reentrantTransactionError('transaction');
    }
    const txn = createExpoSqliteAdapter(db, queue, { scopeLocal: true });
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
    async exec(sql) {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal && transactionScopes.isOpen(key)) {
        throw reentrantTransactionError('exec');
      }
      await queue.enqueue(() => db.execAsync(sql));
    },

    async run(sql, params = []) {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal && transactionScopes.isOpen(key)) {
        throw reentrantTransactionError('run');
      }
      const result = await queue.enqueue(() => db.runAsync(sql, ...params));
      return { changes: result.changes, lastInsertRowId: result.lastInsertRowId };
    },

    async get(sql, params = []) {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal) {
        await transactionScopes.waitForReadFence(key);
        transactionScopes.assertNotPoisoned(key);
      }
      return queue.enqueue(() => db.getFirstAsync(sql, ...params));
    },

    async all(sql, params = []) {
      transactionScopes.assertNotPoisoned(key);
      if (!isScopeLocal) {
        await transactionScopes.waitForReadFence(key);
        transactionScopes.assertNotPoisoned(key);
      }
      return queue.enqueue(() => db.getAllAsync(sql, ...params));
    },

    async transaction<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> {
      return runTransaction(fn);
    },

    async close() {
      await queue.enqueue(() => db.closeAsync());
    },
  };

  if (!isScopeLocal) {
    registerReadFencedTransactionRunner(adapter, (fn) =>
      runTransaction(fn, { isolateReads: true }),
    );
  }

  return adapter;
}

export async function openExpoDatabase(
  databaseName: string,
  runtime: 'native' | 'expo-web' = 'native',
): Promise<SQLite.SQLiteDatabase> {
  const options = { useNewConnection: true };
  return runtime === 'expo-web'
    ? SQLite.openDatabaseAsync(databaseName, options)
    : SQLite.openDatabaseSync(databaseName, options);
}
