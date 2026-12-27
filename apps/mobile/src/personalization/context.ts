import type {
  DomainRatingView,
  GameAggregateView,
  PersonalizationContext,
  RecentSessionView,
} from './types';
import { STALE_DOMAIN_DAYS } from './signals';

export interface PersonalizationContextArgs {
  ratings?: readonly DomainRatingView[];
  aggregates?: readonly GameAggregateView[];
  recentSessions?: readonly RecentSessionView[];
  nowMs?: number;
  staleDays?: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizeRatings(
  ratings: readonly DomainRatingView[] | undefined,
): DomainRatingView[] {
  if (!ratings) {
    return [];
  }
  return ratings.filter(
    (row): row is DomainRatingView =>
      typeof row?.domain === 'string' &&
      row.domain.length > 0 &&
      isFiniteNumber(row.rating),
  );
}

function sanitizeAggregates(
  aggregates: readonly GameAggregateView[] | undefined,
): GameAggregateView[] {
  if (!aggregates) {
    return [];
  }
  return aggregates.filter(
    (row): row is GameAggregateView =>
      typeof row?.gameId === 'string' &&
      row.gameId.length > 0 &&
      isFiniteNumber(row.count) &&
      isFiniteNumber(row.avgNormalized) &&
      isFiniteNumber(row.bestNormalized),
  );
}

function sanitizeRecentSessions(
  sessions: readonly RecentSessionView[] | undefined,
): RecentSessionView[] {
  if (!sessions) {
    return [];
  }
  const out: RecentSessionView[] = [];
  for (const session of sessions) {
    if (
      typeof session?.gameId !== 'string' ||
      session.gameId.length === 0 ||
      !isFiniteNumber(session.normalizedResult) ||
      !isFiniteNumber(session.completedAt)
    ) {
      continue;
    }
    out.push({
      gameId: session.gameId,
      normalizedResult: Math.min(1, Math.max(0, session.normalizedResult)),
      completedAt: session.completedAt,
    });
  }
  return out;
}

export function buildPersonalizationContext(
  args: PersonalizationContextArgs = {},
): PersonalizationContext {
  const ratingByDomain = new Map<string, DomainRatingView>();
  for (const row of sanitizeRatings(args.ratings)) {
    ratingByDomain.set(row.domain, row);
  }

  const aggregateByGame = new Map<string, GameAggregateView>();
  for (const row of sanitizeAggregates(args.aggregates)) {
    aggregateByGame.set(row.gameId, row);
  }

  return {
    nowMs: args.nowMs ?? null,
    staleDays: args.staleDays ?? STALE_DOMAIN_DAYS,
    ratingByDomain,
    aggregateByGame,
    recentSessions: Object.freeze(sanitizeRecentSessions(args.recentSessions)),
  };
}
