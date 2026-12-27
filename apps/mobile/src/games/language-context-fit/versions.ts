import { loadContentPack } from './content-validation';
import { packVersion } from '@/sdk/version-pack';

export const SCORING_VERSION = '1.1.0';

export const CONTENT_PACK_ID: string = loadContentPack().packId;

export const CONTENT_PACK_VERSION: string = loadContentPack().packVersion;

export function versionToNumber(version: string | null | undefined): number {
  return packVersion(version);
}
