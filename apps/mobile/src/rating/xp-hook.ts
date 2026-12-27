import type {
  NormalizedPerformance,
  XpRatingContext,
  XpRatingHook,
} from "@/sdk";
import { computeXp } from "./pipeline";

export const pipelineXpRatingHook: XpRatingHook = {
  computeXp: (performance: NormalizedPerformance, context: XpRatingContext) =>
    computeXp(performance.value, context.difficulty),
  computeRatingDeltas: () => [],
};
