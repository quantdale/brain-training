/**
 * Durable profile-backed storage adapter for `sdk/seen-items` (Campaign 1 closeout).
 *
 * Persists per-game seen-item LRU decks inside `profile.settings[seenItemsByGame]`
 * with zero SQLite schema changes. Hydrates into a synchronous in-memory mirror
 * during startup bootstrap and writes through asynchronously on the shared
 * `enqueuePreferenceWrite` lane so concurrent profile settings writes and
 * authoritative import/wipe flows stay serialized. Strictly fail-open: storage
 * errors never block gameplay or startup.
 */
import { enqueuePreferenceWrite } from '@/components/settings/profile-preferences';
import type { ProfileRepository } from '@/db/profile';
import {
  configureSeenItemsStorage,
  DEFAULT_SEEN_CAPACITY,
  type SeenItemsStorageAdapter,
} from '@/sdk/seen-items';

/** Key inside `profile.settings` storing per-game seen-item LRU arrays. */
export const SEEN_ITEMS_SETTINGS_KEY = 'seenItemsByGame';

type ProfileSettingsRepo = Pick<ProfileRepository, 'get' | 'update'>;

let pendingWrite: Promise<void> = Promise.resolve();

function sanitizeSeenItemsMap(raw: unknown): Map<string, readonly string[]> {
  const result = new Map<string, readonly string[]>();
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  for (const [gameId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (gameId.trim().length === 0 || !Array.isArray(value)) {
      continue;
    }
    const clean = value.filter(
      (entry): entry is string => typeof entry === 'string' && entry.length > 0,
    );
    if (clean.length > 0) {
      const capped =
        clean.length > DEFAULT_SEEN_CAPACITY
          ? clean.slice(clean.length - DEFAULT_SEEN_CAPACITY)
          : clean;
      result.set(gameId, Object.freeze(capped));
    }
  }
  return result;
}

function snapshotCache(cache: ReadonlyMap<string, readonly string[]>): Record<string, readonly string[]> {
  const out: Record<string, readonly string[]> = {};
  for (const [gameId, ids] of cache.entries()) {
    if (ids.length > 0) {
      out[gameId] = [...ids];
    }
  }
  return out;
}

/**
 * Hydrate persisted per-game seen-item decks from `profile.settings` and
 * register a fail-open write-through adapter with `@/sdk/seen-items`.
 */
export async function hydrateAndConfigureSeenItemsStorage(
  profileRepo: ProfileSettingsRepo | null | undefined,
): Promise<void> {
  if (
    !profileRepo ||
    typeof profileRepo.get !== 'function' ||
    typeof profileRepo.update !== 'function'
  ) {
    return;
  }

  const cache = new Map<string, readonly string[]>();
  try {
    const profile = await profileRepo.get();
    const persisted = sanitizeSeenItemsMap(
      profile?.settings?.[SEEN_ITEMS_SETTINGS_KEY],
    );
    for (const [gameId, ids] of persisted.entries()) {
      cache.set(gameId, ids);
    }
  } catch {
    // Fail-open: corrupted or temporarily unreadable profile settings must
    // never block startup or gameplay.
  }

  const adapter: SeenItemsStorageAdapter = {
    read(gameId: string): readonly string[] | null {
      return cache.get(gameId) ?? null;
    },
    write(gameId: string, seenIds: readonly string[]): void {
      if (gameId.trim().length === 0) return;
      const clean = seenIds.filter(
        (entry): entry is string => typeof entry === 'string' && entry.length > 0,
      );
      if (clean.length === 0) {
        cache.delete(gameId);
      } else {
        const capped =
          clean.length > DEFAULT_SEEN_CAPACITY
            ? clean.slice(clean.length - DEFAULT_SEEN_CAPACITY)
            : clean;
        cache.set(gameId, Object.freeze(capped));
      }

      const writeOp = enqueuePreferenceWrite(() =>
        profileRepo.update({
          settings: {
            [SEEN_ITEMS_SETTINGS_KEY]: snapshotCache(cache),
          },
        }),
      ).catch(() => {
        // Fail-open: persistence errors must never surface or block gameplay.
      });
      pendingWrite = pendingWrite.then(() => writeOp);
    },
  };

  configureSeenItemsStorage(adapter);
}

/** Await any in-flight asynchronous seen-item persistence writes (useful in tests). */
export async function flushSeenItemsStorageWrites(): Promise<void> {
  await pendingWrite;
}

/** Reset pending write chain and clear the registered storage adapter (tests only). */
export function resetSeenItemsStorageForTests(): void {
  pendingWrite = Promise.resolve();
  configureSeenItemsStorage(null);
}
