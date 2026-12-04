import { describe, expect, it, jest } from '@jest/globals';
import { AppDatabase } from '@/db';
import type { SQLiteAdapter } from '@/db';
import { createMigratedDb } from '../../db/__tests__/helpers';
import { countLocalData, wipeLocalData } from '../index';
import { makeDb, seedFixture } from './helpers';

describe('local-data deletion workflow', () => {
  it('counts all deletable data', async () => {
    const db = await makeDb();
    await seedFixture(db);
    const counts = await countLocalData(db);
    expect(counts.gameSessions).toBe(2);
    expect(counts.domainRatings).toBe(1);
    expect(counts.ratingHistory).toBe(2);
    expect(counts.currencyLedger).toBe(2);
    expect(counts.gameFavorites).toBe(1);
    expect(counts.xpAwards).toBe(1);
    expect(counts.tutorialState).toBe(1);
    expect(counts.workoutInstances).toBe(1);
    expect(counts.questDefinitions).toBe(1);
    expect(counts.questProgress).toBe(1);
    expect(counts.achievementDefinitions).toBe(1);
    expect(counts.achievementUnlocks).toBe(1);
    expect(counts.hasProfile).toBe(true);
  });

  it('reads exact counts in one snapshot query, apart from optional page metrics', async () => {
    const adapter = await createMigratedDb();
    try {
      const db = new AppDatabase(adapter);
      await seedFixture(db);
      const transaction = adapter.transaction.bind(adapter);
      const statements: string[] = [];
      adapter.transaction = <T,>(fn: (txn: SQLiteAdapter) => Promise<T>) =>
        transaction(async (txn) => {
          const get = jest.spyOn(txn, 'get');
          const all = jest.spyOn(txn, 'all');
          try {
            return await fn(txn);
          } finally {
            statements.push(...[...get.mock.calls, ...all.mock.calls].map(([q]) => q));
            get.mockRestore();
            all.mockRestore();
          }
        });
      expect(await countLocalData(db)).toMatchObject({ gameSessions: 2, hasProfile: true });
      expect(statements.filter((sql) => !/^PRAGMA\b/.test(sql))).toHaveLength(1);
    } finally {
      await adapter.close();
    }
  });

  it('reports allocated database bytes using the actual SQLite PRAGMA column names (D09)', async () => {
    const db = await makeDb();
    await seedFixture(db);
    const expected = await db.transaction(async (txn) => {
      const pages = await txn.get<{ page_count: number }>('PRAGMA page_count');
      const size = await txn.get<{ page_size: number }>('PRAGMA page_size');
      return pages!.page_count * size!.page_size;
    });
    expect(expected).toBeGreaterThan(0);
    expect((await countLocalData(db)).storageBytes).toBe(expected);
  });

  it('wipes everything and leaves an empty, still-valid store', async () => {
    const db = await makeDb();
    await seedFixture(db);
    await wipeLocalData(db);

    const counts = await countLocalData(db);
    expect(counts.gameSessions).toBe(0);
    expect(counts.hasProfile).toBe(false);
    expect(counts.currencyLedger).toBe(0);
    expect(counts.questProgress).toBe(0);
  });

  it('keeps append-only triggers active after a wipe (cannot delete from ledger)', async () => {
    const db = await makeDb();
    await seedFixture(db);
    await wipeLocalData(db);
    // Insert then attempt to delete — the trigger must still forbid it.
    await db.ledger.append({ amount: 10, reason: 'seed' });
    await expect(db.transaction(async (txn) => txn.exec('DELETE FROM currency_ledger'))).rejects.toThrow(
      /append-only/,
    );
  });

  it('is idempotent — wiping an already-empty database is a no-op', async () => {
    const db = await makeDb();
    await wipeLocalData(db);
    const counts = await countLocalData(db);
    expect(counts.gameSessions).toBe(0);
    expect(counts.hasProfile).toBe(false);
  });
});
