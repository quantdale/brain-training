/**
 * Deterministic Seen-Item LRU Deck (`@/sdk/seen-items`).
 *
 * Defeats the Birthday Paradox repeat wall in curated verbal/puzzle games by
 * exhausting all unseen items before recycling the oldest-seen items first.
 *
 * Pure helpers (`orderUnseenFirst`, `selectUnseenFirst`, `recordSeenIds`) are
 * deterministic and side-effect free. The lightweight in-memory session
 * registry (`getSeenIds` / `markSeenIds` / `hydrateSeenIds`) supports an
 * optional storage adapter so games stay offline-first with zero DB schema
 * changes.
 */
import type { Rng } from './rng';

/** Default maximum number of seen item IDs retained per game. */
export const DEFAULT_SEEN_CAPACITY = 256;

/** Minimal contract required for items drawn through the seen-item deck. */
export interface SeenItem {
  readonly id: string;
}

/** Optional persistence adapter for hydrating and writing seen-item history. */
export interface SeenItemsStorageAdapter {
  read(gameId: string): readonly string[] | null | undefined;
  write(gameId: string, seenIds: readonly string[]): void;
}

/**
 * Deduplicate an ordered ID list while preserving recency: index 0 is oldest
 * seen, and the final index is most recently seen.
 */
function normalizeSeenIds(ids: readonly string[]): string[] {
  const lastIndexById = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (typeof id === 'string' && id.length > 0) {
      lastIndexById.set(id, i);
    }
  }
  const normalized: string[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (lastIndexById.get(id) === i) {
      normalized.push(id);
    }
  }
  return normalized;
}

/**
 * Pure LRU update: append `newlyUsed` IDs as most-recently-seen, deduplicating
 * against `existing` and evicting the oldest entries if length exceeds
 * `maxCapacity`.
 */
export function recordSeenIds(
  existing: readonly string[],
  newlyUsed: readonly string[],
  maxCapacity: number = DEFAULT_SEEN_CAPACITY,
): readonly string[] {
  if (!Number.isFinite(maxCapacity) || maxCapacity <= 0) {
    return [];
  }
  const capacity = Math.floor(maxCapacity);
  const cleanExisting = normalizeSeenIds(existing);
  const cleanNew = normalizeSeenIds(newlyUsed);
  const newSet = new Set(cleanNew);

  const merged: string[] = [];
  for (const id of cleanExisting) {
    if (!newSet.has(id)) {
      merged.push(id);
    }
  }
  for (const id of cleanNew) {
    merged.push(id);
  }

  if (merged.length <= capacity) {
    return Object.freeze(merged);
  }
  return Object.freeze(merged.slice(merged.length - capacity));
}

/**
 * Deterministically order `pool` so all unseen items appear first (shuffled via
 * `rng`), followed by previously seen items ordered oldest-seen first.
 *
 * Neither `pool` nor `seenIds` is mutated.
 */
export function orderUnseenFirst<T extends SeenItem>(
  pool: readonly T[],
  seenIds: readonly string[],
  rng: Rng,
): T[] {
  if (pool.length === 0) {
    return [];
  }

  const normalizedSeen = normalizeSeenIds(seenIds);
  const recencyRank = new Map<string, number>();
  for (let i = 0; i < normalizedSeen.length; i += 1) {
    recencyRank.set(normalizedSeen[i], i);
  }

  const unseen: T[] = [];
  const seenEntries: { readonly item: T; readonly rank: number; readonly poolIndex: number }[] = [];

  for (let i = 0; i < pool.length; i += 1) {
    const item = pool[i];
    const rank = recencyRank.get(item.id);
    if (rank === undefined) {
      unseen.push(item);
    } else {
      seenEntries.push({ item, rank, poolIndex: i });
    }
  }

  const shuffledUnseen = unseen.length > 1 ? rng.shuffle(unseen) : unseen.slice();
  seenEntries.sort((a, b) => a.rank - b.rank || a.poolIndex - b.poolIndex);

  return [...shuffledUnseen, ...seenEntries.map((entry) => entry.item)];
}

/**
 * Deterministically draw up to `count` items from `pool`, exhausting unseen
 * items first (shuffled via `rng`) before recycling the oldest-seen items.
 */
export function selectUnseenFirst<T extends SeenItem>(
  pool: readonly T[],
  seenIds: readonly string[],
  count: number,
  rng: Rng,
): T[] {
  if (!Number.isFinite(count) || count <= 0 || pool.length === 0) {
    return [];
  }
  const target = Math.min(Math.floor(count), pool.length);
  return orderUnseenFirst(pool, seenIds, rng).slice(0, target);
}

// ---- Lightweight in-memory session registry with optional storage hook ----

const registry = new Map<string, readonly string[]>();
const hydratedGames = new Set<string>();
let storageAdapter: SeenItemsStorageAdapter | null = null;

/**
 * Register (or clear) an optional storage adapter used to lazily hydrate and
 * persist per-game seen-item decks. Storage errors are caught (fail-open) so
 * offline gameplay is never blocked.
 */
export function configureSeenItemsStorage(adapter: SeenItemsStorageAdapter | null): void {
  storageAdapter = adapter;
  hydratedGames.clear();
}

/**
 * Explicitly hydrate a game's in-memory seen-item deck (e.g., from persisted
 * app state or test fixtures).
 */
export function hydrateSeenIds(
  gameId: string,
  seenIds: readonly string[],
  maxCapacity: number = DEFAULT_SEEN_CAPACITY,
): readonly string[] {
  const next = recordSeenIds([], seenIds, maxCapacity);
  registry.set(gameId, next);
  hydratedGames.add(gameId);
  return next;
}

/**
 * Read the current ordered LRU seen-item IDs for `gameId` (oldest-seen first).
 * Lazily hydrates from the configured storage adapter on first access.
 */
export function getSeenIds(gameId: string): readonly string[] {
  if (!hydratedGames.has(gameId) && storageAdapter !== null) {
    hydratedGames.add(gameId);
    try {
      const persisted = storageAdapter.read(gameId);
      if (Array.isArray(persisted) && persisted.length > 0) {
        const existing = registry.get(gameId) ?? [];
        registry.set(gameId, recordSeenIds(persisted, existing));
      }
    } catch {
      // Fail-open: storage hydration errors must not break offline gameplay.
    }
  }
  return registry.get(gameId) ?? [];
}

/**
 * Record `ids` as newly seen for `gameId`, updating the in-memory LRU deck and
 * notifying the optional storage adapter if configured.
 */
export function markSeenIds(
  gameId: string,
  ids: readonly string[],
  maxCapacity: number = DEFAULT_SEEN_CAPACITY,
): readonly string[] {
  const current = getSeenIds(gameId);
  const next = recordSeenIds(current, ids, maxCapacity);
  registry.set(gameId, next);
  hydratedGames.add(gameId);
  if (storageAdapter !== null) {
    try {
      storageAdapter.write(gameId, next);
    } catch {
      // Fail-open: storage persistence errors must not break gameplay.
    }
  }
  return next;
}

/** Clear seen-item history for a single game or all games (useful for tests/reset). */
export function clearSeenIds(gameId?: string): void {
  if (gameId === undefined) {
    registry.clear();
    hydratedGames.clear();
    return;
  }
  registry.delete(gameId);
  hydratedGames.delete(gameId);
}
