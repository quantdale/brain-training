/**
 * `useWorkout` — durable daily-workout context (006R task 6.2 / 6.5 / 6.6).
 *
 * Wraps the `WorkoutRepository` (persistent instance) and the pure
 * personalization layer. On mount it loads-or-creates today's instance (seeding
 * the selection when absent) so the workout survives restart/resume. Reroll is
 * transactional: the currency debit and the workout transition commit together
 * via `paidReroll` (the free first reroll omits the debit). The result screen
 * uses the provenance-checked `WorkoutRepository.advanceForSession` via
 * `advanceWorkoutForSession`; no UI-reachable path advances a leg without
 * proving session ownership (056 — the old hook-level `advance` bypass was
 * removed).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { SQLiteAdapter } from "@/db/adapter";
import {
  getDb,
  type AppDatabase,
  WorkoutRepository,
  WorkoutWriteConflictError,
  type WorkoutInstance,
} from "@/db";
import { InsufficientFundsError, paidReroll } from "@/db/economy";
import { emitWorkoutChanged, onWorkoutChanged } from "./events";
import {
  createWorkoutMetadata,
  dailySelectionSeed,
  WORKOUT_SELECTION_SEED_VERSION,
} from "./metadata";
import type { DomainRating } from "@/workout/personalize";
import {
  buildWorkoutV3Context,
  orderDailyBySignals,
  selectWeightedDailyWorkout,
} from "./v3";
import { eligibleGameIds, eligibleGames } from "@/workout/reconcile";
import {
  canSkipLeg,
  skipsRemaining as countSkipsRemaining,
  skipUnavailableReason,
} from "@/workout/skip";
import { localDateString, previousDate } from "@/workout/today";
import {
  canAffordReroll,
  MAX_REROLLS_PER_DAY,
  nextWorkoutAfterReroll,
  rerollCost,
} from "@/workout/reroll";

/**
 * Explicit workout load state union (PR-06).
 * Distinguishes loading, loaded-present, authoritative loaded-absent (e.g.
 * after Wipe/Replace), and failed reads, tagged with a monotonic generation
 * so stale async reads can never overwrite newer state.
 */
export type WorkoutLoadState =
  | { status: "loading"; instance: null; generation: number }
  | { status: "present"; instance: WorkoutInstance; generation: number }
  | { status: "absent"; instance: null; generation: number }
  | { status: "error"; instance: null; generation: number };

/** Durable receipt returned by `useWorkout().reroll()` (PR-07). */
export interface RerollReceipt {
  intentId: string | null;
  chargedCoins: number;
  instance: WorkoutInstance | null;
}

/**
 * Thrown when a paid reroll committed its currency debit (proven by the
 * durable ledger entry for `intentId`), so coins WERE spent, even though a
 * follow-up read could not materialize the updated workout row (PR-07).
 */
export class RerollReconciliationError extends Error {
  readonly intentId: string;
  readonly chargedCoins: number;

  constructor(intentId: string, chargedCoins: number, cause?: unknown) {
    super(
      `Your reroll was applied (${chargedCoins} coins spent), but the updated workout could not be read. Refresh to see your updated workout.`,
    );
    this.name = "RerollReconciliationError";
    this.intentId = intentId;
    this.chargedCoins = chargedCoins;
    if (cause !== undefined) {
      (this as { cause?: unknown }).cause = cause;
    }
  }
}

export interface UseWorkoutResult {
  instance: WorkoutInstance | null;
  /** Explicit load state union with monotonic generation (PR-06). */
  loadState: WorkoutLoadState;
  /** Explicit load status (`'loading' | 'present' | 'absent' | 'error'`). */
  loadStatus: WorkoutLoadState["status"];
  /** Game id at the current (resume) position, or null when not loaded. */
  currentGameId: string | null;
  progress: { current: number; total: number };
  status: "loading" | "active" | "completed";
  /** True when the load-or-create pass failed (instance stays null). */
  loadFailed: boolean;
  /** Coin cost of the next reroll (0 = first/free). */
  rerollCostNow: number;
  canReroll: boolean;
  rerollExhausted: boolean;
  /** Apply a reroll (persisted + currency-debited when paid). */
  reroll: () => Promise<RerollReceipt | null>;
  /**
   * Skip the current leg (free, persisted as `skipped`, no rewards). Refuses
   * when the allowance is exhausted or the last leg is current — see
   * `workout/skip.ts` for the rule and `skipUnavailableReason` for the copy.
   */
  skipCurrentLeg: () => Promise<void>;
  /**
   * Jump to a later leg (073 §4): records the unplayed prefix as `skipped`
   * and moves the resume position in one write, so the launch tuple handed to
   * the game is true against the durable row instead of claiming a leg the
   * row does not own. Returns the committed workout instance (PR-06).
   */
  jumpToLeg: (targetIndex: number) => Promise<WorkoutInstance | null>;
  /** Skips still available in this workout (the final leg is never skippable). */
  skipsRemaining: number;
  /** True when `skipCurrentLeg` is currently allowed. */
  canSkip: boolean;
  /** Player-facing reason skip is unavailable, or null when it is available. */
  skipUnavailableReason: string | null;
  /** Re-read the persisted instance (call when the screen regains focus). */
  refresh: () => void;
  /** Re-run the failed load-or-create pass. */
  retry: () => void;
}

export function useWorkout(args: {
  domainRatings: DomainRating[];
  recentGameIds: string[];
  balance: number;
  /**
   * When false, an already-persisted daily workout may still be loaded, but
   * creating a brand-new unpersisted plan waits until domainRatings and
   * recentGameIds have finished loading (PR-08). Defaults to true.
   */
  evidenceReady?: boolean;
}): UseWorkoutResult {
  const [loadState, setLoadState] = useState<WorkoutLoadState>({
    status: "loading",
    instance: null,
    generation: 0,
  });
  const [reloadKey, setReloadKey] = useState(0);
  const date = localDateString();
  const evidenceReady = args.evidenceReady ?? true;

  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const nextGeneration = useCallback((): number => {
    generationRef.current += 1;
    return generationRef.current;
  }, []);

  const commitIfCurrent = useCallback(
    (generation: number, next: WorkoutLoadState) => {
      if (!mountedRef.current || generation !== generationRef.current) {
        return;
      }
      setLoadState(next);
    },
    [],
  );

  // Latest args without retriggering the load effect on every render (the caller
  // may pass fresh array literals each render, which would otherwise loop).
  const argsRef = useRef(args);
  useEffect(() => {
    argsRef.current = args;
  }, [args]);

  useEffect(() => {
    let cancelled = false;
    const gen = nextGeneration();
    (async () => {
      const db = getDb();
      const { domainRatings, recentGameIds } = argsRef.current;
      // Reconcile against the current eligible catalog so a stored instance
      // that references retired/renamed game ids (catalog drift between
      // sessions, other workers' catalog expansion) is repaired in place
      // instead of crashing or launching a dead game (Queue A).
      const reconciled = await db.workouts.reconcile(date, eligibleGameIds());
      if (reconciled) {
        if (!cancelled) {
          commitIfCurrent(gen, {
            status: "present",
            instance: reconciled,
            generation: gen,
          });
        }
        return;
      }
      // PR-08: Do not create an unpersisted daily workout plan from unloaded
      // empty ratings/recency; wait until evidenceReady becomes true.
      if (!evidenceReady) {
        if (!cancelled) {
          commitIfCurrent(gen, {
            status: "loading",
            instance: null,
            generation: gen,
          });
        }
        return;
      }
      // Inject the wall clock ONCE at creation time and share it between the
      // selection and its recorded reasons, so stale domains
      // (constitution §15) surface after weak ones and both computations
      // agree on staleness classification. The pure layer never reads the
      // clock itself; the value is captured here so the selection stays
      // stable for the rest of the day.
      const nowMs = Date.now();
      // Workout V4 evidence (ADR-0009): lifetime per-game aggregates plus a
      // bounded page of recent normalized sessions feed weighted domain
      // membership selection and signal-ranked ordering.
      const [aggregates, recentSessions, yesterdayWorkout] = await Promise.all([
        db.sessions.getAggregates(nowMs),
        db.sessions.listSummaries({ limit: 20, toMs: nowMs }),
        db.workouts.getByDate(previousDate(date)).catch(() => null),
      ]);
      const v3Context = buildWorkoutV3Context({
        ratings: domainRatings,
        aggregates,
        recentSessions,
        nowMs,
      });
      // Workout Engine v4 (PR-08 / ADR-0009): select weighted daily members
      // reflecting weak/undertrained/stale domains and avoid yesterday's
      // actual persisted workout rather than an unweighted fallback.
      const pool = eligibleGames();
      const poolById = new Map(pool.map((g) => [g.id, g]));
      const previousGames = yesterdayWorkout?.gameIds
        .map((id) => poolById.get(id))
        .filter((g): g is NonNullable<typeof g> => g !== undefined);
      const weighted = selectWeightedDailyWorkout({
        games: pool,
        date,
        context: v3Context,
        ...(previousGames && previousGames.length > 0 ? { previousGames } : {}),
      });
      const seed = weighted.games;
      const reasons = weighted.reasons;
      const created = await db.workouts.getOrCreate(
        date,
        {
          gameIds: seed.map((g) => g.id),
          seedVersion: weighted.engineVersion ?? WORKOUT_SELECTION_SEED_VERSION,
        },
        // V3/V4 metadata (versioned; see metadata.ts). Persisted when the schema
        // carries the optional metadata_json column, dropped silently on
        // legacy schemas — the daily selection itself is unchanged.
        createWorkoutMetadata({
          kind: "daily",
          templateId: "daily-mix",
          length: "standard",
          focus: null,
          inputs: {
            domainRatings: Object.fromEntries(
              domainRatings.map((entry) => [entry.domain, entry.rating]),
            ),
            recentGameIds: [...recentGameIds],
            seed: dailySelectionSeed(date, 0),
            aggregates: aggregates.map(
              ({ gameId, count, avgNormalized, bestNormalized, lastCompletedAt }) => ({
                gameId,
                count,
                avgNormalized,
                bestNormalized,
                lastCompletedAt,
              }),
            ),
            recentSessions: recentSessions.map(
              ({ gameId, normalizedResult, completedAt }) => ({
                gameId,
                normalizedResult,
                completedAt,
              }),
            ),
            nowMs,
          },
          selectionVersion: weighted.engineVersion ?? WORKOUT_SELECTION_SEED_VERSION,
          reasons,
        }),
      );
      if (!cancelled) {
        commitIfCurrent(gen, {
          status: "present",
          instance: created,
          generation: gen,
        });
      }
    })().catch((error) => {
      console.error("[workout] load failed", error);
      // Surface the failure to the owner (Home) instead of pretending the day
      // has no plan: with a real catalog installed, "no plan yet" is wrong.
      if (!cancelled) {
        commitIfCurrent(gen, {
          status: "error",
          instance: null,
          generation: gen,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [date, reloadKey, evidenceReady, nextGeneration, commitIfCurrent]);

  /** Re-run the load-or-create pass after a failure (clears the error state). */
  const retry = useCallback(() => {
    const gen = nextGeneration();
    setLoadState({ status: "loading", instance: null, generation: gen });
    setReloadKey((key) => key + 1);
  }, [nextGeneration]);

  // Re-read the instance on demand (e.g. when the owning screen regains focus)
  // so an advance made on another screen (the result screen) is reflected
  // without a remount. Authoritative `null` (e.g. after Wipe/Replace) ALWAYS
  // clears retained workout state instead of keeping stale legs (PR-06).
  const refresh = useCallback(() => {
    const gen = nextGeneration();
    let db: AppDatabase;
    try {
      db = getDb();
    } catch {
      commitIfCurrent(gen, { status: "absent", instance: null, generation: gen });
      return;
    }
    db.workouts
      .getByDate(date)
      .then((inst) => {
        if (inst) {
          commitIfCurrent(gen, {
            status: "present",
            instance: inst,
            generation: gen,
          });
        } else {
          commitIfCurrent(gen, {
            status: "absent",
            instance: null,
            generation: gen,
          });
        }
      })
      .catch(() => {
        commitIfCurrent(gen, {
          status: "error",
          instance: null,
          generation: gen,
        });
      });
  }, [date, nextGeneration, commitIfCurrent]);

  const instance = loadState.instance;
  const loadFailed = loadState.status === "error";

  const rerollAttempt = instance?.rerollAttempt ?? 0;
  const rerollCostNow = rerollCost(rerollAttempt);
  const rerollExhausted = rerollAttempt >= MAX_REROLLS_PER_DAY;
  const canReroll =
    !rerollExhausted && canAffordReroll(args.balance, rerollAttempt);

  // 073 §3 — skip is free and bounded by `workout/skip.ts`. The allowance is
  // derived from the same persisted instance the screen renders, so the
  // control and the rule can never disagree.
  const skipsRemaining = instance ? countSkipsRemaining(instance) : 0;
  const canSkip = instance ? canSkipLeg(instance) : false;
  const skipUnavailable = instance ? skipUnavailableReason(instance) : null;

  const skipCurrentLeg = useCallback(async () => {
    const db = getDb();
    const current = await db.workouts.getByDate(date);
    // Defense in depth beyond the Home screen's disabled control: the rule is
    // re-checked against the FRESH row here, so a stale render can never skip
    // the final leg (which would let a workout complete with zero play).
    if (!current || !canSkipLeg(current)) {
      throw new Error(
        (current && skipUnavailableReason(current)) ||
          "This workout game cannot be skipped",
      );
    }
    const targetIndex = current.currentIndex + 1;
    const updated = await db.workouts.skipToLeg(date, targetIndex);
    const gen = nextGeneration();
    if (updated) {
      commitIfCurrent(gen, { status: "present", instance: updated, generation: gen });
    } else {
      commitIfCurrent(gen, { status: "absent", instance: null, generation: gen });
    }
    emitWorkoutChanged();
  }, [date, nextGeneration, commitIfCurrent]);

  const jumpToLeg = useCallback(
    async (targetIndex: number): Promise<WorkoutInstance | null> => {
      const db = getDb();
      // The repository validates the target against the FRESH row (a jump may
      // never consume the final leg or move backwards) and records the skipped
      // prefix in the same conditional write as the position move.
      const updated = await db.workouts.skipToLeg(date, targetIndex);
      const gen = nextGeneration();
      if (updated) {
        commitIfCurrent(gen, { status: "present", instance: updated, generation: gen });
      } else {
        commitIfCurrent(gen, { status: "absent", instance: null, generation: gen });
      }
      emitWorkoutChanged();
      return updated;
    },
    [date, nextGeneration, commitIfCurrent],
  );

  const reroll = useCallback(async (): Promise<RerollReceipt | null> => {
    const db = getDb();
    const { domainRatings, recentGameIds } = argsRef.current;
    const current = await db.workouts.getByDate(date);
    // Refuse when the day is exhausted (cap) or the workout is already
    // completed: rerolling a completed instance would replace nothing (the
    // whole list is the completed prefix) yet still debit coins — defense in
    // depth beyond the Home screen's disabled button.
    if (
      !current ||
      current.status !== "active" ||
      current.rerollAttempt >= MAX_REROLLS_PER_DAY
    ) {
      return null;
    }
    const nextAttempt = current.rerollAttempt + 1;
    // Exclude the already-completed prefix so a reroll after partial
    // completion never reintroduces a game the player has already finished
    // (Queue A: reroll replacing already-played games).
    const completedPrefix = current.gameIds.slice(0, current.currentIndex);
    const nowMs = Date.now();
    const selectionBase = nextWorkoutAfterReroll(
      eligibleGames(),
      date,
      domainRatings,
      recentGameIds,
      current.rerollAttempt,
      completedPrefix,
      { nowMs },
    );
    // V3: rank the fresh members by current evidence so a paid reroll buys
    // the most relevant remaining games first (same signals as creation).
    const [aggregates, recentSessions] = await Promise.all([
      db.sessions.getAggregates(nowMs),
      db.sessions.listSummaries({ limit: 20, toMs: nowMs }),
    ]);
    const selection = orderDailyBySignals(
      selectionBase,
      buildWorkoutV3Context({
        ratings: domainRatings,
        aggregates,
        recentSessions,
        nowMs,
      }),
    );
    // `applyReroll` is POSITION-based: it keeps game_ids [0, currentIndex)
    // verbatim and replaces [currentIndex, len) with
    // `newGameIds.slice(currentIndex)` (006R task 6.6). The reroll selector
    // returns FRESH games only (the played prefix went in as `exclude`), so
    // feed it the positional form — the played prefix as placeholders plus the
    // fresh selection truncated to the remaining slots. Passing the bare
    // fresh list would slice off its first `currentIndex` games on every
    // post-completion reroll (campaign 011 W07 regression).
    const playedSet = new Set(completedPrefix);
    const remainingSlots = Math.max(
      0,
      current.gameIds.length - current.currentIndex,
    );
    const freshIds = selection
      .map((game) => game.id)
      .filter((id) => !playedSet.has(id))
      .slice(0, remainingSlots);
    const ids = [...current.gameIds.slice(0, current.currentIndex), ...freshIds];
    const cost = rerollCost(current.rerollAttempt);
    // 059: the CAS baseline is the row this reroll selected from, so a
    // concurrent advance/reroll between selection and write loses loudly.
    const baseline = {
      rerollAttempt: current.rerollAttempt,
      currentIndex: current.currentIndex,
      gameIds: current.gameIds,
    };

    // 059 / PR-07: a concurrent advance/reroll between our read and the write
    // loses loudly (WorkoutWriteConflictError). For paid rerolls, return the
    // committed durable receipt directly from the write and reconcile by
    // `intentId` on uncertain errors so we never falsely claim "Your coins were
    // not spent" after a committed debit.
    const intentId = cost > 0 ? `workout-reroll:${date}:${nextAttempt}` : null;
    try {
      if (cost > 0) {
        const receipt = await paidReroll<WorkoutInstance>(db, {
          cost,
          reason: "workout-reroll",
          operationId: intentId,
          mutateWorkout: (txn: SQLiteAdapter) =>
            new WorkoutRepository(txn).applyReroll(date, ids, nextAttempt, baseline),
        });
        const committed =
          receipt.instance ?? (await db.workouts.getByDate(date).catch(() => null));
        const gen = nextGeneration();
        if (committed) {
          commitIfCurrent(gen, {
            status: "present",
            instance: committed,
            generation: gen,
          });
        }
        emitWorkoutChanged();
        return {
          intentId: receipt.intentId,
          chargedCoins: receipt.chargedCoins,
          instance: committed,
        };
      }
      const committed = await db.workouts.applyReroll(
        date,
        ids,
        nextAttempt,
        baseline,
      );
      const gen = nextGeneration();
      commitIfCurrent(gen, {
        status: "present",
        instance: committed,
        generation: gen,
      });
      emitWorkoutChanged();
      return {
        intentId: null,
        chargedCoins: 0,
        instance: committed,
      };
    } catch (error) {
      if (error instanceof WorkoutWriteConflictError) {
        refresh();
        throw error;
      }
      if (error instanceof InsufficientFundsError) {
        throw error;
      }
      if (intentId) {
        // PR-07: reconcile by intentId before surfacing an error. If the
        // ledger already carries this operation, the debit committed and
        // coins WERE spent.
        const committedLedger = await db.ledger
          .getByOperation(intentId)
          .catch(() => null);
        if (committedLedger) {
          const chargedCoins = Math.abs(committedLedger.amount);
          const fresh = await db.workouts.getByDate(date).catch(() => null);
          const gen = nextGeneration();
          if (fresh) {
            commitIfCurrent(gen, {
              status: "present",
              instance: fresh,
              generation: gen,
            });
            emitWorkoutChanged();
            return {
              intentId,
              chargedCoins,
              instance: fresh,
            };
          }
          emitWorkoutChanged();
          throw new RerollReconciliationError(intentId, chargedCoins, error);
        }
      }
      throw error;
    }
  }, [date, refresh, nextGeneration, commitIfCurrent]);

  // Re-read the instance when another screen changes it (e.g. the result screen
  // advances the workout after a completed session). Router-free + synchronous so
  // it is safe under unit tests; keeps Home's completed/current markers accurate.
  useEffect(() => onWorkoutChanged(refresh), [refresh]);

  return {
    instance,
    loadState,
    loadStatus: loadState.status,
    currentGameId: instance
      ? (instance.gameIds[instance.currentIndex] ?? null)
      : null,
    progress: {
      current: instance?.currentIndex ?? 0,
      total: instance?.gameIds.length ?? 0,
    },
    status: instance ? instance.status : "loading",
    loadFailed,
    rerollCostNow,
    canReroll,
    rerollExhausted,
    reroll,
    skipCurrentLeg,
    jumpToLeg,
    skipsRemaining,
    canSkip,
    skipUnavailableReason: skipUnavailable,
    refresh,
    retry,
  };
}
