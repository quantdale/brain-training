import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AppDatabase,
  InsufficientFundsError,
  InvalidCurrencyAmountError,
  initializeConnection,
  paidReroll,
  purchaseStreakItem,
  runMigrations,
  spendCurrency,
} from '@/db';
import { isReentrantTransactionError } from '@/db/transaction-scope';
import { createRatingPipeline } from '@/rating/pipeline';
import { readInventory } from '@/streaks/inventory';
import { createNodeSqliteAdapter } from '../helpers/node-sqlite-adapter';

async function openSmokeDb() {
  const adapter = createNodeSqliteAdapter(':memory:');
  await initializeConnection(adapter);
  await runMigrations(adapter);
  let now = 1_750_000_000_000;
  const rating = createRatingPipeline({
    getDomains: (gameId) =>
      gameId === 'flexibility-card-sort' ? ['Flexibility', 'Attention'] : ['Memory'],
  });
  const db = new AppDatabase(adapter, { now: () => now, rating });
  await db.profile.ensureExists();
  return {
    db,
    adapter,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('Tier 2 Smoke: Atomic session completion, Rating v2, and economy transactions', () => {
  it('commits session, rating v2, currency ledger, and workout leg advance in one atomic tx', async () => {
    const { db, adapter } = await openSmokeDb();
    try {
      const date = '2026-08-21';
      await db.workouts.getOrCreate(date, {
        gameIds: ['flexibility-card-sort', 'attention-flanker-arrows'],
        seedVersion: 4,
      });

      const session = {
        id: 'smoke-sess-1',
        gameId: 'flexibility-card-sort',
        gameVersion: 1_000_000,
        generatorVersion: 1_000_000,
        scoringVersion: 1_000_000,
        seed: 77,
        difficulty: { level: 'hard', challengeRating: 0.8 },
        rawResult: { score: 1400 },
        normalizedResult: 0.9,
        xp: 0,
        startedAt: 1_750_000_000_000,
        completedAt: 1_750_000_045_000,
        completedLocalDate: date,
        durationMs: 45_000,
        workoutProvenance: {
          instanceKey: date,
          legIndex: 0,
          gameId: 'flexibility-card-sort',
        },
      };

      const outcome = await db.sessions.completeSession({ session });
      assert.ok(outcome.rating);
      assert.ok(outcome.rating.xp > 0);
      assert.ok(outcome.rating.currency > 0);
      assert.equal(outcome.balance, outcome.rating.currency);
      assert.equal(outcome.rating.deltas.length, 2);
      assert.equal(outcome.workoutAdvance?.advanced, true);
      assert.equal(outcome.workoutAdvance?.instance?.currentIndex, 1);

      // Re-submitting same session id is idempotent (no double ledger/rating/advance)
      const duplicate = await db.sessions.completeSession({ session });
      assert.equal(duplicate.balance, outcome.balance);
      const history = await db.ratings.getHistory();
      assert.equal(history.length, 2);
      const workout = await db.workouts.getByDate(date);
      assert.equal(workout?.currentIndex, 1);
    } finally {
      await adapter.close();
    }
  });

  it('enforces balance safety, idempotent operationId, atomic rollback, and re-entrancy rejection', async () => {
    const { db, adapter } = await openSmokeDb();
    try {
      // Seed 200 coins via ledger
      await db.ledger.append({ amount: 200, reason: 'seed_grant', operationId: 'seed-200' });
      assert.equal(await db.ledger.getBalance(), 200);

      // Invalid spend amounts fail before touching DB
      await assert.rejects(
        () => spendCurrency(db, { amount: -10, reason: 'bad' }),
        InvalidCurrencyAmountError,
      );

      // Atomic streak-item purchase with idempotent operationId
      const p1 = await purchaseStreakItem(db, {
        kind: 'freeze',
        cost: 100,
        operationId: 'buy-freeze-1',
      });
      assert.equal(p1.inventory.freeze, 1);
      assert.equal(await db.ledger.getBalance(), 100);

      const p2 = await purchaseStreakItem(db, {
        kind: 'freeze',
        cost: 100,
        operationId: 'buy-freeze-1',
      });
      assert.equal(p2.inventory.freeze, 1);
      assert.equal(await db.ledger.getBalance(), 100);

      // Paid reroll rolls back debit completely if mutateWorkout throws
      await assert.rejects(
        () =>
          paidReroll(db, {
            cost: 50,
            operationId: 'reroll-fail-1',
            mutateWorkout: async () => {
              throw new Error('simulated workout conflict');
            },
          }),
        /simulated workout conflict/,
      );
      assert.equal(await db.ledger.getBalance(), 100);

      // Overspend fails closed with InsufficientFundsError
      await assert.rejects(
        () => spendCurrency(db, { amount: 150, reason: 'overspend' }),
        InsufficientFundsError,
      );
      assert.equal(await db.ledger.getBalance(), 100);

      // Re-entrant root write inside open transaction fails fast with typed error
      await assert.rejects(
        () =>
          db.transaction(async () => {
            await adapter.run('SELECT 1');
          }),
        (err: unknown) => isReentrantTransactionError(err),
      );

      const profile = await db.profile.get();
      assert.equal(readInventory(profile?.settings ?? {}).freeze, 1);
    } finally {
      await adapter.close();
    }
  });
});
