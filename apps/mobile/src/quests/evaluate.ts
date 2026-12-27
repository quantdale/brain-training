import { currentPeriodKey, periodKeyFor } from './period';
import { activityLocalDate } from '@/platform/local-calendar';
import type { QuestDefinition, QuestEvaluation } from './types';

export interface QuestSessionSample {
  completedAt: number;
  completedLocalDate?: string | null;
  gameId: string;
  domain: string;
  xp: number;
}

export interface QuestSnapshot {
  sessions: readonly QuestSessionSample[];
  lifetime?: {
    sessionCount: number;
    totalXp: number;
  };
}

export function evaluateQuests(
  definitions: readonly QuestDefinition[],
  snapshot: QuestSnapshot,
  now: Date,
): QuestEvaluation[] {
  const calendar = createCalendarLookup();
  return definitions.map((definition) => evaluateQuestForPeriod(
    definition, snapshot, currentPeriodKey(definition.kind, now), calendar,
  ));
}

export function evaluateQuestsForDate(
  definitions: readonly QuestDefinition[],
  snapshot: QuestSnapshot,
  day: string,
): QuestEvaluation[] {
  const calendar = createCalendarLookup();
  return definitions.map((definition) => evaluateQuestForPeriod(
    definition, snapshot, periodKeyFor(definition.kind, day), calendar,
  ));
}

export function evaluateQuest(
  definition: QuestDefinition,
  snapshot: QuestSnapshot,
  now: Date,
): QuestEvaluation {
  return evaluateQuestForPeriod(definition, snapshot, currentPeriodKey(definition.kind, now));
}

function evaluateQuestForPeriod(
  definition: QuestDefinition,
  snapshot: QuestSnapshot,
  periodKey: string,
  calendar: CalendarLookup = createCalendarLookup(),
): QuestEvaluation {
  const inPeriod = periodFilter(definition, periodKey, calendar);
  const sessions = snapshot.sessions.filter(inPeriod);
  const criteria = definition.criteria;

  let progress = 0;
  const lifetime = definition.kind === 'longterm' ? snapshot.lifetime : undefined;
  switch (criteria.type) {
    case 'session-count':
      progress = lifetime ? lifetime.sessionCount : sessions.length;
      break;
    case 'domain-sessions':
      progress = sessions.filter((s) => s.domain === criteria.domain).length;
      break;
    case 'earn-xp':
      progress = lifetime
        ? lifetime.totalXp
        : sessions.reduce((sum, s) => sum + s.xp, 0);
      break;
  }

  const goal = criteria.goal;
  return { questId: definition.id, periodKey, progress, goal, completed: progress >= goal };
}

function periodFilter(
  definition: QuestDefinition,
  periodKey: string,
  calendar: CalendarLookup,
): (sample: QuestSessionSample) => boolean {
  switch (definition.kind) {
    case 'daily':
      return (s) => calendar(s, 'daily') === periodKey;
    case 'weekly':
      return (s) => calendar(s, 'weekly') === periodKey;
    case 'longterm':
      return () => true;
  }
}

type CalendarLookup = (sample: QuestSessionSample, kind: 'daily' | 'weekly') => string | null;

function createCalendarLookup(): CalendarLookup {
  const days = new Map<QuestSessionSample, string | null>();
  const weeks = new Map<string, string>();
  return (sample, kind) => {
    let day = days.get(sample);
    if (day === undefined) {
      day = activityLocalDate(sample);
      days.set(sample, day);
    }
    if (kind === 'daily' || day === null) return day;
    let week = weeks.get(day);
    if (week === undefined) {
      week = periodKeyFor('weekly', day);
      weeks.set(day, week);
    }
    return week;
  };
}
