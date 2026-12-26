/**
 * Proverb Lantern (`language-idiom-sense`) scoring provenance and packed version helpers.
 */
import { packVersion } from '@/sdk/version-pack';

export const SCORING_VERSION = '1.0.0';

/** Same SQLite version convention used by the rest of the Game SDK. */
export function versionToNumber(version: string | null | undefined): number {
  return packVersion(version);
}
