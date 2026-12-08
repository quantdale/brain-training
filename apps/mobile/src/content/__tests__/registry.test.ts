/**
 * Content-pack registry tests — correctness vs the real bundled pack.json.
 *
 * The reference (`loadContentPack`) is the language game's own validator
 * reading the actual `content/pack.json`, so these tests pin the registry to
 * the shipped pack without duplicating fixture data by hand.
 */

import { describe, expect, it } from '@jest/globals';

import { loadContentPack as loadContextFitPack } from '@/games/language-context-fit/content-validation';
import { loadContentPackEnvelope as loadSentenceBuilderPack } from '@/games/language-sentence-builder/content-validation';
import { loadContentPackEnvelope as loadWordChainPack } from '@/games/language-word-chain/content-validation';
import { loadContentPackEnvelope as loadWordScramblePack } from '@/games/language-word-scramble/content-validation';

import { estimatePackSizeBytes, getBundledPacks, getPack, getStorageSummary } from '../registry';

/**
 * Independent implementation of the documented size heuristic (registry.ts:
 * UTF-8 byte length of `JSON.stringify(item)`, summed over items). Kept here
 * as a cross-check so a regression in the registry's accounting (missing
 * items, wrong encoding) fails the test rather than being self-consistent.
 */
function expectedPackBytes(items: readonly unknown[]): number {
  const utf8Length = (value: string): number => {
    let bytes = 0;
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code <= 0x007f) bytes += 1;
      else if (code <= 0x07ff) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) {
        bytes += 4;
        i += 1;
      } else bytes += 3;
    }
    return bytes;
  };
  return (items as readonly object[]).reduce((total: number, item) => total + utf8Length(JSON.stringify(item)), 0);
}

describe('content-pack registry', () => {
  it('lists all 4 retained bundled language packs with their validated identities', () => {
    const contextFitPack = loadContextFitPack();
    const sentenceBuilderPack = loadSentenceBuilderPack();
    const wordChainPack = loadWordChainPack();
    const wordScramblePack = loadWordScramblePack();
    const packs = getBundledPacks();

    expect(packs).toHaveLength(4);
    const byId = new Map(packs.map((p) => [p.packId, p]));

    const expected = [
      { pack: contextFitPack, gameId: 'language-context-fit' },
      { pack: sentenceBuilderPack, gameId: 'language-sentence-builder' },
      { pack: wordChainPack, gameId: 'language-word-chain' },
      { pack: wordScramblePack, gameId: 'language-word-scramble' },
    ];
    for (const { pack, gameId } of expected) {
      const info = byId.get(pack.packId)!;
      expect(info).toBeDefined();
      expect(info.packVersion).toBe(pack.packVersion);
      expect(info.itemCount).toBe(pack.itemCount);
      expect(info.sourceGameId).toBe(gameId);
      expect(info.source).toBe('bundled');
    }

    // deterministic ordering by packId
    for (let i = 1; i < packs.length; i += 1) {
      expect(packs[i - 1].packId < packs[i].packId).toBe(true);
    }
  });

  it('computes a deterministic, positive size estimate', () => {
    const first = getBundledPacks()[0];
    const second = getBundledPacks()[0];
    expect(first.sizeEstimateBytes).toBeGreaterThan(0);
    expect(second.sizeEstimateBytes).toBe(first.sizeEstimateBytes);
    for (const p of getBundledPacks()) {
      expect(p.sizeEstimateBytes).toBeGreaterThan(0);
    }
  });

  it('matches the documented heuristic (UTF-8 bytes of item JSON, summed)', () => {
    const cfPack = loadContextFitPack();
    const wcPack = loadWordChainPack();
    const sbPack = loadSentenceBuilderPack();
    const wsPack = loadWordScramblePack();
    const packs = getBundledPacks();
    const byId = new Map(packs.map((p) => [p.packId, p]));

    for (const pack of [cfPack, wcPack, sbPack, wsPack]) {
      const info = byId.get(pack.packId)!;
      expect(info.sizeEstimateBytes).toBe(expectedPackBytes(pack.items as unknown as readonly unknown[]));
      expect(estimatePackSizeBytes(pack.items as unknown as readonly unknown[])).toBe(info.sizeEstimateBytes);
    }
  });

  it('returns null for unknown pack ids and the entry for known ones', () => {
    expect(getPack('does-not-exist')).toBeNull();
    expect(getPack('')).toBeNull();

    for (const info of getBundledPacks()) {
      const known = getPack(info.packId);
      expect(known).not.toBeNull();
      expect(known?.packId).toBe(info.packId);
      expect(known?.sizeEstimateBytes).toBe(info.sizeEstimateBytes);
    }
  });

  it('aggregates storage summary math over all packs', () => {
    const summary = getStorageSummary();
    const packs = getBundledPacks();

    expect(summary.packs).toHaveLength(packs.length);
    expect(summary.totalItems).toBe(packs.reduce((sum, p) => sum + p.itemCount, 0));
    expect(summary.totalSizeEstimateBytes).toBe(
      packs.reduce((sum, p) => sum + p.sizeEstimateBytes, 0),
    );
    expect(summary.totalItems).toBeGreaterThanOrEqual(180 + 90 + 150 + 150);
  });
});
