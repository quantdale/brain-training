/**
 * Chime Sequence (`memory-color-chord`) game module entry.
 */
import { parseGameDefinitionJson } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { ChimeSequenceScreenProps } from './screen';

export const gameDefinition = parseGameDefinitionJson(gameJson);

export * from './engine';
