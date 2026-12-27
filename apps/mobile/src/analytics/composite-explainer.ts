import { INITIAL_RATING, isRatingStale } from '@/db/rating';
import type { DomainRating } from '@/db';
import { computeComposite, type DomainRatingWithStaleness } from '@/rating';

export interface CompositeDomain {
  domain: string;
  rating: number;
  status: 'unseen' | 'stale' | 'fresh';
  weight: number;
  included: boolean;
}

export interface CompositeExplanation {
  composite: number;
  seenDomains: number;
  unseenDomains: number;
  staleDomains: number;
  domains: CompositeDomain[];
  initialRating: number;
  staleThresholdDays: number;
}

export function explainComposite(
  ratings: readonly DomainRating[],
  knownDomains: readonly string[],
  nowMs: number,
  staleThresholdDays = 30,
): CompositeExplanation {
  const result = computeComposite(
    ratings as DomainRatingWithStaleness[],
    knownDomains,
    nowMs,
    staleThresholdDays,
  );

  const ratingMap = new Map<string, DomainRating>();
  for (const rating of ratings) {
    ratingMap.set(rating.domain, rating);
  }

  const domains: CompositeDomain[] = [];
  let seenDomains = 0;
  let unseenDomains = 0;
  let staleDomains = 0;

  const ordered = [...knownDomains];
  for (const domain of ratingMap.keys()) {
    if (!ordered.includes(domain)) {
      ordered.push(domain);
    }
  }

  for (const domain of ordered) {
    const rating = ratingMap.get(domain);
    if (!rating) {
      unseenDomains += 1;
      domains.push({ domain, rating: INITIAL_RATING, status: 'unseen', weight: 1, included: true });
      continue;
    }
    seenDomains += 1;
    const stale = isRatingStale(rating.updatedAt, nowMs, staleThresholdDays);
    if (stale) {
      staleDomains += 1;
    }
    domains.push({
      domain,
      rating: rating.rating,
      status: stale ? 'stale' : 'fresh',
      weight: 1,
      included: true,
    });
  }

  return {
    composite: result.composite,
    seenDomains,
    unseenDomains,
    staleDomains,
    domains,
    initialRating: INITIAL_RATING,
    staleThresholdDays,
  };
}
