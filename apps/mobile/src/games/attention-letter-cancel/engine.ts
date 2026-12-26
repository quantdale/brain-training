/**
 * Glyph Sweep — deterministic d2 / Selective Letter-Cancellation attention engine.
 *
 * Generates 4×4 (16-cell) or 5×4 (20-cell) canyon stone tablets populated with
 * visually confusable character families (`p/q/b/d`, `E/F/L/T`, `C/G/O/Q`,
 * `M/N/W/V`, `B/P/R/D`, `S/5/8/3`) using the SDK's seeded RNG (`createRng`).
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

export const GAME_ID = 'attention-letter-cancel';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const TARGET_HIT_POINTS = 30;
export const FALSE_ALARM_PENALTY = 15;

/** High perceptual-selectivity character families (each has 4 confusable glyphs). */
export const GLYPH_FAMILIES: readonly (readonly [string, string, string, string])[] =
  Object.freeze([
    ['p', 'q', 'b', 'd'],
    ['E', 'F', 'L', 'T'],
    ['C', 'G', 'O', 'Q'],
    ['M', 'N', 'W', 'V'],
    ['B', 'P', 'R', 'D'],
    ['S', '5', '8', '3'],
  ]);

export type BoardCols = 4 | 5;
export type BoardRows = 4;

export interface GlyphTile {
  readonly id: string;
  /** Zero-based flat index in row-major order (`0 .. cols * rows - 1`). */
  readonly index: number;
  readonly row: number;
  readonly col: number;
  readonly glyph: string;
  readonly isTarget: boolean;
}

export interface GlyphRound {
  readonly index: number;
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly familyIndex: number;
  readonly family: readonly string[];
  /** Distinct target glyph(s) to cancel (length 1 or 2). */
  readonly targets: readonly string[];
  /** Exact number of target tile instances on the board. */
  readonly targetCount: number;
  readonly timeLimitMs: number;
  readonly tiles: readonly GlyphTile[];
}

export interface DifficultyRoundSpec {
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly targetGlyphCount: 1 | 2;
  readonly targetInstances: number;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly minTiles: number;
  readonly maxTiles: number;
  readonly maxTargetGlyphs: 1 | 2;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
  readonly roundPlan: readonly DifficultyRoundSpec[];
}

export interface GlyphAdaptiveLevelConfig {
  readonly level: number;
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly targetGlyphCount: 1 | 2;
  readonly targetInstances: number;
  readonly timeLimitMs: number;
  readonly challengeRating: number;
}

export const GLYPH_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level 2-up / 1-down adaptive staircase (levels 0..6).
 * A round passes when all targets are found before timeout with `falseAlarms <= 1`.
 */
export const GLYPH_ADAPTIVE_LEVELS: readonly GlyphAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    cols: 4,
    rows: 4,
    targetGlyphCount: 1,
    targetInstances: 4,
    timeLimitMs: 14_000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    cols: 4,
    rows: 4,
    targetGlyphCount: 1,
    targetInstances: 5,
    timeLimitMs: 12_500,
    challengeRating: 0.3,
  },
  {
    level: 2,
    cols: 5,
    rows: 4,
    targetGlyphCount: 1,
    targetInstances: 5,
    timeLimitMs: 13_000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    cols: 5,
    rows: 4,
    targetGlyphCount: 1,
    targetInstances: 6,
    timeLimitMs: 12_000,
    challengeRating: 0.62,
  },
  {
    level: 4,
    cols: 5,
    rows: 4,
    targetGlyphCount: 2,
    targetInstances: 6,
    timeLimitMs: 13_500,
    challengeRating: 0.76,
  },
  {
    level: 5,
    cols: 5,
    rows: 4,
    targetGlyphCount: 2,
    targetInstances: 7,
    timeLimitMs: 12_500,
    challengeRating: 0.88,
  },
  {
    level: 6,
    cols: 5,
    rows: 4,
    targetGlyphCount: 2,
    targetInstances: 8,
    timeLimitMs: 11_500,
    challengeRating: 1.0,
  },
]);

export type RoundFeedbackKind = 'completed' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly pointsEarned: number;
  readonly falseAlarms: number;
  readonly elapsedMs: number;
  readonly foundCount: number;
  readonly targetCount: number;
}

export interface GlyphSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCompleted: number;
  readonly roundsTimedOut: number;
  readonly cleanRounds: number;
  readonly hits: number;
  readonly totalTargets: number;
  readonly falseAlarms: number;
  readonly missedTargets: number;
  readonly hitIntervalsMs: readonly number[];
  readonly roundCompletionTimesMs: readonly number[];
}

export type GlyphSweepPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface GlyphSweepState {
  readonly phase: GlyphSweepPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly GlyphRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastHitMs: number;
  readonly foundTileIds: readonly string[];
  readonly roundFalseAlarms: number;
  readonly wrongFlashTileId: string | null;
  readonly wrongFlashSeq: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: GlyphSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type GlyphSweepAction =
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

export function getGlyphAdaptiveLevel(level: number): GlyphAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(GLYPH_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return GLYPH_ADAPTIVE_LEVELS[clamped];
}

export function createGlyphStaircase(
  startLevel = GLYPH_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: GLYPH_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepGlyphAdaptiveStaircase(
  staircase: StaircaseState,
  completedBeforeTimeout: boolean,
  roundFalseAlarms: number,
): StaircaseState {
  const passed = completedBeforeTimeout && roundFalseAlarms <= 1;
  return stepStaircase(staircase, passed);
}

export function computeGlyphAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getGlyphAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getGlyphAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 6,
        minTiles: 16,
        maxTiles: 16,
        maxTargetGlyphs: 1,
        roundTimeMs: 13_500,
        challengeRating: challengeRatingForDifficulty('easy'),
        roundPlan: [
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 4, timeLimitMs: 14_000 },
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 4, timeLimitMs: 14_000 },
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 4, timeLimitMs: 13_500 },
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 5, timeLimitMs: 13_500 },
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 5, timeLimitMs: 13_000 },
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 5, timeLimitMs: 12_500 },
        ],
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 7,
        minTiles: 16,
        maxTiles: 20,
        maxTargetGlyphs: 2,
        roundTimeMs: 12_800,
        challengeRating: challengeRatingForDifficulty('normal'),
        roundPlan: [
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 5, timeLimitMs: 13_000 },
          { cols: 4, rows: 4, targetGlyphCount: 1, targetInstances: 5, timeLimitMs: 12_500 },
          { cols: 5, rows: 4, targetGlyphCount: 1, targetInstances: 5, timeLimitMs: 13_000 },
          { cols: 5, rows: 4, targetGlyphCount: 1, targetInstances: 5, timeLimitMs: 13_000 },
          { cols: 5, rows: 4, targetGlyphCount: 1, targetInstances: 6, timeLimitMs: 12_500 },
          { cols: 5, rows: 4, targetGlyphCount: 1, targetInstances: 6, timeLimitMs: 12_000 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 6, timeLimitMs: 13_500 },
        ],
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 8,
        minTiles: 20,
        maxTiles: 20,
        maxTargetGlyphs: 2,
        roundTimeMs: 12_500,
        challengeRating: challengeRatingForDifficulty('hard'),
        roundPlan: [
          { cols: 5, rows: 4, targetGlyphCount: 1, targetInstances: 6, timeLimitMs: 12_000 },
          { cols: 5, rows: 4, targetGlyphCount: 1, targetInstances: 6, timeLimitMs: 12_000 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 6, timeLimitMs: 13_500 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 6, timeLimitMs: 13_000 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 6, timeLimitMs: 13_000 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 7, timeLimitMs: 12_500 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 7, timeLimitMs: 12_500 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 7, timeLimitMs: 12_000 },
        ],
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 8,
        minTiles: 20,
        maxTiles: 20,
        maxTargetGlyphs: 2,
        roundTimeMs: 12_000,
        challengeRating: challengeRatingForDifficulty('expert'),
        roundPlan: [
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 6, timeLimitMs: 12_500 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 7, timeLimitMs: 12_500 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 7, timeLimitMs: 12_000 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 7, timeLimitMs: 12_000 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 8, timeLimitMs: 12_000 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 8, timeLimitMs: 11_500 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 8, timeLimitMs: 11_500 },
          { cols: 5, rows: 4, targetGlyphCount: 2, targetInstances: 8, timeLimitMs: 11_500 },
        ],
      };
    case 'adaptive': {
      const start = getGlyphAdaptiveLevel(GLYPH_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 7,
        minTiles: 16,
        maxTiles: 20,
        maxTargetGlyphs: 2,
        roundTimeMs: start.timeLimitMs,
        challengeRating: start.challengeRating,
        roundPlan: [],
      };
    }
  }
}

/**
 * Deterministic family cycle derived from the session seed so consecutive rounds
 * never repeat the same character family even when adaptive level shifts.
 */
function pickFamilyIndex(seed: string, roundIndex: number): number {
  const cycleIndex = Math.floor(roundIndex / GLYPH_FAMILIES.length);
  const slotInCycle = roundIndex % GLYPH_FAMILIES.length;
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::families::${seed}::c${cycleIndex}`,
  );
  const order = rng.shuffle(
    Array.from({ length: GLYPH_FAMILIES.length }, (_, i) => i),
  );
  return order[slotInCycle];
}

/**
 * Deterministic generator for one Glyph Sweep canyon tablet round.
 *
 * Guarantees:
 * - Exact cell count (`cols * rows`, 16 or 20).
 * - Exact target instance count (`targetInstances`), balanced across all target
 *   glyphs when `targetGlyphCount === 2` so every target appears at least twice.
 * - Every distractor glyph from the chosen confusable family appears at least once.
 */
export function generateGlyphRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly targetGlyphCount: 1 | 2;
  readonly targetInstances: number;
  readonly timeLimitMs: number;
  readonly streamKey: string;
}): GlyphRound {
  const {
    seed,
    roundIndex,
    cols,
    rows,
    targetGlyphCount,
    targetInstances,
    timeLimitMs,
    streamKey,
  } = options;

  const totalCells = cols * rows;
  const safeTargetCount = Math.max(
    targetGlyphCount,
    Math.min(totalCells - 3, Math.round(targetInstances)),
  );

  const familyIndex = pickFamilyIndex(seed, roundIndex);
  const family = GLYPH_FAMILIES[familyIndex];

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${streamKey}::${seed}::r${roundIndex}`,
  );

  const shuffledFamily = rng.shuffle([...family]);
  const targets = shuffledFamily.slice(0, targetGlyphCount);
  const distractors = shuffledFamily.slice(targetGlyphCount);

  // Build exact target glyph slots balanced across the 1 or 2 target glyphs.
  const cellGlyphs: { glyph: string; isTarget: boolean }[] = [];
  if (targets.length === 1) {
    for (let i = 0; i < safeTargetCount; i += 1) {
      cellGlyphs.push({ glyph: targets[0], isTarget: true });
    }
  } else {
    const firstCount = Math.floor(safeTargetCount / 2);
    const secondCount = safeTargetCount - firstCount;
    const swapOrder = rng.nextInt(2) === 1;
    const countA = swapOrder ? secondCount : firstCount;
    const countB = swapOrder ? firstCount : secondCount;
    for (let i = 0; i < countA; i += 1) {
      cellGlyphs.push({ glyph: targets[0], isTarget: true });
    }
    for (let i = 0; i < countB; i += 1) {
      cellGlyphs.push({ glyph: targets[1], isTarget: true });
    }
  }

  // Fill remaining cells with confusable distractors (ensuring each appears >= 1x).
  const distractorNeeded = totalCells - safeTargetCount;
  for (let i = 0; i < distractorNeeded; i += 1) {
    const glyph =
      i < distractors.length
        ? distractors[i]
        : distractors[rng.nextInt(distractors.length)];
    cellGlyphs.push({ glyph, isTarget: false });
  }

  const shuffledCells = rng.shuffle(cellGlyphs);
  const tiles: GlyphTile[] = shuffledCells.map((entry, idx) => ({
    id: `t-${roundIndex}-${idx}`,
    index: idx,
    row: Math.floor(idx / cols),
    col: idx % cols,
    glyph: entry.glyph,
    isTarget: entry.isTarget,
  }));

  return {
    index: roundIndex,
    cols,
    rows,
    familyIndex,
    family,
    targets,
    targetCount: safeTargetCount,
    timeLimitMs,
    tiles,
  };
}

/** Generate a single deterministic adaptive round at the live staircase level. */
export function generateAdaptiveGlyphRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): GlyphRound {
  const stepCfg = getGlyphAdaptiveLevel(adaptiveLevel);
  return generateGlyphRound({
    seed,
    roundIndex,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    targetGlyphCount: stepCfg.targetGlyphCount,
    targetInstances: stepCfg.targetInstances,
    timeLimitMs: stepCfg.timeLimitMs,
    streamKey: `adaptive-lvl${stepCfg.level}`,
  });
}

/** Generate a deterministic full session for a difficulty profile. */
export function generateGlyphSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly GlyphRound[] } {
  const config = difficultyConfigFor(level);
  if (level === 'adaptive') {
    const rounds = Array.from({ length: config.rounds }, (_, idx) =>
      generateAdaptiveGlyphRound(seed, idx, GLYPH_ADAPTIVE_START_LEVEL),
    );
    return { config, rounds };
  }

  const rounds = config.roundPlan.map((spec, idx) =>
    generateGlyphRound({
      seed,
      roundIndex: idx,
      cols: spec.cols,
      rows: spec.rows,
      targetGlyphCount: spec.targetGlyphCount,
      targetInstances: spec.targetInstances,
      timeLimitMs: spec.timeLimitMs,
      streamKey: level,
    }),
  );
  return { config, rounds };
}

export function createEmptyStats(): GlyphSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCompleted: 0,
    roundsTimedOut: 0,
    cleanRounds: 0,
    hits: 0,
    totalTargets: 0,
    falseAlarms: 0,
    missedTargets: 0,
    hitIntervalsMs: [],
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
  round: GlyphRound,
  elapsedMs: number,
  roundFalseAlarms: number,
): number {
  const remainingRatio = clamp01(1 - elapsedMs / Math.max(1, round.timeLimitMs));
  const baseBonus = 100;
  const speedBonus = Math.round(remainingRatio * 140);
  const cleanBonus = roundFalseAlarms === 0 ? 60 : roundFalseAlarms === 1 ? 25 : 0;
  const dualTargetBonus = round.targets.length >= 2 ? 40 : 0;
  return baseBonus + speedBonus + cleanBonus + dualTargetBonus;
}

export interface GlyphSessionSummary {
  readonly completionRate: number;
  readonly precision: number;
  readonly hitRate: number;
  readonly meanRoundMs: number | null;
  readonly meanHitIntervalMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: GlyphSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): GlyphSessionSummary {
  const completionRate =
    stats.roundsPlayed > 0 ? stats.roundsCompleted / stats.roundsPlayed : 0;
  const totalTaps = stats.hits + stats.falseAlarms;
  const precision = totalTaps > 0 ? stats.hits / totalTaps : 0;
  const hitRate = stats.totalTargets > 0 ? stats.hits / stats.totalTargets : 0;
  const meanRoundMs = meanOf(stats.roundCompletionTimesMs);
  const meanHitIntervalMs = meanOf(stats.hitIntervalsMs);

  if (forcedNormalized !== null) {
    return {
      completionRate,
      precision,
      hitRate,
      meanRoundMs,
      meanHitIntervalMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const idealRoundMs = Math.max(2_200, config.roundTimeMs * 0.28);
  const speedScore =
    meanRoundMs === null
      ? 0
      : clamp01(
          1 -
            (meanRoundMs - idealRoundMs) /
              Math.max(3_500, config.roundTimeMs - idealRoundMs),
        );

  const normalizedResult = clamp01(
    completionRate * 0.45 + precision * 0.3 + hitRate * 0.1 + speedScore * 0.15,
  );

  return {
    completionRate,
    precision,
    hitRate,
    meanRoundMs,
    meanHitIntervalMs,
    normalizedResult,
  };
}

export function createInitialGlyphSweepState(): GlyphSweepState {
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
    lastHitMs: 0,
    foundTileIds: [],
    roundFalseAlarms: 0,
    wrongFlashTileId: null,
    wrongFlashSeq: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createGlyphStaircase(GLYPH_ADAPTIVE_START_LEVEL),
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
  const stepCfg = getGlyphAdaptiveLevel(nextStaircase.level);
  return {
    ...config,
    roundTimeMs: stepCfg.timeLimitMs,
    challengeRating: computeGlyphAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function glyphSweepReducer(
  state: GlyphSweepState,
  action: GlyphSweepAction,
): GlyphSweepState {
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
      const initialStaircase = createGlyphStaircase(GLYPH_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly GlyphRound[];

      if (isAdaptive) {
        const startStep = getGlyphAdaptiveLevel(initialStaircase.level);
        config = {
          ...difficultyConfigFor('adaptive'),
          roundTimeMs: startStep.timeLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveGlyphRound(action.seed, 0, initialStaircase.level)];
      } else {
        const generated = generateGlyphSession(action.seed, state.difficulty);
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
        lastHitMs: action.nowMs,
        foundTileIds: [],
        roundFalseAlarms: 0,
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

      // Ignore taps on already-found target tiles so double-taps never penalize.
      if (state.foundTileIds.includes(tile.id)) return state;

      const remainingMs = Math.max(0, state.roundDeadlineMs - action.nowMs);

      if (!tile.isTarget) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          roundFalseAlarms: state.roundFalseAlarms + 1,
          wrongFlashTileId: tile.id,
          wrongFlashSeq: state.wrongFlashSeq + 1,
          stats: {
            ...state.stats,
            score: Math.max(0, state.stats.score - FALSE_ALARM_PENALTY),
            falseAlarms: state.stats.falseAlarms + 1,
          },
        };
      }

      const nextFoundTileIds = [...state.foundTileIds, tile.id];
      const hitIntervalMs = Math.max(80, Math.round(action.nowMs - state.lastHitMs));
      const nextHitIntervals = [...state.stats.hitIntervalsMs, hitIntervalMs];
      const isRoundComplete = nextFoundTileIds.length >= round.targetCount;

      if (!isRoundComplete) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          lastHitMs: action.nowMs,
          foundTileIds: nextFoundTileIds,
          wrongFlashTileId: null,
          stats: {
            ...state.stats,
            score: state.stats.score + TARGET_HIT_POINTS,
            hits: state.stats.hits + 1,
            hitIntervalsMs: nextHitIntervals,
          },
        };
      }

      const elapsedMs = Math.max(200, Math.round(action.nowMs - state.roundStartedAtMs));
      const bonus = computeRoundCompletionBonus(round, elapsedMs, state.roundFalseAlarms);
      const roundPoints = TARGET_HIT_POINTS + bonus;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepGlyphAdaptiveStaircase(state.staircase, true, state.roundFalseAlarms)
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
        lastHitMs: action.nowMs,
        foundTileIds: nextFoundTileIds,
        wrongFlashTileId: null,
        stats: {
          ...state.stats,
          score: state.stats.score + roundPoints,
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsCompleted: state.stats.roundsCompleted + 1,
          cleanRounds: state.stats.cleanRounds + (state.roundFalseAlarms === 0 ? 1 : 0),
          hits: state.stats.hits + 1,
          totalTargets: state.stats.totalTargets + round.targetCount,
          hitIntervalsMs: nextHitIntervals,
          roundCompletionTimesMs: [...state.stats.roundCompletionTimesMs, elapsedMs],
        },
        lastFeedback: {
          kind: 'completed',
          pointsEarned: roundPoints,
          falseAlarms: state.roundFalseAlarms,
          elapsedMs,
          foundCount: round.targetCount,
          targetCount: round.targetCount,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const missed = Math.max(0, round.targetCount - state.foundTileIds.length);
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepGlyphAdaptiveStaircase(state.staircase, false, state.roundFalseAlarms)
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
          totalTargets: state.stats.totalTargets + round.targetCount,
          missedTargets: state.stats.missedTargets + missed,
        },
        lastFeedback: {
          kind: 'timeout',
          pointsEarned: 0,
          falseAlarms: state.roundFalseAlarms,
          elapsedMs: round.timeLimitMs,
          foundCount: state.foundTileIds.length,
          targetCount: round.targetCount,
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
        const nextAdaptiveRound = generateAdaptiveGlyphRound(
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
        lastHitMs: action.nowMs,
        foundTileIds: [],
        roundFalseAlarms: 0,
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
          lastHitMs: action.nowMs,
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
      const syntheticStats: GlyphSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 410 : 120,
        roundsPlayed: total,
        roundsCompleted: completed,
        roundsTimedOut: total - completed,
        cleanRounds: isWin ? total : 0,
        hits: isWin ? total * 6 : 6,
        totalTargets: total * 6,
        falseAlarms: isWin ? 0 : 8,
        missedTargets: isWin ? 0 : total * 6 - 6,
        hitIntervalsMs: isWin ? [580, 640, 610] : [1_650, 1_900],
        roundCompletionTimesMs: isWin ? [4_800, 5_100, 5_300] : [12_400],
      };
      const forcedLevel = isWin ? GLYPH_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createGlyphStaircase(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: getGlyphAdaptiveLevel(forcedLevel).timeLimitMs,
              challengeRating: getGlyphAdaptiveLevel(forcedLevel).challengeRating,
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
      return assertExhaustive(action, `${GAME_ID}:glyphSweepReducer`);
  }
}
