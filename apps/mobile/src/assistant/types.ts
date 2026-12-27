export const ASSISTANT_CONTEXT_VERSION = '1.0.0';

export const STALE_DOMAIN_DAYS = 30;

export const RECENT_SESSION_LIMIT = 10;

export const TOP_GAME_LIMIT = 3;

export type AssistantDomain = string;

export interface DomainRatingView {
  domain: AssistantDomain;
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

export interface StreakStateView {
  current: number;
  longest: number;
  lastActiveDate: string | null;
  atRisk: boolean;
}

export interface AssistantDomainSnapshot {
  domain: AssistantDomain;
  rating: number;
  sessions: number | null;
  stale: boolean | null;
}

export interface AssistantGameSnapshot {
  gameId: string;
  count: number;
  avgNormalized: number;
  bestNormalized: number;
  lastCompletedAt: number;
}

export interface AssistantProfileSnapshot {
  totalXp: number;
  level: number;
  coinBalance: number | null;
}

export interface AssistantContextSummary {
  readonly contextVersion: typeof ASSISTANT_CONTEXT_VERSION;
  readonly generatedAtMs: number | null;
  readonly profile: AssistantProfileSnapshot;
  readonly domains: readonly AssistantDomainSnapshot[];
  readonly topGames: readonly AssistantGameSnapshot[];
  readonly recentSessions: readonly RecentSessionView[];
  readonly streak: StreakStateView | null;
  readonly advisoryOnly: true;
}

export type AssistantRole = 'user' | 'assistant';

export type AssistantExchangeStatus =
  | 'complete'
  | 'aborted'
  | 'error';

export interface AssistantExchange {
  readonly id: string;
  readonly threadId: string;
  readonly role: AssistantRole;
  readonly createdAtMs: number;
  readonly text: string;
  readonly status: AssistantExchangeStatus;
}

export interface AssistantThreadSummary {
  readonly id: string;
  readonly title: string | null;
  readonly createdAtMs: number;
  readonly lastActivityAtMs: number;
  readonly exchangeCount: number;
}
