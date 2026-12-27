import { GAME_ID } from "./types";
import { packVersion } from '@/sdk/version-pack';

export const SCORING_VERSION = "1.3.0";

export const GAME_ID_CONST = GAME_ID;

export function versionToNumber(version: string | null | undefined): number {
  return packVersion(version);
}
