import type { TimeWindowKey } from './types';

export const WINDOW_DAYS: Readonly<Record<TimeWindowKey, number | null>> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  all: null,
};

export const WINDOW_LABELS: Readonly<Record<TimeWindowKey, string>> = {
  '7d': '7d',
  '30d': '30d',
  '90d': '90d',
  all: 'All',
};

export const WINDOW_ORDER: readonly TimeWindowKey[] = ['7d', '30d', '90d', 'all'];

const DAY_MS = 24 * 60 * 60 * 1000;

export function windowStartMs(nowMs: number, key: TimeWindowKey): number {
  const days = WINDOW_DAYS[key];
  if (days === null) {
    return -Infinity;
  }
  return nowMs - days * DAY_MS;
}

export function isWithinWindow(t: number, nowMs: number, key: TimeWindowKey): boolean {
  return t >= windowStartMs(nowMs, key) && t <= nowMs;
}

export function filterByWindow<T extends { completedAt: number }>(
  items: readonly T[],
  nowMs: number,
  key: TimeWindowKey,
): T[] {
  const start = windowStartMs(nowMs, key);
  return items.filter((item) => item.completedAt >= start && item.completedAt <= nowMs);
}

export function filterHistoryByWindow<T extends { createdAt: number }>(
  items: readonly T[],
  nowMs: number,
  key: TimeWindowKey,
): T[] {
  const start = windowStartMs(nowMs, key);
  return items.filter((item) => item.createdAt >= start && item.createdAt <= nowMs);
}
