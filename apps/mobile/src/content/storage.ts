import { getBundledPacks, getPack } from './registry';
import type { PackInfo } from './types';

export interface ClearPackResult {
  readonly cleared: boolean;
  readonly reason?: string;
}

export async function listInstalledPacks(): Promise<PackInfo[]> {
  return getBundledPacks();
}

export async function clearPackCache(packId: string): Promise<ClearPackResult> {
  void packId;
  return { cleared: false, reason: 'not-implemented' };
}

export async function estimatedPackSizeBytes(packId: string): Promise<number | null> {
  return getPack(packId)?.sizeEstimateBytes ?? null;
}
