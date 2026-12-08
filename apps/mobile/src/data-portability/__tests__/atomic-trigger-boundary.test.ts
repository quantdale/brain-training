import { describe, expect, it, jest } from '@jest/globals';

import { AppDatabase, type SQLiteAdapter } from '@/db';
import { createMigratedDb } from '../../db/__tests__/helpers';
import { applyImport, parseAndValidateBackup, previewImport, wipeLocalData } from '../index';
import { buildEnvelope, emptyData, seedFixture } from './helpers';

const text = JSON.stringify(buildEnvelope(emptyData()));
const backup = parseAndValidateBackup(text);

async function readGuards(adapter: SQLiteAdapter) {
  return adapter.all<{ name: string; sql: string }>(
    "SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' ORDER BY name",
  );
}

const operations = {
  replace: (db: AppDatabase) => applyImport(db, backup, 'replace'),
  preview: (db: AppDatabase) => previewImport(db, text, 'replace'),
  wipe: wipeLocalData,
};

describe('atomic append-only guard handling during destructive data operations', () => {
  it.each(Object.keys(operations) as (keyof typeof operations)[])(
    '%s keeps all trigger DDL within the same transaction as its destructive clear',
    async (name) => {
      const adapter = await createMigratedDb();
      try {
        const db = new AppDatabase(adapter);
        await seedFixture(db);
        const before = await readGuards(adapter);
        expect(before.length).toBeGreaterThan(3);

        // Auto-committed DDL survives a crash before the caller's `finally`.
        // Record statements at the real driver boundary, not the final schema
        // alone (a compensating DDL pass can make that snapshot look healthy).
        const rootExec = jest.spyOn(adapter, 'exec');
        const transaction = adapter.transaction.bind(adapter);
        const clearScopes: string[][] = [];
        const wrapTransaction = <T,>(
          runner: (fn: (txn: SQLiteAdapter) => Promise<T>) => Promise<T>,
          fn: (txn: SQLiteAdapter) => Promise<T>,
        ) =>
          runner(async (txn) => {
            const exec = jest.spyOn(txn, 'exec');
            try {
              return await fn(txn);
            } finally {
              const statements = exec.mock.calls.map(([sql]) => sql);
              if (statements.some((sql) => /^DELETE FROM game_sessions\b/.test(sql))) {
                clearScopes.push(statements);
              }
              exec.mockRestore();
            }
          });
        adapter.transaction = <T,>(fn: (txn: SQLiteAdapter) => Promise<T>) =>
          wrapTransaction(transaction, fn);
        const readFenced = db.readFencedTransaction.bind(db);
        db.readFencedTransaction = <T,>(fn: (txn: SQLiteAdapter) => Promise<T>) =>
          wrapTransaction(readFenced, fn);

        const result = await operations[name](db);
        if (name === 'preview') expect(result).toMatchObject({ valid: true });
        expect(await readGuards(adapter)).toEqual(before);
        expect(await db.ledger.getBalance()).toBe(name === 'preview' ? 15 : 0);
        expect(rootExec.mock.calls.filter(([sql]) => /^(DROP|CREATE) TRIGGER\b/i.test(sql))).toHaveLength(0);
        expect(clearScopes).toHaveLength(1);
        const ddl = clearScopes[0].filter((sql) => /^(DROP|CREATE) TRIGGER\b/i.test(sql));
        // Leave UPDATE and validation guards in place; no unrelated trigger
        // should be disabled by preview, wipe or replace.
        expect(ddl).toHaveLength(6);
        for (const sql of ddl) expect(sql).toMatch(/trg_(currency_ledger|rating_history|xp_awards)_no_delete\b/);
      } finally {
        await adapter.close();
      }
    },
  );

  it('rolls back replacement if recreating a guard fails', async () => {
    const adapter = await createMigratedDb();
    try {
      const db = new AppDatabase(adapter);
      await seedFixture(db);
      const before = await readGuards(adapter);
      const recreate = /^CREATE TRIGGER (?:IF NOT EXISTS )?trg_currency_ledger_no_delete\b/i;
      const injectFailure = (execution: SQLiteAdapter) => {
        const exec = execution.exec.bind(execution);
        execution.exec = async (sql) => {
          if (recreate.test(sql)) throw new Error('injected guard recreation failure');
          await exec(sql);
        };
      };
      const transaction = adapter.transaction.bind(adapter);
      injectFailure(adapter);
      adapter.transaction = <T,>(fn: (txn: SQLiteAdapter) => Promise<T>) =>
        transaction(async (txn) => {
          injectFailure(txn);
          return fn(txn);
        });

      await expect(applyImport(db, backup, 'replace')).rejects.toThrow('injected guard recreation failure');
      expect(await db.ledger.getBalance()).toBe(15);
      expect(await readGuards(adapter)).toEqual(before);
    } finally {
      await adapter.close();
    }
  });
});
