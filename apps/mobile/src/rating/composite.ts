import { INITIAL_RATING } from '@/db/rating';

export interface DomainRatingWithStaleness {
  domain: string;
  rating: number;
  sessions: number;
  updatedAt: number;
}

export interface CompositeResult {
  composite: number;
  domainCount: number;
  staleDomainCount: number;
  domains: string[];
}

export function computeComposite(
  domainRatings: readonly DomainRatingWithStaleness[],
  knownDomains: readonly string[],
  nowMs: number,
  staleThresholdDays: number = 30,
): CompositeResult {
  const safeThresholdDays =
    Number.isFinite(staleThresholdDays) && staleThresholdDays > 0
      ? staleThresholdDays
      : 30;
  const staleThresholdMs = safeThresholdDays * 24 * 60 * 60 * 1000;

  const ratingMap = new Map<string, DomainRatingWithStaleness>();
  for (const rating of domainRatings) {
    ratingMap.set(rating.domain, rating);
  }

  const knownSet = new Set<string>();
  const uniqueKnownDomains: string[] = [];
  for (const domain of knownDomains) {
    if (!knownSet.has(domain)) {
      knownSet.add(domain);
      uniqueKnownDomains.push(domain);
    }
  }

  let totalRating = 0;
  let domainCount = 0;
  let staleDomainCount = 0;
  const domains: string[] = [];

  for (const domain of uniqueKnownDomains) {
    const rating = ratingMap.get(domain);

    if (rating && Number.isFinite(rating.rating) && rating.sessions > 0) {
      const isStale =
        !Number.isFinite(rating.updatedAt) ||
        nowMs - rating.updatedAt > staleThresholdMs;

      totalRating += rating.rating;
      domainCount += 1;

      if (isStale) {
        staleDomainCount++;
      }
    } else {
      totalRating += INITIAL_RATING;
      domainCount += 1;
    }

    domains.push(domain);
  }

  for (const [domain, rating] of ratingMap) {
    if (!knownSet.has(domain)) {
      const isStale =
        !Number.isFinite(rating.updatedAt) ||
        nowMs - rating.updatedAt > staleThresholdMs;
      totalRating += Number.isFinite(rating.rating) ? rating.rating : INITIAL_RATING;
      domainCount += 1;

      if (isStale) {
        staleDomainCount++;
      }

      domains.push(domain);
    }
  }

  const composite = domainCount > 0 ? Math.round(totalRating / domainCount) : INITIAL_RATING;

  return {
    composite,
    domainCount,
    staleDomainCount,
    domains,
  };
}
