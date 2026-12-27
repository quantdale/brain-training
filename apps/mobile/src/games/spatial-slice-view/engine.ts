/**
 * Cross Section (`spatial-slice-view`) — deterministic 3D-to-2D solid
 * cross-section visualization engine.
 *
 * Houses:
 *  - A curated, mathematically airtight catalog of 26 `(solid, cutPlane)`
 *    Euclidean 3D-to-2D slice scenarios across 4 difficulty tiers and 8 solids.
 *  - Exact 3D polyhedron plane-clipping and isometric projection math so every
 *    polyhedral scenario's intersection polygon is self-verified and rendered
 *    in true depth order around its luminous golden cutting sheet.
 *  - 7-level `2-up-1-down` adaptive staircase (`0..6`, starting at level 2)
 *    scaling across Tiers 1..4 with shrinking `roundLimitMs` (`16000 -> 9500`)
 *    and live `challengeRating` (`0.22 -> 0.94`).
 *  - Pure `crossSectionReducer` with `assertExhaustive`, tracking
 *    `meanCorrectRtMs`, `maxStreak`, and normalized `[0, 1]` accuracy.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  computeAdaptiveChallengeRating,
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'spatial-slice-view';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const STAGE_VIEWBOX_WIDTH = 320;
export const STAGE_VIEWBOX_HEIGHT = 232;

export type SolidType =
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'cube'
  | 'square-pyramid'
  | 'triangular-prism'
  | 'hexagonal-prism'
  | 'rectangular-box';

export type CrossSectionShape =
  | 'circle'
  | 'ellipse'
  | 'square'
  | 'rectangle'
  | 'triangle'
  | 'trapezoid'
  | 'pentagon'
  | 'hexagon';

export type SliceTier = 1 | 2 | 3 | 4;

export const ALL_SOLIDS: readonly SolidType[] = Object.freeze([
  'sphere',
  'cylinder',
  'cone',
  'cube',
  'square-pyramid',
  'triangular-prism',
  'hexagonal-prism',
  'rectangular-box',
]);

export const ALL_SHAPES: readonly CrossSectionShape[] = Object.freeze([
  'circle',
  'ellipse',
  'square',
  'rectangle',
  'triangle',
  'trapezoid',
  'pentagon',
  'hexagon',
]);

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

/** 3D cutting plane defined by `dot(normal, p) = offset`, plus half-extents for the rendered golden sheet. */
export interface CutPlaneSpec {
  readonly normal: Vec3;
  readonly offset: number;
  /** Optional explicit in-plane center point for the rendered golden sheet. */
  readonly sheetCenter?: Vec3;
  /** Half-width and half-height of the translucent golden cutting sheet in world units. */
  readonly sheetHalfU: number;
  readonly sheetHalfV: number;
  /** Optional preferred reference up/tangent vector to orient the golden sheet cleanly. */
  readonly sheetHintAxis?: Vec3;
}

export interface SliceScenario {
  readonly id: string;
  readonly solid: SolidType;
  readonly tier: SliceTier;
  readonly cutBadge: string;
  readonly solidLabel: string;
  readonly answer: CrossSectionShape;
  readonly lures: readonly [CrossSectionShape, CrossSectionShape, CrossSectionShape];
  readonly explanation: string;
  readonly plane: CutPlaneSpec;
}

export function shapeDisplayLabel(shape: CrossSectionShape): string {
  switch (shape) {
    case 'circle':
      return 'Circle';
    case 'ellipse':
      return 'Ellipse';
    case 'square':
      return 'Square';
    case 'rectangle':
      return 'Rectangle';
    case 'triangle':
      return 'Triangle';
    case 'trapezoid':
      return 'Trapezoid';
    case 'pentagon':
      return 'Pentagon';
    case 'hexagon':
      return 'Hexagon';
  }
}

export function solidDisplayLabel(solid: SolidType): string {
  switch (solid) {
    case 'sphere':
      return 'Sphere';
    case 'cylinder':
      return 'Cylinder';
    case 'cone':
      return 'Cone';
    case 'cube':
      return 'Cube';
    case 'square-pyramid':
      return 'Square Pyramid';
    case 'triangular-prism':
      return 'Triangular Prism';
    case 'hexagonal-prism':
      return 'Hexagonal Prism';
    case 'rectangular-box':
      return 'Rectangular Box';
  }
}

/**
 * Curated catalog of 26 mathematically verified 3D-to-2D geometric slice
 * scenarios across 4 difficulty tiers and all 8 solids / 8 shapes.
 */
export const SLICE_SCENARIOS: readonly SliceScenario[] = Object.freeze([
  // ── Tier 1 (6 scenarios): Basic orthogonal slices ───────────────────────────
  {
    id: 'cylinder-horizontal',
    solid: 'cylinder',
    tier: 1,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Cylinder',
    answer: 'circle',
    lures: ['ellipse', 'rectangle', 'square'],
    explanation: 'Slicing a cylinder horizontally cuts a circular cross section.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.55,
      sheetHalfV: 1.55,
    },
  },
  {
    id: 'cylinder-vertical-axis',
    solid: 'cylinder',
    tier: 1,
    cutBadge: 'VERTICAL THROUGH AXIS',
    solidLabel: 'Cylinder',
    answer: 'rectangle',
    lures: ['circle', 'ellipse', 'trapezoid'],
    explanation: 'Slicing vertically through a cylinder axis reveals a rectangle.',
    plane: {
      normal: { x: 0.72, y: 0.69, z: 0 },
      offset: 0,
      sheetHalfU: 1.55,
      sheetHalfV: 1.48,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },
  {
    id: 'cube-horizontal',
    solid: 'cube',
    tier: 1,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Cube',
    answer: 'square',
    lures: ['rectangle', 'hexagon', 'triangle'],
    explanation: 'A horizontal slice through a cube matches its square base.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.55,
      sheetHalfV: 1.55,
    },
  },
  {
    id: 'cone-horizontal',
    solid: 'cone',
    tier: 1,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Cone',
    answer: 'circle',
    lures: ['triangle', 'ellipse', 'trapezoid'],
    explanation: 'Slicing a cone parallel to its base always forms a circle.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.5,
      sheetHalfV: 1.5,
    },
  },
  {
    id: 'sphere-horizontal',
    solid: 'sphere',
    tier: 1,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Sphere',
    answer: 'circle',
    lures: ['ellipse', 'square', 'hexagon'],
    explanation: 'A horizontal slice through a sphere forms a perfect circle.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.55,
      sheetHalfV: 1.55,
    },
  },
  {
    id: 'box-horizontal',
    solid: 'rectangular-box',
    tier: 1,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Rectangular Box',
    answer: 'rectangle',
    lures: ['square', 'trapezoid', 'hexagon'],
    explanation: 'A horizontal cut through a rectangular box matches its rectangular base.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.85,
      sheetHalfV: 1.35,
    },
  },

  // ── Tier 2 (7 scenarios): Apex, pyramid & prism orthogonal cuts ─────────────
  {
    id: 'cone-vertical-apex',
    solid: 'cone',
    tier: 2,
    cutBadge: 'VERTICAL THROUGH APEX',
    solidLabel: 'Cone',
    answer: 'triangle',
    lures: ['circle', 'trapezoid', 'ellipse'],
    explanation: 'Slicing vertically through a cone apex cuts an isosceles triangle.',
    plane: {
      normal: { x: 0.72, y: 0.69, z: 0 },
      offset: 0,
      sheetHalfU: 1.55,
      sheetHalfV: 1.48,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },
  {
    id: 'pyramid-horizontal',
    solid: 'square-pyramid',
    tier: 2,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Square Pyramid',
    answer: 'square',
    lures: ['triangle', 'trapezoid', 'rectangle'],
    explanation: 'A slice parallel to a square pyramid base forms a smaller square.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.08,
      sheetHalfU: 1.55,
      sheetHalfV: 1.55,
    },
  },
  {
    id: 'pyramid-vertical-apex',
    solid: 'square-pyramid',
    tier: 2,
    cutBadge: 'VERTICAL THROUGH APEX',
    solidLabel: 'Square Pyramid',
    answer: 'triangle',
    lures: ['square', 'trapezoid', 'pentagon'],
    explanation: 'Slicing vertically through the pyramid apex produces a triangle.',
    plane: {
      normal: { x: 0, y: 1, z: 0 },
      offset: 0,
      sheetHalfU: 1.55,
      sheetHalfV: 1.45,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },
  {
    id: 'tri-prism-horizontal',
    solid: 'triangular-prism',
    tier: 2,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Triangular Prism',
    answer: 'triangle',
    lures: ['rectangle', 'trapezoid', 'hexagon'],
    explanation: 'Slicing a triangular prism parallel to its bases reveals a triangle.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.55,
      sheetHalfV: 1.55,
    },
  },
  {
    id: 'tri-prism-vertical-axis',
    solid: 'triangular-prism',
    tier: 2,
    cutBadge: 'VERTICAL ALONG LENGTH',
    solidLabel: 'Triangular Prism',
    answer: 'rectangle',
    lures: ['triangle', 'trapezoid', 'square'],
    explanation: 'Slicing straight down a right triangular prism cuts a rectangle.',
    plane: {
      normal: { x: 1, y: 0, z: 0 },
      offset: 0,
      sheetHalfU: 1.55,
      sheetHalfV: 1.42,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },
  {
    id: 'hex-prism-horizontal',
    solid: 'hexagonal-prism',
    tier: 2,
    cutBadge: 'HORIZONTAL SLICE',
    solidLabel: 'Hexagonal Prism',
    answer: 'hexagon',
    lures: ['pentagon', 'circle', 'rectangle'],
    explanation: 'A horizontal cut across a hexagonal prism reproduces its hexagon.',
    plane: {
      normal: { x: 0, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.62,
      sheetHalfV: 1.62,
    },
  },
  {
    id: 'cube-vertical-face',
    solid: 'cube',
    tier: 2,
    cutBadge: 'VERTICAL PARALLEL',
    solidLabel: 'Cube',
    answer: 'square',
    lures: ['rectangle', 'triangle', 'pentagon'],
    explanation: 'Slicing a cube vertically parallel to a face yields an equal square.',
    plane: {
      normal: { x: 0, y: 1, z: 0 },
      offset: 0.05,
      sheetHalfU: 1.5,
      sheetHalfV: 1.45,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },

  // ── Tier 3 (7 scenarios): Oblique conics, off-center & edge diagonals ───────
  {
    id: 'cylinder-oblique',
    solid: 'cylinder',
    tier: 3,
    cutBadge: 'OBLIQUE DIAGONAL',
    solidLabel: 'Cylinder',
    answer: 'ellipse',
    lures: ['circle', 'rectangle', 'hexagon'],
    explanation: 'Tilting a slice through a cylinder curved wall stretches a circle into an ellipse.',
    plane: {
      normal: { x: 0.42, y: -0.25, z: 0.87 },
      offset: 0.04,
      sheetHalfU: 1.65,
      sheetHalfV: 1.55,
    },
  },
  {
    id: 'cone-oblique',
    solid: 'cone',
    tier: 3,
    cutBadge: 'SLANTED THROUGH SIDES',
    solidLabel: 'Cone',
    answer: 'ellipse',
    lures: ['circle', 'triangle', 'trapezoid'],
    explanation: 'A slanted plane slicing cleanly across a cone sides forms an ellipse.',
    plane: {
      normal: { x: 0.36, y: -0.22, z: 0.91 },
      offset: 0.06,
      sheetHalfU: 1.58,
      sheetHalfV: 1.5,
    },
  },
  {
    id: 'sphere-oblique',
    solid: 'sphere',
    tier: 3,
    cutBadge: 'DIAGONAL SLICE',
    solidLabel: 'Sphere',
    answer: 'circle',
    lures: ['ellipse', 'hexagon', 'pentagon'],
    explanation: 'Even at a diagonal tilt, every flat slice through a sphere is a circle.',
    plane: {
      normal: { x: 0.48, y: -0.26, z: 0.84 },
      offset: 0.12,
      sheetHalfU: 1.58,
      sheetHalfV: 1.58,
    },
  },
  {
    id: 'pyramid-vertical-offcenter',
    solid: 'square-pyramid',
    tier: 3,
    cutBadge: 'VERTICAL OFF-CENTER',
    solidLabel: 'Square Pyramid',
    answer: 'trapezoid',
    lures: ['triangle', 'rectangle', 'square'],
    explanation: 'A vertical cut parallel to a base edge that misses the apex forms a trapezoid.',
    plane: {
      normal: { x: 0, y: 1, z: 0 },
      offset: 0.46,
      sheetHalfU: 1.55,
      sheetHalfV: 1.42,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },
  {
    id: 'cube-edge-diagonal',
    solid: 'cube',
    tier: 3,
    cutBadge: 'EDGE-TO-EDGE DIAGONAL',
    solidLabel: 'Cube',
    answer: 'rectangle',
    lures: ['square', 'hexagon', 'trapezoid'],
    explanation: 'Slicing a cube from one edge to the opposite edge spans a longer diagonal rectangle.',
    plane: {
      normal: { x: 1, y: 0, z: 1 },
      offset: 0,
      sheetHalfU: 1.65,
      sheetHalfV: 1.5,
    },
  },
  {
    id: 'tri-prism-vertical-offcenter',
    solid: 'triangular-prism',
    tier: 3,
    cutBadge: 'VERTICAL OFF-APEX',
    solidLabel: 'Triangular Prism',
    answer: 'rectangle',
    lures: ['triangle', 'trapezoid', 'pentagon'],
    explanation: 'Any vertical slice parallel to a prism face intersects parallel edges in a rectangle.',
    plane: {
      normal: { x: 0, y: 1, z: 0 },
      offset: 0.28,
      sheetHalfU: 1.5,
      sheetHalfV: 1.42,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },
  {
    id: 'hex-prism-vertical',
    solid: 'hexagonal-prism',
    tier: 3,
    cutBadge: 'VERTICAL THROUGH EDGES',
    solidLabel: 'Hexagonal Prism',
    answer: 'rectangle',
    lures: ['hexagon', 'trapezoid', 'pentagon'],
    explanation: 'Slicing vertically between opposite edges of a hexagonal prism cuts a rectangle.',
    plane: {
      normal: { x: 0, y: 1, z: 0 },
      offset: 0,
      sheetHalfU: 1.62,
      sheetHalfV: 1.45,
      sheetHintAxis: { x: 0, y: 0, z: 1 },
    },
  },

  // ── Tier 4 (6 scenarios): Expert corner, 5-face & 6-face diagonal slices ────
  {
    id: 'cube-corner-slice',
    solid: 'cube',
    tier: 4,
    cutBadge: 'CORNER DIAGONAL',
    solidLabel: 'Cube',
    answer: 'triangle',
    lures: ['square', 'pentagon', 'hexagon'],
    explanation: 'Clipping one corner of a cube meets exactly 3 faces, forming a triangle.',
    plane: {
      normal: { x: 1, y: 1, z: 1 },
      offset: 1.75,
      sheetCenter: { x: 0.65, y: 0.65, z: 0.45 },
      sheetHalfU: 1.25,
      sheetHalfV: 1.25,
    },
  },
  {
    id: 'cube-six-face-midpoint',
    solid: 'cube',
    tier: 4,
    cutBadge: 'MIDPOINT 6-EDGE SLICE',
    solidLabel: 'Cube',
    answer: 'hexagon',
    lures: ['pentagon', 'square', 'rectangle'],
    explanation: 'A diagonal plane bisecting 6 cube edges slices all 6 faces into a regular hexagon.',
    plane: {
      normal: { x: 1, y: 1, z: 1 },
      offset: 0,
      sheetHalfU: 1.72,
      sheetHalfV: 1.72,
    },
  },
  {
    id: 'cube-five-face-oblique',
    solid: 'cube',
    tier: 4,
    cutBadge: '5-FACE OBLIQUE SLICE',
    solidLabel: 'Cube',
    answer: 'pentagon',
    lures: ['hexagon', 'trapezoid', 'rectangle'],
    explanation: 'A tilted plane intersecting 5 of a cube 6 faces creates a 5-sided pentagon.',
    plane: {
      normal: { x: 1.6, y: 1.0, z: 1.0 },
      offset: 0.8,
      sheetCenter: { x: 0.35, y: 0.15, z: 0.09 },
      sheetHalfU: 1.65,
      sheetHalfV: 1.6,
    },
  },
  {
    id: 'pyramid-oblique-four-sides',
    solid: 'square-pyramid',
    tier: 4,
    cutBadge: 'SLANTED 4-FACE SLICE',
    solidLabel: 'Square Pyramid',
    answer: 'trapezoid',
    lures: ['square', 'rectangle', 'pentagon'],
    explanation: 'Tilting a plane parallel to one base edge cuts the 4 sloping faces into a trapezoid.',
    plane: {
      normal: { x: 0.35, y: 0, z: 1 },
      offset: 0.05,
      sheetHalfU: 1.6,
      sheetHalfV: 1.52,
    },
  },
  {
    id: 'pyramid-five-face-slice',
    solid: 'square-pyramid',
    tier: 4,
    cutBadge: '5-FACE CORNER SLICE',
    solidLabel: 'Square Pyramid',
    answer: 'pentagon',
    lures: ['trapezoid', 'triangle', 'hexagon'],
    explanation: 'A tilted plane crossing the base and all 4 sloping faces cuts a 5-sided pentagon.',
    plane: {
      normal: { x: 0.75, y: 0.75, z: 1 },
      offset: 0.45,
      sheetCenter: { x: 0.22, y: 0.22, z: 0.12 },
      sheetHalfU: 1.62,
      sheetHalfV: 1.58,
    },
  },
  {
    id: 'box-corner-slice',
    solid: 'rectangular-box',
    tier: 4,
    cutBadge: 'CORNER DIAGONAL',
    solidLabel: 'Rectangular Box',
    answer: 'triangle',
    lures: ['rectangle', 'trapezoid', 'pentagon'],
    explanation: 'Clipping a single corner of a rectangular box meets 3 faces, leaving a triangle.',
    plane: {
      normal: { x: 0.8, y: 1.25, z: 1.15 },
      offset: 1.85,
      sheetCenter: { x: 0.9, y: 0.52, z: 0.42 },
      sheetHalfU: 1.25,
      sheetHalfV: 1.2,
    },
  },
]);

export function getScenarioById(id: string): SliceScenario {
  const found = SLICE_SCENARIOS.find((s) => s.id === id);
  if (!found) {
    throw new Error(`Unknown cross-section scenario: ${id}`);
  }
  return found;
}

// ── Adaptive Staircase (7 levels, 2-up-1-down, starting at level 2) ───────────

export interface CrossSectionAdaptiveLevelConfig {
  readonly level: number;
  readonly allowedTiers: readonly SliceTier[];
  readonly primaryTier: SliceTier;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const CROSS_SECTION_ADAPTIVE_START_LEVEL = 2;

export const CROSS_SECTION_ADAPTIVE_LEVELS: readonly CrossSectionAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      allowedTiers: [1],
      primaryTier: 1,
      roundLimitMs: 16000,
      challengeRating: 0.22,
    },
    {
      level: 1,
      allowedTiers: [1, 2],
      primaryTier: 1,
      roundLimitMs: 15000,
      challengeRating: 0.34,
    },
    {
      level: 2,
      allowedTiers: [1, 2],
      primaryTier: 2,
      roundLimitMs: 14000,
      challengeRating: 0.46,
    },
    {
      level: 3,
      allowedTiers: [2, 3],
      primaryTier: 2,
      roundLimitMs: 13000,
      challengeRating: 0.58,
    },
    {
      level: 4,
      allowedTiers: [2, 3],
      primaryTier: 3,
      roundLimitMs: 12000,
      challengeRating: 0.70,
    },
    {
      level: 5,
      allowedTiers: [3, 4],
      primaryTier: 3,
      roundLimitMs: 10800,
      challengeRating: 0.82,
    },
    {
      level: 6,
      allowedTiers: [3, 4],
      primaryTier: 4,
      roundLimitMs: 9500,
      challengeRating: 0.94,
    },
  ]);

export function createCrossSectionStaircase(
  initialLevel = CROSS_SECTION_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: CROSS_SECTION_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getCrossSectionAdaptiveLevel(level: number): CrossSectionAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(CROSS_SECTION_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return CROSS_SECTION_ADAPTIVE_LEVELS[clamped];
}

export function stepCrossSectionAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeCrossSectionAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getCrossSectionAdaptiveLevel(settledLevel).challengeRating;
  const maxTier = CROSS_SECTION_ADAPTIVE_LEVELS.length - 1;
  const staircaseNormalized = computeAdaptiveChallengeRating(settledLevel, 0, maxTier);
  const blendedSettled = settled * 0.85 + (0.22 + staircaseNormalized * 0.72) * 0.15;
  if (levelsHistory.length === 0) {
    return clamp01(Math.round(blendedSettled * 1000) / 1000);
  }
  const historyAvg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getCrossSectionAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((blendedSettled * 0.65 + historyAvg * 0.35) * 1000) / 1000);
}

// ── Difficulty Config & Round Generation ──────────────────────────────────────

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly allowedTiers: readonly SliceTier[];
  readonly primaryTier: SliceTier;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        allowedTiers: [1],
        primaryTier: 1,
        roundLimitMs: 16000,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        allowedTiers: [1, 2],
        primaryTier: 2,
        roundLimitMs: 14000,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        allowedTiers: [2, 3],
        primaryTier: 3,
        roundLimitMs: 12000,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        allowedTiers: [3, 4],
        primaryTier: 4,
        roundLimitMs: 9500,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getCrossSectionAdaptiveLevel(CROSS_SECTION_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        allowedTiers: start.allowedTiers,
        primaryTier: start.primaryTier,
        roundLimitMs: start.roundLimitMs,
        challengeRating: start.challengeRating,
      };
    }
  }
}

export interface CrossSectionRound {
  readonly index: number;
  readonly scenario: SliceScenario;
  readonly options: readonly CrossSectionShape[];
  readonly correctIndex: number;
  readonly roundLimitMs: number;
  readonly adaptiveLevel: number | null;
}

type SliceRng = ReturnType<typeof createRng>;

function pickScenarioForPool(
  rng: SliceRng,
  allowedTiers: readonly SliceTier[],
  primaryTier: SliceTier,
  recentScenarioIds: readonly string[],
  lastSolid: SolidType | null,
): SliceScenario {
  const tierSet = new Set<SliceTier>(allowedTiers);
  const fullPool = SLICE_SCENARIOS.filter((s) => tierSet.has(s.tier));
  const usedSet = new Set(recentScenarioIds);

  // Prefer scenarios not yet seen in this session, then avoid immediate back-to-back solid repeats.
  let candidates = fullPool.filter((s) => !usedSet.has(s.id));
  if (candidates.length === 0) {
    const lastId = recentScenarioIds[recentScenarioIds.length - 1];
    candidates = fullPool.filter((s) => s.id !== lastId);
  }
  if (candidates.length === 0) {
    candidates = fullPool;
  }

  const differentSolid = lastSolid
    ? candidates.filter((s) => s.solid !== lastSolid)
    : candidates;
  const pool = differentSolid.length > 0 ? differentSolid : candidates;

  // Weight toward primaryTier (68% primary vs 32% secondary when multiple tiers are present).
  const primaryPool = pool.filter((s) => s.tier === primaryTier);
  if (primaryPool.length > 0 && primaryPool.length < pool.length && rng.next() < 0.68) {
    return rng.pick(primaryPool);
  }
  return rng.pick(pool);
}

function buildOptionsForScenario(
  rng: SliceRng,
  scenario: SliceScenario,
): { readonly options: readonly CrossSectionShape[]; readonly correctIndex: number } {
  const uniqueSet = new Set<CrossSectionShape>([scenario.answer, ...scenario.lures]);
  if (uniqueSet.size !== 4) {
    // Defensive fallback: pad with any unused shapes to guarantee 4 distinct options.
    for (const shape of ALL_SHAPES) {
      if (uniqueSet.size === 4) break;
      uniqueSet.add(shape);
    }
  }
  const shuffled = rng.shuffle(Array.from(uniqueSet));
  const correctIndex = shuffled.indexOf(scenario.answer);
  return {
    options: shuffled,
    correctIndex,
  };
}

export function generateAdaptiveCrossSectionRound(
  seed: string | number,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly CrossSectionRound[] = [],
): CrossSectionRound {
  const tierCfg = getCrossSectionAdaptiveLevel(adaptiveLevel);
  const rng = createRng(`${String(seed)}:adaptive:${roundIndex}:lvl${tierCfg.level}`);
  const recentIds = previousRounds.map((r) => r.scenario.id);
  const lastSolid =
    previousRounds.length > 0 ? previousRounds[previousRounds.length - 1].scenario.solid : null;

  const scenario = pickScenarioForPool(
    rng,
    tierCfg.allowedTiers,
    tierCfg.primaryTier,
    recentIds,
    lastSolid,
  );
  const { options, correctIndex } = buildOptionsForScenario(rng, scenario);

  return {
    index: roundIndex,
    scenario,
    options,
    correctIndex,
    roundLimitMs: tierCfg.roundLimitMs,
    adaptiveLevel: tierCfg.level,
  };
}

export function generateCrossSectionSession(
  seed: string | number,
  difficulty: DifficultyLevel,
): {
  readonly config: DifficultyConfig;
  readonly rounds: readonly CrossSectionRound[];
} {
  const config = difficultyConfigFor(difficulty);

  if (difficulty === 'adaptive') {
    const rounds: CrossSectionRound[] = [];
    for (let i = 0; i < config.rounds; i += 1) {
      rounds.push(
        generateAdaptiveCrossSectionRound(seed, i, CROSS_SECTION_ADAPTIVE_START_LEVEL, rounds),
      );
    }
    return { config, rounds };
  }

  const rng = createRng(`${String(seed)}:${difficulty}:session`);
  const rounds: CrossSectionRound[] = [];
  const usedIds: string[] = [];
  let lastSolid: SolidType | null = null;

  for (let i = 0; i < config.rounds; i += 1) {
    const scenario = pickScenarioForPool(
      rng,
      config.allowedTiers,
      config.primaryTier,
      usedIds,
      lastSolid,
    );
    const { options, correctIndex } = buildOptionsForScenario(rng, scenario);
    usedIds.push(scenario.id);
    lastSolid = scenario.solid;
    rounds.push({
      index: i,
      scenario,
      options,
      correctIndex,
      roundLimitMs: config.roundLimitMs,
      adaptiveLevel: null,
    });
  }

  return { config, rounds };
}

// ── Scoring & Reducer ─────────────────────────────────────────────────────────

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
  readonly explanation: string;
}

export interface CrossSectionSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly correctReactionTimesMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
}

export type CrossSectionPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface CrossSectionState {
  readonly phase: CrossSectionPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly CrossSectionRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: CrossSectionSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type CrossSectionAction =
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
  | { readonly type: 'answer'; readonly choiceIndex: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((sum, v) => sum + v, 0);
  return Math.round(total / values.length);
}

export function computePointsForCorrectRound(
  round: CrossSectionRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const tierBonus = round.scenario.tier * 25;
  const speedRatio = clamp01(1 - reactionMs / Math.max(1, round.roundLimitMs));
  const speedBonus = Math.round(speedRatio * 65);
  const streakBonus = Math.min(60, Math.max(0, nextStreak - 1) * 10);
  return 100 + tierBonus + speedBonus + streakBonus;
}

export interface CrossSectionSessionSummary {
  readonly accuracy: number;
  readonly normalizedResult: number;
  readonly meanCorrectRtMs: number | null;
}

export function computeSessionSummary(
  stats: CrossSectionSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): CrossSectionSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const meanCorrectRtMs = stats.meanCorrectRtMs;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      normalizedResult: clamp01(forcedNormalized),
      meanCorrectRtMs,
    };
  }

  const speedFactor =
    meanCorrectRtMs !== null
      ? clamp01(1 - meanCorrectRtMs / Math.max(1, config.roundLimitMs))
      : 0;
  const streakFactor = clamp01(stats.maxStreak / Math.max(1, config.rounds));
  const normalizedResult =
    stats.correctCount === 0
      ? 0
      : clamp01(accuracy * 0.78 + speedFactor * 0.14 + streakFactor * 0.08);

  return {
    accuracy,
    normalizedResult: Math.round(normalizedResult * 1000) / 1000,
    meanCorrectRtMs,
  };
}

function emptyStats(): CrossSectionSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    streak: 0,
    maxStreak: 0,
    correctReactionTimesMs: [],
    meanCorrectRtMs: null,
  };
}

export function createInitialCrossSectionState(): CrossSectionState {
  const config = difficultyConfigFor('normal');
  return {
    phase: 'intro',
    difficulty: 'normal',
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: 'initial',
    config,
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: config.roundLimitMs,
    lastFeedback: null,
    stats: emptyStats(),
    staircase: createCrossSectionStaircase(CROSS_SECTION_ADAPTIVE_START_LEVEL),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

export function crossSectionReducer(
  state: CrossSectionState,
  action: CrossSectionAction,
): CrossSectionState {
  switch (action.type) {
    case 'select-difficulty': {
      if (state.phase !== 'intro') return state;
      const config = difficultyConfigFor(action.level);
      return {
        ...state,
        difficulty: action.level,
        config,
        roundRemainingMs: config.roundLimitMs,
      };
    }

    case 'tutorial-open':
      return { ...state, tutorialOpen: true };

    case 'tutorial-close':
      return { ...state, tutorialOpen: false };

    case 'start-session': {
      const config = difficultyConfigFor(state.difficulty);
      const staircase = createCrossSectionStaircase(CROSS_SECTION_ADAPTIVE_START_LEVEL);
      const rounds =
        state.difficulty === 'adaptive'
          ? [generateAdaptiveCrossSectionRound(action.seed, 0, staircase.level, [])]
          : generateCrossSectionSession(action.seed, state.difficulty).rounds;
      const firstRound = rounds[0];
      const limitMs = firstRound?.roundLimitMs ?? config.roundLimitMs;

      return {
        ...state,
        phase: 'playing',
        paused: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + limitMs,
        roundRemainingMs: limitMs,
        lastFeedback: null,
        stats: emptyStats(),
        staircase,
        adaptiveLevelsHistory: state.difficulty === 'adaptive' ? [staircase.level] : [],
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
      const currentRound = state.rounds[state.roundIndex];
      if (!currentRound) return state;
      if (action.choiceIndex < 0 || action.choiceIndex >= currentRound.options.length) {
        return state;
      }

      const isCorrect = action.choiceIndex === currentRound.correctIndex;
      const reactionMs = Math.max(
        50,
        Math.min(currentRound.roundLimitMs, action.nowMs - state.roundStartedAtMs),
      );

      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const nextMaxStreak = Math.max(state.stats.maxStreak, nextStreak);
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(currentRound, reactionMs, nextStreak)
        : 0;
      const nextCorrectRts = isCorrect
        ? [...state.stats.correctReactionTimesMs, reactionMs]
        : state.stats.correctReactionTimesMs;

      const nextStats: CrossSectionSessionStats = {
        score: state.stats.score + pointsEarned,
        roundsPlayed: state.stats.roundsPlayed + 1,
        correctCount: state.stats.correctCount + (isCorrect ? 1 : 0),
        wrongCount: state.stats.wrongCount + (isCorrect ? 0 : 1),
        timeoutCount: state.stats.timeoutCount,
        streak: nextStreak,
        maxStreak: nextMaxStreak,
        correctReactionTimesMs: nextCorrectRts,
        meanCorrectRtMs: meanOf(nextCorrectRts),
      };

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepCrossSectionAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: getCrossSectionAdaptiveLevel(nextStaircase.level).roundLimitMs,
              challengeRating: computeCrossSectionAdaptiveChallengeRating(
                nextStaircase.level,
                state.adaptiveLevelsHistory,
              ),
            }
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: nextStats,
        staircase: nextStaircase,
        config: nextConfig,
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenIndex: action.choiceIndex,
          correctIndex: currentRound.correctIndex,
          pointsEarned,
          reactionMs,
          explanation: currentRound.scenario.explanation,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const currentRound = state.rounds[state.roundIndex];
      if (!currentRound) return state;

      const nextStats: CrossSectionSessionStats = {
        ...state.stats,
        roundsPlayed: state.stats.roundsPlayed + 1,
        timeoutCount: state.stats.timeoutCount + 1,
        streak: 0,
      };

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepCrossSectionAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: getCrossSectionAdaptiveLevel(nextStaircase.level).roundLimitMs,
              challengeRating: computeCrossSectionAdaptiveChallengeRating(
                nextStaircase.level,
                state.adaptiveLevelsHistory,
              ),
            }
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        roundRemainingMs: 0,
        stats: nextStats,
        staircase: nextStaircase,
        config: nextConfig,
        lastFeedback: {
          kind: 'timeout',
          chosenIndex: null,
          correctIndex: currentRound.correctIndex,
          pointsEarned: 0,
          reactionMs: null,
          explanation: currentRound.scenario.explanation,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= state.config.rounds) {
        const finalConfig =
          state.difficulty === 'adaptive'
            ? {
                ...state.config,
                challengeRating: computeCrossSectionAdaptiveChallengeRating(
                  state.staircase.level,
                  state.adaptiveLevelsHistory,
                ),
              }
            : state.config;
        return {
          ...state,
          phase: 'results',
          config: finalConfig,
          lastFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const generated = generateAdaptiveCrossSectionRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.rounds,
        );
        nextRounds = [...state.rounds, generated];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextRound = nextRounds[nextIndex];
      const limitMs = nextRound?.roundLimitMs ?? state.config.roundLimitMs;

      return {
        ...state,
        phase: 'playing',
        rounds: nextRounds,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + limitMs,
        roundRemainingMs: limitMs,
        adaptiveLevelsHistory: nextHistory,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const remaining =
        state.phase === 'playing'
          ? Math.max(0, state.roundDeadlineMs - action.nowMs)
          : state.roundRemainingMs;
      return {
        ...state,
        paused: true,
        roundRemainingMs: remaining,
      };
    }

    case 'resume': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || !state.paused) {
        return state;
      }
      const currentRound = state.rounds[state.roundIndex];
      const limitMs = currentRound?.roundLimitMs ?? state.config.roundLimitMs;
      const elapsedBeforePause = Math.max(0, limitMs - state.roundRemainingMs);
      return {
        ...state,
        paused: false,
        roundStartedAtMs: action.nowMs - elapsedBeforePause,
        roundDeadlineMs: action.nowMs + state.roundRemainingMs,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const totalRounds = state.config.rounds;
      const score = isWin ? Math.max(state.stats.score, totalRounds * 140) : state.stats.score;
      const correctCount = isWin ? totalRounds : 0;
      const stats: CrossSectionSessionStats = {
        ...state.stats,
        score,
        roundsPlayed: Math.max(state.stats.roundsPlayed, totalRounds),
        correctCount: Math.max(state.stats.correctCount, correctCount),
        maxStreak: isWin ? Math.max(state.stats.maxStreak, totalRounds) : state.stats.maxStreak,
      };
      return {
        ...state,
        phase: 'results',
        paused: false,
        stats,
        lastFeedback: null,
        forced: true,
        forcedNormalized: isWin ? 1 : 0,
      };
    }

    case 'persist-started':
      return { ...state, persistState: 'started', lastError: null };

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
        lastError: action.error,
      };

    default:
      return assertExhaustive(action, `${GAME_ID}:crossSectionReducer`);
  }
}

// ── Exact 3D Polyhedron Geometry, Plane Clipping & Isometric Projection ───────

const ISO_COS = Math.cos(Math.PI / 6); // ~0.8660
const ISO_SIN = 0.42; // Crisp architectural tilt for solid clarity
const ISO_CENTER_X = STAGE_VIEWBOX_WIDTH / 2;
const ISO_CENTER_Y = 122;
const ISO_SCALE = 45;

/** Camera view vector pointing from the origin toward the isometric observer. */
const CAMERA_DIR: Vec3 = normalize3({ x: 1, y: 1, z: 0.92 });

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function scale3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function projectIso(
  p: Vec3,
  cx = ISO_CENTER_X,
  cy = ISO_CENTER_Y,
  scale = ISO_SCALE,
): Point2D {
  return {
    x: cx + (p.x - p.y) * ISO_COS * scale,
    y: cy + (p.x + p.y) * ISO_SIN * scale - p.z * scale,
  };
}

export function pointsToSvgString(points: readonly Point2D[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

export type FaceTone = 'top' | 'left' | 'right' | 'accent';

export interface PolyFace {
  readonly vertices: readonly Vec3[];
  readonly normal: Vec3;
  readonly tone: FaceTone;
}

export type PolyhedralSolidType = Exclude<SolidType, 'sphere' | 'cylinder' | 'cone'>;

export function isPolyhedralSolid(solid: SolidType): solid is PolyhedralSolidType {
  return solid !== 'sphere' && solid !== 'cylinder' && solid !== 'cone';
}

function makeFace(vertices: readonly Vec3[], tone?: FaceTone): PolyFace {
  const e1 = sub3(vertices[1], vertices[0]);
  const e2 = sub3(vertices[2], vertices[0]);
  let normal = normalize3(cross3(e1, e2));
  // Every polyhedron is convex and contains the origin, so orient normals strictly outward.
  const center = vertices.reduce(
    (acc, v) => ({
      x: acc.x + v.x / vertices.length,
      y: acc.y + v.y / vertices.length,
      z: acc.z + v.z / vertices.length,
    }),
    { x: 0, y: 0, z: 0 },
  );
  if (dot3(normal, center) < 0) {
    normal = scale3(normal, -1);
  }
  const resolvedTone: FaceTone =
    tone ??
    (normal.z > 0.65
      ? 'top'
      : normal.x > normal.y + 0.12
        ? 'right'
        : normal.y > normal.x + 0.12
          ? 'left'
          : 'accent');
  return { vertices, normal, tone: resolvedTone };
}

function buildBoxFaces(hx: number, hy: number, hz: number): readonly PolyFace[] {
  const v = (sx: number, sy: number, sz: number): Vec3 => ({
    x: sx * hx,
    y: sy * hy,
    z: sz * hz,
  });
  return [
    // Top (+z)
    makeFace([v(-1, -1, 1), v(-1, 1, 1), v(1, 1, 1), v(1, -1, 1)], 'top'),
    // Bottom (-z)
    makeFace([v(-1, -1, -1), v(1, -1, -1), v(1, 1, -1), v(-1, 1, -1)], 'right'),
    // Front-right (+x)
    makeFace([v(1, -1, -1), v(1, -1, 1), v(1, 1, 1), v(1, 1, -1)], 'right'),
    // Back-left (-x)
    makeFace([v(-1, -1, -1), v(-1, 1, -1), v(-1, 1, 1), v(-1, -1, 1)], 'left'),
    // Front-left (+y)
    makeFace([v(-1, 1, -1), v(1, 1, -1), v(1, 1, 1), v(-1, 1, 1)], 'left'),
    // Back-right (-y)
    makeFace([v(-1, -1, -1), v(-1, -1, 1), v(1, -1, 1), v(1, -1, -1)], 'right'),
  ];
}

function buildRegularPrismFaces(
  sides: number,
  radius: number,
  halfHeight: number,
  angleOffsetRad: number,
): readonly PolyFace[] {
  const topRing: Vec3[] = [];
  const bottomRing: Vec3[] = [];
  for (let i = 0; i < sides; i += 1) {
    const a = angleOffsetRad + (i * Math.PI * 2) / sides;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    topRing.push({ x, y, z: halfHeight });
    bottomRing.push({ x, y, z: -halfHeight });
  }

  const faces: PolyFace[] = [];
  // Top cap (+z outward)
  faces.push(makeFace(topRing, 'top'));
  // Bottom cap (-z outward)
  faces.push(makeFace([...bottomRing].reverse(), 'right'));

  for (let i = 0; i < sides; i += 1) {
    const next = (i + 1) % sides;
    faces.push(
      makeFace([bottomRing[i], bottomRing[next], topRing[next], topRing[i]]),
    );
  }
  return faces;
}

function buildSquarePyramidFaces(): readonly PolyFace[] {
  const hBase = -0.85;
  const apex: Vec3 = { x: 0, y: 0, z: 1.25 };
  const r = 1.15;
  const a: Vec3 = { x: r, y: r, z: hBase };
  const b: Vec3 = { x: -r, y: r, z: hBase };
  const c: Vec3 = { x: -r, y: -r, z: hBase };
  const d: Vec3 = { x: r, y: -r, z: hBase };

  return [
    // Base (-z outward)
    makeFace([a, d, c, b], 'right'),
    // Front-left face (+y outward)
    makeFace([b, a, apex], 'left'),
    // Front-right face (+x outward)
    makeFace([a, d, apex], 'right'),
    // Back-right face (-y outward)
    makeFace([d, c, apex], 'right'),
    // Back-left face (-x outward)
    makeFace([c, b, apex], 'left'),
  ];
}

export function buildPolyhedronFaces(solid: PolyhedralSolidType): readonly PolyFace[] {
  switch (solid) {
    case 'cube':
      return buildBoxFaces(1.0, 1.0, 1.0);
    case 'rectangular-box':
      return buildBoxFaces(1.42, 0.72, 0.76);
    case 'square-pyramid':
      return buildSquarePyramidFaces();
    case 'triangular-prism':
      // Base triangle oriented with one flat side facing front-left & apex toward back-right.
      return buildRegularPrismFaces(3, 1.22, 0.95, Math.PI / 6);
    case 'hexagonal-prism':
      return buildRegularPrismFaces(6, 1.12, 0.92, Math.PI / 6);
  }
}

/**
 * Compute the exact ordered 3D polygon where `dot(normal, p) = offset` slices
 * a convex polyhedron. Used both to draw the glowing dashed golden cut seam on
 * the 3D stage AND to mathematically verify every polyhedral scenario in tests!
 */
export function computePlanePolyhedronIntersection(
  solid: PolyhedralSolidType,
  plane: CutPlaneSpec,
): readonly Vec3[] {
  const faces = buildPolyhedronFaces(solid);
  const eps = 1e-5;
  const rawPoints: Vec3[] = [];

  for (const face of faces) {
    const verts = face.vertices;
    for (let i = 0; i < verts.length; i += 1) {
      const p1 = verts[i];
      const p2 = verts[(i + 1) % verts.length];
      const d1 = dot3(plane.normal, p1) - plane.offset;
      const d2 = dot3(plane.normal, p2) - plane.offset;

      if (Math.abs(d1) <= eps) {
        rawPoints.push(p1);
      }
      if ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) {
        const t = d1 / (d1 - d2);
        rawPoints.push({
          x: p1.x + (p2.x - p1.x) * t,
          y: p1.y + (p2.y - p1.y) * t,
          z: p1.z + (p2.z - p1.z) * t,
        });
      }
    }
  }

  // Deduplicate coinciding intersection vertices within epsilon.
  const unique: Vec3[] = [];
  for (const pt of rawPoints) {
    const dup = unique.some(
      (u) => Math.hypot(pt.x - u.x, pt.y - u.y, pt.z - u.z) < 1e-3,
    );
    if (!dup) unique.push(pt);
  }
  if (unique.length < 3) return unique;

  // Sort counterclockwise around the centroid in the plane's local (u, v) basis.
  const centroid = unique.reduce(
    (acc, p) => ({ x: acc.x + p.x / unique.length, y: acc.y + p.y / unique.length, z: acc.z + p.z / unique.length }),
    { x: 0, y: 0, z: 0 },
  );
  const { uAxis, vAxis } = planeBasis(plane);
  return [...unique].sort((a, b) => {
    const da = sub3(a, centroid);
    const db = sub3(b, centroid);
    const angA = Math.atan2(dot3(da, vAxis), dot3(da, uAxis));
    const angB = Math.atan2(dot3(db, vAxis), dot3(db, uAxis));
    return angA - angB;
  });
}

function planeBasis(plane: CutPlaneSpec): {
  readonly normalUnit: Vec3;
  readonly uAxis: Vec3;
  readonly vAxis: Vec3;
} {
  const normalUnit = normalize3(plane.normal);
  const hint =
    plane.sheetHintAxis ??
    (Math.abs(normalUnit.z) > 0.85 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 });
  let uAxis = cross3(hint, normalUnit);
  if (Math.hypot(uAxis.x, uAxis.y, uAxis.z) < 1e-4) {
    uAxis = cross3({ x: 0, y: 1, z: 0 }, normalUnit);
  }
  uAxis = normalize3(uAxis);
  const vAxis = normalize3(cross3(normalUnit, uAxis));
  return { normalUnit, uAxis, vAxis };
}

/** Build the 4 projected 2D corners of the translucent golden cutting sheet. */
export function projectCuttingSheetQuad(plane: CutPlaneSpec): readonly Point2D[] {
  const { normalUnit, uAxis, vAxis } = planeBasis(plane);
  const normLen = Math.hypot(plane.normal.x, plane.normal.y, plane.normal.z) || 1;
  const center = plane.sheetCenter ?? scale3(normalUnit, plane.offset / normLen);
  const hu = scale3(uAxis, plane.sheetHalfU);
  const hv = scale3(vAxis, plane.sheetHalfV);

  const corners: readonly Vec3[] = [
    add3(add3(center, scale3(hu, -1)), scale3(hv, -1)),
    add3(add3(center, hu), scale3(hv, -1)),
    add3(add3(center, hu), hv),
    add3(add3(center, scale3(hu, -1)), hv),
  ];
  return corners.map((c) => projectIso(c));
}

function clipPolygonHalfSpace(
  polygon: readonly Vec3[],
  normal: Vec3,
  offset: number,
  keepPositive: boolean,
): readonly Vec3[] {
  if (polygon.length === 0) return [];
  const sign = keepPositive ? 1 : -1;
  const eps = 1e-6;
  const out: Vec3[] = [];

  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const da = (dot3(normal, a) - offset) * sign;
    const db = (dot3(normal, b) - offset) * sign;
    const insideA = da >= -eps;
    const insideB = db >= -eps;

    if (insideA && insideB) {
      out.push(b);
    } else if (insideA && !insideB) {
      const t = da / (da - db);
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
    } else if (!insideA && insideB) {
      const t = da / (da - db);
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
      out.push(b);
    }
  }
  return out;
}

export interface ProjectedPolyFace {
  readonly key: string;
  readonly points: string;
  readonly tone: FaceTone;
  readonly depth: number;
}

export interface ProjectedEdge2D {
  readonly key: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface ProjectedPolyhedronScene {
  readonly farFaces: readonly ProjectedPolyFace[];
  readonly nearFaces: readonly ProjectedPolyFace[];
  readonly hiddenEdges: readonly ProjectedEdge2D[];
  readonly sheetPoints: string;
  readonly cutPolygonPoints: string;
  readonly visibleCutSegments: readonly ProjectedEdge2D[];
}

/**
 * Split a convex polyhedron across its cutting plane into `farFaces` (behind
 * the cutting plane from the camera's viewpoint) and `nearFaces` (in front of
 * the cutting plane), plus the projected golden sheet and intersection seam.
 */
export function projectPolyhedronScene(
  solid: PolyhedralSolidType,
  plane: CutPlaneSpec,
): ProjectedPolyhedronScene {
  const faces = buildPolyhedronFaces(solid);

  // Orient plane normal toward the camera so positive side = near camera.
  const towardCam = dot3(plane.normal, CAMERA_DIR) >= 0;
  const orientedNormal = towardCam ? plane.normal : scale3(plane.normal, -1);
  const orientedOffset = towardCam ? plane.offset : -plane.offset;

  const farFaces: ProjectedPolyFace[] = [];
  const nearFaces: ProjectedPolyFace[] = [];
  const hiddenEdges: ProjectedEdge2D[] = [];
  const visibleCutSegments: ProjectedEdge2D[] = [];

  faces.forEach((face, idx) => {
    const facingCam = dot3(face.normal, CAMERA_DIR) > 0.02;

    if (!facingCam) {
      // Collect faint structural hidden back-edges for crisp 3D volume readability.
      for (let i = 0; i < face.vertices.length; i += 1) {
        const p1 = projectIso(face.vertices[i]);
        const p2 = projectIso(face.vertices[(i + 1) % face.vertices.length]);
        hiddenEdges.push({
          key: `h-${idx}-${i}`,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
        });
      }
      return;
    }

    const farVerts = clipPolygonHalfSpace(
      face.vertices,
      orientedNormal,
      orientedOffset,
      false,
    );
    const nearVerts = clipPolygonHalfSpace(
      face.vertices,
      orientedNormal,
      orientedOffset,
      true,
    );

    if (farVerts.length >= 3) {
      const depth =
        farVerts.reduce((sum, v) => sum + dot3(v, CAMERA_DIR), 0) / farVerts.length;
      farFaces.push({
        key: `far-${idx}`,
        points: pointsToSvgString(farVerts.map((v) => projectIso(v))),
        tone: face.tone,
        depth,
      });
    }

    if (nearVerts.length >= 3) {
      const depth =
        nearVerts.reduce((sum, v) => sum + dot3(v, CAMERA_DIR), 0) / nearVerts.length;
      nearFaces.push({
        key: `near-${idx}`,
        points: pointsToSvgString(nearVerts.map((v) => projectIso(v))),
        tone: face.tone,
        depth,
      });
    }

    // Extract the intersection segment across this front-facing face for the crisp dashed cut seam.
    const hits: Vec3[] = [];
    for (let i = 0; i < face.vertices.length; i += 1) {
      const a = face.vertices[i];
      const b = face.vertices[(i + 1) % face.vertices.length];
      const da = dot3(orientedNormal, a) - orientedOffset;
      const db = dot3(orientedNormal, b) - orientedOffset;
      if (Math.abs(da) < 1e-4) {
        hits.push(a);
      } else if ((da > 1e-4 && db < -1e-4) || (da < -1e-4 && db > 1e-4)) {
        const t = da / (da - db);
        hits.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
        });
      }
    }
    const dedupHits: Vec3[] = [];
    for (const h of hits) {
      if (!dedupHits.some((u) => Math.hypot(h.x - u.x, h.y - u.y, h.z - u.z) < 1e-3)) {
        dedupHits.push(h);
      }
    }
    if (dedupHits.length >= 2) {
      const p1 = projectIso(dedupHits[0]);
      const p2 = projectIso(dedupHits[1]);
      visibleCutSegments.push({
        key: `cut-${idx}`,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
      });
    }
  });

  farFaces.sort((a, b) => a.depth - b.depth);
  nearFaces.sort((a, b) => a.depth - b.depth);

  const sheetQuad = projectCuttingSheetQuad(plane);
  const intersectionVerts = computePlanePolyhedronIntersection(solid, plane);

  return {
    farFaces,
    nearFaces,
    hiddenEdges,
    sheetPoints: pointsToSvgString(sheetQuad),
    cutPolygonPoints: pointsToSvgString(intersectionVerts.map((v) => projectIso(v))),
    visibleCutSegments,
  };
}
