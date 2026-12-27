import { isRatingStale } from '@/db/rating';
import type { DomainRating, RatingHistoryEntry } from '@/db';

import { filterHistoryByWindow } from './windows';
import type { Direction, DomainStatus, Point, TimeWindowKey } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DomainInsight {
  domain: string;
  status: DomainStatus;
  rating: number | null;
  sessions: number;
  updatedAt: number | null;
  daysSinceUpdate: number | null;
  windowMovement: number;
  direction: Direction;
  windowEntries: number;
  windowSeries: Point[];
  bestRating: number | null;
  bestRatingAt: number | null;
}

function directionOf(delta: number): Direction {
  if (delta > 0) return 'up';
  if (delta < 0) return 'down';
  return 'flat';
}

export function buildDomainInsights(
  ratings: readonly DomainRating[],
  knownDomains: readonly string[],
  ratingHistory: readonly RatingHistoryEntry[],
  nowMs: number,
  windowKey: TimeWindowKey,
): DomainInsight[] {
  const byDomain = new Map<string, DomainRating>();
  for (const rating of ratings) {
    byDomain.set(rating.domain, rating);
  }

  const historyByDomain = new Map<string, RatingHistoryEntry[]>();
  for (const entry of ratingHistory) {
    const list = historyByDomain.get(entry.domain);
    if (list) {
      list.push(entry);
    } else {
      historyByDomain.set(entry.domain, [entry]);
    }
  }

  const domains = [...knownDomains];
  for (const domain of historyByDomain.keys()) {
    if (!domains.includes(domain)) {
      domains.push(domain);
    }
  }

  return domains.map((domain) => {
    const rating = byDomain.get(domain);
    const history = (historyByDomain.get(domain) ?? []).slice().sort(
      (a, b) =>
        a.createdAt - b.createdAt ||
        a.id - b.id ||
        a.sessionId.localeCompare(b.sessionId),
    );
    const windowHistory = filterHistoryByWindow(history, nowMs, windowKey);
    const windowSeries: Point[] = windowHistory.map((entry) => ({
      t: entry.createdAt,
      value: entry.ratingAfter,
    }));

    let bestRating: number | null = null;
    let bestRatingAt: number | null = null;
    const considerBest = (value: number, at: number) => {
      if (bestRating === null || value > bestRating || (value === bestRating && at < bestRatingAt!)) {
        bestRating = value;
        bestRatingAt = at;
      }
    };
    for (const entry of history) {
      considerBest(entry.ratingAfter, entry.createdAt);
    }
    if (rating) {
      considerBest(rating.rating, rating.updatedAt);
    }

    if (!rating) {
      return {
        domain,
        status: 'unseen',
        rating: null,
        sessions: 0,
        updatedAt: null,
        daysSinceUpdate: null,
        windowMovement: 0,
        direction: 'flat',
        windowEntries: windowHistory.length,
        windowSeries,
        bestRating,
        bestRatingAt,
      } satisfies DomainInsight;
    }

    const stale = isRatingStale(rating.updatedAt, nowMs);
    const windowMovement =
      windowHistory.length >= 1
        ? windowHistory[windowHistory.length - 1].ratingAfter - windowHistory[0].ratingAfter
        : 0;

    return {
      domain,
      status: stale ? 'stale' : 'fresh',
      rating: rating.rating,
      sessions: rating.sessions,
      updatedAt: rating.updatedAt,
      daysSinceUpdate: Math.floor((nowMs - rating.updatedAt) / DAY_MS),
      windowMovement,
      direction: directionOf(windowMovement),
      windowEntries: windowHistory.length,
      windowSeries,
      bestRating,
      bestRatingAt,
    } satisfies DomainInsight;
  });
}
