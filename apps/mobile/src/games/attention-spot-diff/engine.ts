/**
 * Twin Murals — deterministic Geometric Mosaic Spot-the-Difference attention engine.
 *
 * Generates paired 3×3 or 4×4 Sunburst Canyon geometric mosaic murals populated
 * with colorblind-safe sculpted SVG motifs (`shape`, `tone`, `fill`, `rotation`)
 * using the SDK's seeded RNG (`createRng`). Exactly `diffCount` (1 or 2) tiles
 * differ visibly in shape, solid/hollow fill, or unmistakable 90°/180°
 * orientation on directional shapes (`triangle` / `chevron`) — never an
 * invisible rotation on symmetric shapes (`circle` / `square` / `diamond` / `star`).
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

export const GAME_ID = 'attention-spot-diff';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const DIFF_HIT_POINTS = 45;
export const WRONG_TAP_PENALTY = 15;

export const MURAL_SHAPES = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'star',
  'chevron',
] as const;
export type MuralShape = (typeof MURAL_SHAPES)[number];

export const DIRECTIONAL_SHAPES = ['triangle', 'chevron'] as const;
export type DirectionalMuralShape = (typeof DIRECTIONAL_SHAPES)[number];

export const MURAL_TONES = ['terracotta', 'gold', 'teal', 'indigo'] as const;
export type MuralTone = (typeof MURAL_TONES)[number];

export const MURAL_FILLS = ['solid', 'hollow'] as const;
export type MuralFill = (typeof MURAL_FILLS)[number];

export const MURAL_ROTATIONS = [0, 90, 180, 270] as const;
export type MuralRotation = (typeof MURAL_ROTATIONS)[number];

export type DiffMutationKind = 'shape' | 'fill' | 'rotation';
export type GridSize = 3 | 4;

export interface MuralMotif {
  readonly shape: MuralShape;
  readonly tone: MuralTone;
  readonly fill: MuralFill;
  readonly rotation: MuralRotation;
}

export interface MuralTile {
  readonly id: string;
  /** Zero-based flat index in row-major order (`0 .. gridSize * gridSize - 1`). */
  readonly index: number;
  readonly row: number;
  readonly col: number;
  readonly referenceMotif: MuralMotif;
  readonly targetMotif: MuralMotif;
  readonly isDiff: boolean;
  readonly diffKind: DiffMutationKind | null;
}

export interface MuralRound {
  readonly index: number;
  readonly gridSize: GridSize;
  readonly diffCount: 1 | 2;
  readonly allowedDiffKinds: readonly DiffMutationKind[];
  readonly timeLimitMs: number;
  readonly tiles: readonly MuralTile[];
  readonly diffTileIds: readonly string[];
}

export interface DifficultyRoundSpec {
  readonly gridSize: GridSize;
  readonly diffCount: 1 | 2;
  readonly allowedDiffKinds: readonly DiffMutationKind[];
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly minGridSize: GridSize;
  readonly maxGridSize: GridSize;
  readonly maxDiffCount: 1 | 2;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
  readonly roundPlan: readonly DifficultyRoundSpec[];
}

export interface MuralAdaptiveLevelConfig {
  readonly level: number;
  readonly gridSize: GridSize;
  readonly diffCount: 1 | 2;
  readonly allowedDiffKinds: readonly DiffMutationKind[];
  readonly timeLimitMs: number;
  readonly challengeRating: number;
}

export const MURAL_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level 2-up / 1-down adaptive staircase (levels 0..6).
 * A round passes when all differences are found before timeout with `wrongTaps <= 1`.
 */
export const MURAL_ADAPTIVE_LEVELS: readonly MuralAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    gridSize: 3,
    diffCount: 1,
    allowedDiffKinds: ['shape'],
    timeLimitMs: 13_000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    gridSize: 3,
    diffCount: 1,
    allowedDiffKinds: ['shape', 'fill'],
    timeLimitMs: 11_500,
    challengeRating: 0.3,
  },
  {
    level: 2,
    gridSize: 3,
    diffCount: 1,
    allowedDiffKinds: ['shape', 'fill', 'rotation'],
    timeLimitMs: 10_500,
    challengeRating: 0.46,
  },
  {
    level: 3,
    gridSize: 4,
    diffCount: 1,
    allowedDiffKinds: ['shape', 'fill', 'rotation'],
    timeLimitMs: 12_500,
    challengeRating: 0.62,
  },
  {
    level: 4,
    gridSize: 4,
    diffCount: 2,
    allowedDiffKinds: ['shape', 'fill'],
    timeLimitMs: 14_000,
    challengeRating: 0.76,
  },
  {
    level: 5,
    gridSize: 4,
    diffCount: 2,
    allowedDiffKinds: ['shape', 'fill', 'rotation'],
    timeLimitMs: 12_500,
    challengeRating: 0.88,
  },
  {
    level: 6,
    gridSize: 4,
    diffCount: 2,
    allowedDiffKinds: ['fill', 'rotation'],
    timeLimitMs: 11_000,
    challengeRating: 1.0,
  },
]);

export type RoundFeedbackKind = 'completed' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly pointsEarned: number;
  readonly wrongTaps: number;
  readonly elapsedMs: number;
  readonly foundCount: number;
  readonly diffCount: number;
}

export interface MuralSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCompleted: number;
  readonly roundsTimedOut: number;
  readonly cleanRounds: number;
  readonly diffsFound: number;
  readonly totalDiffs: number;
  readonly wrongTaps: number;
  readonly missedDiffs: number;
  readonly findIntervalsMs: readonly number[];
  readonly roundCompletionTimesMs: readonly number[];
}

export type TwinMuralsPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface TwinMuralsState {
  readonly phase: TwinMuralsPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly MuralRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFindMs: number;
  readonly foundTileIds: readonly string[];
  readonly roundWrongTaps: number;
  readonly wrongFlashTileId: string | null;
  readonly wrongFlashSeq: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: MuralSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type TwinMuralsAction =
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
  | { readonly type: 'tap-tile'; readonly tileId: string; readonly nowMs: number }
  | { readonly type: 'clear-wrong-flash' }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

/** True only for shapes whose 90°/180°/270° rotation is visually unmistakable. */
export function isDirectionalShape(shape: MuralShape): shape is DirectionalMuralShape {
  return shape === 'triangle' || shape === 'chevron';
}

/**
 * Pure visual-visibility check: confirms whether two motifs differ in a
 * perceptible way (shape, fill, tone, or directional-shape rotation).
 */
export function areMotifsVisiblyDifferent(a: MuralMotif, b: MuralMotif): boolean {
  if (a.shape !== b.shape) return true;
  if (a.fill !== b.fill) return true;
  if (a.tone !== b.tone) return true;
  if (isDirectionalShape(a.shape) && a.rotation !== b.rotation) return true;
  return false;
}

export function getMuralAdaptiveLevel(level: number): MuralAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(MURAL_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return MURAL_ADAPTIVE_LEVELS[clamped];
}

export function createMuralStaircase(
  startLevel = MURAL_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: MURAL_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepMuralAdaptiveStaircase(
  staircase: StaircaseState,
  completedBeforeTimeout: boolean,
  roundWrongTaps: number,
): StaircaseState {
  const passed = completedBeforeTimeout && roundWrongTaps <= 1;
  return stepStaircase(staircase, passed);
}

export function computeMuralAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getMuralAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getMuralAdaptiveLevel(lvl).challengeRating,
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
        minGridSize: 3,
        maxGridSize: 3,
        maxDiffCount: 1,
        roundTimeMs: 12_750,
        challengeRating: challengeRatingForDifficulty('easy'),
        roundPlan: [
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape'], timeLimitMs: 13_500 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape'], timeLimitMs: 13_500 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape'], timeLimitMs: 13_000 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape'], timeLimitMs: 13_000 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 12_500 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 12_500 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 12_000 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 11_500 },
        ],
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 9,
        minGridSize: 3,
        maxGridSize: 4,
        maxDiffCount: 1,
        roundTimeMs: 11_800,
        challengeRating: challengeRatingForDifficulty('normal'),
        roundPlan: [
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 12_000 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 11_500 },
          { gridSize: 3, diffCount: 1, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 11_500 },
          {
            gridSize: 3,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 11_000,
          },
          {
            gridSize: 3,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 10_500,
          },
          {
            gridSize: 3,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 10_500,
          },
          {
            gridSize: 4,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 13_000,
          },
          {
            gridSize: 4,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
          {
            gridSize: 4,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
        ],
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 10,
        minGridSize: 4,
        maxGridSize: 4,
        maxDiffCount: 2,
        roundTimeMs: 13_100,
        challengeRating: challengeRatingForDifficulty('hard'),
        roundPlan: [
          {
            gridSize: 4,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
          {
            gridSize: 4,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
          {
            gridSize: 4,
            diffCount: 1,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_000,
          },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 14_000 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 14_000 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 13_500 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['shape', 'fill'], timeLimitMs: 13_500 },
          {
            gridSize: 4,
            diffCount: 2,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 13_000,
          },
          {
            gridSize: 4,
            diffCount: 2,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
          {
            gridSize: 4,
            diffCount: 2,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
        ],
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 10,
        minGridSize: 4,
        maxGridSize: 4,
        maxDiffCount: 2,
        roundTimeMs: 11_700,
        challengeRating: challengeRatingForDifficulty('expert'),
        roundPlan: [
          {
            gridSize: 4,
            diffCount: 2,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
          {
            gridSize: 4,
            diffCount: 2,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_500,
          },
          {
            gridSize: 4,
            diffCount: 2,
            allowedDiffKinds: ['shape', 'fill', 'rotation'],
            timeLimitMs: 12_000,
          },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['fill', 'rotation'], timeLimitMs: 12_000 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['fill', 'rotation'], timeLimitMs: 12_000 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['fill', 'rotation'], timeLimitMs: 11_500 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['fill', 'rotation'], timeLimitMs: 11_500 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['fill', 'rotation'], timeLimitMs: 11_000 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['fill', 'rotation'], timeLimitMs: 11_000 },
          { gridSize: 4, diffCount: 2, allowedDiffKinds: ['fill', 'rotation'], timeLimitMs: 11_000 },
        ],
      };
    case 'adaptive': {
      const start = getMuralAdaptiveLevel(MURAL_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 9,
        minGridSize: 3,
        maxGridSize: 4,
        maxDiffCount: 2,
        roundTimeMs: start.timeLimitMs,
        challengeRating: start.challengeRating,
        roundPlan: [],
      };
    }
  }
}

function mutateMotifForDiff(
  base: MuralMotif,
  diffKind: DiffMutationKind,
  rng: ReturnType<typeof createRng>,
): { readonly referenceMotif: MuralMotif; readonly targetMotif: MuralMotif } {
  switch (diffKind) {
    case 'shape': {
      const candidates = MURAL_SHAPES.filter((shape) => shape !== base.shape);
      const nextShape = candidates[rng.nextInt(candidates.length)];
      const nextRotation: MuralRotation = isDirectionalShape(nextShape)
        ? isDirectionalShape(base.shape)
          ? base.rotation
          : MURAL_ROTATIONS[rng.nextInt(MURAL_ROTATIONS.length)]
        : 0;
      return {
        referenceMotif: base,
        targetMotif: {
          shape: nextShape,
          tone: base.tone,
          fill: base.fill,
          rotation: nextRotation,
        },
      };
    }

    case 'fill': {
      const nextFill: MuralFill = base.fill === 'solid' ? 'hollow' : 'solid';
      return {
        referenceMotif: base,
        targetMotif: {
          ...base,
          fill: nextFill,
        },
      };
    }

    case 'rotation': {
      // Rotation differences are strictly applied to directional shapes
      // (`triangle` or `chevron`) with a 90° or 180° turn so the change is
      // never an invisible rotation on a symmetric shape.
      const directionalShape: DirectionalMuralShape = isDirectionalShape(base.shape)
        ? base.shape
        : DIRECTIONAL_SHAPES[rng.nextInt(DIRECTIONAL_SHAPES.length)];
      const refRotation: MuralRotation = isDirectionalShape(base.shape)
        ? base.rotation
        : MURAL_ROTATIONS[rng.nextInt(MURAL_ROTATIONS.length)];
      const delta = rng.nextInt(2) === 0 ? 90 : 180;
      const targetRotation = ((refRotation + delta) % 360) as MuralRotation;

      const referenceMotif: MuralMotif = {
        shape: directionalShape,
        tone: base.tone,
        fill: base.fill,
        rotation: refRotation,
      };
      const targetMotif: MuralMotif = {
        shape: directionalShape,
        tone: base.tone,
        fill: base.fill,
        rotation: targetRotation,
      };
      return { referenceMotif, targetMotif };
    }

    default:
      return assertExhaustive(diffKind, `${GAME_ID}:mutateMotifForDiff`);
  }
}

/**
 * Deterministic generator for one Twin Murals round.
 *
 * Guarantees:
 * - Exact cell count (`gridSize * gridSize`, 9 or 16).
 * - Balanced tones across the mosaic for crisp visual variety.
 * - Exactly `diffCount` (1 or 2) differing tiles, each mutated by a permitted
 *   colorblind-safe `diffKind` (`shape`, `fill`, or directional `rotation`).
 * - Every non-diff tile is identical between reference and target murals.
 */
export function generateMuralRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly gridSize: GridSize;
  readonly diffCount: 1 | 2;
  readonly allowedDiffKinds: readonly DiffMutationKind[];
  readonly timeLimitMs: number;
  readonly streamKey: string;
}): MuralRound {
  const {
    seed,
    roundIndex,
    gridSize,
    diffCount,
    allowedDiffKinds,
    timeLimitMs,
    streamKey,
  } = options;

  const totalCells = gridSize * gridSize;
  const safeKinds: readonly DiffMutationKind[] =
    allowedDiffKinds.length > 0 ? allowedDiffKinds : ['shape'];

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${streamKey}::${seed}::r${roundIndex}`,
  );

  // Build balanced tone distribution so every mural feels like a vibrant canyon mosaic.
  const tonePool: MuralTone[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    tonePool.push(MURAL_TONES[i % MURAL_TONES.length]);
  }
  const shuffledTones = rng.shuffle(tonePool);

  // Build balanced shape pool across all 6 geometric motifs.
  const shapePool: MuralShape[] = [];
  const shapeOffset = rng.nextInt(MURAL_SHAPES.length);
  for (let i = 0; i < totalCells; i += 1) {
    shapePool.push(MURAL_SHAPES[(i + shapeOffset) % MURAL_SHAPES.length]);
  }
  const shuffledShapes = rng.shuffle(shapePool);

  // Build balanced fill pool (mix of solid and hollow motifs).
  const fillPool: MuralFill[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    fillPool.push(i % 2 === 0 ? 'solid' : 'hollow');
  }
  const shuffledFills = rng.shuffle(fillPool);

  const baseMotifs: MuralMotif[] = Array.from({ length: totalCells }, (_, idx) => {
    const shape = shuffledShapes[idx];
    const rotation: MuralRotation = isDirectionalShape(shape)
      ? MURAL_ROTATIONS[rng.nextInt(MURAL_ROTATIONS.length)]
      : 0;
    return {
      shape,
      tone: shuffledTones[idx],
      fill: shuffledFills[idx],
      rotation,
    };
  });

  // Choose exact `diffCount` distinct indices across the mural.
  const allIndices = rng.shuffle(Array.from({ length: totalCells }, (_, i) => i));
  const chosenDiffIndices = allIndices.slice(0, diffCount);
  const shuffledKinds = rng.shuffle([...safeKinds]);
  const diffKindByIndex = new Map<number, DiffMutationKind>();
  for (let k = 0; k < chosenDiffIndices.length; k += 1) {
    diffKindByIndex.set(
      chosenDiffIndices[k],
      shuffledKinds[k % shuffledKinds.length],
    );
  }

  const diffTileIds: string[] = [];
  const tiles: MuralTile[] = baseMotifs.map((base, idx) => {
    const id = `m-${roundIndex}-${idx}`;
    const diffKind = diffKindByIndex.get(idx) ?? null;

    if (diffKind === null) {
      return {
        id,
        index: idx,
        row: Math.floor(idx / gridSize),
        col: idx % gridSize,
        referenceMotif: base,
        targetMotif: { ...base },
        isDiff: false,
        diffKind: null,
      };
    }

    const { referenceMotif, targetMotif } = mutateMotifForDiff(base, diffKind, rng);
    diffTileIds.push(id);
    return {
      id,
      index: idx,
      row: Math.floor(idx / gridSize),
      col: idx % gridSize,
      referenceMotif,
      targetMotif,
      isDiff: true,
      diffKind,
    };
  });

  return {
    index: roundIndex,
    gridSize,
    diffCount,
    allowedDiffKinds: safeKinds,
    timeLimitMs,
    tiles,
    diffTileIds,
  };
}

/** Generate a single deterministic adaptive round at the live staircase level. */
export function generateAdaptiveMuralRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): MuralRound {
  const stepCfg = getMuralAdaptiveLevel(adaptiveLevel);
  return generateMuralRound({
    seed,
    roundIndex,
    gridSize: stepCfg.gridSize,
    diffCount: stepCfg.diffCount,
    allowedDiffKinds: stepCfg.allowedDiffKinds,
    timeLimitMs: stepCfg.timeLimitMs,
    streamKey: `adaptive-lvl${stepCfg.level}`,
  });
}

/** Generate a deterministic full session for a difficulty profile. */
export function generateMuralSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly MuralRound[] } {
  const config = difficultyConfigFor(level);
  if (level === 'adaptive') {
    const rounds = Array.from({ length: config.rounds }, (_, idx) =>
      generateAdaptiveMuralRound(seed, idx, MURAL_ADAPTIVE_START_LEVEL),
    );
    return { config, rounds };
  }

  const rounds = config.roundPlan.map((spec, idx) =>
    generateMuralRound({
      seed,
      roundIndex: idx,
      gridSize: spec.gridSize,
      diffCount: spec.diffCount,
      allowedDiffKinds: spec.allowedDiffKinds,
      timeLimitMs: spec.timeLimitMs,
      streamKey: level,
    }),
  );
  return { config, rounds };
}

export function createEmptyStats(): MuralSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCompleted: 0,
    roundsTimedOut: 0,
    cleanRounds: 0,
    diffsFound: 0,
    totalDiffs: 0,
    wrongTaps: 0,
    missedDiffs: 0,
    findIntervalsMs: [],
    roundCompletionTimesMs: [],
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

export function computeRoundCompletionBonus(
  round: MuralRound,
  elapsedMs: number,
  roundWrongTaps: number,
): number {
  const remainingRatio = clamp01(1 - elapsedMs / Math.max(1, round.timeLimitMs));
  const baseBonus = 90;
  const speedBonus = Math.round(remainingRatio * 130);
  const cleanBonus = roundWrongTaps === 0 ? 60 : roundWrongTaps === 1 ? 25 : 0;
  const multiDiffBonus = round.diffCount >= 2 ? 45 : 0;
  const gridBonus = round.gridSize >= 4 ? 25 : 0;
  return baseBonus + speedBonus + cleanBonus + multiDiffBonus + gridBonus;
}

export interface MuralSessionSummary {
  readonly completionRate: number;
  readonly precision: number;
  readonly discoveryRate: number;
  readonly meanRoundMs: number | null;
  readonly meanFindIntervalMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: MuralSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): MuralSessionSummary {
  const completionRate =
    stats.roundsPlayed > 0 ? stats.roundsCompleted / stats.roundsPlayed : 0;
  const totalTaps = stats.diffsFound + stats.wrongTaps;
  const precision = totalTaps > 0 ? stats.diffsFound / totalTaps : 0;
  const discoveryRate = stats.totalDiffs > 0 ? stats.diffsFound / stats.totalDiffs : 0;
  const meanRoundMs = meanOf(stats.roundCompletionTimesMs);
  const meanFindIntervalMs = meanOf(stats.findIntervalsMs);

  if (forcedNormalized !== null) {
    return {
      completionRate,
      precision,
      discoveryRate,
      meanRoundMs,
      meanFindIntervalMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const idealRoundMs = Math.max(1_800, config.roundTimeMs * 0.25);
  const speedScore =
    meanRoundMs === null
      ? 0
      : clamp01(
          1 -
            (meanRoundMs - idealRoundMs) /
              Math.max(3_200, config.roundTimeMs - idealRoundMs),
        );

  const normalizedResult = clamp01(
    completionRate * 0.45 + precision * 0.3 + discoveryRate * 0.1 + speedScore * 0.15,
  );

  return {
    completionRate,
    precision,
    discoveryRate,
    meanRoundMs,
    meanFindIntervalMs,
    normalizedResult,
  };
}

export function createInitialTwinMuralsState(): TwinMuralsState {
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
    lastFindMs: 0,
    foundTileIds: [],
    roundWrongTaps: 0,
    wrongFlashTileId: null,
    wrongFlashSeq: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createMuralStaircase(MURAL_ADAPTIVE_START_LEVEL),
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
  const stepCfg = getMuralAdaptiveLevel(nextStaircase.level);
  return {
    ...config,
    roundTimeMs: stepCfg.timeLimitMs,
    challengeRating: computeMuralAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function twinMuralsReducer(
  state: TwinMuralsState,
  action: TwinMuralsAction,
): TwinMuralsState {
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
      const initialStaircase = createMuralStaircase(MURAL_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly MuralRound[];

      if (isAdaptive) {
        const startStep = getMuralAdaptiveLevel(initialStaircase.level);
        config = {
          ...difficultyConfigFor('adaptive'),
          roundTimeMs: startStep.timeLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveMuralRound(action.seed, 0, initialStaircase.level)];
      } else {
        const generated = generateMuralSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstLimit = rounds[0]?.timeLimitMs ?? config.roundTimeMs;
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
        lastFindMs: action.nowMs,
        foundTileIds: [],
        roundWrongTaps: 0,
        wrongFlashTileId: null,
        wrongFlashSeq: 0,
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

    case 'clear-wrong-flash':
      if (state.wrongFlashTileId === null) return state;
      return {
        ...state,
        wrongFlashTileId: null,
      };

    case 'tap-tile': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const tile = round.tiles.find((entry) => entry.id === action.tileId);
      if (!tile) return state;

      // Ignore taps on already-found diff tiles so double-taps never penalize.
      if (state.foundTileIds.includes(tile.id)) return state;

      const remainingMs = Math.max(0, state.roundDeadlineMs - action.nowMs);

      if (!tile.isDiff) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          roundWrongTaps: state.roundWrongTaps + 1,
          wrongFlashTileId: tile.id,
          wrongFlashSeq: state.wrongFlashSeq + 1,
          stats: {
            ...state.stats,
            score: Math.max(0, state.stats.score - WRONG_TAP_PENALTY),
            wrongTaps: state.stats.wrongTaps + 1,
          },
        };
      }

      const nextFoundTileIds = [...state.foundTileIds, tile.id];
      const findIntervalMs = Math.max(80, Math.round(action.nowMs - state.lastFindMs));
      const nextFindIntervals = [...state.stats.findIntervalsMs, findIntervalMs];
      const isRoundComplete = nextFoundTileIds.length >= round.diffCount;

      if (!isRoundComplete) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          lastFindMs: action.nowMs,
          foundTileIds: nextFoundTileIds,
          wrongFlashTileId: null,
          stats: {
            ...state.stats,
            score: state.stats.score + DIFF_HIT_POINTS,
            diffsFound: state.stats.diffsFound + 1,
            findIntervalsMs: nextFindIntervals,
          },
        };
      }

      const elapsedMs = Math.max(200, Math.round(action.nowMs - state.roundStartedAtMs));
      const bonus = computeRoundCompletionBonus(round, elapsedMs, state.roundWrongTaps);
      const roundPoints = DIFF_HIT_POINTS + bonus;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepMuralAdaptiveStaircase(state.staircase, true, state.roundWrongTaps)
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
        roundRemainingMs: remainingMs,
        lastFindMs: action.nowMs,
        foundTileIds: nextFoundTileIds,
        wrongFlashTileId: null,
        stats: {
          ...state.stats,
          score: state.stats.score + roundPoints,
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsCompleted: state.stats.roundsCompleted + 1,
          cleanRounds: state.stats.cleanRounds + (state.roundWrongTaps === 0 ? 1 : 0),
          diffsFound: state.stats.diffsFound + 1,
          totalDiffs: state.stats.totalDiffs + round.diffCount,
          findIntervalsMs: nextFindIntervals,
          roundCompletionTimesMs: [...state.stats.roundCompletionTimesMs, elapsedMs],
        },
        lastFeedback: {
          kind: 'completed',
          pointsEarned: roundPoints,
          wrongTaps: state.roundWrongTaps,
          elapsedMs,
          foundCount: round.diffCount,
          diffCount: round.diffCount,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const missed = Math.max(0, round.diffCount - state.foundTileIds.length);
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepMuralAdaptiveStaircase(state.staircase, false, state.roundWrongTaps)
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
        wrongFlashTileId: null,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsTimedOut: state.stats.roundsTimedOut + 1,
          totalDiffs: state.stats.totalDiffs + round.diffCount,
          missedDiffs: state.stats.missedDiffs + missed,
        },
        lastFeedback: {
          kind: 'timeout',
          pointsEarned: 0,
          wrongTaps: state.roundWrongTaps,
          elapsedMs: round.timeLimitMs,
          foundCount: state.foundTileIds.length,
          diffCount: round.diffCount,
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
          wrongFlashTileId: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      let nextConfig = state.config;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveMuralRound(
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
          wrongFlashTileId: null,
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
        roundDeadlineMs: action.nowMs + nextRound.timeLimitMs,
        roundRemainingMs: nextRound.timeLimitMs,
        lastFindMs: action.nowMs,
        foundTileIds: [],
        roundWrongTaps: 0,
        wrongFlashTileId: null,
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
          lastFindMs: action.nowMs,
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
      const completed = isWin ? total : Math.max(0, Math.floor(total * 0.2));
      const syntheticStats: MuralSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 340 : 110,
        roundsPlayed: total,
        roundsCompleted: completed,
        roundsTimedOut: total - completed,
        cleanRounds: isWin ? total : 0,
        diffsFound: isWin ? total : Math.max(1, completed),
        totalDiffs: total,
        wrongTaps: isWin ? 0 : 7,
        missedDiffs: isWin ? 0 : Math.max(0, total - Math.max(1, completed)),
        findIntervalsMs: isWin ? [1_450, 1_620, 1_380] : [4_800, 5_100],
        roundCompletionTimesMs: isWin ? [3_400, 3_900, 3_650] : [10_800],
      };
      const forcedLevel = isWin ? MURAL_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createMuralStaircase(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: getMuralAdaptiveLevel(forcedLevel).timeLimitMs,
              challengeRating: getMuralAdaptiveLevel(forcedLevel).challengeRating,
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
        wrongFlashTileId: null,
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
      return assertExhaustive(action, `${GAME_ID}:twinMuralsReducer`);
  }
}
