/**
 * Economy service (task 7.1–7.5): the single place where currency is spent,
 * streak items are purchased, and paid rerolls are applied. Every operation is
 * wrapped in one `db.transaction` so all of its writes commit together or roll
 * back as one (spec: *Spending is balance-safe and atomic*, *Streak-item
 * purchase is atomic*, *Paid reroll is atomic*).
 *
 * Idempotency (spec: *Stable operation identity*) is provided by an optional
 * `operationId`. Each operation checks the ledger for an entry already committed
 * under that key before doing any write and, when found, returns the original
 * result without re-applying side effects — so a retried caller (after an
 * uncertain failure or duplicate request) can never double-spend, double-grant,
 * or double-mutate workout state.
 */

import type { SQLiteAdapter } from './adapter';
import type { AppDatabase, LedgerEntry } from './index';
import { grantItems, readInventory } from '../streaks/inventory';
import type { StreakInventory, StreakItemKind } from '../streaks/types';

/** Thrown when a spend/purchase/reroll would drive the balance below zero. */
export class InsufficientFundsError extends Error {
  readonly required: number;
  readonly available: number;
  constructor(required: number, available: number) {
    super(`insufficient currency: need ${required}, have ${available}`);
    this.name = 'InsufficientFundsError';
    this.required = required;
    this.available = available;
  }
}

/** Thrown when a currency spend/cost is not a positive SQLite-safe integer. */
export class InvalidCurrencyAmountError extends Error {
  readonly field: string;
  readonly value: number;

  constructor(field: string, value: number) {
    super(`${field}: must be a positive safe integer (got ${String(value)})`);
    this.name = 'InvalidCurrencyAmountError';
    this.field = field;
    this.value = value;
  }
}

/**
 * Currency is persisted in SQLite INTEGER columns. Validate at the public
 * economy boundary before opening a transaction so negative, fractional, or
 * non-finite caller input can never turn a debit into an unintended credit.
 */
function requireCurrencyAmount(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new InvalidCurrencyAmountError(field, value);
  }
  return value;
}

/** Inputs for {@link spendCurrency}. */
export interface SpendInput {
  /** Positive amount of currency to spend (the entry is stored as `-amount`). */
  amount: number;
  /** Human-readable reason, also stored on the ledger entry. */
  reason: string;
  /** Optional session the spend is attributed to. */
  sessionId?: string | null;
  /** Idempotency key: a prior spend with this id returns the original entry. */
  operationId?: string | null;
}

/** Inputs for {@link purchaseStreakItem}. */
export interface PurchaseStreakItemInput {
  /** Which streak item to grant (freeze/shield/recovery). */
  kind: StreakItemKind;
  /** Positive currency cost (stored as `-cost`). */
  cost: number;
  /** Ledger reason; defaults to `'streak_item'`. */
  reason?: string;
  /** Idempotency key: a prior purchase with this id returns the original entry. */
  operationId?: string | null;
}

/** Inputs for {@link paidReroll}. */
export interface PaidRerollInput<TResult = void> {
  /** Positive currency cost (stored as `-cost`). */
  cost: number;
  /** Ledger reason; defaults to `'reroll'`. */
  reason?: string;
  /** Idempotency key: a prior reroll with this id returns the original entry. */
  operationId?: string | null;
  /**
   * Mutates the workout state inside the same transaction as the debit. Called
   * with the transaction connection so its writes commit atomically with the
   * currency spend. A throw here rolls back the whole operation (no debit).
   * May return the committed workout snapshot so callers receive a durable
   * receipt without needing a separate post-commit read (PR-07).
   */
  mutateWorkout: (txn: SQLiteAdapter) => Promise<TResult>;
}

/**
 * Durable receipt returned by {@link paidReroll} (PR-07).
 * Carries the ledger entry, stable `intentId`, `chargedCoins`, and the
 * committed workout `instance` (when `mutateWorkout` returned one; undefined
 * on idempotent replay where `mutateWorkout` was skipped).
 */
export interface PaidRerollReceipt<TResult = void> {
  ledgerEntry: LedgerEntry;
  intentId: string | null;
  chargedCoins: number;
  instance: TResult | undefined;
}

/**
 * Spend currency atomically. The current ledger-derived balance is checked and
 * the debit is appended in the same transaction; a successful call never yields
 * a negative balance. With a fresh `operationId` an already-committed spend is
 * returned instead of being applied twice.
 */
export async function spendCurrency(db: AppDatabase, input: SpendInput): Promise<LedgerEntry> {
  const amount = requireCurrencyAmount(input.amount, 'amount');
  return db.transaction(async (txn) => {
    if (input.operationId) {
      const existing = await db.ledger.getByOperation(input.operationId, txn);
      if (existing) {
        return existing;
      }
    }
    const balance = await db.ledger.getBalance(txn);
    if (balance < amount) {
      throw new InsufficientFundsError(amount, balance);
    }
    return db.ledger.append(
      {
        amount: -amount,
        reason: input.reason,
        sessionId: input.sessionId ?? null,
        operationId: input.operationId ?? null,
      },
      txn,
    );
  });
}

/**
 * Purchase a streak item atomically: balance validation + debit + inventory
 * grant all happen in one transaction. Returns the ledger entry and the new
 * inventory. With a fresh `operationId` a prior purchase is returned without
 * re-granting or re-debiting.
 */
export async function purchaseStreakItem(
  db: AppDatabase,
  input: PurchaseStreakItemInput,
): Promise<{ ledgerEntry: LedgerEntry; inventory: StreakInventory }> {
  const cost = requireCurrencyAmount(input.cost, 'cost');
  const reason = input.reason ?? 'streak_item';
  return db.transaction(async (txn) => {
    if (input.operationId) {
      const existing = await db.ledger.getByOperation(input.operationId, txn);
      if (existing) {
        const settings = (await db.profile.get(txn))?.settings ?? {};
        return { ledgerEntry: existing, inventory: readInventory(settings) };
      }
    }
    const balance = await db.ledger.getBalance(txn);
    if (balance < cost) {
      throw new InsufficientFundsError(cost, balance);
    }
    const profile = await db.profile.get(txn);
    const settings = profile?.settings ?? {};
    const nextSettings = grantItems(settings, { [input.kind]: 1 });
    await db.profile.update({ settings: nextSettings }, txn);
    const ledgerEntry = await db.ledger.append(
      { amount: -cost, reason, operationId: input.operationId ?? null },
      txn,
    );
    return { ledgerEntry, inventory: readInventory(nextSettings) };
  });
}

/**
 * Apply a paid workout reroll atomically with its currency debit. `mutateWorkout`
 * runs inside the same transaction as the spend, so either both the workout
 * transition and the debit commit or neither does. With a fresh `operationId` a
 * prior reroll is returned without re-invoking `mutateWorkout` or re-debiting.
 */
export async function paidReroll<TResult = void>(
  db: AppDatabase,
  input: PaidRerollInput<TResult>,
): Promise<PaidRerollReceipt<TResult>> {
  const cost = requireCurrencyAmount(input.cost, 'cost');
  const reason = input.reason ?? 'reroll';
  const intentId = input.operationId ?? null;
  return db.transaction(async (txn) => {
    if (intentId) {
      const existing = await db.ledger.getByOperation(intentId, txn);
      if (existing) {
        return {
          ledgerEntry: existing,
          intentId,
          chargedCoins: Math.abs(existing.amount),
          instance: undefined,
        };
      }
    }
    // Balance check inside the transaction (mirrors spendCurrency): the caller's
    // pre-check runs against a possibly stale UI balance, so a race could
    // otherwise drive the ledger negative.
    const balance = await db.ledger.getBalance(txn);
    if (balance < cost) {
      throw new InsufficientFundsError(cost, balance);
    }
    const instance = await input.mutateWorkout(txn);
    const ledgerEntry = await db.ledger.append(
      { amount: -cost, reason, operationId: intentId },
      txn,
    );
    return {
      ledgerEntry,
      intentId,
      chargedCoins: cost,
      instance,
    };
  });
}
