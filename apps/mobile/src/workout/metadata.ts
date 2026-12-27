import { isGameCategory } from "@/sdk";
import type { GameCategory } from "@/sdk";
import type { WorkoutSelectionReason } from "./personalize";

export const WORKOUT_METADATA_VERSION = 3;

export const WORKOUT_ENGINE_VERSION = 4;

export const WORKOUT_SELECTION_SEED_VERSION = WORKOUT_ENGINE_VERSION;

export type WorkoutLength = "short" | "standard" | "extended";

export type WorkoutKind = "daily" | "template";

export function isWorkoutLength(value: unknown): value is WorkoutLength {
  return (
    value === "short" || value === "standard" || value === "extended"
  );
}

export interface WorkoutGenerationInputs {
  domainRatings: Record<string, number>;
  recentGameIds: string[];
  seed: string;
  aggregates?: readonly WorkoutAggregateEvidence[];
  recentSessions?: readonly WorkoutRecentSessionEvidence[];
  nowMs?: number;
}

export interface WorkoutAggregateEvidence {
  gameId: string;
  count: number;
  avgNormalized: number;
  bestNormalized: number;
  lastCompletedAt: number;
}

export interface WorkoutRecentSessionEvidence {
  gameId: string;
  normalizedResult: number;
  completedAt: number;
}

export interface WorkoutMetadata {
  version: number;
  kind: WorkoutKind;
  templateId: string;
  length: WorkoutLength;
  focus: GameCategory | null;
  inputs?: WorkoutGenerationInputs;
  selectionVersion?: number;
  reasons?: WorkoutSelectionReason[];
}

export const INSTANCE_KEY_SEPARATOR = "::";

export function dailyInstanceKey(date: string): string {
  return date;
}

export function templateInstanceKey(
  date: string,
  templateId: string,
  length: WorkoutLength,
): string {
  return `${date}${INSTANCE_KEY_SEPARATOR}${templateId}${INSTANCE_KEY_SEPARATOR}${length}`;
}

export interface ParsedInstanceKey {
  date: string;
  kind: WorkoutKind;
  templateId: string | null;
  length: WorkoutLength | null;
}

export function parseInstanceKey(key: string): ParsedInstanceKey {
  const segments = key.split(INSTANCE_KEY_SEPARATOR);
  if (segments.length === 1) {
    return { date: key, kind: "daily", templateId: null, length: null };
  }
  const [date, templateId, length] = segments;
  return {
    date,
    kind: "template",
    templateId: templateId ?? null,
    length: isWorkoutLength(length) ? length : null,
  };
}

export function isTemplateInstanceKey(key: string): boolean {
  return key.includes(INSTANCE_KEY_SEPARATOR);
}

export function dailySelectionSeed(date: string, attempt = 0): string {
  return `workout::${date}::${attempt}`;
}

export function templateSelectionSeed(
  date: string,
  templateId: string,
  length: WorkoutLength,
  attempt = 0,
): string {
  return `workout::${date}::${templateId}::${length}::${attempt}`;
}

export function createWorkoutMetadata(input: {
  kind: WorkoutKind;
  templateId: string;
  length: WorkoutLength;
  focus: GameCategory | null;
  inputs?: WorkoutGenerationInputs;
  selectionVersion?: number;
  reasons?: WorkoutSelectionReason[];
}): WorkoutMetadata {
  return {
    version: WORKOUT_METADATA_VERSION,
    kind: input.kind,
    templateId: input.templateId,
    length: input.length,
    focus: input.focus,
    ...(input.inputs ? { inputs: input.inputs } : {}),
    ...(input.selectionVersion !== undefined
      ? { selectionVersion: input.selectionVersion }
      : {}),
    ...(input.reasons ? { reasons: [...input.reasons] } : {}),
  };
}

export function parseWorkoutMetadata(raw: unknown): WorkoutMetadata | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const value = raw as Record<string, unknown>;
  if (
    typeof value.version !== "number" ||
    (value.kind !== "daily" && value.kind !== "template") ||
    typeof value.templateId !== "string" ||
    !isWorkoutLength(value.length)
  ) {
    return undefined;
  }
  const focus = isGameCategory(value.focus) ? value.focus : null;
  const rawInputs = value.inputs;
  let inputs: WorkoutGenerationInputs | undefined;
  if (typeof rawInputs === "object" && rawInputs !== null && !Array.isArray(rawInputs)) {
    const candidate = rawInputs as Record<string, unknown>;
    const domainRatingsOk =
      typeof candidate.domainRatings === "object" &&
      candidate.domainRatings !== null &&
      !Array.isArray(candidate.domainRatings) &&
      Object.values(candidate.domainRatings).every(
        (rating) => typeof rating === "number" && Number.isFinite(rating),
      );
    const recentOk =
      Array.isArray(candidate.recentGameIds) &&
      candidate.recentGameIds.every((id) => typeof id === "string");
    const evidence = parseEvidence(candidate);
    inputs =
      domainRatingsOk &&
      recentOk &&
      typeof candidate.seed === "string" &&
      evidence.valid
        ? {
            domainRatings: { ...(candidate.domainRatings as Record<string, number>) },
            recentGameIds: [...(candidate.recentGameIds as string[])],
            seed: candidate.seed,
            ...(evidence.aggregates
              ? { aggregates: evidence.aggregates }
              : {}),
            ...(evidence.recentSessions
              ? { recentSessions: evidence.recentSessions }
              : {}),
            ...(evidence.nowMs !== undefined ? { nowMs: evidence.nowMs } : {}),
          }
        : undefined;
  }
  const reasons = parseRecordedReasons(value.reasons);
  return {
    version: value.version,
    kind: value.kind,
    templateId: value.templateId,
    length: value.length,
    focus,
    ...(inputs ? { inputs } : {}),
    ...(Number.isSafeInteger(value.selectionVersion) &&
    (value.selectionVersion as number) >= 1
      ? { selectionVersion: value.selectionVersion as number }
      : {}),
    ...(reasons ? { reasons } : {}),
  };
}

function parseEvidence(candidate: Record<string, unknown>): {
  valid: boolean;
  aggregates?: WorkoutAggregateEvidence[];
  recentSessions?: WorkoutRecentSessionEvidence[];
  nowMs?: number;
} {
  const has = (key: string): boolean =>
    Object.prototype.hasOwnProperty.call(candidate, key);
  let aggregates: WorkoutAggregateEvidence[] | undefined;
  if (has("aggregates")) {
    if (!Array.isArray(candidate.aggregates)) return { valid: false };
    aggregates = [];
    for (const raw of candidate.aggregates) {
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return { valid: false };
      }
      const entry = raw as Record<string, unknown>;
      if (
        typeof entry.gameId !== "string" ||
        entry.gameId.length === 0 ||
        !Number.isFinite(entry.count) ||
        !Number.isFinite(entry.avgNormalized) ||
        !Number.isFinite(entry.bestNormalized) ||
        !Number.isSafeInteger(entry.lastCompletedAt)
      ) {
        return { valid: false };
      }
      aggregates.push({
        gameId: entry.gameId,
        count: entry.count as number,
        avgNormalized: entry.avgNormalized as number,
        bestNormalized: entry.bestNormalized as number,
        lastCompletedAt: entry.lastCompletedAt as number,
      });
    }
  }

  let recentSessions: WorkoutRecentSessionEvidence[] | undefined;
  if (has("recentSessions")) {
    if (!Array.isArray(candidate.recentSessions)) return { valid: false };
    recentSessions = [];
    for (const raw of candidate.recentSessions) {
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return { valid: false };
      }
      const entry = raw as Record<string, unknown>;
      if (
        typeof entry.gameId !== "string" ||
        entry.gameId.length === 0 ||
        !Number.isFinite(entry.normalizedResult) ||
        !Number.isSafeInteger(entry.completedAt)
      ) {
        return { valid: false };
      }
      recentSessions.push({
        gameId: entry.gameId,
        normalizedResult: entry.normalizedResult as number,
        completedAt: entry.completedAt as number,
      });
    }
  }

  let nowMs: number | undefined;
  if (has("nowMs")) {
    if (!Number.isSafeInteger(candidate.nowMs)) return { valid: false };
    nowMs = candidate.nowMs as number;
  }
  return { valid: true, aggregates, recentSessions, nowMs };
}

const REASON_KINDS: readonly WorkoutSelectionReason["kind"][] = [
  "weak-domain",
  "stale-domain",
  "recency-avoided",
  "selected",
  "excluded",
  "undertrained-domain",
  "novelty",
  "performance-trend",
  "personal-best-proximity",
  "difficulty-fit",
  "overexposure",
];

function parseRecordedReasons(
  raw: unknown,
): WorkoutSelectionReason[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const parsed: WorkoutSelectionReason[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return undefined;
    }
    const value = entry as Record<string, unknown>;
    if (
      typeof value.gameId !== "string" ||
      typeof value.detail !== "string" ||
      !REASON_KINDS.includes(value.kind as WorkoutSelectionReason["kind"])
    ) {
      return undefined;
    }
    parsed.push({
      gameId: value.gameId,
      kind: value.kind as WorkoutSelectionReason["kind"],
      detail: value.detail,
    });
  }
  return parsed;
}
