import type { GameSessionRecord } from '@/db';

import {
  extractAccuracy,
  extractDifficultyRating,
  extractReactionMs,
  extractScore,
} from './metrics-map';
import type { Point } from './types';
import { filterByWindow } from './windows';

export interface GameInsight {
  gameId: string;
  count: number;
  avgNormalized: number;
  bestNormalized: number;
  bestNormalizedSessionId: string | null;
  recentFormNormalized: number | null;
  recentFormCount: number;
  firstCompletedAt: number;
  lastCompletedAt: number;
  fastestMs: number | null;
  fastestMsSessionId: string | null;
  available: {
    score: boolean;
    accuracy: boolean;
    reaction: boolean;
    difficulty: boolean;
  };
  bestScore: number | null;
  bestScoreSessionId: string | null;
  bestAccuracy: number | null;
  bestReactionMs: number | null;
  series: {
    normalized: Point[];
    score: Point[];
    accuracy: Point[];
    reaction: Point[];
    difficulty: Point[];
  };
}

function sortedByTime(sessions: readonly GameSessionRecord[]): GameSessionRecord[] {
  return sessions.slice().sort((a, b) => a.completedAt - b.completedAt);
}

export const RECENT_FORM_SESSIONS = 5;

export function buildGameInsight(
  gameId: string,
  sessions: readonly GameSessionRecord[],
): GameInsight | null {
  if (sessions.length === 0) {
    return null;
  }

  const ordered = sortedByTime(sessions);

  let sumNormalized = 0;
  let bestNormalized = -Infinity;
  let bestNormalizedSessionId: string | null = null;
  let fastestMs: number | null = null;
  let fastestMsSessionId: string | null = null;
  let bestScore: number | null = null;
  let bestScoreSessionId: string | null = null;
  let bestAccuracy: number | null = null;
  let bestReactionMs: number | null = null;

  const normalizedSeries: Point[] = [];
  const scoreSeries: Point[] = [];
  const accuracySeries: Point[] = [];
  const reactionSeries: Point[] = [];
  const difficultySeries: Point[] = [];

  let hasScore = false;
  let hasAccuracy = false;
  let hasReaction = false;
  let hasDifficulty = false;

  for (const session of ordered) {
    sumNormalized += session.normalizedResult;
    if (session.normalizedResult > bestNormalized) {
      bestNormalized = session.normalizedResult;
      bestNormalizedSessionId = session.id;
    }
    if (fastestMs === null || session.durationMs < fastestMs) {
      fastestMs = session.durationMs;
      fastestMsSessionId = session.id;
    }

    normalizedSeries.push({ t: session.completedAt, value: session.normalizedResult });

    const score = extractScore(session.rawResult);
    if (score !== null) {
      hasScore = true;
      scoreSeries.push({ t: session.completedAt, value: score });
      if (bestScore === null || score > bestScore) {
        bestScore = score;
        bestScoreSessionId = session.id;
      }
    }

    const accuracy = extractAccuracy(session.rawResult);
    if (accuracy !== null) {
      hasAccuracy = true;
      accuracySeries.push({ t: session.completedAt, value: accuracy });
      if (bestAccuracy === null || accuracy > bestAccuracy) {
        bestAccuracy = accuracy;
      }
    }

    const reaction = extractReactionMs(session.rawResult);
    if (reaction !== null) {
      hasReaction = true;
      reactionSeries.push({ t: session.completedAt, value: reaction });
      if (bestReactionMs === null || reaction < bestReactionMs) {
        bestReactionMs = reaction;
      }
    }

    const difficulty = extractDifficultyRating(session.difficulty);
    if (difficulty !== null) {
      hasDifficulty = true;
      difficultySeries.push({ t: session.completedAt, value: difficulty });
    }
  }

  return {
    gameId,
    count: ordered.length,
    avgNormalized: sumNormalized / ordered.length,
    bestNormalized: bestNormalized === -Infinity ? 0 : bestNormalized,
    bestNormalizedSessionId,
    recentFormNormalized:
      ordered.length === 0
        ? null
        : ordered.slice(-RECENT_FORM_SESSIONS).reduce((s, x) => s + x.normalizedResult, 0) /
          Math.min(ordered.length, RECENT_FORM_SESSIONS),
    recentFormCount: Math.min(ordered.length, RECENT_FORM_SESSIONS),
    firstCompletedAt: ordered[0].completedAt,
    lastCompletedAt: ordered[ordered.length - 1].completedAt,
    fastestMs,
    fastestMsSessionId,
    available: {
      score: hasScore,
      accuracy: hasAccuracy,
      reaction: hasReaction,
      difficulty: hasDifficulty,
    },
    bestScore,
    bestScoreSessionId,
    bestAccuracy,
    bestReactionMs,
    series: {
      normalized: normalizedSeries,
      score: scoreSeries,
      accuracy: accuracySeries,
      reaction: reactionSeries,
      difficulty: difficultySeries,
    },
  };
}

export interface RecentVsLifetime {
  recentCount: number;
  lifetimeCount: number;
  recentAvgNormalized: number | null;
  lifetimeAvgNormalized: number;
  deltaAvgNormalized: number | null;
  recentBestNormalized: number | null;
  lifetimeBestNormalized: number;
  deltaBestNormalized: number | null;
  recentBestScore: number | null;
  lifetimeBestScore: number | null;
  deltaBestScore: number | null;
  recentAvgAccuracy: number | null;
  lifetimeAvgAccuracy: number | null;
  deltaAvgAccuracy: number | null;
  recentAvgReactionMs: number | null;
  lifetimeAvgReactionMs: number | null;
  deltaAvgReactionMs: number | null;
  recentAvgDifficulty: number | null;
  lifetimeAvgDifficulty: number | null;
  deltaAvgDifficulty: number | null;
}

function avgMetric(
  list: readonly GameSessionRecord[],
  extract: (session: GameSessionRecord) => number | null,
): number | null {
  let sum = 0;
  let n = 0;
  for (const session of list) {
    const value = extract(session);
    if (value !== null) {
      sum += value;
      n += 1;
    }
  }
  return n === 0 ? null : sum / n;
}

export function compareRecentVsLifetime(
  sessions: readonly GameSessionRecord[],
  recentWindowKey: '7d' | '30d' | '90d',
  nowMs: number,
): RecentVsLifetime {
  const lifetime = sortedByTime(sessions);
  const recent = filterByWindow(lifetime, nowMs, recentWindowKey);

  const avg = (list: GameSessionRecord[]) =>
    list.length === 0 ? null : list.reduce((s, x) => s + x.normalizedResult, 0) / list.length;
  const best = (list: GameSessionRecord[]) =>
    list.length === 0 ? null : list.reduce((m, x) => Math.max(m, x.normalizedResult), -Infinity);
  const bestScore = (list: GameSessionRecord[]) => {
    let value: number | null = null;
    for (const s of list) {
      const sc = extractScore(s.rawResult);
      if (sc !== null && (value === null || sc > value)) {
        value = sc;
      }
    }
    return value;
  };

  const recentAvg = avg(recent);
  const lifetimeAvg = avg(lifetime) ?? 0;
  const recentBest = best(recent);
  const lifetimeBest = best(lifetime);
  const recentScore = bestScore(recent);
  const lifetimeScore = bestScore(lifetime);

  const recentAvgAccuracy = avgMetric(recent, (s) => extractAccuracy(s.rawResult));
  const lifetimeAvgAccuracy = avgMetric(lifetime, (s) => extractAccuracy(s.rawResult));
  const recentAvgReactionMs = avgMetric(recent, (s) => extractReactionMs(s.rawResult));
  const lifetimeAvgReactionMs = avgMetric(lifetime, (s) => extractReactionMs(s.rawResult));
  const recentAvgDifficulty = avgMetric(recent, (s) => extractDifficultyRating(s.difficulty));
  const lifetimeAvgDifficulty = avgMetric(lifetime, (s) => extractDifficultyRating(s.difficulty));

  return {
    recentCount: recent.length,
    lifetimeCount: lifetime.length,
    recentAvgNormalized: recentAvg,
    lifetimeAvgNormalized: lifetimeAvg,
    deltaAvgNormalized: recentAvg === null ? null : recentAvg - lifetimeAvg,
    recentBestNormalized: recentBest === null || recentBest === -Infinity ? null : recentBest,
    lifetimeBestNormalized: lifetimeBest === null || lifetimeBest === -Infinity ? 0 : lifetimeBest,
    deltaBestNormalized:
      recentBest === null || recentBest === -Infinity || lifetimeBest === null
        ? null
        : recentBest - lifetimeBest,
    recentBestScore: recentScore,
    lifetimeBestScore: lifetimeScore,
    deltaBestScore:
      recentScore !== null && lifetimeScore !== null ? recentScore - lifetimeScore : null,
    recentAvgAccuracy,
    lifetimeAvgAccuracy,
    deltaAvgAccuracy:
      recentAvgAccuracy !== null && lifetimeAvgAccuracy !== null
        ? recentAvgAccuracy - lifetimeAvgAccuracy
        : null,
    recentAvgReactionMs,
    lifetimeAvgReactionMs,
    deltaAvgReactionMs:
      recentAvgReactionMs !== null && lifetimeAvgReactionMs !== null
        ? recentAvgReactionMs - lifetimeAvgReactionMs
        : null,
    recentAvgDifficulty,
    lifetimeAvgDifficulty,
    deltaAvgDifficulty:
      recentAvgDifficulty !== null && lifetimeAvgDifficulty !== null
        ? recentAvgDifficulty - lifetimeAvgDifficulty
        : null,
  };
}
