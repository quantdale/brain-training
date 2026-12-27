import type {
  NotificationIntentKind,
  NotificationPreferences,
  ScheduleIntent,
} from './types';

export const ALL_INTENT_KINDS: readonly NotificationIntentKind[] = [
  'streak-reminder',
  'workout-reminder',
];

export function createEmptyScheduleIntent(kind: NotificationIntentKind): ScheduleIntent {
  return {
    kind,
    enabled: false,
    windowStartMinute: null,
    windowEndMinute: null,
    days: [],
  };
}

export function createEmptyNotificationPreferences(): NotificationPreferences {
  return {
    masterEnabled: false,
    intents: Object.freeze(ALL_INTENT_KINDS.map(createEmptyScheduleIntent)),
  };
}
