/**
 * Chime Sequence (`memory-color-chord`) version constants and SQLite packing helper.
 */
import { packVersion } from '@/sdk/version-pack';

export const SCORING_VERSION = '1.0.0';

/** Same SQLite version convention used by the rest of the Game SDK. */
export function versionToNumber(version: string | null | undefined): number {
  return packVersion(version);
}
