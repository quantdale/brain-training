import type { GameSessionRecord } from '@/db';

import { extractAccuracy, extractReactionMs } from './metrics-map';
import type { Direction, Point } from './types';

export const METRIC_TREND_RECENT = 5;

export interface MetricTrend {
  available: boolean;
  count: number;
  series: Point[];
  first: number | null;
  last: number | null;
  delta: number | null;
  mean: number | null;
  recentMean: number | null;
  direction: Direction;
}

function buildExtractedTrend(
  sessions: readonly GameSessionRecord[],
  extract: (session: GameSessionRecord) => number | null,
): MetricTrend {
  const ordered = sessions.slice().sort((a, b) => a.completedAt - b.completedAt);
  const series: Point[] = [];
  for (const session of ordered) {
    const value = extract(session);
    if (value !== null) {
      series.push({ t: session.completedAt, value });
    }
  }
  if (series.length === 0) {
    return {
      available: false,
      count: 0,
      series: [],
      first: null,
      last: null,
      delta: null,
      mean: null,
      recentMean: null,
      direction: 'flat',
    };
  }
  const values = series.map((p) => p.value);
  const recentSlice = values.slice(-METRIC_TREND_RECENT);
  const delta = values.length >= 2 ? values[values.length - 1] - values[0] : null;
  return {
    available: true,
    count: series.length,
    series,
    first: values[0],
    last: values[values.length - 1],
    delta,
    mean: values.reduce((s, v) => s + v, 0) / values.length,
    recentMean: recentSlice.reduce((s, v) => s + v, 0) / recentSlice.length,
    direction: delta === null || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down',
  };
}

export function buildAccuracyTrend(sessions: readonly GameSessionRecord[]): MetricTrend {
  return buildExtractedTrend(sessions, (s) => extractAccuracy(s.rawResult));
}

export function buildReactionTrend(sessions: readonly GameSessionRecord[]): MetricTrend {
  return buildExtractedTrend(sessions, (s) => extractReactionMs(s.rawResult));
}
