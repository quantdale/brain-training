import { packVersion } from '@/sdk/version-pack';

export const SCORING_VERSION = '1.2.0';

export function versionToNumber(version: string | null | undefined): number {
  return packVersion(version);
}
