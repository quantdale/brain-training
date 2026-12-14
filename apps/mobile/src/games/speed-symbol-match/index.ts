/**
 * Current Match (`speed-symbol-match`) — game module entry.
 */
import { parseGameDefinitionJson, type GameDefinition } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export type { CurrentMatchScreenProps } from './screen';

export const gameDefinition: Readonly<GameDefinition> = parseGameDefinitionJson(gameJson);

export * from './engine';
