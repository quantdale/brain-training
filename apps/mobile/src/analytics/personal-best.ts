import type { GameSessionRecord } from '@/db';

import { extractScore } from './metrics-map';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PersonalBestEvent {
  t: number;
  value: number;
  sessionId: string | null;
}

export interface PersonalBestHistory {
  events: PersonalBestEvent[];
  current: PersonalBestEvent | null;
  previous: PersonalBestEvent | null;
  timesBeaten: number;
  standingDays: number | null;
}

export interface BestPoint {
  t: number;
  value: number;
  sessionId?: string | null;
}

export function buildPersonalBestHistory(
  points: readonly BestPoint[],
  nowMs: number,
): PersonalBestHistory {
  const ordered = points.slice().sort((a, b) => a.t - b.t);
  const perInstant: BestPoint[] = [];
  for (const p of ordered) {
    const prev = perInstant[perInstant.length - 1];
    if (prev && prev.t === p.t) {
      if (p.value > prev.value) {
        perInstant[perInstant.length - 1] = p;
      }
    } else {
      perInstant.push(p);
    }
  }
  const events: PersonalBestEvent[] = [];
  let best = -Infinity;
  for (const p of perInstant) {
    if (p.value > best) {
      best = p.value;
      events.push({ t: p.t, value: p.value, sessionId: p.sessionId ?? null });
    }
  }
  const current = events.length > 0 ? events[events.length - 1] : null;
  return {
    events,
    current,
    previous: events.length >= 2 ? events[events.length - 2] : null,
    timesBeaten: Math.max(0, events.length - 1),
    standingDays:
      current === null ? null : Math.max(0, Math.floor((nowMs - current.t) / DAY_MS)),
  };
}

export function normalizedBestPoints(
  sessions: readonly GameSessionRecord[],
): BestPoint[] {
  return sessions.map((s) => ({ t: s.completedAt, value: s.normalizedResult, sessionId: s.id }));
}

export function scoreBestPoints(sessions: readonly GameSessionRecord[]): BestPoint[] {
  const out: BestPoint[] = [];
  for (const s of sessions) {
    const score = extractScore(s.rawResult);
    if (score !== null) {
      out.push({ t: s.completedAt, value: score, sessionId: s.id });
    }
  }
  return out;
}

export function buildNormalizedBestHistory(
  sessions: readonly GameSessionRecord[],
  nowMs: number,
): PersonalBestHistory {
  return buildPersonalBestHistory(normalizedBestPoints(sessions), nowMs);
}

export function buildScoreBestHistory(
  sessions: readonly GameSessionRecord[],
  nowMs: number,
): PersonalBestHistory | null {
  const points = scoreBestPoints(sessions);
  return points.length === 0 ? null : buildPersonalBestHistory(points, nowMs);
}
