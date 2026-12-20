import { parseGameDefinitionJson } from '@/sdk';

import gameJson from './game.json';

export { default } from './screen';
export const gameDefinition = parseGameDefinitionJson(gameJson);
export { GAME_ID, GAME_VERSION } from './engine';
