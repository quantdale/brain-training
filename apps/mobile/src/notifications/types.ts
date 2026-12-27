export const NOTIFICATIONS_PREFERENCE_FORMAT_VERSION = 1;

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type MinuteOfDay = number;

export type NotificationIntentKind = 'streak-reminder' | 'workout-reminder';

export interface ScheduleIntent {
  readonly kind: NotificationIntentKind;
  readonly enabled: boolean;
  readonly windowStartMinute: MinuteOfDay | null;
  readonly windowEndMinute: MinuteOfDay | null;
  readonly days: readonly DayOfWeek[];
}

export interface NotificationPreferences {
  readonly masterEnabled: boolean;
  readonly intents: readonly ScheduleIntent[];
}
