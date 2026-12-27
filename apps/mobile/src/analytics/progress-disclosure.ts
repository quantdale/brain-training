import type { GameSessionRecord } from "@/db";

import type { DomainInsight } from "./domain-insights";
import type { TrainingBalance } from "./training-balance";
import { filterByWindow } from "./windows";
import type { Direction, TimeWindowKey } from "./types";
import { activityLocalDate } from "@/platform/local-calendar";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ProgressConsistency {
  sessions: number;
  activeDays: number;
  averagePerActiveDay: number;
}

export type ProgressMovementStatus = "empty" | "insufficient" | "observed";

export interface ProgressMovement {
  status: ProgressMovementStatus;
  sampleSize: number;
  average: number | null;
  first: number | null;
  latest: number | null;
  delta: number | null;
  comparison: "window-average" | "first-to-latest" | "none";
  direction: Direction;
}

export type NextConsiderationReason =
  "not-trained" | "not-recent" | "least-practiced";

export interface NextConsideration {
  domain: string;
  reason: NextConsiderationReason;
  sessionsInWindow: number;
  daysSinceUpdate: number | null;
}

export function buildProgressConsistency(
  sessions: readonly GameSessionRecord[],
  nowMs: number,
  windowKey: TimeWindowKey,
): ProgressConsistency {
  const inWindow = filterByWindow(sessions, nowMs, windowKey);
  const days = new Set(
    inWindow.flatMap((session) => {
      const day = activityLocalDate(session);
      return day === null ? [] : [day];
    }),
  );
  return {
    sessions: inWindow.length,
    activeDays: days.size,
    averagePerActiveDay: days.size > 0 ? inWindow.length / days.size : 0,
  };
}

function movementDirection(delta: number | null): Direction {
  if (delta === null || delta === 0) return "flat";
  return delta > 0 ? "up" : "down";
}

export function buildProgressMovement(
  sessions: readonly GameSessionRecord[],
  nowMs: number,
  windowKey: TimeWindowKey,
): ProgressMovement {
  const selected = filterByWindow(sessions, nowMs, windowKey).sort(
    (a, b) => a.completedAt - b.completedAt,
  );
  const sampleSize = selected.length;
  if (sampleSize === 0) {
    return {
      status: "empty",
      sampleSize,
      average: null,
      first: null,
      latest: null,
      delta: null,
      comparison: "none",
      direction: "flat",
    };
  }

  const average =
    selected.reduce((sum, session) => sum + session.normalizedResult, 0) /
    sampleSize;
  const first = selected[0].normalizedResult;
  const latest = selected[selected.length - 1].normalizedResult;
  if (sampleSize < 2) {
    return {
      status: "insufficient",
      sampleSize,
      average,
      first,
      latest,
      delta: null,
      comparison: "none",
      direction: "flat",
    };
  }

  if (windowKey === "all") {
    const delta = latest - first;
    return {
      status: "observed",
      sampleSize,
      average,
      first,
      latest,
      delta,
      comparison: "first-to-latest",
      direction: movementDirection(delta),
    };
  }

  const lifetimeAverage =
    sessions.length > 0
      ? sessions.reduce((sum, session) => sum + session.normalizedResult, 0) /
        sessions.length
      : average;
  const delta = average - lifetimeAverage;
  return {
    status: "observed",
    sampleSize,
    average,
    first,
    latest,
    delta,
    comparison: "window-average",
    direction: movementDirection(delta),
  };
}

export function buildNextConsideration(
  insights: readonly DomainInsight[],
  balance: TrainingBalance,
): NextConsideration | null {
  const byDomain = new Map(
    insights.map((insight) => [insight.domain, insight]),
  );

  const untrained = balance.untrainedDomains.find((domain) =>
    byDomain.has(domain),
  );
  if (untrained) {
    const insight = byDomain.get(untrained);
    return {
      domain: untrained,
      reason: "not-trained",
      sessionsInWindow: 0,
      daysSinceUpdate: insight?.daysSinceUpdate ?? null,
    };
  }

  const stale = insights
    .filter((insight) => insight.status === "stale")
    .slice()
    .sort((a, b) => (b.daysSinceUpdate ?? -1) - (a.daysSinceUpdate ?? -1))[0];
  if (stale) {
    const entry = balance.perDomain.find(
      (item) => item.domain === stale.domain,
    );
    return {
      domain: stale.domain,
      reason: "not-recent",
      sessionsInWindow: entry?.sessions ?? 0,
      daysSinceUpdate: stale.daysSinceUpdate,
    };
  }

  const least = balance.perDomain[balance.perDomain.length - 1];
  if (!least) return null;
  const insight = byDomain.get(least.domain);
  return {
    domain: least.domain,
    reason: "least-practiced",
    sessionsInWindow: least.sessions,
    daysSinceUpdate: insight?.daysSinceUpdate ?? null,
  };
}

export function formatDaysSince(days: number | null): string {
  if (days === null) return "not recorded";
  return days === 0 ? "today" : `${days}d ago`;
}

export function formatDaysSinceProse(days: number | null): string {
  if (days === null) return "not recorded";
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

export const PROGRESS_DAY_MS = DAY_MS;
