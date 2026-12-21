/**
 * Pure streak reconstruction (campaign 003, WP-3B, constitution §18).
 *
 * The streak is derived exclusively from activity history: the `completedAt`
 * local dates of completed sessions (`db.sessions.listRecent/listByGame`).
 * No db access here — callers read sessions and pass the date strings.
 *
 * Reconstruction semantics ("raw numbers", before any item application):
 * - `current` is the consecutive run ending at `lastActiveDate`.
 * - Last active day == today: streak alive, `current` includes today.
 * - Last active day == yesterday: streak still alive (today is in progress),
 *   `atRisk` is true — a Freeze can cover today, or activity saves it.
 * - Last active day older than yesterday: streak has BROKEN. `current` keeps
 *   the broken run so Recovery can restore it; the display number is 0 and
 *   comes from `effectiveCurrent`.
 * - `frozenDays` is always 0 here: raw history cannot see item usage; the
 *   transforms in `rules.ts` maintain it.
 *
 * All date math runs on `YYYY-MM-DD` strings with UTC as the parse vehicle
 * only — no timezone conversion, so results are identical on every host.
 */

import type { StreakState } from './types';

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Default local hour (3:00 AM) at which the logical training day rolls over. */
export const DEFAULT_LOGICAL_DAY_ROLLOVER_HOUR = 3;

/** Consecutive active days required to earn one automatic compassionate Grace Day. */
export const EARNED_GRACE_MIN_RUN = 3;

/** Compassionate rhythm framing derived from streak state and reference day. */
export type StreakRhythmStatus = 'new' | 'active' | 'grace' | 'at-risk' | 'fresh-start';

/**
 * Local logical day key (`YYYY-MM-DD`) with a configurable late-night rollover
 * hour (default 3:00 AM). Playing at 12:15 AM still attributes to the evening's
 * training day instead of abruptly breaking a rhythm at midnight.
 */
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

/**
 * Parse `YYYY-MM-DD` into a UTC-midnight Date; `null` for malformed strings
 * or impossible calendar dates (e.g. `2026-02-30`).
 */
export function toUtcDate(dateStr: string): Date | null {
  const match = DATE_RE.exec(dateStr);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Rollover check: Date.UTC(2026, 1, 30) silently becomes Mar 2.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

/** Previous local calendar date (`YYYY-MM-DD`), leap-year aware. */
export function previousDate(dateStr: string): string {
  const date = toUtcDate(dateStr);
  if (!date) {
    throw new Error(`previousDate: expected "YYYY-MM-DD", got "${dateStr}"`);
  }
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Next local calendar date (`YYYY-MM-DD`), leap-year aware. */
export function nextDate(dateStr: string): string {
  const date = toUtcDate(dateStr);
  if (!date) {
    throw new Error(`nextDate: expected "YYYY-MM-DD", got "${dateStr}"`);
  }
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** Whole days between two dates: `daysBetween(later, earlier)` >= 0. */
export function daysBetween(later: string, earlier: string): number {
  const a = toUtcDate(later);
  const b = toUtcDate(earlier);
  if (!a || !b) {
    throw new Error(`daysBetween: expected "YYYY-MM-DD", got "${later}" / "${earlier}"`);
  }
  return Math.round((a.getTime() - b.getTime()) / DAY_MS);
}

/**
 * Effective current streak for display: `current` while the streak is alive
 * (last active day is today, yesterday, or 2 days ago when an automatic
 * Earned Grace Day bridged the single missed day), 0 once it has broken.
 * Call with the same `today` used for reconstruction.
 */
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

/**
 * Derive compassionate rhythm status for UI framing without harsh streak shame:
 * - `'new'`: no sessions yet
 * - `'fresh-start'`: 2+ missed days (or un-earned single miss) — gentle reset
 * - `'grace'`: automatic Earned Grace Day bridged yesterday's rest day
 * - `'at-risk'`: last active yesterday, today still open
 * - `'active'`: active today
 */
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

/**
 * Reconstruct the raw streak from activity dates.
 *
 * Compassionate Rhythm (Earned Grace Day): after at least
 * `EARNED_GRACE_MIN_RUN` (3) consecutive active days since the start of the
 * run or the previous grace bridge, a single missed calendar day is
 * automatically bridged (`graceUsed: true`) without requiring a coin-shop
 * Shield purchase. Two or more consecutive missed days still gently reset.
 *
 * @param activityDates Local `YYYY-MM-DD` completion dates; may be unsorted,
 *   may contain duplicates, may contain future dates (ignored) and malformed
 *   entries (ignored).
 * @param today Local `YYYY-MM-DD` reference date.
 * @param coveredDates Optional `YYYY-MM-DD` dates a Freeze/Recovery has
 *   retroactively counted as active (persisted in profile settings).
 */
export function reconstructStreak(
  activityDates: readonly string[],
  today: string,
  coveredDates?: readonly string[],
): StreakState {
  const todayParsed = toUtcDate(today);
  if (!todayParsed) {
    // Defensive: an invalid `today` cannot anchor a streak; empty state.
    return { current: 0, longest: 0, lastActiveDate: null, atRisk: false, frozenDays: 0 };
  }
  const todayTime = todayParsed.getTime();

  // Normalize: dedupe, drop malformed entries and future dates (> today).
  const active = new Set<string>();
  for (const dateStr of activityDates) {
    const parsed = toUtcDate(dateStr);
    if (parsed !== null && parsed.getTime() <= todayTime) {
      active.add(dateStr);
    }
  }
  // Covered dates (Freeze/Recovery) count as active too, but never as "future".
  if (coveredDates) {
    for (const dateStr of coveredDates) {
      const parsed = toUtcDate(dateStr);
      if (parsed !== null && parsed.getTime() <= todayTime) {
        active.add(dateStr);
      }
    }
  }
  // `YYYY-MM-DD` sorts lexicographically == chronologically.
  const dates = [...active].sort();
  const lastActiveDate = dates.length > 0 ? dates[dates.length - 1] : null;

  // Walk chronologically to compute longest run and active run ending at
  // `lastActiveDate`, applying automatic Earned Grace Day for a single missed
  // calendar day whenever at least `EARNED_GRACE_MIN_RUN` consecutive active
  // days preceded it.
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
        // Earned Grace Day bridges a single rest day; player must build 3 more
        // consecutive active days to earn another automatic grace bridge.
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
      // Single missed day (yesterday) after >=3 consecutive active days is
      // automatically bridged today as a compassionate rest/grace day.
      atRisk = true;
      graceUsed = true;
    }
  }

  return graceUsed
    ? { current, longest, lastActiveDate, atRisk, frozenDays: 0, graceUsed: true }
    : { current, longest, lastActiveDate, atRisk, frozenDays: 0 };
}
