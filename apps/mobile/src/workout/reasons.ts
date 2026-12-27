import type { GameDefinition } from "@/sdk";
import {
  STALE_DOMAIN_DAYS,
  WEAK_DOMAIN_RATING_THRESHOLD,
  type DomainRating,
  type PersonalizeOptions,
  type WorkoutSelectionReason,
} from "./personalize";
import type { WorkoutMetadata } from "./metadata";

function buildRatingIndex(domainRatings: readonly DomainRating[]): {
  ratingByDomain: Map<string, number>;
  updatedAtByDomain: Map<string, number>;
} {
  const ratingByDomain = new Map<string, number>();
  const updatedAtByDomain = new Map<string, number>();
  for (const { domain, rating, updatedAt } of domainRatings) {
    ratingByDomain.set(domain, rating);
    if (typeof updatedAt === "number") {
      updatedAtByDomain.set(domain, updatedAt);
    }
  }
  return { ratingByDomain, updatedAtByDomain };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isStale(
  updatedAt: number | undefined,
  options: PersonalizeOptions,
): boolean {
  if (options.nowMs === undefined || typeof updatedAt !== "number") {
    return false;
  }
  const maxAgeDays = options.staleDays ?? STALE_DOMAIN_DAYS;
  return options.nowMs - updatedAt > maxAgeDays * DAY_MS;
}

export function explainTemplateWorkout(
  selection: readonly GameDefinition[],
  domainRatings: readonly DomainRating[],
  recentGameIds: readonly string[],
  exclude: readonly string[] = [],
  options: PersonalizeOptions = {},
): WorkoutSelectionReason[] {
  const { ratingByDomain, updatedAtByDomain } = buildRatingIndex(domainRatings);
  const recentSet = new Set(recentGameIds);
  const excludeSet = new Set(exclude);

  return selection.map((game) => {
    if (excludeSet.has(game.id)) {
      return {
        gameId: game.id,
        kind: "excluded",
        detail: "excluded (already played)",
      };
    }
    const rating =
      ratingByDomain.get(game.primaryCategory) ?? WEAK_DOMAIN_RATING_THRESHOLD;
    if (rating < WEAK_DOMAIN_RATING_THRESHOLD) {
      return {
        gameId: game.id,
        kind: "weak-domain",
        detail: `weak ${game.primaryCategory} domain (rating ${rating})`,
      };
    }
    if (isStale(updatedAtByDomain.get(game.primaryCategory), options)) {
      const ageDays = Math.floor(
        ((options.nowMs ?? 0) -
          (updatedAtByDomain.get(game.primaryCategory) ?? 0)) /
          DAY_MS,
      );
      return {
        gameId: game.id,
        kind: "stale-domain",
        detail: `rusty ${game.primaryCategory} domain (rating ${rating}, not played for ~${ageDays}d)`,
      };
    }
    if (recentSet.has(game.id)) {
      return {
        gameId: game.id,
        kind: "recency-avoided",
        detail: "recently played, lower priority",
      };
    }
    return { gameId: game.id, kind: "selected", detail: "balanced selection" };
  });
}

export function alignedRecordedReasons(
  gameIds: readonly string[],
  metadata: WorkoutMetadata | undefined,
): WorkoutSelectionReason[] | null {
  const recorded = metadata?.reasons;
  if (!recorded || recorded.length !== gameIds.length) {
    return null;
  }
  for (let i = 0; i < gameIds.length; i += 1) {
    if (recorded[i].gameId !== gameIds[i]) {
      return null;
    }
  }
  return recorded.map((reason) => ({ ...reason }));
}
