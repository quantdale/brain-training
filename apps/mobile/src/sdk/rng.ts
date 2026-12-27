import { RNG_ALGORITHM_VERSION } from './version';

/** Deterministic seeded RNG stream. */
export interface Rng {
  readonly seed: string;
  readonly algorithmVersion: string;
  next(): number;
  nextInt(maxExclusive: number): number;
  nextIntRange(minInclusive: number, maxExclusive: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
  fork(salt: string | number): Rng;
}

/** Canonical string form of a seed; numbers are stringified. */
export function normalizeSeed(seed: string | number): string {
  return String(seed);
}

/**
 * Canonical seed string → integer `sessions.seed` column mapping.
 *
 * Pure-numeric seeds are kept verbatim (up to `Number.MAX_SAFE_INTEGER`); any
 * other string is hashed with FNV-1a (32-bit, ECMA-safe integer math) so the
 * stored value is stable and reproducible.
 *
 * Invariant: the returned integer is persisted in the sessions table and
 * identifies the seed for replay/analytics. The mapping for any given input
 * must never change, and it must stay identical across every game — game
 * modules re-export it as `seedToNumber` to preserve their public API.
 */
export function canonicalSeedToNumber(seed: string): number {
  if (/^[0-9]+$/.test(seed)) {
    const numeric = Number(seed);
    if (Number.isSafeInteger(numeric)) {
      return numeric;
    }
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

// INVARIANT: xmur3 32-bit integer hash (Math.imul + bitwise ops only) must stay bit-exact across Hermes, V8, and JSC for RNG_ALGORITHM_VERSION.
function hashSeedToUint32(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

// INVARIANT: mulberry32 PRNG sequence must remain bit-exact for RNG_ALGORITHM_VERSION; bump the version constant before altering.
function mulberry32(state: number): () => number {
  let a = state >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertInt(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
}

/** Create a deterministic RNG stream from a string or number seed. */
export function createRng(seed: string | number): Rng {
  const canonical = normalizeSeed(seed);
  const next = mulberry32(hashSeedToUint32(canonical));

  const rng: Rng = {
    seed: canonical,
    algorithmVersion: RNG_ALGORITHM_VERSION,
    next: () => next(),
    nextInt: (maxExclusive: number) => {
      assertInt(maxExclusive, 'maxExclusive');
      return Math.floor(next() * maxExclusive);
    },
    nextIntRange: (minInclusive: number, maxExclusive: number) => {
      if (!Number.isSafeInteger(minInclusive)) {
        throw new RangeError(`minInclusive must be an integer, got ${minInclusive}`);
      }
      if (!Number.isSafeInteger(maxExclusive)) {
        throw new RangeError(`maxExclusive must be an integer, got ${maxExclusive}`);
      }
      assertInt(maxExclusive - minInclusive, 'maxExclusive - minInclusive');
      return minInclusive + rng.nextInt(maxExclusive - minInclusive);
    },
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) {
        throw new RangeError('pick() called with an empty array');
      }
      return items[rng.nextInt(items.length)];
    },
    shuffle: <T>(items: readonly T[]): T[] => {
      const copy = items.slice();
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = rng.nextInt(i + 1);
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy;
    },
    fork: (salt: string | number) => createRng(`${canonical}::fork::${normalizeSeed(salt)}`),
  };

  return rng;
}
