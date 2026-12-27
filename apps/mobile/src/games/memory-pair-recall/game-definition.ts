import { parseGameDefinitionJson } from "@/sdk";
import type { GameDefinition } from "@/sdk";

import gameJson from "./game.json";

export const gameDefinition: Readonly<GameDefinition> =
  parseGameDefinitionJson(gameJson);
