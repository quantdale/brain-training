import { loadContentPack as loadContextFitPack } from '@/games/language-context-fit/content-validation';
import type { PackEnvelope, PackInfo, StorageSummary } from './types';

export interface BundledPackSource {
  readonly sourceGameId: string;
  readonly load: () => PackEnvelope;
}

const BUNDLED_PACK_SOURCES: readonly BundledPackSource[] = [
  { sourceGameId: 'language-context-fit', load: loadContextFitPack },
];

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function estimatePackSizeBytes(items: readonly unknown[]): number {
  return (items as readonly object[]).reduce((total: number, item) => total + utf8ByteLength(JSON.stringify(item)), 0);
}

export function getBundledPacks(
  sources: readonly BundledPackSource[] = BUNDLED_PACK_SOURCES,
): PackInfo[] {
  const seen = new Map<string, string>();
  const infos = sources.map((source): PackInfo => {
    const pack = source.load();

    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pack.packId)) {
      throw new Error(
        `ContentPack registry: pack from "${source.sourceGameId}" has invalid packId "${pack.packId}" (must be non-empty kebab-case)`,
      );
    }
    if (!/^\d+\.\d+\.\d+$/.test(pack.packVersion)) {
      throw new Error(
        `ContentPack registry: pack "${pack.packId}" has invalid packVersion "${pack.packVersion}" (must be a semantic version like "1.0.0")`,
      );
    }
    if (!Number.isInteger(pack.itemCount) || pack.itemCount !== pack.items.length) {
      throw new Error(
        `ContentPack registry: pack "${pack.packId}" itemCount ${pack.itemCount} does not match items.length ${pack.items.length}`,
      );
    }

    const firstOwner = seen.get(pack.packId);
    if (firstOwner !== undefined) {
      throw new Error(
        `ContentPack registry: duplicate packId "${pack.packId}" shipped by both "${firstOwner}" and "${source.sourceGameId}"`,
      );
    }
    seen.set(pack.packId, source.sourceGameId);

    return Object.freeze({
      packId: pack.packId,
      packVersion: pack.packVersion,
      itemCount: pack.itemCount,
      sizeEstimateBytes: estimatePackSizeBytes(pack.items),
      sourceGameId: source.sourceGameId,
      source: 'bundled' as const,
    });
  });

  return infos.sort((a, b) => (a.packId < b.packId ? -1 : a.packId > b.packId ? 1 : 0));
}

export function getPack(
  packId: string,
  sources: readonly BundledPackSource[] = BUNDLED_PACK_SOURCES,
): PackInfo | null {
  return getBundledPacks(sources).find((pack) => pack.packId === packId) ?? null;
}

export function getStorageSummary(): StorageSummary {
  const packs = getBundledPacks();
  return Object.freeze({
    packs: Object.freeze(packs),
    totalItems: packs.reduce((sum, pack) => sum + pack.itemCount, 0),
    totalSizeEstimateBytes: packs.reduce((sum, pack) => sum + pack.sizeEstimateBytes, 0),
  });
}
