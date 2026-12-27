import type { WorkoutInstance, WorkoutStatus } from "@/db";
import { parseInstanceKey } from "./metadata";
import type { WorkoutMetadata } from "./metadata";
import type { WorkoutSelectionReason } from "./personalize";
import {
  isWorkoutSessionProvenance,
  type WorkoutSessionProvenance,
} from "./session-provenance";

export interface WorkoutSessionRef {
  gameId: string;
  normalizedResult: number;
  xp: number;
  durationMs: number;
  completedAt: number;
  workoutProvenance?: WorkoutSessionProvenance;
  persistedOrder?: number;
}

function recordedBefore(a: WorkoutSessionRef, b: WorkoutSessionRef): boolean {
  return a.persistedOrder !== undefined && b.persistedOrder !== undefined
    ? a.persistedOrder < b.persistedOrder
    : a.completedAt < b.completedAt;
}

export interface WorkoutGameOutcome {
  gameId: string;
  position: number;
  played: boolean;
  skipped: boolean;
  session: WorkoutSessionRef | null;
}

export interface WorkoutCompletionSummary {
  key: string;
  date: string;
  status: WorkoutStatus;
  metadata: WorkoutMetadata | null;
  totalGames: number;
  completedGames: number;
  skippedGames: number;
  completionRatio: number;
  totalXp: number;
  avgNormalized: number | null;
  totalDurationMs: number;
  finishedAt: number | null;
  outcomes: WorkoutGameOutcome[];
  reasons: WorkoutSelectionReason[] | null;
}

function ownedProvenance(
  session: WorkoutSessionRef,
): WorkoutSessionProvenance | null {
  const provenance = session.workoutProvenance;
  return isWorkoutSessionProvenance(provenance) &&
    provenance.gameId === session.gameId
    ? provenance
    : null;
}

function endOfLocalDate(date: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    return Number.POSITIVE_INFINITY;
  }
  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day) + 1).getTime();
}

export function buildWorkoutSummary(
  instance: WorkoutInstance,
  sessions: readonly WorkoutSessionRef[] = [],
  reasons: readonly WorkoutSelectionReason[] | null = null,
): WorkoutCompletionSummary {
  const parsed = parseInstanceKey(instance.date);
  const totalGames = instance.gameIds.length;
  const completedGames = Math.min(
    Math.max(Math.trunc(instance.currentIndex), 0),
    totalGames,
  );
  const skipped = new Set(instance.skippedIndices ?? []);

  const owned = new Map<number, WorkoutSessionRef>();
  const fallback = new Map<number, WorkoutSessionRef>();
  const windowEnd = endOfLocalDate(parsed.date);
  for (const session of sessions) {
    const provenance = ownedProvenance(session);
    if (provenance) {
      const position = provenance.legIndex;
      if (
        provenance.instanceKey === instance.date &&
        position < completedGames &&
        !skipped.has(position) &&
        instance.gameIds[position] === session.gameId
      ) {
        const current = owned.get(position);
        if (!current || recordedBefore(session, current)) {
          owned.set(position, session);
        }
      }
      continue;
    }
    if (session.completedAt < instance.createdAt || session.completedAt >= windowEnd) {
      continue;
    }
    for (let position = 0; position < completedGames; position += 1) {
      if (skipped.has(position) || instance.gameIds[position] !== session.gameId) {
        continue;
      }
      const current = fallback.get(position);
      if (!current || session.completedAt > current.completedAt) {
        fallback.set(position, session);
      }
    }
  }
  const byPosition = new Map<number, WorkoutSessionRef>([...fallback, ...owned]);

  const outcomes: WorkoutGameOutcome[] = instance.gameIds.map(
    (gameId, position) => ({
      gameId,
      position,
      skipped: skipped.has(position),
      played: position < completedGames && !skipped.has(position),
      session: byPosition.get(position) ?? null,
    }),
  );

  const matched = [...byPosition.values()];
  const playedGames = outcomes.filter((outcome) => outcome.played).length;
  const skippedGames = skipped.size;
  const totalXp = matched.reduce((sum, session) => sum + session.xp, 0);
  const totalDurationMs = matched.reduce(
    (sum, session) => sum + session.durationMs,
    0,
  );
  let finishedAt: number | null = null;
  for (const session of matched) {
    if (finishedAt === null || session.completedAt > finishedAt) {
      finishedAt = session.completedAt;
    }
  }

  return {
    key: instance.date,
    date: parsed.date,
    status: instance.status,
    metadata: instance.metadata ?? null,
    totalGames,
    completedGames: playedGames,
    skippedGames,
    completionRatio: totalGames === 0 ? 0 : playedGames / totalGames,
    totalXp,
    avgNormalized:
      matched.length === 0
        ? null
        : matched.reduce((sum, s) => sum + s.normalizedResult, 0) /
          matched.length,
    totalDurationMs,
    finishedAt,
    outcomes,
    reasons: reasons ? [...reasons] : null,
  };
}
