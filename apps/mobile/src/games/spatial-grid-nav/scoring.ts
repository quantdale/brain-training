/**
 * Scoring + normalization for the Spatial Grid Navigator game.
 *
 * Raw scoring is game-owned; `normalizeSpatialGridNavResult` converts it to the
 * SDK's canonical `NormalizedPerformance` (scale 0..1) before any shared
 * rating/XP logic runs.
 *
 * Normalization rule (documented, deterministic):
 *
 *   accuracy      = correctPicks / roundsPlayed                  (0..1)
 *   speed         = clamp01(1 - averageResponseMs / speedTargetMs)
 *   if hardPlayed > 0:
 *     hardAccuracy = hardCorrect / hardPlayed
 *     value        = clamp01(accuracy * (0.6 + 0.2*speed + 0.2*hardAccuracy))
 *   else (PR-17: tiers with no hard rounds are not capped at 0.8):
 *     value        = clamp01(accuracy * (0.8 + 0.2*speed))
 *
 * Accuracy is the base; speed contributes up to 20% and hard-round accuracy
 * up to 20%. Difficulty itself is deliberately NOT folded into the value — it
 * is recorded on the raw result / diagnostic metadata so the Phase-2 rating
 * pipeline can weight it.
 */
import { canonicalClamp01 as clamp01 } from '@/sdk';
import type { NormalizeContext, NormalizedPerformance, PerformanceNormalizer } from '@/sdk';

import { GAME_ID } from './types';
import type { SpatialGridNavDifficultyParams, SpatialGridNavRawResult } from './types';

/** Base points for a correct answer. */
export const BASE_POINTS = 100;
/** Maximum speed bonus for an instant answer. */
export const MAX_SPEED_BONUS = 50;
/** Score of a hypothetically perfect round (base + full speed bonus). */
export const PERFECT_ROUND_SCORE = BASE_POINTS + MAX_SPEED_BONUS;

/** Score for one round. */
export function roundScore(correct: boolean, responseMs: number, speedTargetMs: number): number {
  if (!correct) {
    return 0;
  }
  const speed = clamp01(1 - responseMs / speedTargetMs);
  return BASE_POINTS + Math.round(speed * MAX_SPEED_BONUS);
}

/** Score of a hypothetically perfect session (all rounds correct + fast). */
export function perfectSessionScore(params: SpatialGridNavDifficultyParams): number {
  return params.rounds * PERFECT_ROUND_SCORE;
}

/** Share of picked rounds that were correct; 0 when nothing was played. */
export function accuracyOf(correctPicks: number, roundsPlayed: number): number {
  return roundsPlayed > 0 ? correctPicks / roundsPlayed : 0;
}

/** Speed score in [0, 1]; 1 when answering instantly, 0 when very slow. */
export function speedScoreOf(averageResponseMs: number, speedTargetMs: number): number {
  return clamp01(1 - averageResponseMs / speedTargetMs);
}

/** Hard-round accuracy; 0 when no hard rounds were played. */
export function hardAccuracyOf(hardCorrect: number, hardPlayed: number): number {
  return hardPlayed > 0 ? hardCorrect / hardPlayed : 0;
}

/** Clamp to [0, 1]; collapses non-finite input to 0 (mirrors rating/pipeline.ts). */
// Re-exported from the shared SDK (single source: canonicalClamp01).
export { clamp01 };

/** Raw → normalized (see module docs for the formula). */
export function normalizeSpatialGridNavResult(
  raw: SpatialGridNavRawResult,
  _context: NormalizeContext,
): NormalizedPerformance {
  const accuracy = accuracyOf(raw.correctPicks, raw.roundsPlayed);
  const speed = speedScoreOf(raw.averageResponseMs, raw.speedTargetMs);
  const value =
    raw.hardPlayed > 0
      ? clamp01(
          accuracy *
            (0.6 + 0.2 * speed + 0.2 * hardAccuracyOf(raw.hardCorrect, raw.hardPlayed)),
        )
      : clamp01(accuracy * (0.8 + 0.2 * speed));
  return { value, scale: '0..1', raw: { ...raw } };
}

/** SDK-conformant normalizer instance for the Spatial Grid Navigator game. */
export const spatialGridNavPerformanceNormalizer: PerformanceNormalizer<SpatialGridNavRawResult> = {
  gameId: GAME_ID,
  normalize: normalizeSpatialGridNavResult,
};
