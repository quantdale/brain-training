/**
 * Raven Tiles — deterministic 3×3 Raven's Progressive Geometric Matrix engine.
 *
 * Generates zero-ambiguity 3×3 Astrolabe geometric matrices across a 7-level
 * 2-up / 1-down adaptive staircase (`@/sdk/adaptive`), spanning single-rule
 * progressions, orthogonal Graeco-Latin dual/triple rules, directional +90°
 * rotations, and 2×2 mini-dot XOR overlays (`col0 XOR col1 = col2`) with
 * guaranteed overlap cancellation.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

type MatrixRng = ReturnType<typeof createRng>;

export const GAME_ID = 'logic-matrix-pattern';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type GeometricShape = 'circle' | 'square' | 'triangle' | 'diamond';
export type DirectionalShape = 'arrow' | 'chevron' | 'wedge';
export type TileShape = GeometricShape | DirectionalShape;
export type TileFill = 'solid' | 'striped' | 'hollow';
export type TileTone = 'teal' | 'amber' | 'rose';
export type TileCount = 1 | 2 | 3;
export type TileRotation = 0 | 90 | 180 | 270;

/**
 * Four-bit mask for the 2×2 mini-dot XOR overlay grid:
 * `[topLeft, topRight, bottomLeft, bottomRight]`.
 */
export type XorDotMask = readonly [boolean, boolean, boolean, boolean];

export interface MatrixTile {
  readonly kind: 'glyph' | 'xor';
  readonly shape: TileShape;
  readonly fill: TileFill;
  readonly tone: TileTone;
  readonly count: TileCount;
  readonly rotation: TileRotation;
  /** Active 2×2 mini-dot mask when `kind === 'xor'`, otherwise `null`. */
  readonly xorMask: XorDotMask | null;
}

export type MatrixRuleFamily =
  | 'single-count'
  | 'single-fill'
  | 'single-latin-shape'
  | 'single-rotation'
  | 'dual-shape-fill'
  | 'dual-latin-shape-fill'
  | 'dual-shape-count'
  | 'dual-shape-rotation'
  | 'triple-shape-fill-count'
  | 'triple-dir-fill-rotation'
  | 'xor-overlay'
  | 'xor-triple';

export const GEOMETRIC_SHAPES: readonly GeometricShape[] = [
  'circle',
  'square',
  'triangle',
  'diamond',
] as const;

export const DIRECTIONAL_SHAPES: readonly DirectionalShape[] = [
  'arrow',
  'chevron',
  'wedge',
] as const;

export const TILE_FILLS: readonly TileFill[] = ['solid', 'striped', 'hollow'] as const;
export const TILE_TONES: readonly TileTone[] = ['teal', 'amber', 'rose'] as const;
export const TILE_COUNTS: readonly TileCount[] = [1, 2, 3] as const;
export const TILE_ROTATIONS: readonly TileRotation[] = [0, 90, 180, 270] as const;

/** Colorblind-safe redundant pairing: each fill texture maps deterministically to a tone. */
export const FILL_TO_TONE: Readonly<Record<TileFill, TileTone>> = {
  solid: 'teal',
  striped: 'amber',
  hollow: 'rose',
};

export const SHAPE_LABELS: Readonly<Record<TileShape, string>> = {
  circle: 'Circle',
  square: 'Square',
  triangle: 'Triangle',
  diamond: 'Diamond',
  arrow: 'Arrow',
  chevron: 'Chevron',
  wedge: 'Wedge',
};

export const FILL_LABELS: Readonly<Record<TileFill, string>> = {
  solid: 'Solid',
  striped: 'Striped',
  hollow: 'Hollow',
};

export function isDirectionalShape(shape: TileShape): shape is DirectionalShape {
  return shape === 'arrow' || shape === 'chevron' || shape === 'wedge';
}

export function formatXorMask(mask: XorDotMask): string {
  return mask.map((bit) => (bit ? '1' : '0')).join('');
}

/**
 * Canonical, collision-free string signature for a matrix tile covering every
 * visual attribute so uniqueness of candidate options is strictly verifiable.
 */
export function tileSignature(tile: MatrixTile): string {
  if (tile.kind === 'xor') {
    const bits = tile.xorMask ? formatXorMask(tile.xorMask) : '0000';
    return `xor:${tile.shape}:${tile.fill}:${tile.tone}:${bits}`;
  }
  const effectiveRotation = isDirectionalShape(tile.shape) ? tile.rotation : 0;
  return `glyph:${tile.shape}:${tile.fill}:${tile.tone}:${tile.count}:${effectiveRotation}`;
}

/**
 * Color-independent structural signature (omits `tone`) used internally to ensure
 * no two candidate tiles ever differ solely by hue.
 */
export function structuralTileSignature(tile: MatrixTile): string {
  if (tile.kind === 'xor') {
    const bits = tile.xorMask ? formatXorMask(tile.xorMask) : '0000';
    return `xor:${tile.shape}:${tile.fill}:${bits}`;
  }
  const effectiveRotation = isDirectionalShape(tile.shape) ? tile.rotation : 0;
  return `glyph:${tile.shape}:${tile.fill}:${tile.count}:${effectiveRotation}`;
}

export function xorMasks(a: XorDotMask, b: XorDotMask): XorDotMask {
  return [a[0] !== b[0], a[1] !== b[1], a[2] !== b[2], a[3] !== b[3]];
}

export function orMasks(a: XorDotMask, b: XorDotMask): XorDotMask {
  return [a[0] || b[0], a[1] || b[1], a[2] || b[2], a[3] || b[3]];
}

export function maskOverlapCount(a: XorDotMask, b: XorDotMask): number {
  let count = 0;
  for (let i = 0; i < 4; i += 1) {
    if (a[i] && b[i]) count += 1;
  }
  return count;
}

export function maskBitCount(mask: XorDotMask): number {
  let count = 0;
  for (let i = 0; i < 4; i += 1) {
    if (mask[i]) count += 1;
  }
  return count;
}

export interface MatrixRound {
  readonly index: number;
  readonly tierLevel: number;
  readonly ruleFamily: MatrixRuleFamily;
  readonly ruleCount: 1 | 2 | 3;
  readonly isXor: boolean;
  /** Full 3×3 matrix (`grid[row][col]`); cell `(2, 2)` is the hidden solution. */
  readonly grid: readonly [
    readonly [MatrixTile, MatrixTile, MatrixTile],
    readonly [MatrixTile, MatrixTile, MatrixTile],
    readonly [MatrixTile, MatrixTile, MatrixTile],
  ];
  readonly solution: MatrixTile;
  readonly options: readonly [MatrixTile, MatrixTile, MatrixTile, MatrixTile];
  readonly expectedIndex: number;
  readonly expectedSignature: string;
  readonly ruleExplanation: string;
  readonly timeLimitMs: number;
}

export interface MatrixAdaptiveLevelConfig {
  readonly level: number;
  readonly ruleCount: 1 | 2 | 3;
  readonly allowsXor: boolean;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const MATRIX_ADAPTIVE_START_LEVEL = 2;

export const MATRIX_STAIRCASE_CONFIG: StaircaseConfig = {
  rule: '2-up-1-down',
  maxTier: 6,
};

/**
 * 7-step 2-up / 1-down adaptive staircase for Raven Tiles.
 * Progresses from single-rule shape/count progressions through Latin-square
 * dual rules, triple-attribute combinations, and 2×2 mini-dot XOR overlays.
 */
export const MATRIX_ADAPTIVE_LEVELS: readonly MatrixAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    ruleCount: 1,
    allowsXor: false,
    roundTimeMs: 15000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    ruleCount: 1,
    allowsXor: false,
    roundTimeMs: 14000,
    challengeRating: 0.30,
  },
  {
    level: 2,
    ruleCount: 2,
    allowsXor: false,
    roundTimeMs: 14000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    ruleCount: 2,
    allowsXor: false,
    roundTimeMs: 13500,
    challengeRating: 0.62,
  },
  {
    level: 4,
    ruleCount: 3,
    allowsXor: false,
    roundTimeMs: 14000,
    challengeRating: 0.76,
  },
  {
    level: 5,
    ruleCount: 3,
    allowsXor: true,
    roundTimeMs: 13500,
    challengeRating: 0.88,
  },
  {
    level: 6,
    ruleCount: 3,
    allowsXor: true,
    roundTimeMs: 12500,
    challengeRating: 1.0,
  },
]);

export function getMatrixAdaptiveLevel(level: number): MatrixAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(MATRIX_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return MATRIX_ADAPTIVE_LEVELS[clamped];
}

export function createInitialMatrixStaircase(
  startLevel = MATRIX_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, MATRIX_STAIRCASE_CONFIG);
}

export function stepMatrixStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeMatrixAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getMatrixAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getMatrixAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tierSchedule: readonly number[];
  readonly challengeRating: number;
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundTimeMs: 15000,
        tierSchedule: [0, 0, 0, 1, 1, 1, 2, 2],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundTimeMs: 14000,
        tierSchedule: [0, 1, 1, 2, 2, 2, 3, 3, 4, 4],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundTimeMs: 13500,
        tierSchedule: [2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundTimeMs: 13000,
        tierSchedule: [3, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 6],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 10,
        roundTimeMs: getMatrixAdaptiveLevel(MATRIX_ADAPTIVE_START_LEVEL).roundTimeMs,
        tierSchedule: [MATRIX_ADAPTIVE_START_LEVEL],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

function makeGlyphTile(
  shape: TileShape,
  fill: TileFill,
  tone: TileTone,
  count: TileCount,
  rotation: TileRotation = 0,
): MatrixTile {
  return {
    kind: 'glyph',
    shape,
    fill,
    tone,
    count,
    rotation: isDirectionalShape(shape) ? rotation : 0,
    xorMask: null,
  };
}

function makeXorTile(
  shape: GeometricShape,
  fill: TileFill,
  tone: TileTone,
  xorMask: XorDotMask,
): MatrixTile {
  return {
    kind: 'xor',
    shape,
    fill,
    tone,
    count: 1,
    rotation: 0,
    xorMask,
  };
}

function intToXorMask(bits: number): XorDotMask {
  return [
    (bits & 8) !== 0,
    (bits & 4) !== 0,
    (bits & 2) !== 0,
    (bits & 1) !== 0,
  ];
}

/**
 * All ordered `(a, b)` 4-bit mask pairs where:
 *  - `a` and `b` each have 2 or 3 active dots,
 *  - `a & b` has at least 1 overlapping dot (so XOR visibly cancels overlaps and
 *    is never ambiguous with OR/union),
 *  - `a ^ b` has 1 to 3 active dots (never empty or identical to `a` or `b`).
 */
const VALID_XOR_PAIRS: readonly (readonly [XorDotMask, XorDotMask, XorDotMask])[] = (() => {
  const pairs: (readonly [XorDotMask, XorDotMask, XorDotMask])[] = [];
  for (let a = 1; a <= 14; a += 1) {
    const ma = intToXorMask(a);
    const ca = maskBitCount(ma);
    if (ca < 2 || ca > 3) continue;
    for (let b = 1; b <= 14; b += 1) {
      if (a === b) continue;
      const mb = intToXorMask(b);
      const cb = maskBitCount(mb);
      if (cb < 2 || cb > 3) continue;
      if (maskOverlapCount(ma, mb) < 1) continue;
      const mc = xorMasks(ma, mb);
      const cc = maskBitCount(mc);
      if (cc < 1 || cc > 3) continue;
      pairs.push([ma, mb, mc]);
    }
  }
  return pairs;
})();

function flipXorBit(mask: XorDotMask, index: number): XorDotMask {
  const next: [boolean, boolean, boolean, boolean] = [
    mask[0],
    mask[1],
    mask[2],
    mask[3],
  ];
  next[index] = !next[index];
  return next;
}

function buildGridFromFn(
  fn: (row: 0 | 1 | 2, col: 0 | 1 | 2) => MatrixTile,
): MatrixRound['grid'] {
  return [
    [fn(0, 0), fn(0, 1), fn(0, 2)],
    [fn(1, 0), fn(1, 1), fn(1, 2)],
    [fn(2, 0), fn(2, 1), fn(2, 2)],
  ];
}

interface CandidateDistractorContext {
  readonly solution: MatrixTile;
  readonly activeShapes: readonly TileShape[];
  readonly activeFills: readonly TileFill[];
  readonly fillToTone: (fill: TileFill, shape: TileShape) => TileTone;
  readonly strictOneAttrOff: boolean;
  readonly orTrapMask?: XorDotMask;
}

/**
 * Build 3 strictly distinct, colorblind-safe distractor tiles that violate
 * 1 (or 2 at lower tiers) active visual attributes of the unique solution.
 */
function buildCandidateOptions(
  rng: MatrixRng,
  ctx: CandidateDistractorContext,
): {
  readonly options: readonly [MatrixTile, MatrixTile, MatrixTile, MatrixTile];
  readonly expectedIndex: number;
} {
  const { solution, activeShapes, activeFills, fillToTone, strictOneAttrOff, orTrapMask } =
    ctx;
  const usedSig = new Set<string>([tileSignature(solution)]);
  const usedStruct = new Set<string>([structuralTileSignature(solution)]);
  const distractors: MatrixTile[] = [];

  const tryAdd = (candidate: MatrixTile): boolean => {
    if (distractors.length >= 3) return false;
    if (candidate.kind === 'xor' && (!candidate.xorMask || maskBitCount(candidate.xorMask) === 0)) {
      return false;
    }
    const sig = tileSignature(candidate);
    const structSig = structuralTileSignature(candidate);
    if (usedSig.has(sig) || usedStruct.has(structSig)) return false;
    usedSig.add(sig);
    usedStruct.add(structSig);
    distractors.push(candidate);
    return true;
  };

  const otherShapes = rng.shuffle(activeShapes.filter((s) => s !== solution.shape));
  const otherFills = rng.shuffle(activeFills.filter((f) => f !== solution.fill));
  const otherCounts = rng.shuffle(TILE_COUNTS.filter((c) => c !== solution.count));
  const otherRotations = rng.shuffle(
    TILE_ROTATIONS.filter((r) => r !== solution.rotation),
  );

  const primaryPool: MatrixTile[] = [];
  const secondaryPool: MatrixTile[] = [];

  if (solution.kind === 'xor' && solution.xorMask) {
    // 1) OR-trap (union instead of XOR) — directly catches forgetting cancellation.
    if (orTrapMask) {
      primaryPool.push(
        makeXorTile(
          solution.shape as GeometricShape,
          solution.fill,
          solution.tone,
          orTrapMask,
        ),
      );
    }
    // 2) Single-bit flipped XOR masks (1-attribute-off).
    const bitOrder = rng.shuffle([0, 1, 2, 3]);
    for (const bitIdx of bitOrder) {
      const flipped = flipXorBit(solution.xorMask, bitIdx);
      if (maskBitCount(flipped) >= 1) {
        primaryPool.push(
          makeXorTile(
            solution.shape as GeometricShape,
            solution.fill,
            solution.tone,
            flipped,
          ),
        );
      }
    }
    // 3) Wrong shape with exact XOR mask.
    if (otherShapes.length > 0) {
      const wrongShape = otherShapes[0] as GeometricShape;
      primaryPool.push(
        makeXorTile(
          wrongShape,
          solution.fill,
          fillToTone(solution.fill, wrongShape),
          solution.xorMask,
        ),
      );
    }
    // 4) Wrong fill (+ paired tone) with exact XOR mask.
    if (otherFills.length > 0) {
      const wrongFill = otherFills[0];
      primaryPool.push(
        makeXorTile(
          solution.shape as GeometricShape,
          wrongFill,
          fillToTone(wrongFill, solution.shape),
          solution.xorMask,
        ),
      );
    }
    // Secondary 2-attribute-off distractors as fallback.
    if (otherShapes.length > 0 && otherFills.length > 0) {
      const wrongShape = otherShapes[0] as GeometricShape;
      const wrongFill = otherFills[0];
      secondaryPool.push(
        makeXorTile(
          wrongShape,
          wrongFill,
          fillToTone(wrongFill, wrongShape),
          solution.xorMask,
        ),
      );
    }
  } else {
    // Glyph tile distractors:
    // 1-attribute-off mutations
    for (const s of otherShapes) {
      primaryPool.push(
        makeGlyphTile(
          s,
          solution.fill,
          fillToTone(solution.fill, s),
          solution.count,
          solution.rotation,
        ),
      );
    }
    for (const f of otherFills) {
      primaryPool.push(
        makeGlyphTile(
          solution.shape,
          f,
          fillToTone(f, solution.shape),
          solution.count,
          solution.rotation,
        ),
      );
    }
    for (const c of otherCounts) {
      primaryPool.push(
        makeGlyphTile(
          solution.shape,
          solution.fill,
          solution.tone,
          c,
          solution.rotation,
        ),
      );
    }
    if (isDirectionalShape(solution.shape)) {
      for (const r of otherRotations) {
        primaryPool.push(
          makeGlyphTile(solution.shape, solution.fill, solution.tone, solution.count, r),
        );
      }
    }

    // 2-attribute-off mutations (used on lower/mid tiers or as guaranteed fallback)
    if (otherShapes.length > 0 && otherFills.length > 0) {
      secondaryPool.push(
        makeGlyphTile(
          otherShapes[0],
          otherFills[0],
          fillToTone(otherFills[0], otherShapes[0]),
          solution.count,
          solution.rotation,
        ),
      );
    }
    if (otherShapes.length > 0 && otherCounts.length > 0) {
      secondaryPool.push(
        makeGlyphTile(
          otherShapes[0],
          solution.fill,
          fillToTone(solution.fill, otherShapes[0]),
          otherCounts[0],
          solution.rotation,
        ),
      );
    }
    if (otherFills.length > 0 && otherCounts.length > 0) {
      secondaryPool.push(
        makeGlyphTile(
          solution.shape,
          otherFills[0],
          fillToTone(otherFills[0], solution.shape),
          otherCounts[0],
          solution.rotation,
        ),
      );
    }
    if (isDirectionalShape(solution.shape) && otherShapes.length > 0 && otherRotations.length > 0) {
      secondaryPool.push(
        makeGlyphTile(
          otherShapes[0],
          solution.fill,
          fillToTone(solution.fill, otherShapes[0]),
          solution.count,
          otherRotations[0],
        ),
      );
    }
  }

  // Shuffle pools so distractor slots are unbiased while honoring 1-attr-off priority.
  const orderedCandidates = strictOneAttrOff
    ? [...rng.shuffle(primaryPool), ...rng.shuffle(secondaryPool)]
    : [
        ...rng.shuffle(primaryPool).slice(0, 2),
        ...rng.shuffle(secondaryPool).slice(0, 1),
        ...rng.shuffle(primaryPool),
        ...rng.shuffle(secondaryPool),
      ];

  for (const candidate of orderedCandidates) {
    tryAdd(candidate);
    if (distractors.length >= 3) break;
  }

  // Deterministic exhaustive fallback across all shapes/fills/counts so we
  // can never emit fewer than 4 strictly distinct tiles.
  if (distractors.length < 3) {
    for (const s of GEOMETRIC_SHAPES) {
      for (const f of TILE_FILLS) {
        for (const c of TILE_COUNTS) {
          if (solution.kind === 'xor' && solution.xorMask) {
            tryAdd(makeXorTile(s, f, FILL_TO_TONE[f], solution.xorMask));
          } else {
            tryAdd(makeGlyphTile(s, f, FILL_TO_TONE[f], c, 0));
          }
          if (distractors.length >= 3) break;
        }
        if (distractors.length >= 3) break;
      }
      if (distractors.length >= 3) break;
    }
  }

  if (distractors.length !== 3) {
    throw new Error(`${GAME_ID}: failed to assemble 3 distinct distractor tiles`);
  }

  const shuffled = rng.shuffle([solution, distractors[0], distractors[1], distractors[2]]);
  const solSig = tileSignature(solution);
  const expectedIndex = shuffled.findIndex((tile) => tileSignature(tile) === solSig);

  return {
    options: [shuffled[0], shuffled[1], shuffled[2], shuffled[3]],
    expectedIndex,
  };
}

/**
 * Generate a single deterministic, zero-ambiguity Raven Tiles matrix round
 * at the requested tier level (0..6).
 */
export function generateMatrixRound(
  seed: string,
  roundIndex: number,
  tierLevel: number,
  namespace: string = 'fixed',
): MatrixRound {
  const stepCfg = getMatrixAdaptiveLevel(tierLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${namespace}::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const geoShapes = rng.shuffle(GEOMETRIC_SHAPES).slice(0, 3);
  const dirShapes = rng.shuffle(DIRECTIONAL_SHAPES);
  const fills = rng.shuffle(TILE_FILLS);
  const shapeToneMap = new Map<TileShape, TileTone>([
    [geoShapes[0], 'teal'],
    [geoShapes[1], 'amber'],
    [geoShapes[2], 'rose'],
    [dirShapes[0], 'teal'],
    [dirShapes[1], 'amber'],
    [dirShapes[2], 'rose'],
  ]);
  const toneByFill = (fill: TileFill): TileTone => FILL_TO_TONE[fill];
  const toneByShape = (_fill: TileFill, shape: TileShape): TileTone =>
    shapeToneMap.get(shape) ?? 'teal';

  let ruleFamily: MatrixRuleFamily;
  let ruleCount: 1 | 2 | 3 = stepCfg.ruleCount;
  let isXor = false;
  let grid: MatrixRound['grid'];
  let ruleExplanation: string;
  let activeShapes: readonly TileShape[] = geoShapes;
  let activeFills: readonly TileFill[] = fills;
  let fillToTone: (fill: TileFill, shape: TileShape) => TileTone = (fill) => toneByFill(fill);
  let orTrapMask: XorDotMask | undefined;

  switch (stepCfg.level) {
    case 0: {
      // Single simple rule: row-constant shape + 1→2→3 count OR row-constant shape + cycling fill
      const variant = rng.nextInt(3);
      if (variant === 0) {
        const fixedFill = fills[0];
        ruleFamily = 'single-count';
        ruleCount = 1;
        activeFills = [fixedFill];
        fillToTone = toneByShape;
        grid = buildGridFromFn((r, c) =>
          makeGlyphTile(
            geoShapes[r],
            fixedFill,
            toneByShape(fixedFill, geoShapes[r]),
            (c + 1) as TileCount,
          ),
        );
        ruleExplanation =
          'Each row keeps its shape while the count steps 1 → 2 → 3 across columns.';
      } else if (variant === 1) {
        ruleFamily = 'single-fill';
        ruleCount = 1;
        grid = buildGridFromFn((r, c) =>
          makeGlyphTile(geoShapes[r], fills[c], toneByFill(fills[c]), 1),
        );
        ruleExplanation = `Each row keeps its shape while fill cycles ${FILL_LABELS[fills[0]]} → ${FILL_LABELS[fills[1]]} → ${FILL_LABELS[fills[2]]} across columns.`;
      } else {
        const fixedFill = fills[0];
        ruleFamily = 'single-count';
        ruleCount = 1;
        activeFills = [fixedFill];
        fillToTone = toneByShape;
        grid = buildGridFromFn((r, c) =>
          makeGlyphTile(
            geoShapes[c],
            fixedFill,
            toneByShape(fixedFill, geoShapes[c]),
            (r + 1) as TileCount,
          ),
        );
        ruleExplanation =
          'Each column keeps its shape while the count steps 1 → 2 → 3 down rows.';
      }
      break;
    }

    case 1: {
      // Single Latin-square shape rule OR +90° directional rotation rule
      const useRotation = rng.next() < 0.5;
      if (useRotation) {
        const shape = dirShapes[0];
        const fixedFill = fills[0];
        const baseRot = rng.pick(TILE_ROTATIONS);
        ruleFamily = 'single-rotation';
        ruleCount = 1;
        activeShapes = [shape];
        activeFills = [fixedFill];
        grid = buildGridFromFn((r, c) => {
          const rot = (((baseRot + (r + c) * 90) % 360) as TileRotation);
          return makeGlyphTile(shape, fixedFill, toneByFill(fixedFill), 1, rot);
        });
        ruleExplanation = `The ${SHAPE_LABELS[shape]} turns +90° clockwise across every row and down every column.`;
      } else {
        const fixedFill = fills[0];
        const dir = rng.next() < 0.5 ? 1 : 2;
        ruleFamily = 'single-latin-shape';
        ruleCount = 1;
        activeFills = [fixedFill];
        fillToTone = toneByShape;
        grid = buildGridFromFn((r, c) => {
          const shape = geoShapes[(r + dir * c) % 3];
          return makeGlyphTile(shape, fixedFill, toneByShape(fixedFill, shape), 1);
        });
        ruleExplanation = `Every row and column uses ${SHAPE_LABELS[geoShapes[0]]}, ${SHAPE_LABELS[geoShapes[1]]}, and ${SHAPE_LABELS[geoShapes[2]]} once.`;
      }
      break;
    }

    case 2: {
      // Dual rules: Latin-square shape + cycling fill (col or orthogonal Latin fill)
      const orthogonalFill = rng.next() < 0.5;
      if (orthogonalFill) {
        ruleFamily = 'dual-latin-shape-fill';
        ruleCount = 2;
        grid = buildGridFromFn((r, c) => {
          const shape = geoShapes[(r + c) % 3];
          const fill = fills[(r + 2 * c) % 3];
          return makeGlyphTile(shape, fill, toneByFill(fill), 1);
        });
        ruleExplanation = `Every row and column uses all three shapes and all three fills (${FILL_LABELS[fills[0]]}, ${FILL_LABELS[fills[1]]}, ${FILL_LABELS[fills[2]]}) once.`;
      } else {
        const dir = rng.next() < 0.5 ? 1 : 2;
        ruleFamily = 'dual-shape-fill';
        ruleCount = 2;
        grid = buildGridFromFn((r, c) => {
          const shape = geoShapes[(r + dir * c) % 3];
          const fill = fills[c];
          return makeGlyphTile(shape, fill, toneByFill(fill), 1);
        });
        ruleExplanation = `Each row and column uses all three shapes once while fill cycles ${FILL_LABELS[fills[0]]} → ${FILL_LABELS[fills[1]]} → ${FILL_LABELS[fills[2]]} across columns.`;
      }
      break;
    }

    case 3: {
      // Dual rules: Latin shape + count progression OR Latin directional shape + +90° rotation
      const useRotation = rng.next() < 0.5;
      if (useRotation) {
        const fixedFill = fills[0];
        const baseRot = rng.pick(TILE_ROTATIONS);
        ruleFamily = 'dual-shape-rotation';
        ruleCount = 2;
        activeShapes = dirShapes;
        activeFills = [fixedFill];
        fillToTone = toneByShape;
        grid = buildGridFromFn((r, c) => {
          const shape = dirShapes[(r + c) % 3];
          const rot = (((baseRot + (r + c) * 90) % 360) as TileRotation);
          return makeGlyphTile(
            shape,
            fixedFill,
            toneByShape(fixedFill, shape),
            1,
            rot,
          );
        });
        ruleExplanation =
          'Every row and column uses Arrow, Chevron, and Wedge once while turning +90° clockwise across rows and columns.';
      } else {
        const fixedFill = fills[0];
        const countByCol = rng.next() < 0.6;
        ruleFamily = 'dual-shape-count';
        ruleCount = 2;
        activeFills = [fixedFill];
        fillToTone = toneByShape;
        grid = buildGridFromFn((r, c) => {
          const shape = geoShapes[(r + c) % 3];
          const count = ((countByCol ? c : r) + 1) as TileCount;
          return makeGlyphTile(shape, fixedFill, toneByShape(fixedFill, shape), count);
        });
        ruleExplanation = countByCol
          ? 'Every row and column uses all three shapes once, and count steps 1 → 2 → 3 across columns.'
          : 'Every row and column uses all three shapes once, and count steps 1 → 2 → 3 down rows.';
      }
      break;
    }

    case 4: {
      // Triple rules: Latin shape + orthogonal Latin fill + count (1→2→3) OR directional rotation
      const useRotation = rng.next() < 0.45;
      if (useRotation) {
        const baseRot = rng.pick(TILE_ROTATIONS);
        ruleFamily = 'triple-dir-fill-rotation';
        ruleCount = 3;
        activeShapes = dirShapes;
        grid = buildGridFromFn((r, c) => {
          const shape = dirShapes[(r + c) % 3];
          const fill = fills[(r + 2 * c) % 3];
          const rot = (((baseRot + c * 90) % 360) as TileRotation);
          return makeGlyphTile(shape, fill, toneByFill(fill), 1, rot);
        });
        ruleExplanation =
          'All three pointers and fills appear once per row and column, rotating +90° clockwise across columns.';
      } else {
        const countByCol = rng.next() < 0.6;
        ruleFamily = 'triple-shape-fill-count';
        ruleCount = 3;
        grid = buildGridFromFn((r, c) => {
          const shape = geoShapes[(r + c) % 3];
          const fill = fills[(r + 2 * c) % 3];
          const count = ((countByCol ? c : r) + 1) as TileCount;
          return makeGlyphTile(shape, fill, toneByFill(fill), count);
        });
        ruleExplanation = countByCol
          ? 'All three shapes and fills appear once per row and column, and count steps 1 → 2 → 3 across columns.'
          : 'All three shapes and fills appear once per row and column, and count steps 1 → 2 → 3 down rows.';
      }
      break;
    }

    case 5: {
      // Tier 5: 3 rules + 2×2 mini-dot XOR overlay puzzles (~60% XOR, ~40% 2D triple rotation)
      const useXor = rng.next() < 0.6;
      if (useXor) {
        isXor = true;
        ruleFamily = 'xor-overlay';
        ruleCount = 3;
        const pickedPairs = rng.shuffle(VALID_XOR_PAIRS).slice(0, 3);
        orTrapMask = orMasks(pickedPairs[2][0], pickedPairs[2][1]);
        grid = buildGridFromFn((r, c) => {
          const shape = geoShapes[(r + c) % 3];
          const fill = fills[r];
          const mask = pickedPairs[r][c];
          return makeXorTile(shape, fill, toneByFill(fill), mask);
        });
        ruleExplanation =
          'Dots follow Col 1 XOR Col 2 = Col 3 (overlaps cancel), each row keeps its fill, and every row/column uses all three shapes once.';
      } else {
        const baseRot = rng.pick(TILE_ROTATIONS);
        ruleFamily = 'triple-dir-fill-rotation';
        ruleCount = 3;
        activeShapes = dirShapes;
        grid = buildGridFromFn((r, c) => {
          const shape = dirShapes[(r + c) % 3];
          const fill = fills[(r + 2 * c) % 3];
          const rot = (((baseRot + (r + c) * 90) % 360) as TileRotation);
          return makeGlyphTile(shape, fill, toneByFill(fill), 1, rot);
        });
        ruleExplanation =
          'All three pointers and fills appear once per row and column, turning +90° clockwise across both rows and columns.';
      }
      break;
    }

    default: {
      // Tier 6: hardest triple-rule & XOR matrices with 1-attribute-off distractors
      const useXor = rng.next() < 0.55;
      if (useXor) {
        isXor = true;
        ruleFamily = 'xor-triple';
        ruleCount = 3;
        const pickedPairs = rng.shuffle(VALID_XOR_PAIRS).slice(0, 3);
        orTrapMask = orMasks(pickedPairs[2][0], pickedPairs[2][1]);
        grid = buildGridFromFn((r, c) => {
          const shape = geoShapes[(r + c) % 3];
          const fill = fills[(r + 2 * c) % 3];
          const mask = pickedPairs[r][c];
          return makeXorTile(shape, fill, toneByFill(fill), mask);
        });
        ruleExplanation =
          'Dots follow Col 1 XOR Col 2 = Col 3 (overlaps cancel), while shapes and fills each appear once per row and column.';
      } else {
        const useRotation = rng.next() < 0.55;
        if (useRotation) {
          const baseRot = rng.pick(TILE_ROTATIONS);
          ruleFamily = 'triple-dir-fill-rotation';
          ruleCount = 3;
          activeShapes = dirShapes;
          grid = buildGridFromFn((r, c) => {
            const shape = dirShapes[(r + c) % 3];
            const fill = fills[(r + 2 * c) % 3];
            const rot = (((baseRot + (r + c) * 90) % 360) as TileRotation);
            return makeGlyphTile(shape, fill, toneByFill(fill), 1, rot);
          });
          ruleExplanation =
            'All three pointers and fills appear once per row and column, turning +90° clockwise along both axes.';
        } else {
          ruleFamily = 'triple-shape-fill-count';
          ruleCount = 3;
          const reverseCount = rng.next() < 0.5;
          grid = buildGridFromFn((r, c) => {
            const shape = geoShapes[(r + c) % 3];
            const fill = fills[(r + 2 * c) % 3];
            const count = (reverseCount ? 3 - c : c + 1) as TileCount;
            return makeGlyphTile(shape, fill, toneByFill(fill), count);
          });
          ruleExplanation = reverseCount
            ? 'All three shapes and fills appear once per row and column, while count steps down 3 → 2 → 1 across columns.'
            : 'All three shapes and fills appear once per row and column, while count steps up 1 → 2 → 3 across columns.';
        }
      }
      break;
    }
  }

  const solution = grid[2][2];
  const { options, expectedIndex } = buildCandidateOptions(rng, {
    solution,
    activeShapes,
    activeFills,
    fillToTone,
    strictOneAttrOff: stepCfg.level >= 5,
    orTrapMask,
  });

  if (expectedIndex < 0 || expectedIndex > 3) {
    throw new Error(`${GAME_ID}: solution missing from candidate options`);
  }

  return {
    index: roundIndex,
    tierLevel: stepCfg.level,
    ruleFamily,
    ruleCount,
    isXor,
    grid,
    solution,
    options,
    expectedIndex,
    expectedSignature: tileSignature(solution),
    ruleExplanation,
    timeLimitMs: stepCfg.roundTimeMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveMatrixRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): MatrixRound {
  return generateMatrixRound(seed, roundIndex, adaptiveLevel, 'adaptive');
}

/**
 * Deterministic seeded generator for a full non-adaptive Raven Tiles session.
 */
export function generateMatrixSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly MatrixRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: MatrixRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    const tier =
      config.tierSchedule[Math.min(i, config.tierSchedule.length - 1)] ??
      MATRIX_ADAPTIVE_START_LEVEL;
    rounds.push(generateMatrixRound(seed, i, tier, level));
  }
  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly expectedIndex: number;
  readonly ruleExplanation: string;
  readonly pointsEarned: number;
  readonly solveTimeMs: number | null;
}

export interface MatrixSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly xorCorrect: number;
  readonly xorTotal: number;
  readonly tripleCorrect: number;
  readonly tripleTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly solveTimesMs: readonly number[];
}

export type RavenTilesPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface RavenTilesState {
  readonly phase: RavenTilesPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly MatrixRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: MatrixSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type RavenTilesAction =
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
  | { readonly type: 'answer'; readonly optionIndex: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): MatrixSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    xorCorrect: 0,
    xorTotal: 0,
    tripleCorrect: 0,
    tripleTotal: 0,
    streak: 0,
    bestStreak: 0,
    solveTimesMs: [],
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
  round: MatrixRound,
  solveTimeMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - solveTimeMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const tierBonus = round.tierLevel * 20;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + tierBonus + speedBonus + streakBonus;
}

export interface MatrixSessionSummary {
  readonly accuracy: number;
  readonly xorAccuracy: number | null;
  readonly meanSolveMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: MatrixSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): MatrixSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const xorAccuracy = stats.xorTotal > 0 ? stats.xorCorrect / stats.xorTotal : null;
  const meanSolveMs = meanOf(stats.solveTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      xorAccuracy,
      meanSolveMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanSolveMs === null
      ? 0
      : clamp01(1 - (meanSolveMs - 1500) / Math.max(2000, config.roundTimeMs - 1500));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;
  const normalizedResult = clamp01(accuracy * 0.75 + speedScore * 0.15 + streakScore * 0.1);

  return {
    accuracy,
    xorAccuracy,
    meanSolveMs,
    normalizedResult,
  };
}

export function createInitialRavenTilesState(): RavenTilesState {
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
    staircase: createInitialMatrixStaircase(MATRIX_ADAPTIVE_START_LEVEL),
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
  stats: MatrixSessionStats,
  round: MatrixRound,
  correct: boolean,
  timedOut: boolean,
  solveTimeMs: number | null,
  pointsEarned: number,
): MatrixSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const solveTimesMs =
    solveTimeMs !== null ? [...stats.solveTimesMs, solveTimeMs] : stats.solveTimesMs;
  const isTriple = round.ruleCount === 3;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    xorCorrect: stats.xorCorrect + (round.isXor && correct ? 1 : 0),
    xorTotal: stats.xorTotal + (round.isXor ? 1 : 0),
    tripleCorrect: stats.tripleCorrect + (isTriple && correct ? 1 : 0),
    tripleTotal: stats.tripleTotal + (isTriple ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    solveTimesMs,
  };
}

export function ravenTilesReducer(
  state: RavenTilesState,
  action: RavenTilesAction,
): RavenTilesState {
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
      const startStaircase = createInitialMatrixStaircase(MATRIX_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly MatrixRound[];
      if (isAdaptive) {
        const startStep = getMatrixAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveMatrixRound(action.seed, 0, startStaircase.level)];
      } else {
        const generated = generateMatrixSession(action.seed, state.difficulty);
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
        staircase: startStaircase,
        adaptiveLevelsHistory: isAdaptive ? [startStaircase.level] : [],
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
      if (action.optionIndex < 0 || action.optionIndex >= round.options.length) {
        return state;
      }
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }
      const solveTimeMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.optionIndex === round.expectedIndex;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, solveTimeMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepMatrixStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getMatrixAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeMatrixAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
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
          solveTimeMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenIndex: action.optionIndex,
          expectedIndex: round.expectedIndex,
          ruleExplanation: round.ruleExplanation,
          pointsEarned,
          solveTimeMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepMatrixStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getMatrixAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeMatrixAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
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
          chosenIndex: null,
          expectedIndex: round.expectedIndex,
          ruleExplanation: round.ruleExplanation,
          pointsEarned: 0,
          solveTimeMs: null,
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
        const nextAdaptiveRound = generateAdaptiveMatrixRound(
          state.seed,
          nextIndex,
          state.staircase.level,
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
      const syntheticStats: MatrixSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 220 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        xorCorrect: isWin ? 2 : 0,
        xorTotal: 2,
        tripleCorrect: isWin ? 4 : 0,
        tripleTotal: 4,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        solveTimesMs: isWin ? [2900, 3200, 2700] : [9800, 11400],
      };
      const forcedLevel = isWin ? MATRIX_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getMatrixAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStep.roundTimeMs,
              challengeRating: forcedStep.challengeRating,
            }
          : state.config;
      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase:
          state.difficulty === 'adaptive'
            ? createInitialMatrixStaircase(forcedLevel)
            : state.staircase,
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
      return assertExhaustive(action, `${GAME_ID}:ravenTilesReducer`);
  }
}
