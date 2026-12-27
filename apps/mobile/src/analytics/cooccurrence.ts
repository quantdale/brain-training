import type { GameSessionRecord } from '@/db';

import { activityLocalDate } from '@/platform/local-calendar';

export interface BreadthGroup {
  breadth: number;
  days: number;
  sessions: number;
  avgNormalized: number | null;
}

export interface DomainBreadthView {
  groups: BreadthGroup[];
  daysConsidered: number;
  unmappedDays: number;
}

export const COOCCURRENCE_CAPTION =
  'These numbers only describe what tended to co-occur in your own history. They do not mean one thing caused the other.';

export function buildDomainBreadthPerformance(
  sessions: readonly GameSessionRecord[],
  resolveDomain: (gameId: string) => string | null,
): DomainBreadthView {
  const byDay = new Map<string, { domains: Set<string>; values: number[] }>();
  let unmappedDays = 0;
  const unmappedDayKeys = new Set<string>();

  for (const session of sessions) {
    const domain = resolveDomain(session.gameId);
    const key = activityLocalDate(session);
    if (key === null) continue;
    if (domain === null) {
      unmappedDayKeys.add(key);
      continue;
    }
    let entry = byDay.get(key);
    if (!entry) {
      entry = { domains: new Set<string>(), values: [] };
      byDay.set(key, entry);
    }
    entry.domains.add(domain);
    entry.values.push(session.normalizedResult);
  }

  for (const key of unmappedDayKeys) {
    if (!byDay.has(key)) {
      unmappedDays += 1;
    }
  }

  type Agg = { days: Set<string>; sessions: number; sum: number };
  const byBreadth = new Map<number, Agg>();
  for (const [key, entry] of byDay) {
    const breadth = entry.domains.size;
    let agg = byBreadth.get(breadth);
    if (!agg) {
      agg = { days: new Set<string>(), sessions: 0, sum: 0 };
      byBreadth.set(breadth, agg);
    }
    agg.days.add(key);
    agg.sessions += entry.values.length;
    for (const v of entry.values) {
      agg.sum += v;
    }
  }

  const groups: BreadthGroup[] = [...byBreadth.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([breadth, agg]) => ({
      breadth,
      days: agg.days.size,
      sessions: agg.sessions,
      avgNormalized: agg.sessions > 0 ? agg.sum / agg.sessions : null,
    }));

  return { groups, daysConsidered: byDay.size, unmappedDays };
}
