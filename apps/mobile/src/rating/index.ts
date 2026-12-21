/**
 * Rating engine (WP-2H): XP/level curve and the rating/currency pipeline.
 * The db layer consumes this through the `RatingService` seam
 * (`@/db` -> `AppDatabaseOptions.rating`) and applies outcomes atomically.
 */
export {
  computeConfidenceK,
  computeCurrency,
  computeExpectedPerformance,
  computeInactiveDays,
  computeRatingDelta,
  computeRatingOutcome,
  computeXp,
  createRatingPipeline,
  clamp01,
  difficultyAnchorFromChallenge,
  DIFFICULTY_EXPECTED_PERFORMANCE,
  DIFFICULTY_RATING_ANCHOR,
  DIFFICULTY_RATING_CEILING,
  DIFFICULTY_XP_MULTIPLIER,
  MAX_RATING_DELTA_PER_SESSION,
  RATING_ENGINE_VERSION,
  RATING_INACTIVITY_GRACE_DAYS,
  RATING_INACTIVITY_HALF_LIFE_DAYS,
  RATING_INITIAL_ANCHOR,
  RATING_K,
  RATING_K_FLOOR,
  RATING_K_HALF_LIFE_SESSIONS,
  RATING_K_INITIAL,
  RATING_SCALE,
  SECONDARY_DOMAIN_WEIGHT,
  sigmoid,
  XP_CURRENCY_RATE,
} from './pipeline';
export type {
  PendingSessionCalibration,
  RatingCalibrationContext,
  RatingPipelineOptions,
} from './pipeline';
export {
  levelForXp,
  levelProgress,
  xpForLevel,
  xpForNextLevel,
  xpIntoLevel,
} from './levels';
export {
  computeComposite,
} from './composite';
export type { CompositeResult, DomainRatingWithStaleness } from './composite';
