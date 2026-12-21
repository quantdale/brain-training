/**
 * Content-pack integrity tests (task E): the bundled Language content packs
 * registered in `src/content/registry.ts` must validate deterministically,
 * remain frozen across calls, and cover all active bundled Language packs.
 */

import { describe, expect, it } from '@jest/globals';
import { getBundledPacks } from '../registry';

describe('content-pack validation (task E)', () => {
  it('registry is deterministic, sorted, and frozen across calls for all active Language packs', () => {
    const a = getBundledPacks();
    const b = getBundledPacks();
    expect(a).toEqual(b);
    expect(a).toHaveLength(1);
    const ids = a.map((entry) => entry.packId);
    expect(ids).toEqual([...ids].sort());
    for (const entry of a) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(entry.itemCount).toBeGreaterThan(0);
    }
  });
});
