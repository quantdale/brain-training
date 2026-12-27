import {
  evaluateAchievements,
  ACHIEVEMENT_DEFINITIONS_V1,
} from "@/achievements";
import type { AchievementSnapshot } from "@/achievements";
import type { AppDatabase } from "@/db";
import { resolveGameMetadata } from "@/registry/registry";
import { reconstructStreak, readCoveredDates } from "@/streaks";
import {
  currentPeriodKey,
  periodKeyFor,
  evaluateQuests,
  evaluateQuestsForDate,
  QUEST_DEFINITIONS_V1,
  selectActiveQuests,
  selectActiveQuestsForDate,
  type QuestSessionSample,
  type QuestSnapshot,
} from "@/quests";
import { localDateString } from "@/workout/today";
import { activityLocalDate } from "@/platform/local-calendar";

const SYNC_SESSION_SCAN_LIMIT = 5000;

const QUEST_CATCH_UP_PERIODS = { daily: 7, weekly: 4 } as const;

export const ACCURACY_SESSIONS_THRESHOLD = 0.8;
export const PERFECT_SESSIONS_THRESHOLD = 0.9;

export async function buildQuestSamples(
  db: AppDatabase,
  limit = SYNC_SESSION_SCAN_LIMIT,
  throughMs?: number,
): Promise<QuestSessionSample[]> {
  const rows = await db.sessions.listLightweight(limit, throughMs);
  return rows.map((row) => ({
    completedAt: row.completedAt,
    completedLocalDate: row.completedLocalDate,
    gameId: row.gameId,
    domain: resolveGameMetadata(row.gameId)?.primaryCategory ?? "Unknown",
    xp: row.xp,
  }));
}

export async function syncQuestProgress(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<QuestSnapshot> {
  const throughMs = now.getTime();
  const [rows, sessionCount, sessionXp, rewardXp] = await Promise.all([
    db.sessions.listLightweight(SYNC_SESSION_SCAN_LIMIT, throughMs),
    db.sessions.countSessions({ toMs: throughMs }),
    db.sessions.getTotalXp(throughMs),
    db.xpAwards.getTotalAwardedXp(throughMs),
  ]);
  const snapshot: QuestSnapshot = {
    sessions: rows.map((row) => ({
      completedAt: row.completedAt,
      completedLocalDate: row.completedLocalDate,
      gameId: row.gameId,
      domain: resolveGameMetadata(row.gameId)?.primaryCategory ?? "Unknown",
      xp: row.xp,
    })),
    lifetime: { sessionCount, totalXp: sessionXp + rewardXp },
  };
  const active = selectActiveQuests(QUEST_DEFINITIONS_V1, now);
  const evaluations = evaluateQuests(active, snapshot, now);
  for (const evaluation of evaluations) {
    await db.quests.recordProgress({
      questId: evaluation.questId,
      period: evaluation.periodKey,
      progress: evaluation.progress,
      completedAt: evaluation.completed ? now.getTime() : null,
    });
  }
  await catchUpEndedQuestPeriods(db, snapshot, now);
  return snapshot;
}

async function catchUpEndedQuestPeriods(
  db: AppDatabase,
  snapshot: QuestSnapshot,
  now: Date,
): Promise<void> {
  for (const kind of ["daily", "weekly"] as const) {
    const currentKey = currentPeriodKey(kind, now);
    const newestByPeriod = new Map<string, { at: number; day: string }>();
    for (const sample of snapshot.sessions) {
      const day = activityLocalDate(sample);
      if (day === null) continue;
      const key = periodKeyFor(kind, day);
      if (key >= currentKey || newestByPeriod.has(key)) {
        continue;
      }
      if (newestByPeriod.size === QUEST_CATCH_UP_PERIODS[kind]) {
        break;
      }
      newestByPeriod.set(key, { at: sample.completedAt, day });
    }

    for (const [period, newest] of newestByPeriod) {
      const newestAt = newest.at;
      const earned = evaluateQuestsForDate(
        selectActiveQuestsForDate(QUEST_DEFINITIONS_V1, newest.day).filter(
          (definition) => definition.kind === kind,
        ),
        snapshot,
        newest.day,
      ).filter((evaluation) => evaluation.completed);
      if (earned.length === 0) {
        continue;
      }
      const recorded = new Set(
        (await db.quests.listProgressForPeriod(period))
          .filter((row) => row.completedAt !== null)
          .map((row) => row.questId),
      );
      for (const evaluation of earned) {
        if (recorded.has(evaluation.questId)) {
          continue;
        }
        await db.quests.recordProgress({
          questId: evaluation.questId,
          period,
          progress: evaluation.progress,
          completedAt: newestAt,
        });
      }
    }
  }
}

export async function buildAchievementSnapshot(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<AchievementSnapshot> {
  const throughMs = now.getTime();
  const [
    sessionCount,
    sessionXp,
    xpAwardsTotal,
    distinctGames,
    activeDays,
    accuracySessions,
    perfectSessions,
    bestNormalized,
    workoutsCompleted,
    gameIdCounts,
    activityDates,
  ] = await Promise.all([
    db.sessions.getCount(throughMs),
    db.sessions.getTotalXp(throughMs),
    db.xpAwards.getTotalAwardedXp(throughMs),
    db.sessions.getDistinctGameCount(throughMs),
    db.sessions.getDistinctActivityDateCount(throughMs),
    db.sessions.getAccuracySessionCount(ACCURACY_SESSIONS_THRESHOLD, throughMs),
    db.sessions.getAccuracySessionCount(PERFECT_SESSIONS_THRESHOLD, throughMs),
    db.sessions.getBestNormalized(throughMs),
    db.workouts.countCompleted(localDateString(now)),
    db.sessions.getGameIdCounts(throughMs),
    db.sessions.getDistinctActivityDates(throughMs),
  ]);

  const domainSessions: Record<string, number> = {};
  const domainSet = new Set<string>();
  for (const [gameId, count] of Object.entries(gameIdCounts)) {
    const domain = resolveGameMetadata(gameId)?.primaryCategory;
    if (!domain) {
      continue;
    }
    domainSessions[domain] = (domainSessions[domain] ?? 0) + count;
    domainSet.add(domain);
  }

  const today = localDateString(now);
  const coveredDates = readCoveredDates(
    (await db.profile.get())?.settings ?? {},
  );
  const longestStreak = reconstructStreak(
    activityDates,
    today,
    coveredDates,
  ).longest;

  return {
    sessionCount,
    totalXp: sessionXp + xpAwardsTotal,
    domainSessions,
    longestStreak,
    perfectSessions,
    distinctGames,
    domainCoverage: domainSet.size,
    activeDays,
    accuracySessions,
    bestNormalized,
    workoutsCompleted,
  };
}

export async function syncAchievements(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<void> {
  const snapshot = await buildAchievementSnapshot(db, now);
  for (const id of evaluateAchievements(ACHIEVEMENT_DEFINITIONS_V1, snapshot)) {
    await db.achievements.unlock(id);
  }
}
