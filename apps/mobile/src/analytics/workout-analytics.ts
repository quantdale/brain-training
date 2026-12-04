/**
 * Workout-completion analytics for Progress V2 (constitution §14).
 *
 * Pure aggregation over already-loaded `WorkoutInstance` rows — this module
 * never touches the database. The screen loads instances read-only via the
 * existing `WorkoutRepository.getByDate(date)` walk plus `countCompleted()`
 * for the lifetime total, then hands them here.
 *
 * A workout "counts" only when its persisted status is `'completed'` — opening
 * the app or partially playing never inflates completion analytics, matching
 * the engagement rule elsewhere in the product. Runs are measured in
 * consecutive local calendar dates (`YYYY-MM-DD` lexicographic order is
 * chronological), so a gap day breaks a run exactly like the streak rules do.
 */

import type { WorkoutInstance } from '@/db';
import { isLocalCalendarDate } from '@/platform/local-calendar';
import { parseInstanceKey } from '@/workout/metadata';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parse a `YYYY-MM-DD` key to UTC ms (no timezone surprises). */
function dateKeyToMs(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Whole-day difference between two date keys (b − a in days). */
function daysBetween(aKey: string, bKey: string): number {
  return Math.round((dateKeyToMs(bKey) - dateKeyToMs(aKey)) / DAY_MS);
}

/** Completion analytics over a set of loaded workout instances. */
export interface WorkoutAnalytics {
  /** Instances handed in (the lookback window the caller loaded). */
  loadedInstances: number;
  /** Loaded instances whose status is `completed`. */
  completedInstances: number;
  /** Loaded instances still `active` (partially played or untouched). */
  activeInstances: number;
  /** `completedInstances / loadedInstances` in [0,1]; `null` when none loaded. */
  completionRate: number | null;
  /** Sum of assigned game slots across loaded instances. */
  gamesAssigned: number;
  /** Settled game slots excluding explicitly skipped legs. */
  gamesCompleted: number;
  /**
   * Consecutive completed days ending at the most recent completed day in the
   * loaded set (0 when nothing is completed). An unfinished today does not
   * erase yesterday's run — e.g. Mon+Tue completed, Wed still active → 2.
   */
  currentCompletedRun: number;
  /** Longest run of consecutive completed days within the loaded set. */
  longestCompletedRun: number;
  /** Lifetime completed-workout count from `WorkoutRepository.countCompleted()`. */
  lifetimeCompleted: number;
}

/**
 * Build the analytics. Duplicate instance keys collapse (latest write wins by
 * array order); instances with unknown game ids still count toward completion
 * — the repository already reconciles catalog drift before persisting.
 */
export function buildWorkoutAnalytics(
  instances: readonly WorkoutInstance[],
  lifetimeCompleted: number,
): WorkoutAnalytics {
  // Keep daily and template instances separate for per-instance counters.
  const byKey = new Map<string, WorkoutInstance>();
  for (const instance of instances) {
    byKey.set(instance.date, instance);
  }

  const loaded = [...byKey.values()];
  const completed = loaded.filter((i) => i.status === 'completed');

  let gamesAssigned = 0;
  let gamesCompleted = 0;
  for (const instance of loaded) {
    gamesAssigned += instance.gameIds.length;
    const settled = Math.max(0, Math.min(Math.trunc(instance.currentIndex), instance.gameIds.length));
    const skipped = new Set((instance.skippedIndices ?? []).filter(
      (index) => Number.isSafeInteger(index) && index >= 0 && index < settled,
    ));
    gamesCompleted += settled - skipped.size;
  }

  // Keep historical instance counts, but legacy/malformed keys cannot provide
  // a calendar day or interrupt an otherwise consecutive run.
  const completedDates = [...new Set(completed.map((i) => parseInstanceKey(i.date).date).filter(isLocalCalendarDate))]
    .sort();

  let longestCompletedRun = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of completedDates) {
    run = prev !== null && daysBetween(prev, date) === 1 ? run + 1 : 1;
    if (run > longestCompletedRun) {
      longestCompletedRun = run;
    }
    prev = date;
  }

  // Current run: walk backwards from the newest completed date while each
  // previous day is also completed.
  let currentCompletedRun = 0;
  if (completedDates.length > 0) {
    currentCompletedRun = 1;
    for (let i = completedDates.length - 2; i >= 0; i -= 1) {
      if (daysBetween(completedDates[i], completedDates[i + 1]) === 1) {
        currentCompletedRun += 1;
      } else {
        break;
      }
    }
  }

  return {
    loadedInstances: loaded.length,
    completedInstances: completed.length,
    activeInstances: loaded.length - completed.length,
    completionRate: loaded.length > 0 ? completed.length / loaded.length : null,
    gamesAssigned,
    gamesCompleted,
    currentCompletedRun,
    longestCompletedRun,
    lifetimeCompleted,
  };
}
