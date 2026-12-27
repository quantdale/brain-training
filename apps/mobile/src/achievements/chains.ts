import type { AchievementDef, AchievementSnapshot, AchievementTier } from "./types";
import { evaluateAchievementProgress } from "./evaluate";

export interface AchievementChainStage {
  def: AchievementDef;
  index: number;
}

export interface AchievementChain {
  id: string;
  title: string;
  description: string;
  stageIds: readonly string[];
}

export interface AchievementChainProgress {
  chainId: string;
  title: string;
  totalStages: number;
  completedStages: number;
  currentStage: AchievementChainStage | null;
  nextRatio: number;
  complete: boolean;
}

export const ACHIEVEMENT_CHAINS: readonly AchievementChain[] = [
  Object.freeze({
    id: "chain-sessions",
    title: "Session Ladder",
    description: "From your very first session to a lifetime of training.",
    stageIds: ["ach-first", "ach-25", "ach-100", "ach-250", "ach-500", "ach-1000", "ach-2500"],
  } satisfies AchievementChain),
  Object.freeze({
    id: "chain-xp",
    title: "XP Ascent",
    description: "Grow lifetime XP from voyager to grandmaster.",
    stageIds: ["ach-xp-5000", "ach-xp-25000", "ach-xp-75000", "ach-xp-150000"],
  } satisfies AchievementChain),
  Object.freeze({
    id: "chain-streak",
    title: "Streak Forge",
    description: "Keep the streak alive from one week to one hundred days.",
    stageIds: ["ach-streak-7", "ach-streak-30", "ach-streak-100"],
  } satisfies AchievementChain),
  Object.freeze({
    id: "chain-active-days",
    title: "Habit Builder",
    description: "Show up on more and more distinct days.",
    stageIds: ["ach-active-7", "ach-active-30", "ach-active-100"],
  } satisfies AchievementChain),
  Object.freeze({
    id: "chain-perfect",
    title: "Precision Path",
    description: "Stack high-performance sessions.",
    stageIds: ["ach-perfect-10", "ach-perfect-50"],
  } satisfies AchievementChain),
];

export const TIER_ORDER: readonly AchievementTier[] = ["bronze", "silver", "gold", "platinum"];

export function tierRank(tier: AchievementTier): number {
  const index = TIER_ORDER.indexOf(tier);
  return index;
}

function stagesFor(chain: AchievementChain, byId: Map<string, AchievementDef>): AchievementChainStage[] {
  const stages: AchievementChainStage[] = [];
  chain.stageIds.forEach((id, index) => {
    const def = byId.get(id);
    if (!def) {
      throw new Error(`achievement chain "${chain.id}" references unknown achievement "${id}"`);
    }
    stages.push({ def, index });
  });
  return stages;
}

export function resolveChainProgress(
  chain: AchievementChain,
  definitions: readonly AchievementDef[],
  snapshot: AchievementSnapshot,
): AchievementChainProgress {
  const byId = new Map(definitions.map((def) => [def.id, def]));
  const stages = stagesFor(chain, byId);
  let completedStages = 0;
  let currentStage: AchievementChainStage | null = null;
  let nextRatio = 1;
  for (const stage of stages) {
    const progress = evaluateAchievementProgress(stage.def, snapshot);
    if (progress.completed) {
      completedStages += 1;
    } else if (currentStage === null) {
      currentStage = stage;
      nextRatio = progress.ratio;
    }
  }
  return {
    chainId: chain.id,
    title: chain.title,
    totalStages: stages.length,
    completedStages,
    currentStage,
    nextRatio,
    complete: currentStage === null && stages.length > 0,
  };
}
