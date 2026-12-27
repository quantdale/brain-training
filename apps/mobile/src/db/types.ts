import type { WorkoutSessionProvenance } from "@/workout/session-provenance";
import type { WorkoutAdvanceResult } from "./workout";

export type SQLiteValue = string | number | null;

export interface Profile {
  id: string;
  displayName: string;
  settings: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface GameSessionRecord {
  id: string;
  gameId: string;
  gameVersion: number;
  generatorVersion: number;
  scoringVersion: number;
  seed: number;
  difficulty: unknown;
  rawResult: unknown;
  normalizedResult: number;
  xp: number;
  startedAt: number;
  completedAt: number;
  completedLocalDate?: string;
  durationMs: number;
  workoutProvenance?: WorkoutSessionProvenance;
}

export interface LedgerEntry {
  id: number;
  amount: number;
  reason: string;
  sessionId: string | null;
  createdAt: number;
}

export interface CompleteSessionInput {
  session: GameSessionRecord;
  currency?: {
    amount: number;
    reason: string;
  };
}

export interface RatingDelta {
  domain: string;
  delta: number;
}

export interface AppliedRatingDelta extends RatingDelta {
  ratingAfter: number;
}

export interface RatingOutcome {
  xp: number;
  currency: number;
  deltas: readonly RatingDelta[];
}

export interface CompletionOutcome {
  session: GameSessionRecord;
  xp: number;
  currency: number;
  deltas: readonly AppliedRatingDelta[];
  balance: number;
  workoutAdvance?: WorkoutAdvanceResult;
}

export interface RatingService {
  compute(input: { session: GameSessionRecord }): Promise<RatingOutcome>;
}
