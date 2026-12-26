/**
 * Isometric Stacks — deterministic 3D Voxel-Tower Spatial Counting engine.
 *
 * Every tower is represented as a weakly terraced 2D heightmap `heights[r][c]`
 * (rows back-to-front, cols left-to-right). Because every column is solid from
 * `z = 0` to `h - 1` and non-increasing toward the front (`heights[r][c] >=
 * heights[r + 1][c]` and `heights[r][c] >= heights[r][c + 1]`), there are zero
 * floating cubes and every non-zero column's top face is 100% unoccluded in
 * isometric projection — making the total cube count completely unambiguous.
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

export const GAME_ID = 'spatial-block-count';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const STAGE_VIEWBOX_WIDTH = 320;
export const STAGE_VIEWBOX_HEIGHT = 240;

/** 2D integer heightmap indexed as `heights[row][col]` (back-to-front, left-to-right). */
export type HeightMap = readonly (readonly number[])[];

export interface BlockCountAdaptiveLevelConfig {
  readonly level: number;
  readonly rows: number;
  readonly cols: number;
  readonly maxHeight: number;
  readonly minCubes: number;
  readonly maxCubes: number;
  readonly roundTimeMs: number;
  readonly choiceSpread: number;
  readonly challengeRating: number;
}

export const BLOCK_COUNT_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 2-up / 1-down dynamic adaptive staircase for Isometric Stacks.
 */
export const BLOCK_COUNT_ADAPTIVE_LEVELS: readonly BlockCountAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    rows: 2,
    cols: 2,
    maxHeight: 2,
    minCubes: 3,
    maxCubes: 6,
    roundTimeMs: 12000,
    choiceSpread: 1,
    challengeRating: 0.16,
  },
  {
    level: 1,
    rows: 2,
    cols: 3,
    maxHeight: 2,
    minCubes: 5,
    maxCubes: 9,
    roundTimeMs: 12000,
    choiceSpread: 1,
    challengeRating: 0.30,
  },
  {
    level: 2,
    rows: 3,
    cols: 3,
    maxHeight: 2,
    minCubes: 7,
    maxCubes: 13,
    roundTimeMs: 13000,
    choiceSpread: 2,
    challengeRating: 0.46,
  },
  {
    level: 3,
    rows: 3,
    cols: 3,
    maxHeight: 3,
    minCubes: 10,
    maxCubes: 17,
    roundTimeMs: 13500,
    choiceSpread: 2,
    challengeRating: 0.62,
  },
  {
    level: 4,
    rows: 3,
    cols: 3,
    maxHeight: 4,
    minCubes: 13,
    maxCubes: 22,
    roundTimeMs: 14000,
    choiceSpread: 3,
    challengeRating: 0.76,
  },
  {
    level: 5,
    rows: 3,
    cols: 4,
    maxHeight: 4,
    minCubes: 16,
    maxCubes: 27,
    roundTimeMs: 14500,
    choiceSpread: 3,
    challengeRating: 0.88,
  },
  {
    level: 6,
    rows: 4,
    cols: 4,
    maxHeight: 4,
    minCubes: 20,
    maxCubes: 34,
    roundTimeMs: 15000,
    choiceSpread: 3,
    challengeRating: 1.0,
  },
]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly rows: number;
  readonly cols: number;
  readonly maxHeight: number;
  readonly minCubes: number;
  readonly maxCubes: number;
  readonly roundTimeMs: number;
  readonly choiceSpread: number;
  readonly challengeRating: number;
}

export interface BlockCountRound {
  readonly index: number;
  readonly rows: number;
  readonly cols: number;
  readonly maxHeight: number;
  readonly heights: HeightMap;
  readonly totalCubes: number;
  /** Cubes whose top, front-left, and front-right faces are all occluded by surrounding cubes. */
  readonly hiddenCubes: number;
  /** Cubes with `z < height - 1` supporting elevated blocks directly above them. */
  readonly supportingCubes: number;
  /** Four distinct positive integer choices sorted ascending. */
  readonly choices: readonly number[];
  readonly timeLimitMs: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenCount: number | null;
  readonly expectedCount: number;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface BlockCountSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly totalCubesCounted: number;
  readonly hiddenCubesSolved: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly totalAbsError: number;
  readonly answeredCount: number;
}

export type BlockCountPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface BlockCountState {
  readonly phase: BlockCountPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly BlockCountRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: BlockCountSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type BlockCountAction =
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
  | { readonly type: 'answer'; readonly count: number; readonly nowMs: number }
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

export interface ProjectedTowerGeometry {
  readonly plinthTiles: readonly ProjectedPlinthTile[];
  readonly cubes: readonly ProjectedCube[];
  readonly unitSize: number;
}

export function createBlockCountStaircase(
  initialLevel = BLOCK_COUNT_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: BLOCK_COUNT_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getBlockCountAdaptiveLevel(level: number): BlockCountAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(BLOCK_COUNT_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return BLOCK_COUNT_ADAPTIVE_LEVELS[clamped];
}

export function stepBlockCountAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeBlockCountAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getBlockCountAdaptiveLevel(settledLevel).challengeRating;
  const maxTier = BLOCK_COUNT_ADAPTIVE_LEVELS.length - 1;
  const staircaseNormalized = computeAdaptiveChallengeRating(settledLevel, 0, maxTier);
  const blendedSettled = settled * 0.85 + (0.16 + staircaseNormalized * 0.84) * 0.15;
  if (levelsHistory.length === 0) return clamp01(Math.round(blendedSettled * 1000) / 1000);
  const historyAvg =
    levelsHistory.reduce((sum, lvl) => sum + getBlockCountAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((blendedSettled * 0.65 + historyAvg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        rows: 2,
        cols: 3,
        maxHeight: 2,
        minCubes: 3,
        maxCubes: 8,
        roundTimeMs: 12000,
        choiceSpread: 1,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        rows: 3,
        cols: 3,
        maxHeight: 3,
        minCubes: 7,
        maxCubes: 15,
        roundTimeMs: 13000,
        choiceSpread: 2,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        rows: 3,
        cols: 3,
        maxHeight: 4,
        minCubes: 12,
        maxCubes: 22,
        roundTimeMs: 14000,
        choiceSpread: 3,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        rows: 4,
        cols: 4,
        maxHeight: 4,
        minCubes: 18,
        maxCubes: 32,
        roundTimeMs: 14500,
        choiceSpread: 3,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getBlockCountAdaptiveLevel(BLOCK_COUNT_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        rows: start.rows,
        cols: start.cols,
        maxHeight: start.maxHeight,
        minCubes: start.minCubes,
        maxCubes: start.maxCubes,
        roundTimeMs: start.roundTimeMs,
        choiceSpread: start.choiceSpread,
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

/**
 * Count cubes whose top, front-left, and front-right faces are all completely
 * occluded by adjacent/upper blocks in isometric view (must be inferred by gravity).
 */
export function countHiddenCubes(heights: HeightMap): number {
  const rows = heights.length;
  const cols = rows > 0 ? heights[0].length : 0;
  let hidden = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const h = heights[r][c];
      for (let z = 0; z < h; z += 1) {
        const topCovered = z < h - 1;
        const leftCovered = r + 1 < rows && heights[r + 1][c] > z;
        const rightCovered = c + 1 < cols && heights[r][c + 1] > z;
        if (topCovered && leftCovered && rightCovered) {
          hidden += 1;
        }
      }
    }
  }
  return hidden;
}

/** Count all elevated-stack supporting cubes (`z < height - 1`). */
export function countSupportingCubes(heights: HeightMap): number {
  let supporting = 0;
  for (let r = 0; r < heights.length; r += 1) {
    const row = heights[r];
    for (let c = 0; c < row.length; c += 1) {
      if (row[c] > 1) {
        supporting += row[c] - 1;
      }
    }
  }
  return supporting;
}

/**
 * Exact isometric top-face visibility check for column `(r, c)`.
 *
 * In standard isometric projection (`depth = 2 * halfH`), cube `(r + k, c + k, z + k)`
 * projects onto the exact same screen hexagon as `(r, c, z)`, while `(r + 1 + k, c + k, z + 1 + k)`
 * covers the left half of `(r, c, z)`'s top diamond and `(r + k, c + 1 + k, z + 1 + k)`
 * covers the right half. Therefore `(r, c)`'s top face is 100% unoccluded iff none of
 * those three front rays reach or exceed the occlusion height.
 */
export function isColumnTopVisible(heights: HeightMap, r: number, c: number): boolean {
  const rows = heights.length;
  if (rows === 0 || r < 0 || r >= rows) return false;
  const cols = heights[r].length;
  if (c < 0 || c >= cols) return false;

  const h = heights[r][c];
  if (h <= 0) return false;

  // Front-diagonal ray `(r + k, c + k)`: height `>= h + k` covers the top cube directly.
  for (let k = 1; r + k < rows && c + k < cols; k += 1) {
    if (heights[r + k][c + k] >= h + k) {
      return false;
    }
  }

  // Front-left ray `(r + 1 + k, c + k)`: height `> h + k` covers the left half of the top face.
  for (let k = 0; r + 1 + k < rows && c + k < cols; k += 1) {
    if (heights[r + 1 + k][c + k] > h + k) {
      return false;
    }
  }

  // Front-right ray `(r + k, c + 1 + k)`: height `> h + k` covers the right half of the top face.
  for (let k = 0; r + k < rows && c + 1 + k < cols; k += 1) {
    if (heights[r + k][c + 1 + k] > h + k) {
      return false;
    }
  }

  return true;
}

/**
 * Verifies the Zero-Ambiguity Gravity & Visibility invariant:
 * 1. Rectangular non-empty integer grid with non-negative heights and `totalCubes > 0`.
 * 2. Weakly terraced back-to-front (`heights[r][c] >= heights[r + 1][c]` and
 *    `heights[r][c] >= heights[r][c + 1]`), guaranteeing a single grounded connected
 *    stack with zero hidden cavities behind taller front walls.
 * 3. Every non-zero column's top face is 100% visible (`isColumnTopVisible`).
 */
export function isTowerUnambiguous(heights: HeightMap): boolean {
  const rows = heights.length;
  if (rows === 0) return false;
  const cols = heights[0].length;
  if (cols === 0) return false;

  let total = 0;
  for (let r = 0; r < rows; r += 1) {
    if (heights[r].length !== cols) return false;
    for (let c = 0; c < cols; c += 1) {
      const h = heights[r][c];
      if (!Number.isInteger(h) || h < 0) return false;
      total += h;
      if (r + 1 < rows && h < heights[r + 1][c]) return false;
      if (c + 1 < cols && h < heights[r][c + 1]) return false;
      if (h > 0 && !isColumnTopVisible(heights, r, c)) return false;
    }
  }
  return total > 0;
}

type TowerRng = ReturnType<typeof createRng>;

type TowerStyle = 'balanced' | 'spire' | 'terrace';

/**
 * Generate a deterministic weakly-terraced heightmap via plane-partition growth.
 * Every incremental cube addition preserves monotonicity, so the generator hits
 * `targetCubes` in O(targetCubes * rows * cols) with zero rejection failures.
 */
export function generateTerracedHeightmap(
  rng: TowerRng,
  rows: number,
  cols: number,
  maxHeight: number,
  minCubes: number,
  maxCubes: number,
  avoidTotalCubes: number | null = null,
): HeightMap {
  const capacity = rows * cols * maxHeight;
  const safeMin = Math.max(1, Math.min(minCubes, capacity));
  const safeMax = Math.max(safeMin, Math.min(maxCubes, capacity));

  let targetCubes = rng.nextIntRange(safeMin, safeMax + 1);
  if (avoidTotalCubes !== null && safeMax > safeMin && targetCubes === avoidTotalCubes) {
    const candidates: number[] = [];
    for (let v = safeMin; v <= safeMax; v += 1) {
      if (v !== avoidTotalCubes) candidates.push(v);
    }
    targetCubes = rng.pick(candidates);
  }

  const grid: number[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 0),
  );

  let placed = 0;

  // Seed the apex column `(0, 0)` so towers on taller tiers genuinely rise to architectural height.
  if (maxHeight >= 2 && targetCubes >= maxHeight + 2) {
    const minApex = Math.min(maxHeight, Math.max(2, maxHeight - 1));
    const apexHeight = rng.nextIntRange(minApex, maxHeight + 1);
    grid[0][0] = apexHeight;
    placed = apexHeight;
  }

  const style: TowerStyle = rng.pick(['balanced', 'spire', 'terrace']);

  while (placed < targetCubes) {
    const addable: { r: number; c: number; weight: number }[] = [];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const h = grid[r][c];
        if (h >= maxHeight) continue;
        if (r > 0 && grid[r - 1][c] <= h) continue;
        if (c > 0 && grid[r][c - 1] <= h) continue;

        let weight = 10;
        if (style === 'spire') {
          weight = 14 + h * 6 - (r + c) * 2;
        } else if (style === 'terrace') {
          weight = 16 - h * 3 + (h === 0 ? 5 : 0);
        } else {
          weight = 12 + (h === 0 ? 3 : 0);
        }
        addable.push({ r, c, weight: Math.max(1, weight) });
      }
    }

    if (addable.length === 0) break;

    let totalWeight = 0;
    for (let i = 0; i < addable.length; i += 1) {
      totalWeight += addable[i].weight;
    }
    let roll = rng.next() * totalWeight;
    let chosen = addable[addable.length - 1];
    for (let i = 0; i < addable.length; i += 1) {
      roll -= addable[i].weight;
      if (roll <= 0) {
        chosen = addable[i];
        break;
      }
    }
    grid[chosen.r][chosen.c] += 1;
    placed += 1;
  }

  return grid;
}

/**
 * Build 4 distinct positive integer choices tightly clustered around `totalCubes`,
 * sorted ascending for crisp visual scanning.
 */
export function buildChoices(
  rng: TowerRng,
  totalCubes: number,
  choiceSpread: number,
): readonly number[] {
  const spread = Math.max(1, Math.min(3, Math.round(choiceSpread)));
  const pool: number[] = [];

  // Prefer close ±1 and ±2 traps so hidden-block slips are meaningfully tested.
  const maxOffset = spread === 1 ? 2 : spread + 1;
  for (let delta = -maxOffset; delta <= maxOffset; delta += 1) {
    if (delta === 0) continue;
    const candidate = totalCubes + delta;
    if (candidate >= 1) {
      pool.push(candidate);
    }
  }

  const chosen = new Set<number>([totalCubes]);

  // Always include at least one ±1 neighbor when valid so choices stay tightly clustered.
  const tightNeighbors = [totalCubes - 1, totalCubes + 1].filter((v) => v >= 1);
  if (tightNeighbors.length > 0) {
    chosen.add(rng.pick(tightNeighbors));
  }

  // Fill remaining slots with weighted preference for smaller absolute offsets.
  const shuffled = rng.shuffle(pool);
  shuffled.sort((a, b) => {
    const distA = Math.abs(a - totalCubes);
    const distB = Math.abs(b - totalCubes);
    if (spread === 1) return distA - distB;
    return distA <= spread && distB > spread ? -1 : distB <= spread && distA > spread ? 1 : 0;
  });

  for (let i = 0; i < shuffled.length && chosen.size < 4; i += 1) {
    chosen.add(shuffled[i]);
  }

  // Fallback upward if `totalCubes` is very small (e.g., 1 or 2).
  let nextVal = totalCubes + 1;
  while (chosen.size < 4) {
    chosen.add(nextVal);
    nextVal += 1;
  }

  return Array.from(chosen).sort((a, b) => a - b);
}

/**
 * Project a heightmap into centered, auto-scaled SVG polygons in strict
 * painter's algorithm back-to-front order (`row` asc, `col` asc, `z` asc).
 */
export function projectTowerGeometry(
  heights: HeightMap,
  viewWidth = STAGE_VIEWBOX_WIDTH,
  viewHeight = STAGE_VIEWBOX_HEIGHT,
): ProjectedTowerGeometry {
  const rows = heights.length;
  const cols = rows > 0 ? heights[0].length : 0;
  if (rows === 0 || cols === 0) {
    return { plinthTiles: [], cubes: [], unitSize: 20 };
  }

  // Unit isometric vectors: `depth = 2 * halfH` guarantees exact diagonal projection alignment.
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

  // Include entire plinth footprint `(0..rows, 0..cols, z = 0)` so grounding tiles never clip.
  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) {
      const gx = (c - r) * unitHalfW;
      const gy = (c + r) * unitHalfH;
      extendBounds(gx, gy);
    }
  }

  // Include every cube's vertical reach.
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
  const padX = 28;
  const padY = 24;
  const scaleX = (viewWidth - padX * 2) / rawW;
  const scaleY = (viewHeight - padY * 2) / rawH;
  const unitSize = Math.min(34, Math.max(12, Math.min(scaleX, scaleY)));

  const halfW = unitHalfW * unitSize;
  const halfH = unitHalfH * unitSize;
  const depth = unitDepth * unitSize;

  const contentCenterX = ((minX + maxX) / 2) * unitSize;
  const contentCenterY = ((minY + maxY) / 2) * unitSize;
  const offsetX = viewWidth / 2 - contentCenterX;
  const offsetY = viewHeight / 2 - contentCenterY;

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

  // Painter's algorithm order: row ascending, col ascending, z ascending.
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

  return { plinthTiles, cubes, unitSize };
}

/** Generate one deterministic adaptive round at the live staircase level. */
export function generateAdaptiveBlockCountRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly BlockCountRound[],
): BlockCountRound {
  const stepCfg = getBlockCountAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prevTotal = previousRounds[previousRounds.length - 1]?.totalCubes ?? null;
  const heights = generateTerracedHeightmap(
    rng,
    stepCfg.rows,
    stepCfg.cols,
    stepCfg.maxHeight,
    stepCfg.minCubes,
    stepCfg.maxCubes,
    prevTotal,
  );
  const totalCubes = sumHeightMap(heights);
  const hiddenCubes = countHiddenCubes(heights);
  const supportingCubes = countSupportingCubes(heights);
  const choices = buildChoices(rng, totalCubes, stepCfg.choiceSpread);

  return {
    index: roundIndex,
    rows: stepCfg.rows,
    cols: stepCfg.cols,
    maxHeight: stepCfg.maxHeight,
    heights,
    totalCubes,
    hiddenCubes,
    supportingCubes,
    choices,
    timeLimitMs: stepCfg.roundTimeMs,
  };
}

/** Generate a full deterministic session for non-adaptive difficulties. */
export function generateBlockCountSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly BlockCountRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: BlockCountRound[] = [];

  let prevTotal: number | null = null;
  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    // Gently ramp cube volume across the session within `[minCubes, maxCubes]`.
    const span = config.maxCubes - config.minCubes;
    const roundMin = Math.round(config.minCubes + span * progress * 0.35);
    const roundMax = Math.max(
      roundMin,
      Math.round(config.minCubes + span * (0.65 + progress * 0.35)),
    );

    const heights = generateTerracedHeightmap(
      rng,
      config.rows,
      config.cols,
      config.maxHeight,
      roundMin,
      roundMax,
      prevTotal,
    );
    const totalCubes = sumHeightMap(heights);
    const hiddenCubes = countHiddenCubes(heights);
    const supportingCubes = countSupportingCubes(heights);
    const choices = buildChoices(rng, totalCubes, config.choiceSpread);
    prevTotal = totalCubes;

    rounds.push({
      index: i,
      rows: config.rows,
      cols: config.cols,
      maxHeight: config.maxHeight,
      heights,
      totalCubes,
      hiddenCubes,
      supportingCubes,
      choices,
      timeLimitMs: config.roundTimeMs,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): BlockCountSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    totalCubesCounted: 0,
    hiddenCubesSolved: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    totalAbsError: 0,
    answeredCount: 0,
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
  round: BlockCountRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const complexityBonus = Math.min(60, round.totalCubes * 2 + round.hiddenCubes * 6);
  const speedBonus = Math.round(remainingRatio * 55);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + complexityBonus + speedBonus + streakBonus;
}

export interface BlockCountSessionSummary {
  readonly accuracy: number;
  readonly meanReactionMs: number | null;
  readonly meanAbsError: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: BlockCountSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): BlockCountSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const meanAbsError =
    stats.answeredCount > 0
      ? Math.round((stats.totalAbsError / stats.answeredCount) * 10) / 10
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanReactionMs,
      meanAbsError,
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
    meanAbsError,
    normalizedResult,
  };
}

export function createInitialBlockCountState(): BlockCountState {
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
    staircase: createBlockCountStaircase(BLOCK_COUNT_ADAPTIVE_START_LEVEL),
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
  stats: BlockCountSessionStats,
  round: BlockCountRound,
  correct: boolean,
  timedOut: boolean,
  chosenCount: number | null,
  reactionMs: number | null,
  pointsEarned: number,
): BlockCountSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const absError = chosenCount !== null ? Math.abs(chosenCount - round.totalCubes) : 0;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    totalCubesCounted: stats.totalCubesCounted + (correct ? round.totalCubes : 0),
    hiddenCubesSolved: stats.hiddenCubesSolved + (correct ? round.hiddenCubes : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    totalAbsError: stats.totalAbsError + absError,
    answeredCount: stats.answeredCount + (chosenCount !== null ? 1 : 0),
  };
}

function applyAdaptiveStepToConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getBlockCountAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    rows: stepCfg.rows,
    cols: stepCfg.cols,
    maxHeight: stepCfg.maxHeight,
    minCubes: stepCfg.minCubes,
    maxCubes: stepCfg.maxCubes,
    roundTimeMs: stepCfg.roundTimeMs,
    choiceSpread: stepCfg.choiceSpread,
    challengeRating: computeBlockCountAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function blockCountReducer(
  state: BlockCountState,
  action: BlockCountAction,
): BlockCountState {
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
      const initialStaircase = createBlockCountStaircase(BLOCK_COUNT_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly BlockCountRound[];

      if (isAdaptive) {
        const startStep = getBlockCountAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          rows: startStep.rows,
          cols: startStep.cols,
          maxHeight: startStep.maxHeight,
          minCubes: startStep.minCubes,
          maxCubes: startStep.maxCubes,
          roundTimeMs: startStep.roundTimeMs,
          choiceSpread: startStep.choiceSpread,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveBlockCountRound(action.seed, 0, initialStaircase.level, []),
        ];
      } else {
        const generated = generateBlockCountSession(action.seed, state.difficulty);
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

      const reactionMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.count === round.totalCubes;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepBlockCountAdaptiveStaircase(state.staircase, isCorrect)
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
          action.count,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenCount: action.count,
          expectedCount: round.totalCubes,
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
          ? stepBlockCountAdaptiveStaircase(state.staircase, false)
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
        stats: recordRoundOutcome(state.stats, round, false, true, null, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenCount: null,
          expectedCount: round.totalCubes,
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
        const nextAdaptiveRound = generateAdaptiveBlockCountRound(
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
      const syntheticStats: BlockCountSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 185 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        totalCubesCounted: isWin ? total * 14 : correct * 10,
        hiddenCubesSolved: isWin ? total * 3 : correct,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [2400, 2600, 2800] : [7600, 8200],
        totalAbsError: isWin ? 0 : (total - correct) * 2,
        answeredCount: total,
      };
      const forcedLevel = isWin ? BLOCK_COUNT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createBlockCountStaircase(forcedLevel);
      const forcedStep = getBlockCountAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              rows: forcedStep.rows,
              cols: forcedStep.cols,
              maxHeight: forcedStep.maxHeight,
              minCubes: forcedStep.minCubes,
              maxCubes: forcedStep.maxCubes,
              roundTimeMs: forcedStep.roundTimeMs,
              choiceSpread: forcedStep.choiceSpread,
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
      return assertExhaustive(action, `${GAME_ID}:blockCountReducer`);
  }
}
