/**
 * `useWorkoutTemplates` — engine hook for template workouts (Workout V3).
 *
 * Exposes everything a screen needs to present and run NON-daily workouts
 * without knowing the storage/selection internals:
 *
 * - `templates` — the full catalog (daily mix first, then one focus template
 *   per browse category, generated from `GAME_CATEGORIES`);
 * - `suggestions` — today's deterministic rotation menu (`rotation.ts`),
 *   with templates already started today skipped;
 * - `history` — recent completion summaries across ALL workout kinds (daily +
 *   templates) for history UIs;
 * - `startTemplate` — idempotent start/resume: the same
 *   `(date, templateId, length)` maps to ONE persisted instance, so starting
 *   an already-started workout resumes it instead of duplicating.
 *
 * The default daily workout keeps its own hook (`useWorkout`) and behavior —
 * this hook never touches the daily row. Like `useWorkout`, it is router-free
 * (callers wire focus/refresh) and re-reads when any workout changes via the
 * shared event bus.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WorkoutInstance } from "@/db";
import { getDb } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { emitWorkoutChanged, onWorkoutChanged } from "./events";
import {
  WORKOUT_SELECTION_SEED_VERSION,
  parseInstanceKey,
  templateInstanceKey,
  type WorkoutLength,
} from "./metadata";
import type { DomainRating } from "./personalize";
import { alignedRecordedReasons } from "./reasons";
import { eligibleGameIds, eligibleGames } from "./reconcile";
import { localDateString } from "./today";
import { rotationSuggestions } from "./rotation";
import {
  buildWorkoutV3Context,
  explainSignalOrder,
  orderDailyBySignals,
} from "./v3";
import {
  allWorkoutTemplates,
  applyTemplatePersonalization,
  getWorkoutTemplate,
  selectTemplateWorkout,
} from "./templates";
import type { WorkoutCompletionSummary } from "./summary";

/** How many history summaries the hook materializes for screens. */
const HISTORY_LIMIT = 14;

export interface UseWorkoutTemplatesArgs {
  /** Current domain ratings (personalization seam input; may be empty). */
  domainRatings: DomainRating[];
  /** Recently played game ids, newest first (may be empty). */
  recentGameIds: string[];
}

/**
 * Per-`(date, templateId, length)` status for today's template instances (PR-08).
 * Keyed by exact tuple so completing a Short template never disables Standard
 * or Extended variants.
 */
export interface TemplateVariantStatus {
  key: string;
  date: string;
  templateId: string;
  length: WorkoutLength;
  status: WorkoutCompletionSummary["status"];
  completedGames: number;
  totalGames: number;
}

export interface UseWorkoutTemplatesResult {
  ready: boolean;
  /** Full template catalog (daily-mix first). */
  templates: ReturnType<typeof allWorkoutTemplates>;
  /** Today's rotation menu, minus templates already started today. */
  suggestions: ReturnType<typeof rotationSuggestions>;
  /** Recent summaries across daily + template workouts, newest first. */
  history: WorkoutCompletionSummary[];
  /**
   * Today's template statuses keyed by exact `(date, templateId, length)`
   * instance key (`<date>::<templateId>::<length>`). Never falls back across
   * lengths (PR-08).
   */
  statusByTuple: ReadonlyMap<string, TemplateVariantStatus>;
  /**
   * Exact-tuple lookup for today's status of `(templateId, length)`. Returns
   * null when that exact length variant has not been started today — even if
   * another length of the same template is active or completed (PR-08).
   */
  getTemplateStatus: (
    templateId: string,
    length: WorkoutLength,
  ) => TemplateVariantStatus | null;
  /**
   * Start (or resume) a template workout. Resolves to the persisted instance,
   * or null when the template id is unknown / the db is unavailable.
   */
  startTemplate: (
    templateId: string,
    length: WorkoutLength,
  ) => Promise<WorkoutInstance | null>;
  /** Re-read history + suggestions (call when the screen regains focus). */
  refresh: () => void;
}

export function useWorkoutTemplates(
  args: UseWorkoutTemplatesArgs,
): UseWorkoutTemplatesResult {
  const date = localDateString();

  // Latest args without retriggering loads on every render (same pattern as
  // useWorkout: callers may pass fresh array literals each render).
  const argsRef = useRef(args);
  useEffect(() => {
    argsRef.current = args;
  }, [args]);

  const [reloadToken, setReloadToken] = useState(0);
  const refresh = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  // Re-read when another screen changes any workout (e.g. the result screen
  // advances an instance). Router-free + synchronous, mirroring useWorkout.
  useEffect(() => onWorkoutChanged(refresh), [refresh]);

  const { data: history, loaded: historyLoaded } = useDbData(
    async (db) => {
      // Resume/reconciliation hardening across template types: repair every
      // recent ACTIVE instance (daily + templates) against the current
      // eligible catalog before reading history (completed rows are
      // historical records and are intentionally left untouched).
      await db.workouts.reconcileActiveInstances(eligibleGameIds());
      const limit = HISTORY_LIMIT;
      // Provenance round-trip (campaign 012 W06): recorded creation-time
      // reasons ride inside `metadata_json` and are surfaced back through the
      // summaries' `reasons` field — but ONLY while they still describe the
      // persisted selection one-for-one (`alignedRecordedReasons`). Rerolls
      // and catalog reconciliation legitimately invalidate them; those rows
      // degrade to null reasons instead of mislabeled provenance.
      const instances = await db.workouts.listHistory({ limit });
      const reasonsByKey = new Map(
        instances.map((instance) => [
          instance.date,
          alignedRecordedReasons(instance.gameIds, instance.metadata),
        ]),
      );
      return db.workouts.listRecentSummaries(
        limit,
        (key) => reasonsByKey.get(key) ?? null,
      );
    },
    [date, reloadToken],
    [] as WorkoutCompletionSummary[],
  );

  /**
   * Today's template statuses keyed by exact `(date, templateId, length)`
   * tuple (`templateInstanceKey`). Never falls back across lengths (PR-08).
   */
  const statusByTuple = useMemo(() => {
    const map = new Map<string, TemplateVariantStatus>();
    for (const summary of history) {
      if (summary.date !== date) {
        continue;
      }
      const parsed = parseInstanceKey(summary.key);
      if (parsed.kind === "template" && parsed.templateId && parsed.length) {
        const tupleKey = templateInstanceKey(date, parsed.templateId, parsed.length);
        map.set(tupleKey, {
          key: summary.key,
          date,
          templateId: parsed.templateId,
          length: parsed.length,
          status: summary.status,
          completedGames: summary.completedGames,
          totalGames: summary.totalGames,
        });
      }
    }
    return map;
  }, [history, date]);

  const getTemplateStatus = useCallback(
    (templateId: string, length: WorkoutLength): TemplateVariantStatus | null =>
      statusByTuple.get(templateInstanceKey(date, templateId, length)) ?? null,
    [statusByTuple, date],
  );

  /** Template ids already started (active or completed) today. */
  const startedToday = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of statusByTuple.values()) {
      ids.add(entry.templateId);
    }
    return ids;
  }, [statusByTuple]);

  const suggestions = useMemo(
    () => rotationSuggestions(date, { skipTemplateIds: [...startedToday] }),
    [date, startedToday],
  );

  const startTemplate = useCallback(
    async (templateId: string, length: WorkoutLength): Promise<WorkoutInstance | null> => {
      const template = getWorkoutTemplate(templateId);
      // The daily mix has its own hook/path; only player-startable templates
      // go through here.
      if (!template || template.kind !== "template") {
        return null;
      }
      let db;
      try {
        db = getDb();
      } catch {
        return null;
      }
      const { domainRatings, recentGameIds } = argsRef.current;
      // Inject the wall clock once and share it between the personalization
      // reorder and its recorded reasons so both agree on staleness.
      const nowMs = Date.now();
      const selection = selectTemplateWorkout({
        games: eligibleGames(),
        template,
        length,
        date,
      });
      // Personalization reorders through the existing seam (read-only); the
      // seeded member set stays reproducible regardless of the inputs.
      const orderedV2 = applyTemplatePersonalization(selection.games, {
        domainRatings,
        recentGameIds,
        seed: selection.seed,
        options: { nowMs },
      });
      // Workout V3 (Campaign 014 W4): rank the template members by the full
      // personalization signal set, then record those truthful reasons.
      const [aggregates, recentSessions] = await Promise.all([
        db.sessions.getAggregates(nowMs),
        db.sessions.listSummaries({ limit: 20, toMs: nowMs }),
      ]);
      const v3Context = buildWorkoutV3Context({
        ratings: domainRatings,
        aggregates,
        recentSessions,
        nowMs,
      });
      const ordered = orderDailyBySignals(orderedV2, v3Context);
      // Explainability companion (constitution §14): record WHY each game sits
      // where it does, in final selection order, at creation time. Persisted
      // inside metadata when the schema allows; surfaced back through history.
      const reasons = explainSignalOrder(ordered, v3Context);
      const key = templateInstanceKey(date, template.id, length);
      const instance = await db.workouts.getOrCreate(
        key,
        {
          gameIds: ordered.map((game) => game.id),
          seedVersion: WORKOUT_SELECTION_SEED_VERSION,
        },
        {
          ...selection.metadata,
          inputs: {
            domainRatings: Object.fromEntries(
              domainRatings.map((entry) => [entry.domain, entry.rating]),
            ),
            recentGameIds: [...recentGameIds],
            seed: selection.seed,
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
          selectionVersion: WORKOUT_SELECTION_SEED_VERSION,
          reasons,
        },
      );
      emitWorkoutChanged();
      refresh();
      return instance;
    },
    [date, refresh],
  );

  return {
    ready: historyLoaded,
    templates: useMemo(() => allWorkoutTemplates(), []),
    suggestions,
    history,
    statusByTuple,
    getTemplateStatus,
    startTemplate,
    refresh,
  };
}
