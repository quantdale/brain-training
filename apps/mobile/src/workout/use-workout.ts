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

const RECENT_SESSIONS_EVIDENCE_LIMIT = 60;

function inferDailyRitualLength(
  instance: WorkoutInstance | null,
  fallback: DailyRitualLength,
): DailyRitualLength {
  if (!instance) return fallback;
  return instance.gameIds.length <= 2 ? "short" : "standard";
}

export type WorkoutLoadState =
  | { status: "loading"; instance: null; generation: number }
  | { status: "present"; instance: WorkoutInstance; generation: number }
  | { status: "absent"; instance: null; generation: number }
  | { status: "error"; instance: null; generation: number };

export interface RerollReceipt {
  intentId: string | null;
  chargedCoins: number;
  instance: WorkoutInstance | null;
}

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
  loadState: WorkoutLoadState;
  loadStatus: WorkoutLoadState["status"];
  currentGameId: string | null;
  progress: { current: number; total: number };
  status: "loading" | "active" | "completed";
  loadFailed: boolean;
  rerollCostNow: number;
  canReroll: boolean;
  rerollExhausted: boolean;
  reroll: () => Promise<RerollReceipt | null>;
  ritualLength: DailyRitualLength;
  canChangeRitualLength: boolean;
  setRitualLength: (nextLength: DailyRitualLength) => Promise<WorkoutInstance | null>;
  skipCurrentLeg: () => Promise<void>;
  jumpToLeg: (targetIndex: number) => Promise<WorkoutInstance | null>;
  skipsRemaining: number;
  canSkip: boolean;
  skipUnavailableReason: string | null;
  refresh: () => void;
  retry: () => void;
}

export function useWorkout(args: {
  domainRatings: DomainRating[];
  recentGameIds: string[];
  balance: number;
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
      const nowMs = Date.now();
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
      const pool = eligibleGames();
      const poolById = new Map(pool.map((g) => [g.id, g]));
      const hasPriorRatingEvidence = domainRatings.some(
        (entry) => (entry.sessions ?? 0) > 0,
      );
      const goldenTrioGames = GOLDEN_TRIO_GAME_IDS.map((id) => poolById.get(id)).filter(
        (g): g is NonNullable<typeof g> => g !== undefined,
      );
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

  const retry = useCallback(() => {
    const gen = nextGeneration();
    setLoadState({ status: "loading", instance: null, generation: gen });
    setReloadKey((key) => key + 1);
  }, [nextGeneration]);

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

  const skipsRemaining = instance ? countSkipsRemaining(instance) : 0;
  const canSkip = instance ? canSkipLeg(instance) : false;
  const skipUnavailable = instance ? skipUnavailableReason(instance) : null;

  const skipCurrentLeg = useCallback(async () => {
    const db = getDb();
    const current = await db.workouts.getByDate(date);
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
    if (
      !current ||
      current.status !== "active" ||
      current.rerollAttempt >= MAX_REROLLS_PER_DAY
    ) {
      return null;
    }
    const nextAttempt = current.rerollAttempt + 1;
    const completedPrefix = current.gameIds.slice(0, current.currentIndex);
    const nowMs = Date.now();
    const currentLength = inferDailyRitualLength(current, preferredLength);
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
