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
import { registry } from '@/registry/registry.generated';
import { registerGameDefinitions } from '@/registry/registry';
import { localDateString } from '@/workout/today';
import { useWorkout } from '@/workout/use-workout';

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

  it('persists free V4 shuffle attempts without debiting coins even with zero balance', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.instance).not.toBeNull());

    // Seed the coin ledger to prove zero coins are debited on repeated shuffles.
    await getDb().ledger.append({ amount: 1000, reason: 'seed' });

    expect(result.current.rerollCostNow).toBe(0);
    expect(result.current.canReroll).toBe(true);

    const r1 = await act(async () => result.current.reroll());
    expect(r1?.chargedCoins).toBe(0);
    expect(r1?.intentId).toBeNull();
    expect(r1?.instance?.metadata?.reasons?.map((r) => r.gameId)).toEqual(
      r1?.instance?.gameIds,
    );

    // Second shuffle is ALSO free (zero coins deducted, no coin gate).
    expect(result.current.rerollCostNow).toBe(0);
    expect(result.current.canReroll).toBe(true);
    const r2 = await act(async () => result.current.reroll());
    expect(r2?.chargedCoins).toBe(0);
    expect(r2?.intentId).toBeNull();

    await waitFor(() => expect(result.current.instance!.rerollAttempt).toBe(2));

    // Persisted in the store, not just local state.
    const persisted = await getDb().workouts.getByDate(localDateString());
    expect(persisted?.rerollAttempt).toBe(2);
    expect(persisted?.gameIds).toHaveLength(4);
    // Zero coins debited across both shuffles.
    expect(await getDb().ledger.getBalance()).toBe(1000);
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

  it('switches an unstarted daily workout between Quick (2) and Classic (4) without burning a shuffle', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('present'));
    expect(result.current.ritualLength).toBe('standard');
    expect(result.current.canChangeRitualLength).toBe(true);
    expect(result.current.instance?.gameIds).toHaveLength(4);

    // Switch to Quick (2 games)
    const quick = await act(async () => result.current.setRitualLength('short'));
    expect(quick?.gameIds).toHaveLength(2);
    expect(quick?.rerollAttempt).toBe(0);
    expect(quick?.metadata?.length).toBe('short');
    expect(quick?.metadata?.reasons?.map((r) => r.gameId)).toEqual(quick?.gameIds);
    expect(result.current.ritualLength).toBe('short');
    expect(result.current.instance?.gameIds).toHaveLength(2);

    // Shuffling a Quick workout preserves its 2-game length
    const shuffledQuick = await act(async () => result.current.reroll());
    expect(shuffledQuick?.instance?.gameIds).toHaveLength(2);
    expect(shuffledQuick?.instance?.rerollAttempt).toBe(1);

    // Switch back to Classic (4 games)
    const classic = await act(async () => result.current.setRitualLength('standard'));
    expect(classic?.gameIds).toHaveLength(4);
    expect(classic?.rerollAttempt).toBe(1);
    expect(result.current.ritualLength).toBe('standard');

    // Once leg 1 starts/advances, resizing is locked
    await act(async () => {
      await getDb().workouts.advance(localDateString());
      result.current.refresh();
    });
    await waitFor(() => expect(result.current.instance?.currentIndex).toBe(1));
    expect(result.current.canChangeRitualLength).toBe(false);
    const locked = await act(async () => result.current.setRitualLength('short'));
    expect(locked).toBeNull();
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
