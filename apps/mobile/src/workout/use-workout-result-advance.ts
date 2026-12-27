import { useEffect, useMemo, useRef, useState } from "react";
import type { GameSessionRecord, WorkoutInstance } from "@/db";
import { getDb } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { shouldAdvanceWorkout } from "./advance";
import { emitWorkoutChanged } from "./events";
import { eligibleGameIds, reconcileWorkout } from "./reconcile";
import { advanceWorkoutForSession } from "./session-advance";
import type { WorkoutSessionProvenance } from "./session-provenance";

export interface WorkoutResultAdvance {
  instance: WorkoutInstance | null;
  nextGameId: string | null;
  completed: boolean;
  nextProvenance: WorkoutSessionProvenance | null;
  advanceError: string | null;
}
export function useWorkoutResultAdvance(
  session: GameSessionRecord | null,
): WorkoutResultAdvance {
  const sessionId = session?.id ?? null;

  const { data: loadedInstance } = useDbData(
    async (db) =>
      session ? db.workouts.findActiveInstanceForSession(session) : null,
    [sessionId],
    null as WorkoutInstance | null,
  );

  const [continuation, setContinuation] = useState<{
    sessionId: string;
    instance: WorkoutInstance | null;
    next: {
      id: string | null;
      completed: boolean;
      provenance: WorkoutSessionProvenance | null;
    } | null;
    error: string | null;
  } | null>(null);
  const current = continuation?.sessionId === sessionId ? continuation : null;
  const effective = current?.instance ?? loadedInstance;

  const reconciled = useMemo(
    () => reconcileWorkout(effective, eligibleGameIds()).instance,
    [effective],
  );

  const advancingRef = useRef(false);
  const advancedForSessionRef = useRef<string | null>(null);
  const persistedRepairRef = useRef<string | null>(null);
  const generationRef = useRef<object | null>(null);
  useEffect(() => {
    const generation = {};
    generationRef.current = generation;
    advancingRef.current = false;
    advancedForSessionRef.current = null;
    persistedRepairRef.current = null;
    return () => { generationRef.current = null; };
  }, [sessionId]);

  useEffect(() => {
    if (advancingRef.current || !session || !loadedInstance) {
      return;
    }
    if (advancedForSessionRef.current === session.id) {
      return;
    }
    if (!shouldAdvanceWorkout(session, loadedInstance)) {
      if (persistedRepairRef.current === session.id) {
        return;
      }
      persistedRepairRef.current = session.id;
      const { instance: fixed, changed } = reconcileWorkout(
        loadedInstance,
        eligibleGameIds(),
      );
      if (changed && fixed) {
        try {
          void getDb()
            .workouts.reconcile(loadedInstance.date, eligibleGameIds())
            .then(() => emitWorkoutChanged())
            .catch((e: unknown) =>
              console.error("[results] workout repair failed", e),
            );
        } catch (e: unknown) {
          console.error("[results] workout repair unavailable", e);
        }
      }
      return;
    }

    advancingRef.current = true;
    const generation = generationRef.current;
    advanceWorkoutForSession({
      gameId: session.gameId,
      workoutProvenance: session.workoutProvenance,
    })
      .then((result) => {
        if (result.advanced) emitWorkoutChanged();
        if (generationRef.current !== generation) return;
        advancedForSessionRef.current = session.id;
        setContinuation({
          sessionId: session.id,
          instance: result.instance,
          next: {
            id: result.nextGameId,
            completed: result.completed,
            provenance: result.nextProvenance,
          },
          error: null,
        });
      })
      .catch((e: unknown) => {
        console.error("[results] workout advance failed", e);
        if (generationRef.current !== generation) return;
        setContinuation({ sessionId: session.id, instance: null, next: null,
          error: "Workout progress could not be saved" });
      })
      .finally(() => {
        if (generationRef.current === generation) advancingRef.current = false;
      });
  }, [session, loadedInstance]);

  const next = current?.next;
  return {
    instance: reconciled,
    nextGameId: next?.id ?? null,
    completed: reconciled?.status === "completed" || next?.completed === true,
    nextProvenance: next?.provenance ?? null,
    advanceError: current?.error ?? null,
  };
}
