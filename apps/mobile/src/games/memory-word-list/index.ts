/**
 * Scroll Recall (`memory-word-list`) game module entry.
 */
import { parseGameDefinitionJson } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { ScrollRecallScreenProps } from './screen';

export const gameDefinition = parseGameDefinitionJson(gameJson);

export * from './engine';
