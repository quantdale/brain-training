import type { SQLiteValue } from './types';

export interface SQLiteRunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface SQLiteAdapter {
  exec(sql: string): Promise<void>;

  run(sql: string, params?: SQLiteValue[]): Promise<SQLiteRunResult>;

  get<T>(sql: string, params?: SQLiteValue[]): Promise<T | null>;

  all<T>(sql: string, params?: SQLiteValue[]): Promise<T[]>;

  transaction<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T>;

  close(): Promise<void>;
}
