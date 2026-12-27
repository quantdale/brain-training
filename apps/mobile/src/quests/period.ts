import type { QuestKind } from './types';

export const LONGTERM_PERIOD_KEY = 'all';

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface IsoWeek {
  year: number;
  week: number;
}

export function periodKeyFor(kind: QuestKind, dateStr: string): string {
  const date = parseCivilDate(dateStr);
  switch (kind) {
    case 'daily':
      return dateStr;
    case 'weekly':
      return formatIsoWeek(isoWeekOfDay(date.valueOf()));
    case 'longterm':
      return LONGTERM_PERIOD_KEY;
  }
}

export function currentPeriodKey(kind: QuestKind, now: Date): string {
  return periodKeyFor(kind, localDateKey(now));
}

export function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`;
}

export function isoWeekKey(date: Date): string {
  return formatIsoWeek(isoWeekOf(date));
}

function formatIsoWeek({ year, week }: IsoWeek): string {
  return `${String(year).padStart(4, '0')}-W${String(week).padStart(2, '0')}`;
}

export function isoWeekOf(date: Date): IsoWeek {
  return isoWeekOfDay(utcDayMs(date.getFullYear(), date.getMonth(), date.getDate()));
}

function isoWeekOfDay(dayMs: number): IsoWeek {
  const dayNum = new Date(dayMs).getUTCDay() || 7;
  const thursdayMs = dayMs + (4 - dayNum) * 86_400_000;
  const year = new Date(thursdayMs).getUTCFullYear();
  const dayOfYear = (thursdayMs - utcDayMs(year, 0, 1)) / 86_400_000 + 1;
  return { year, week: Math.ceil(dayOfYear / 7) };
}

function parseCivilDate(dateStr: string): Date {
  const match = LOCAL_DATE_RE.exec(dateStr);
  if (!match) {
    throw new Error(`periodKeyFor: expected local date "YYYY-MM-DD", got "${dateStr}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(utcDayMs(year, month - 1, day));
  if (year < 100 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`periodKeyFor: invalid calendar date "${dateStr}"`);
  }
  return date;
}

function utcDayMs(year: number, month: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date.valueOf();
}
