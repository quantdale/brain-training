/**
 * Set Rings (`logic-venn-probe`) game module entry.
 */
import { parseGameDefinitionJson } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { SetRingsScreenProps } from './screen';

export const gameDefinition = parseGameDefinitionJson(gameJson);

export * from './engine';
