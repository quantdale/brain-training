import type { WorkoutInstance } from '@/db';
import { isLocalCalendarDate } from '@/platform/local-calendar';
import { parseInstanceKey } from '@/workout/metadata';

const DAY_MS = 24 * 60 * 60 * 1000;

function dateKeyToMs(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function daysBetween(aKey: string, bKey: string): number {
  return Math.round((dateKeyToMs(bKey) - dateKeyToMs(aKey)) / DAY_MS);
}

export interface WorkoutAnalytics {
  loadedInstances: number;
  completedInstances: number;
  activeInstances: number;
  completionRate: number | null;
  gamesAssigned: number;
  gamesCompleted: number;
  currentCompletedRun: number;
  longestCompletedRun: number;
  lifetimeCompleted: number;
}

export function buildWorkoutAnalytics(
  instances: readonly WorkoutInstance[],
  lifetimeCompleted: number,
): WorkoutAnalytics {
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
