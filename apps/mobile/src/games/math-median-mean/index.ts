/**
 * Balance Point (`math-median-mean`) game module entry.
 */
import { parseGameDefinitionJson } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { BalancePointScreenProps } from './screen';

export const gameDefinition = parseGameDefinitionJson(gameJson);

export * from './engine';
