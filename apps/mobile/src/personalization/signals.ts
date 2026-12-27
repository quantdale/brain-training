import { clamp01 } from '@/rating/pipeline';

import type {
  DomainRatingView,
  GameAggregateView,
  PersonalizationContext,
  PersonalizationOptions,
  RecentSessionView,
} from './types';

export const DAY_MS = 24 * 60 * 60 * 1000;

export const WEAK_DOMAIN_RATING_THRESHOLD = 1000;

export const STALE_DOMAIN_DAYS = 30;

export const WEAKNESS_FULL_AT_DROP = 200;

export const UNDERTRAINED_MIN_SESSIONS = 3;

export const NOVELTY_MAX_SESSIONS = 3;

export const FATIGUE_RECENT_SESSIONS = 10;

export const FATIGUE_FREE_SESSIONS = 2;

export const FORM_SESSIONS = 5;

export const MIN_TREND_SESSIONS = 3;

export const TREND_SATURATION = 0.2;

export const PB_PROXIMITY_GAP = 0.15;

export const FIT_BAND = {
  tooHard: 0.3,
  goodLow: 0.45,
  goodHigh: 0.75,
  tooEasy: 0.9,
} as const;

export function isDomainStale(
  updatedAt: unknown,
  nowMs: number | undefined,
  maxAgeDays: number = STALE_DOMAIN_DAYS,
): boolean {
  if (maxAgeDays <= 0) {
    throw new RangeError('isDomainStale: maxAgeDays must be > 0');
  }
  if (nowMs === undefined || typeof updatedAt !== 'number') {
    return false;
  }
  return nowMs - updatedAt > maxAgeDays * DAY_MS;
}

export function daysSinceUpdate(
  updatedAt: unknown,
  nowMs: number | undefined,
): number | null {
  if (nowMs === undefined || typeof updatedAt !== 'number') {
    return null;
  }
  return Math.floor((nowMs - updatedAt) / DAY_MS);
}

export interface DomainSignalSummary {
  domain: string;
  seen: boolean;
  rating: number;
  weak: boolean;
  weakness: number;
  sessions: number;
  stale: boolean;
  staleness: number;
  daysSinceUpdate: number | null;
}

export function computeDomainSignals(
  ratings: readonly DomainRatingView[],
  options: PersonalizationOptions = {},
): Map<string, DomainSignalSummary> {
  const staleDays = options.staleDays ?? STALE_DOMAIN_DAYS;
  const map = new Map<string, DomainSignalSummary>();
  for (const row of ratings) {
    if (
      row === null ||
      typeof row !== 'object' ||
      typeof row.domain !== 'string' ||
      !Number.isFinite(row.rating)
    ) {
      continue;
    }
    const weak = row.rating < WEAK_DOMAIN_RATING_THRESHOLD;
    const stale = isDomainStale(row.updatedAt, options.nowMs, staleDays);
    const age = daysSinceUpdate(row.updatedAt, options.nowMs);
    map.set(row.domain, {
      domain: row.domain,
      seen: true,
      rating: row.rating,
      weak,
      weakness: weak
        ? clamp01(
            (WEAK_DOMAIN_RATING_THRESHOLD - row.rating) / WEAKNESS_FULL_AT_DROP,
          )
        : 0,
      sessions: typeof row.sessions === 'number' ? row.sessions : 0,
      stale,
      staleness:
        stale && age !== null
          ? clamp01((age - staleDays) / staleDays)
          : 0,
      daysSinceUpdate: age,
    });
  }
  return map;
}

export function undertrainingValue(
  summary: DomainSignalSummary | undefined,
): number {
  const sessions = summary ? summary.sessions : 0;
  return clamp01(1 - sessions / UNDERTRAINED_MIN_SESSIONS);
}

export interface GameEvidence {
  gameId: string;
  lifetimeSessions: number;
  recentPlays: number;
  formSessions: number;
  recentFormNormalized: number | null;
  recentBestNormalized: number | null;
  lifetimeAvgNormalized: number | null;
  bestNormalized: number | null;
}

export function computeGameEvidence(
  gameId: string,
  context: PersonalizationContext,
): GameEvidence {
  let recentPlays = 0;
  const form: RecentSessionView[] = [];
  for (const session of context.recentSessions) {
    if (session.gameId !== gameId) {
      continue;
    }
    if (form.length < FORM_SESSIONS) {
      form.push(session);
    }
  }
  const fatigueWindow = context.recentSessions.slice(0, FATIGUE_RECENT_SESSIONS);
  for (const session of fatigueWindow) {
    if (session.gameId === gameId) {
      recentPlays += 1;
    }
  }

  const aggregate: GameAggregateView | undefined =
    context.aggregateByGame.get(gameId);

  return {
    gameId,
    lifetimeSessions: aggregate ? aggregate.count : form.length,
    recentPlays,
    formSessions: form.length,
    recentFormNormalized:
      form.length === 0
        ? null
        : form.reduce((sum, s) => sum + s.normalizedResult, 0) / form.length,
    recentBestNormalized:
      form.length === 0
        ? null
        : form.reduce((max, s) => Math.max(max, s.normalizedResult), -Infinity),
    lifetimeAvgNormalized: aggregate ? aggregate.avgNormalized : null,
    bestNormalized: aggregate ? aggregate.bestNormalized : null,
  };
}

export function noveltyValue(evidence: GameEvidence): number {
  return clamp01(1 - evidence.lifetimeSessions / NOVELTY_MAX_SESSIONS);
}

export function fatigueValue(evidence: GameEvidence): number {
  if (evidence.recentPlays <= FATIGUE_FREE_SESSIONS) {
    return 0;
  }
  const span = FATIGUE_RECENT_SESSIONS - FATIGUE_FREE_SESSIONS;
  return clamp01((evidence.recentPlays - FATIGUE_FREE_SESSIONS) / span);
}

export function trendValue(evidence: GameEvidence): number {
  if (
    evidence.recentFormNormalized === null ||
    evidence.lifetimeAvgNormalized === null ||
    evidence.formSessions < MIN_TREND_SESSIONS ||
    evidence.lifetimeSessions < MIN_TREND_SESSIONS
  ) {
    return 0;
  }
  return clamp01(
    (evidence.recentFormNormalized - evidence.lifetimeAvgNormalized) /
      TREND_SATURATION,
  );
}

export function personalBestProximityValue(evidence: GameEvidence): number {
  if (
    evidence.recentBestNormalized === null ||
    evidence.bestNormalized === null ||
    evidence.formSessions === 0
  ) {
    return 0;
  }
  const gap = evidence.bestNormalized - evidence.recentBestNormalized;
  if (gap < 0 || gap > PB_PROXIMITY_GAP) {
    return 0;
  }
  return clamp01(1 - gap / PB_PROXIMITY_GAP);
}

export function difficultyFitValue(evidence: GameEvidence): number {
  const x = evidence.recentFormNormalized;
  if (x === null || evidence.formSessions === 0) {
    return 0;
  }
  const { tooHard, goodLow, goodHigh, tooEasy } = FIT_BAND;
  if (x <= tooHard || x >= tooEasy) {
    return 0;
  }
  if (x < goodLow) {
    return (x - tooHard) / (goodLow - tooHard);
  }
  if (x <= goodHigh) {
    return 1;
  }
  return (tooEasy - x) / (tooEasy - goodHigh);
}
