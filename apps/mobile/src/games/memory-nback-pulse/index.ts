import { parseGameDefinitionJson, type GameDefinition } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { EchoPulseScreenProps } from './screen';

export const gameDefinition: Readonly<GameDefinition> = parseGameDefinitionJson(gameJson);

export {
  CELL_COUNT,
  ECHO_PULSE_CONFIGS,
  FEEDBACK_PULSE_MS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GRID_SIZE,
  SCORING_VERSION,
  buildForcedEchoPulseOutcomes,
  evaluateEchoPulseBeat,
  generateEchoPulseSequence,
  getEchoPulseConfig,
  summarizeEchoPulseSession,
} from './engine';
export type {
  EchoPulseBeat,
  EchoPulseBeatOutcome,
  EchoPulseChoice,
  EchoPulseDifficultyConfig,
  EchoPulseResponse,
  EchoPulseSessionSummary,
} from './engine';
