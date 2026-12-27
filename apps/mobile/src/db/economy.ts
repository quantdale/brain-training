import type { SQLiteAdapter } from './adapter';
import type { AppDatabase, LedgerEntry } from './index';
import { grantItems, readInventory } from '../streaks/inventory';
import type { StreakInventory, StreakItemKind } from '../streaks/types';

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

function requireCurrencyAmount(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new InvalidCurrencyAmountError(field, value);
  }
  return value;
}

export interface SpendInput {
  amount: number;
  reason: string;
  sessionId?: string | null;
  operationId?: string | null;
}

export interface PurchaseStreakItemInput {
  kind: StreakItemKind;
  cost: number;
  reason?: string;
  operationId?: string | null;
}

export interface PaidRerollInput<TResult = void> {
  cost: number;
  reason?: string;
  operationId?: string | null;
  mutateWorkout: (txn: SQLiteAdapter) => Promise<TResult>;
}

export interface PaidRerollReceipt<TResult = void> {
  ledgerEntry: LedgerEntry;
  intentId: string | null;
  chargedCoins: number;
  instance: TResult | undefined;
}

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
