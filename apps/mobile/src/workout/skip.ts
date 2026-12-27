import type { WorkoutInstance } from "@/db";

export function skipsRemaining(instance: WorkoutInstance): number {
  const allowance = Math.max(0, instance.gameIds.length - 1);
  const skipped = instance.skippedIndices?.length ?? 0;
  return Math.max(0, allowance - skipped);
}

export function canSkipLeg(instance: WorkoutInstance): boolean {
  return (
    instance.status === "active" &&
    instance.currentIndex < instance.gameIds.length - 1 &&
    skipsRemaining(instance) > 0
  );
}

export function skipUnavailableReason(instance: WorkoutInstance): string | null {
  if (instance.status !== "active") {
    return "This workout is already finished";
  }
  if (instance.currentIndex >= instance.gameIds.length - 1) {
    return "Play the last game to finish this workout";
  }
  if (skipsRemaining(instance) <= 0) {
    return "No skips left in this workout";
  }
  return null;
}
