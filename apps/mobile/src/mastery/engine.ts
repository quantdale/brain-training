export const MASTERY_VERSION = 1;

export interface MasteryInput {
  readonly gameId: string;
  readonly sessions: number;
  readonly bestNormalized: number;
  readonly avgNormalized: number;
  readonly hardStrong: number;
  readonly expertStrong: number;
  readonly lastCompletedAt: number;
}

export const MASTERY_TIERS = [
  "unplayed",
  "learning",
  "developing",
  "proficient",
  "advanced",
  "mastered",
] as const;

export type MasteryTier = (typeof MASTERY_TIERS)[number];

export const HARD_STRONG_MIN = 0.6;
export const EXPERT_STRONG_MIN = 0.65;
export const MASTERED_EXPERT_CLEARS = 2;

export interface MasterySummary {
  readonly gameId: string;
  readonly tier: MasteryTier;
  readonly rank: number;
  readonly nextMilestone: string | null;
  readonly evidence: MasteryInput;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function computeMastery(input: MasteryInput): MasterySummary {
  const { sessions, bestNormalized, avgNormalized, hardStrong, expertStrong } =
    input;

  let tier: MasteryTier;
  if (sessions === 0) {
    tier = "unplayed";
  } else if (sessions < 5 || bestNormalized < 0.5) {
    tier = "learning";
  } else if (expertStrong >= MASTERED_EXPERT_CLEARS && bestNormalized >= 0.8) {
    tier = "mastered";
  } else if (expertStrong >= 1 || (hardStrong >= 4 && avgNormalized >= 0.75)) {
    tier = "advanced";
  } else if (hardStrong >= 2 || (sessions >= 8 && avgNormalized >= 0.7)) {
    tier = "proficient";
  } else {
    tier = "developing";
  }

  return {
    gameId: input.gameId,
    tier,
    rank: MASTERY_TIERS.indexOf(tier),
    nextMilestone: nextMilestoneFor(tier, input),
    evidence: input,
  };
}

function nextMilestoneFor(tier: MasteryTier, input: MasteryInput): string | null {
  const {
    sessions,
    bestNormalized,
    avgNormalized,
    hardStrong,
    expertStrong,
  } = input;
  switch (tier) {
    case "unplayed":
      return "Play your first round";
    case "learning": {
      if (bestNormalized < 0.5 && sessions >= 5) {
        return "Reach 50% on any round";
      }
      return `Play ${plural(5 - sessions, "more session")} to leave the basics`;
    }
    case "developing": {
      if (hardStrong < 2) {
        return `Win ${plural(2 - hardStrong, "more Hard round")} to reach Proficient`;
      }
      return `Lift your average to 70% (${Math.round(avgNormalized * 100)}% now)`;
    }
    case "proficient": {
      if (expertStrong < 1) {
        return "Clear Expert once to reach Advanced";
      }
      return `Win ${plural(4 - hardStrong, "more Hard round")} with a 75% average`;
    }
    case "advanced": {
      const clearsLeft = Math.max(0, MASTERED_EXPERT_CLEARS - expertStrong);
      if (clearsLeft > 0) {
        return `Clear Expert ${plural(clearsLeft, "more time")} for Mastery`;
      }
      return "Push an Expert run to 80% for Mastery";
    }
    case "mastered":
      return null;
  }
}
