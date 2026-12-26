/**
 * Sum Forge (`math-make-sum`) — deterministic Subset-Sum Grid Puzzle engine.
 *
 * Generates solvable-by-construction clockwork ingot grids (3×3 or 4×3) using
 * the SDK's deterministic seeded RNG (`createRng`), drives a 7-step 2-up/1-down
 * adaptive staircase (`@/sdk/adaptive`), accepts ANY valid subset of >= 2 ingots
 * summing to the furnace target, enforces pause-safe per-round deadlines, and
 * computes normalized performance scores in `[0, 1]`.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import {
  challengeRatingForDifficulty,
  clamp01,
} from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-make-sum';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type GridCols = 3 | 4;
export type GridRows = 3;

export interface IngotTile {
  readonly id: string;
  readonly index: number;
  readonly value: number;
}

export interface SumForgeRound {
  readonly index: number;
  readonly cols: GridCols;
  readonly rows: GridRows;
  readonly target: number;
  readonly tiles: readonly IngotTile[];
  /** Guaranteed valid subset of >= 2 tile indices whose values sum to `target`. */
  readonly solutionIndices: readonly number[];
  readonly solutionSize: number;
  readonly hasNegativeIngots: boolean;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface SumForgeAdaptiveLevelConfig {
  readonly level: number;
  readonly cols: GridCols;
  readonly rows: GridRows;
  readonly minSolutionSize: 2 | 3 | 4;
  readonly maxSolutionSize: 2 | 3 | 4;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minNegativeIngots: number;
  readonly maxNegativeIngots: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const SUM_FORGE_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 2-up / 1-down dynamic adaptive staircase for Sum Forge.
 * Scales grid size (3×3 -> 4×3), target subset cardinality (2 -> 4),
 * ingot value span, cooling negative ingots (levels 4–6), and forge timer.
 */
export const SUM_FORGE_ADAPTIVE_LEVELS: readonly SumForgeAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    cols: 3,
    rows: 3,
    minSolutionSize: 2,
    maxSolutionSize: 2,
    minValue: 2,
    maxValue: 12,
    minNegativeIngots: 0,
    maxNegativeIngots: 0,
    roundTimeMs: 16000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    cols: 3,
    rows: 3,
    minSolutionSize: 2,
    maxSolutionSize: 3,
    minValue: 3,
    maxValue: 16,
    minNegativeIngots: 0,
    maxNegativeIngots: 0,
    roundTimeMs: 15000,
    challengeRating: 0.30,
  },
  {
    level: 2,
    cols: 3,
    rows: 3,
    minSolutionSize: 3,
    maxSolutionSize: 3,
    minValue: 4,
    maxValue: 20,
    minNegativeIngots: 0,
    maxNegativeIngots: 0,
    roundTimeMs: 15000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    cols: 4,
    rows: 3,
    minSolutionSize: 3,
    maxSolutionSize: 3,
    minValue: 5,
    maxValue: 24,
    minNegativeIngots: 0,
    maxNegativeIngots: 0,
    roundTimeMs: 15000,
    challengeRating: 0.62,
  },
  {
    level: 4,
    cols: 4,
    rows: 3,
    minSolutionSize: 3,
    maxSolutionSize: 3,
    minValue: -9,
    maxValue: 28,
    minNegativeIngots: 1,
    maxNegativeIngots: 2,
    roundTimeMs: 16000,
    challengeRating: 0.76,
  },
  {
    level: 5,
    cols: 4,
    rows: 3,
    minSolutionSize: 4,
    maxSolutionSize: 4,
    minValue: -12,
    maxValue: 32,
    minNegativeIngots: 2,
    maxNegativeIngots: 3,
    roundTimeMs: 17000,
    challengeRating: 0.88,
  },
  {
    level: 6,
    cols: 4,
    rows: 3,
    minSolutionSize: 4,
    maxSolutionSize: 4,
    minValue: -15,
    maxValue: 38,
    minNegativeIngots: 2,
    maxNegativeIngots: 4,
    roundTimeMs: 16000,
    challengeRating: 1.0,
  },
]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly cols: GridCols;
  readonly rows: GridRows;
  readonly minSolutionSize: 2 | 3 | 4;
  readonly maxSolutionSize: 2 | 3 | 4;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minNegativeIngots: number;
  readonly maxNegativeIngots: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'cleared' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly selectedIndices: readonly number[];
  readonly solutionIndices: readonly number[];
  readonly selectedSum: number;
  readonly target: number;
  readonly pointsEarned: number;
  readonly solveMs: number | null;
}

export interface SumForgeSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCleared: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly solveTimesMs: readonly number[];
  readonly totalIngotTaps: number;
  readonly clearPresses: number;
  readonly negativeRoundsCleared: number;
  readonly negativeRoundsTotal: number;
}

export interface SumForgeSessionSummary {
  readonly clearRate: number;
  readonly meanSolveMs: number | null;
  readonly normalizedResult: number;
}

export type SumForgePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface SumForgeState {
  readonly phase: SumForgePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly SumForgeRound[];
  readonly roundIndex: number;
  readonly selectedIndices: readonly number[];
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: SumForgeSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevel: number;
  readonly adaptiveCorrectRun: number;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type SumForgeAction =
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
  | { readonly type: 'toggle-ingot'; readonly tileIndex: number; readonly nowMs: number }
  | { readonly type: 'clear-selection' }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function getSumForgeAdaptiveLevel(level: number): SumForgeAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(SUM_FORGE_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return SUM_FORGE_ADAPTIVE_LEVELS[clamped];
}

export function createSumForgeStaircase(
  startLevel: number = SUM_FORGE_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: SUM_FORGE_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 2-up / 1-down staircase transition on each resolved adaptive round. */
export function stepSumForgeAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  cleared: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createSumForgeStaircase(currentLevel);
  const hydrated: StaircaseState = {
    ...base,
    consecutivePasses: Math.max(0, Math.min(1, Math.floor(currentCorrectRun))),
  };
  const next = stepStaircase(hydrated, cleared);
  return {
    nextLevel: next.level,
    nextCorrectRun: next.consecutivePasses,
  };
}

export function computeSumForgeAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getSumForgeAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getSumForgeAdaptiveLevel(lvl).challengeRating,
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
        cols: 3,
        rows: 3,
        minSolutionSize: 2,
        maxSolutionSize: 2,
        minValue: 2,
        maxValue: 14,
        minNegativeIngots: 0,
        maxNegativeIngots: 0,
        roundTimeMs: 16000,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 9,
        cols: 3,
        rows: 3,
        minSolutionSize: 2,
        maxSolutionSize: 3,
        minValue: 3,
        maxValue: 20,
        minNegativeIngots: 0,
        maxNegativeIngots: 0,
        roundTimeMs: 15000,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 10,
        cols: 4,
        rows: 3,
        minSolutionSize: 3,
        maxSolutionSize: 3,
        minValue: -9,
        maxValue: 28,
        minNegativeIngots: 1,
        maxNegativeIngots: 2,
        roundTimeMs: 16000,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 10,
        cols: 4,
        rows: 3,
        minSolutionSize: 4,
        maxSolutionSize: 4,
        minValue: -15,
        maxValue: 38,
        minNegativeIngots: 2,
        maxNegativeIngots: 4,
        roundTimeMs: 16000,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getSumForgeAdaptiveLevel(SUM_FORGE_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        cols: start.cols,
        rows: start.rows,
        minSolutionSize: start.minSolutionSize,
        maxSolutionSize: start.maxSolutionSize,
        minValue: start.minValue,
        maxValue: start.maxValue,
        minNegativeIngots: start.minNegativeIngots,
        maxNegativeIngots: start.maxNegativeIngots,
        roundTimeMs: start.roundTimeMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

export function formatIngotValue(value: number): string {
  return value < 0 ? `\u2212${Math.abs(value)}` : String(value);
}

export function sumSelectedIngots(
  tiles: readonly IngotTile[],
  selectedIndices: readonly number[],
): number {
  let total = 0;
  for (let i = 0; i < selectedIndices.length; i += 1) {
    const tile = tiles[selectedIndices[i]];
    if (tile) {
      total += tile.value;
    }
  }
  return total;
}

export function isValidSubsetMatch(
  tiles: readonly IngotTile[],
  selectedIndices: readonly number[],
  target: number,
): boolean {
  if (selectedIndices.length < 2) return false;
  const seen = new Set<number>();
  let total = 0;
  for (let i = 0; i < selectedIndices.length; i += 1) {
    const idx = selectedIndices[i];
    if (seen.has(idx)) return false;
    const tile = tiles[idx];
    if (!tile) return false;
    seen.add(idx);
    total += tile.value;
  }
  return total === target;
}

interface RoundGenerationSpec {
  readonly cols: GridCols;
  readonly rows: GridRows;
  readonly minSolutionSize: 2 | 3 | 4;
  readonly maxSolutionSize: 2 | 3 | 4;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minNegativeIngots: number;
  readonly maxNegativeIngots: number;
  readonly roundTimeMs: number;
  readonly tierLevel: number;
}

function buildIntRange(minInclusive: number, maxInclusive: number): number[] {
  const out: number[] = [];
  for (let v = minInclusive; v <= maxInclusive; v += 1) {
    if (v !== 0) out.push(v);
  }
  return out;
}

function sampleValuesFromPool(
  rng: Rng,
  pool: readonly number[],
  count: number,
  excluded: ReadonlySet<number>,
): number[] {
  const fresh = pool.filter((v) => !excluded.has(v));
  const picked: number[] = [];
  if (fresh.length >= count) {
    const shuffled = rng.shuffle(fresh);
    for (let i = 0; i < count; i += 1) {
      picked.push(shuffled[i]);
    }
    return picked;
  }
  // Take all available unique values first, then top up from allowed pool entries.
  const shuffledFresh = rng.shuffle(fresh);
  for (let i = 0; i < shuffledFresh.length && picked.length < count; i += 1) {
    picked.push(shuffledFresh[i]);
  }
  const fallbackPool = pool.length > 0 ? pool : [2, 3, 4, 5, 6, 7];
  while (picked.length < count) {
    picked.push(rng.pick(fallbackPool));
  }
  return picked;
}

function generateRoundFromSpec(
  rng: Rng,
  roundIndex: number,
  spec: RoundGenerationSpec,
): SumForgeRound {
  const tileCount = spec.cols * spec.rows;
  const solutionSize =
    spec.minSolutionSize === spec.maxSolutionSize
      ? spec.minSolutionSize
      : rng.nextIntRange(spec.minSolutionSize, spec.maxSolutionSize + 1);

  const posMin = Math.max(2, spec.minValue);
  const posMax = Math.max(posMin + tileCount, spec.maxValue);
  const posPool = buildIntRange(posMin, posMax);

  const allowNegatives = spec.maxNegativeIngots > 0 && spec.minValue < 0;
  const negMin = allowNegatives ? Math.min(-2, spec.minValue) : -2;
  const negMax = -2;
  const negPool = allowNegatives ? buildIntRange(negMin, negMax) : [];

  const desiredNegCount = allowNegatives
    ? rng.nextIntRange(spec.minNegativeIngots, spec.maxNegativeIngots + 1)
    : 0;

  // On rounds with cooling ingots and >= 3-tile solutions, often include a negative
  // ingot inside the canonical solution so players actively reason with negatives.
  let solutionValues: number[] = [];
  let target = 0;
  let solutionNegCount = 0;

  const tryNegInSolution =
    allowNegatives && desiredNegCount > 0 && solutionSize >= 3 && rng.next() < 0.6;

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const useNeg = tryNegInSolution && attempt < 18;
    const negInSol = useNeg
      ? solutionSize >= 4 && desiredNegCount >= 2 && rng.next() < 0.35
        ? 2
        : 1
      : 0;
    const posInSol = solutionSize - negInSol;

    const chosenPos = sampleValuesFromPool(rng, posPool, posInSol, new Set());
    const chosenNeg =
      negInSol > 0 ? sampleValuesFromPool(rng, negPool, negInSol, new Set()) : [];
    const candidate = [...chosenPos, ...chosenNeg];
    const sum = candidate.reduce((acc, v) => acc + v, 0);

    // Target must be a clean positive furnace target and must never equal any single tile.
    if (sum >= Math.max(5, posMin + 2) && candidate.every((v) => v !== sum)) {
      solutionValues = candidate;
      target = sum;
      solutionNegCount = negInSol;
      break;
    }
  }

  // Deterministic guaranteed-valid fallback (all positive >= 2 => sum strictly > every element).
  if (solutionValues.length === 0) {
    solutionValues = sampleValuesFromPool(rng, posPool, solutionSize, new Set());
    target = solutionValues.reduce((acc, v) => acc + v, 0);
    solutionNegCount = 0;
  }

  const remainingSlots = tileCount - solutionValues.length;
  const distractorNegCount = Math.min(
    remainingSlots,
    Math.max(0, desiredNegCount - solutionNegCount),
  );
  const distractorPosCount = remainingSlots - distractorNegCount;

  const usedSet = new Set<number>(solutionValues);
  usedSet.add(target);

  const negAllowedPool = negPool.filter((v) => v !== target && v !== 0);
  const negDistractors =
    distractorNegCount > 0
      ? sampleValuesFromPool(rng, negAllowedPool, distractorNegCount, usedSet)
      : [];
  for (const v of negDistractors) {
    usedSet.add(v);
  }

  // Strictly exclude `target` from the positive distractor pool so NO single tile equals target.
  let posAllowedPool = posPool.filter((v) => v !== target && v !== 0);
  if (posAllowedPool.length < distractorPosCount) {
    posAllowedPool = buildIntRange(posMin, posMax + tileCount).filter((v) => v !== target && v !== 0);
  }
  const posDistractors = sampleValuesFromPool(rng, posAllowedPool, distractorPosCount, usedSet);

  const taggedEntries: { readonly value: number; readonly isSolution: boolean }[] = [
    ...solutionValues.map((value) => ({ value, isSolution: true })),
    ...negDistractors.map((value) => ({ value, isSolution: false })),
    ...posDistractors.map((value) => ({ value, isSolution: false })),
  ];

  const shuffled = rng.shuffle(taggedEntries);
  const tiles: IngotTile[] = [];
  const solutionIndices: number[] = [];

  for (let i = 0; i < shuffled.length; i += 1) {
    const entry = shuffled[i];
    tiles.push({
      id: `ingot-${i}`,
      index: i,
      value: entry.value,
    });
    if (entry.isSolution) {
      solutionIndices.push(i);
    }
  }

  return {
    index: roundIndex,
    cols: spec.cols,
    rows: spec.rows,
    target,
    tiles,
    solutionIndices,
    solutionSize: solutionIndices.length,
    hasNegativeIngots: tiles.some((tile) => tile.value < 0),
    timeLimitMs: spec.roundTimeMs,
    tierLevel: spec.tierLevel,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveSumForgeRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): SumForgeRound {
  const stepCfg = getSumForgeAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  return generateRoundFromSpec(rng, roundIndex, {
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    minSolutionSize: stepCfg.minSolutionSize,
    maxSolutionSize: stepCfg.maxSolutionSize,
    minValue: stepCfg.minValue,
    maxValue: stepCfg.maxValue,
    minNegativeIngots: stepCfg.minNegativeIngots,
    maxNegativeIngots: stepCfg.maxNegativeIngots,
    roundTimeMs: stepCfg.roundTimeMs,
    tierLevel: stepCfg.level,
  });
}

/**
 * Generate a full deterministic session of Sum Forge rounds for fixed difficulties.
 */
export function generateSumForgeSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly SumForgeRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: SumForgeRound[] = [];

  const baseTier =
    level === 'easy' ? 0 : level === 'normal' ? 1 : level === 'hard' ? 4 : level === 'expert' ? 6 : SUM_FORGE_ADAPTIVE_START_LEVEL;

  for (let i = 0; i < config.rounds; i += 1) {
    rounds.push(
      generateRoundFromSpec(rng.fork(`round-${i}`), i, {
        cols: config.cols,
        rows: config.rows,
        minSolutionSize: config.minSolutionSize,
        maxSolutionSize: config.maxSolutionSize,
        minValue: config.minValue,
        maxValue: config.maxValue,
        minNegativeIngots: config.minNegativeIngots,
        maxNegativeIngots: config.maxNegativeIngots,
        roundTimeMs: config.roundTimeMs,
        tierLevel: baseTier,
      }),
    );
  }

  return { config, rounds };
}

export function createEmptyStats(): SumForgeSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCleared: 0,
    timeoutCount: 0,
    streak: 0,
    bestStreak: 0,
    solveTimesMs: [],
    totalIngotTaps: 0,
    clearPresses: 0,
    negativeRoundsCleared: 0,
    negativeRoundsTotal: 0,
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

export function computePointsForClearedRound(
  round: SumForgeRound,
  solveMs: number,
  nextStreak: number,
  usedCount: number,
): number {
  const remainingRatio = clamp01(1 - solveMs / Math.max(1, round.timeLimitMs));
  const base = 120;
  const speedBonus = Math.round(remainingRatio * 80);
  const streakBonus = Math.min(nextStreak, 8) * 20;
  const gridBonus = round.cols === 4 ? 25 : 0;
  const coolingBonus = round.hasNegativeIngots ? 30 : 0;
  const comboBonus = Math.max(0, usedCount - 2) * 15;
  return base + speedBonus + streakBonus + gridBonus + coolingBonus + comboBonus;
}

export function computeSessionSummary(
  stats: SumForgeSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): SumForgeSessionSummary {
  const clearRate = stats.roundsPlayed > 0 ? stats.roundsCleared / stats.roundsPlayed : 0;
  const meanSolveMs = meanOf(stats.solveTimesMs);

  if (forcedNormalized !== null) {
    return {
      clearRate,
      meanSolveMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed efficiency compares mean solve time against a brisk 2.2s ideal to roundTimeMs ceiling.
  const speedScore =
    meanSolveMs === null || stats.roundsCleared === 0
      ? 0
      : clamp01(1 - (meanSolveMs - 2200) / Math.max(2000, config.roundTimeMs - 2200));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / config.rounds) : 0;

  const normalizedResult = clamp01(clearRate * 0.72 + speedScore * 0.18 + streakScore * 0.1);

  return {
    clearRate,
    meanSolveMs,
    normalizedResult,
  };
}

export function createInitialSumForgeState(): SumForgeState {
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
    selectedIndices: [],
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createSumForgeStaircase(SUM_FORGE_ADAPTIVE_START_LEVEL),
    adaptiveLevel: SUM_FORGE_ADAPTIVE_START_LEVEL,
    adaptiveCorrectRun: 0,
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function applyAdaptiveStepToConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getSumForgeAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    minSolutionSize: stepCfg.minSolutionSize,
    maxSolutionSize: stepCfg.maxSolutionSize,
    minValue: stepCfg.minValue,
    maxValue: stepCfg.maxValue,
    minNegativeIngots: stepCfg.minNegativeIngots,
    maxNegativeIngots: stepCfg.maxNegativeIngots,
    roundTimeMs: stepCfg.roundTimeMs,
    challengeRating: computeSumForgeAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function sumForgeReducer(
  state: SumForgeState,
  action: SumForgeAction,
): SumForgeState {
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
      const staircase = createSumForgeStaircase(SUM_FORGE_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly SumForgeRound[];

      if (isAdaptive) {
        const startStep = getSumForgeAdaptiveLevel(SUM_FORGE_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          cols: startStep.cols,
          rows: startStep.rows,
          minSolutionSize: startStep.minSolutionSize,
          maxSolutionSize: startStep.maxSolutionSize,
          minValue: startStep.minValue,
          maxValue: startStep.maxValue,
          minNegativeIngots: startStep.minNegativeIngots,
          maxNegativeIngots: startStep.maxNegativeIngots,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveSumForgeRound(action.seed, 0, SUM_FORGE_ADAPTIVE_START_LEVEL),
        ];
      } else {
        const generated = generateSumForgeSession(action.seed, state.difficulty);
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
        selectedIndices: [],
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase,
        adaptiveLevel: staircase.level,
        adaptiveCorrectRun: staircase.consecutivePasses,
        adaptiveLevelsHistory: isAdaptive ? [staircase.level] : [],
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

    case 'toggle-ingot': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;
      if (action.tileIndex < 0 || action.tileIndex >= round.tiles.length) return state;

      const alreadySelected = state.selectedIndices.includes(action.tileIndex);
      const nextSelected = alreadySelected
        ? state.selectedIndices.filter((idx) => idx !== action.tileIndex)
        : [...state.selectedIndices, action.tileIndex];

      const nextStatsTap: SumForgeSessionStats = {
        ...state.stats,
        totalIngotTaps: state.stats.totalIngotTaps + 1,
      };

      // Check immediate win: ANY subset of >= 2 ingots whose sum equals target.
      if (isValidSubsetMatch(round.tiles, nextSelected, round.target)) {
        const solveMs = Math.max(100, Math.round(action.nowMs - state.roundStartedAtMs));
        const nextStreak = state.stats.streak + 1;
        const pointsEarned = computePointsForClearedRound(
          round,
          solveMs,
          nextStreak,
          nextSelected.length,
        );

        const nextStaircase =
          state.difficulty === 'adaptive' ? stepStaircase(state.staircase, true) : state.staircase;
        const nextConfig =
          state.difficulty === 'adaptive'
            ? applyAdaptiveStepToConfig(
                state.config,
                nextStaircase.level,
                state.adaptiveLevelsHistory,
              )
            : state.config;

        return {
          ...state,
          phase: 'feedback',
          config: nextConfig,
          selectedIndices: nextSelected,
          staircase: nextStaircase,
          adaptiveLevel: nextStaircase.level,
          adaptiveCorrectRun: nextStaircase.consecutivePasses,
          roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
          stats: {
            ...nextStatsTap,
            score: state.stats.score + pointsEarned,
            roundsPlayed: state.stats.roundsPlayed + 1,
            roundsCleared: state.stats.roundsCleared + 1,
            streak: nextStreak,
            bestStreak: Math.max(state.stats.bestStreak, nextStreak),
            solveTimesMs: [...state.stats.solveTimesMs, solveMs],
            negativeRoundsCleared:
              state.stats.negativeRoundsCleared + (round.hasNegativeIngots ? 1 : 0),
            negativeRoundsTotal:
              state.stats.negativeRoundsTotal + (round.hasNegativeIngots ? 1 : 0),
          },
          lastFeedback: {
            kind: 'cleared',
            selectedIndices: nextSelected,
            solutionIndices: round.solutionIndices,
            selectedSum: round.target,
            target: round.target,
            pointsEarned,
            solveMs,
          },
        };
      }

      return {
        ...state,
        selectedIndices: nextSelected,
        stats: nextStatsTap,
      };
    }

    case 'clear-selection': {
      if (state.phase !== 'playing' || state.paused) return state;
      if (state.selectedIndices.length === 0) return state;
      return {
        ...state,
        selectedIndices: [],
        stats: {
          ...state.stats,
          clearPresses: state.stats.clearPresses + 1,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive' ? stepStaircase(state.staircase, false) : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveStepToConfig(
              state.config,
              nextStaircase.level,
              state.adaptiveLevelsHistory,
            )
          : state.config;

      const selectedSum = sumSelectedIngots(round.tiles, state.selectedIndices);

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        adaptiveLevel: nextStaircase.level,
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        roundRemainingMs: 0,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          timeoutCount: state.stats.timeoutCount + 1,
          streak: 0,
          negativeRoundsTotal:
            state.stats.negativeRoundsTotal + (round.hasNegativeIngots ? 1 : 0),
        },
        lastFeedback: {
          kind: 'timeout',
          selectedIndices: state.selectedIndices,
          solutionIndices: round.solutionIndices,
          selectedSum,
          target: round.target,
          pointsEarned: 0,
          solveMs: null,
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
          selectedIndices: [],
          lastFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveSumForgeRound(
          state.seed,
          nextIndex,
          state.adaptiveLevel,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          selectedIndices: [],
          lastFeedback: null,
        };
      }

      return {
        ...state,
        phase: 'playing',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        selectedIndices: [],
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
      const cleared = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const syntheticStats: SumForgeSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 235 : cleared * 130,
        roundsPlayed: total,
        roundsCleared: cleared,
        timeoutCount: total - cleared,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        solveTimesMs: isWin ? [3200, 3500, 3800] : [11800, 12900],
        totalIngotTaps: isWin ? total * 3 : total * 4,
      };
      const forcedAdaptiveLevel = isWin ? SUM_FORGE_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createSumForgeStaircase(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveStepToConfig(state.config, forcedAdaptiveLevel, [])
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        selectedIndices: [],
        config: forcedConfig,
        staircase: state.difficulty === 'adaptive' ? forcedStaircase : state.staircase,
        adaptiveLevel:
          state.difficulty === 'adaptive' ? forcedAdaptiveLevel : state.adaptiveLevel,
        adaptiveCorrectRun: 0,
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
      return assertExhaustive(action, `${GAME_ID}:sumForgeReducer`);
  }
}
