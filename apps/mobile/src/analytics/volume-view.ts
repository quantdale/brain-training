import type { GameSessionRecord } from '@/db';

import { activityLocalDate } from '@/platform/local-calendar';

import type { Direction, TimeWindowKey } from './types';
import { WINDOW_DAYS, windowStartMs } from './windows';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SessionVolume {
  windowSessions: number;
  previousWindowSessions: number | null;
  deltaSessions: number | null;
  direction: Direction;
  activeDays: number;
  perWeek: number | null;
  weeklyCounts: number[];
}

export function buildSessionVolume(
  sessions: readonly GameSessionRecord[],
  nowMs: number,
  windowKey: TimeWindowKey,
): SessionVolume {
  const start = windowStartMs(nowMs, windowKey);
  const windowDays = WINDOW_DAYS[windowKey];

  let windowSessions = 0;
  let activeDayKeys = new Set<string>();
  const weeklyBuckets = new Map<number, number>();

  if (windowDays !== null) {
    for (const session of sessions) {
      const t = session.completedAt;
      if (t < start || t > nowMs) {
        continue;
      }
      windowSessions += 1;
      const day = activityLocalDate(session);
      if (day !== null) activeDayKeys.add(day);
      const bucket = Math.floor((nowMs - t) / (7 * DAY_MS));
      weeklyBuckets.set(bucket, (weeklyBuckets.get(bucket) ?? 0) + 1);
    }
  } else {
    for (const session of sessions) {
      if (session.completedAt > nowMs) {
        continue;
      }
      windowSessions += 1;
      const day = activityLocalDate(session);
      if (day !== null) activeDayKeys.add(day);
    }
  }

  let previousWindowSessions: number | null = null;
  if (windowDays !== null) {
    const prevStart = start - windowDays * DAY_MS;
    previousWindowSessions = 0;
    for (const session of sessions) {
      const t = session.completedAt;
      if (t > prevStart && t < start) {
        previousWindowSessions += 1;
      }
    }
  }

  const deltaSessions =
    previousWindowSessions === null ? null : windowSessions - previousWindowSessions;
  const direction: Direction =
    deltaSessions === null || deltaSessions === 0 ? 'flat' : deltaSessions > 0 ? 'up' : 'down';

  const weeklyCounts: number[] = [];
  if (windowDays !== null) {
    const bucketCount = Math.ceil(windowDays / 7);
    for (let b = bucketCount - 1; b >= 0; b -= 1) {
      weeklyCounts.push(weeklyBuckets.get(b) ?? 0);
    }
  }

  return {
    windowSessions,
    previousWindowSessions,
    deltaSessions,
    direction,
    activeDays: activeDayKeys.size,
    perWeek: windowDays === null ? null : windowSessions / (windowDays / 7),
    weeklyCounts,
  };
}
