import { parseGameDefinitionJson, type GameDefinition } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { EchoPulseScreenProps } from './screen';

export const gameDefinition: Readonly<GameDefinition> = parseGameDefinitionJson(gameJson);

export {
  CELL_COUNT,
  ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
  ECHO_PULSE_ADAPTIVE_LEVELS,
  ECHO_PULSE_ADAPTIVE_START_LEVEL,
  ECHO_PULSE_CONFIGS,
  FEEDBACK_PULSE_MS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GRID_SIZE,
  SCORING_VERSION,
  buildForcedEchoPulseOutcomes,
  computeEchoPulseAdaptiveChallengeRating,
  evaluateEchoPulseBeat,
  generateEchoPulseAdaptiveBlock,
  generateEchoPulseInitialAdaptiveSequence,
  generateEchoPulseSequence,
  getEchoPulseAdaptiveLevel,
  getEchoPulseConfig,
  nextEchoPulseAdaptiveLevel,
  summarizeEchoPulseSession,
} from './engine';
export type {
  EchoPulseAdaptiveLevelConfig,
  EchoPulseBeat,
  EchoPulseBeatOutcome,
  EchoPulseChoice,
  EchoPulseDifficultyConfig,
  EchoPulseResponse,
  EchoPulseSessionSummary,
} from './engine';
