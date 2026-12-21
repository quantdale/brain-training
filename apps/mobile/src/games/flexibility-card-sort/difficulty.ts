/**
 * Named difficulty → concrete Card Sort parameters.
 *
 * `resolveFlexibilityDifficulty` plugs the game's tuning into the SDK's
 * `resolveDifficulty`, so the resolved profile (level, challengeRating,
 * parameters) is exactly what gets persisted with each session. Fixed levels
 * carry the SDK default challenge ratings; `adaptive` starts at the neutral
 * 0.5 baseline and the final rating is derived from the switch frequency the
 * player settled at (see `sessionChallengeRating`).
 *
 * Difficulty is driven by four dials: the size of the card alphabet (more
 * shapes/colors = more visual load), the rule-switch frequency (fewer rounds
 * per block = more frequent re-anchoring), the notice duration (shorter
 * notices punish slow rule re-anchoring), and the speed target.
 *
 * A fifth dial (campaign 014, Packet F) drives rule DISCOVERY rather than
 * switching: `discoveryRate` is the per-block probability that a block after
 * the first runs with its sorting rule unannounced — the player must infer it
 * from keep/reject feedback. Easy pins it to 0; hard/expert weight discovery
 * blocks more heavily than normal.
 */
import { resolveDifficulty } from '@/sdk';
import type { DifficultyLevel, DifficultyProfile } from '@/sdk';

import type { FlexibilityDifficultyParams } from './types';

/** Fixed-level tuning: 3-dim (Easy/Normal) → 4-dim (Hard/Expert) WCST parameters. */
export const FLEXIBILITY_DIFFICULTY_PARAMS: Readonly<
  Record<Exclude<DifficultyLevel, 'adaptive'>, FlexibilityDifficultyParams>
> = {
  easy: {
    numShapes: 3,
    numColors: 3,
    numCounts: 3,
    numFills: 1,
    numDimensions: 3,
    rounds: 8,
    switchEvery: 4,
    noticeMs: 2000,
    speedTargetMs: 6000,
    discoveryRate: 0,
  },
  normal: {
    numShapes: 3,
    numColors: 3,
    numCounts: 3,
    numFills: 1,
    numDimensions: 3,
    rounds: 10,
    switchEvery: 3,
    noticeMs: 1600,
    speedTargetMs: 5000,
    discoveryRate: 0.34,
  },
  hard: {
    numShapes: 4,
    numColors: 4,
    numCounts: 4,
    numFills: 3,
    numDimensions: 4,
    rounds: 12,
    switchEvery: 3,
    noticeMs: 1200,
    speedTargetMs: 4000,
    discoveryRate: 0.6,
  },
  expert: {
    numShapes: 4,
    numColors: 4,
    numCounts: 4,
    numFills: 3,
    numDimensions: 4,
    rounds: 12,
    switchEvery: 3,
    noticeMs: 900,
    speedTargetMs: 3000,
    discoveryRate: 0.75,
  },
};

/**
 * Adaptive tuning: 4-dimension WCST alphabet; the switch frequency moves within
 * [3, 6] per block based on the previous block's accuracy (floor >= 3 whenever
 * discoveryRate > 0 so rule inference is always solvable).
 */
export const ADAPTIVE_PARAMS: Readonly<FlexibilityDifficultyParams> = Object.freeze({
  numShapes: 3,
  numColors: 3,
  numCounts: 3,
  numFills: 3,
  numDimensions: 4,
  rounds: 12,
  switchEvery: 4,
  noticeMs: 1200,
  speedTargetMs: 4000,
  discoveryRate: 0.5,
  minSwitchEvery: 3,
  maxSwitchEvery: 6,
});

/** Canonical parameters for a level (fresh object; never the frozen defaults). */
export function flexibilityParamsForLevel(level: DifficultyLevel): FlexibilityDifficultyParams {
  if (level === 'adaptive') {
    return { ...ADAPTIVE_PARAMS };
  }
  return { ...FLEXIBILITY_DIFFICULTY_PARAMS[level] };
}

/** Resolve a level into a full difficulty profile carrying the Card Sort tuning. */
export function resolveFlexibilityDifficulty(level: DifficultyLevel): DifficultyProfile {
  // Spread into a fresh record so the params object satisfies the SDK's
  // `Readonly<Record<string, number>>` contract.
  return resolveDifficulty(level, { ...flexibilityParamsForLevel(level) });
}

/**
 * Recover validated parameters from a resolved profile (e.g. a persisted
 * `difficulty` record). Throws when a required parameter is missing/non-finite
 * instead of silently producing a broken round.
 */
export function flexibilityParamsFromProfile(
  profile: DifficultyProfile,
): FlexibilityDifficultyParams {
  const p = profile.parameters;
  const requireNumber = (key: string): number => {
    const value = p[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`flexibility-card-sort: difficulty profile is missing numeric parameter "${key}"`);
    }
    return value;
  };
  const minSwitchEvery =
    p.minSwitchEvery === undefined ? undefined : requireNumber('minSwitchEvery');
  const maxSwitchEvery =
    p.maxSwitchEvery === undefined ? undefined : requireNumber('maxSwitchEvery');
  return {
    numShapes: requireNumber('numShapes'),
    numColors: requireNumber('numColors'),
    numCounts: p.numCounts === undefined ? 3 : requireNumber('numCounts'),
    numFills: p.numFills === undefined ? 1 : requireNumber('numFills'),
    numDimensions: p.numDimensions === undefined ? 3 : requireNumber('numDimensions'),
    rounds: requireNumber('rounds'),
    switchEvery: requireNumber('switchEvery'),
    noticeMs: requireNumber('noticeMs'),
    speedTargetMs: requireNumber('speedTargetMs'),
    discoveryRate: requireNumber('discoveryRate'),
    ...(minSwitchEvery !== undefined ? { minSwitchEvery } : {}),
    ...(maxSwitchEvery !== undefined ? { maxSwitchEvery } : {}),
  };
}

/**
 * Minimum solvable block length: any session with hidden-rule discovery blocks
 * (`discoveryRate > 0`) requires at least 3 rounds per block so players can
 * observe a miss, infer the hidden rule, and apply it before the next shift.
 */
export const MIN_DISCOVERY_SWITCH_EVERY = 3;

/** Clamp `switchEvery` to >= 3 whenever `discoveryRate > 0`. */
export function enforceDiscoverySwitchFloor(
  switchEvery: number,
  discoveryRate: number,
): number {
  return discoveryRate > 0 ? Math.max(MIN_DISCOVERY_SWITCH_EVERY, switchEvery) : Math.max(1, switchEvery);
}

/**
 * Switch frequency of the next rule block. Fixed levels keep the constant
 * `switchEvery` (floored at 3 when `discoveryRate > 0`); adaptive adjusts
 * within [minSwitchEvery, maxSwitchEvery] from the just-finished block's
 * accuracy: a perfect block gets harder (shorter block → more switches),
 * a poor block (≤ 50% correct) gets easier.
 */
export function nextSwitchEvery(
  level: DifficultyLevel,
  prevSwitchEvery: number,
  blockAccuracy: number,
  params: FlexibilityDifficultyParams,
): number {
  if (level !== 'adaptive') {
    return enforceDiscoverySwitchFloor(prevSwitchEvery, params.discoveryRate);
  }
  const min = enforceDiscoverySwitchFloor(params.minSwitchEvery ?? 1, params.discoveryRate);
  const max = Math.max(min, params.maxSwitchEvery ?? prevSwitchEvery);
  if (blockAccuracy >= 1) {
    return Math.max(min, prevSwitchEvery - 1);
  }
  if (blockAccuracy <= 0.5) {
    return Math.min(max, prevSwitchEvery + 1);
  }
  return Math.min(max, Math.max(min, prevSwitchEvery));
}

/**
 * Final challenge rating of a session. Fixed levels report the SDK default
 * rating; adaptive reports the player's final switch frequency mapped
 * linearly into [0, 1] (fewer rounds per block = harder = higher rating).
 */
export function sessionChallengeRating(
  level: DifficultyLevel,
  profile: DifficultyProfile,
  finalSwitchEvery: number,
): number {
  if (level !== 'adaptive') {
    return profile.challengeRating;
  }
  const params = flexibilityParamsFromProfile(profile);
  const min = params.minSwitchEvery ?? 1;
  const max = params.maxSwitchEvery ?? finalSwitchEvery;
  const span = max - min;
  return span > 0
    ? Math.min(1, Math.max(0, 1 - (finalSwitchEvery - min) / span))
    : profile.challengeRating;
}
