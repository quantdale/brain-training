import type { StreakState } from './types';

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const DEFAULT_LOGICAL_DAY_ROLLOVER_HOUR = 3;

export const EARNED_GRACE_MIN_RUN = 3;

export type StreakRhythmStatus = 'new' | 'active' | 'grace' | 'at-risk' | 'fresh-start';

export function logicalDateKey(
  now: Date,
  rolloverHour: number = DEFAULT_LOGICAL_DAY_ROLLOVER_HOUR,
): string {
  if (!(now instanceof Date) || !Number.isSafeInteger(now.getTime())) {
    throw new RangeError('logicalDateKey: expected a valid safe-integer Date');
  }
  if (!Number.isInteger(rolloverHour) || rolloverHour < 0 || rolloverHour > 23) {
    throw new RangeError('logicalDateKey: rolloverHour must be an integer between 0 and 23');
  }
  const shifted = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    now.getHours() - rolloverHour,
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds(),
  );
  const year = shifted.getFullYear();
  const month = String(shifted.getMonth() + 1).padStart(2, '0');
  const day = String(shifted.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toUtcDate(dateStr: string): Date | null {
  const match = DATE_RE.exec(dateStr);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

export function previousDate(dateStr: string): string {
  const date = toUtcDate(dateStr);
  if (!date) {
    throw new Error(`previousDate: expected "YYYY-MM-DD", got "${dateStr}"`);
  }
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function nextDate(dateStr: string): string {
  const date = toUtcDate(dateStr);
  if (!date) {
    throw new Error(`nextDate: expected "YYYY-MM-DD", got "${dateStr}"`);
  }
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(later: string, earlier: string): number {
  const a = toUtcDate(later);
  const b = toUtcDate(earlier);
  if (!a || !b) {
    throw new Error(`daysBetween: expected "YYYY-MM-DD", got "${later}" / "${earlier}"`);
  }
  return Math.round((a.getTime() - b.getTime()) / DAY_MS);
}

export function effectiveCurrent(state: StreakState, today: string): number {
  if (state.lastActiveDate === null) {
    return 0;
  }
  if (
    state.lastActiveDate === today ||
    state.lastActiveDate === previousDate(today)
  ) {
    return state.current;
  }
  if (
    state.graceUsed === true &&
    daysBetween(today, state.lastActiveDate) === 2
  ) {
    return state.current;
  }
  return 0;
}

export function streakRhythmStatus(
  state: StreakState,
  today: string,
): StreakRhythmStatus {
  if (state.lastActiveDate === null) {
    return 'new';
  }
  if (effectiveCurrent(state, today) === 0) {
    return 'fresh-start';
  }
  if (state.graceUsed === true && state.atRisk) {
    return 'grace';
  }
  if (state.atRisk) {
    return 'at-risk';
  }
  return 'active';
}

export function reconstructStreak(
  activityDates: readonly string[],
  today: string,
  coveredDates?: readonly string[],
): StreakState {
  const todayParsed = toUtcDate(today);
  if (!todayParsed) {
    return { current: 0, longest: 0, lastActiveDate: null, atRisk: false, frozenDays: 0 };
  }
  const todayTime = todayParsed.getTime();

  const active = new Set<string>();
  for (const dateStr of activityDates) {
    const parsed = toUtcDate(dateStr);
    if (parsed !== null && parsed.getTime() <= todayTime) {
      active.add(dateStr);
    }
  }
  if (coveredDates) {
    for (const dateStr of coveredDates) {
      const parsed = toUtcDate(dateStr);
      if (parsed !== null && parsed.getTime() <= todayTime) {
        active.add(dateStr);
      }
    }
  }
  const dates = [...active].sort();
  const lastActiveDate = dates.length > 0 ? dates[dates.length - 1] : null;

  let longest = 0;
  let run = 0;
  let consecutiveSinceGrace = 0;
  let runUsedGrace = false;
  let prevTime: number | null = null;
  for (const dateStr of dates) {
    const time = toUtcDate(dateStr)!.getTime();
    if (prevTime === null) {
      run = 1;
      consecutiveSinceGrace = 1;
      runUsedGrace = false;
    } else {
      const gapDays = Math.round((time - prevTime) / DAY_MS) - 1;
      if (gapDays === 0) {
        run += 1;
        consecutiveSinceGrace += 1;
      } else if (gapDays === 1 && consecutiveSinceGrace >= EARNED_GRACE_MIN_RUN) {
        run += 1;
        consecutiveSinceGrace = 1;
        runUsedGrace = true;
      } else {
        run = 1;
        consecutiveSinceGrace = 1;
        runUsedGrace = false;
      }
    }
    if (run > longest) {
      longest = run;
    }
    prevTime = time;
  }

  const current = lastActiveDate !== null ? run : 0;
  let atRisk = false;
  let graceUsed = false;

  if (lastActiveDate !== null) {
    const diffFromToday = daysBetween(today, lastActiveDate);
    if (diffFromToday === 0) {
      atRisk = false;
      graceUsed = runUsedGrace;
    } else if (diffFromToday === 1) {
      atRisk = true;
      graceUsed = runUsedGrace;
    } else if (diffFromToday === 2 && consecutiveSinceGrace >= EARNED_GRACE_MIN_RUN) {
      atRisk = true;
      graceUsed = true;
    }
  }

  return graceUsed
    ? { current, longest, lastActiveDate, atRisk, frozenDays: 0, graceUsed: true }
    : { current, longest, lastActiveDate, atRisk, frozenDays: 0 };
}
