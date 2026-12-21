/**
 * Daily Workout Shuffle / Reroll Engine (V4 + free daily shuffles).
 *
 * Shuffling Today's Workout is FREE (bounded by `MAX_REROLLS_PER_DAY` per day
 * to keep deterministic daily seeds well-scoped) and runs directly on Workout
 * Engine V4 (`selectWeightedDailyWorkout`) with a deterministic reroll salt
 * (`${dateKey}#reroll-${nextRerollCount}`) — avoiding both the legacy V1/V2
 * unweighted downgrade and the O(days since 2026-01-01) chain walk.
 *
 * Legacy coin-cost helpers (`REROLL_COST_COINS`, `rerollCost`,
 * `canAffordReroll`) remain exported for backward compatibility with economy
 * simulation tests, while the live Daily Workout shuffle hook (`useWorkout`)
 * charges 0 coins and gates only on `MAX_REROLLS_PER_DAY`.
 */

import type { GameDefinition } from "@/sdk";
import type { PersonalizationContext } from "@/personalization/types";
import type { WorkoutLength } from "./metadata";
import type { DomainRating, PersonalizeOptions } from "./personalize";
import {
  buildWorkoutV3Context,
  selectWeightedDailyWorkout,
  type WeightedDailyWorkoutResult,
} from "./v3";

/** Constitution §14: daily workout shuffles are free. */
export const REROLL_FIRST_FREE = true;

/** Daily workout shuffles cost 0 coins in the live hook. */
export const WORKOUT_SHUFFLE_FREE = true;

/** Legacy escalating coin step kept exported for economy-layer contract tests. */
export const REROLL_COST_COINS = 25;

/** Hard cap on shuffles per day. */
export const MAX_REROLLS_PER_DAY = 5;

/**
 * Deterministic reroll seed salt for Engine V4 (`${dateKey}#reroll-${nextRerollCount}`).
 * Guarantees each daily shuffle draws a distinct deterministic V4 selection
 * without walking the legacy `2026-01-01` date chain.
 */
export function rerollSeedKey(dateKey: string, nextRerollCount: number): string {
  const count = Math.max(1, Math.floor(nextRerollCount));
  return `${dateKey}#reroll-${count}`;
}

/**
 * Legacy escalating coin cost helper (kept for economy-layer tests).
 * Live Daily Workout shuffles are free (`shuffleCost` always returns 0).
 */
export function rerollCost(attemptsUsed: number): number {
  if (attemptsUsed <= 0) {
    return 0;
  }
  return REROLL_COST_COINS * attemptsUsed;
}

/** Daily workout shuffle cost: always free (0 coins). */
export function shuffleCost(_attemptsUsed: number): number {
  return 0;
}

/** Whether a daily workout shuffle is available under the daily cap (free). */
export function canShuffleWorkout(attemptsUsed: number): boolean {
  return attemptsUsed < MAX_REROLLS_PER_DAY;
}

/**
 * Legacy affordability check (kept for economy-layer tests).
 */
export function canAffordReroll(
  balance: number,
  attemptsUsed: number,
): boolean {
  if (attemptsUsed >= MAX_REROLLS_PER_DAY) {
    return false;
  }
  return balance >= rerollCost(attemptsUsed);
}

export interface SelectWeightedRerollWorkoutArgs {
  games: readonly GameDefinition[];
  date: string;
  attemptsUsed: number;
  context: PersonalizationContext | null;
  exclude?: readonly string[];
  previousGames?: readonly GameDefinition[];
  length?: WorkoutLength;
  isExcluded?: (gameId: string) => boolean;
}

export interface WeightedRerollWorkoutResult extends WeightedDailyWorkoutResult {
  /** Deterministic salted key (`${date}#reroll-${nextRerollCount}`) used to seed V4. */
  seedKey: string;
  /** Next 1-based reroll attempt number. */
  nextRerollCount: number;
}

/**
 * Select the next daily workout shuffle using Workout Engine V4
 * (`selectWeightedDailyWorkout`) with a deterministic reroll salt, preserving
 * weak/undertrained/stale domain weights, 7-day exposure damping, yesterday's
 * actual workout avoidance, completed-prefix exclusions, and aligned reasons.
 */
export function selectWeightedRerollWorkout(
  args: SelectWeightedRerollWorkoutArgs,
): WeightedRerollWorkoutResult {
  const nextRerollCount = Math.max(1, Math.floor(args.attemptsUsed) + 1);
  const seedKey = rerollSeedKey(args.date, nextRerollCount);
  const weighted = selectWeightedDailyWorkout({
    games: args.games,
    date: seedKey,
    context: args.context,
    attempt: nextRerollCount,
    exclude: args.exclude,
    previousGames: args.previousGames ?? [],
    length: args.length,
    isExcluded: args.isExcluded,
  });
  return {
    ...weighted,
    seedKey,
    nextRerollCount,
  };
}

export interface NextWorkoutRerollOptions extends PersonalizeOptions {
  /** Optional prebuilt V3/V4 personalization context (used by `useWorkout`). */
  context?: PersonalizationContext | null;
  /** Yesterday's actual persisted workout games for soft consecutive-day avoidance. */
  previousGames?: readonly GameDefinition[];
  /** Ritual length variant (`short` = 2 Quick, `standard` = 4 Classic). */
  length?: WorkoutLength;
}

/**
 * Pure V4 reroll helper: returns the deterministic `attemptsUsed + 1`-th
 * Engine V4 weighted selection for `date` using `${date}#reroll-${attemptsUsed + 1}`.
 * `exclude` lists already-completed game ids that must not re-enter the tail.
 */
export function nextWorkoutAfterReroll(
  games: readonly GameDefinition[],
  date: string,
  domainRatings: readonly DomainRating[],
  _recentGameIds: readonly string[],
  attemptsUsed: number,
  exclude: readonly string[] = [],
  options: NextWorkoutRerollOptions = {},
): GameDefinition[] {
  const context =
    options.context !== undefined
      ? options.context
      : buildWorkoutV3Context({
          ratings: domainRatings,
          ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
        });
  return selectWeightedRerollWorkout({
    games,
    date,
    attemptsUsed,
    context,
    exclude,
    previousGames: options.previousGames ?? [],
    length: options.length,
  }).games;
}
