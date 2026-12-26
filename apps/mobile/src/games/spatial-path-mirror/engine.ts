/**
 * Symmetry Trace (`spatial-path-mirror`) — deterministic 2D Axial Reflection engine.
 *
 * Implements exact coordinate reflections across vertical, horizontal, main-diagonal,
 * and anti-diagonal axes on a 4x4 Escher Citadel lattice (`reflectPoint`, `reflectPath`),
 * generates strictly asymmetric non-self-intersecting directed polylines, builds 4
 * pairwise-distinct candidate trajectories verified by `pathSignature`, drives a
 * 7-level 2-up/1-down adaptive staircase via `@/sdk/adaptive`, and exposes a pure
 * session reducer with exhaustive action dispatch.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'spatial-path-mirror';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const GRID_SIZE = 4;

export type MirrorAxis = 'vertical' | 'horizontal' | 'diag-main' | 'diag-anti';
export const ALL_MIRROR_AXES: readonly MirrorAxis[] = [
  'vertical',
  'horizontal',
  'diag-main',
  'diag-anti',
] as const;

export type ChoiceLetter = 'A' | 'B' | 'C' | 'D';
export const CHOICE_LETTERS: readonly ChoiceLetter[] = ['A', 'B', 'C', 'D'] as const;

export type LureProfile = 'standard' | 'mixed' | 'tricky' | 'tight';

export type DistractorKind =
  | 'target'
  | 'wrong-axis'
  | 'reversed-direction'
  | 'rotation-180'
  | 'rotation-90'
  | 'shifted-tail'
  | 'shifted-head'
  | 'translated'
  | 'unmirrored';

export interface GridPoint {
  readonly row: number;
  readonly col: number;
}

export interface MirrorCandidate {
  readonly choice: ChoiceLetter;
  readonly points: readonly GridPoint[];
  readonly signature: string;
  readonly kind: DistractorKind;
  readonly isCorrect: boolean;
}

export interface PathMirrorRound {
  readonly index: number;
  readonly gridSize: number;
  readonly axis: MirrorAxis;
  readonly sourcePath: readonly GridPoint[];
  readonly mirroredPath: readonly GridPoint[];
  readonly options: readonly MirrorCandidate[];
  readonly expectedChoice: ChoiceLetter;
  readonly vertexCount: number;
  readonly timeLimitMs: number;
}

/**
 * Canonical directed signature for a polyline path.
 * Preserves vertex order so reversing start/end produces a distinct signature.
 */
export function pathSignature(points: readonly GridPoint[]): string {
  return points.map((pt) => `${pt.row},${pt.col}`).join('>');
}

/**
 * Exact 2D axial reflection of a single lattice point on an `N x N` grid (`0..size-1`).
 *
 * - `'vertical'`   (left <-> right): `(r, c) -> (r, size - 1 - c)`
 * - `'horizontal'` (top <-> bottom): `(r, c) -> (size - 1 - r, c)`
 * - `'diag-main'`  (`↘` diagonal):   `(r, c) -> (c, r)`
 * - `'diag-anti'`  (`↙` diagonal):   `(r, c) -> (size - 1 - c, size - 1 - r)`
 */
export function reflectPoint(
  pt: GridPoint,
  axis: MirrorAxis,
  size: number = GRID_SIZE,
): GridPoint {
  const max = size - 1;
  switch (axis) {
    case 'vertical':
      return { row: pt.row, col: max - pt.col };
    case 'horizontal':
      return { row: max - pt.row, col: pt.col };
    case 'diag-main':
      return { row: pt.col, col: pt.row };
    case 'diag-anti':
      return { row: max - pt.col, col: max - pt.row };
    default:
      return assertExhaustive(axis, `${GAME_ID}:reflectPoint`);
  }
}

/**
 * Exact 2D axial reflection of a directed polyline path.
 */
export function reflectPath(
  path: readonly GridPoint[],
  axis: MirrorAxis,
  size: number = GRID_SIZE,
): readonly GridPoint[] {
  return path.map((pt) => reflectPoint(pt, axis, size));
}

export function rotatePoint90CW(pt: GridPoint, size: number = GRID_SIZE): GridPoint {
  return { row: pt.col, col: size - 1 - pt.row };
}

export function rotatePath90(
  path: readonly GridPoint[],
  size: number = GRID_SIZE,
): readonly GridPoint[] {
  return path.map((pt) => rotatePoint90CW(pt, size));
}

export function rotatePath180(
  path: readonly GridPoint[],
  size: number = GRID_SIZE,
): readonly GridPoint[] {
  const max = size - 1;
  return path.map((pt) => ({ row: max - pt.row, col: max - pt.col }));
}

export function rotatePath270(
  path: readonly GridPoint[],
  size: number = GRID_SIZE,
): readonly GridPoint[] {
  const max = size - 1;
  return path.map((pt) => ({ row: max - pt.col, col: pt.row }));
}

export function reversePath(path: readonly GridPoint[]): readonly GridPoint[] {
  return [...path].reverse();
}

export function isDiagonalAxis(axis: MirrorAxis): boolean {
  return axis === 'diag-main' || axis === 'diag-anti';
}

export function axisBadgeLabel(axis: MirrorAxis): string {
  switch (axis) {
    case 'vertical':
      return 'VERTICAL MIRROR ↔';
    case 'horizontal':
      return 'HORIZONTAL MIRROR ↕';
    case 'diag-main':
      return 'DIAGONAL MIRROR ↘';
    case 'diag-anti':
      return 'DIAGONAL MIRROR ↙';
    default:
      return assertExhaustive(axis, `${GAME_ID}:axisBadgeLabel`);
  }
}

function pointKey(pt: GridPoint): string {
  return `${pt.row},${pt.col}`;
}

function isInBounds(pt: GridPoint, size: number = GRID_SIZE): boolean {
  return pt.row >= 0 && pt.row < size && pt.col >= 0 && pt.col < size;
}

const ORTHOGONAL_DELTAS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/**
 * Validate that a path is in-bounds, has no duplicate vertices, and advances
 * strictly by orthogonal unit steps with at least one 90-degree turn.
 */
export function isValidSimpleTrail(
  path: readonly GridPoint[],
  size: number = GRID_SIZE,
): boolean {
  if (path.length < 3) return false;
  const seen = new Set<string>();
  let hasTurn = false;
  let prevDr = 0;
  let prevDc = 0;

  for (let i = 0; i < path.length; i += 1) {
    const pt = path[i];
    if (!isInBounds(pt, size)) return false;
    const key = pointKey(pt);
    if (seen.has(key)) return false;
    seen.add(key);

    if (i > 0) {
      const dr = pt.row - path[i - 1].row;
      const dc = pt.col - path[i - 1].col;
      if (Math.abs(dr) + Math.abs(dc) !== 1) return false;
      if (i > 1 && (dr !== prevDr || dc !== prevDc)) {
        hasTurn = true;
      }
      prevDr = dr;
      prevDc = dc;
    }
  }

  return hasTurn;
}

/**
 * Ensure a trail is strictly asymmetric: distinct from its reflection across
 * `axis` AND distinct from its 90°/180°/270° rotations (and its mirrored
 * trajectory is also distinct from those rotations).
 */
export function isStrictlyAsymmetricForAxis(
  path: readonly GridPoint[],
  axis: MirrorAxis,
  size: number = GRID_SIZE,
): boolean {
  if (!isValidSimpleTrail(path, size)) return false;

  const srcSig = pathSignature(path);
  const mirPath = reflectPath(path, axis, size);
  const mirSig = pathSignature(mirPath);
  const rot90Sig = pathSignature(rotatePath90(path, size));
  const rot180Sig = pathSignature(rotatePath180(path, size));
  const rot270Sig = pathSignature(rotatePath270(path, size));
  const revSrcSig = pathSignature(reversePath(path));
  const revMirSig = pathSignature(reversePath(mirPath));

  if (srcSig === mirSig) return false;
  if (srcSig === rot90Sig || srcSig === rot180Sig || srcSig === rot270Sig) return false;
  if (mirSig === rot90Sig || mirSig === rot180Sig || mirSig === rot270Sig) return false;
  if (mirSig === revSrcSig || mirSig === revMirSig) return false;

  // Also ensure the path is not invariant when undirected (prevents symmetric silhouettes).
  const srcSet = new Set(path.map(pointKey));
  const mirSet = new Set(mirPath.map(pointKey));
  let allSameCells = srcSet.size === mirSet.size;
  if (allSameCells) {
    for (const key of srcSet) {
      if (!mirSet.has(key)) {
        allSameCells = false;
        break;
      }
    }
  }
  if (allSameCells) return false;

  return true;
}

/**
 * Deterministic fallback asymmetric trails guaranteed valid on a 4x4 grid for
 * lengths 4, 5, and 6.
 */
const FALLBACK_TRAILS: Record<4 | 5 | 6, readonly GridPoint[]> = {
  4: [
    { row: 0, col: 0 },
    { row: 1, col: 0 },
    { row: 2, col: 0 },
    { row: 2, col: 1 },
  ],
  5: [
    { row: 0, col: 0 },
    { row: 0, col: 1 },
    { row: 0, col: 2 },
    { row: 1, col: 2 },
    { row: 1, col: 1 },
  ],
  6: [
    { row: 0, col: 0 },
    { row: 1, col: 0 },
    { row: 2, col: 0 },
    { row: 2, col: 1 },
    { row: 1, col: 1 },
    { row: 1, col: 2 },
  ],
};

function generateAsymmetricTrail(
  rng: ReturnType<typeof createRng>,
  vertexCount: number,
  axis: MirrorAxis,
  size: number = GRID_SIZE,
): readonly GridPoint[] {
  const clampedCount = Math.max(4, Math.min(6, Math.round(vertexCount)));

  for (let attempt = 0; attempt < 96; attempt += 1) {
    const start: GridPoint = {
      row: rng.nextInt(size),
      col: rng.nextInt(size),
    };
    const path: GridPoint[] = [start];
    const visited = new Set<string>([pointKey(start)]);

    let stuck = false;
    for (let step = 1; step < clampedCount; step += 1) {
      const curr = path[path.length - 1];
      const neighbors: GridPoint[] = [];
      for (const [dr, dc] of ORTHOGONAL_DELTAS) {
        const next: GridPoint = { row: curr.row + dr, col: curr.col + dc };
        if (isInBounds(next, size) && !visited.has(pointKey(next))) {
          neighbors.push(next);
        }
      }
      if (neighbors.length === 0) {
        stuck = true;
        break;
      }
      const picked = rng.pick(neighbors);
      path.push(picked);
      visited.add(pointKey(picked));
    }

    if (!stuck && path.length === clampedCount && isStrictlyAsymmetricForAxis(path, axis, size)) {
      return path;
    }
  }

  const key = (clampedCount === 4 ? 4 : clampedCount === 5 ? 5 : 6) as 4 | 5 | 6;
  const fallback = FALLBACK_TRAILS[key];
  if (isStrictlyAsymmetricForAxis(fallback, axis, size)) {
    return fallback;
  }
  return rotatePath90(fallback, size);
}

function alternateAxesFor(axis: MirrorAxis): readonly MirrorAxis[] {
  switch (axis) {
    case 'vertical':
      return ['horizontal', 'diag-main', 'diag-anti'];
    case 'horizontal':
      return ['vertical', 'diag-anti', 'diag-main'];
    case 'diag-main':
      return ['diag-anti', 'vertical', 'horizontal'];
    case 'diag-anti':
      return ['diag-main', 'horizontal', 'vertical'];
    default:
      return assertExhaustive(axis, `${GAME_ID}:alternateAxesFor`);
  }
}

function buildShiftedTailVariants(
  base: readonly GridPoint[],
  size: number = GRID_SIZE,
): readonly (readonly GridPoint[])[] {
  if (base.length < 3) return [];
  const prefix = base.slice(0, base.length - 1);
  const anchor = prefix[prefix.length - 1];
  const origTailKey = pointKey(base[base.length - 1]);
  const occupied = new Set(prefix.map(pointKey));

  const variants: (readonly GridPoint[])[] = [];
  for (const [dr, dc] of ORTHOGONAL_DELTAS) {
    const candidatePt: GridPoint = { row: anchor.row + dr, col: anchor.col + dc };
    const key = pointKey(candidatePt);
    if (isInBounds(candidatePt, size) && !occupied.has(key) && key !== origTailKey) {
      variants.push([...prefix, candidatePt]);
    }
  }
  return variants;
}

function buildShiftedHeadVariants(
  base: readonly GridPoint[],
  size: number = GRID_SIZE,
): readonly (readonly GridPoint[])[] {
  if (base.length < 3) return [];
  const suffix = base.slice(1);
  const anchor = suffix[0];
  const origHeadKey = pointKey(base[0]);
  const occupied = new Set(suffix.map(pointKey));

  const variants: (readonly GridPoint[])[] = [];
  for (const [dr, dc] of ORTHOGONAL_DELTAS) {
    const candidatePt: GridPoint = { row: anchor.row + dr, col: anchor.col + dc };
    const key = pointKey(candidatePt);
    if (isInBounds(candidatePt, size) && !occupied.has(key) && key !== origHeadKey) {
      variants.push([candidatePt, ...suffix]);
    }
  }
  return variants;
}

function buildTranslatedVariants(
  base: readonly GridPoint[],
  size: number = GRID_SIZE,
): readonly (readonly GridPoint[])[] {
  const variants: (readonly GridPoint[])[] = [];
  for (const [dr, dc] of ORTHOGONAL_DELTAS) {
    const shifted = base.map((pt) => ({ row: pt.row + dr, col: pt.col + dc }));
    if (shifted.every((pt) => isInBounds(pt, size))) {
      variants.push(shifted);
    }
  }
  return variants;
}

interface RawOption {
  readonly points: readonly GridPoint[];
  readonly signature: string;
  readonly kind: DistractorKind;
  readonly isCorrect: boolean;
}

function buildDistractorCandidates(
  sourcePath: readonly GridPoint[],
  mirroredPath: readonly GridPoint[],
  axis: MirrorAxis,
  lureProfile: LureProfile,
  rng: ReturnType<typeof createRng>,
  size: number = GRID_SIZE,
): readonly RawOption[] {
  const targetSig = pathSignature(mirroredPath);
  const usedSignatures = new Set<string>([targetSig]);
  const distractors: RawOption[] = [];

  const tryAdd = (points: readonly GridPoint[], kind: DistractorKind): boolean => {
    if (points.length !== mirroredPath.length) return false;
    const sig = pathSignature(points);
    if (usedSignatures.has(sig)) return false;
    usedSignatures.add(sig);
    distractors.push({ points, signature: sig, kind, isCorrect: false });
    return true;
  };

  const wrongAxes = alternateAxesFor(axis);
  const shiftedTails = buildShiftedTailVariants(mirroredPath, size);
  const shiftedHeads = buildShiftedHeadVariants(mirroredPath, size);
  const translated = buildTranslatedVariants(mirroredPath, size);

  const buckets: Record<
    Exclude<DistractorKind, 'target'>,
    readonly (readonly GridPoint[])[]
  > = {
    'wrong-axis': wrongAxes.map((alt) => reflectPath(sourcePath, alt, size)),
    'reversed-direction': [reversePath(mirroredPath)],
    'rotation-180': [rotatePath180(sourcePath, size)],
    'rotation-90': [rotatePath90(sourcePath, size), rotatePath270(sourcePath, size)],
    'shifted-tail': shiftedTails,
    'shifted-head': shiftedHeads,
    translated,
    unmirrored: [sourcePath],
  };

  const priorityOrder: readonly Exclude<DistractorKind, 'target'>[] =
    lureProfile === 'tight'
      ? [
          'shifted-tail',
          'rotation-180',
          'reversed-direction',
          'shifted-head',
          'wrong-axis',
          'rotation-90',
          'translated',
          'unmirrored',
        ]
      : lureProfile === 'tricky'
        ? [
            'reversed-direction',
            'rotation-180',
            'wrong-axis',
            'shifted-tail',
            'rotation-90',
            'shifted-head',
            'translated',
            'unmirrored',
          ]
        : lureProfile === 'mixed'
          ? [
              'wrong-axis',
              'rotation-180',
              'reversed-direction',
              'rotation-90',
              'shifted-tail',
              'shifted-head',
              'translated',
              'unmirrored',
            ]
          : [
              'wrong-axis',
              'unmirrored',
              'rotation-180',
              'reversed-direction',
              'rotation-90',
              'shifted-tail',
              'shifted-head',
              'translated',
            ];

  // Take at most one lure from each distinct error archetype first for maximum pedagogical richness.
  for (const kind of priorityOrder) {
    if (distractors.length >= 3) break;
    const pool = buckets[kind];
    if (pool.length === 0) continue;
    const ordered = pool.length > 1 ? rng.shuffle(pool) : pool;
    for (const candidate of ordered) {
      if (tryAdd(candidate, kind)) break;
    }
  }

  // Second pass: if fewer than 3 distractors found, pull remaining valid variants from any bucket.
  if (distractors.length < 3) {
    for (const kind of priorityOrder) {
      if (distractors.length >= 3) break;
      for (const candidate of buckets[kind]) {
        if (distractors.length >= 3) break;
        tryAdd(candidate, kind);
      }
    }
  }

  // Guaranteed deterministic fallback: generate fresh distinct trails on the 4x4 grid.
  let guard = 0;
  while (distractors.length < 3 && guard < 32) {
    guard += 1;
    const synthetic = generateAsymmetricTrail(rng, mirroredPath.length, axis, size);
    tryAdd(synthetic, 'shifted-tail');
  }

  return distractors.slice(0, 3);
}

/**
 * Construct a single mathematically verified path-mirror round from an explicit
 * source trail and mirror axis. Used by both procedural generation and the
 * interactive 2-step tutorial.
 */
export function buildPathMirrorRound(options: {
  readonly index: number;
  readonly sourcePath: readonly GridPoint[];
  readonly axis: MirrorAxis;
  readonly timeLimitMs: number;
  readonly lureProfile?: LureProfile;
  readonly seed?: string;
  readonly avoidExpectedChoice?: ChoiceLetter | null;
  readonly gridSize?: number;
}): PathMirrorRound {
  const gridSize = options.gridSize ?? GRID_SIZE;
  const { sourcePath, axis, timeLimitMs } = options;

  if (!isStrictlyAsymmetricForAxis(sourcePath, axis, gridSize)) {
    throw new Error(
      `Invalid source trail for axis "${axis}": path must be simple and strictly asymmetric`,
    );
  }

  const mirroredPath = reflectPath(sourcePath, axis, gridSize);
  const targetSig = pathSignature(mirroredPath);
  const rng = createRng(
    options.seed ??
      `${GAME_ID}::${GENERATOR_VERSION}::round::${options.index}::${axis}::${pathSignature(sourcePath)}`,
  );

  const distractors = buildDistractorCandidates(
    sourcePath,
    mirroredPath,
    axis,
    options.lureProfile ?? 'mixed',
    rng,
    gridSize,
  );

  const rawPool: RawOption[] = [
    {
      points: mirroredPath,
      signature: targetSig,
      kind: 'target',
      isCorrect: true,
    },
    ...distractors,
  ];

  let shuffled = rng.shuffle(rawPool);

  if (options.avoidExpectedChoice) {
    const avoidIdx = CHOICE_LETTERS.indexOf(options.avoidExpectedChoice);
    const correctIdx = shuffled.findIndex((item) => item.isCorrect);
    if (correctIdx === avoidIdx && avoidIdx >= 0) {
      const swapWith = (correctIdx + 1) % CHOICE_LETTERS.length;
      const copy = [...shuffled];
      const tmp = copy[correctIdx];
      copy[correctIdx] = copy[swapWith];
      copy[swapWith] = tmp;
      shuffled = copy;
    }
  }

  const candidates: MirrorCandidate[] = shuffled.map((item, idx) => ({
    choice: CHOICE_LETTERS[idx],
    points: item.points,
    signature: item.signature,
    kind: item.kind,
    isCorrect: item.isCorrect,
  }));

  const uniqueSigs = new Set(candidates.map((c) => c.signature));
  if (candidates.length !== 4 || uniqueSigs.size !== 4) {
    throw new Error('Failed to assemble 4 strictly distinct candidate trajectories');
  }

  const expected = candidates.find((c) => c.isCorrect);
  if (!expected) {
    throw new Error('Missing correct reflected candidate');
  }

  return {
    index: options.index,
    gridSize,
    axis,
    sourcePath,
    mirroredPath,
    options: candidates,
    expectedChoice: expected.choice,
    vertexCount: sourcePath.length,
    timeLimitMs,
  };
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly axes: readonly MirrorAxis[];
  readonly vertexCounts: readonly number[];
  readonly lureProfile: LureProfile;
  readonly challengeRating: number;
}

export interface PathMirrorAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly axes: readonly MirrorAxis[];
  readonly vertexCount: number;
  readonly lureProfile: LureProfile;
  readonly challengeRating: number;
}

export const PATH_MIRROR_ADAPTIVE_START_LEVEL = 2;

const DIAGONAL_HEAVY_AXES: readonly MirrorAxis[] = [
  'diag-main',
  'diag-anti',
  'diag-main',
  'diag-anti',
  'diag-main',
  'diag-anti',
  'vertical',
  'horizontal',
];

/**
 * 7 discrete adaptive levels (0..6) stepped via 2-up/1-down (`@/sdk/adaptive`),
 * starting at level 2.
 */
export const PATH_MIRROR_ADAPTIVE_LEVELS: readonly PathMirrorAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      roundTimeMs: 13000,
      axes: ['vertical'],
      vertexCount: 4,
      lureProfile: 'standard',
      challengeRating: 0.16,
    },
    {
      level: 1,
      roundTimeMs: 12000,
      axes: ['vertical', 'horizontal'],
      vertexCount: 4,
      lureProfile: 'standard',
      challengeRating: 0.30,
    },
    {
      level: 2,
      roundTimeMs: 11500,
      axes: ['vertical', 'horizontal'],
      vertexCount: 5,
      lureProfile: 'standard',
      challengeRating: 0.46,
    },
    {
      level: 3,
      roundTimeMs: 12000,
      axes: ['vertical', 'horizontal', 'diag-main'],
      vertexCount: 5,
      lureProfile: 'mixed',
      challengeRating: 0.62,
    },
    {
      level: 4,
      roundTimeMs: 11500,
      axes: ALL_MIRROR_AXES,
      vertexCount: 5,
      lureProfile: 'mixed',
      challengeRating: 0.76,
    },
    {
      level: 5,
      roundTimeMs: 11000,
      axes: ALL_MIRROR_AXES,
      vertexCount: 6,
      lureProfile: 'tricky',
      challengeRating: 0.88,
    },
    {
      level: 6,
      roundTimeMs: 10000,
      axes: DIAGONAL_HEAVY_AXES,
      vertexCount: 6,
      lureProfile: 'tight',
      challengeRating: 1.0,
    },
  ]);

export function createPathMirrorStaircase(
  startLevel = PATH_MIRROR_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: PATH_MIRROR_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getPathMirrorAdaptiveLevel(level: number): PathMirrorAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(PATH_MIRROR_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return PATH_MIRROR_ADAPTIVE_LEVELS[clamped];
}

export function stepPathMirrorAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computePathMirrorAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getPathMirrorAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getPathMirrorAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundTimeMs: 13000,
        axes: ['vertical', 'horizontal'],
        vertexCounts: [4],
        lureProfile: 'standard',
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundTimeMs: 11500,
        axes: ['vertical', 'horizontal', 'diag-main'],
        vertexCounts: [4, 5],
        lureProfile: 'mixed',
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundTimeMs: 10500,
        axes: ALL_MIRROR_AXES,
        vertexCounts: [5, 6],
        lureProfile: 'tricky',
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundTimeMs: 9500,
        axes: DIAGONAL_HEAVY_AXES,
        vertexCounts: [6],
        lureProfile: 'tight',
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getPathMirrorAdaptiveLevel(PATH_MIRROR_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        roundTimeMs: start.roundTimeMs,
        axes: start.axes,
        vertexCounts: [start.vertexCount],
        lureProfile: start.lureProfile,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
    default:
      return assertExhaustive(level, `${GAME_ID}:difficultyConfigFor`);
  }
}

function generateRoundFromPool(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly roundIndex: number;
  readonly axes: readonly MirrorAxis[];
  readonly vertexCounts: readonly number[];
  readonly lureProfile: LureProfile;
  readonly timeLimitMs: number;
  readonly previousRounds: readonly PathMirrorRound[];
  readonly roundSeedPrefix: string;
}): PathMirrorRound {
  const {
    rng,
    roundIndex,
    axes,
    vertexCounts,
    lureProfile,
    timeLimitMs,
    previousRounds,
    roundSeedPrefix,
  } = options;

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;
  const prevExpected = prev?.expectedChoice ?? null;
  const avoidExpectedChoice =
    prevExpected !== null && prev2?.expectedChoice === prevExpected ? prevExpected : null;

  const uniqueAxes = Array.from(new Set(axes));
  const axisPool =
    prev !== null && uniqueAxes.length > 1
      ? axes.filter((a) => a !== prev.axis)
      : axes;
  const axis = rng.pick(axisPool.length > 0 ? axisPool : axes);
  const vertexCount = rng.pick(vertexCounts);

  const prevSourceSig = prev ? pathSignature(prev.sourcePath) : null;
  let sourcePath = generateAsymmetricTrail(rng, vertexCount, axis, GRID_SIZE);
  if (prevSourceSig !== null && pathSignature(sourcePath) === prevSourceSig) {
    sourcePath = generateAsymmetricTrail(rng, vertexCount, axis, GRID_SIZE);
  }

  return buildPathMirrorRound({
    index: roundIndex,
    sourcePath,
    axis,
    timeLimitMs,
    lureProfile,
    seed: `${roundSeedPrefix}::opts-${roundIndex}`,
    avoidExpectedChoice,
    gridSize: GRID_SIZE,
  });
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptivePathMirrorRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly PathMirrorRound[],
): PathMirrorRound {
  const stepCfg = getPathMirrorAdaptiveLevel(adaptiveLevel);
  const prefix = `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`;
  const rng = createRng(prefix);
  return generateRoundFromPool({
    rng,
    roundIndex,
    axes: stepCfg.axes,
    vertexCounts: [stepCfg.vertexCount],
    lureProfile: stepCfg.lureProfile,
    timeLimitMs: stepCfg.roundTimeMs,
    previousRounds,
    roundSeedPrefix: prefix,
  });
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session.
 */
export function generatePathMirrorSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly PathMirrorRound[] } {
  const config = difficultyConfigFor(level);
  const prefix = `${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`;
  const rng = createRng(prefix);
  const rounds: PathMirrorRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(7000, Math.round(config.roundTimeMs * paceScale));

    const round = generateRoundFromPool({
      rng,
      roundIndex: i,
      axes: config.axes,
      vertexCounts: config.vertexCounts,
      lureProfile: config.lureProfile,
      timeLimitMs,
      previousRounds: rounds,
      roundSeedPrefix: prefix,
    });
    rounds.push(round);
  }

  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenChoice: ChoiceLetter | null;
  readonly expectedChoice: ChoiceLetter;
  readonly axis: MirrorAxis;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface SymmetryTraceStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly cardinalCorrect: number;
  readonly cardinalTotal: number;
  readonly diagonalCorrect: number;
  readonly diagonalTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type SymmetryTracePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface SymmetryTraceState {
  readonly phase: SymmetryTracePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly PathMirrorRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: SymmetryTraceStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type SymmetryTraceAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
    }
  | { readonly type: 'answer'; readonly choice: ChoiceLetter; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): SymmetryTraceStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    cardinalCorrect: 0,
    cardinalTotal: 0,
    diagonalCorrect: 0,
    diagonalTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
  };
}

export function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round(sum / values.length);
}

export function computePointsForCorrectRound(
  round: PathMirrorRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 120;
  const speedBonus = Math.round(remainingRatio * 70);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const diagonalBonus = isDiagonalAxis(round.axis) ? 35 : 0;
  const complexityBonus = Math.max(0, round.vertexCount - 4) * 15;
  return base + speedBonus + streakBonus + diagonalBonus + complexityBonus;
}

export interface SymmetryTraceSummary {
  readonly accuracy: number;
  readonly meanReactionMs: number | null;
  readonly diagonalAccuracy: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: SymmetryTraceStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): SymmetryTraceSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const diagonalAccuracy =
    stats.diagonalTotal > 0 ? stats.diagonalCorrect / stats.diagonalTotal : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanReactionMs,
      diagonalAccuracy,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 1400) / Math.max(2000, config.roundTimeMs - 1400));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.76 + speedScore * 0.14 + streakScore * 0.1);

  return {
    accuracy,
    meanReactionMs,
    diagonalAccuracy,
    normalizedResult,
  };
}

export function createInitialSymmetryTraceState(): SymmetryTraceState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createPathMirrorStaircase(),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function recordRoundOutcome(
  stats: SymmetryTraceStats,
  round: PathMirrorRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): SymmetryTraceStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const diag = isDiagonalAxis(round.axis);

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    cardinalCorrect: stats.cardinalCorrect + (!diag && correct ? 1 : 0),
    cardinalTotal: stats.cardinalTotal + (!diag ? 1 : 0),
    diagonalCorrect: stats.diagonalCorrect + (diag && correct ? 1 : 0),
    diagonalTotal: stats.diagonalTotal + (diag ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getPathMirrorAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    axes: stepCfg.axes,
    vertexCounts: [stepCfg.vertexCount],
    lureProfile: stepCfg.lureProfile,
    challengeRating: computePathMirrorAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function symmetryTraceReducer(
  state: SymmetryTraceState,
  action: SymmetryTraceAction,
): SymmetryTraceState {
  switch (action.type) {
    case 'select-difficulty':
      if (state.phase !== 'intro') return state;
      return {
        ...state,
        difficulty: action.level,
        config: difficultyConfigFor(action.level),
      };

    case 'tutorial-open':
      return { ...state, tutorialOpen: true };

    case 'tutorial-close':
      return { ...state, tutorialOpen: false };

    case 'start-session': {
      const isAdaptive = state.difficulty === 'adaptive';
      const baseConfig = difficultyConfigFor(state.difficulty);
      const initialStaircase = createPathMirrorStaircase();
      let config: DifficultyConfig;
      let rounds: readonly PathMirrorRound[];

      if (isAdaptive) {
        const startStep = getPathMirrorAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          axes: startStep.axes,
          vertexCounts: [startStep.vertexCount],
          lureProfile: startStep.lureProfile,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptivePathMirrorRound(action.seed, 0, initialStaircase.level, [])];
      } else {
        const generated = generatePathMirrorSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstRound = rounds[0];
      const firstLimit = firstRound?.timeLimitMs ?? config.roundTimeMs;

      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: initialStaircase,
        adaptiveLevelsHistory: isAdaptive ? [initialStaircase.level] : [],
        forced: false,
        forcedNormalized: null,
        persistState: 'idle',
        persistedXp: 0,
        persistedCoins: 0,
        lastError: null,
      };
    }

    case 'tick': {
      if (state.phase !== 'playing' || state.paused) return state;
      const remaining = Math.max(0, state.roundDeadlineMs - action.nowMs);
      if (remaining === state.roundRemainingMs) return state;
      return {
        ...state,
        roundRemainingMs: remaining,
      };
    }

    case 'answer': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const reactionMs = Math.max(120, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choice === round.expectedChoice;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepPathMirrorAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          isCorrect,
          false,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenChoice: action.choice,
          expectedChoice: round.expectedChoice,
          axis: round.axis,
          pointsEarned,
          reactionMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepPathMirrorAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenChoice: null,
          expectedChoice: round.expectedChoice,
          axis: round.axis,
          pointsEarned: 0,
          reactionMs: null,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      const totalPlanned = state.config.rounds;
      if (nextIndex >= totalPlanned) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptivePathMirrorRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.rounds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      return {
        ...state,
        phase: 'playing',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.timeLimitMs,
        roundRemainingMs: nextRound.timeLimitMs,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'playing'
          ? Math.max(0, state.roundDeadlineMs - action.nowMs)
          : state.roundRemainingMs;
      return {
        ...state,
        paused: true,
        roundRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (state.phase === 'playing' && round) {
        const elapsedBeforePause = Math.max(0, round.timeLimitMs - state.roundRemainingMs);
        return {
          ...state,
          paused: false,
          roundStartedAtMs: action.nowMs - elapsedBeforePause,
          roundDeadlineMs: action.nowMs + state.roundRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const total = state.config.rounds;
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const syntheticStats: SymmetryTraceStats = {
        ...createEmptyStats(),
        score: isWin ? total * 195 : correct * 120,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        cardinalCorrect: Math.floor(correct / 2),
        cardinalTotal: Math.floor(total / 2),
        diagonalCorrect: correct - Math.floor(correct / 2),
        diagonalTotal: total - Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [2100, 2350, 2500] : [6600, 7200],
      };

      const forcedLevel = isWin ? PATH_MIRROR_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createPathMirrorStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getPathMirrorAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                axes: stepCfg.axes,
                vertexCounts: [stepCfg.vertexCount],
                lureProfile: stepCfg.lureProfile,
                challengeRating: stepCfg.challengeRating,
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.16,
      };
    }

    case 'persist-started':
      return {
        ...state,
        persistState: 'started',
        lastError: null,
      };

    case 'persist-succeeded':
      return {
        ...state,
        persistState: 'succeeded',
        persistedXp: action.xp,
        persistedCoins: action.coins,
        lastError: null,
      };

    case 'persist-failed':
      return {
        ...state,
        persistState: 'failed',
        persistedXp: action.xp,
        persistedCoins: 0,
        lastError: action.error,
      };

    default:
      return assertExhaustive(action, `${GAME_ID}:symmetryTraceReducer`);
  }
}
