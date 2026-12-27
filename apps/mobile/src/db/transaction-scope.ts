import type { SQLiteAdapter } from './adapter';

// INVARIANT: Claim transaction scope synchronously at call site before queuing so nested outer-adapter
// calls reject immediately instead of deadlocking on the per-connection operation queue.
declare const CONNECTION_IDENTITY: unique symbol;

export type ConnectionIdentity = { readonly [CONNECTION_IDENTITY]: true };

export function connectionKeyOf(connection: unknown): ConnectionIdentity {
  return connection as ConnectionIdentity;
}

export const REENTRANT_SQLITE_ERROR_NAME = 'SQLiteReentrantTransactionError';

export type ReentrantEntryPoint = 'transaction' | 'exec' | 'run';

export function reentrantTransactionError(entryPoint: ReentrantEntryPoint): Error {
  const error = new Error(
    `SQLite re-entrancy: ${entryPoint}() was called on a connection that is already inside a ` +
      'transaction. This is a programming error, not a database condition. ' +
      'Thread the `txn` adapter through every call inside a transaction body ' +
      '(`txn ? write(txn) : transaction(write)`) and use only that adapter until the ' +
      'body resolves. Statements issued through the outer adapter would otherwise wait ' +
      'on the queue slot the transaction itself is holding, which hangs the app.',
  );
  error.name = REENTRANT_SQLITE_ERROR_NAME;
  return error;
}

export function isReentrantTransactionError(error: unknown): boolean {
  return (
    error instanceof Error && (error as { name?: string }).name === REENTRANT_SQLITE_ERROR_NAME
  );
}

export const POISONED_CONNECTION_ERROR_NAME = 'SQLitePoisonedConnectionError';

export const ROLLBACK_FAILED_ERROR_NAME = 'SQLiteRollbackFailedError';

export function poisonedConnectionError(cause?: unknown): Error {
  const detail = cause instanceof Error ? ` (${cause.message})` : '';
  const error = new Error(
    `SQLite connection is poisoned after a failed rollback${detail}. ` +
      'Close and reopen the database connection before issuing further operations.',
  );
  error.name = POISONED_CONNECTION_ERROR_NAME;
  return error;
}

export function isPoisonedConnectionError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { name?: string }).name === POISONED_CONNECTION_ERROR_NAME
  );
}

export function rollbackFailedError(
  originalError: unknown,
  rollbackError: unknown,
): Error {
  const originalMessage =
    originalError instanceof Error ? originalError.message : String(originalError);
  const rollbackMessage =
    rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
  const error = new Error(
    `${originalMessage} (rollback also failed: ${rollbackMessage}; ` +
      'connection is poisoned and must be closed and reopened)',
  ) as Error & { originalError?: unknown; rollbackError?: unknown };
  error.name = ROLLBACK_FAILED_ERROR_NAME;
  error.originalError = originalError;
  error.rollbackError = rollbackError;
  return error;
}

export function isRollbackFailedError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { name?: string }).name === ROLLBACK_FAILED_ERROR_NAME
  );
}

export interface TransactionScopeOptions {
  isolateReads?: boolean;
}

interface ReadFence {
  readonly promise: Promise<void>;
  readonly release: () => void;
}

export class TransactionScopeRegistry {
  private readonly openScopes = new WeakMap<ConnectionIdentity, boolean>();
  private readonly poisonedConnections = new WeakMap<ConnectionIdentity, unknown>();
  private readonly readFences = new WeakMap<ConnectionIdentity, ReadFence>();

  assertNotPoisoned(key: ConnectionIdentity): void {
    if (this.poisonedConnections.has(key)) {
      throw poisonedConnectionError(this.poisonedConnections.get(key));
    }
  }

  isPoisoned(key: ConnectionIdentity): boolean {
    return this.poisonedConnections.has(key);
  }

  markPoisoned(key: ConnectionIdentity, rollbackError: unknown): void {
    this.poisonedConnections.set(key, rollbackError);
  }

  isReadFenced(key: ConnectionIdentity): boolean {
    return this.readFences.has(key);
  }

  async waitForReadFence(key: ConnectionIdentity): Promise<void> {
    while (true) {
      const fence = this.readFences.get(key);
      if (!fence) {
        return;
      }
      await fence.promise;
    }
  }

  claim(
    key: ConnectionIdentity,
    entryPoint: ReentrantEntryPoint = 'transaction',
    options: TransactionScopeOptions = {},
  ): () => void {
    this.assertNotPoisoned(key);
    if (this.openScopes.get(key) === true) {
      throw reentrantTransactionError(entryPoint);
    }
    this.openScopes.set(key, true);
    let ownedFence: ReadFence | null = null;
    if (options.isolateReads === true) {
      let releaseFence!: () => void;
      const promise = new Promise<void>((resolve) => {
        releaseFence = resolve;
      });
      ownedFence = { promise, release: releaseFence };
      this.readFences.set(key, ownedFence);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.openScopes.delete(key);
      if (ownedFence && this.readFences.get(key) === ownedFence) {
        this.readFences.delete(key);
        ownedFence.release();
      }
    };
  }

  isOpen(key: ConnectionIdentity): boolean {
    return this.openScopes.get(key) === true;
  }
}

export interface TransactionEnd {
  commit: () => Promise<void>;
  rollback: () => Promise<void>;
}

export async function runInTransactionScope<T>(
  scopes: TransactionScopeRegistry,
  key: ConnectionIdentity,
  adapter: SQLiteAdapter,
  begin: () => Promise<void>,
  body: (txn: SQLiteAdapter) => Promise<T>,
  end: TransactionEnd,
  options: TransactionScopeOptions = {},
): Promise<T> {
  const releaseScope = scopes.claim(key, 'transaction', options);
  let began = false;
  try {
    await begin();
    began = true;
    const result = await body(adapter);
    await end.commit();
    return result;
  } catch (error) {
    if (began) {
      try {
        await end.rollback();
      } catch (rollbackError) {
        scopes.markPoisoned(key, rollbackError);
        throw rollbackFailedError(error, rollbackError);
      }
    }
    throw error;
  } finally {
    releaseScope();
  }
}

export type ReadFencedTransactionRunner = <T>(
  fn: (txn: SQLiteAdapter) => Promise<T>,
) => Promise<T>;

const readFenceRunners = new WeakMap<SQLiteAdapter, ReadFencedTransactionRunner>();

export function registerReadFencedTransactionRunner(
  adapter: SQLiteAdapter,
  runner: ReadFencedTransactionRunner,
): void {
  readFenceRunners.set(adapter, runner);
}

export function runReadFencedTransaction<T>(
  adapter: SQLiteAdapter,
  fn: (txn: SQLiteAdapter) => Promise<T>,
): Promise<T> {
  const runner = readFenceRunners.get(adapter);
  if (runner) {
    return runner(fn);
  }
  return adapter.transaction(fn);
}
