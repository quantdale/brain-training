import type { WorkoutInstance } from "@/db";
import { getDb } from "@/db";
import { shouldAdvanceWorkout } from "./advance";
import { eligibleGameIds, reconcileWorkout } from "./reconcile";
import type { WorkoutSessionProvenance } from "./session-provenance";

export interface WorkoutSessionSignal {
  gameId: string;
  workoutProvenance?: WorkoutSessionProvenance;
}

export interface WorkoutSessionAdvanceResult {
  advanced: boolean;
  instance: WorkoutInstance | null;
  nextGameId: string | null;
  nextProvenance: WorkoutSessionProvenance | null;
  completed: boolean;
}

function withNavigation(
  instance: WorkoutInstance | null,
  advanced: boolean,
): WorkoutSessionAdvanceResult {
  if (!instance) {
    return {
      advanced,
      instance: null,
      nextGameId: null,
      nextProvenance: null,
      completed: false,
    };
  }
  const nextGameId =
    instance.status === "active"
      ? (instance.gameIds[instance.currentIndex] ?? null)
      : null;
  return {
    advanced,
    instance,
    nextGameId,
    nextProvenance: nextGameId
      ? {
          instanceKey: instance.date,
          legIndex: instance.currentIndex,
          gameId: nextGameId,
        }
      : null,
    completed: instance.status === "completed",
  };
}

async function readCurrentInstance(
  signal: WorkoutSessionSignal,
): Promise<WorkoutInstance | null> {
  const provenance = signal.workoutProvenance;
  if (!provenance) {
    return null;
  }
  try {
    return await getDb().workouts.getByDate(provenance.instanceKey);
  } catch (error) {
    console.error("[workout] current-instance read failed", error);
    return null;
  }
}

export async function advanceWorkoutForSession(
  signal: WorkoutSessionSignal,
): Promise<WorkoutSessionAdvanceResult> {
  const db = getDb();
  const loaded = await db.workouts.findActiveInstanceForSession(signal);

  const ownsCurrent = shouldAdvanceWorkout(signal, loaded);
  const evidence = ownsCurrent
    ? await db.sessions.findSessionOwningWorkoutProvenance(
        signal.workoutProvenance as WorkoutSessionProvenance,
      )
    : null;

  if (!ownsCurrent || !evidence) {
    const current = await readCurrentInstance(signal);
    if (current) {
      try {
        const repaired =
          (await db.workouts.reconcile(current.date, eligibleGameIds())) ??
          current;
        return withNavigation(repaired, false);
      } catch (error) {
        console.error("[workout] navigation reconciliation failed", error);
      }
    }
    return withNavigation(
      reconcileWorkout(current, eligibleGameIds()).instance,
      false,
    );
  }

  const { advanced, instance } = await db.workouts.advanceForSession(signal);

  let display = instance;
  if (instance && instance.status === "active") {
    try {
      display =
        (await db.workouts.reconcile(instance.date, eligibleGameIds())) ??
        instance;
    } catch (error) {
      console.error("[workout] advance reconciliation failed", error);
    }
  }
  return withNavigation(
    reconcileWorkout(display, eligibleGameIds()).instance,
    advanced,
  );
}
