import type { SQLiteAdapter, SQLiteRunResult } from './adapter';
import type { SQLiteValue } from './types';

export interface BatchStatement {
  sql: string;
  params?: readonly SQLiteValue[];
}

export interface BatchOutcome {
  changes: number;
  lastInsertRowId: number;
  statementCount: number;
}

export async function executeBatch(
  adapter: SQLiteAdapter,
  statements: readonly BatchStatement[],
): Promise<BatchOutcome> {
  if (statements.length === 0) {
    return { changes: 0, lastInsertRowId: 0, statementCount: 0 };
  }
  for (const statement of statements) {
    if (typeof statement.sql !== 'string' || statement.sql.trim() === '') {
      throw new Error('executeBatch: every statement needs non-empty sql');
    }
  }
  return adapter.transaction(async (txn) => {
    let changes = 0;
    let lastInsertRowId = 0;
    for (const statement of statements) {
      const result: SQLiteRunResult = await txn.run(statement.sql, [...(statement.params ?? [])]);
      changes += result.changes;
      lastInsertRowId = result.lastInsertRowId;
    }
    return { changes, lastInsertRowId, statementCount: statements.length };
  });
}
