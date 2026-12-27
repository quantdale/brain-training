export type SignalKey =
  | 'weak-domain'
  | 'undertrained-domain'
  | 'stale-domain'
  | 'novelty'
  | 'performance-trend'
  | 'personal-best-proximity'
  | 'difficulty-fit'
  | 'overexposure'
  | 'composition-fit';

export interface DomainRatingView {
  domain: string;
  rating: number;
  sessions?: number;
  updatedAt?: number;
}

export interface GameAggregateView {
  gameId: string;
  count: number;
  avgNormalized: number;
  bestNormalized: number;
  lastCompletedAt: number;
}

export interface RecentSessionView {
  gameId: string;
  normalizedResult: number;
  completedAt: number;
}

export interface PersonalizationOptions {
  nowMs?: number;
  staleDays?: number;
}

export interface PersonalizationContext {
  readonly nowMs: number | null;
  readonly staleDays: number;
  readonly ratingByDomain: ReadonlyMap<string, DomainRatingView>;
  readonly aggregateByGame: ReadonlyMap<string, GameAggregateView>;
  readonly recentSessions: readonly RecentSessionView[];
}
