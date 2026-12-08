/**
 * Deterministic sequence generation for the Memory game.
 *
 * A session's seed is recorded with its result, so the full session is
 * reproducible from `(RNG_ALGORITHM_VERSION, gameVersion, generatorVersion,
 * seed, difficulty)` per the SDK generator rule.
 *
 * Mode-aware generation (v2.0.0 — absorbs Pattern Tap Back & Sequence Memory):
 * - `'path'` and `'reverse'`: adjacency-constrained connected walks on the
 *   grid's king graph (every successive tile shares a side or corner, no tile
 *   repeats), forming a constellation path. Falls back to a distinct permutation
 *   only if every walk restart traps.
 * - `'blind'` and `'timed'`: full-grid distinct permutation slices for wide
 *   spatial spread under blind-recall or countdown pressure.
 *
 * Near-duplicate avoidance: consecutive rounds that differ by fewer than
 * `MIN_SEQUENCE_HAMMING_DISTANCE` positions are re-drawn with an incremented
 * attempt salt until the budget is exhausted. Every step is deterministic —
 * the same seed always yields the same session.
 */
import type { Rng } from '@/sdk';

import type { MemoryRoundMode } from './types';

/** Minimum distance between a round's sequence and the previous round's. */
export const MIN_SEQUENCE_HAMMING_DISTANCE = 2;

/** Upper bound on re-draw attempts before the last candidate is accepted. */
export const MAX_SEQUENCE_ATTEMPTS = 12;

/** Fresh-start retries available to a single attempt's king-graph walk. */
const MAX_WALK_RESTARTS = 32;

export interface GenerateRoundInput {
  readonly rng: Rng;
  /** 0-based round index; part of the fork salt. */
  readonly roundIndex: number;
  readonly length: number;
  readonly gridSize: number;
  /** Previous round's sequence, or null for round 0. */
  readonly prevSequence: readonly number[] | null;
  /** Round mode; `'path'` and `'reverse'` use connected king-graph walks. */
  readonly mode?: MemoryRoundMode;
}

/** Side length of the square grid (9 → 3×3, 16 → 4×4). */
function gridSide(gridSize: number): number {
  return Math.max(1, Math.round(Math.sqrt(gridSize)));
}

/**
 * True when `a` and `b` are distinct in-range tiles sharing a side or corner
 * (king-move adjacency on the square grid).
 */
export function tilesAreAdjacent(a: number, b: number, gridSize: number): boolean {
  if (a === b || a < 0 || b < 0 || a >= gridSize || b >= gridSize) {
    return false;
  }
  const side = gridSide(gridSize);
  const rowDelta = Math.abs(Math.floor(a / side) - Math.floor(b / side));
  const colDelta = Math.abs((a % side) - (b % side));
  return Math.max(rowDelta, colDelta) === 1;
}

/** Tiles adjacent to `tile` in the king graph over the grid. */
function neighborTiles(tile: number, gridSize: number): number[] {
  const side = gridSide(gridSize);
  const row = Math.floor(tile / side);
  const col = tile % side;
  const neighbors: number[] = [];
  for (let rowDelta = -1; rowDelta <= 1; rowDelta += 1) {
    for (let colDelta = -1; colDelta <= 1; colDelta += 1) {
      if (rowDelta === 0 && colDelta === 0) {
        continue;
      }
      const nextRow = row + rowDelta;
      const nextCol = col + colDelta;
      if (nextRow < 0 || nextCol < 0 || nextRow >= side || nextCol >= side) {
        continue;
      }
      const index = nextRow * side + nextCol;
      if (index < gridSize) {
        neighbors.push(index);
      }
    }
  }
  return neighbors;
}

/** One greedy walk on the king graph; returns `null` if it traps before `length`. */
function walkFromFreshStart(rng: Rng, length: number, gridSize: number): number[] | null {
  const startShuffled = rng.shuffle(Array.from({ length: gridSize }, (_, i) => i));
  const sequence: number[] = [startShuffled[0]];
  const visited = new Set<number>(sequence);

  while (sequence.length < length) {
    const current = sequence[sequence.length - 1];
    const candidates = neighborTiles(current, gridSize).filter((tile) => !visited.has(tile));
    if (candidates.length === 0) {
      return null;
    }
    const next = rng.shuffle(candidates)[0];
    sequence.push(next);
    visited.add(next);
  }

  return sequence;
}

/** Build an adjacency-constrained path of `length` distinct tiles, or `null` if all restarts trap. */
function buildConnectedPath(rng: Rng, length: number, gridSize: number): number[] | null {
  if (length < 1 || length > gridSize) {
    return null;
  }
  for (let restart = 0; restart < MAX_WALK_RESTARTS; restart += 1) {
    const walk = walkFromFreshStart(rng, length, gridSize);
    if (walk !== null) {
      return walk;
    }
  }
  return null;
}

/** Distinct permutation slice across the whole grid. */
function buildPermutationSlice(rng: Rng, length: number, gridSize: number): number[] {
  const indices: number[] = Array.from({ length: gridSize }, (_, i) => i);
  return rng.shuffle(indices).slice(0, length);
}

/** Expected tap order for recall: reversed in `'reverse'` mode, forward otherwise. */
export function expectedSequenceForMode(
  sequence: readonly number[],
  mode: MemoryRoundMode,
): readonly number[] {
  return mode === 'reverse' ? [...sequence].reverse() : sequence;
}

export function generateRoundSequence(input: GenerateRoundInput): number[] {
  const { rng, roundIndex, length, gridSize, prevSequence, mode = 'path' } = input;
  const useConnectedPath = mode === 'path' || mode === 'reverse';

  for (let attempt = 0; attempt < MAX_SEQUENCE_ATTEMPTS; attempt += 1) {
    const fork = rng.fork(`round:${roundIndex}:mode:${mode}:attempt:${attempt}`);
    const candidate = useConnectedPath
      ? buildConnectedPath(fork, length, gridSize)
      : buildPermutationSlice(fork, length, gridSize);
    if (candidate !== null && !isNearDuplicate(candidate, prevSequence)) {
      return candidate;
    }
  }

  // Deterministic fallback: relax adjacency rather than violating exact length / no-repeat.
  return buildPermutationSlice(
    rng.fork(`round:${roundIndex}:mode:${mode}:attempt:${MAX_SEQUENCE_ATTEMPTS - 1}`),
    length,
    gridSize,
  );
}

/**
 * Hamming-style distance between two sequences: absolute length difference
 * plus the number of positions where the tiles differ. `null` previous
 * sequence (round 0) counts as infinitely far.
 */
export function sequenceDistance(
  a: readonly number[],
  b: readonly number[] | null,
): number {
  if (b === null) {
    return Number.POSITIVE_INFINITY;
  }
  let distance = Math.abs(a.length - b.length);
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i += 1) {
    if (a[i] !== b[i]) {
      distance += 1;
    }
  }
  return distance;
}

/** True when `a` is confusable with `b` (too similar to the previous round). */
export function isNearDuplicate(
  a: readonly number[],
  b: readonly number[] | null,
): boolean {
  if (b === null || b.length < 2) {
    return false;
  }
  return sequenceDistance(a, b) < MIN_SEQUENCE_HAMMING_DISTANCE;
}
