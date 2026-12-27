import { createRng } from "@/sdk";
import type { GameDefinition, Rng } from "@/sdk";
import {
 STALE_DOMAIN_DAYS,
 WEAK_DOMAIN_RATING_THRESHOLD,
 computeDomainSignals,
 formatStaleDomainDetail,
 formatWeakDomainDetail,
} from "@/personalization";
import type {
 DomainRatingView,
 DomainSignalSummary,
} from "@/personalization";
import { dailyWorkout } from "./today";

export type DomainRating = DomainRatingView;

export { WEAK_DOMAIN_RATING_THRESHOLD };

export { STALE_DOMAIN_DAYS };

export interface PersonalizeOptions {
 nowMs?: number;
 staleDays?: number;
}

export function reorderByWeakDomains(
 games: readonly GameDefinition[],
 domainRatings: readonly DomainRating[],
 rng: Rng,
 options: PersonalizeOptions = {},
): GameDefinition[] {
 if (games.length === 0) {
  return [];
 }

 const signals = computeDomainSignals(domainRatings, options);

 const tierOf = (summary: DomainSignalSummary | undefined): 0 | 1 | 2 => {
  if (!summary) {
   return 2;
  }
  if (summary.weak) {
   return 0;
  }
  return summary.stale ? 1 : 2;
 };

 const rated = games.map((game, index) => {
  const summary = signals.get(game.primaryCategory);
  return {
   game,
   rating: summary ? summary.rating : WEAK_DOMAIN_RATING_THRESHOLD,
   tier: tierOf(summary),
   index,
  };
 });

 return rated
  .sort((a, b) => {
   return (
    a.tier - b.tier || a.rating - b.rating || a.index - b.index
   );
  })
  .map(({ game }) => game);
}

export function rankByRecency(
 games: readonly GameDefinition[],
 recentGameIds: readonly string[],
): GameDefinition[] {
 if (games.length === 0) {
  return [];
 }

 const recentSet = new Set(recentGameIds);
 const fresh = games.filter((game) => !recentSet.has(game.id));

 const gameById = new Map<string, GameDefinition>();
 for (const game of games) {
  gameById.set(game.id, game);
 }

 const tail: GameDefinition[] = [];
 const seen = new Set<string>();
 for (const id of recentGameIds) {
  const game = gameById.get(id);
  if (game !== undefined && !seen.has(id)) {
   seen.add(id);
   tail.push(game);
  }
 }

 return [...fresh, ...tail.reverse()];
}

export function personalizedWorkout(
 games: readonly GameDefinition[],
 date: string,
 domainRatings: readonly DomainRating[],
 recentGameIds: readonly string[],
 attempt = 0,
 exclude: readonly string[] = [],
 options: PersonalizeOptions = {},
): GameDefinition[] {
 if (games.length === 0) {
  return [];
 }

 const base = dailyWorkout(games, date, attempt, exclude);
 const rng = createRng(`workout::${date}::${attempt}::personalized`);
 return reorderByWeakDomains(
  rankByRecency(base, recentGameIds),
  domainRatings,
  rng,
  options,
 );
}

export interface WorkoutSelectionReason {
  gameId: string;
  kind:
   | "weak-domain"
   | "stale-domain"
   | "recency-avoided"
   | "selected"
   | "excluded"
   | "undertrained-domain"
   | "novelty"
   | "performance-trend"
   | "personal-best-proximity"
   | "difficulty-fit"
   | "overexposure";
  detail: string;
}

export function explainPersonalizedWorkout(
 games: readonly GameDefinition[],
 date: string,
 domainRatings: readonly DomainRating[],
 recentGameIds: readonly string[],
 attempt = 0,
 exclude: readonly string[] = [],
 options: PersonalizeOptions = {},
): WorkoutSelectionReason[] {
 const selection = personalizedWorkout(
  games,
  date,
  domainRatings,
  recentGameIds,
  attempt,
  exclude,
  options,
 );
 const signals = computeDomainSignals(domainRatings, options);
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
  const summary = signals.get(game.primaryCategory);
  if (summary?.weak) {
   return {
    gameId: game.id,
    kind: "weak-domain",
    detail: formatWeakDomainDetail(summary.domain, summary.rating),
   };
  }
  if (summary?.stale) {
   return {
    gameId: game.id,
    kind: "stale-domain",
    detail: formatStaleDomainDetail(
     summary.domain,
     summary.rating,
     summary.daysSinceUpdate ?? 0,
    ),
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
