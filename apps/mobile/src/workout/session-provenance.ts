import {
  MAX_ROUTE_LEG_INDEX,
  MAX_ROUTE_PARAM_LENGTH,
  parseBoundedLegIndex,
  parseCanonicalGameId,
  parseCanonicalInstanceKey,
} from '@/routing/route-params';

export interface WorkoutSessionProvenance {
  readonly instanceKey: string;
  readonly legIndex: number;
  readonly gameId: string;
}

const RAW_RESULT_PROVENANCE_KEY = "workoutProvenance";
const MAX_PENDING_LAUNCHES = 128;

const pendingLaunches = new Map<string, WorkoutSessionProvenance>();

export function isWorkoutSessionProvenance(
  value: unknown,
): value is WorkoutSessionProvenance {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.instanceKey === "string" &&
    candidate.instanceKey.trim().length > 0 &&
    candidate.instanceKey.length <= MAX_ROUTE_PARAM_LENGTH &&
    typeof candidate.gameId === "string" &&
    candidate.gameId.trim().length > 0 &&
    candidate.gameId.length <= MAX_ROUTE_PARAM_LENGTH &&
    typeof candidate.legIndex === "number" &&
    Number.isSafeInteger(candidate.legIndex) &&
    candidate.legIndex >= 0 &&
    candidate.legIndex <= MAX_ROUTE_LEG_INDEX
  );
}

export function cloneWorkoutSessionProvenance(
  provenance: WorkoutSessionProvenance,
): WorkoutSessionProvenance {
  return {
    instanceKey: provenance.instanceKey,
    legIndex: provenance.legIndex,
    gameId: provenance.gameId,
  };
}

export function registerWorkoutSessionLaunch(
  sessionId: string,
  provenance: WorkoutSessionProvenance,
): void {
  if (!sessionId || !isWorkoutSessionProvenance(provenance)) {
    return;
  }
  pendingLaunches.set(sessionId, cloneWorkoutSessionProvenance(provenance));
  while (pendingLaunches.size > MAX_PENDING_LAUNCHES) {
    const oldest = pendingLaunches.keys().next().value;
    if (typeof oldest !== "string") {
      break;
    }
    pendingLaunches.delete(oldest);
  }
}

export function peekWorkoutSessionLaunch(
  sessionId: string,
): WorkoutSessionProvenance | undefined {
  const provenance = pendingLaunches.get(sessionId);
  return provenance ? cloneWorkoutSessionProvenance(provenance) : undefined;
}

export function clearWorkoutSessionLaunch(sessionId: string): void {
  pendingLaunches.delete(sessionId);
}

export function attachWorkoutProvenance(
  rawResult: unknown,
  provenance: WorkoutSessionProvenance,
): unknown {
  const owned = cloneWorkoutSessionProvenance(provenance);
  if (typeof rawResult === "object" && rawResult !== null && !Array.isArray(rawResult)) {
    return { ...(rawResult as Record<string, unknown>), [RAW_RESULT_PROVENANCE_KEY]: owned };
  }
  return { value: rawResult, [RAW_RESULT_PROVENANCE_KEY]: owned };
}

export function extractWorkoutProvenance(
  rawResult: unknown,
): WorkoutSessionProvenance | undefined {
  if (typeof rawResult !== "object" || rawResult === null || Array.isArray(rawResult)) {
    return undefined;
  }
  const value = (rawResult as Record<string, unknown>)[RAW_RESULT_PROVENANCE_KEY];
  return isWorkoutSessionProvenance(value)
    ? cloneWorkoutSessionProvenance(value)
    : undefined;
}

export function parseWorkoutLaunchProvenance(input: {
  gameId: unknown;
  instanceKey: unknown;
  legIndex?: unknown;
}): WorkoutSessionProvenance | null {
  const gameId = parseCanonicalGameId(input.gameId);
  const instanceKey = parseCanonicalInstanceKey(input.instanceKey);
  const legIndex = parseBoundedLegIndex(input.legIndex);
  if (gameId === null || instanceKey === null || legIndex === null) {
    return null;
  }
  return { gameId, instanceKey, legIndex };
}
