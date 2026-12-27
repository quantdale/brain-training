/**
 * Flicker Watch — deterministic Rensink Change-Blindness Flicker engine.
 *
 * Each round builds a 3×3 (9 tiles, levels 0..3) or 4×4 (16 tiles, levels 4..6)
 * geometric mosaic of tiles (`shape`, `colorIndex`, `rotationDeg`, `hollow`)
 * using the SDK's seeded RNG (`createRng`). Frame A and Frame B are identical
 * on every cell except `changedIndex`:
 *  - Levels 0..1 (`dual-feature`): bold color + shape change.
 *  - Levels 2..3 (`single-feature`): shape-only or hollow-fill toggle.
 *  - Levels 4..6 (`rotation`): subtle 90°/180° rotation of an asymmetric
 *    directional triangle or single-feature swap on a 4×4 board.
 *
 * Adaptive mode runs a live 7-level (0..6) 2-up / 1-down staircase via
 * `@/sdk/adaptive`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import {
  challengeRatingForDifficulty,
  clamp01,
} from '@/components/game-host/studio-persist';

export const GAME_ID = 'attention-change-flicker';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const FLICKER_MASK_MS = 160;
export const SPOT_BASE_POINTS = 100;
export const WRONG_TAP_PENALTY = 15;

export const FLICKER_SHAPES = [
  'circle',
  'triangle',
  'diamond',
  'square',
  'star',
  'hex',
] as const;
export type FlickerShape = (typeof FLICKER_SHAPES)[number];

export const FLICKER_COLOR_INDICES = [0, 1, 2, 3, 4] as const;
export type FlickerColorIndex = (typeof FLICKER_COLOR_INDICES)[number];

export const FLICKER_ROTATIONS = [0, 90, 180, 270] as const;
export type FlickerRotation = (typeof FLICKER_ROTATIONS)[number];

export type FlickerGridSize = 3 | 4;
export type FlickerChangeTier = 'dual-feature' | 'single-feature' | 'rotation';
export type FlickerChangeKind = 'color-shape' | 'shape' | 'hollow' | 'rotation';
export type FlickerDisplayFrame = 'frame-a' | 'mask' | 'frame-b';

export interface FlickerTile {
  readonly shape: FlickerShape;
  readonly colorIndex: FlickerColorIndex;
  readonly rotationDeg: FlickerRotation;
  readonly hollow: boolean;
}

export interface FlickerRound {
  readonly index: number;
  readonly gridSize: FlickerGridSize;
  readonly frameA: readonly FlickerTile[];
  readonly frameB: readonly FlickerTile[];
  /** Zero-based flat index (`0 .. gridSize * gridSize - 1`) of the single changing cell. */
  readonly changedIndex: number;
  readonly changeTier: FlickerChangeTier;
  readonly changeKind: FlickerChangeKind;
  readonly allowedChanges: readonly FlickerChangeKind[];
  readonly frameMs: number;
  readonly maskMs: number;
  readonly roundLimitMs: number;
}

export interface DifficultyRoundSpec {
  readonly gridSize: FlickerGridSize;
  readonly changeTier: FlickerChangeTier;
  readonly allowedChanges: readonly FlickerChangeKind[];
  readonly frameMs: number;
  readonly maskMs: number;
  readonly roundLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly minGridSize: FlickerGridSize;
  readonly maxGridSize: FlickerGridSize;
  readonly frameMs: number;
  readonly maskMs: number;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
  readonly roundPlan: readonly DifficultyRoundSpec[];
}

export interface FlickerAdaptiveLevelConfig {
  readonly level: number;
  readonly gridSize: FlickerGridSize;
  readonly changeTier: FlickerChangeTier;
  readonly allowedChanges: readonly FlickerChangeKind[];
  readonly frameMs: number;
  readonly maskMs: number;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const FLICKER_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level 2-up / 1-down adaptive staircase (levels 0..6).
 * Scales grid size (3×3 -> 4×4), change subtlety (dual-feature -> single-feature -> rotation),
 * `frameMs` (820 -> 520), `roundLimitMs` (12000 -> 7500), and live `challengeRating` (0.22 -> 0.94).
 */
export const FLICKER_ADAPTIVE_LEVELS: readonly FlickerAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    gridSize: 3,
    changeTier: 'dual-feature',
    allowedChanges: ['color-shape'],
    frameMs: 820,
    maskMs: FLICKER_MASK_MS,
    roundLimitMs: 12_000,
    challengeRating: 0.22,
  },
  {
    level: 1,
    gridSize: 3,
    changeTier: 'dual-feature',
    allowedChanges: ['color-shape'],
    frameMs: 760,
    maskMs: FLICKER_MASK_MS,
    roundLimitMs: 11_200,
    challengeRating: 0.34,
  },
  {
    level: 2,
    gridSize: 3,
    changeTier: 'single-feature',
    allowedChanges: ['shape', 'hollow'],
    frameMs: 710,
    maskMs: FLICKER_MASK_MS,
    roundLimitMs: 10_400,
    challengeRating: 0.46,
  },
  {
    level: 3,
    gridSize: 3,
    changeTier: 'single-feature',
    allowedChanges: ['shape', 'hollow'],
    frameMs: 660,
    maskMs: FLICKER_MASK_MS,
    roundLimitMs: 9_600,
    challengeRating: 0.58,
  },
  {
    level: 4,
    gridSize: 4,
    changeTier: 'rotation',
    allowedChanges: ['shape', 'hollow', 'rotation'],
    frameMs: 620,
    maskMs: FLICKER_MASK_MS,
    roundLimitMs: 8_900,
    challengeRating: 0.70,
  },
  {
    level: 5,
    gridSize: 4,
    changeTier: 'rotation',
    allowedChanges: ['hollow', 'rotation'],
    frameMs: 570,
    maskMs: FLICKER_MASK_MS,
    roundLimitMs: 8_200,
    challengeRating: 0.82,
  },
  {
    level: 6,
    gridSize: 4,
    changeTier: 'rotation',
    allowedChanges: ['rotation'],
    frameMs: 520,
    maskMs: FLICKER_MASK_MS,
    roundLimitMs: 7_500,
    challengeRating: 0.94,
  },
]);

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly tappedIndex: number | null;
  readonly changedIndex: number;
  readonly pointsEarned: number;
  readonly spottingMs: number;
  readonly flickerCycles: number;
}

export interface FlickerWatchStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCorrect: number;
  readonly roundsWrong: number;
  readonly roundsTimedOut: number;
  readonly wrongTaps: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly spottingTimesMs: readonly number[];
  readonly spottingCycles: readonly number[];
}

export type FlickerWatchPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface FlickerWatchState {
  readonly phase: FlickerWatchPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly FlickerRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly roundElapsedMs: number;
  readonly displayFrame: FlickerDisplayFrame;
  readonly flickerCycles: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: FlickerWatchStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type FlickerWatchAction =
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
  | { readonly type: 'tap-tile'; readonly tileIndex: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

/**
 * Only `'triangle'` carries an asymmetric directional arrowhead/chevron silhouette
 * whose 90°/180°/270° rotations are unmistakably distinct.
 */
export function isAsymmetricRotatableShape(shape: FlickerShape): boolean {
  return shape === 'triangle';
}

/** Exact equality check between two tiles. */
export function areTilesEqual(a: FlickerTile, b: FlickerTile): boolean {
  return (
    a.shape === b.shape &&
    a.colorIndex === b.colorIndex &&
    a.rotationDeg === b.rotationDeg &&
    a.hollow === b.hollow
  );
}

/**
 * Visual perceptibility check: confirms two tiles visibly differ in shape,
 * color, hollow fill, or orientation on an asymmetric directional shape.
 */
export function areTilesVisiblyDifferent(a: FlickerTile, b: FlickerTile): boolean {
  if (a.shape !== b.shape) return true;
  if (a.colorIndex !== b.colorIndex) return true;
  if (a.hollow !== b.hollow) return true;
  if (isAsymmetricRotatableShape(a.shape) && a.rotationDeg !== b.rotationDeg) return true;
  return false;
}

/**
 * Derive the deterministic Rensink flicker display phase (`frame-a` -> `mask` -> `frame-b` -> `mask`)
 * and 1-indexed flicker cycle count from elapsed round time.
 */
export function resolveFlickerCycle(
  elapsedMs: number,
  frameMs: number,
  maskMs: number,
): { readonly displayFrame: FlickerDisplayFrame; readonly flickerCycles: number } {
  const safeElapsed = Math.max(0, elapsedMs);
  const safeFrame = Math.max(100, frameMs);
  const safeMask = Math.max(40, maskMs);
  const cycleMs = 2 * safeFrame + 2 * safeMask;
  const completedCycles = Math.floor(safeElapsed / cycleMs);
  const pos = safeElapsed % cycleMs;

  let displayFrame: FlickerDisplayFrame;
  if (pos < safeFrame) {
    displayFrame = 'frame-a';
  } else if (pos < safeFrame + safeMask) {
    displayFrame = 'mask';
  } else if (pos < 2 * safeFrame + safeMask) {
    displayFrame = 'frame-b';
  } else {
    displayFrame = 'mask';
  }

  return {
    displayFrame,
    flickerCycles: completedCycles + 1,
  };
}

export function getFlickerAdaptiveLevel(level: number): FlickerAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(FLICKER_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return FLICKER_ADAPTIVE_LEVELS[clamped];
}

export function createFlickerStaircase(
  startLevel = FLICKER_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: FLICKER_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepFlickerAdaptiveStaircase(
  staircase: StaircaseState,
  spottedCorrectly: boolean,
): StaircaseState {
  return stepStaircase(staircase, spottedCorrectly);
}

export function computeFlickerAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getFlickerAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getFlickerAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/**
 * Canonical difficulty configuration mapping for all 5 DifficultyLevels:
 * - `easy`: 8 rounds
 * - `normal`: 10 rounds
 * - `hard`: 12 rounds
 * - `expert`: 12 rounds
 * - `adaptive`: 10 rounds (live 7-level 2-up / 1-down staircase)
 */
export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        minGridSize: 3,
        maxGridSize: 3,
        frameMs: 780,
        maskMs: FLICKER_MASK_MS,
        roundLimitMs: 11_800,
        challengeRating: challengeRatingForDifficulty('easy'),
        roundPlan: [
          {
            gridSize: 3,
            changeTier: 'dual-feature',
            allowedChanges: ['color-shape'],
            frameMs: 820,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 12_000,
          },
          {
            gridSize: 3,
            changeTier: 'dual-feature',
            allowedChanges: ['color-shape'],
            frameMs: 820,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 12_000,
          },
          {
            gridSize: 3,
            changeTier: 'dual-feature',
            allowedChanges: ['color-shape'],
            frameMs: 800,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 12_000,
          },
          {
            gridSize: 3,
            changeTier: 'dual-feature',
            allowedChanges: ['color-shape'],
            frameMs: 780,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 11_600,
          },
          {
            gridSize: 3,
            changeTier: 'dual-feature',
            allowedChanges: ['color-shape'],
            frameMs: 760,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 11_600,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 760,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 11_200,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 740,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 11_200,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 740,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 11_000,
          },
        ],
      };

    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        minGridSize: 3,
        maxGridSize: 4,
        frameMs: 680,
        maskMs: FLICKER_MASK_MS,
        roundLimitMs: 10_000,
        challengeRating: challengeRatingForDifficulty('normal'),
        roundPlan: [
          {
            gridSize: 3,
            changeTier: 'dual-feature',
            allowedChanges: ['color-shape'],
            frameMs: 740,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 10_800,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 720,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 10_500,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 710,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 10_400,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 690,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 10_000,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 670,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 9_800,
          },
          {
            gridSize: 3,
            changeTier: 'single-feature',
            allowedChanges: ['shape', 'hollow'],
            frameMs: 660,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 9_600,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['shape', 'hollow', 'rotation'],
            frameMs: 640,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 9_400,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['shape', 'hollow', 'rotation'],
            frameMs: 620,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 9_200,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['shape', 'hollow', 'rotation'],
            frameMs: 620,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 9_000,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 600,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_800,
          },
        ],
      };

    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        minGridSize: 4,
        maxGridSize: 4,
        frameMs: 590,
        maskMs: FLICKER_MASK_MS,
        roundLimitMs: 8_500,
        challengeRating: challengeRatingForDifficulty('hard'),
        roundPlan: [
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['shape', 'hollow', 'rotation'],
            frameMs: 620,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 9_000,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['shape', 'hollow', 'rotation'],
            frameMs: 620,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 9_000,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['shape', 'hollow', 'rotation'],
            frameMs: 610,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_800,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['shape', 'hollow', 'rotation'],
            frameMs: 600,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_800,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 590,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_600,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 590,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_500,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 580,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_400,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 580,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_300,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 570,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_200,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 560,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_100,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 560,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_000,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 550,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_000,
          },
        ],
      };

    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        minGridSize: 4,
        maxGridSize: 4,
        frameMs: 535,
        maskMs: FLICKER_MASK_MS,
        roundLimitMs: 7_700,
        challengeRating: challengeRatingForDifficulty('expert'),
        roundPlan: [
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 560,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_000,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 550,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 8_000,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 550,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_900,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['hollow', 'rotation'],
            frameMs: 540,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_800,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 540,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_800,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 535,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_700,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 530,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_700,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 530,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_600,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 525,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_600,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 525,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_500,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 520,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_500,
          },
          {
            gridSize: 4,
            changeTier: 'rotation',
            allowedChanges: ['rotation'],
            frameMs: 520,
            maskMs: FLICKER_MASK_MS,
            roundLimitMs: 7_500,
          },
        ],
      };

    case 'adaptive': {
      const start = getFlickerAdaptiveLevel(FLICKER_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        minGridSize: 3,
        maxGridSize: 4,
        frameMs: start.frameMs,
        maskMs: start.maskMs,
        roundLimitMs: start.roundLimitMs,
        challengeRating: start.challengeRating,
        roundPlan: [],
      };
    }

    default:
      return assertExhaustive(level, `${GAME_ID}:difficultyConfigFor`);
  }
}

function mutateTileForChange(
  base: FlickerTile,
  changeKind: FlickerChangeKind,
  rng: ReturnType<typeof createRng>,
): { readonly tileA: FlickerTile; readonly tileB: FlickerTile } {
  switch (changeKind) {
    case 'color-shape': {
      const shapeCandidates = FLICKER_SHAPES.filter((s) => s !== base.shape);
      const nextShape = shapeCandidates[rng.nextInt(shapeCandidates.length)];
      const colorCandidates = FLICKER_COLOR_INDICES.filter((c) => c !== base.colorIndex);
      const nextColor = colorCandidates[rng.nextInt(colorCandidates.length)];
      const nextRotation: FlickerRotation = isAsymmetricRotatableShape(nextShape)
        ? FLICKER_ROTATIONS[rng.nextInt(FLICKER_ROTATIONS.length)]
        : 0;
      return {
        tileA: base,
        tileB: {
          shape: nextShape,
          colorIndex: nextColor,
          rotationDeg: nextRotation,
          hollow: base.hollow,
        },
      };
    }

    case 'shape': {
      const shapeCandidates = FLICKER_SHAPES.filter((s) => s !== base.shape);
      const nextShape = shapeCandidates[rng.nextInt(shapeCandidates.length)];
      const nextRotation: FlickerRotation = isAsymmetricRotatableShape(nextShape)
        ? isAsymmetricRotatableShape(base.shape)
          ? base.rotationDeg
          : FLICKER_ROTATIONS[rng.nextInt(FLICKER_ROTATIONS.length)]
        : 0;
      return {
        tileA: base,
        tileB: {
          shape: nextShape,
          colorIndex: base.colorIndex,
          rotationDeg: nextRotation,
          hollow: base.hollow,
        },
      };
    }

    case 'hollow': {
      return {
        tileA: base,
        tileB: {
          ...base,
          hollow: !base.hollow,
        },
      };
    }

    case 'rotation': {
      // Orientation changes are guaranteed to use the asymmetric directional
      // triangle so a 90° or 180° rotation is always visibly distinct.
      const startRotation: FlickerRotation = isAsymmetricRotatableShape(base.shape)
        ? base.rotationDeg
        : FLICKER_ROTATIONS[rng.nextInt(FLICKER_ROTATIONS.length)];
      const delta = rng.nextInt(2) === 0 ? 90 : 180;
      const nextRotation = ((startRotation + delta) % 360) as FlickerRotation;

      const tileA: FlickerTile = {
        shape: 'triangle',
        colorIndex: base.colorIndex,
        rotationDeg: startRotation,
        hollow: base.hollow,
      };
      const tileB: FlickerTile = {
        shape: 'triangle',
        colorIndex: base.colorIndex,
        rotationDeg: nextRotation,
        hollow: base.hollow,
      };
      return { tileA, tileB };
    }

    default:
      return assertExhaustive(changeKind, `${GAME_ID}:mutateTileForChange`);
  }
}

/**
 * Deterministic generator for one Flicker Watch round.
 *
 * Guarantees:
 * - Exact cell count (`gridSize * gridSize`: 9 for 3×3, 16 for 4×4).
 * - Balanced geometric shapes, colorblind-safe color indices (`0..4`), and hollow/solid mix.
 * - Exactly ONE cell (`changedIndex`) differs between `frameA` and `frameB`.
 * - Non-rotatable shapes always have `rotationDeg === 0`.
 * - `'rotation'` mutations always place an asymmetric `'triangle'` at `changedIndex`
 *   with a 90° or 180° turn so the change is never visually invisible.
 */
export function generateFlickerRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly gridSize: FlickerGridSize;
  readonly changeTier: FlickerChangeTier;
  readonly allowedChanges: readonly FlickerChangeKind[];
  readonly frameMs: number;
  readonly maskMs: number;
  readonly roundLimitMs: number;
  readonly streamKey: string;
}): FlickerRound {
  const {
    seed,
    roundIndex,
    gridSize,
    changeTier,
    allowedChanges,
    frameMs,
    maskMs,
    roundLimitMs,
    streamKey,
  } = options;

  const totalCells = gridSize * gridSize;
  const safeChanges: readonly FlickerChangeKind[] =
    allowedChanges.length > 0 ? allowedChanges : ['color-shape'];

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${streamKey}::${seed}::r${roundIndex}`,
  );

  // Balanced shape pool across all 6 geometric shapes.
  const shapePool: FlickerShape[] = [];
  const shapeOffset = rng.nextInt(FLICKER_SHAPES.length);
  for (let i = 0; i < totalCells; i += 1) {
    shapePool.push(FLICKER_SHAPES[(i + shapeOffset) % FLICKER_SHAPES.length]);
  }
  const shuffledShapes = rng.shuffle(shapePool);

  // Balanced color index pool across 0..4.
  const colorPool: FlickerColorIndex[] = [];
  const colorOffset = rng.nextInt(FLICKER_COLOR_INDICES.length);
  for (let i = 0; i < totalCells; i += 1) {
    colorPool.push(FLICKER_COLOR_INDICES[(i + colorOffset) % FLICKER_COLOR_INDICES.length]);
  }
  const shuffledColors = rng.shuffle(colorPool);

  // Balanced solid / hollow pool.
  const hollowPool: boolean[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    hollowPool.push(i % 2 === 1);
  }
  const shuffledHollow = rng.shuffle(hollowPool);

  const baseTiles: FlickerTile[] = Array.from({ length: totalCells }, (_, idx) => {
    const shape = shuffledShapes[idx];
    const rotationDeg: FlickerRotation = isAsymmetricRotatableShape(shape)
      ? FLICKER_ROTATIONS[rng.nextInt(FLICKER_ROTATIONS.length)]
      : 0;
    return {
      shape,
      colorIndex: shuffledColors[idx],
      rotationDeg,
      hollow: shuffledHollow[idx],
    };
  });

  const changeKind = safeChanges[rng.nextInt(safeChanges.length)];
  const changedIndex = rng.nextInt(totalCells);

  const frameA: FlickerTile[] = [];
  const frameB: FlickerTile[] = [];

  for (let idx = 0; idx < totalCells; idx += 1) {
    if (idx === changedIndex) {
      const { tileA, tileB } = mutateTileForChange(baseTiles[idx], changeKind, rng);
      frameA.push(tileA);
      frameB.push(tileB);
    } else {
      const tile = baseTiles[idx];
      frameA.push(tile);
      frameB.push({ ...tile });
    }
  }

  return {
    index: roundIndex,
    gridSize,
    frameA,
    frameB,
    changedIndex,
    changeTier,
    changeKind,
    allowedChanges: safeChanges,
    frameMs,
    maskMs,
    roundLimitMs,
  };
}

/** Generate a deterministic adaptive round at the live staircase level (`0..6`). */
export function generateAdaptiveFlickerRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): FlickerRound {
  const stepCfg = getFlickerAdaptiveLevel(adaptiveLevel);
  return generateFlickerRound({
    seed,
    roundIndex,
    gridSize: stepCfg.gridSize,
    changeTier: stepCfg.changeTier,
    allowedChanges: stepCfg.allowedChanges,
    frameMs: stepCfg.frameMs,
    maskMs: stepCfg.maskMs,
    roundLimitMs: stepCfg.roundLimitMs,
    streamKey: `adaptive-lvl${stepCfg.level}`,
  });
}

/** Generate a deterministic full session for any difficulty level. */
export function generateFlickerSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly FlickerRound[] } {
  const config = difficultyConfigFor(level);
  if (level === 'adaptive') {
    const rounds = Array.from({ length: config.rounds }, (_, idx) =>
      generateAdaptiveFlickerRound(seed, idx, FLICKER_ADAPTIVE_START_LEVEL),
    );
    return { config, rounds };
  }

  const rounds = config.roundPlan.map((spec, idx) =>
    generateFlickerRound({
      seed,
      roundIndex: idx,
      gridSize: spec.gridSize,
      changeTier: spec.changeTier,
      allowedChanges: spec.allowedChanges,
      frameMs: spec.frameMs,
      maskMs: spec.maskMs,
      roundLimitMs: spec.roundLimitMs,
      streamKey: level,
    }),
  );
  return { config, rounds };
}

export function createEmptyStats(): FlickerWatchStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCorrect: 0,
    roundsWrong: 0,
    roundsTimedOut: 0,
    wrongTaps: 0,
    streak: 0,
    bestStreak: 0,
    spottingTimesMs: [],
    spottingCycles: [],
  };
}

export function meanRoundedMs(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round(sum / values.length);
}

export function meanRoundedCycles(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round((sum / values.length) * 100) / 100;
}

/**
 * Score a correctly spotted change, rewarding fewer flicker cycles and quick spotting.
 */
export function computeSpotPoints(
  round: FlickerRound,
  spottingMs: number,
  flickerCycles: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - spottingMs / Math.max(1, round.roundLimitMs));
  const cycleBonus = Math.max(0, Math.round((5 - flickerCycles) * 35));
  const timeBonus = Math.round(remainingRatio * 60);
  const gridBonus = round.gridSize >= 4 ? 30 : 0;
  const subtletyBonus =
    round.changeKind === 'rotation'
      ? 25
      : round.changeKind === 'shape' || round.changeKind === 'hollow'
        ? 10
        : 0;
  const streakBonus = Math.min(50, Math.max(0, nextStreak - 1) * 10);
  return SPOT_BASE_POINTS + cycleBonus + timeBonus + gridBonus + subtletyBonus + streakBonus;
}

export interface FlickerWatchSummary {
  /** Normalized accuracy in `[0, 1]` (`roundsCorrect / roundsPlayed`). */
  readonly accuracy: number;
  readonly meanSpottingMs: number | null;
  readonly meanFlickerCycles: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: FlickerWatchStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): FlickerWatchSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.roundsCorrect / stats.roundsPlayed) : 0;
  const meanSpottingMs = meanRoundedMs(stats.spottingTimesMs);
  const meanFlickerCycles = meanRoundedCycles(stats.spottingCycles);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanSpottingMs,
      meanFlickerCycles,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const idealMs = Math.max(1_200, config.frameMs * 2 + config.maskMs);
  const speedScore =
    meanSpottingMs === null
      ? 0
      : clamp01(
          1 -
            (meanSpottingMs - idealMs) /
              Math.max(2_400, config.roundLimitMs - idealMs),
        );

  const cycleEfficiency =
    meanFlickerCycles === null
      ? 0
      : clamp01(1 - Math.max(0, meanFlickerCycles - 1) / 4);

  const normalizedResult = clamp01(
    accuracy * 0.65 + cycleEfficiency * 0.2 + speedScore * 0.15,
  );

  return {
    accuracy,
    meanSpottingMs,
    meanFlickerCycles,
    normalizedResult,
  };
}

export function createInitialFlickerWatchState(): FlickerWatchState {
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
    roundElapsedMs: 0,
    displayFrame: 'frame-a',
    flickerCycles: 1,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createFlickerStaircase(FLICKER_ADAPTIVE_START_LEVEL),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function withAdaptiveStepConfig(
  config: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getFlickerAdaptiveLevel(nextStaircase.level);
  return {
    ...config,
    frameMs: stepCfg.frameMs,
    maskMs: stepCfg.maskMs,
    roundLimitMs: stepCfg.roundLimitMs,
    challengeRating: computeFlickerAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function flickerWatchReducer(
  state: FlickerWatchState,
  action: FlickerWatchAction,
): FlickerWatchState {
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
      const initialStaircase = createFlickerStaircase(FLICKER_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly FlickerRound[];

      if (isAdaptive) {
        const startStep = getFlickerAdaptiveLevel(initialStaircase.level);
        config = {
          ...difficultyConfigFor('adaptive'),
          frameMs: startStep.frameMs,
          maskMs: startStep.maskMs,
          roundLimitMs: startStep.roundLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveFlickerRound(action.seed, 0, initialStaircase.level)];
      } else {
        const generated = generateFlickerSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstLimit = rounds[0]?.roundLimitMs ?? config.roundLimitMs;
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
        roundElapsedMs: 0,
        displayFrame: 'frame-a',
        flickerCycles: 1,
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
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const remaining = Math.max(0, state.roundDeadlineMs - action.nowMs);
      const elapsed = Math.max(0, action.nowMs - state.roundStartedAtMs);
      const cycle = resolveFlickerCycle(elapsed, round.frameMs, round.maskMs);

      if (
        remaining === state.roundRemainingMs &&
        elapsed === state.roundElapsedMs &&
        cycle.displayFrame === state.displayFrame &&
        cycle.flickerCycles === state.flickerCycles
      ) {
        return state;
      }

      return {
        ...state,
        roundRemainingMs: remaining,
        roundElapsedMs: elapsed,
        displayFrame: cycle.displayFrame,
        flickerCycles: cycle.flickerCycles,
      };
    }

    case 'tap-tile': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;
      if (action.tileIndex < 0 || action.tileIndex >= round.frameA.length) return state;

      const elapsedMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const remainingMs = Math.max(0, state.roundDeadlineMs - action.nowMs);
      const cycle = resolveFlickerCycle(elapsedMs, round.frameMs, round.maskMs);
      const isCorrect = action.tileIndex === round.changedIndex;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepFlickerAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? withAdaptiveStepConfig(
              state.config,
              nextStaircase,
              state.adaptiveLevelsHistory,
            )
          : state.config;

      if (isCorrect) {
        const nextStreak = state.stats.streak + 1;
        const points = computeSpotPoints(round, elapsedMs, cycle.flickerCycles, nextStreak);
        return {
          ...state,
          phase: 'feedback',
          config: nextConfig,
          staircase: nextStaircase,
          roundRemainingMs: remainingMs,
          roundElapsedMs: elapsedMs,
          displayFrame: 'frame-b',
          flickerCycles: cycle.flickerCycles,
          stats: {
            ...state.stats,
            score: state.stats.score + points,
            roundsPlayed: state.stats.roundsPlayed + 1,
            roundsCorrect: state.stats.roundsCorrect + 1,
            streak: nextStreak,
            bestStreak: Math.max(state.stats.bestStreak, nextStreak),
            spottingTimesMs: [...state.stats.spottingTimesMs, elapsedMs],
            spottingCycles: [...state.stats.spottingCycles, cycle.flickerCycles],
          },
          lastFeedback: {
            kind: 'correct',
            tappedIndex: action.tileIndex,
            changedIndex: round.changedIndex,
            pointsEarned: points,
            spottingMs: elapsedMs,
            flickerCycles: cycle.flickerCycles,
          },
        };
      }

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: remainingMs,
        roundElapsedMs: elapsedMs,
        displayFrame: 'frame-b',
        flickerCycles: cycle.flickerCycles,
        stats: {
          ...state.stats,
          score: Math.max(0, state.stats.score - WRONG_TAP_PENALTY),
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsWrong: state.stats.roundsWrong + 1,
          wrongTaps: state.stats.wrongTaps + 1,
          streak: 0,
        },
        lastFeedback: {
          kind: 'wrong',
          tappedIndex: action.tileIndex,
          changedIndex: round.changedIndex,
          pointsEarned: 0,
          spottingMs: elapsedMs,
          flickerCycles: cycle.flickerCycles,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const cycle = resolveFlickerCycle(round.roundLimitMs, round.frameMs, round.maskMs);
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepFlickerAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? withAdaptiveStepConfig(
              state.config,
              nextStaircase,
              state.adaptiveLevelsHistory,
            )
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        roundElapsedMs: round.roundLimitMs,
        displayFrame: 'frame-b',
        flickerCycles: cycle.flickerCycles,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsTimedOut: state.stats.roundsTimedOut + 1,
          streak: 0,
        },
        lastFeedback: {
          kind: 'timeout',
          tappedIndex: null,
          changedIndex: round.changedIndex,
          pointsEarned: 0,
          spottingMs: round.roundLimitMs,
          flickerCycles: cycle.flickerCycles,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= state.config.rounds) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      let nextConfig = state.config;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveFlickerRound(
          state.seed,
          nextIndex,
          state.staircase.level,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
        nextConfig = withAdaptiveStepConfig(state.config, state.staircase, nextHistory);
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
        config: nextConfig,
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.roundLimitMs,
        roundRemainingMs: nextRound.roundLimitMs,
        roundElapsedMs: 0,
        displayFrame: 'frame-a',
        flickerCycles: 1,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      if (state.phase === 'playing') {
        const frozenRemaining = Math.max(0, state.roundDeadlineMs - action.nowMs);
        const frozenElapsed = Math.max(0, action.nowMs - state.roundStartedAtMs);
        return {
          ...state,
          paused: true,
          roundRemainingMs: frozenRemaining,
          roundElapsedMs: frozenElapsed,
        };
      }
      return {
        ...state,
        paused: true,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (state.phase === 'playing' && round) {
        return {
          ...state,
          paused: false,
          roundStartedAtMs: action.nowMs - state.roundElapsedMs,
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
      const correct = isWin ? total : Math.max(0, Math.floor(total * 0.2));
      const syntheticStats: FlickerWatchStats = {
        ...createEmptyStats(),
        score: isWin ? total * 260 : 90,
        roundsPlayed: total,
        roundsCorrect: correct,
        roundsWrong: total - correct,
        roundsTimedOut: 0,
        wrongTaps: isWin ? 0 : total - correct,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        spottingTimesMs: isWin ? [1_720, 1_950, 1_640] : [5_900],
        spottingCycles: isWin ? [1, 2, 1] : [4],
      };
      const forcedLevel = isWin ? FLICKER_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createFlickerStaircase(forcedLevel);
      const forcedStep = getFlickerAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              frameMs: forcedStep.frameMs,
              maskMs: forcedStep.maskMs,
              roundLimitMs: forcedStep.roundLimitMs,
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
        forcedNormalized: isWin ? 0.96 : 0.14,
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
      return assertExhaustive(action, `${GAME_ID}:flickerWatchReducer`);
  }
}
