import type { Direction, Point } from './types';

export interface TrendSummary {
  count: number;
  first: number | null;
  last: number | null;
  delta: number | null;
  minimum: number | null;
  maximum: number | null;
  mean: number | null;
  stdDev: number | null;
  consistency: number | null;
  direction: Direction;
  slopePerDay: number | null;
}

function emptySummary(): TrendSummary {
  return {
    count: 0,
    first: null,
    last: null,
    delta: null,
    minimum: null,
    maximum: null,
    mean: null,
    stdDev: null,
    consistency: null,
    direction: 'flat',
    slopePerDay: null,
  };
}

export function summarizeTrend(values: readonly number[]): TrendSummary {
  if (values.length === 0) {
    return emptySummary();
  }
  const first = values[0];
  const last = values[values.length - 1];
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  let varianceSum = 0;
  for (const v of values) {
    varianceSum += (v - mean) * (v - mean);
  }
  const stdDev = values.length >= 2 ? Math.sqrt(varianceSum / values.length) : null;

  let consistency: number | null = null;
  if (stdDev !== null) {
    if (stdDev === 0) {
      consistency = 1;
    } else if (mean !== 0) {
      consistency = Math.max(0, Math.min(1, 1 - stdDev / Math.abs(mean)));
    }
  }

  const delta = values.length >= 2 ? last - first : null;
  const direction: Direction = delta === null || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down';

  return {
    count: values.length,
    first,
    last,
    delta,
    minimum: Math.min(...values),
    maximum: Math.max(...values),
    mean,
    stdDev,
    consistency,
    direction,
    slopePerDay: null,
  };
}

export function summarizePointTrend(points: readonly Point[]): TrendSummary {
  const base = summarizeTrend(points.map((p) => p.value));
  if (points.length < 2) {
    return base;
  }
  const t0 = points[0].t;
  const tN = points[points.length - 1].t;
  const spanDays = (tN - t0) / (24 * 60 * 60 * 1000);
  if (spanDays <= 0) {
    return base;
  }
  const n = points.length;
  const meanX = points.reduce((s, p) => s + (p.t - t0) / (24 * 60 * 60 * 1000), 0) / n;
  const meanY = base.mean ?? 0;
  let num = 0;
  let den = 0;
  for (const p of points) {
    const x = (p.t - t0) / (24 * 60 * 60 * 1000);
    num += (x - meanX) * (p.value - meanY);
    den += (x - meanX) * (x - meanX);
  }
  const slopePerDay = den > 0 ? num / den : null;
  return { ...base, slopePerDay };
}

export type TrendRead = 'higher-better' | 'lower-better' | 'neutral';

export function trendImproved(
  summary: TrendSummary,
  read: TrendRead = 'higher-better',
): boolean | null {
  if (read === 'neutral' || summary.delta === null || summary.delta === 0) {
    return null;
  }
  return read === 'lower-better' ? summary.delta < 0 : summary.delta > 0;
}
