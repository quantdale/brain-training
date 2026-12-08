import type { SQLiteAdapter } from './adapter';

/**
 * Re-entrancy detection for the storage seam (Change 068).
 *
 * The interface contract in `adapter.ts` says "Transactions do not nest", but
 * nothing enforced it, and the two backends enforced different — and on the
 * device, absent — behavior. On the device backend a forgotten `txn` argument
 * was a **permanent, silent, error-free application freeze**:
 * `transaction()` holds the single per-connection operation queue for the whole
 * body, so a statement issued through the outer adapter waits on a queue slot
 * that the waiting call itself is occupying, forever.
 *
 * The failure is not a lock bug and cannot be fixed with a lock: the caller *is*
 * the lock holder. It is a precondition violation, so the fix is to state the
 * precondition and reject re-entry explicitly.
 *
 * ONE FLAG, not two. "A transaction is open" and "a transaction body is
 * executing" are different questions, but the first strictly contains the
 * second, so a single scope flag covers both — and a second flag could only
 * create a window where one of them is wrong. The scope is claimed by the
 * backend once it owns the connection, BEFORE `BEGIN`, and released after
 * `COMMIT`/`ROLLBACK`.
 *
 * The claim must be visible at the CALL SITE, not only inside the queued slot:
 * on the Expo backend a nested call that is enqueued first is already deadlocked
 * the moment it is enqueued, because it is queued behind the very slot its own
 * transaction is holding. Checking after enqueueing would be correct and
 * useless — that ordering IS the pre-068 permanent hang. The claim is set
 * synchronously by the same adapter instance that will run the body, so the
 * check below is never stale.
 *
 * KNOWN, DOCUMENTED NARROWING. Because the scope is a property of the
 * connection rather than of the call stack, an independent caller that opens a
 * transaction *while another transaction's body is awaiting* is now rejected
 * instead of being queued behind it. Both are correct serializations; the
 * rejection is louder and cannot deadlock. Verified that no production call
 * site issues concurrent transactions on one adapter (31 `transaction(` sites,
 * all sequential, all threading `txn`). `Promise.all` INSIDE a body is
 * unaffected — that runs on the private scope queue and is the supported
 * pattern.
 *
 * Kept in its own module so BOTH backends raise the identical error and the
 * Node test backend cannot drift back into a different (silent) behavior — the
 * divergence this change exists to remove.
 */

declare const CONNECTION_IDENTITY: unique symbol;

/**
 * Opaque identity of one underlying database connection.
 *
 * This is a nominal type on purpose: nothing may *use* a connection identity,
 * it may only be *derived* from a connection object and used as a registry
 * key. Modeling it structurally would invite callers to reach for a property
 * that does not exist; the brand makes the only legal operation (compare by
 * identity) explicit and keeps the guard's keying un-guessable from outside.
 */
export type ConnectionIdentity = { readonly [CONNECTION_IDENTITY]: true };

/** Derive a registry key from any object that represents a connection. */
export function connectionKeyOf(connection: unknown): ConnectionIdentity {
  return connection as ConnectionIdentity;
}

/**
 * Error name used for every backend's re-entrancy rejection. Callers and tests
 * match on this rather than on message text, so the guidance can evolve
 * without silently un-matching a real check.
 */
export const REENTRANT_SQLITE_ERROR_NAME = 'SQLiteReentrantTransactionError';

/**
 * Which entry point was reached from inside a transaction.
 * Every STATE-CHANGING connection-level entry point is listed: `run` was the
 * gap that left the original freeze reachable — it was unguarded because the
 * first pass only closed `transaction()` and `exec()`, but a forgotten `txn`
 * argument reaches the outer adapter through it too, and a DML write that
 * silently joins another transaction and vanishes on its rollback is silent
 * data loss. Reads (`get`/`all`) are deliberately NOT here: they PARTICIPATE
 * in the connection's current transaction instead of rejecting (refusing reads
 * stranded a claim-all racing a single claim). The body's own adapter is
 * scope-local and bypasses this check; the ROOT adapter never does.
 */
export type ReentrantEntryPoint = 'transaction' | 'exec' | 'run';

/**
 * Build the one error both backends throw when a statement or a second
 * transaction is requested on a connection that already has one open.
 *
 * The message names the three things an on-call engineer needs: what happened,
 * that it is a programming error rather than a database condition, and the fix.
 */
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

/** True when `error` is the re-entrancy rejection raised by either backend. */
export function isReentrantTransactionError(error: unknown): boolean {
  return (
    error instanceof Error && (error as { name?: string }).name === REENTRANT_SQLITE_ERROR_NAME
  );
}

/**
 * Error name used when a prior transaction rollback failed and left the
 * connection in an uncertain state requiring a safe close/reopen.
 */
export const POISONED_CONNECTION_ERROR_NAME = 'SQLitePoisonedConnectionError';

/**
 * Error name used when both a transaction body (or commit) AND its rollback
 * fail. Preserves the original error message while signaling fail-closed
 * connection poisoning.
 */
export const ROLLBACK_FAILED_ERROR_NAME = 'SQLiteRollbackFailedError';

/** Build the typed error thrown when a poisoned connection is accessed. */
export function poisonedConnectionError(cause?: unknown): Error {
  const detail = cause instanceof Error ? ` (${cause.message})` : '';
  const error = new Error(
    `SQLite connection is poisoned after a failed rollback${detail}. ` +
      'Close and reopen the database connection before issuing further operations.',
  );
  error.name = POISONED_CONNECTION_ERROR_NAME;
  return error;
}

/** True when `error` is a fail-closed poisoned-connection rejection. */
export function isPoisonedConnectionError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { name?: string }).name === POISONED_CONNECTION_ERROR_NAME
  );
}

/**
 * Build the combined error thrown when `ROLLBACK` itself fails after a body or
 * `COMMIT` error. Keeps the original error message first so existing diagnosis
 * stays clear, while explicitly reporting the rollback failure and poisoned
 * connection state.
 */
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

/** True when `error` is a fail-closed rollback-failure rejection. */
export function isRollbackFailedError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { name?: string }).name === ROLLBACK_FAILED_ERROR_NAME
  );
}

/** Options controlling isolation behavior for a single transaction scope. */
export interface TransactionScopeOptions {
  /**
   * When true, concurrent external root reads (`get`/`all`) on this connection
   * wait until the transaction finishes (commits or rolls back) rather than
   * observing uncommitted rows. Scope-local `txn.get`/`txn.all` continue to
   * execute immediately inside the transaction.
   */
  isolateReads?: boolean;
}

interface ReadFence {
  readonly promise: Promise<void>;
  readonly release: () => void;
}

/**
 * Per-connection transaction state.
 *
 * All maps are `WeakMap`s keyed on the connection, so state disappears with
 * the connection and can never leak between two databases. Plain booleans are
 * authoritative here rather than a depth counter: the operation queue (Expo)
 * and the single driver handle (Node) each guarantee at most one transaction
 * scope at a time, so a refcount could only add ways to get stuck.
 */
export class TransactionScopeRegistry {
  private readonly openScopes = new WeakMap<ConnectionIdentity, boolean>();
  private readonly poisonedConnections = new WeakMap<ConnectionIdentity, unknown>();
  private readonly readFences = new WeakMap<ConnectionIdentity, ReadFence>();

  /**
   * Fail closed when a previous rollback failed on this connection.
   * Callers must close and reopen the connection rather than continuing on an
   * uncertain transaction state.
   */
  assertNotPoisoned(key: ConnectionIdentity): void {
    if (this.poisonedConnections.has(key)) {
      throw poisonedConnectionError(this.poisonedConnections.get(key));
    }
  }

  /** True when a prior rollback failure poisoned this connection. */
  isPoisoned(key: ConnectionIdentity): boolean {
    return this.poisonedConnections.has(key);
  }

  /** Mark this connection poisoned after a failed rollback. */
  markPoisoned(key: ConnectionIdentity, rollbackError: unknown): void {
    this.poisonedConnections.set(key, rollbackError);
  }

  /** True when a read-fenced transaction is currently active on this connection. */
  isReadFenced(key: ConnectionIdentity): boolean {
    return this.readFences.has(key);
  }

  /**
   * Wait until any active read-fenced transaction on `key` completes.
   * No-op (resolves immediately) when no read fence is active.
   */
  async waitForReadFence(key: ConnectionIdentity): Promise<void> {
    while (true) {
      const fence = this.readFences.get(key);
      if (!fence) {
        return;
      }
      await fence.promise;
    }
  }

  /**
   * Claim the connection's transaction scope. Throws the shared poisoned or
   * re-entrancy error when the connection is poisoned or the scope is already
   * held.
   *
   * @returns an idempotent release function that must be called from a
   *   `finally` covering BEGIN, COMMIT, ROLLBACK and any failure in between.
   */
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
      // Idempotent: a stale double release must not clear a scope a LATER
      // transaction has already claimed. A silent unlock is far worse than a
      // redundant write.
      if (released) return;
      released = true;
      this.openScopes.delete(key);
      if (ownedFence && this.readFences.get(key) === ownedFence) {
        this.readFences.delete(key);
        ownedFence.release();
      }
    };
  }

  /**
   * True when this connection currently has an open transaction scope.
   *
   * On the Expo backend this is the pre-enqueue guard. A nested call cannot be
   * detected after enqueueing, because by then it is queued behind the slot its
   * own transaction is holding.
   */
  isOpen(key: ConnectionIdentity): boolean {
    return this.openScopes.get(key) === true;
  }
}

/** Callbacks that end a transaction, kept separate so the scope code reads as one story. */
export interface TransactionEnd {
  commit: () => Promise<void>;
  rollback: () => Promise<void>;
}

/**
 * Run `begin` / `body` / `commit` under a claimed scope.
 *
 * The claim happens BEFORE `begin` so a failed BEGIN still leaves the scope
 * owned until the `finally` runs, and the body always receives the scope-local
 * adapter rather than the outer one. If `begin` succeeded and `rollback` later
 * fails, the connection is marked poisoned (fail-closed) and a combined error
 * preserving the original failure is thrown so the caller cannot silently
 * continue on an uncertain transaction state.
 */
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

/** Runner registered by adapters that support read-fenced isolated transactions. */
export type ReadFencedTransactionRunner = <T>(
  fn: (txn: SQLiteAdapter) => Promise<T>,
) => Promise<T>;

const readFenceRunners = new WeakMap<SQLiteAdapter, ReadFencedTransactionRunner>();

/** Register a backend's read-fenced transaction implementation for `adapter`. */
export function registerReadFencedTransactionRunner(
  adapter: SQLiteAdapter,
  runner: ReadFencedTransactionRunner,
): void {
  readFenceRunners.set(adapter, runner);
}

/**
 * Execute `fn` inside a read-fenced transaction where concurrent external root
 * reads (`get`/`all`) wait until the transaction commits or rolls back instead
 * of observing uncommitted writes (e.g. `previewImport` dry runs).
 */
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
