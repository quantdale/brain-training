/**
 * useWorkout hook tests (006R task 6.2 / 6.5).
 *
 * Exercises the durable workout context end-to-end against the real
 * AppDatabase (node-backed via the jest setup's expo→node adapter): the
 * instance loads/creates on mount, reroll persists the attempt count and is
 * transactional, and advance moves the resume index and persists it.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { getDb, initDatabase, resetDatabaseForTests, WorkoutWriteConflictError } from '@/db';
import * as economy from '@/db/economy';
import { registry } from '@/registry/registry.generated';
import { registerGameDefinitions } from '@/registry/registry';
import { localDateString } from '@/workout/today';
import { RerollReconciliationError, useWorkout } from '@/workout/use-workout';

describe('useWorkout (task 6.2 / 6.5)', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
    await initDatabase();
    // The root layout normally registers the catalog during bootstrap; the
    // hook depends on it for selection, so register it here.
    registerGameDefinitions(registry);
  });

  it('loads/creates today’s persisted instance on mount', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );

    await waitFor(() => expect(result.current.instance).not.toBeNull());
    expect(result.current.instance?.status).toBe('active');
    expect(result.current.instance?.gameIds.length).toBeGreaterThan(0);
    expect(result.current.currentGameId).toBe(result.current.instance?.gameIds[0] ?? null);
  });

  it('persists reroll attempts and debits currency on the paid reroll', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 1000 }),
    );
    await waitFor(() => expect(result.current.instance).not.toBeNull());

    // Seed the coin ledger so the paid reroll can actually debit.
    await getDb().ledger.append({ amount: 1000, reason: 'seed' });

    // First reroll is free (constitution §14); second reroll costs 25 coins.
    await act(async () => {
      await result.current.reroll();
    });
    await act(async () => {
      await result.current.reroll();
    });

    await waitFor(() => expect(result.current.instance!.rerollAttempt).toBe(2));

    // Persisted in the store, not just local state.
    const persisted = await getDb().workouts.getByDate(localDateString());
    expect(persisted?.rerollAttempt).toBe(2);
    // Still a full four-game selection after reroll.
    expect(persisted?.gameIds).toHaveLength(4);
    // First reroll free; second reroll cost 25 (balance 1000 - 25).
    expect(await getDb().ledger.getBalance()).toBe(975);
  });

  it('advances the resume index and persists it', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.instance).not.toBeNull());

    // 056: the hook no longer exposes the unconditional `advance()` bypass;
    // explicit progress moves through the db primitive, and the hook
    // re-reads via `refresh()`.
    await act(async () => {
      await getDb().workouts.advance(localDateString());
      await result.current.refresh();
    });
    await act(async () => {
      await getDb().workouts.advance(localDateString());
      await result.current.refresh();
    });

    await waitFor(() => expect(result.current.instance!.currentIndex).toBe(2));

    const persisted = await getDb().workouts.getByDate(localDateString());
    expect(persisted?.currentIndex).toBe(2);
  });

  it('059: a conflicted reroll refreshes and propagates instead of silently overwriting', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.instance).not.toBeNull());

    // First reroll is free: force the CAS to lose once.
    const apply = jest.spyOn(getDb().workouts, 'applyReroll');
    apply.mockRejectedValueOnce(
      new WorkoutWriteConflictError(localDateString()),
    );
    try {
      await act(async () => {
        await expect(result.current.reroll()).rejects.toThrow(
          WorkoutWriteConflictError,
        );
      });
    } finally {
      apply.mockRestore();
    }
    // The hook re-read the true row (still attempt 0) and stayed usable:
    // a retry from the fresh read commits.
    await waitFor(() =>
      expect(result.current.instance!.rerollAttempt).toBe(0),
    );
    await act(async () => {
      await result.current.reroll();
    });
    await waitFor(() =>
      expect(result.current.instance!.rerollAttempt).toBe(1),
    );
  });

  it('PR-06: clears retained workout state on authoritative null after Wipe/Replace and ignores stale reads', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('present'));
    const loadedInstance = result.current.instance!;
    expect(loadedInstance).not.toBeNull();

    // Simulate a slow stale refresh racing against a newer Wipe/Replace refresh.
    let resolveStale!: (value: typeof loadedInstance | null) => void;
    const stalePromise = new Promise<typeof loadedInstance | null>((resolve) => {
      resolveStale = resolve;
    });
    const getByDateSpy = jest.spyOn(getDb().workouts, 'getByDate');
    getByDateSpy.mockReturnValueOnce(stalePromise);
    try {
      // Kick off the slow read first (generation N).
      await act(async () => {
        result.current.refresh();
      });

      // Wipe today's workout row in SQLite, then issue a newer refresh (generation N+1).
      await getDb().rawExec(
        `DELETE FROM workout_instances WHERE date = '${localDateString()}'`,
      );
      await act(async () => {
        result.current.refresh();
      });
      await waitFor(() => {
        expect(result.current.loadStatus).toBe('absent');
        expect(result.current.instance).toBeNull();
      });

      // Now the stale read resolves with the old wiped instance — must be ignored!
      await act(async () => {
        resolveStale(loadedInstance);
        await Promise.resolve();
      });
      expect(result.current.loadStatus).toBe('absent');
      expect(result.current.instance).toBeNull();
    } finally {
      getByDateSpy.mockRestore();
    }
  });

  it('PR-06: jumpToLeg returns the committed workout instance tuple', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('present'));

    const committed = await act(async () => result.current.jumpToLeg(2));
    expect(committed).not.toBeNull();
    expect(committed?.currentIndex).toBe(2);
    expect(committed?.skippedIndices).toEqual([0, 1]);
    expect(result.current.instance?.currentIndex).toBe(2);
  });

  it('PR-07: paid reroll returns durable receipt and reconciles by intentId on post-commit lost-ack', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 1000 }),
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('present'));
    await getDb().ledger.append({ amount: 1000, reason: 'seed' });

    // Free first reroll returns receipt with 0 chargedCoins.
    const freeReceipt = await act(async () => result.current.reroll());
    expect(freeReceipt?.chargedCoins).toBe(0);
    expect(freeReceipt?.intentId).toBeNull();
    expect(freeReceipt?.instance?.rerollAttempt).toBe(1);

    // Second reroll (paid: 25 coins): simulate lost-ack where paidReroll commits
    // to SQLite and then rejects with an uncertain transport/post-commit error.
    const realPaidReroll = economy.paidReroll;
    const paidSpy = jest.spyOn(economy, 'paidReroll').mockImplementationOnce(
      async (db, input) => {
        await realPaidReroll(db, input);
        throw new Error('simulated post-commit lost acknowledgement');
      },
    );
    try {
      const reconciled = await act(async () => result.current.reroll());
      expect(reconciled).not.toBeNull();
      expect(reconciled?.intentId).toBe(`workout-reroll:${localDateString()}:2`);
      expect(reconciled?.chargedCoins).toBe(25);
      expect(reconciled?.instance?.rerollAttempt).toBe(2);
    } finally {
      paidSpy.mockRestore();
    }
    expect(await getDb().ledger.getBalance()).toBe(975);

    // Third reroll (paid: 50 coins): simulate post-commit lost-ack AND follow-up
    // getByDate failure — must throw RerollReconciliationError (coins WERE spent,
    // never claiming "Your coins were not spent").
    const paidSpy2 = jest.spyOn(economy, 'paidReroll').mockImplementationOnce(
      async (db, input) => {
        await realPaidReroll(db, input);
        throw new Error('simulated post-commit failure');
      },
    );
    // First call inside reroll() reads current row; second call is the reconciliation read.
    const realGetByDate = getDb().workouts.getByDate.bind(getDb().workouts);
    const readSpy = jest.spyOn(getDb().workouts, 'getByDate');
    readSpy
      .mockImplementationOnce((d) => realGetByDate(d))
      .mockRejectedValueOnce(new Error('disk busy on follow-up read'));
    try {
      await act(async () => {
        await expect(result.current.reroll()).rejects.toBeInstanceOf(
          RerollReconciliationError,
        );
      });
    } finally {
      paidSpy2.mockRestore();
      readSpy.mockRestore();
    }
  });

  it('PR-08: waits for evidenceReady before creating an unpersisted daily plan using Workout Engine v4', async () => {
    const initialProps = {
      domainRatings: [] as { domain: string; rating: number; sessions?: number; updatedAt?: number }[],
      recentGameIds: [] as string[],
      balance: 0,
      evidenceReady: false,
    };
    const { result, rerender } = await renderHook(
      (props: typeof initialProps) => useWorkout(props),
      { initialProps },
    );

    // Flush effects while evidenceReady is false: no row should be created yet.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(result.current.loadStatus).toBe('loading');
    expect(result.current.instance).toBeNull();
    expect(await getDb().workouts.getByDate(localDateString())).toBeNull();

    // Once real ratings finish loading, evidenceReady flips true and creates
    // today's plan using Workout Engine v4 (seedVersion === 4).
    await act(async () => {
      rerender({
        domainRatings: [
          { domain: 'Memory', rating: 750, sessions: 4, updatedAt: Date.now() },
          { domain: 'Logic', rating: 1200, sessions: 5, updatedAt: Date.now() },
        ],
        recentGameIds: [],
        balance: 0,
        evidenceReady: true,
      });
    });

    await waitFor(() => expect(result.current.loadStatus).toBe('present'));
    const created = await getDb().workouts.getByDate(localDateString());
    expect(created).not.toBeNull();
    expect(created?.seedVersion).toBe(4);
    expect(created?.metadata?.inputs?.domainRatings).toMatchObject({
      Memory: 750,
      Logic: 1200,
    });
  });
});
