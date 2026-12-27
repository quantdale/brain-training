import type { GameSessionRecord } from '@/db';
import { localDateKey } from '@/quests/period';
import { activityLocalDate } from '@/platform/local-calendar';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CalendarDay {
  dateKey: string;
  offsetDays: number;
  count: number;
  hasSession: boolean;
}

export interface ActivityCalendar {
  days: CalendarDay[];
  activeDays: number;
  totalSessions: number;
  avgPerActiveDay: number;
  busiest: CalendarDay | null;
}

export function buildActivityCalendar(
  sessions: readonly GameSessionRecord[],
  dayCount: number,
  nowMs: number,
): ActivityCalendar {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    const key = activityLocalDate(session);
    if (key === null) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const today = new Date(nowMs);
  const days: CalendarDay[] = [];
  for (let offset = dayCount - 1; offset >= 0; offset--) {
    const key = localDateKey(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset, 12),
    );
    const count = counts.get(key) ?? 0;
    days.push({ dateKey: key, offsetDays: offset, count, hasSession: count > 0 });
  }

  let totalSessions = 0;
  let activeDays = 0;
  let busiest: CalendarDay | null = null;
  for (const day of days) {
    totalSessions += day.count;
    if (day.count > 0) {
      activeDays += 1;
      if (!busiest || day.count > busiest.count) {
        busiest = day;
      }
    }
  }
  if (busiest) {
    for (const day of days) {
      if (day.count === busiest.count && day.offsetDays < busiest.offsetDays) {
        busiest = day;
      }
    }
  }

  return {
    days,
    activeDays,
    totalSessions,
    avgPerActiveDay: activeDays > 0 ? totalSessions / activeDays : 0,
    busiest,
  };
}

export function activityFrequencyBuckets(calendar: ActivityCalendar): { perDay: number; days: number }[] {
  const byCount = new Map<number, number>();
  for (const day of calendar.days) {
    byCount.set(day.count, (byCount.get(day.count) ?? 0) + 1);
  }
  return [...byCount.entries()]
    .map(([perDay, days]) => ({ perDay, days }))
    .sort((a, b) => a.perDay - b.perDay);
}

export function daysSinceLastSession(
  sessions: readonly GameSessionRecord[],
  nowMs: number,
): number | null {
  let last: number | null = null;
  for (const session of sessions) {
    if (session.completedAt > nowMs) {
      continue;
    }
    if (last === null || session.completedAt > last) {
      last = session.completedAt;
    }
  }
  return last === null ? null : Math.max(0, Math.floor((nowMs - last) / DAY_MS));
}

export interface ActiveRuns {
  current: number;
  longest: number;
}

export function activeRuns(calendar: ActivityCalendar): ActiveRuns {
  let longest = 0;
  let run = 0;
  for (const day of calendar.days) {
    if (day.hasSession) {
      run += 1;
      if (run > longest) {
        longest = run;
      }
    } else {
      run = 0;
    }
  }
  let current = 0;
  for (let i = calendar.days.length - 1; i >= 0; i -= 1) {
    if (!calendar.days[i].hasSession) {
      break;
    }
    current += 1;
  }
  return { current, longest };
}

function weekdayOfDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface WeekdayBucket {
  weekday: number;
  label: string;
  activeDays: number;
  sessions: number;
}

export function weekdayDistribution(calendar: ActivityCalendar): WeekdayBucket[] {
  const buckets: WeekdayBucket[] = WEEKDAY_LABELS.map((label, weekday) => ({
    weekday,
    label,
    activeDays: 0,
    sessions: 0,
  }));
  for (const day of calendar.days) {
    const bucket = buckets[weekdayOfDateKey(day.dateKey)];
    bucket.sessions += day.count;
    if (day.hasSession) {
      bucket.activeDays += 1;
    }
  }
  return buckets;
}

export interface MonthActivity {
  monthKey: string;
  sessions: number;
  activeDays: number;
}

export function monthlyActivity(calendar: ActivityCalendar): MonthActivity[] {
  const byMonth = new Map<string, MonthActivity>();
  for (const day of calendar.days) {
    const monthKey = day.dateKey.slice(0, 7);
    let entry = byMonth.get(monthKey);
    if (!entry) {
      entry = { monthKey, sessions: 0, activeDays: 0 };
      byMonth.set(monthKey, entry);
    }
    entry.sessions += day.count;
    if (day.hasSession) {
      entry.activeDays += 1;
    }
  }
  return [...byMonth.values()].sort((a, b) => (a.monthKey < b.monthKey ? -1 : 1));
}
