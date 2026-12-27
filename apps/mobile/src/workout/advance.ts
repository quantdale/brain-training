import type { WorkoutInstance } from "@/db";
import {
  isWorkoutSessionProvenance,
  type WorkoutSessionProvenance,
} from "./session-provenance";

export interface CompletedGameSignal {
  gameId: string;
  workoutProvenance?: WorkoutSessionProvenance;
}

export function shouldAdvanceWorkout(
  signal: CompletedGameSignal,
  instance: WorkoutInstance | null,
): boolean {
  if (!instance || instance.status !== "active") {
    return false;
  }
  const provenance = signal.workoutProvenance;
  return (
    isWorkoutSessionProvenance(provenance) &&
    provenance.gameId === signal.gameId &&
    provenance.instanceKey === instance.date &&
    provenance.legIndex === instance.currentIndex &&
    instance.gameIds[provenance.legIndex] === signal.gameId
  );
}

export function nextWorkoutGameId(instance: WorkoutInstance | null): string | null {
  if (!instance) {
    return null;
  }
  return instance.gameIds[instance.currentIndex] ?? null;
}
