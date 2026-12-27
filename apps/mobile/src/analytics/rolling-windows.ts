import type { GameSessionRecord } from '@/db';

import type { Point, TimeWindowKey } from './types';
import { WINDOW_DAYS, windowStartMs } from './windows';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export function rollingAverages(
  values: readonly number[],
  n: number,
): (number | null)[] {
  if (n < 1) {
    return values.map(() => null);
  }
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= n) {
      sum -= values[i - n];
    }
    out.push(i >= n - 1 ? sum / n : null);
  }
  return out;
}

export function buildRollingAverageSeries(
  points: readonly Point[],
  n: number,
): Point[] {
  const avgs = rollingAverages(
    points.map((p) => p.value),
    n,
  );
  const out: Point[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const v = avgs[i];
    if (typeof v === 'number') {
      out.push({ t: points[i].t, value: v });
    }
  }
  return out;
}

export interface RateComparison {
  recentPerWeek: number | null;
  lifetimePerWeek: number | null;
  deltaPerWeek: number | null;
}

export function compareRates(
  sessions: readonly GameSessionRecord[],
  nowMs: number,
  windowKey: TimeWindowKey,
): RateComparison {
  const stored = sessions.filter((s) => s.completedAt <= nowMs);
  if (stored.length === 0) {
    return { recentPerWeek: null, lifetimePerWeek: null, deltaPerWeek: null };
  }

  let first = Infinity;
  for (const s of stored) {
    if (s.completedAt < first) {
      first = s.completedAt;
    }
  }
  const lifetimeWeeks = Math.max(1, (nowMs - first) / WEEK_MS);
  const lifetimePerWeek = stored.length / lifetimeWeeks;

  const windowDays = WINDOW_DAYS[windowKey];
  if (windowDays === null) {
    return { recentPerWeek: null, lifetimePerWeek, deltaPerWeek: null };
  }

  const start = windowStartMs(nowMs, windowKey);
  let recentCount = 0;
  for (const s of stored) {
    if (s.completedAt >= start && s.completedAt <= nowMs) {
      recentCount += 1;
    }
  }
  const recentPerWeek = recentCount / (windowDays / 7);
  return {
    recentPerWeek,
    lifetimePerWeek,
    deltaPerWeek: recentPerWeek - lifetimePerWeek,
  };
}
