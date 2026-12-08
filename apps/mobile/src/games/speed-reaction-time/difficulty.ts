/**
 * Named difficulty → concrete Reaction Time parameters.
 *
 * `resolveSpeedDifficulty` plugs the game's tuning into the SDK's
 * `resolveDifficulty`, so the resolved profile (level, challengeRating,
 * parameters) is exactly what gets persisted with each session. Fixed levels
 * carry the SDK default challenge ratings; `adaptive` starts at the neutral
 * 0.5 baseline and the final rating is derived from the player's achieved
 * median reaction time (see `sessionChallengeRating`).
 *
 * Difficulty direction: harder levels raise the round count (fatigue/endurance
 * under time pressure), shorten the wait window (a sooner/more variable GO
 * signal catches the player off guard), raise the reaction bar
 * (lower `targetMs`/`passMs`/`failMs`), shrink the false-start budget, and
 * raise `noGoProbability` (more NO-GO trials — the inhibitory-control axis;
 * easy stays at 0 so it and the tutorial remain pure simple-RT).
 */
import { resolveDifficulty } from '@/sdk';
import type { DifficultyLevel, DifficultyProfile } from '@/sdk';

import type { SpeedDifficultyParams } from './types';

/** Back-compat default applied to difficulty profiles persisted before the
 *  Go/No-Go generator (v1.1): they contained no NO-GO trials at all. */
export const DEFAULT_NO_GO_PROBABILITY = 0;

/** Fixed-level tuning: rounds, wait window, false-start budget, reaction thresholds. */
export const SPEED_DIFFICULTY_PARAMS: Readonly<
  Record<Exclude<DifficultyLevel, 'adaptive'>, SpeedDifficultyParams>
> = {
  easy: {
    rounds: 8,
    minDelayMs: 1200,
    maxDelayMs: 3500,
    falseStartBudget: 2,
    targetMs: 450,
    passMs: 700,
    failMs: 900,
    timeoutMs: 2500,
    noGoProbability: 0,
  },
  normal: {
    rounds: 10,
    minDelayMs: 1000,
    maxDelayMs: 3000,
    falseStartBudget: 1,
    targetMs: 400,
    passMs: 600,
    failMs: 800,
    timeoutMs: 2200,
    noGoProbability: 0.15,
  },
  hard: {
    rounds: 12,
    minDelayMs: 800,
    maxDelayMs: 2500,
    falseStartBudget: 1,
    targetMs: 350,
    passMs: 550,
    failMs: 700,
    timeoutMs: 2000,
    noGoProbability: 0.25,
  },
  expert: {
    rounds: 15,
    minDelayMs: 700,
    maxDelayMs: 2000,
    falseStartBudget: 1,
    targetMs: 300,
    passMs: 500,
    failMs: 600,
    timeoutMs: 1800,
    noGoProbability: 0.35,
  },
};

/**
 * Adaptive tuning: neutral wait window; the per-round minimum delay moves
 * within [minDelayBoundMs, maxDelayBoundMs] — fast rounds widen the window
 * (harder: less preparation time), slow rounds narrow it (easier).
 */
export const ADAPTIVE_PARAMS: Readonly<SpeedDifficultyParams> = Object.freeze({
  rounds: 10,
  minDelayMs: 1000,
  maxDelayMs: 2500,
  falseStartBudget: 1,
  targetMs: 400,
  passMs: 600,
  failMs: 800,
  timeoutMs: 2200,
  minDelayBoundMs: 600,
  maxDelayBoundMs: 2200,
  delayStepMs: 150,
  noGoProbability: 0.2,
});

/** Canonical parameters for a level (fresh object; never the frozen defaults). */
export function speedParamsForLevel(level: DifficultyLevel): SpeedDifficultyParams {
  if (level === 'adaptive') {
    return { ...ADAPTIVE_PARAMS };
  }
  return { ...SPEED_DIFFICULTY_PARAMS[level] };
}

/** Resolve a level into a full difficulty profile carrying the Speed tuning. */
export function resolveSpeedDifficulty(level: DifficultyLevel): DifficultyProfile {
  // Spread into a fresh record so the params object satisfies the SDK's
  // `Readonly<Record<string, number>>` contract.
  return resolveDifficulty(level, { ...speedParamsForLevel(level) });
}

/**
 * Recover validated parameters from a resolved profile (e.g. a persisted
 * `difficulty` record). Throws when a required parameter is missing/non-finite
 * instead of silently producing a broken session.
 */
export function speedParamsFromProfile(profile: DifficultyProfile): SpeedDifficultyParams {
  const p = profile.parameters;
  const requireNumber = (key: string): number => {
    const value = p[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`speed-reaction-time: difficulty profile is missing numeric parameter "${key}"`);
    }
    return value;
  };
  const minDelayBoundMs =
    p.minDelayBoundMs === undefined ? undefined : requireNumber('minDelayBoundMs');
  const maxDelayBoundMs =
    p.maxDelayBoundMs === undefined ? undefined : requireNumber('maxDelayBoundMs');
  const delayStepMs = p.delayStepMs === undefined ? undefined : requireNumber('delayStepMs');
  // Lenient for profiles persisted before the Go/No-Go generator existed:
  // an absent probability simply means "no NO-GO trials" (the pre-1.1 behavior).
  const noGoProbability =
    p.noGoProbability === undefined ? DEFAULT_NO_GO_PROBABILITY : requireNumber('noGoProbability');
  return {
    rounds: requireNumber('rounds'),
    minDelayMs: requireNumber('minDelayMs'),
    maxDelayMs: requireNumber('maxDelayMs'),
    falseStartBudget: requireNumber('falseStartBudget'),
    targetMs: requireNumber('targetMs'),
    passMs: requireNumber('passMs'),
    failMs: requireNumber('failMs'),
    timeoutMs: requireNumber('timeoutMs'),
    noGoProbability,
    ...(minDelayBoundMs !== undefined ? { minDelayBoundMs } : {}),
    ...(maxDelayBoundMs !== undefined ? { maxDelayBoundMs } : {}),
    ...(delayStepMs !== undefined ? { delayStepMs } : {}),
  };
}

/**
 * Minimum wait used for the next round. Fixed levels keep their constant
 * `minDelayMs`; adaptive moves ±`delayStepMs` within
 * [minDelayBoundMs, maxDelayBoundMs] — a passed (fast) round widens the wait
 * window by lowering the floor, a failed round narrows it.
 */
export function nextDelayMinMs(
  prevMinDelayMs: number,
  passed: boolean,
  level: DifficultyLevel,
  params: SpeedDifficultyParams,
): number {
  if (level !== 'adaptive') {
    return params.minDelayMs;
  }
  const min = params.minDelayBoundMs ?? params.minDelayMs;
  const max = params.maxDelayBoundMs ?? params.maxDelayMs;
  const step = params.delayStepMs ?? 100;
  return Math.min(max, Math.max(min, prevMinDelayMs + (passed ? -step : step)));
}

/**
 * Final challenge rating of a session. Fixed levels report the SDK default
 * rating; adaptive maps how far the player pushed the adaptive `delayMinMs`
 * parameter into [0, 1] piecewise-linearly through (minDelayBoundMs → 1,
 * initial minDelayMs → 0.5, maxDelayBoundMs → 0), inverted so a shorter
 * minimum wait (less preparation time) is a higher challenge. Non-finite or
 * null values fall back to the profile baseline.
 */
export function sessionChallengeRating(
  level: DifficultyLevel,
  profile: DifficultyProfile,
  finalDelayMinMs: number | null,
): number {
  if (level !== 'adaptive') {
    return profile.challengeRating;
  }
  const params = speedParamsFromProfile(profile);
  const minBound = params.minDelayBoundMs ?? params.minDelayMs;
  const maxBound = params.maxDelayBoundMs ?? params.maxDelayMs;
  const span = maxBound - minBound;
  if (!(span > 0) || finalDelayMinMs === null || !Number.isFinite(finalDelayMinMs)) {
    return profile.challengeRating;
  }
  const clamped = Math.min(maxBound, Math.max(minBound, finalDelayMinMs));
  const hardSpan = params.minDelayMs - minBound;
  const easySpan = maxBound - params.minDelayMs;
  if (clamped <= params.minDelayMs && hardSpan > 0) {
    return Math.min(1, Math.max(0, 0.5 + (0.5 * (params.minDelayMs - clamped)) / hardSpan));
  }
  if (easySpan > 0) {
    return Math.min(1, Math.max(0, (0.5 * (maxBound - clamped)) / easySpan));
  }
  return 0.5;
}
