export type AchievementCriteria =
 | { type: "session-count"; goal: number }
 | { type: "total-xp"; goal: number }
 | { type: "domain-sessions"; domain: string; goal: number }
 | { type: "longest-streak"; goal: number }
 | { type: "perfect-sessions"; goal: number; threshold?: number }
 | { type: "distinct-games"; goal: number }
 | { type: "domain-coverage"; goal: number }
 | { type: "active-days"; goal: number }
 | { type: "accuracy-sessions"; goal: number; threshold?: number }
 | { type: "best-normalized"; goal: number }
 | { type: "workout-completions"; goal: number };

export type AchievementCategory =
 | "Milestone"
 | "Memory"
 | "Attention"
 | "Speed"
 | "Math"
 | "Language"
 | "Logic"
 | "Flexibility"
 | "Spatial";

export type AchievementTier = "bronze" | "silver" | "gold" | "platinum";

export interface AchievementDef {
 id: string;
 title: string;
 description: string;
 category: AchievementCategory;
 tier: AchievementTier;
 criteria: AchievementCriteria;
 rewardXp: number;
 rewardCurrency: number;
 version: number;
}

export interface AchievementSnapshot {
 sessionCount: number;
 totalXp: number;
 domainSessions?: Record<string, number>;
 longestStreak?: number;
 perfectSessions?: number;
 distinctGames?: number;
 domainCoverage?: number;
 activeDays?: number;
 accuracySessions?: number;
 bestNormalized?: number;
 workoutsCompleted?: number;
}

export interface AchievementProgress {
 achievementId: string;
 progress: number;
 goal: number;
 completed: boolean;
 ratio: number;
}
