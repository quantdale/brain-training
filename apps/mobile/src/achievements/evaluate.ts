import type {
 AchievementDef,
 AchievementProgress,
 AchievementSnapshot,
} from "./types";

export function evaluateAchievements(
 definitions: readonly AchievementDef[],
 snapshot: AchievementSnapshot,
): string[] {
 return definitions
  .filter((definition) => isMet(definition.criteria, snapshot))
  .map((definition) => definition.id);
}

export function evaluateAchievementProgress(
 definition: AchievementDef,
 snapshot: AchievementSnapshot,
): AchievementProgress {
 const { progress, goal } = rawProgress(definition, snapshot);
 const completed = progress >= goal;
 const ratio = goal <= 0 ? (completed ? 1 : 0) : Math.min(progress / goal, 1);
 return { achievementId: definition.id, progress, goal, completed, ratio };
}

function rawProgress(
 definition: AchievementDef,
 snapshot: AchievementSnapshot,
): { progress: number; goal: number } {
 const criteria = definition.criteria;
 switch (criteria.type) {
  case "session-count":
   return { progress: snapshot.sessionCount, goal: criteria.goal };
  case "total-xp":
   return { progress: snapshot.totalXp, goal: criteria.goal };
  case "domain-sessions":
   return {
    progress: snapshot.domainSessions?.[criteria.domain] ?? 0,
    goal: criteria.goal,
   };
  case "longest-streak":
   return { progress: snapshot.longestStreak ?? 0, goal: criteria.goal };
  case "perfect-sessions":
   return { progress: snapshot.perfectSessions ?? 0, goal: criteria.goal };
  case "distinct-games":
   return { progress: snapshot.distinctGames ?? 0, goal: criteria.goal };
  case "domain-coverage":
   return { progress: snapshot.domainCoverage ?? 0, goal: criteria.goal };
  case "active-days":
   return { progress: snapshot.activeDays ?? 0, goal: criteria.goal };
  case "accuracy-sessions":
   return { progress: snapshot.accuracySessions ?? 0, goal: criteria.goal };
  case "best-normalized":
   return { progress: snapshot.bestNormalized ?? 0, goal: criteria.goal };
  case "workout-completions":
   return { progress: snapshot.workoutsCompleted ?? 0, goal: criteria.goal };
  default: {
   const unreachable: never = criteria;
   throw new Error(
    `rawProgress: unknown achievement criteria type: ${JSON.stringify(unreachable)}`,
   );
  }
 }
}

function isMet(
 criteria: AchievementDef["criteria"],
 snapshot: AchievementSnapshot,
): boolean {
 const { progress, goal } = rawProgress(
  { criteria } as AchievementDef,
  snapshot,
 );
 return progress >= goal;
}
