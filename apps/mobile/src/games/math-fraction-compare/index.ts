/**
 * Ratio Scales (`math-fraction-compare`) game module entry.
 */
import { parseGameDefinitionJson } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { RatioScalesScreenProps } from './screen';

export const gameDefinition = parseGameDefinitionJson(gameJson);

export * from './engine';
