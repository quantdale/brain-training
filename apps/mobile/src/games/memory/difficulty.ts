/**
 * Named difficulty → concrete Memory parameters.
 *
 * `resolveMemoryDifficulty` plugs the game's tuning into the SDK's
 * `resolveDifficulty`, so the resolved profile (level, challengeRating,
 * parameters) is exactly what gets persisted with each session. Fixed levels
 * carry the SDK default challenge ratings; `adaptive` starts at the neutral
 * 0.5 baseline and the final rating is derived from how far the player
 * escalated (see `sessionChallengeRating`).
 */
import { resolveDifficulty } from '@/sdk';
import type { DifficultyLevel, DifficultyProfile } from '@/sdk';

import type { MemoryDifficultyParams, MemoryRoundMode, MemorySessionMode } from './types';

/** Default timed-recall budget when reading a legacy profile without explicit recall params. */
export const DEFAULT_RECALL_BASE_MS = 3000;
export const DEFAULT_RECALL_PER_TILE_MS = 1000;

/** Fixed-level tuning: grid size, round-1 sequence length, reveal timing, rounds, timed recall budget. */
export const MEMORY_DIFFICULTY_PARAMS: Readonly<
  Record<Exclude<DifficultyLevel, 'adaptive'>, MemoryDifficultyParams>
> = {
  easy: { gridSize: 9, initialSequenceLength: 3, revealMs: 1100, rounds: 4, recallBaseMs: 4000, recallPerTileMs: 1200 },
  normal: { gridSize: 9, initialSequenceLength: 4, revealMs: 900, rounds: 5, recallBaseMs: 3000, recallPerTileMs: 1000 },
  hard: { gridSize: 16, initialSequenceLength: 5, revealMs: 750, rounds: 6, recallBaseMs: 2500, recallPerTileMs: 850 },
  expert: { gridSize: 16, initialSequenceLength: 6, revealMs: 600, rounds: 7, recallBaseMs: 2000, recallPerTileMs: 750 },
};

/** Adaptive tuning: neutral 3×3 board; length moves within [3, 8] per round. */
export const ADAPTIVE_PARAMS: Readonly<MemoryDifficultyParams> = Object.freeze({
  gridSize: 9,
  initialSequenceLength: 4,
  revealMs: 900,
  rounds: 6,
  recallBaseMs: 3000,
  recallPerTileMs: 1000,
  minSequenceLength: 3,
  maxSequenceLength: 8,
});

/**
 * Deterministic round-mode progression in `'mixed'` sessions.
 * Round 0 always opens with `'path'` (connected constellation forward recall)
 * before introducing Timed, Reverse Tap-Back, and Blind Recall variety.
 */
const MIXED_MODE_SCHEDULE: Readonly<Record<DifficultyLevel, readonly MemoryRoundMode[]>> = {
  easy: ['path', 'path', 'reverse', 'timed'],
  normal: ['path', 'timed', 'reverse', 'blind', 'timed'],
  hard: ['path', 'reverse', 'blind', 'timed', 'reverse', 'blind'],
  expert: ['path', 'reverse', 'blind', 'timed', 'reverse', 'blind', 'timed'],
  adaptive: ['path', 'timed', 'reverse', 'blind', 'timed', 'reverse'],
};

/** Resolve the active mechanic for a given round index, difficulty, and session mode. */
export function resolveRoundMode(
  roundIndex: number,
  level: DifficultyLevel,
  sessionMode: MemorySessionMode = 'mixed',
): MemoryRoundMode {
  if (sessionMode !== 'mixed') {
    return sessionMode;
  }
  const schedule = MIXED_MODE_SCHEDULE[level];
  return schedule[Math.max(0, roundIndex) % schedule.length];
}

/** Whether each correct tap stays confirmed on the board during recall (`false` in `blind` mode). */
export function confirmsEachTapForMode(mode: MemoryRoundMode): boolean {
  return mode !== 'blind';
}

/** Recall time budget (ms) for a `timed` round of the given sequence length. */
export function recallBudgetMs(length: number, params: MemoryDifficultyParams): number {
  const base = params.recallBaseMs ?? DEFAULT_RECALL_BASE_MS;
  const perTile = params.recallPerTileMs ?? DEFAULT_RECALL_PER_TILE_MS;
  return Math.max(1000, base + Math.max(1, length) * perTile);
}

/** Canonical parameters for a level (fresh object; never the frozen defaults). */
export function memoryParamsForLevel(level: DifficultyLevel): MemoryDifficultyParams {
  if (level === 'adaptive') {
    return { ...ADAPTIVE_PARAMS };
  }
  return { ...MEMORY_DIFFICULTY_PARAMS[level] };
}

/** Resolve a level into a full difficulty profile carrying the Memory tuning. */
export function resolveMemoryDifficulty(level: DifficultyLevel): DifficultyProfile {
  // Spread into a fresh record so the params object satisfies the SDK's
  // `Readonly<Record<string, number>>` contract.
  return resolveDifficulty(level, { ...memoryParamsForLevel(level) });
}

/**
 * Recover validated parameters from a resolved profile (e.g. a persisted
 * `difficulty` record). Throws when a required parameter is missing/non-finite
 * instead of silently producing a broken board.
 */
export function memoryParamsFromProfile(profile: DifficultyProfile): MemoryDifficultyParams {
  const p = profile.parameters;
  const requireNumber = (key: string): number => {
    const value = p[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`memory: difficulty profile is missing numeric parameter "${key}"`);
    }
    return value;
  };
  const recallBaseMs =
    p.recallBaseMs === undefined ? undefined : requireNumber('recallBaseMs');
  const recallPerTileMs =
    p.recallPerTileMs === undefined ? undefined : requireNumber('recallPerTileMs');
  const minSequenceLength =
    p.minSequenceLength === undefined ? undefined : requireNumber('minSequenceLength');
  const maxSequenceLength =
    p.maxSequenceLength === undefined ? undefined : requireNumber('maxSequenceLength');
  return {
    gridSize: requireNumber('gridSize'),
    initialSequenceLength: requireNumber('initialSequenceLength'),
    revealMs: requireNumber('revealMs'),
    rounds: requireNumber('rounds'),
    ...(recallBaseMs !== undefined ? { recallBaseMs } : {}),
    ...(recallPerTileMs !== undefined ? { recallPerTileMs } : {}),
    ...(minSequenceLength !== undefined ? { minSequenceLength } : {}),
    ...(maxSequenceLength !== undefined ? { maxSequenceLength } : {}),
  };
}

/**
 * Sequence length of the next round. Fixed levels escalate by one on a pass
 * (capped at the grid size) and hold on a failure; adaptive moves ±1 within
 * [minSequenceLength, maxSequenceLength].
 */
export function nextSequenceLength(
  prevLength: number,
  passed: boolean,
  level: DifficultyLevel,
  params: MemoryDifficultyParams,
): number {
  if (level === 'adaptive') {
    const min = params.minSequenceLength ?? params.initialSequenceLength;
    const max = params.maxSequenceLength ?? params.gridSize;
    return Math.min(max, Math.max(min, prevLength + (passed ? 1 : -1)));
  }
  return passed ? Math.min(params.gridSize, prevLength + 1) : prevLength;
}

/**
 * Final challenge rating of a session. Fixed levels report the SDK default
 * rating; adaptive reports the player's final sequence length mapped linearly
 * into [0, 1] over [minSequenceLength, maxSequenceLength].
 */
export function sessionChallengeRating(
  level: DifficultyLevel,
  profile: DifficultyProfile,
  finalSequenceLength: number,
): number {
  if (level !== 'adaptive') {
    return profile.challengeRating;
  }
  const params = memoryParamsFromProfile(profile);
  const min = params.minSequenceLength ?? params.initialSequenceLength;
  const max = params.maxSequenceLength ?? params.gridSize;
  const span = max - min;
  return span > 0
    ? Math.min(1, Math.max(0, (finalSequenceLength - min) / span))
    : profile.challengeRating;
}
