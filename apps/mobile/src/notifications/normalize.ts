import type {
  DayOfWeek,
  MinuteOfDay,
  NotificationIntentKind,
  NotificationPreferences,
  ScheduleIntent,
} from './types';
import { ALL_INTENT_KINDS, createEmptyScheduleIntent } from './defaults';

export const MINUTES_PER_DAY = 24 * 60;

const ALL_DAYS: readonly DayOfWeek[] = [0, 1, 2, 3, 4, 5, 6];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function toBoolean(value: unknown): boolean {
  return Boolean(value);
}

export function clampMinuteOfDay(minute: number): MinuteOfDay {
  return Math.min(MINUTES_PER_DAY - 1, Math.max(0, Math.trunc(minute)));
}

export function normalizeDays(days: unknown): readonly DayOfWeek[] {
  if (!Array.isArray(days)) {
    return [];
  }
  const seen = new Set<number>();
  for (const day of days) {
    if (isFiniteNumber(day) && Number.isInteger(day) && day >= 0 && day <= 6) {
      seen.add(day);
    }
  }
  return ALL_DAYS.filter((day) => seen.has(day));
}

export function normalizeScheduleIntent(
  input: ScheduleIntent | null | undefined,
): ScheduleIntent | null {
  if (!input) {
    return null;
  }
  if (!ALL_INTENT_KINDS.includes(input.kind)) {
    return null;
  }

  let start: MinuteOfDay | null = isFiniteNumber(input.windowStartMinute)
    ? clampMinuteOfDay(input.windowStartMinute)
    : null;
  let end: MinuteOfDay | null = isFiniteNumber(input.windowEndMinute)
    ? clampMinuteOfDay(input.windowEndMinute)
    : null;
  if (start === null || end === null || start > end) {
    start = null;
    end = null;
  }

  return {
    kind: input.kind,
    enabled: toBoolean(input.enabled),
    windowStartMinute: start,
    windowEndMinute: end,
    days: normalizeDays(input.days),
  };
}

export function normalizeNotificationPreferences(
  input: NotificationPreferences | null | undefined,
): NotificationPreferences {
  const byKind = new Map<NotificationIntentKind, ScheduleIntent>();
  const rawIntents = Array.isArray(input?.intents) ? input.intents : [];
  for (const raw of rawIntents) {
    const intent = normalizeScheduleIntent(raw);
    if (intent && !byKind.has(intent.kind)) {
      byKind.set(intent.kind, intent);
    }
  }
  const intents = ALL_INTENT_KINDS.map(
    (kind) => byKind.get(kind) ?? createEmptyScheduleIntent(kind),
  );
  return {
    masterEnabled: toBoolean(input?.masterEnabled),
    intents: Object.freeze(intents),
  };
}

export function isWindowDecided(intent: ScheduleIntent): boolean {
  return intent.windowStartMinute !== null && intent.windowEndMinute !== null;
}

export function windowCoversMinute(
  intent: ScheduleIntent,
  minute: MinuteOfDay,
): boolean {
  if (!isWindowDecided(intent)) {
    return false;
  }
  const point = clampMinuteOfDay(minute);
  return point >= intent.windowStartMinute! && point <= intent.windowEndMinute!;
}
