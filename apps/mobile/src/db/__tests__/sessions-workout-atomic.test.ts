/**
 * Atomic single-transaction session commit + workout leg advance tests
 * (083-home-and-continuous-workout-flow Task 1.1).
 *
 * Proves that `SessionRepository.completeSession` with valid `workoutProvenance`
 * commits `game_sessions`, `rating_history`, `domain_ratings`, `currency_ledger`
 * (`operation_id = 'gameplay:' + session.id`), and `workout_instances.current_index`
 * inside ONE atomic SQLite transaction, rolls ALL of them back on injected fault,
 * and never double-credits or double-advances on retry or duplicate replay.
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { SQLiteAdapter, SQLiteRunResult } from '../adapter';
import { LedgerRepository } from '../ledger';
import { RatingRepository } from '../rating';
import { SessionRepository } from '../sessions';
import type { GameSessionRecord, RatingService, SQLiteValue } from '../types';
import { WorkoutRepository } from '../workout';
import { createMigratedDb } from './helpers';

const DAY = '2026-12-08';
const T0 = new Date(2026, 11, 8, 10, 0, 0).getTime();
const GAMES = ['memory-grid', 'speed-tap', 'logic-seq', 'math-sprint'];

function makeRatingService(): RatingService {
  return {
    compute: async ({ session }) => ({
      xp: 35,
      currency: 15,
      deltas: [{ domain: 'Memory', delta: 12 }],
    }),
  };
}

function makeSession(
  id: string,
  gameId: string,
  overrides: Partial<GameSessionRecord> = {},
): GameSessionRecord {
  return {
    id,
    gameId,
    gameVersion: 1,
    generatorVersion: 1,
    scoringVersion: 1,
    seed: 101,
    difficulty: { level: 'normal' },
    rawResult: { score: 92 },
    normalizedResult: 0.92,
    xp: 10,
    startedAt: T0,
    completedAt: T0 + 15_000,
    durationMs: 15_000,
    ...overrides,
  };
}

/**
 * Wraps a real SQLiteAdapter and throws when a SQL statement matching
 * `failOnSqlPattern` executes inside a transaction, proving full rollback.
 */
class PatternFaultAdapter implements SQLiteAdapter {
  public faulted = false;
  constructor(
    private readonly inner: SQLiteAdapter,
    private readonly failOnSqlPattern: RegExp,
  ) {}

  exec(sql: string): Promise<void> {
    return this.inner.exec(sql);
  }

  run(sql: string, params: SQLiteValue[] = []): Promise<SQLiteRunResult> {
    if (!this.faulted && this.failOnSqlPattern.test(sql)) {
      this.faulted = true;
      throw new Error(`injected fault on SQL: ${sql.slice(0, 60)}`);
    }
    return this.inner.run(sql, params);
  }

  get<T>(sql: string, params: SQLiteValue[] = []): Promise<T | null> {
    return this.inner.get<T>(sql, params);
  }

  all<T>(sql: string, params: SQLiteValue[] = []): Promise<T[]> {
    return this.inner.all<T>(sql, params);
  }

  transaction<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> {
    const outer = this;
    return this.inner.transaction((realTxn) =>
      fn(
        new (class implements SQLiteAdapter {
          exec = (s: string) => realTxn.exec(s);
          get = <R>(s: string, p?: SQLiteValue[]) => realTxn.get<R>(s, p);
          all = <R>(s: string, p?: SQLiteValue[]) => realTxn.all<R>(s, p);
          transaction = <R>(nested: (t: SQLiteAdapter) => Promise<R>) =>
            realTxn.transaction(nested);
          close = () => realTxn.close();
          run = (s: string, p: SQLiteValue[] = []) => {
            if (!outer.faulted && outer.failOnSqlPattern.test(s)) {
              outer.faulted = true;
              throw new Error(`injected fault on SQL: ${s.slice(0, 60)}`);
            }
            return realTxn.run(s, p);
          };
        })(),
      ),
    );
  }

  close(): Promise<void> {
    return this.inner.close();
  }
}

describe('SessionRepository.completeSession atomic workout advance (083 Task 1.1)', () => {
  let adapter: SQLiteAdapter;
  let workouts: WorkoutRepository;
  let sessions: SessionRepository;
  let ledger: LedgerRepository;
  let ratings: RatingRepository;

  beforeEach(async () => {
    adapter = await createMigratedDb();
    workouts = new WorkoutRepository(adapter, () => T0);
    sessions = new SessionRepository(adapter, () => T0 + 20_000, makeRatingService());
    ledger = new LedgerRepository(adapter, () => T0);
    ratings = new RatingRepository(adapter, () => T0);
  });

  afterEach(async () => {
    await adapter.close();
  });

  it('commits session, ratings, currency ledger, and workout advance atomically in one transaction', async () => {
    await workouts.getOrCreate(DAY, { gameIds: GAMES, seedVersion: 4 });

    const res = await sessions.completeSession({
      session: makeSession('sess-leg-0', GAMES[0], {
        workoutProvenance: { instanceKey: DAY, legIndex: 0, gameId: GAMES[0] },
      }),
    });

    expect(res.workoutAdvance?.advanced).toBe(true);
    expect(res.workoutAdvance?.instance).toMatchObject({
      date: DAY,
      currentIndex: 1,
      status: 'active',
    });
    expect(res.completionOutcome?.workoutAdvance).toEqual(res.workoutAdvance);

    // Durable DB agrees across all tables.
    expect(await sessions.getById('sess-leg-0')).not.toBeNull();
    expect(await ledger.getBalance()).toBe(15);
    expect(await ledger.getByOperation('gameplay:sess-leg-0')).toMatchObject({
      amount: 15,
      reason: 'gameplay',
      sessionId: 'sess-leg-0',
    });
    const memoryRating = (await ratings.getRatings()).find((r) => r.domain === 'Memory');
    expect(memoryRating?.rating).toBe(1012);
    expect(await workouts.getByDate(DAY)).toMatchObject({
      currentIndex: 1,
      status: 'active',
    });
  });

  it('also advances atomically when provenance is supplied via rawResult.workoutProvenance and completes on final leg', async () => {
    await workouts.getOrCreate(DAY, { gameIds: [GAMES[0]], seedVersion: 4 });

    const res = await sessions.completeSession({
      session: makeSession('sess-final', GAMES[0], {
        rawResult: {
          score: 100,
          workoutProvenance: { instanceKey: DAY, legIndex: 0, gameId: GAMES[0] },
        },
      }),
    });

    expect(res.workoutAdvance?.advanced).toBe(true);
    expect(res.workoutAdvance?.instance).toMatchObject({
      date: DAY,
      currentIndex: 1,
      status: 'completed',
    });
    expect((await workouts.getByDate(DAY))?.status).toBe('completed');
  });

  it('rolls back session, ratings, currency, and workout advance together on injected fault, with zero duplicate credits on retry', async () => {
    await workouts.getOrCreate(DAY, { gameIds: GAMES, seedVersion: 4 });

    // Fault right at the workout_instances UPDATE inside the shared transaction.
    const faultAdapter = new PatternFaultAdapter(adapter, /UPDATE workout_instances/i);
    const faultSessions = new SessionRepository(
      faultAdapter,
      () => T0 + 20_000,
      makeRatingService(),
    );

    const payload = makeSession('sess-fault-retry', GAMES[0], {
      workoutProvenance: { instanceKey: DAY, legIndex: 0, gameId: GAMES[0] },
    });

    await expect(faultSessions.completeSession({ session: payload })).rejects.toThrow(
      /injected fault/,
    );
    expect(faultAdapter.faulted).toBe(true);

    // Every single write must have rolled back.
    expect(await sessions.getById('sess-fault-retry')).toBeNull();
    expect(await ledger.getBalance()).toBe(0);
    expect(await ledger.getByOperation('gameplay:sess-fault-retry')).toBeNull();
    expect(await ratings.getRatings()).toHaveLength(0);
    expect(await workouts.getByDate(DAY)).toMatchObject({
      currentIndex: 0,
      status: 'active',
    });

    // Retry commits cleanly once.
    const retry = await faultSessions.completeSession({ session: payload });
    expect(retry.workoutAdvance?.advanced).toBe(true);
    expect(retry.balance).toBe(15);
    expect(await sessions.getById('sess-fault-retry')).not.toBeNull();
    expect(await ledger.getBalance()).toBe(15);
    expect(await workouts.getByDate(DAY)).toMatchObject({
      currentIndex: 1,
      status: 'active',
    });

    // Duplicate replay of the same session id is a strict no-op: zero double credits, zero double advance.
    const duplicate = await faultSessions.completeSession({ session: payload });
    expect(duplicate.ledgerEntry).toBeNull();
    expect(duplicate.workoutAdvance).toBeUndefined();
    expect(await ledger.getBalance()).toBe(15);
    expect(await ledger.list()).toHaveLength(1);
    expect(await workouts.getByDate(DAY)).toMatchObject({
      currentIndex: 1,
      status: 'active',
    });
  });

  it('keeps standalone sessions untouched without advancing any workout', async () => {
    await workouts.getOrCreate(DAY, { gameIds: GAMES, seedVersion: 4 });

    const standalone = await sessions.completeSession({
      session: makeSession('sess-standalone', GAMES[0]),
    });

    expect(standalone.workoutAdvance).toBeUndefined();
    expect(standalone.balance).toBe(15);
    expect(await workouts.getByDate(DAY)).toMatchObject({
      currentIndex: 0,
      status: 'active',
    });
  });
});
