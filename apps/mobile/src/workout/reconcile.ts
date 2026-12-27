import { getAllGameDefinitions } from "@/registry/registry";
import type { GameDefinition } from "@/sdk";
import type { WorkoutInstance } from "@/db";

export const EXCLUDED_FROM_WORKOUT = new Set<string>(["language-word-match"]);

export function eligibleGameIds(): string[] {
 return getAllGameDefinitions()
  .filter((game) => !EXCLUDED_FROM_WORKOUT.has(game.id))
  .map((game) => game.id);
}

export function eligibleGames(): GameDefinition[] {
 return getAllGameDefinitions().filter(
  (game) => !EXCLUDED_FROM_WORKOUT.has(game.id),
 );
}

export interface ReconcileResult {
 instance: WorkoutInstance | null;
 changed: boolean;
}

export function reconcileWorkout(
  instance: WorkoutInstance | null,
  eligibleIds: ReadonlySet<string> | readonly string[],
): ReconcileResult {
  if (!instance) {
   return { instance: null, changed: false };
  }
  const rawIndex = Number.isFinite(instance.currentIndex)
   ? Math.trunc(instance.currentIndex)
   : 0;
  const oldIndex = Math.min(
   Math.max(rawIndex, 0),
   instance.gameIds.length,
  );

  if (instance.status === "completed") {
   return oldIndex === instance.currentIndex
    ? { instance, changed: false }
    : { instance: { ...instance, currentIndex: oldIndex }, changed: true };
  }

  const eligible =
   eligibleIds instanceof Set ? eligibleIds : new Set(eligibleIds);
  const pool: readonly string[] = Array.isArray(eligibleIds)
   ? eligibleIds
   : [...eligibleIds];

  const played = instance.gameIds.slice(0, oldIndex);
  const seenFuture = new Set<string>();
  const future = instance.gameIds.slice(oldIndex).filter((id) => {
   if (!eligible.has(id) || seenFuture.has(id)) {
    return false;
   }
   seenFuture.add(id);
   return true;
  });

  if (played.length === 0 && future.length === 0) {
   return { instance: null, changed: true };
  }

  const present = new Set<string>([...played, ...future]);
  const substitutes = pool
   .filter((id) => !present.has(id))
   .slice(0, instance.gameIds.length - played.length - future.length);
  const gameIds = [...played, ...future, ...substitutes];

  const newIndex = oldIndex;
  const status = newIndex >= gameIds.length ? "completed" : "active";

  const changed =
   gameIds.length !== instance.gameIds.length ||
   gameIds.some((id, i) => id !== instance.gameIds[i]) ||
   newIndex !== instance.currentIndex ||
   status !== instance.status;

  if (!changed) {
   return { instance, changed: false };
  }

  return {
   instance: {
    ...instance,
    gameIds,
    currentIndex: newIndex,
    status,
   },
   changed: true,
  };
}
