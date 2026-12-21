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
import {
  getDb,
  type AppDatabase,
  WorkoutWriteConflictError,
  type WorkoutInstance,
} from "@/db";
import { emitWorkoutChanged, onWorkoutChanged } from "./events";
import {
  createWorkoutMetadata,
  dailySelectionSeed,
  WORKOUT_SELECTION_SEED_VERSION,
} from "./metadata";
import type { DomainRating } from "@/workout/personalize";
import {
  buildWorkoutV3Context,
  explainSignalOrder,
  selectWeightedDailyWorkout,
} from "./v3";
import {
  GOLDEN_TRIO_GAME_IDS,
  isGoldenTrioGameIds,
  shouldUseGoldenTrio,
} from "@/workout/golden-trio";
import { eligibleGameIds, eligibleGames } from "@/workout/reconcile";
import {
  canSkipLeg,
  skipsRemaining as countSkipsRemaining,
  skipUnavailableReason,
} from "@/workout/skip";
import {
  DAILY_RITUAL_LENGTH_SETTING_KEY,
  isDailyRitualLength,
  type DailyRitualLength,
} from "@/workout/templates";
import { localDateString, previousDate } from "@/workout/today";
import {
  canShuffleWorkout,
  MAX_REROLLS_PER_DAY,
  selectWeightedRerollWorkout,
  shuffleCost,
} from "@/workout/reroll";

/** Bounded recent-session window read for 7-day rolling domain exposure spacing. */
const RECENT_SESSIONS_EVIDENCE_LIMIT = 60;

function inferDailyRitualLength(
  instance: WorkoutInstance | null,
  fallback: DailyRitualLength,
): DailyRitualLength {
  if (!instance) return fallback;
  return instance.gameIds.length <= 2 ? "short" : "standard";
}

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
  /** Coin cost of the next shuffle (always 0 — daily shuffle is free). */
  rerollCostNow: number;
  canReroll: boolean;
  rerollExhausted: boolean;
  /** Apply a free Engine V4 shuffle (persisted, zero coin debit). */
  reroll: () => Promise<RerollReceipt | null>;
  /** Current daily ritual length: `short` (Quick · 2 games) or `standard` (Classic · 4 games). */
  ritualLength: DailyRitualLength;
  /** True when the player can still switch between Quick (2) and Classic (4) today. */
  canChangeRitualLength: boolean;
  /** Switch an unstarted daily workout between Quick (2) and Classic (4) and remember preference. */
  setRitualLength: (nextLength: DailyRitualLength) => Promise<WorkoutInstance | null>;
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
  const [preferredLength, setPreferredLength] =
    useState<DailyRitualLength>("standard");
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
      // bounded page of recent normalized sessions (covering the 7-day rolling
      // exposure window) feed weighted domain membership selection and signal-
      // ranked ordering.
      const [aggregates, recentSessions, yesterdayWorkout, profile, totalSessions] =
        await Promise.all([
          db.sessions.getAggregates(nowMs),
          db.sessions.listSummaries({
            limit: RECENT_SESSIONS_EVIDENCE_LIMIT,
            toMs: nowMs,
          }),
          db.workouts.getByDate(previousDate(date)).catch(() => null),
          typeof db.profile?.get === "function"
            ? db.profile.get().catch(() => null)
            : Promise.resolve(null),
          typeof db.sessions?.getCount === "function"
            ? db.sessions.getCount().catch(() => null)
            : Promise.resolve(null),
        ]);
      const savedLengthRaw = (
        profile?.settings as Record<string, unknown> | undefined
      )?.[DAILY_RITUAL_LENGTH_SETTING_KEY];
      const targetLength: DailyRitualLength = isDailyRitualLength(savedLengthRaw)
        ? savedLengthRaw
        : "standard";
      if (!cancelled) {
        setPreferredLength(targetLength);
      }
      const v3Context = buildWorkoutV3Context({
        ratings: domainRatings,
        aggregates,
        recentSessions,
        nowMs,
      });
      // Workout Engine v4 (PR-08 / ADR-0009): select weighted daily members
      // reflecting weak/undertrained/stale domains + 7-day exposure spacing
      // and avoid yesterday's actual persisted workout in O(1).
      const pool = eligibleGames();
      const poolById = new Map(pool.map((g) => [g.id, g]));
      const hasPriorRatingEvidence = domainRatings.some(
        (entry) => (entry.sessions ?? 0) > 0,
      );
      const goldenTrioGames = GOLDEN_TRIO_GAME_IDS.map((id) => poolById.get(id)).filter(
        (g): g is NonNullable<typeof g> => g !== undefined,
      );
      // Day-1 Golden Trio: brand-new 0-session users who have NOT explicitly
      // chosen a daily length preference receive the curated 3-game Golden Trio
      // directly on creation so Today and `/workout/[key]` always show the same plan.
      const useDay1GoldenTrio =
        totalSessions !== null &&
        shouldUseGoldenTrio(totalSessions) &&
        aggregates.length === 0 &&
        recentSessions.length === 0 &&
        recentGameIds.length === 0 &&
        !hasPriorRatingEvidence &&
        savedLengthRaw === undefined &&
        goldenTrioGames.length === GOLDEN_TRIO_GAME_IDS.length;

      let seed = goldenTrioGames;
      let reasons = explainSignalOrder(goldenTrioGames, v3Context);
      let selectionVersion: number = WORKOUT_SELECTION_SEED_VERSION;
      if (!useDay1GoldenTrio) {
        const previousGames = (yesterdayWorkout?.gameIds ?? [])
          .map((id) => poolById.get(id))
          .filter((g): g is NonNullable<typeof g> => g !== undefined);
        const weighted = selectWeightedDailyWorkout({
          games: pool,
          date,
          context: v3Context,
          previousGames,
          length: targetLength,
        });
        seed = weighted.games;
        reasons = weighted.reasons;
        selectionVersion = weighted.engineVersion ?? WORKOUT_SELECTION_SEED_VERSION;
      }
      const created = await db.workouts.getOrCreate(
        date,
        {
          gameIds: seed.map((g) => g.id),
          seedVersion: selectionVersion,
        },
        // V3/V4 metadata (versioned; see metadata.ts). Persisted when the schema
        // carries the optional metadata_json column, dropped silently on
        // legacy schemas — the daily selection itself is unchanged.
        createWorkoutMetadata({
          kind: "daily",
          templateId: "daily-mix",
          length: targetLength,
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
          selectionVersion,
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
  const rerollCostNow = shuffleCost(rerollAttempt);
  const rerollExhausted = !canShuffleWorkout(rerollAttempt);
  const canReroll = !rerollExhausted;
  const ritualLength = inferDailyRitualLength(instance, preferredLength);
  const canChangeRitualLength =
    instance !== null && instance.status === "active" && instance.currentIndex === 0;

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
    // completed: rerolling a completed instance would replace nothing.
    if (
      !current ||
      current.status !== "active" ||
      current.rerollAttempt >= MAX_REROLLS_PER_DAY
    ) {
      return null;
    }
    const nextAttempt = current.rerollAttempt + 1;
    // Exclude the already-completed prefix so a shuffle after partial
    // completion never reintroduces a game the player has already finished.
    const completedPrefix = current.gameIds.slice(0, current.currentIndex);
    const nowMs = Date.now();
    const currentLength = inferDailyRitualLength(current, preferredLength);
    // Engine V4 shuffle: gather full V4 evidence + yesterday's actual workout
    // and select via deterministic reroll salt (`${date}#reroll-${nextAttempt}`).
    const [aggregates, recentSessions, yesterdayWorkout] = await Promise.all([
      db.sessions.getAggregates(nowMs),
      db.sessions.listSummaries({
        limit: RECENT_SESSIONS_EVIDENCE_LIMIT,
        toMs: nowMs,
      }),
      db.workouts.getByDate(previousDate(date)).catch(() => null),
    ]);
    const v3Context = buildWorkoutV3Context({
      ratings: domainRatings,
      aggregates,
      recentSessions,
      nowMs,
    });
    const pool = eligibleGames();
    const poolById = new Map(pool.map((g) => [g.id, g]));
    const previousGames = (yesterdayWorkout?.gameIds ?? [])
      .map((id) => poolById.get(id))
      .filter((g): g is NonNullable<typeof g> => g !== undefined);
    const weighted = selectWeightedRerollWorkout({
      games: pool,
      date,
      attemptsUsed: current.rerollAttempt,
      context: v3Context,
      exclude: completedPrefix,
      previousGames,
      length: currentLength,
    });
    // `applyReroll` is POSITION-based: keep [0, currentIndex) immutable and
    // replace [currentIndex, len) with the freshly selected V4 suffix.
    // Shuffling an unstarted 3-game Day-1 Golden Trio transitions cleanly into
    // a fresh V4 plan matching the selected daily ritual length.
    const playedSet = new Set(completedPrefix);
    const targetTotal =
      current.currentIndex === 0 && isGoldenTrioGameIds(current.gameIds)
        ? currentLength === "short"
          ? 2
          : 4
        : current.gameIds.length;
    const remainingSlots = Math.max(
      0,
      targetTotal - current.currentIndex,
    );
    const freshIds = weighted.games
      .map((game) => game.id)
      .filter((id) => !playedSet.has(id))
      .slice(0, remainingSlots);
    const ids = [...completedPrefix, ...freshIds];
    const mergedGames = ids
      .map((id) => poolById.get(id))
      .filter((g): g is NonNullable<typeof g> => g !== undefined);
    const updatedReasons = explainSignalOrder(
      mergedGames,
      v3Context,
      (id) => playedSet.has(id),
    );
    const updatedMetadata = createWorkoutMetadata({
      kind: "daily",
      templateId: "daily-mix",
      length: currentLength,
      focus: null,
      inputs: {
        domainRatings: Object.fromEntries(
          domainRatings.map((entry) => [entry.domain, entry.rating]),
        ),
        recentGameIds: [...recentGameIds],
        seed: dailySelectionSeed(weighted.seedKey, nextAttempt),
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
      reasons: updatedReasons,
    });
    // 059: the CAS baseline is the row this shuffle selected from, so a
    // concurrent advance/shuffle between selection and write loses loudly.
    const baseline = {
      rerollAttempt: current.rerollAttempt,
      currentIndex: current.currentIndex,
      gameIds: current.gameIds,
    };

    try {
      const committed = await db.workouts.applyReroll(
        date,
        ids,
        nextAttempt,
        baseline,
      );
      const committedWithMetadata: WorkoutInstance = {
        ...committed,
        metadata: updatedMetadata,
      };
      const gen = nextGeneration();
      commitIfCurrent(gen, {
        status: "present",
        instance: committedWithMetadata,
        generation: gen,
      });
      emitWorkoutChanged();
      return {
        intentId: null,
        chargedCoins: 0,
        instance: committedWithMetadata,
      };
    } catch (error) {
      if (error instanceof WorkoutWriteConflictError) {
        refresh();
        throw error;
      }
      throw error;
    }
  }, [date, preferredLength, refresh, nextGeneration, commitIfCurrent]);

  const setRitualLength = useCallback(
    async (nextLength: DailyRitualLength): Promise<WorkoutInstance | null> => {
      setPreferredLength(nextLength);
      const db = getDb();
      if (typeof db.profile?.update === "function") {
        // Await the profile write transaction before reading/updating the workout
        // so async SQLite adapters (wa-sqlite web & native expo-sqlite) do not
        // collide with a concurrent transaction.
        await db.profile
          .update({ settings: { [DAILY_RITUAL_LENGTH_SETTING_KEY]: nextLength } })
          .catch(() => {});
      }
      const current = await db.workouts.getByDate(date);
      if (!current || current.status !== "active" || current.currentIndex > 0) {
        return null;
      }
      const currentLength = inferDailyRitualLength(current, preferredLength);
      if (currentLength === nextLength && current.gameIds.length === (nextLength === "short" ? 2 : 4)) {
        return current;
      }
      const { domainRatings, recentGameIds } = argsRef.current;
      const nowMs = Date.now();
      const [aggregates, recentSessions, yesterdayWorkout] = await Promise.all([
        db.sessions.getAggregates(nowMs),
        db.sessions.listSummaries({
          limit: RECENT_SESSIONS_EVIDENCE_LIMIT,
          toMs: nowMs,
        }),
        db.workouts.getByDate(previousDate(date)).catch(() => null),
      ]);
      const v3Context = buildWorkoutV3Context({
        ratings: domainRatings,
        aggregates,
        recentSessions,
        nowMs,
      });
      const pool = eligibleGames();
      const poolById = new Map(pool.map((g) => [g.id, g]));
      const previousGames = (yesterdayWorkout?.gameIds ?? [])
        .map((id) => poolById.get(id))
        .filter((g): g is NonNullable<typeof g> => g !== undefined);
      const rerollWeighted =
        current.rerollAttempt > 0
          ? selectWeightedRerollWorkout({
              games: pool,
              date,
              attemptsUsed: current.rerollAttempt - 1,
              context: v3Context,
              previousGames,
              length: nextLength,
            })
          : null;
      const weighted =
        rerollWeighted ??
        selectWeightedDailyWorkout({
          games: pool,
          date,
          context: v3Context,
          previousGames,
          length: nextLength,
        });
      const ids = weighted.games.map((g) => g.id);
      if (ids.length === 0) {
        return null;
      }
      const seedStr = rerollWeighted
        ? dailySelectionSeed(rerollWeighted.seedKey, current.rerollAttempt)
        : dailySelectionSeed(date, 0);
      const updatedMetadata = createWorkoutMetadata({
        kind: "daily",
        templateId: "daily-mix",
        length: nextLength,
        focus: null,
        inputs: {
          domainRatings: Object.fromEntries(
            domainRatings.map((entry) => [entry.domain, entry.rating]),
          ),
          recentGameIds: [...recentGameIds],
          seed: seedStr,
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
        reasons: weighted.reasons,
      });
      const baseline = {
        rerollAttempt: current.rerollAttempt,
        currentIndex: current.currentIndex,
        gameIds: current.gameIds,
      };
      try {
        const committed = await db.workouts.applyReroll(
          date,
          ids,
          current.rerollAttempt,
          baseline,
        );
        const committedWithMetadata: WorkoutInstance = {
          ...committed,
          metadata: updatedMetadata,
        };
        const gen = nextGeneration();
        commitIfCurrent(gen, {
          status: "present",
          instance: committedWithMetadata,
          generation: gen,
        });
        emitWorkoutChanged();
        return committedWithMetadata;
      } catch (error) {
        if (error instanceof WorkoutWriteConflictError) {
          refresh();
          throw error;
        }
        throw error;
      }
    },
    [date, preferredLength, refresh, nextGeneration, commitIfCurrent],
  );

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
    ritualLength,
    canChangeRitualLength,
    setRitualLength,
    skipCurrentLeg,
    jumpToLeg,
    skipsRemaining,
    canSkip,
    skipUnavailableReason: skipUnavailable,
    refresh,
    retry,
  };
}
