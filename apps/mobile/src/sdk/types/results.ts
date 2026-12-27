import type { DifficultyLevel } from './difficulty';
import type { GameCategory } from './game-definition';

/** Raw game result shape is game-owned; this is a loose marker for the generic. */
export type GameRawResult = Readonly<Record<string, unknown>>;

/** Supported performance scales. `0..1` is the canonical normalized scale. */
export type PerformanceScale = '0..1';

/** Normalized performance on a documented scale — the shared result currency. */
export interface NormalizedPerformance {
  readonly value: number;
  readonly scale: PerformanceScale;
  readonly raw?: unknown;
}

/** Context every normalizer receives at conversion time. */
export interface NormalizeContext {
  readonly gameId: string;
  readonly difficulty: DifficultyLevel;
  readonly durationMs: number;
}

/**
 * Game-owned conversion: raw result → `NormalizedPerformance`.
 * Implementations must document their normalization rules and clamp to [0, 1].
 */
export interface PerformanceNormalizer<TRaw = GameRawResult> {
  readonly gameId: string;
  normalize(raw: TRaw, context: NormalizeContext): NormalizedPerformance;
}

/** Rating delta for one cognitive domain, in rating points (Phase 2 semantics). */
export interface RatingDelta {
  readonly domain: GameCategory;
  readonly delta: number;
}

/** Context for XP/rating hooks. */
export interface XpRatingContext {
  readonly gameId: string;
  readonly difficulty: DifficultyLevel;
  readonly durationMs: number;
}

/**
 * XP/rating integration hook. The rating pipeline (`@/rating/pipeline`,
 * wired in `_layout` bootstrap) is the authoritative computer of XP, rating
 * deltas, and currency. Game screens default to `pipelineXpRatingHook`
 * (`@/rating/xp-hook`) for optimistic display parity; `noopXpRatingHook`
 * below remains the explicit no-op for test seams that must observe the
 * pre-pipeline behavior.
 */
export interface XpRatingHook {
  computeXp(performance: NormalizedPerformance, context: XpRatingContext): number;
  computeRatingDeltas(performance: NormalizedPerformance, context: XpRatingContext): readonly RatingDelta[];
}

/**
 * No-op hook: awards 0 XP and no rating movement. Preserved exactly for
 * test seams (pinned by `sdk/contracts.test.ts`); NOT the game-screen
 * default (screens use the pipeline-backed hook for optimistic parity).
 */
export const noopXpRatingHook: XpRatingHook = {
  computeXp: () => 0,
  computeRatingDeltas: () => [],
};
