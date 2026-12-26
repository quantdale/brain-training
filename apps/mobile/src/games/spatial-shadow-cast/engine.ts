/**
 * Shadow Cast — deterministic 3D-to-2D Orthographic Projection engine.
 *
 * Every sculpture lives on a 3x3 plinth (`heights[r][c]` in `0..3`), where every
 * elevated cube is gravity-supported from `z = 0` to `h - 1` and strictly
 * occlusion-free in isometric projection (`isSculptureUnambiguous`).
 *
 * Exact orthographic shadow projections (`projectShadow(heights, view)`):
 *  - `top`   (`TOP VIEW`):   cell `(r, c)` filled iff `heights[r][c] > 0`.
 *  - `front` (`FRONT VIEW`): cell `(2 - z, c)` filled iff `max_r(heights[r][c]) > z`.
 *  - `right` (`SIDE VIEW`):  cell `(2 - z, r)` filled iff `max_c(heights[r][c]) > z`.
 */
import {
  assertExhaustive,
  createRng,
  type DifficultyLevel,
} from '@/sdk';
import {
  computeAdaptiveChallengeRating,
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'spatial-shadow-cast';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const GRID_SIZE = 3;
export const MAX_VOXEL_HEIGHT = 3;
export const STAGE_VIEWBOX_WIDTH = 320;
export const STAGE_VIEWBOX_HEIGHT = 240;

/** 3x3 integer heightmap indexed as `heights[row][col]` (back-to-front, left-to-right). */
export type HeightMap = readonly (readonly number[])[];

/** Active orthographic viewing direction. */
export type ProjectionView = 'top' | 'front' | 'right';

/** 3x3 boolean orthographic silhouette grid indexed as `grid[row][col]`. */
export type ShadowGrid = readonly (readonly boolean[])[];

/** Distractor generation profile controlling lure tightness. */
export type DistractorLureMode =
  | 'basic'
  | 'mixed'
  | 'mirror-wrong-view'
  | 'tight-1-off'
  | 'asymmetric-tight';

export interface ShadowCastAdaptiveLevelConfig {
  readonly level: number;
  readonly views: readonly ProjectionView[];
  readonly maxHeight: number;
  readonly minCubes: number;
  readonly maxCubes: number;
  readonly requireFullHeight: boolean;
  readonly requireAsymmetric: boolean;
  readonly lureMode: DistractorLureMode;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const SHADOW_CAST_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 2-up / 1-down dynamic adaptive staircase for Shadow Cast.
 */
export const SHADOW_CAST_ADAPTIVE_LEVELS: readonly ShadowCastAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      views: ['top'],
      maxHeight: 2,
      minCubes: 4,
      maxCubes: 6,
      requireFullHeight: false,
      requireAsymmetric: false,
      lureMode: 'basic',
      roundTimeMs: 13000,
      challengeRating: 0.16,
    },
    {
      level: 1,
      views: ['top', 'front'],
      maxHeight: 2,
      minCubes: 5,
      maxCubes: 7,
      requireFullHeight: false,
      requireAsymmetric: false,
      lureMode: 'basic',
      roundTimeMs: 13000,
      challengeRating: 0.30,
    },
    {
      level: 2,
      views: ['top', 'front', 'right'],
      maxHeight: 2,
      minCubes: 6,
      maxCubes: 9,
      requireFullHeight: false,
      requireAsymmetric: false,
      lureMode: 'mixed',
      roundTimeMs: 13000,
      challengeRating: 0.46,
    },
    {
      level: 3,
      views: ['front', 'right'],
      maxHeight: 3,
      minCubes: 7,
      maxCubes: 11,
      requireFullHeight: false,
      requireAsymmetric: false,
      lureMode: 'mixed',
      roundTimeMs: 12500,
      challengeRating: 0.62,
    },
    {
      level: 4,
      views: ['top', 'front', 'right'],
      maxHeight: 3,
      minCubes: 8,
      maxCubes: 12,
      requireFullHeight: false,
      requireAsymmetric: true,
      lureMode: 'mirror-wrong-view',
      roundTimeMs: 12000,
      challengeRating: 0.76,
    },
    {
      level: 5,
      views: ['front', 'right'],
      maxHeight: 3,
      minCubes: 9,
      maxCubes: 14,
      requireFullHeight: true,
      requireAsymmetric: true,
      lureMode: 'tight-1-off',
      roundTimeMs: 11500,
      challengeRating: 0.88,
    },
    {
      level: 6,
      views: ['top', 'front', 'right'],
      maxHeight: 3,
      minCubes: 10,
      maxCubes: 16,
      requireFullHeight: true,
      requireAsymmetric: true,
      lureMode: 'asymmetric-tight',
      roundTimeMs: 10500,
      challengeRating: 1.0,
    },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly views: readonly ProjectionView[];
  readonly maxHeight: number;
  readonly minCubes: number;
  readonly maxCubes: number;
  readonly requireFullHeight: boolean;
  readonly requireAsymmetric: boolean;
  readonly lureMode: DistractorLureMode;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export interface ShadowCastRound {
  readonly index: number;
  readonly heights: HeightMap;
  readonly view: ProjectionView;
  readonly totalCubes: number;
  readonly maxHeight: number;
  readonly correctShadow: ShadowGrid;
  readonly correctSignature: string;
  /** Four strictly distinct 3x3 shadow grids. */
  readonly choices: readonly ShadowGrid[];
  readonly choiceSignatures: readonly string[];
  readonly correctChoiceIndex: number;
  readonly timeLimitMs: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctChoiceIndex: number;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface ShadowCastSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly topCorrect: number;
  readonly frontCorrect: number;
  readonly rightCorrect: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type ShadowCastPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface ShadowCastState {
  readonly phase: ShadowCastPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly ShadowCastRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: ShadowCastSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type ShadowCastAction =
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

export interface ProjectedCube {
  readonly key: string;
  readonly row: number;
  readonly col: number;
  readonly z: number;
  readonly isTopOfColumn: boolean;
  readonly topPoints: string;
  readonly leftPoints: string;
  readonly rightPoints: string;
  readonly topRimPath: string;
}

export interface ProjectedPlinthTile {
  readonly key: string;
  readonly row: number;
  readonly col: number;
  readonly points: string;
  readonly occupied: boolean;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface ProjectedAxisGuides {
  /** Front-left plinth edge segment (`r = rows`, `c = 0..cols`). */
  readonly frontEdgeStart: Point2D;
  readonly frontEdgeEnd: Point2D;
  /** Front-right plinth edge segment (`c = cols`, `r = 0..rows`). */
  readonly rightEdgeStart: Point2D;
  readonly rightEdgeEnd: Point2D;
  /** Top-down golden sunbeam arrow tail and tip. */
  readonly topArrowStart: Point2D;
  readonly topArrowEnd: Point2D;
  /** Front-left golden sunbeam arrow tail and tip (pointing up-right into the plinth). */
  readonly frontArrowStart: Point2D;
  readonly frontArrowEnd: Point2D;
  /** Front-right golden sunbeam arrow tail and tip (pointing up-left into the plinth). */
  readonly rightArrowStart: Point2D;
  readonly rightArrowEnd: Point2D;
}

export interface ProjectedTowerGeometry {
  readonly plinthTiles: readonly ProjectedPlinthTile[];
  readonly cubes: readonly ProjectedCube[];
  readonly unitSize: number;
  readonly axisGuides: ProjectedAxisGuides;
}

export function viewDisplayLabel(view: ProjectionView): string {
  switch (view) {
    case 'top':
      return 'TOP VIEW';
    case 'front':
      return 'FRONT VIEW';
    case 'right':
      return 'SIDE VIEW';
  }
}

export function viewStageBadgeLabel(view: ProjectionView): string {
  switch (view) {
    case 'top':
      return 'TOP ↓';
    case 'front':
      return 'FRONT ↗';
    case 'right':
      return 'SIDE ↖';
  }
}

export function createShadowCastStaircase(
  initialLevel = SHADOW_CAST_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: SHADOW_CAST_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getShadowCastAdaptiveLevel(level: number): ShadowCastAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(SHADOW_CAST_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return SHADOW_CAST_ADAPTIVE_LEVELS[clamped];
}

export function stepShadowCastAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeShadowCastAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getShadowCastAdaptiveLevel(settledLevel).challengeRating;
  const maxTier = SHADOW_CAST_ADAPTIVE_LEVELS.length - 1;
  const staircaseNormalized = computeAdaptiveChallengeRating(settledLevel, 0, maxTier);
  const blendedSettled = settled * 0.85 + (0.16 + staircaseNormalized * 0.84) * 0.15;
  if (levelsHistory.length === 0) return clamp01(Math.round(blendedSettled * 1000) / 1000);
  const historyAvg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getShadowCastAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((blendedSettled * 0.65 + historyAvg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        views: ['top', 'front'],
        maxHeight: 2,
        minCubes: 4,
        maxCubes: 7,
        requireFullHeight: false,
        requireAsymmetric: false,
        lureMode: 'basic',
        roundTimeMs: 13000,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        views: ['top', 'front', 'right'],
        maxHeight: 3,
        minCubes: 6,
        maxCubes: 10,
        requireFullHeight: false,
        requireAsymmetric: false,
        lureMode: 'mixed',
        roundTimeMs: 13000,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        views: ['top', 'front', 'right'],
        maxHeight: 3,
        minCubes: 8,
        maxCubes: 13,
        requireFullHeight: false,
        requireAsymmetric: true,
        lureMode: 'mirror-wrong-view',
        roundTimeMs: 12000,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        views: ['top', 'front', 'right'],
        maxHeight: 3,
        minCubes: 10,
        maxCubes: 16,
        requireFullHeight: true,
        requireAsymmetric: true,
        lureMode: 'asymmetric-tight',
        roundTimeMs: 10500,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getShadowCastAdaptiveLevel(SHADOW_CAST_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        views: start.views,
        maxHeight: start.maxHeight,
        minCubes: start.minCubes,
        maxCubes: start.maxCubes,
        requireFullHeight: start.requireFullHeight,
        requireAsymmetric: start.requireAsymmetric,
        lureMode: start.lureMode,
        roundTimeMs: start.roundTimeMs,
        challengeRating: start.challengeRating,
      };
    }
  }
}

/** Exact total number of cubes in a heightmap. */
export function sumHeightMap(heights: HeightMap): number {
  let total = 0;
  for (let r = 0; r < heights.length; r += 1) {
    const row = heights[r];
    for (let c = 0; c < row.length; c += 1) {
      total += row[c];
    }
  }
  return total;
}

/** Maximum column height present in a heightmap. */
export function maxHeightOf(heights: HeightMap): number {
  let peak = 0;
  for (let r = 0; r < heights.length; r += 1) {
    const row = heights[r];
    for (let c = 0; c < row.length; c += 1) {
      if (row[c] > peak) peak = row[c];
    }
  }
  return peak;
}

/** Serialize a 3x3 heightmap into a canonical string for duplicate avoidance. */
export function heightMapSignature(heights: HeightMap): string {
  return heights.map((row) => row.join('')).join('/');
}

/**
 * Canonical bijective signature for a 3x3 boolean shadow grid (e.g. `"110/100/100"`).
 */
export function shadowSignature(grid: ShadowGrid): string {
  return grid
    .map((row) => row.map((filled) => (filled ? '1' : '0')).join(''))
    .join('/');
}

/** Count filled cells in a shadow grid. */
export function countShadowCells(grid: ShadowGrid): number {
  let count = 0;
  for (let r = 0; r < grid.length; r += 1) {
    for (let c = 0; c < grid[r].length; c += 1) {
      if (grid[r][c]) count += 1;
    }
  }
  return count;
}

/**
 * Exact 3D-to-2D orthographic shadow projection onto a 3x3 boolean grid:
 *  - `top`:   cell `(r, c)` is filled iff `heights[r][c] > 0`.
 *  - `front`: cell `(2 - z, c)` is filled iff `max_r(heights[r][c]) > z`.
 *  - `right`: cell `(2 - z, r)` is filled iff `max_c(heights[r][c]) > z`.
 */
export function projectShadow(heights: HeightMap, view: ProjectionView): ShadowGrid {
  const rows = GRID_SIZE;
  const cols = GRID_SIZE;

  if (view === 'top') {
    const out: boolean[][] = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => (heights[r]?.[c] ?? 0) > 0),
    );
    return out;
  }

  if (view === 'front') {
    const colMax = [0, 0, 0];
    for (let c = 0; c < cols; c += 1) {
      let best = 0;
      for (let r = 0; r < rows; r += 1) {
        const h = heights[r]?.[c] ?? 0;
        if (h > best) best = h;
      }
      colMax[c] = best;
    }
    const out: boolean[][] = Array.from({ length: GRID_SIZE }, () => [false, false, false]);
    for (let z = 0; z < GRID_SIZE; z += 1) {
      const gridRow = GRID_SIZE - 1 - z;
      for (let c = 0; c < cols; c += 1) {
        out[gridRow][c] = colMax[c] > z;
      }
    }
    return out;
  }

  // `right` (`SIDE VIEW`): cell `(2 - z, r)` is filled iff `max_c(heights[r][c]) > z`.
  const rowMax = [0, 0, 0];
  for (let r = 0; r < rows; r += 1) {
    let best = 0;
    for (let c = 0; c < cols; c += 1) {
      const h = heights[r]?.[c] ?? 0;
      if (h > best) best = h;
    }
    rowMax[r] = best;
  }
  const out: boolean[][] = Array.from({ length: GRID_SIZE }, () => [false, false, false]);
  for (let z = 0; z < GRID_SIZE; z += 1) {
    const gridRow = GRID_SIZE - 1 - z;
    for (let r = 0; r < rows; r += 1) {
      out[gridRow][r] = rowMax[r] > z;
    }
  }
  return out;
}

/**
 * Exact isometric top-face visibility check for an occupied column `(r, c)`.
 * True iff zero cubes along the three front occlusion rays cover any part of
 * column `(r, c)`'s top diamond.
 */
export function isColumnTopVisible(heights: HeightMap, r: number, c: number): boolean {
  const rows = heights.length;
  if (rows === 0 || r < 0 || r >= rows) return false;
  const cols = heights[r].length;
  if (c < 0 || c >= cols) return false;

  const h = heights[r][c];
  if (h <= 0) return false;

  for (let k = 1; r + k < rows && c + k < cols; k += 1) {
    if (heights[r + k][c + k] >= h + k) return false;
  }
  for (let k = 0; r + 1 + k < rows && c + k < cols; k += 1) {
    if (heights[r + 1 + k][c + k] > h + k) return false;
  }
  for (let k = 0; r + k < rows && c + 1 + k < cols; k += 1) {
    if (heights[r + k][c + 1 + k] > h + k) return false;
  }
  return true;
}

/**
 * Verifies the Zero-Ambiguity Gravity & Visibility invariant on a 3x3 sculpture:
 * 1. Valid 3x3 integer heightmap with values in `0..3` and at least 1 cube.
 * 2. Every elevated cube is gravity-supported (guaranteed by heightmap columns `0..h-1`).
 * 3. Every occupied column's top face is 100% unoccluded (`isColumnTopVisible`).
 * 4. Every empty cell `(r, c)` has zero diagonal occlusion and is never hidden
 *    behind front walls on both sides, so a player can tell with 100% certainty
 *    that no hidden cube sits behind taller blocks.
 */
export function isSculptureUnambiguous(heights: HeightMap): boolean {
  if (heights.length !== GRID_SIZE) return false;
  let total = 0;

  for (let r = 0; r < GRID_SIZE; r += 1) {
    if (heights[r].length !== GRID_SIZE) return false;
    for (let c = 0; c < GRID_SIZE; c += 1) {
      const h = heights[r][c];
      if (!Number.isInteger(h) || h < 0 || h > MAX_VOXEL_HEIGHT) return false;
      total += h;

      if (h > 0) {
        if (!isColumnTopVisible(heights, r, c)) return false;
      } else {
        // Check that no diagonal column hides a hypothetical height-1 block at `(r, c)`.
        for (let k = 1; r + k < GRID_SIZE && c + k < GRID_SIZE; k += 1) {
          if (heights[r + k][c + k] >= 1 + k) return false;
        }
        let leftRayBlocked = false;
        for (let k = 0; r + 1 + k < GRID_SIZE && c + k < GRID_SIZE; k += 1) {
          if (heights[r + 1 + k][c + k] >= 2 + k) {
            leftRayBlocked = true;
            break;
          }
        }
        let rightRayBlocked = false;
        for (let k = 0; r + k < GRID_SIZE && c + 1 + k < GRID_SIZE; k += 1) {
          if (heights[r + k][c + 1 + k] >= 2 + k) {
            rightRayBlocked = true;
            break;
          }
        }
        if (leftRayBlocked && rightRayBlocked) return false;
        if (leftRayBlocked && c + 1 < GRID_SIZE && heights[r][c + 1] > 0) return false;
        if (rightRayBlocked && r + 1 < GRID_SIZE && heights[r + 1][c] > 0) return false;
      }
    }
  }

  return total > 0;
}

type ShadowRng = ReturnType<typeof createRng>;

function cloneHeightMap(heights: HeightMap): number[][] {
  return heights.map((row) => [...row]);
}

/** Fallback weakly-terraced plane-partition generator (always succeeds for 1..27 cubes). */
function generateTerracedFallback(
  rng: ShadowRng,
  maxHeight: number,
  targetCubes: number,
): HeightMap {
  const grid: number[][] = Array.from({ length: GRID_SIZE }, () => [0, 0, 0]);
  let placed = 0;

  if (maxHeight >= 2 && targetCubes >= maxHeight + 1) {
    grid[0][0] = maxHeight;
    placed = maxHeight;
  }

  while (placed < targetCubes) {
    const addable: { r: number; c: number }[] = [];
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        const h = grid[r][c];
        if (h >= maxHeight) continue;
        if (r > 0 && grid[r - 1][c] <= h) continue;
        if (c > 0 && grid[r][c - 1] <= h) continue;
        addable.push({ r, c });
      }
    }
    if (addable.length === 0) break;
    const picked = rng.pick(addable);
    grid[picked.r][picked.c] += 1;
    placed += 1;
  }

  return grid;
}

function isSculptureAsymmetric(heights: HeightMap): boolean {
  const frontSig = shadowSignature(projectShadow(heights, 'front'));
  const rightSig = shadowSignature(projectShadow(heights, 'right'));
  const topGrid = projectShadow(heights, 'top');
  const topMirror = flipHorizontal(topGrid);
  return frontSig !== rightSig || shadowSignature(topGrid) !== shadowSignature(topMirror);
}

/**
 * Generate a deterministic, 100% unambiguous 3x3 voxel sculpture whose cube count
 * falls inside `[minCubes, maxCubes]` and max height `<= maxHeight`.
 */
export function generateUnambiguousSculpture(
  rng: ShadowRng,
  options: {
    readonly maxHeight: number;
    readonly minCubes: number;
    readonly maxCubes: number;
    readonly requireFullHeight?: boolean;
    readonly requireAsymmetric?: boolean;
    readonly avoidHeightSignature?: string | null;
  },
): HeightMap {
  const maxHeight = Math.max(1, Math.min(MAX_VOXEL_HEIGHT, Math.round(options.maxHeight)));
  const capacity = GRID_SIZE * GRID_SIZE * maxHeight;
  const safeMin = Math.max(1, Math.min(options.minCubes, capacity));
  const safeMax = Math.max(safeMin, Math.min(options.maxCubes, capacity));
  const requireFullHeight = Boolean(options.requireFullHeight && safeMax >= maxHeight);
  const requireAsymmetric = Boolean(options.requireAsymmetric);

  type Archetype = 'terraced' | 'back-center-ridge' | 'right-spire' | 'left-spire' | 'courtyard';
  const archetypes: readonly Archetype[] = [
    'terraced',
    'back-center-ridge',
    'right-spire',
    'left-spire',
    'courtyard',
  ];

  let bestCandidate: HeightMap | null = null;

  for (let attempt = 0; attempt < 28; attempt += 1) {
    const targetCubes = rng.nextIntRange(safeMin, safeMax + 1);
    const archetype = archetypes[(attempt + rng.nextInt(archetypes.length)) % archetypes.length];
    const grid: number[][] = Array.from({ length: GRID_SIZE }, () => [0, 0, 0]);
    let placed = 0;

    // Seed an architectural anchor matching the chosen archetype so shadows peak
    // across left, center, and right columns instead of always sloping left-to-right.
    const seedApexHeight = requireFullHeight
      ? maxHeight
      : rng.nextIntRange(Math.min(maxHeight, 2), maxHeight + 1);

    if (archetype === 'back-center-ridge' && targetCubes >= seedApexHeight + 1) {
      grid[0][1] = seedApexHeight;
      placed = seedApexHeight;
    } else if (archetype === 'right-spire' && targetCubes >= seedApexHeight + 1) {
      grid[0][2] = seedApexHeight;
      placed = seedApexHeight;
    } else if (archetype === 'left-spire' && targetCubes >= seedApexHeight + 1) {
      grid[1][0] = seedApexHeight;
      placed = seedApexHeight;
    } else if (archetype === 'terraced' && targetCubes >= seedApexHeight + 1) {
      grid[0][0] = seedApexHeight;
      placed = seedApexHeight;
    }

    while (placed < targetCubes) {
      const candidates: { r: number; c: number; weight: number }[] = [];
      for (let r = 0; r < GRID_SIZE; r += 1) {
        for (let c = 0; c < GRID_SIZE; c += 1) {
          const h = grid[r][c];
          if (h >= maxHeight) continue;
          const trial = cloneHeightMap(grid);
          trial[r][c] = h + 1;
          if (!isSculptureUnambiguous(trial)) continue;

          let weight = 10;
          if (archetype === 'courtyard') {
            weight = r === 1 && c === 1 ? 2 : h === 0 ? 18 : 7;
          } else if (archetype === 'back-center-ridge') {
            weight = c === 0 ? 3 : 14 + (c === 1 ? 5 : 0);
          } else if (archetype === 'right-spire') {
            weight = c === 2 ? 18 : c === 1 ? 10 : 3;
          } else if (archetype === 'left-spire') {
            weight = r >= 1 && c === 0 ? 16 : r === 0 && c === 2 ? 4 : 9;
          } else {
            weight = 12 + (h === 0 ? 4 : 0) - (r + c);
          }

          if (requireFullHeight && h + 1 === maxHeight && maxHeightOf(grid) < maxHeight) {
            weight += 24;
          }
          candidates.push({ r, c, weight: Math.max(1, weight) });
        }
      }

      if (candidates.length === 0) break;

      let totalWeight = 0;
      for (let i = 0; i < candidates.length; i += 1) {
        totalWeight += candidates[i].weight;
      }
      let roll = rng.next() * totalWeight;
      let picked = candidates[candidates.length - 1];
      for (let i = 0; i < candidates.length; i += 1) {
        roll -= candidates[i].weight;
        if (roll <= 0) {
          picked = candidates[i];
          break;
        }
      }
      grid[picked.r][picked.c] += 1;
      placed += 1;
    }

    if (placed < safeMin || placed > safeMax || !isSculptureUnambiguous(grid)) {
      continue;
    }

    bestCandidate = grid;

    const sig = heightMapSignature(grid);
    if (options.avoidHeightSignature && sig === options.avoidHeightSignature) {
      continue;
    }
    if (requireFullHeight && maxHeightOf(grid) < maxHeight) {
      continue;
    }
    if (requireAsymmetric && !isSculptureAsymmetric(grid)) {
      continue;
    }

    return grid;
  }

  if (bestCandidate && isSculptureUnambiguous(bestCandidate)) {
    return bestCandidate;
  }

  const fallbackTarget = rng.nextIntRange(safeMin, safeMax + 1);
  return generateTerracedFallback(rng, maxHeight, fallbackTarget);
}

function flipHorizontal(grid: ShadowGrid): ShadowGrid {
  return grid.map((row) => [...row].reverse());
}

function flipVertical(grid: ShadowGrid): ShadowGrid {
  return [...grid].reverse().map((row) => [...row]);
}

function transposeGrid(grid: ShadowGrid): ShadowGrid {
  return Array.from({ length: GRID_SIZE }, (_, r) =>
    Array.from({ length: GRID_SIZE }, (_, c) => grid[c][r]),
  );
}

function rotate90Cw(grid: ShadowGrid): ShadowGrid {
  return Array.from({ length: GRID_SIZE }, (_, r) =>
    Array.from({ length: GRID_SIZE }, (_, c) => grid[GRID_SIZE - 1 - c][r]),
  );
}

function profileToElevationShadow(profile: readonly number[]): ShadowGrid {
  return Array.from({ length: GRID_SIZE }, (_, gridRow) => {
    const z = GRID_SIZE - 1 - gridRow;
    return [profile[0] > z, profile[1] > z, profile[2] > z];
  });
}

function elevationShadowToProfile(grid: ShadowGrid): [number, number, number] {
  const profile: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < GRID_SIZE; c += 1) {
    let h = 0;
    for (let z = 0; z < GRID_SIZE; z += 1) {
      if (grid[GRID_SIZE - 1 - z][c]) {
        h = z + 1;
      }
    }
    profile[c] = h;
  }
  return profile;
}

/**
 * Build 4 strictly distinct 3x3 shadow grids (1 exact + 3 plausible distractors),
 * shuffled deterministically via `rng`.
 *
 * For `front`/`right` views, EVERY distractor is gravity-supported (bottom-aligned)
 * so players can never cheat by discarding floating squares.
 */
export function buildShadowChoices(
  rng: ShadowRng,
  heights: HeightMap,
  view: ProjectionView,
  lureMode: DistractorLureMode,
): {
  readonly choices: readonly ShadowGrid[];
  readonly choiceSignatures: readonly string[];
  readonly correctChoiceIndex: number;
} {
  const correctShadow = projectShadow(heights, view);
  const correctSig = shadowSignature(correctShadow);

  const selected: ShadowGrid[] = [correctShadow];
  const seen = new Set<string>([correctSig]);

  const tryAdd = (candidate: ShadowGrid): boolean => {
    if (selected.length >= 4) return false;
    if (countShadowCells(candidate) === 0) return false;
    const sig = shadowSignature(candidate);
    if (seen.has(sig)) return false;
    seen.add(sig);
    selected.push(candidate);
    return true;
  };

  const addPool = (pool: readonly ShadowGrid[], limit = 4) => {
    const shuffled = rng.shuffle([...pool]);
    let added = 0;
    for (let i = 0; i < shuffled.length && selected.length < 4 && added < limit; i += 1) {
      if (tryAdd(shuffled[i])) {
        added += 1;
      }
    }
  };

  if (view === 'front' || view === 'right') {
    const otherElevationView: ProjectionView = view === 'front' ? 'right' : 'front';
    const wrongViewShadow = projectShadow(heights, otherElevationView);
    const mirroredShadow = flipHorizontal(correctShadow);
    const profile = elevationShadowToProfile(correctShadow);

    // 1-cell-off gravity-supported silhouettes (adjust one column by ±1).
    const oneCellOff: ShadowGrid[] = [];
    for (let c = 0; c < GRID_SIZE; c += 1) {
      if (profile[c] + 1 <= MAX_VOXEL_HEIGHT) {
        const next = [...profile];
        next[c] += 1;
        oneCellOff.push(profileToElevationShadow(next));
      }
      if (profile[c] - 1 >= 0) {
        const next = [...profile];
        next[c] -= 1;
        oneCellOff.push(profileToElevationShadow(next));
      }
    }

    // Column-swap permutations (same heights, different order).
    const swapped: ShadowGrid[] = [
      profileToElevationShadow([profile[1], profile[0], profile[2]]),
      profileToElevationShadow([profile[0], profile[2], profile[1]]),
      profileToElevationShadow([profile[2], profile[0], profile[1]]),
      profileToElevationShadow([profile[1], profile[2], profile[0]]),
    ];

    // 2-cell-off fallback pool across all 63 non-empty bottom-aligned silhouettes.
    const twoCellOff: ShadowGrid[] = [];
    for (let a = 0; a <= MAX_VOXEL_HEIGHT; a += 1) {
      for (let b = 0; b <= MAX_VOXEL_HEIGHT; b += 1) {
        for (let c = 0; c <= MAX_VOXEL_HEIGHT; c += 1) {
          if (a + b + c === 0) continue;
          const dist =
            Math.abs(a - profile[0]) + Math.abs(b - profile[1]) + Math.abs(c - profile[2]);
          if (dist === 2) {
            twoCellOff.push(profileToElevationShadow([a, b, c]));
          }
        }
      }
    }

    if (lureMode === 'tight-1-off' || lureMode === 'asymmetric-tight') {
      addPool(oneCellOff, 2);
      addPool([mirroredShadow, wrongViewShadow], 2);
      addPool(oneCellOff, 4);
      addPool(swapped, 4);
    } else if (lureMode === 'mirror-wrong-view') {
      addPool([mirroredShadow, wrongViewShadow], 2);
      addPool(oneCellOff, 3);
      addPool(swapped, 4);
    } else if (lureMode === 'mixed') {
      addPool([wrongViewShadow, mirroredShadow], 1);
      addPool(oneCellOff, 2);
      addPool(swapped, 2);
      addPool(oneCellOff, 4);
    } else {
      addPool(oneCellOff, 2);
      addPool(swapped, 2);
      addPool([mirroredShadow, wrongViewShadow], 2);
    }

    addPool(twoCellOff, 4);

    // Deterministic exhaustive fallback over all non-empty elevation silhouettes.
    for (let a = 0; a <= MAX_VOXEL_HEIGHT && selected.length < 4; a += 1) {
      for (let b = 0; b <= MAX_VOXEL_HEIGHT && selected.length < 4; b += 1) {
        for (let c = 0; c <= MAX_VOXEL_HEIGHT && selected.length < 4; c += 1) {
          if (a + b + c === 0) continue;
          tryAdd(profileToElevationShadow([a, b, c]));
        }
      }
    }
  } else {
    // `top` view distractors: mirrors/rotations, wrong-view silhouettes, and 1-cell-off mutations.
    const transforms: ShadowGrid[] = [
      flipHorizontal(correctShadow),
      flipVertical(correctShadow),
      transposeGrid(correctShadow),
      rotate90Cw(correctShadow),
      rotate90Cw(rotate90Cw(correctShadow)),
      rotate90Cw(rotate90Cw(rotate90Cw(correctShadow))),
    ];
    const wrongViews: ShadowGrid[] = [
      projectShadow(heights, 'front'),
      projectShadow(heights, 'right'),
    ];

    const oneCellOff: ShadowGrid[] = [];
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        const next = correctShadow.map((row) => [...row]);
        next[r][c] = !next[r][c];
        if (countShadowCells(next) > 0) {
          oneCellOff.push(next);
        }
      }
    }

    if (lureMode === 'mirror-wrong-view') {
      addPool(wrongViews, 1);
      addPool(transforms, 1);
      addPool(oneCellOff, 4);
    } else if (lureMode === 'tight-1-off' || lureMode === 'asymmetric-tight') {
      addPool(oneCellOff, 2);
      addPool(transforms, 1);
      addPool(wrongViews, 1);
      addPool(oneCellOff, 4);
    } else if (lureMode === 'mixed') {
      addPool(transforms, 1);
      addPool(oneCellOff, 2);
      addPool(wrongViews, 1);
      addPool(oneCellOff, 4);
    } else {
      addPool(oneCellOff, 2);
      addPool(transforms, 2);
      addPool(oneCellOff, 4);
    }

    // Deterministic fallback: toggle pairs of cells if still < 4.
    for (let idx = 1; idx < 512 && selected.length < 4; idx += 1) {
      const candidate: boolean[][] = Array.from({ length: GRID_SIZE }, (_, r) =>
        Array.from({ length: GRID_SIZE }, (_, c) => Boolean((idx >> (r * GRID_SIZE + c)) & 1)),
      );
      tryAdd(candidate);
    }
  }

  const shuffled = rng.shuffle(selected);
  const choiceSignatures = shuffled.map(shadowSignature);
  const correctChoiceIndex = choiceSignatures.indexOf(correctSig);

  return {
    choices: shuffled,
    choiceSignatures,
    correctChoiceIndex,
  };
}

/**
 * Project a 3x3 heightmap into centered, auto-scaled SVG polygons in strict
 * painter's algorithm back-to-front order (`row` asc, `col` asc, `z` asc),
 * along with golden directional axis guide anchors on the plinth.
 */
export function projectTowerGeometry(
  heights: HeightMap,
  viewWidth = STAGE_VIEWBOX_WIDTH,
  viewHeight = STAGE_VIEWBOX_HEIGHT,
): ProjectedTowerGeometry {
  const rows = heights.length;
  const cols = rows > 0 ? heights[0].length : 0;
  if (rows === 0 || cols === 0) {
    const origin = { x: viewWidth / 2, y: viewHeight / 2 };
    return {
      plinthTiles: [],
      cubes: [],
      unitSize: 20,
      axisGuides: {
        frontEdgeStart: origin,
        frontEdgeEnd: origin,
        rightEdgeStart: origin,
        rightEdgeEnd: origin,
        topArrowStart: origin,
        topArrowEnd: origin,
        frontArrowStart: origin,
        frontArrowEnd: origin,
        rightArrowStart: origin,
        rightArrowEnd: origin,
      },
    };
  }

  const unitHalfW = 0.8660254;
  const unitHalfH = 0.5;
  const unitDepth = 1.0;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const extendBounds = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) {
      const gx = (c - r) * unitHalfW;
      const gy = (c + r) * unitHalfH;
      extendBounds(gx, gy);
    }
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const h = heights[r][c];
      if (h <= 0) continue;
      const cx = (c - r) * unitHalfW;
      const topCy = (c + r + 1) * unitHalfH - h * unitDepth;
      const botCy = (c + r + 1) * unitHalfH;
      extendBounds(cx - unitHalfW, topCy - unitHalfH);
      extendBounds(cx + unitHalfW, botCy + unitHalfH);
    }
  }

  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxY - minY);
  const padX = 48;
  const padY = 38;
  const scaleX = (viewWidth - padX * 2) / rawW;
  const scaleY = (viewHeight - padY * 2) / rawH;
  const unitSize = Math.min(30, Math.max(13, Math.min(scaleX, scaleY)));

  const halfW = unitHalfW * unitSize;
  const halfH = unitHalfH * unitSize;
  const depth = unitDepth * unitSize;

  const contentCenterX = ((minX + maxX) / 2) * unitSize;
  const contentCenterY = ((minY + maxY) / 2) * unitSize;
  const offsetX = viewWidth / 2 - contentCenterX;
  const offsetY = viewHeight / 2 - contentCenterY + 6;

  const fmt = (n: number) => n.toFixed(1);

  const plinthTiles: ProjectedPlinthTile[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const cx = offsetX + (c - r) * halfW;
      const cy = offsetY + (c + r + 1) * halfH;
      const points = [
        `${fmt(cx)},${fmt(cy - halfH)}`,
        `${fmt(cx + halfW)},${fmt(cy)}`,
        `${fmt(cx)},${fmt(cy + halfH)}`,
        `${fmt(cx - halfW)},${fmt(cy)}`,
      ].join(' ');
      plinthTiles.push({
        key: `plinth-${r}-${c}`,
        row: r,
        col: c,
        points,
        occupied: heights[r][c] > 0,
      });
    }
  }

  // Painter's algorithm back-to-front order: row asc, col asc, z asc.
  const cubes: ProjectedCube[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const h = heights[r][c];
      for (let z = 0; z < h; z += 1) {
        const cx = offsetX + (c - r) * halfW;
        const cy = offsetY + (c + r + 1) * halfH - (z + 1) * depth;

        const nx = cx;
        const ny = cy - halfH;
        const ex = cx + halfW;
        const ey = cy;
        const sx = cx;
        const sy = cy + halfH;
        const wx = cx - halfW;
        const wy = cy;

        const topPoints = [
          `${fmt(nx)},${fmt(ny)}`,
          `${fmt(ex)},${fmt(ey)}`,
          `${fmt(sx)},${fmt(sy)}`,
          `${fmt(wx)},${fmt(wy)}`,
        ].join(' ');

        const leftPoints = [
          `${fmt(wx)},${fmt(wy)}`,
          `${fmt(sx)},${fmt(sy)}`,
          `${fmt(sx)},${fmt(sy + depth)}`,
          `${fmt(wx)},${fmt(wy + depth)}`,
        ].join(' ');

        const rightPoints = [
          `${fmt(sx)},${fmt(sy)}`,
          `${fmt(ex)},${fmt(ey)}`,
          `${fmt(ex)},${fmt(ey + depth)}`,
          `${fmt(sx)},${fmt(sy + depth)}`,
        ].join(' ');

        const topRimPath = `M ${fmt(wx + halfW * 0.14)} ${fmt(wy - halfH * 0.04)} L ${fmt(nx)} ${fmt(ny + halfH * 0.14)} L ${fmt(ex - halfW * 0.14)} ${fmt(ey - halfH * 0.04)}`;

        cubes.push({
          key: `c-${r}-${c}-${z}`,
          row: r,
          col: c,
          z,
          isTopOfColumn: z === h - 1,
          topPoints,
          leftPoints,
          rightPoints,
          topRimPath,
        });
      }
    }
  }

  // Exact plinth corner coordinates for golden directional sunbeam axes.
  const leftCorner: Point2D = {
    x: offsetX - rows * halfW,
    y: offsetY + rows * halfH,
  };
  const rightCorner: Point2D = {
    x: offsetX + cols * halfW,
    y: offsetY + cols * halfH,
  };
  const frontCorner: Point2D = {
    x: offsetX + (cols - rows) * halfW,
    y: offsetY + (cols + rows) * halfH,
  };

  const frontMidX = (leftCorner.x + frontCorner.x) / 2;
  const frontMidY = (leftCorner.y + frontCorner.y) / 2;
  const rightMidX = (rightCorner.x + frontCorner.x) / 2;
  const rightMidY = (rightCorner.y + frontCorner.y) / 2;

  // Outward unit isometric normals from front-left and front-right plinth edges.
  const nxFront = -0.8660254;
  const nyFront = 0.5;
  const nxRight = 0.8660254;
  const nyRight = 0.5;

  const axisGuides: ProjectedAxisGuides = {
    frontEdgeStart: leftCorner,
    frontEdgeEnd: frontCorner,
    rightEdgeStart: rightCorner,
    rightEdgeEnd: frontCorner,
    topArrowStart: { x: viewWidth / 2, y: 12 },
    topArrowEnd: { x: viewWidth / 2, y: 40 },
    frontArrowStart: {
      x: Math.max(24, frontMidX + nxFront * 42),
      y: Math.min(viewHeight - 16, frontMidY + nyFront * 42),
    },
    frontArrowEnd: {
      x: frontMidX + nxFront * 10,
      y: frontMidY + nyFront * 10,
    },
    rightArrowStart: {
      x: Math.min(viewWidth - 24, rightMidX + nxRight * 42),
      y: Math.min(viewHeight - 16, rightMidY + nyRight * 42),
    },
    rightArrowEnd: {
      x: rightMidX + nxRight * 10,
      y: rightMidY + nyRight * 10,
    },
  };

  return { plinthTiles, cubes, unitSize, axisGuides };
}

function pickNextView(
  rng: ShadowRng,
  allowedViews: readonly ProjectionView[],
  previousRounds: readonly ShadowCastRound[],
): ProjectionView {
  if (allowedViews.length <= 1) {
    return allowedViews[0] ?? 'top';
  }
  const last = previousRounds[previousRounds.length - 1]?.view ?? null;
  const secondLast = previousRounds[previousRounds.length - 2]?.view ?? null;

  // Avoid showing the exact same view 3 times in a row when multiple views are enabled.
  if (last !== null && last === secondLast) {
    const others = allowedViews.filter((v) => v !== last);
    if (others.length > 0) {
      return rng.pick(others);
    }
  }

  // Prefer rotating through all allowed views evenly early in the session.
  const recentWindow = previousRounds.slice(-allowedViews.length).map((r) => r.view);
  const unseenRecently = allowedViews.filter((v) => !recentWindow.includes(v));
  if (unseenRecently.length > 0) {
    return rng.pick(unseenRecently);
  }

  return rng.pick(allowedViews);
}

/** Generate one deterministic adaptive round at the live staircase level. */
export function generateAdaptiveShadowCastRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly ShadowCastRound[],
): ShadowCastRound {
  const stepCfg = getShadowCastAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prevSig =
    previousRounds.length > 0
      ? heightMapSignature(previousRounds[previousRounds.length - 1].heights)
      : null;

  const view = pickNextView(rng, stepCfg.views, previousRounds);
  const heights = generateUnambiguousSculpture(rng, {
    maxHeight: stepCfg.maxHeight,
    minCubes: stepCfg.minCubes,
    maxCubes: stepCfg.maxCubes,
    requireFullHeight: stepCfg.requireFullHeight,
    requireAsymmetric: stepCfg.requireAsymmetric,
    avoidHeightSignature: prevSig,
  });

  const correctShadow = projectShadow(heights, view);
  const correctSignature = shadowSignature(correctShadow);
  const { choices, choiceSignatures, correctChoiceIndex } = buildShadowChoices(
    rng,
    heights,
    view,
    stepCfg.lureMode,
  );

  return {
    index: roundIndex,
    heights,
    view,
    totalCubes: sumHeightMap(heights),
    maxHeight: maxHeightOf(heights),
    correctShadow,
    correctSignature,
    choices,
    choiceSignatures,
    correctChoiceIndex,
    timeLimitMs: stepCfg.roundTimeMs,
  };
}

/** Generate a full deterministic session for non-adaptive difficulties. */
export function generateShadowCastSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly ShadowCastRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: ShadowCastRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const span = config.maxCubes - config.minCubes;
    const roundMin = Math.round(config.minCubes + span * progress * 0.35);
    const roundMax = Math.max(
      roundMin,
      Math.round(config.minCubes + span * (0.65 + progress * 0.35)),
    );
    const prevSig =
      rounds.length > 0 ? heightMapSignature(rounds[rounds.length - 1].heights) : null;

    const view = pickNextView(rng, config.views, rounds);
    const heights = generateUnambiguousSculpture(rng, {
      maxHeight: config.maxHeight,
      minCubes: roundMin,
      maxCubes: roundMax,
      requireFullHeight: config.requireFullHeight,
      requireAsymmetric: config.requireAsymmetric,
      avoidHeightSignature: prevSig,
    });

    const correctShadow = projectShadow(heights, view);
    const correctSignature = shadowSignature(correctShadow);
    const { choices, choiceSignatures, correctChoiceIndex } = buildShadowChoices(
      rng,
      heights,
      view,
      config.lureMode,
    );

    rounds.push({
      index: i,
      heights,
      view,
      totalCubes: sumHeightMap(heights),
      maxHeight: maxHeightOf(heights),
      correctShadow,
      correctSignature,
      choices,
      choiceSignatures,
      correctChoiceIndex,
      timeLimitMs: config.roundTimeMs,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): ShadowCastSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    topCorrect: 0,
    frontCorrect: 0,
    rightCorrect: 0,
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
  round: ShadowCastRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const viewBonus = round.view === 'top' ? 10 : 25;
  const heightBonus = Math.min(30, round.maxHeight * 10);
  const speedBonus = Math.round(remainingRatio * 55);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + viewBonus + heightBonus + speedBonus + streakBonus;
}

export interface ShadowCastSessionSummary {
  readonly accuracy: number;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: ShadowCastSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): ShadowCastSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanReactionMs,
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
    normalizedResult,
  };
}

export function createInitialShadowCastState(): ShadowCastState {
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
    staircase: createShadowCastStaircase(SHADOW_CAST_ADAPTIVE_START_LEVEL),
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
  stats: ShadowCastSessionStats,
  round: ShadowCastRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): ShadowCastSessionStats {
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
    topCorrect: stats.topCorrect + (correct && round.view === 'top' ? 1 : 0),
    frontCorrect: stats.frontCorrect + (correct && round.view === 'front' ? 1 : 0),
    rightCorrect: stats.rightCorrect + (correct && round.view === 'right' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

function applyAdaptiveStepToConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getShadowCastAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    views: stepCfg.views,
    maxHeight: stepCfg.maxHeight,
    minCubes: stepCfg.minCubes,
    maxCubes: stepCfg.maxCubes,
    requireFullHeight: stepCfg.requireFullHeight,
    requireAsymmetric: stepCfg.requireAsymmetric,
    lureMode: stepCfg.lureMode,
    roundTimeMs: stepCfg.roundTimeMs,
    challengeRating: computeShadowCastAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function shadowCastReducer(
  state: ShadowCastState,
  action: ShadowCastAction,
): ShadowCastState {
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
      const initialStaircase = createShadowCastStaircase(SHADOW_CAST_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly ShadowCastRound[];

      if (isAdaptive) {
        const startStep = getShadowCastAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          views: startStep.views,
          maxHeight: startStep.maxHeight,
          minCubes: startStep.minCubes,
          maxCubes: startStep.maxCubes,
          requireFullHeight: startStep.requireFullHeight,
          requireAsymmetric: startStep.requireAsymmetric,
          lureMode: startStep.lureMode,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveShadowCastRound(action.seed, 0, initialStaircase.level, []),
        ];
      } else {
        const generated = generateShadowCastSession(action.seed, state.difficulty);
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
      if (action.choiceIndex < 0 || action.choiceIndex >= round.choices.length) return state;
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }

      const reactionMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choiceIndex === round.correctChoiceIndex;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepShadowCastAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveStepToConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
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
          chosenIndex: action.choiceIndex,
          correctChoiceIndex: round.correctChoiceIndex,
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
          ? stepShadowCastAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveStepToConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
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
          correctChoiceIndex: round.correctChoiceIndex,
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
        const nextAdaptiveRound = generateAdaptiveShadowCastRound(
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
      const syntheticStats: ShadowCastSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 195 : correct * 115,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        topCorrect: isWin ? Math.ceil(total / 3) : 1,
        frontCorrect: isWin ? Math.floor(total / 3) : 0,
        rightCorrect: isWin ? total - Math.ceil(total / 3) - Math.floor(total / 3) : 0,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [2200, 2500, 2700] : [7800, 8400],
      };
      const forcedLevel = isWin ? SHADOW_CAST_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createShadowCastStaircase(forcedLevel);
      const forcedStep = getShadowCastAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              views: forcedStep.views,
              maxHeight: forcedStep.maxHeight,
              minCubes: forcedStep.minCubes,
              maxCubes: forcedStep.maxCubes,
              requireFullHeight: forcedStep.requireFullHeight,
              requireAsymmetric: forcedStep.requireAsymmetric,
              lureMode: forcedStep.lureMode,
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
        staircase: state.difficulty === 'adaptive' ? forcedStaircase : state.staircase,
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
      return assertExhaustive(action, `${GAME_ID}:shadowCastReducer`);
  }
}
