/**
 * Silhouette Fit (`spatial-tangram-fit`) — deterministic 2D Polyomino Cavity
 * Completion & Mental Rotation Fit engine.
 *
 * Implements:
 *  - Exact bitmask & coordinate placement verification (`verifyExactFit`,
 *    `findExactFitPlacement`) ensuring the true answer seals the courtyard cavity
 *    with zero overlaps and zero gaps.
 *  - Canonical rotation-only congruence signatures (`canonicalRotationSignature`)
 *    under the C4 group (0°/90°/180°/270° without flipping), guaranteeing ZERO
 *    accidental duplicate valid answers and enabling true chiral mirror-lure
 *    distractors on Expert / Adaptive Level 6.
 *  - Seeded connected-BFS cavity carving, 1-cell-mutated close distractors,
 *    mirror-lure distractors, a 7-level 2-up/1-down adaptive staircase backed by
 *    `@/sdk/adaptive`, and a pure session reducer using `assertExhaustive`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'spatial-tangram-fit';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type OptionSlot = 'A' | 'B' | 'C' | 'D';
export const OPTION_SLOTS: readonly OptionSlot[] = ['A', 'B', 'C', 'D'] as const;

export type PieceRotation = 0 | 90 | 180 | 270;
export const ALL_ROTATIONS: readonly PieceRotation[] = [0, 90, 180, 270] as const;
export const NONZERO_ROTATIONS: readonly PieceRotation[] = [90, 180, 270] as const;

export type DistractorMode = 'distinct' | 'close-mutation' | 'mirror-lure';

export interface PolyominoCell {
  readonly col: number;
  readonly row: number;
}

export interface CourtyardBoardMask {
  readonly cols: number;
  readonly rows: number;
  /**
   * Bitmask of cavity cells (`bit = row * cols + col`).
   * Bit `1` = recessed cavity cell to fill; bit `0` = solid sunlit stone frame.
   */
  readonly cavityMask: number;
  /** Cavity cells sorted in reading order (row ascending, col ascending). */
  readonly cavityCells: readonly PolyominoCell[];
}

export interface ExactFitPlacement {
  readonly rotation: PieceRotation;
  readonly offsetCol: number;
  readonly offsetRow: number;
}

export interface TangramOption {
  readonly slot: OptionSlot;
  readonly cells: readonly PolyominoCell[];
  readonly cols: number;
  readonly rows: number;
  readonly signature: string;
  readonly isCorrect: boolean;
  readonly isMirrorLure: boolean;
  readonly displayRotation: PieceRotation;
}

export interface TangramRound {
  readonly index: number;
  readonly board: CourtyardBoardMask;
  readonly pieceSize: number;
  readonly rotationRequired: boolean;
  readonly answerRotation: PieceRotation;
  readonly hasMirrorLure: boolean;
  readonly options: readonly TangramOption[];
  readonly expectedSlot: OptionSlot;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly cols: number;
  readonly rows: number;
  readonly pieceSizes: readonly number[];
  readonly allowRotation: boolean;
  readonly rotations: readonly PieceRotation[];
  readonly distractorMode: DistractorMode;
  readonly requireChiral: boolean;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export interface TangramAdaptiveLevelConfig {
  readonly level: number;
  readonly cols: number;
  readonly rows: number;
  readonly pieceSizes: readonly number[];
  readonly allowRotation: boolean;
  readonly rotations: readonly PieceRotation[];
  readonly distractorMode: DistractorMode;
  readonly requireChiral: boolean;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

const ORTHOGONAL_DELTAS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function coordKey(col: number, row: number): string {
  return `${col},${row}`;
}

function compareCells(a: PolyominoCell, b: PolyominoCell): number {
  return a.row !== b.row ? a.row - b.row : a.col - b.col;
}

/**
 * Translate a polyomino so `minCol === 0`, `minRow === 0`, deduplicate any
 * repeated coordinates, and sort in canonical reading order.
 */
export function normalizeCells(cells: readonly PolyominoCell[]): readonly PolyominoCell[] {
  if (cells.length === 0) return [];
  let minCol = Infinity;
  let minRow = Infinity;
  for (const cell of cells) {
    if (cell.col < minCol) minCol = cell.col;
    if (cell.row < minRow) minRow = cell.row;
  }

  const seen = new Set<string>();
  const normalized: PolyominoCell[] = [];
  for (const cell of cells) {
    const col = cell.col - minCol;
    const row = cell.row - minRow;
    const key = coordKey(col, row);
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push({ col, row });
    }
  }
  normalized.sort(compareCells);
  return normalized;
}

/**
 * Rotate a polyomino clockwise by `0 | 90 | 180 | 270` degrees and normalize
 * back to `minCol === 0`, `minRow === 0`.
 */
export function rotateCells(
  cells: readonly PolyominoCell[],
  rotation: PieceRotation,
): readonly PolyominoCell[] {
  const rotated = cells.map(({ col, row }) => {
    switch (rotation) {
      case 0:
        return { col, row };
      case 90:
        return { col: -row, row: col };
      case 180:
        return { col: -col, row: -row };
      case 270:
        return { col: row, row: -col };
    }
  });
  return normalizeCells(rotated);
}

/**
 * Horizontally reflect (mirror) a polyomino and normalize to `minCol === 0`, `minRow === 0`.
 */
export function mirrorCells(cells: readonly PolyominoCell[]): readonly PolyominoCell[] {
  return normalizeCells(cells.map(({ col, row }) => ({ col: -col, row })));
}

/** Deterministic string serialization of normalized coordinates. */
export function serializeCells(cells: readonly PolyominoCell[]): string {
  return normalizeCells(cells)
    .map((c) => `${c.col},${c.row}`)
    .join(';');
}

/**
 * Canonical rotation-invariant signature under the C4 planar rotation group
 * (`0°`, `90°`, `180°`, `270°` — WITHOUT reflection/flipping).
 *
 * Two polyominoes have equal `canonicalRotationSignature` if and only if one
 * can be rigidly rotated in 2D to match the other exactly. Chiral mirror pairs
 * (such as L vs J, S vs Z) intentionally produce distinct signatures.
 */
export function canonicalRotationSignature(cells: readonly PolyominoCell[]): string {
  if (cells.length === 0) return '';
  const variants: string[] = [];
  for (const rot of ALL_ROTATIONS) {
    variants.push(serializeCells(rotateCells(cells, rot)));
  }
  variants.sort();
  return variants[0];
}

/**
 * Canonical free signature under the full D4 dihedral group (rotations + reflection).
 * Used to prefer visually distinct distractors on introductory tiers.
 */
export function canonicalFreeSignature(cells: readonly PolyominoCell[]): string {
  if (cells.length === 0) return '';
  const baseSig = canonicalRotationSignature(cells);
  const mirrorSig = canonicalRotationSignature(mirrorCells(cells));
  return baseSig <= mirrorSig ? baseSig : mirrorSig;
}

/** Check whether a non-empty set of cells forms a single 4-connected polyomino. */
export function isConnectedPolyomino(cells: readonly PolyominoCell[]): boolean {
  if (cells.length === 0) return false;
  const normalized = normalizeCells(cells);
  if (normalized.length !== cells.length) return false;

  const coordSet = new Set(normalized.map((c) => coordKey(c.col, c.row)));
  const visited = new Set<string>();
  const queue: PolyominoCell[] = [normalized[0]];
  visited.add(coordKey(normalized[0].col, normalized[0].row));

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head];
    head += 1;
    for (const [dc, dr] of ORTHOGONAL_DELTAS) {
      const nc = curr.col + dc;
      const nr = curr.row + dr;
      const key = coordKey(nc, nr);
      if (coordSet.has(key) && !visited.has(key)) {
        visited.add(key);
        queue.push({ col: nc, row: nr });
      }
    }
  }
  return visited.size === normalized.length;
}

/**
 * True when mirroring `cells` produces a shape NOT congruent to `cells` under
 * any 2D rotation (`0°/90°/180°/270°`).
 */
export function isChiralPolyomino(cells: readonly PolyominoCell[]): boolean {
  return canonicalRotationSignature(cells) !== canonicalRotationSignature(mirrorCells(cells));
}

function measureBounds(cells: readonly PolyominoCell[]): { readonly cols: number; readonly rows: number } {
  let maxCol = 0;
  let maxRow = 0;
  for (const c of cells) {
    if (c.col > maxCol) maxCol = c.col;
    if (c.row > maxRow) maxRow = c.row;
  }
  return { cols: cells.length === 0 ? 0 : maxCol + 1, rows: cells.length === 0 ? 0 : maxRow + 1 };
}

/**
 * Construct a validated courtyard board bitmask from dimensions and cavity cells.
 */
export function createBoardMask(
  cols: number,
  rows: number,
  cavityCells: readonly PolyominoCell[],
): CourtyardBoardMask {
  if (cols <= 0 || rows <= 0 || cols * rows > 30) {
    throw new Error(`Invalid courtyard dimensions ${cols}x${rows}`);
  }
  if (cavityCells.length === 0) {
    throw new Error('Courtyard cavity must contain at least one cell');
  }

  let cavityMask = 0;
  const sorted = [...cavityCells].sort(compareCells);
  for (const cell of sorted) {
    if (cell.col < 0 || cell.col >= cols || cell.row < 0 || cell.row >= rows) {
      throw new Error(`Cavity cell (${cell.col},${cell.row}) out of ${cols}x${rows} bounds`);
    }
    const bit = 1 << (cell.row * cols + cell.col);
    if ((cavityMask & bit) !== 0) {
      throw new Error(`Duplicate cavity cell (${cell.col},${cell.row})`);
    }
    cavityMask |= bit;
  }

  if (!isConnectedPolyomino(sorted)) {
    throw new Error('Courtyard cavity must form a single 4-connected polyomino');
  }

  return {
    cols,
    rows,
    cavityMask,
    cavityCells: sorted,
  };
}

/**
 * Exact bitmask/coordinate placement solver: searches all valid translations
 * (and rotations when `allowRotation` is true) for a placement where the piece
 * overlaps ZERO stone cells and leaves ZERO cavity cells uncovered.
 */
export function findExactFitPlacement(
  boardMask: CourtyardBoardMask,
  pieceCells: readonly PolyominoCell[],
  allowRotation = true,
): ExactFitPlacement | null {
  if (pieceCells.length === 0) return null;
  const normalizedBase = normalizeCells(pieceCells);
  // Reject pieces containing duplicate cell coordinates.
  if (normalizedBase.length !== pieceCells.length) return null;

  const totalCells = boardMask.cols * boardMask.rows;
  const allCellsMask = (1 << totalCells) - 1;
  const stoneMask = allCellsMask ^ boardMask.cavityMask;

  const rotations: readonly PieceRotation[] = allowRotation ? ALL_ROTATIONS : [0];

  for (const rotation of rotations) {
    const oriented = rotateCells(normalizedBase, rotation);
    const bounds = measureBounds(oriented);
    if (bounds.cols > boardMask.cols || bounds.rows > boardMask.rows) {
      continue;
    }

    const maxOffsetRow = boardMask.rows - bounds.rows;
    const maxOffsetCol = boardMask.cols - bounds.cols;

    for (let offsetRow = 0; offsetRow <= maxOffsetRow; offsetRow += 1) {
      for (let offsetCol = 0; offsetCol <= maxOffsetCol; offsetCol += 1) {
        let placedMask = 0;
        for (const cell of oriented) {
          const bit = 1 << ((cell.row + offsetRow) * boardMask.cols + (cell.col + offsetCol));
          placedMask |= bit;
        }
        if ((placedMask & stoneMask) === 0 && (placedMask | stoneMask) === allCellsMask) {
          return { rotation, offsetCol, offsetRow };
        }
      }
    }
  }

  return null;
}

/**
 * Exact bitmask/coordinate geometry verification: returns `true` if and only if
 * `pieceCells` seals `boardMask.cavityMask` completely with zero overlap and
 * zero gaps (optionally permitting 90°/180°/270° planar rotations).
 */
export function verifyExactFit(
  boardMask: CourtyardBoardMask,
  pieceCells: readonly PolyominoCell[],
  allowRotation = true,
): boolean {
  return findExactFitPlacement(boardMask, pieceCells, allowRotation) !== null;
}

/**
 * Generate all distinct 1-cell-mutated 4-connected polyominoes reachable by
 * removing one non-articulation cell and attaching it at another perimeter edge.
 */
export function generateOneCellMutations(
  cells: readonly PolyominoCell[],
): readonly (readonly PolyominoCell[])[] {
  const normalized = normalizeCells(cells);
  const originalSig = canonicalRotationSignature(normalized);
  const originalKeySet = new Set(normalized.map((c) => coordKey(c.col, c.row)));

  const bySignature = new Map<string, readonly PolyominoCell[]>();

  for (let i = 0; i < normalized.length; i += 1) {
    const remaining = normalized.filter((_, idx) => idx !== i);
    if (!isConnectedPolyomino(remaining)) continue;

    const remainingKeySet = new Set(remaining.map((c) => coordKey(c.col, c.row)));
    const candidatePerimeter = new Map<string, PolyominoCell>();

    for (const cell of remaining) {
      for (const [dc, dr] of ORTHOGONAL_DELTAS) {
        const nc = cell.col + dc;
        const nr = cell.row + dr;
        const key = coordKey(nc, nr);
        if (!remainingKeySet.has(key) && !originalKeySet.has(key)) {
          candidatePerimeter.set(key, { col: nc, row: nr });
        }
      }
    }

    for (const added of candidatePerimeter.values()) {
      const candidate = normalizeCells([...remaining, added]);
      const sig = canonicalRotationSignature(candidate);
      if (sig !== originalSig && !bySignature.has(sig)) {
        bySignature.set(sig, candidate);
      }
    }
  }

  return [...bySignature.entries()]
    .sort(([sigA], [sigB]) => (sigA < sigB ? -1 : sigA > sigB ? 1 : 0))
    .map(([, shape]) => shape);
}

/** Curated connected polyomino banks for guaranteed deterministic fallbacks. */
const FALLBACK_POLYOMINOES: Readonly<Record<number, readonly (readonly PolyominoCell[])[]>> =
  Object.freeze({
    4: [
      // L
      [{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 1, row: 2 }],
      // J (mirror L)
      [{ col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 0, row: 2 }],
      // T
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 1, row: 1 }],
      // S
      [{ col: 1, row: 0 }, { col: 2, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }],
      // Z (mirror S)
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 1 }],
      // O (2x2)
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }],
      // I (1x4)
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 3, row: 0 }],
    ],
    5: [
      // F
      [{ col: 1, row: 0 }, { col: 2, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 1, row: 2 }],
      // P
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 0, row: 2 }],
      // U
      [{ col: 0, row: 0 }, { col: 2, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 2, row: 1 }],
      // V
      [{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 1, row: 2 }, { col: 2, row: 2 }],
      // W
      [{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 2 }],
      // T-pentomino
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }],
      // Z-pentomino
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 2 }],
      // L-pentomino
      [{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 1, row: 2 }, { col: 2, row: 2 }],
      // N-pentomino
      [{ col: 1, row: 0 }, { col: 1, row: 1 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 0, row: 3 }],
      // Y-pentomino
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 3, row: 0 }, { col: 1, row: 1 }],
    ],
    6: [
      // Chiral 6-cell hexominoes fitting inside 4x4
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 1, row: 2 }, { col: 2, row: 2 }],
      [{ col: 1, row: 0 }, { col: 2, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 2 }],
      [{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 3, row: 2 }],
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 1, row: 2 }],
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 1 }, { col: 1, row: 2 }],
      [{ col: 0, row: 0 }, { col: 0, row: 1 }, { col: 0, row: 2 }, { col: 1, row: 2 }, { col: 1, row: 3 }, { col: 2, row: 3 }],
      [{ col: 1, row: 0 }, { col: 1, row: 1 }, { col: 0, row: 1 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 3, row: 2 }],
      [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 2, row: 1 }, { col: 1, row: 1 }, { col: 1, row: 2 }],
    ],
  });

export const TANGRAM_ADAPTIVE_START_LEVEL = 2;

/**
 * 7 discrete adaptive levels (0..6) stepped via 2-up/1-down (`@/sdk/adaptive`).
 */
export const TANGRAM_ADAPTIVE_LEVELS: readonly TangramAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    cols: 3,
    rows: 3,
    pieceSizes: [4],
    allowRotation: false,
    rotations: [0],
    distractorMode: 'distinct',
    requireChiral: false,
    roundTimeMs: 13000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    cols: 3,
    rows: 3,
    pieceSizes: [4, 5],
    allowRotation: false,
    rotations: [0],
    distractorMode: 'distinct',
    requireChiral: false,
    roundTimeMs: 12000,
    challengeRating: 0.30,
  },
  {
    level: 2,
    cols: 4,
    rows: 3,
    pieceSizes: [5],
    allowRotation: false,
    rotations: [0],
    distractorMode: 'distinct',
    requireChiral: false,
    roundTimeMs: 12000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    cols: 4,
    rows: 3,
    pieceSizes: [4, 5],
    allowRotation: true,
    rotations: NONZERO_ROTATIONS,
    distractorMode: 'distinct',
    requireChiral: false,
    roundTimeMs: 13000,
    challengeRating: 0.62,
  },
  {
    level: 4,
    cols: 4,
    rows: 4,
    pieceSizes: [5],
    allowRotation: true,
    rotations: NONZERO_ROTATIONS,
    distractorMode: 'distinct',
    requireChiral: false,
    roundTimeMs: 12500,
    challengeRating: 0.76,
  },
  {
    level: 5,
    cols: 4,
    rows: 4,
    pieceSizes: [6],
    allowRotation: true,
    rotations: NONZERO_ROTATIONS,
    distractorMode: 'close-mutation',
    requireChiral: false,
    roundTimeMs: 12000,
    challengeRating: 0.88,
  },
  {
    level: 6,
    cols: 4,
    rows: 4,
    pieceSizes: [6],
    allowRotation: true,
    rotations: NONZERO_ROTATIONS,
    distractorMode: 'mirror-lure',
    requireChiral: true,
    roundTimeMs: 11000,
    challengeRating: 1.0,
  },
]);

export function createTangramStaircase(
  startLevel = TANGRAM_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: TANGRAM_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getTangramAdaptiveLevel(level: number): TangramAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(TANGRAM_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return TANGRAM_ADAPTIVE_LEVELS[clamped];
}

export function stepTangramAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeTangramAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getTangramAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getTangramAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        cols: 3,
        rows: 3,
        pieceSizes: [4],
        allowRotation: false,
        rotations: [0],
        distractorMode: 'distinct',
        requireChiral: false,
        roundTimeMs: 13000,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        cols: 4,
        rows: 3,
        pieceSizes: [4, 5],
        allowRotation: true,
        rotations: NONZERO_ROTATIONS,
        distractorMode: 'distinct',
        requireChiral: false,
        roundTimeMs: 12500,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        cols: 4,
        rows: 4,
        pieceSizes: [5, 6],
        allowRotation: true,
        rotations: NONZERO_ROTATIONS,
        distractorMode: 'close-mutation',
        requireChiral: false,
        roundTimeMs: 12000,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        cols: 4,
        rows: 4,
        pieceSizes: [6],
        allowRotation: true,
        rotations: NONZERO_ROTATIONS,
        distractorMode: 'mirror-lure',
        requireChiral: true,
        roundTimeMs: 11000,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getTangramAdaptiveLevel(TANGRAM_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        cols: start.cols,
        rows: start.rows,
        pieceSizes: start.pieceSizes,
        allowRotation: start.allowRotation,
        rotations: start.rotations,
        distractorMode: start.distractorMode,
        requireChiral: start.requireChiral,
        roundTimeMs: start.roundTimeMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Seeded BFS polyomino cavity growth inside a `cols x rows` courtyard grid.
 * Always produces a 100% 4-connected polyomino of exactly `pieceSize` cells.
 */
function growConnectedCavity(
  rng: ReturnType<typeof createRng>,
  cols: number,
  rows: number,
  pieceSize: number,
): readonly PolyominoCell[] {
  const startCol = Math.floor(rng.next() * cols);
  const startRow = Math.floor(rng.next() * rows);
  const selected: PolyominoCell[] = [{ col: startCol, row: startRow }];
  const selectedKeys = new Set<string>([coordKey(startCol, startRow)]);

  while (selected.length < pieceSize) {
    const frontierMap = new Map<string, PolyominoCell>();
    for (const cell of selected) {
      for (const [dc, dr] of ORTHOGONAL_DELTAS) {
        const nc = cell.col + dc;
        const nr = cell.row + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const key = coordKey(nc, nr);
        if (!selectedKeys.has(key)) {
          frontierMap.set(key, { col: nc, row: nr });
        }
      }
    }
    const frontier = [...frontierMap.values()].sort(compareCells);
    if (frontier.length === 0) break;
    const picked = rng.pick(frontier);
    selected.push(picked);
    selectedKeys.add(coordKey(picked.col, picked.row));
  }

  selected.sort(compareCells);
  return selected;
}

function distinctRotationsFor(
  cells: readonly PolyominoCell[],
  candidateRotations: readonly PieceRotation[],
): readonly PieceRotation[] {
  const baseSerialized = serializeCells(cells);
  return candidateRotations.filter(
    (rot) => rot !== 0 && serializeCells(rotateCells(cells, rot)) !== baseSerialized,
  );
}

/**
 * Construct and mathematically verify a complete Silhouette Fit round from
 * explicit board geometry, cavity cells, answer rotation, and 3 distractor specs.
 * Used by both procedural generation and the 2-step interactive tutorial.
 */
export function buildTangramRound(options: {
  readonly index: number;
  readonly cols: number;
  readonly rows: number;
  readonly cavityCells: readonly PolyominoCell[];
  readonly rotationRequired: boolean;
  readonly answerRotation: PieceRotation;
  readonly answerSlot: OptionSlot;
  readonly distractors: readonly {
    readonly cells: readonly PolyominoCell[];
    readonly displayRotation: PieceRotation;
    readonly isMirrorLure?: boolean;
  }[];
  readonly timeLimitMs: number;
}): TangramRound {
  if (options.distractors.length !== 3) {
    throw new Error(`Expected exactly 3 distractors, received ${options.distractors.length}`);
  }

  const board = createBoardMask(options.cols, options.rows, options.cavityCells);
  const cavitySig = canonicalRotationSignature(board.cavityCells);

  const answerDisplayCells = rotateCells(board.cavityCells, options.answerRotation);
  if (!verifyExactFit(board, answerDisplayCells, options.rotationRequired)) {
    throw new Error('Answer piece failed exact bitmask fit verification');
  }

  const usedSigs = new Set<string>([cavitySig]);
  const verifiedDistractors = options.distractors.map((dist, idx) => {
    const rotatedDist = rotateCells(dist.cells, dist.displayRotation);
    const sig = canonicalRotationSignature(rotatedDist);
    if (sig === cavitySig || verifyExactFit(board, rotatedDist, true)) {
      throw new Error(`Distractor #${idx} is rotationally congruent to the cavity`);
    }
    if (usedSigs.has(sig)) {
      throw new Error(`Distractor #${idx} duplicates another option signature`);
    }
    usedSigs.add(sig);
    return {
      cells: rotatedDist,
      signature: sig,
      displayRotation: dist.displayRotation,
      isMirrorLure: Boolean(dist.isMirrorLure),
    };
  });

  const answerIdx = OPTION_SLOTS.indexOf(options.answerSlot);
  if (answerIdx < 0) {
    throw new Error(`Invalid answer slot "${options.answerSlot}"`);
  }

  const builtOptions: TangramOption[] = [];
  let distractorCursor = 0;

  for (let i = 0; i < OPTION_SLOTS.length; i += 1) {
    const slot = OPTION_SLOTS[i];
    if (i === answerIdx) {
      const bounds = measureBounds(answerDisplayCells);
      builtOptions.push({
        slot,
        cells: answerDisplayCells,
        cols: bounds.cols,
        rows: bounds.rows,
        signature: cavitySig,
        isCorrect: true,
        isMirrorLure: false,
        displayRotation: options.answerRotation,
      });
    } else {
      const dist = verifiedDistractors[distractorCursor];
      distractorCursor += 1;
      const bounds = measureBounds(dist.cells);
      builtOptions.push({
        slot,
        cells: dist.cells,
        cols: bounds.cols,
        rows: bounds.rows,
        signature: dist.signature,
        isCorrect: false,
        isMirrorLure: dist.isMirrorLure,
        displayRotation: dist.displayRotation,
      });
    }
  }

  return {
    index: options.index,
    board,
    pieceSize: board.cavityCells.length,
    rotationRequired: options.rotationRequired,
    answerRotation: options.answerRotation,
    hasMirrorLure: builtOptions.some((o) => o.isMirrorLure),
    options: builtOptions,
    expectedSlot: options.answerSlot,
    timeLimitMs: options.timeLimitMs,
  };
}

function placeShapeInBoard(
  rng: ReturnType<typeof createRng>,
  shape: readonly PolyominoCell[],
  cols: number,
  rows: number,
): readonly PolyominoCell[] | null {
  const candidates: (readonly PolyominoCell[])[] = [];
  for (const rot of ALL_ROTATIONS) {
    const oriented = rotateCells(shape, rot);
    const bounds = measureBounds(oriented);
    if (bounds.cols <= cols && bounds.rows <= rows) {
      candidates.push(oriented);
    }
  }
  if (candidates.length === 0) return null;
  const chosen = rng.pick(candidates);
  const bounds = measureBounds(chosen);
  const maxDc = cols - bounds.cols;
  const maxDr = rows - bounds.rows;
  const dc = Math.floor(rng.next() * (maxDc + 1));
  const dr = Math.floor(rng.next() * (maxDr + 1));
  return chosen.map((c) => ({ col: c.col + dc, row: c.row + dr })).sort(compareCells);
}

function selectCavityForRound(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly cols: number;
  readonly rows: number;
  readonly pieceSize: number;
  readonly allowRotation: boolean;
  readonly rotations: readonly PieceRotation[];
  readonly requireChiral: boolean;
  readonly avoidSignature: string | null;
}): readonly PolyominoCell[] {
  const { rng, cols, rows, pieceSize, allowRotation, rotations, requireChiral, avoidSignature } =
    options;

  for (let attempt = 0; attempt < 64; attempt += 1) {
    const candidate = growConnectedCavity(rng, cols, rows, pieceSize);
    if (candidate.length !== pieceSize) continue;
    if (requireChiral && !isChiralPolyomino(candidate)) continue;
    if (allowRotation && distinctRotationsFor(candidate, rotations).length === 0) continue;
    const sig = canonicalRotationSignature(candidate);
    if (avoidSignature !== null && sig === avoidSignature && attempt < 48) continue;
    return candidate;
  }

  // Deterministic fallback from curated connected polyomino catalog.
  const bank = FALLBACK_POLYOMINOES[pieceSize] ?? FALLBACK_POLYOMINOES[4];
  for (const shape of bank) {
    if (requireChiral && !isChiralPolyomino(shape)) continue;
    if (allowRotation && distinctRotationsFor(shape, rotations).length === 0) continue;
    const placed = placeShapeInBoard(rng, shape, cols, rows);
    if (placed !== null) return placed;
  }

  return growConnectedCavity(rng, cols, rows, pieceSize);
}

function generateDistractorsForRound(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly board: CourtyardBoardMask;
  readonly pieceSize: number;
  readonly allowRotation: boolean;
  readonly distractorMode: DistractorMode;
}): readonly {
  readonly cells: readonly PolyominoCell[];
  readonly displayRotation: PieceRotation;
  readonly isMirrorLure: boolean;
}[] {
  const { rng, board, pieceSize, allowRotation, distractorMode } = options;
  const cavitySig = canonicalRotationSignature(board.cavityCells);
  const cavityFreeSig = canonicalFreeSignature(board.cavityCells);

  const chosen: {
    readonly cells: readonly PolyominoCell[];
    readonly displayRotation: PieceRotation;
    readonly isMirrorLure: boolean;
  }[] = [];
  const usedSigs = new Set<string>([cavitySig]);
  const usedFreeSigs = new Set<string>([cavityFreeSig]);

  const tryAdd = (
    rawCells: readonly PolyominoCell[],
    isMirrorLure: boolean,
    preferDistinctFree: boolean,
  ): boolean => {
    if (chosen.length >= 3) return false;
    const normalized = normalizeCells(rawCells);
    if (normalized.length !== pieceSize || !isConnectedPolyomino(normalized)) return false;

    const sig = canonicalRotationSignature(normalized);
    if (usedSigs.has(sig)) return false;
    if (verifyExactFit(board, normalized, true)) return false;

    const freeSig = canonicalFreeSignature(normalized);
    if (preferDistinctFree && usedFreeSigs.has(freeSig)) return false;

    const displayRotation: PieceRotation = rng.pick(ALL_ROTATIONS);

    usedSigs.add(sig);
    usedFreeSigs.add(freeSig);
    chosen.push({
      cells: normalized,
      displayRotation,
      isMirrorLure,
    });
    return true;
  };

  // 1. Mirror-lure tier (Level 6 / Expert): include the exact mirror reflection first!
  if (distractorMode === 'mirror-lure' && isChiralPolyomino(board.cavityCells)) {
    tryAdd(mirrorCells(board.cavityCells), true, false);
  }

  // 2. Close 1-cell mutations (Level 5, Level 6, Hard, Expert).
  if (distractorMode === 'close-mutation' || distractorMode === 'mirror-lure') {
    const cavityMutations = [...generateOneCellMutations(board.cavityCells)];
    const mirrorMutations =
      distractorMode === 'mirror-lure' && isChiralPolyomino(board.cavityCells)
        ? [...generateOneCellMutations(mirrorCells(board.cavityCells))]
        : [];
    const combined = [...cavityMutations, ...mirrorMutations];
    const shuffled = rng.shuffle(combined);

    // Prefer compact mutations fitting in 4x4 so cards remain crisp and comparable.
    for (const mut of shuffled) {
      const b = measureBounds(mut);
      if (b.cols <= 4 && b.rows <= 4) {
        tryAdd(mut, false, false);
      }
      if (chosen.length >= 3) break;
    }
    for (const mut of shuffled) {
      tryAdd(mut, false, false);
      if (chosen.length >= 3) break;
    }
  }

  // 3. Distinct organic shapes via seeded BFS & curated bank.
  const preferDistinctFree = distractorMode === 'distinct' && !allowRotation;
  for (let attempt = 0; attempt < 48 && chosen.length < 3; attempt += 1) {
    const sample = growConnectedCavity(
      rng,
      Math.max(board.cols, 3),
      Math.max(board.rows, 3),
      pieceSize,
    );
    tryAdd(sample, false, preferDistinctFree && attempt < 24);
  }

  // 4. Deterministic curated bank + 1-cell mutation fallback (guarantees 3 distractors always).
  const bank = rng.shuffle([...(FALLBACK_POLYOMINOES[pieceSize] ?? FALLBACK_POLYOMINOES[4])]);
  for (const shape of bank) {
    if (chosen.length >= 3) break;
    tryAdd(shape, false, preferDistinctFree);
  }
  for (const shape of bank) {
    if (chosen.length >= 3) break;
    tryAdd(shape, false, false);
  }
  if (chosen.length < 3) {
    for (const mut of generateOneCellMutations(board.cavityCells)) {
      if (chosen.length >= 3) break;
      tryAdd(mut, false, false);
    }
  }

  return chosen;
}

function generateRoundFromParams(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly roundIndex: number;
  readonly cols: number;
  readonly rows: number;
  readonly pieceSizes: readonly number[];
  readonly allowRotation: boolean;
  readonly rotations: readonly PieceRotation[];
  readonly distractorMode: DistractorMode;
  readonly requireChiral: boolean;
  readonly timeLimitMs: number;
  readonly previousRounds: readonly TangramRound[];
}): TangramRound {
  const {
    rng,
    roundIndex,
    cols,
    rows,
    pieceSizes,
    allowRotation,
    rotations,
    distractorMode,
    requireChiral,
    timeLimitMs,
    previousRounds,
  } = options;

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;
  const prevCavitySig = prev ? canonicalRotationSignature(prev.board.cavityCells) : null;
  const avoidSlot =
    prev !== null && prev2 !== null && prev.expectedSlot === prev2.expectedSlot
      ? prev.expectedSlot
      : null;

  const pieceSize = rng.pick(pieceSizes);
  const cavityCells = selectCavityForRound({
    rng,
    cols,
    rows,
    pieceSize,
    allowRotation,
    rotations,
    requireChiral,
    avoidSignature: prevCavitySig,
  });

  const board = createBoardMask(cols, rows, cavityCells);

  let answerRotation: PieceRotation = 0;
  if (allowRotation) {
    const validNonZero = distinctRotationsFor(cavityCells, rotations);
    answerRotation =
      validNonZero.length > 0 ? rng.pick(validNonZero) : rng.pick(NONZERO_ROTATIONS);
  }

  const distractors = generateDistractorsForRound({
    rng,
    board,
    pieceSize,
    allowRotation,
    distractorMode,
  });

  const slotPool =
    avoidSlot !== null ? OPTION_SLOTS.filter((s) => s !== avoidSlot) : OPTION_SLOTS;
  const answerSlot = rng.pick(slotPool);

  return buildTangramRound({
    index: roundIndex,
    cols,
    rows,
    cavityCells,
    rotationRequired: allowRotation,
    answerRotation,
    answerSlot,
    distractors,
    timeLimitMs,
  });
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveTangramRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly TangramRound[],
): TangramRound {
  const stepCfg = getTangramAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  return generateRoundFromParams({
    rng,
    roundIndex,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    pieceSizes: stepCfg.pieceSizes,
    allowRotation: stepCfg.allowRotation,
    rotations: stepCfg.rotations,
    distractorMode: stepCfg.distractorMode,
    requireChiral: stepCfg.requireChiral,
    timeLimitMs: stepCfg.roundTimeMs,
    previousRounds,
  });
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session.
 */
export function generateTangramSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly TangramRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: TangramRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(8500, Math.round(config.roundTimeMs * paceScale));

    const round = generateRoundFromParams({
      rng,
      roundIndex: i,
      cols: config.cols,
      rows: config.rows,
      pieceSizes: config.pieceSizes,
      allowRotation: config.allowRotation,
      rotations: config.rotations,
      distractorMode: config.distractorMode,
      requireChiral: config.requireChiral,
      timeLimitMs,
      previousRounds: rounds,
    });
    rounds.push(round);
  }

  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenSlot: OptionSlot | null;
  readonly expectedSlot: OptionSlot;
  readonly answerRotation: PieceRotation;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface SilhouetteFitStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly rotatedCorrect: number;
  readonly rotatedTotal: number;
  readonly mirrorLureCorrect: number;
  readonly mirrorLureTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type SilhouetteFitPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface SilhouetteFitState {
  readonly phase: SilhouetteFitPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly TangramRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: SilhouetteFitStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type SilhouetteFitAction =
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
  | { readonly type: 'answer'; readonly slot: OptionSlot; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): SilhouetteFitStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    rotatedCorrect: 0,
    rotatedTotal: 0,
    mirrorLureCorrect: 0,
    mirrorLureTotal: 0,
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
  round: TangramRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 120;
  const speedBonus = Math.round(remainingRatio * 70);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const sizeBonus = Math.max(0, round.pieceSize - 4) * 15;
  const rotationBonus = round.rotationRequired ? 25 : 0;
  const mirrorBonus = round.hasMirrorLure ? 25 : 0;
  return base + speedBonus + streakBonus + sizeBonus + rotationBonus + mirrorBonus;
}

export interface SilhouetteFitSummary {
  readonly accuracy: number;
  readonly meanReactionMs: number | null;
  readonly rotatedAccuracy: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: SilhouetteFitStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): SilhouetteFitSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const rotatedAccuracy =
    stats.rotatedTotal > 0 ? stats.rotatedCorrect / stats.rotatedTotal : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanReactionMs,
      rotatedAccuracy,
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
    rotatedAccuracy,
    normalizedResult,
  };
}

export function createInitialSilhouetteFitState(): SilhouetteFitState {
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
    staircase: createTangramStaircase(),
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
  stats: SilhouetteFitStats,
  round: TangramRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): SilhouetteFitStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    rotatedCorrect: stats.rotatedCorrect + (round.rotationRequired && correct ? 1 : 0),
    rotatedTotal: stats.rotatedTotal + (round.rotationRequired ? 1 : 0),
    mirrorLureCorrect: stats.mirrorLureCorrect + (round.hasMirrorLure && correct ? 1 : 0),
    mirrorLureTotal: stats.mirrorLureTotal + (round.hasMirrorLure ? 1 : 0),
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
  const stepCfg = getTangramAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    pieceSizes: stepCfg.pieceSizes,
    allowRotation: stepCfg.allowRotation,
    rotations: stepCfg.rotations,
    distractorMode: stepCfg.distractorMode,
    requireChiral: stepCfg.requireChiral,
    roundTimeMs: stepCfg.roundTimeMs,
    challengeRating: computeTangramAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function silhouetteFitReducer(
  state: SilhouetteFitState,
  action: SilhouetteFitAction,
): SilhouetteFitState {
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
      const initialStaircase = createTangramStaircase();
      let config: DifficultyConfig;
      let rounds: readonly TangramRound[];
      if (isAdaptive) {
        const startStep = getTangramAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          cols: startStep.cols,
          rows: startStep.rows,
          pieceSizes: startStep.pieceSizes,
          allowRotation: startStep.allowRotation,
          rotations: startStep.rotations,
          distractorMode: startStep.distractorMode,
          requireChiral: startStep.requireChiral,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveTangramRound(action.seed, 0, initialStaircase.level, [])];
      } else {
        const generated = generateTangramSession(action.seed, state.difficulty);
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
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }

      const reactionMs = Math.max(120, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.slot === round.expectedSlot;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepTangramAdaptiveStaircase(state.staircase, isCorrect)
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
        stats: recordRoundOutcome(state.stats, round, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenSlot: action.slot,
          expectedSlot: round.expectedSlot,
          answerRotation: round.answerRotation,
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
          ? stepTangramAdaptiveStaircase(state.staircase, false)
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
          chosenSlot: null,
          expectedSlot: round.expectedSlot,
          answerRotation: round.answerRotation,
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
        const nextAdaptiveRound = generateAdaptiveTangramRound(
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
      const syntheticStats: SilhouetteFitStats = {
        ...createEmptyStats(),
        score: isWin ? total * 195 : correct * 120,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        rotatedCorrect: Math.floor(correct / 2),
        rotatedTotal: Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [2100, 2350, 2500] : [6400, 7100],
      };

      const forcedLevel = isWin ? TANGRAM_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive' ? createTangramStaircase(forcedLevel) : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getTangramAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                cols: stepCfg.cols,
                rows: stepCfg.rows,
                pieceSizes: stepCfg.pieceSizes,
                allowRotation: stepCfg.allowRotation,
                rotations: stepCfg.rotations,
                distractorMode: stepCfg.distractorMode,
                requireChiral: stepCfg.requireChiral,
                roundTimeMs: stepCfg.roundTimeMs,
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
      return assertExhaustive(action, `${GAME_ID}:silhouetteFitReducer`);
  }
}
