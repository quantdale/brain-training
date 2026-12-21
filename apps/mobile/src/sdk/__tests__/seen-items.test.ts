// Jest globals imported explicitly (repo has no @types/jest).
import { beforeEach, describe, expect, it } from '@jest/globals';
import { createRng } from '../rng';
import {
  clearSeenIds,
  configureSeenItemsStorage,
  getSeenIds,
  hydrateSeenIds,
  markSeenIds,
  orderUnseenFirst,
  recordSeenIds,
  selectUnseenFirst,
  type SeenItemsStorageAdapter,
} from '../seen-items';

interface TestItem {
  readonly id: string;
  readonly label: string;
}

function makePool(size: number): TestItem[] {
  return Array.from({ length: size }, (_, i) => ({
    id: `item-${String(i + 1).padStart(2, '0')}`,
    label: `Item ${i + 1}`,
  }));
}

describe('recordSeenIds', () => {
  it('appends newly used IDs at the tail while preserving oldest-first order', () => {
    const first = recordSeenIds([], ['a', 'b', 'c']);
    expect(first).toEqual(['a', 'b', 'c']);

    const second = recordSeenIds(first, ['d', 'b']);
    // 'b' moves to the end as most recently seen; 'a' remains oldest.
    expect(second).toEqual(['a', 'c', 'd', 'b']);
  });

  it('evicts oldest entries when exceeding maxCapacity', () => {
    const updated = recordSeenIds(['a', 'b', 'c'], ['d', 'e'], 3);
    expect(updated).toEqual(['c', 'd', 'e']);
  });

  it('deduplicates repeated inputs and never mutates caller arrays', () => {
    const existing = ['a', 'b', 'a'];
    const newlyUsed = ['c', 'b', 'c'];
    const result = recordSeenIds(existing, newlyUsed, 10);
    expect(result).toEqual(['a', 'b', 'c']);
    expect(existing).toEqual(['a', 'b', 'a']);
    expect(newlyUsed).toEqual(['c', 'b', 'c']);
  });

  it('returns empty array when maxCapacity is <= 0', () => {
    expect(recordSeenIds(['a'], ['b'], 0)).toEqual([]);
    expect(recordSeenIds(['a'], ['b'], -5)).toEqual([]);
  });
});

describe('selectUnseenFirst & orderUnseenFirst', () => {
  it('exhausts all unseen items before repeating any seen item', () => {
    const pool = makePool(10);
    let seen: readonly string[] = [];
    const drawnAll: string[] = [];

    // Draw 3 + 3 + 4 = 10 items across 3 sessions: zero repeats until pool exhausted.
    for (const [idx, count] of [3, 3, 4].entries()) {
      const batch = selectUnseenFirst(pool, seen, count, createRng(`session-${idx}`));
      expect(batch).toHaveLength(count);
      for (const item of batch) {
        expect(drawnAll).not.toContain(item.id);
        drawnAll.push(item.id);
      }
      seen = recordSeenIds(seen, batch.map((item) => item.id));
    }

    expect(new Set(drawnAll).size).toBe(10);
  });

  it('recycles strictly oldest-seen items first once unseen items are exhausted', () => {
    const pool = makePool(6);
    // item-01..item-04 were seen in that exact order; item-05 & item-06 are unseen.
    const seen = ['item-03', 'item-01', 'item-04', 'item-02'];
    const drawn = selectUnseenFirst(pool, seen, 4, createRng('recycle-seed'));

    // First 2 must be the 2 unseen items (item-05, item-06 in deterministic shuffle).
    const firstTwoIds = drawn.slice(0, 2).map((item) => item.id).sort();
    expect(firstTwoIds).toEqual(['item-05', 'item-06']);

    // Next 2 must be the 2 oldest-seen items: item-03 then item-01.
    expect(drawn.slice(2).map((item) => item.id)).toEqual(['item-03', 'item-01']);
  });

  it('is strictly deterministic for identical inputs and seed', () => {
    const pool = makePool(20);
    const seen = ['item-02', 'item-09', 'item-15'];
    const a = selectUnseenFirst(pool, seen, 8, createRng('same-seed'));
    const b = selectUnseenFirst(pool, seen, 8, createRng('same-seed'));
    expect(a).toEqual(b);
  });

  it('clamps count to pool size and handles edge inputs gracefully', () => {
    const pool = makePool(4);
    expect(selectUnseenFirst(pool, [], 0, createRng('zero'))).toEqual([]);
    expect(selectUnseenFirst(pool, [], -2, createRng('neg'))).toEqual([]);
    expect(selectUnseenFirst([], [], 4, createRng('empty'))).toEqual([]);
    expect(selectUnseenFirst(pool, [], 10, createRng('over'))).toHaveLength(4);
    expect(orderUnseenFirst([], ['item-01'], createRng('empty-order'))).toEqual([]);
  });
});

describe('in-memory seen-items registry & optional storage hydration', () => {
  beforeEach(() => {
    configureSeenItemsStorage(null);
    clearSeenIds();
  });

  it('tracks independent per-game seen histories via getSeenIds and markSeenIds', () => {
    expect(getSeenIds('game-a')).toEqual([]);
    markSeenIds('game-a', ['a1', 'a2']);
    markSeenIds('game-b', ['b1']);

    expect(getSeenIds('game-a')).toEqual(['a1', 'a2']);
    expect(getSeenIds('game-b')).toEqual(['b1']);

    clearSeenIds('game-a');
    expect(getSeenIds('game-a')).toEqual([]);
    expect(getSeenIds('game-b')).toEqual(['b1']);
  });

  it('hydrates lazily from an optional storage adapter and persists updates', () => {
    const backingStore = new Map<string, readonly string[]>([
      ['game-x', ['x1', 'x2']],
    ]);
    const adapter: SeenItemsStorageAdapter = {
      read: (gameId) => backingStore.get(gameId),
      write: (gameId, seenIds) => {
        backingStore.set(gameId, seenIds);
      },
    };
    configureSeenItemsStorage(adapter);

    expect(getSeenIds('game-x')).toEqual(['x1', 'x2']);
    markSeenIds('game-x', ['x3', 'x1']);
    expect(getSeenIds('game-x')).toEqual(['x2', 'x3', 'x1']);
    expect(backingStore.get('game-x')).toEqual(['x2', 'x3', 'x1']);
  });

  it('supports explicit hydrateSeenIds and fails open when storage throws', () => {
    const throwingAdapter: SeenItemsStorageAdapter = {
      read: () => {
        throw new Error('disk offline');
      },
      write: () => {
        throw new Error('quota exceeded');
      },
    };
    configureSeenItemsStorage(throwingAdapter);

    expect(getSeenIds('game-y')).toEqual([]);
    expect(() => markSeenIds('game-y', ['y1', 'y2'])).not.toThrow();
    expect(getSeenIds('game-y')).toEqual(['y1', 'y2']);

    hydrateSeenIds('game-z', ['z1', 'z2', 'z3'], 2);
    expect(getSeenIds('game-z')).toEqual(['z2', 'z3']);
  });
});
