/**
 * Mirror Mosaic — deterministic puzzle generator, symmetry geometry,
 * difficulty scaling, and scoring engine.
 *
 * Pure TypeScript module (no React / RN imports) so every courtyard can be
 * reproduced identically from `(seed, difficulty, roundIndex, adaptiveTier)`.
 */
import { createRng, type DifficultyLevel, type Rng } from '@/sdk';

export const GAME_ID = 'spatial-mirror-mosaic';
export const GAME_VERSION = '1.1.0';
export const GENERATOR_VERSION = '1.1.0';
export { SCORING_VERSION } from './versions';

export type MirrorAxis = 'vertical' | 'horizontal';
export type TileTone = 'cobalt' | 'gold';
export type CellKey = `${number},${number}`;

export interface CellCoord {
  readonly row: number;
  readonly col: number;
}

export interface MirrorPuzzle {
  readonly roundIndex: number;
  readonly rows: number;
  readonly cols: number;
  readonly axis: MirrorAxis;
  readonly referenceCells: readonly CellCoord[];
  readonly targetCells: readonly CellCoord[];
  readonly referenceKeys: ReadonlySet<CellKey>;
  readonly targetKeys: ReadonlySet<CellKey>;
  readonly cellTones: Readonly<Record<CellKey, TileTone>>;
  readonly timeLimitMs: number;
  readonly twoTone: boolean;
  readonly tier: number;
  readonly courtyardLabel: string;
}

export interface MirrorMosaicDifficultyConfig {
  readonly level: DifficultyLevel;
  readonly totalRounds: number;
  readonly rewardHint: string;
  readonly supportsHorizontal: boolean;
  readonly twoTone: boolean;
  readonly baseTimeLimitMs: number;
}

export interface MirrorMosaicSessionMetrics {
  readonly totalRounds: number;
  readonly roundsCleared: number;
  readonly flawlessRounds: number;
  readonly correctTaps: number;
  readonly wrongTaps: number;
  readonly score: number;
  readonly bestStreak: number;
  readonly remainingRatioSum: number;
  readonly clearTimeSumMs: number;
  readonly highestTierReached: number;
  readonly verticalRounds: number;
  readonly horizontalRounds: number;
}

export const WRONG_TAP_PENALTY = 10;
export const TILE_BASE_POINTS = 25;
export const TILE_STREAK_STEP_POINTS = 5;
export const TILE_STREAK_CAP = 6;
export const ROUND_CLEAR_BONUS = 100;
export const ROUND_SPEED_BONUS_MAX = 80;
export const ROUND_FLAWLESS_BONUS = 40;

const DIFFICULTY_CONFIGS: Readonly<Record<DifficultyLevel, MirrorMosaicDifficultyConfig>> = {
  easy: {
    level: 'easy',
    totalRounds: 8,
    rewardHint: 'up to 35 XP',
    supportsHorizontal: false,
    twoTone: false,
    baseTimeLimitMs: 18000,
  },
  normal: {
    level: 'normal',
    totalRounds: 10,
    rewardHint: 'up to 55 XP',
    supportsHorizontal: true,
    twoTone: false,
    baseTimeLimitMs: 16500,
  },
  hard: {
    level: 'hard',
    totalRounds: 12,
    rewardHint: 'up to 75 XP',
    supportsHorizontal: true,
    twoTone: false,
    baseTimeLimitMs: 15000,
  },
  expert: {
    level: 'expert',
    totalRounds: 14,
    rewardHint: 'up to 95 XP',
    supportsHorizontal: true,
    twoTone: true,
    baseTimeLimitMs: 13000,
  },
  adaptive: {
    level: 'adaptive',
    totalRounds: 10,
    rewardHint: 'up to 65 XP',
    supportsHorizontal: true,
    twoTone: false,
    baseTimeLimitMs: 17500,
  },
};

export function getDifficultyConfig(level: DifficultyLevel): MirrorMosaicDifficultyConfig {
  return DIFFICULTY_CONFIGS[level];
}

export function cellKey(row: number, col: number): CellKey {
  return `${row},${col}`;
}

export function mirrorCoord(
  coord: CellCoord,
  rows: number,
  cols: number,
  axis: MirrorAxis,
): CellCoord {
  if (axis === 'vertical') {
    return { row: coord.row, col: cols - 1 - coord.col };
  }
  return { row: rows - 1 - coord.row, col: coord.col };
}

export function isInteractiveCell(
  row: number,
  col: number,
  rows: number,
  cols: number,
  axis: MirrorAxis,
): boolean {
  return axis === 'vertical' ? col >= cols / 2 : row >= rows / 2;
}

interface RoundSpec {
  readonly rows: number;
  readonly cols: number;
  readonly axis: MirrorAxis;
  readonly litCount: number;
  readonly timeLimitMs: number;
  readonly twoTone: boolean;
  readonly tier: number;
}

function pickBalancedAxis(roundIndex: number, rng: Rng): MirrorAxis {
  if (roundIndex === 0) return 'vertical';
  if (roundIndex === 1) return 'horizontal';
  return rng.next() < 0.5 ? 'vertical' : 'horizontal';
}

function resolveRoundSpec(
  difficulty: DifficultyLevel,
  roundIndex: number,
  adaptiveTier: number,
  rng: Rng,
): RoundSpec {
  switch (difficulty) {
    case 'easy': {
      const litCount = roundIndex < 4 ? 3 : 4;
      return {
        rows: 4,
        cols: 4,
        axis: 'vertical',
        litCount,
        timeLimitMs: 18500,
        twoTone: false,
        tier: 0,
      };
    }
    case 'normal': {
      const axis = pickBalancedAxis(roundIndex, rng);
      const isLarger = roundIndex >= 4;
      // Keep the mirror split balanced across portrait mobile viewports.
      const rows = isLarger ? (axis === 'vertical' ? 4 : 6) : 4;
      const cols = isLarger ? (axis === 'vertical' ? 6 : 4) : 4;
      const litCount = roundIndex < 5 ? 4 : 5;
      return {
        rows,
        cols,
        axis,
        litCount,
        timeLimitMs: isLarger ? 15500 : 16500,
        twoTone: false,
        tier: isLarger ? 2 : 1,
      };
    }
    case 'hard': {
      const axis = pickBalancedAxis(roundIndex, rng);
      const isCitadel = roundIndex >= 5;
      const rows = isCitadel ? 6 : axis === 'vertical' ? 4 : 6;
      const cols = isCitadel ? 6 : axis === 'vertical' ? 6 : 4;
      const litCount = roundIndex < 3 ? 5 : roundIndex < 8 ? 6 : 7;
      return {
        rows,
        cols,
        axis,
        litCount,
        timeLimitMs: isCitadel ? 14000 : 15000,
        twoTone: false,
        tier: isCitadel ? 3 : 2,
      };
    }
    case 'expert': {
      const axis = pickBalancedAxis(roundIndex, rng);
      const litCount = roundIndex < 4 ? 6 : roundIndex < 10 ? 7 : 8;
      const timeLimitMs = Math.max(11000, 13000 - Math.floor(roundIndex / 3) * 500);
      return {
        rows: 6,
        cols: 6,
        axis,
        litCount,
        timeLimitMs,
        twoTone: true,
        tier: 4,
      };
    }
    case 'adaptive':
    default: {
      // Strictly follow the live performance-driven adaptive tier (0..4)
      // without forcing struggling players onto larger 6x6 boards.
      const tier = Math.max(0, Math.min(4, adaptiveTier));

      if (tier <= 0) {
        return {
          rows: 4,
          cols: 4,
          axis: 'vertical',
          litCount: 3,
          timeLimitMs: 17500,
          twoTone: false,
          tier: 0,
        };
      }
      if (tier === 1) {
        const axis = roundIndex === 0 ? 'vertical' : pickBalancedAxis(roundIndex, rng);
        return {
          rows: 4,
          cols: 4,
          axis,
          litCount: 4,
          timeLimitMs: 16500,
          twoTone: false,
          tier: 1,
        };
      }
      if (tier === 2) {
        const axis = pickBalancedAxis(roundIndex, rng);
        return {
          rows: axis === 'vertical' ? 4 : 6,
          cols: axis === 'vertical' ? 6 : 4,
          axis,
          litCount: 5,
          timeLimitMs: 15500,
          twoTone: false,
          tier: 2,
        };
      }
      if (tier === 3) {
        const axis = pickBalancedAxis(roundIndex, rng);
        return {
          rows: 6,
          cols: 6,
          axis,
          litCount: 6,
          timeLimitMs: 14500,
          twoTone: false,
          tier: 3,
        };
      }
      const axis = pickBalancedAxis(roundIndex, rng);
      return {
        rows: 6,
        cols: 6,
        axis,
        litCount: 7,
        timeLimitMs: 13500,
        twoTone: true,
        tier: 4,
      };
    }
  }
}

function courtyardLabelFor(rows: number, cols: number): string {
  if (rows === 6 && cols === 6) return '6×6 Citadel';
  if (rows === 4 && cols === 4) return '4×4 Courtyard';
  return `${Math.max(rows, cols)}×${Math.min(rows, cols)} Terrace`;
}

/**
 * Generate a deterministic mirrored courtyard puzzle.
 *
 * Guarantees:
 *  - Every reference cell belongs strictly to the reference half (left or top).
 *  - Every target cell is the exact mathematical mirror across the golden axis.
 *  - Patterns combine at least one near-axis anchor tile and one outer-half
 *    tile so players must reflect depth accurately, not just tap adjacent cells.
 */
export function generateMirrorPuzzle(
  seed: string,
  difficulty: DifficultyLevel,
  roundIndex: number,
  adaptiveTier = 0,
): MirrorPuzzle {
  const rng = createRng(seed).fork(`mirror-mosaic:${difficulty}:r${roundIndex}:t${adaptiveTier}`);
  const spec = resolveRoundSpec(difficulty, roundIndex, adaptiveTier, rng);
  const { rows, cols, axis, litCount, timeLimitMs, twoTone, tier } = spec;

  const axisAdjacent: CellCoord[] = [];
  const outerCells: CellCoord[] = [];

  if (axis === 'vertical') {
    const halfCols = cols / 2;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < halfCols; c += 1) {
        if (c === halfCols - 1) {
          axisAdjacent.push({ row: r, col: c });
        } else {
          outerCells.push({ row: r, col: c });
        }
      }
    }
  } else {
    const halfRows = rows / 2;
    for (let r = 0; r < halfRows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (r === halfRows - 1) {
          axisAdjacent.push({ row: r, col: c });
        } else {
          outerCells.push({ row: r, col: c });
        }
      }
    }
  }

  const shuffledNear = rng.shuffle(axisAdjacent);
  const shuffledOuter = rng.shuffle(outerCells);
  const chosen: CellCoord[] = [];

  const maxAvailable = shuffledNear.length + shuffledOuter.length;
  const targetCount = Math.max(1, Math.min(litCount, maxAvailable));

  // Anchor at least one near-axis and one outer-half tile for rich symmetry.
  if (shuffledNear.length > 0 && chosen.length < targetCount) {
    chosen.push(shuffledNear[0]);
  }
  if (shuffledOuter.length > 0 && chosen.length < targetCount) {
    chosen.push(shuffledOuter[0]);
  }

  const remainder = rng.shuffle([...shuffledNear.slice(1), ...shuffledOuter.slice(1)]);
  for (const cell of remainder) {
    if (chosen.length >= targetCount) break;
    chosen.push(cell);
  }

  chosen.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));

  const targetCells = chosen.map((coord) => mirrorCoord(coord, rows, cols, axis));
  const referenceKeys = new Set<CellKey>(chosen.map((c) => cellKey(c.row, c.col)));
  const targetKeys = new Set<CellKey>(targetCells.map((c) => cellKey(c.row, c.col)));

  const cellTones: Record<CellKey, TileTone> = {};
  const goldCount = twoTone ? Math.max(1, Math.min(chosen.length - 1, Math.round(chosen.length * 0.4))) : 0;
  const toneOrder: TileTone[] = rng.shuffle(
    chosen.map((_, idx) => (idx < goldCount ? 'gold' : 'cobalt')),
  );

  for (let i = 0; i < chosen.length; i += 1) {
    const tone = toneOrder[i] ?? 'cobalt';
    cellTones[cellKey(chosen[i].row, chosen[i].col)] = tone;
    cellTones[cellKey(targetCells[i].row, targetCells[i].col)] = tone;
  }

  return {
    roundIndex,
    rows,
    cols,
    axis,
    referenceCells: chosen,
    targetCells,
    referenceKeys,
    targetKeys,
    cellTones,
    timeLimitMs,
    twoTone,
    tier,
    courtyardLabel: courtyardLabelFor(rows, cols),
  };
}

export function scoreCorrectTile(streakAfterTap: number): number {
  const bonus = Math.min(Math.max(0, streakAfterTap - 1), TILE_STREAK_CAP) * TILE_STREAK_STEP_POINTS;
  return TILE_BASE_POINTS + bonus;
}

export function scoreRoundClear(
  remainingMs: number,
  timeLimitMs: number,
  flawless: boolean,
): number {
  const ratio = timeLimitMs > 0 ? Math.max(0, Math.min(1, remainingMs / timeLimitMs)) : 0;
  const speedBonus = Math.round(ratio * ROUND_SPEED_BONUS_MAX);
  return ROUND_CLEAR_BONUS + speedBonus + (flawless ? ROUND_FLAWLESS_BONUS : 0);
}

export function nextAdaptiveTier(
  currentTier: number,
  cleared: boolean,
  flawless: boolean,
  remainingRatio: number,
): number {
  if (!cleared) {
    return Math.max(0, currentTier - 1);
  }
  if (flawless && remainingRatio >= 0.35) {
    return Math.min(4, currentTier + 1);
  }
  return currentTier;
}

const ADAPTIVE_TIER_RATINGS: readonly number[] = [0.2, 0.38, 0.56, 0.78, 1.0];

/** Map the live settled adaptive tier (0..4) to a canonical [0, 1] challengeRating. */
export function adaptiveChallengeRatingForTier(tier: number): number {
  const clamped = Math.max(0, Math.min(ADAPTIVE_TIER_RATINGS.length - 1, Math.round(tier)));
  return ADAPTIVE_TIER_RATINGS[clamped];
}

export function computeNormalizedResult(metrics: MirrorMosaicSessionMetrics): number {
  const completionRate =
    metrics.totalRounds > 0 ? metrics.roundsCleared / metrics.totalRounds : 0;
  const totalTaps = metrics.correctTaps + metrics.wrongTaps;
  const accuracy = totalTaps > 0 ? metrics.correctTaps / totalTaps : 0;
  const avgSpeedRatio =
    metrics.roundsCleared > 0 ? metrics.remainingRatioSum / metrics.roundsCleared : 0;

  const raw = completionRate * 0.55 + accuracy * 0.30 + avgSpeedRatio * 0.15;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1, raw));
}

export function computeAccuracyPercent(correctTaps: number, wrongTaps: number): number {
  const total = correctTaps + wrongTaps;
  if (total <= 0) return 0;
  return Math.round((correctTaps / total) * 100);
}

export function createEmptyMetrics(totalRounds: number): MirrorMosaicSessionMetrics {
  return {
    totalRounds,
    roundsCleared: 0,
    flawlessRounds: 0,
    correctTaps: 0,
    wrongTaps: 0,
    score: 0,
    bestStreak: 0,
    remainingRatioSum: 0,
    clearTimeSumMs: 0,
    highestTierReached: 0,
    verticalRounds: 0,
    horizontalRounds: 0,
  };
}
