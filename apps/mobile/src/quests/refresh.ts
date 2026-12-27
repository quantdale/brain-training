import type { QuestKind } from './types';

export function nextRefreshAt(kind: QuestKind, now: Date): Date | null {
  switch (kind) {
    case 'daily':
      return nextLocalMidnight(now);
    case 'weekly':
      return nextIsoWeekStart(now);
    case 'longterm':
      return null;
  }
}

export function msUntilRefresh(kind: QuestKind, now: Date): number | null {
  const at = nextRefreshAt(kind, now);
  return at === null ? null : Math.max(0, at.getTime() - now.getTime());
}

function nextLocalMidnight(now: Date): Date {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  if (midnight.getTime() <= now.getTime()) {
    midnight.setDate(midnight.getDate() + 1);
  }
  return midnight;
}

function nextIsoWeekStart(now: Date): Date {
  const day = now.getDay() === 0 ? 7 : now.getDay();
  const daysUntilNextMonday = 8 - day;
  const nextMonday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysUntilNextMonday,
    0,
    0,
    0,
    0,
  );
  if (nextMonday.getTime() <= now.getTime()) {
    nextMonday.setDate(nextMonday.getDate() + 7);
  }
  return nextMonday;
}
