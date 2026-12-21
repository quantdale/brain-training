/**
 * Studio result-contract repair: canonical challenge calibration and packed
 * session versions. Generator identity and historical rows are unchanged.
 */
import { packVersion } from '@/sdk/version-pack';

export const SCORING_VERSION = '1.2.0';

/** Same SQLite version convention used by the rest of the Game SDK. */
export function versionToNumber(version: string | null | undefined): number {
  return packVersion(version);
}
