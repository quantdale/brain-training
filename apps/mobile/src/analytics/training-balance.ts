import type { GameSessionRecord } from '@/db';

import { filterByWindow } from './windows';
import type { TimeWindowKey } from './types';

export interface DomainSessionShare {
  domain: string;
  sessions: number;
  share: number;
}

export interface TrainingBalance {
  windowSessions: number;
  mappedSessions: number;
  unmappedSessions: number;
  perDomain: DomainSessionShare[];
  trainedDomains: number;
  untrainedDomains: string[];
  topDomain: string | null;
  topDomainShare: number | null;
}

export function buildTrainingBalance(
  sessions: readonly GameSessionRecord[],
  resolveDomain: (gameId: string) => string | null,
  knownDomains: readonly string[],
  nowMs: number,
  windowKey: TimeWindowKey,
): TrainingBalance {
  const inWindow = filterByWindow(sessions, nowMs, windowKey);

  const counts = new Map<string, number>();
  let unmappedSessions = 0;
  for (const session of inWindow) {
    const domain = resolveDomain(session.gameId);
    if (domain === null) {
      unmappedSessions += 1;
      continue;
    }
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }

  const mappedSessions = inWindow.length - unmappedSessions;

  const orderedDomains = [...knownDomains];
  for (const domain of counts.keys()) {
    if (!orderedDomains.includes(domain)) {
      orderedDomains.push(domain);
    }
  }

  const rankOf = (domain: string) => {
    const index = knownDomains.indexOf(domain);
    return index === -1 ? knownDomains.length : index;
  };

  const perDomain: DomainSessionShare[] = orderedDomains
    .map((domain) => ({
      domain,
      sessions: counts.get(domain) ?? 0,
      share: mappedSessions > 0 ? (counts.get(domain) ?? 0) / mappedSessions : 0,
    }))
    .sort((a, b) => b.sessions - a.sessions || rankOf(a.domain) - rankOf(b.domain));

  const untrainedDomains = orderedDomains.filter((d) => !counts.has(d));
  const top = perDomain.find((entry) => entry.sessions > 0) ?? null;

  return {
    windowSessions: inWindow.length,
    mappedSessions,
    unmappedSessions,
    perDomain,
    trainedDomains: counts.size,
    untrainedDomains,
    topDomain: top?.domain ?? null,
    topDomainShare: top !== null && mappedSessions > 0 ? top.share : null,
  };
}

export function balanceCoverage(
  balance: TrainingBalance,
  knownDomains: readonly string[],
): number {
  if (knownDomains.length === 0) {
    return 0;
  }
  return balance.trainedDomains / knownDomains.length;
}

export function balanceEffectiveDomains(balance: TrainingBalance): number {
  if (balance.mappedSessions === 0) {
    return 0;
  }
  const herfindahl = balance.perDomain.reduce((s, d) => s + d.share * d.share, 0);
  const effective = herfindahl > 0 ? 1 / herfindahl : 0;
  return Math.min(effective, balance.mappedSessions);
}

export interface WeeklyBalanceSlice {
  endOffsetDays: number;
  sessions: number;
  perDomain: DomainSessionShare[];
}

export function buildWeeklyBalance(
  sessions: readonly GameSessionRecord[],
  resolveDomain: (gameId: string) => string | null,
  knownDomains: readonly string[],
  nowMs: number,
  weekCount: number,
): WeeklyBalanceSlice[] {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const slices: WeeklyBalanceSlice[] = [];

  for (let w = weekCount - 1; w >= 0; w -= 1) {
    const end = nowMs - w * 7 * DAY_MS;
    const lowerExclusive = end - 7 * DAY_MS;

    const counts = new Map<string, number>();
    let mapped = 0;
    let total = 0;
    for (const session of sessions) {
      const t = session.completedAt;
      if (t <= lowerExclusive || t > end) {
        continue;
      }
      total += 1;
      const domain = resolveDomain(session.gameId);
      if (domain === null) {
        continue;
      }
      mapped += 1;
      counts.set(domain, (counts.get(domain) ?? 0) + 1);
    }

    const orderedDomains = [...knownDomains];
    for (const domain of counts.keys()) {
      if (!orderedDomains.includes(domain)) {
        orderedDomains.push(domain);
      }
    }

    slices.push({
      endOffsetDays: w * 7,
      sessions: total,
      perDomain: orderedDomains.map((domain) => ({
        domain,
        sessions: counts.get(domain) ?? 0,
        share: mapped > 0 ? (counts.get(domain) ?? 0) / mapped : 0,
      })),
    });
  }

  return slices;
}
