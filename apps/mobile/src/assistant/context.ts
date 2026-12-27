import { levelForXp } from '@/rating';

import type {
  AssistantContextSummary,
  AssistantDomainSnapshot,
  AssistantGameSnapshot,
  DomainRatingView,
  GameAggregateView,
  RecentSessionView,
  StreakStateView,
} from './types';
import {
  ASSISTANT_CONTEXT_VERSION,
  RECENT_SESSION_LIMIT,
  STALE_DOMAIN_DAYS,
  TOP_GAME_LIMIT,
} from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AssistantContextArgs {
  ratings?: readonly DomainRatingView[];
  aggregates?: readonly GameAggregateView[];
  recentSessions?: readonly RecentSessionView[];
  totalXp?: number;
  coinBalance?: number;
  streak?: StreakStateView | null;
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
    if (out.length >= RECENT_SESSION_LIMIT) {
      break;
    }
  }
  return out;
}

function sanitizeXp(xp: number | undefined): number {
  if (!isFiniteNumber(xp)) {
    return 0;
  }
  return Math.max(0, Math.floor(xp));
}

export function buildAssistantContextSummary(
  args: AssistantContextArgs = {},
): AssistantContextSummary {
  const nowMs = isFiniteNumber(args.nowMs) ? args.nowMs : null;
  const staleDays = isFiniteNumber(args.staleDays)
    ? Math.max(0, args.staleDays)
    : STALE_DOMAIN_DAYS;

  const domains: AssistantDomainSnapshot[] = sanitizeRatings(args.ratings)
    .map((row) => {
      const sessions = isFiniteNumber(row.sessions) ? row.sessions : null;
      let stale: boolean | null = null;
      if (nowMs !== null && isFiniteNumber(row.updatedAt)) {
        stale = nowMs - row.updatedAt > staleDays * DAY_MS;
      }
      return {
        domain: row.domain,
        rating: Math.max(0, row.rating),
        sessions,
        stale,
      };
    })
    .sort((a, b) => a.rating - b.rating || (a.domain < b.domain ? -1 : 1));

  const topGames: AssistantGameSnapshot[] = sanitizeAggregates(args.aggregates)
    .slice()
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.lastCompletedAt - a.lastCompletedAt ||
        (a.gameId < b.gameId ? -1 : 1),
    )
    .slice(0, TOP_GAME_LIMIT);

  const rawStreak = args.streak ?? null;
  const streak: StreakStateView | null =
    rawStreak &&
    isFiniteNumber(rawStreak.current) &&
    isFiniteNumber(rawStreak.longest)
      ? {
          current: Math.max(0, Math.floor(rawStreak.current)),
          longest: Math.max(0, Math.floor(rawStreak.longest)),
          lastActiveDate:
            typeof rawStreak.lastActiveDate === 'string'
              ? rawStreak.lastActiveDate
              : null,
          atRisk: Boolean(rawStreak.atRisk),
        }
      : null;

  const totalXp = sanitizeXp(args.totalXp);
  const coinBalance = isFiniteNumber(args.coinBalance) ? args.coinBalance : null;

  return Object.freeze({
    contextVersion: ASSISTANT_CONTEXT_VERSION,
    generatedAtMs: nowMs,
    profile: Object.freeze({
      totalXp,
      level: levelForXp(totalXp),
      coinBalance,
    }),
    domains: Object.freeze(domains),
    topGames: Object.freeze(topGames),
    recentSessions: Object.freeze(sanitizeRecentSessions(args.recentSessions)),
    streak: streak ? Object.freeze({ ...streak }) : null,
    advisoryOnly: true as const,
  });
}
