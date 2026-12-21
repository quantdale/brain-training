/**
 * Deal Hunter (`math-deal-hunter`) game module entry.
 */
import { parseGameDefinitionJson } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { DealHunterScreenProps } from './screen';

export const gameDefinition = parseGameDefinitionJson(gameJson);
export const GAME_VERSION = gameDefinition.gameVersion;

export {
  ADAPTIVE_TIERS,
  BASE_CORRECT_POINTS,
  DEAL_DIFFICULTY_CONFIGS,
  GAME_ID,
  MAX_SPEED_BONUS,
  MAX_STREAK_BONUS,
  MIN_SPREAD_CENTS,
  MISS_REVEAL_DURATION_MS,
  REVEAL_DURATION_MS,
  SCORING_VERSION,
  STREAK_STEP_BONUS,
  TIMEOUT_REVEAL_MS,
  TUTORIAL_DEAL_ROUND,
  adaptiveChallengeRatingForTierIndex,
  computeNormalizedDealPerformance,
  difficultyParamsRecord,
  formatCentsCompact,
  formatCentsExact,
  generateDealRound,
  getDifficultyConfig,
  nextAdaptiveTierIndex,
  scoreDealRound,
} from './engine';
export type {
  BadgeTone,
  DealDifficultyConfig,
  DealRound,
  DealSessionSummary,
  DealSide,
  DealTag,
  DealVariety,
} from './engine';
