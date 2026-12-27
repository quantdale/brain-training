import type { GameSessionRecord } from '@/db';

import { extractDifficultyRating } from './metrics-map';
import type { Direction, Point } from './types';

export interface DifficultyProgression {
  available: boolean;
  count: number;
  series: Point[];
  first: number | null;
  latest: number | null;
  peak: number | null;
  delta: number | null;
  direction: Direction;
  atOrAboveMedianShare: number | null;
}

function median(values: readonly number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildDifficultyProgression(
  sessions: readonly GameSessionRecord[],
): DifficultyProgression {
  const ordered = sessions.slice().sort((a, b) => a.completedAt - b.completedAt);
  const series: Point[] = [];
  for (const session of ordered) {
    const value = extractDifficultyRating(session.difficulty);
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
      latest: null,
      peak: null,
      delta: null,
      direction: 'flat',
      atOrAboveMedianShare: null,
    };
  }

  const values = series.map((p) => p.value);
  const med = median(values);
  const atOrAbove = values.filter((v) => v >= med).length;
  const delta = values.length >= 2 ? values[values.length - 1] - values[0] : null;

  return {
    available: true,
    count: series.length,
    series,
    first: values[0],
    latest: values[values.length - 1],
    peak: Math.max(...values),
    delta,
    direction: delta === null || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down',
    atOrAboveMedianShare: atOrAbove / values.length,
  };
}
