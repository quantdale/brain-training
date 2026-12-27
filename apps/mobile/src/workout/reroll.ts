import type { GameDefinition } from "@/sdk";
import type { PersonalizationContext } from "@/personalization/types";
import type { WorkoutLength } from "./metadata";
import type { DomainRating, PersonalizeOptions } from "./personalize";
import {
  buildWorkoutV3Context,
  selectWeightedDailyWorkout,
  type WeightedDailyWorkoutResult,
} from "./v3";

export const REROLL_FIRST_FREE = true;

export const WORKOUT_SHUFFLE_FREE = true;

export const REROLL_COST_COINS = 25;

export const MAX_REROLLS_PER_DAY = 5;

export function rerollSeedKey(dateKey: string, nextRerollCount: number): string {
  const count = Math.max(1, Math.floor(nextRerollCount));
  return `${dateKey}#reroll-${count}`;
}

export function rerollCost(attemptsUsed: number): number {
  if (attemptsUsed <= 0) {
    return 0;
  }
  return REROLL_COST_COINS * attemptsUsed;
}

export function shuffleCost(_attemptsUsed: number): number {
  return 0;
}

export function canShuffleWorkout(attemptsUsed: number): boolean {
  return attemptsUsed < MAX_REROLLS_PER_DAY;
}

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
  seedKey: string;
  nextRerollCount: number;
}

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
  context?: PersonalizationContext | null;
  previousGames?: readonly GameDefinition[];
  length?: WorkoutLength;
}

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
