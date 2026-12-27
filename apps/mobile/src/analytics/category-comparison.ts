import type { GameSessionRecord } from '@/db';

import type { DomainInsight } from './domain-insights';
import { filterByWindow } from './windows';
import type { Direction, DomainStatus, TimeWindowKey } from './types';

export interface CategoryComparisonRow {
  domain: string;
  rating: number | null;
  status: DomainStatus;
  movement: number;
  direction: Direction;
  sessions: number;
  avgNormalized: number | null;
  bestNormalized: number | null;
  lastCompletedAt: number | null;
}

export interface CategoryComparison {
  rows: CategoryComparisonRow[];
  mappedSessions: number;
}

export function buildCategoryComparison(args: {
  insights: readonly DomainInsight[];
  sessions: readonly GameSessionRecord[];
  resolveDomain: (gameId: string) => string | null;
  nowMs: number;
  windowKey: TimeWindowKey;
}): CategoryComparison {
  const { insights, sessions, resolveDomain, nowMs, windowKey } = args;
  const inWindow = filterByWindow(sessions, nowMs, windowKey);

  const counts = new Map<string, number>();
  const sums = new Map<string, number>();
  const bests = new Map<string, number>();
  const lasts = new Map<string, number>();
  let mappedSessions = 0;

  for (const session of inWindow) {
    const domain = resolveDomain(session.gameId);
    if (domain === null) {
      continue;
    }
    mappedSessions += 1;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
    sums.set(domain, (sums.get(domain) ?? 0) + session.normalizedResult);
    const best = bests.get(domain);
    if (best === undefined || session.normalizedResult > best) {
      bests.set(domain, session.normalizedResult);
    }
    const last = lasts.get(domain);
    if (last === undefined || session.completedAt > last) {
      lasts.set(domain, session.completedAt);
    }
  }

  const rankOf = (domain: string): number => insights.findIndex((i) => i.domain === domain);

  const rows: CategoryComparisonRow[] = insights.map((insight) => {
    const count = counts.get(insight.domain) ?? 0;
    const sum = sums.get(insight.domain);
    return {
      domain: insight.domain,
      rating: insight.rating,
      status: insight.status,
      movement: insight.windowMovement,
      direction: insight.direction,
      sessions: count,
      avgNormalized: count > 0 && sum !== undefined ? sum / count : null,
      bestNormalized: count > 0 ? (bests.get(insight.domain) ?? null) : null,
      lastCompletedAt: count > 0 ? (lasts.get(insight.domain) ?? null) : null,
    };
  });

  rows.sort(
    (a, b) =>
      b.sessions - a.sessions ||
      (b.avgNormalized ?? -1) - (a.avgNormalized ?? -1) ||
      rankOf(a.domain) - rankOf(b.domain),
  );

  return { rows, mappedSessions };
}
