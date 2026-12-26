/**
 * Prime Split (`math-factor-craft`) — deterministic Multiplicative Factor-Pair Gear Forge engine.
 *
 * Generates solvable-by-construction clockwork gear racks (3×2 or 3×3) using
 * the SDK's deterministic seeded RNG (`createRng`), drives a 7-step 2-up/1-down
 * adaptive staircase (`@/sdk/adaptive`; pass = solved before timeout with
 * `wrongAttempts === 0`), accepts ANY valid factor pair on the rack whose
 * product equals `target`, allows immediate retry after wrong pairs, enforces
 * pause-safe per-round deadlines, and computes normalized scores in `[0, 1]`.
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

export const GAME_ID = 'math-factor-craft';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type RackCols = 3;
export type RackRows = 2 | 3;

export interface GearTile {
  readonly id: string;
  readonly index: number;
  readonly value: number;
}

export interface FactorCraftRound {
  readonly index: number;
  readonly cols: RackCols;
  readonly rows: RackRows;
  readonly target: number;
  readonly gears: readonly GearTile[];
  /** Guaranteed valid pair of distinct gear indices whose values multiply to `target`. */
  readonly solutionIndices: readonly [number, number];
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface FactorCraftAdaptiveLevelConfig {
  readonly level: number;
  readonly cols: RackCols;
  readonly rows: RackRows;
  readonly gearCount: 6 | 9;
  readonly minFactor: number;
  readonly maxFactor: number;
  readonly minProduct: number;
  readonly maxProduct: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const FACTOR_CRAFT_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 2-up / 1-down dynamic adaptive staircase for Prime Split.
 * Scales gear rack size (6 gears on tiers 0–3, 9 gears on tiers 4–6),
 * factor span, product envelope, and gear-train countdown window.
 */
export const FACTOR_CRAFT_ADAPTIVE_LEVELS: readonly FactorCraftAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      cols: 3,
      rows: 2,
      gearCount: 6,
      minFactor: 2,
      maxFactor: 9,
      minProduct: 12,
      maxProduct: 56,
      roundTimeMs: 12000,
      challengeRating: 0.16,
    },
    {
      level: 1,
      cols: 3,
      rows: 2,
      gearCount: 6,
      minFactor: 3,
      maxFactor: 12,
      minProduct: 24,
      maxProduct: 96,
      roundTimeMs: 11500,
      challengeRating: 0.3,
    },
    {
      level: 2,
      cols: 3,
      rows: 2,
      gearCount: 6,
      minFactor: 4,
      maxFactor: 14,
      minProduct: 36,
      maxProduct: 144,
      roundTimeMs: 11000,
      challengeRating: 0.46,
    },
    {
      level: 3,
      cols: 3,
      rows: 2,
      gearCount: 6,
      minFactor: 5,
      maxFactor: 16,
      minProduct: 48,
      maxProduct: 192,
      roundTimeMs: 10500,
      challengeRating: 0.62,
    },
    {
      level: 4,
      cols: 3,
      rows: 3,
      gearCount: 9,
      minFactor: 6,
      maxFactor: 18,
      minProduct: 72,
      maxProduct: 240,
      roundTimeMs: 11500,
      challengeRating: 0.76,
    },
    {
      level: 5,
      cols: 3,
      rows: 3,
      gearCount: 9,
      minFactor: 7,
      maxFactor: 21,
      minProduct: 98,
      maxProduct: 320,
      roundTimeMs: 11000,
      challengeRating: 0.88,
    },
    {
      level: 6,
      cols: 3,
      rows: 3,
      gearCount: 9,
      minFactor: 8,
      maxFactor: 25,
      minProduct: 120,
      maxProduct: 420,
      roundTimeMs: 10000,
      challengeRating: 1.0,
    },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly cols: RackCols;
  readonly rows: RackRows;
  readonly gearCount: 6 | 9;
  readonly minFactor: number;
  readonly maxFactor: number;
  readonly minProduct: number;
  readonly maxProduct: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'cleared' | 'timeout';

export interface MismatchFeedback {
  readonly id: number;
  readonly indices: readonly [number, number];
  readonly factors: readonly [number, number];
  readonly product: number;
  readonly target: number;
  readonly atMs: number;
}

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly selectedIndices: readonly number[];
  readonly solutionIndices: readonly [number, number];
  readonly factors: readonly [number, number];
  readonly product: number;
  readonly target: number;
  readonly wrongAttempts: number;
  readonly cleanSolve: boolean;
  readonly pointsEarned: number;
  readonly solveMs: number | null;
}

export interface FactorCraftSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCleared: number;
  readonly cleanSolves: number;
  readonly wrongAttempts: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly solveTimesMs: readonly number[];
  readonly totalGearTaps: number;
}

export interface FactorCraftSessionSummary {
  readonly clearRate: number;
  readonly cleanRate: number;
  readonly meanSolveMs: number | null;
  readonly normalizedResult: number;
}

export type FactorCraftPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface FactorCraftState {
  readonly phase: FactorCraftPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly FactorCraftRound[];
  readonly roundIndex: number;
  readonly selectedIndices: readonly number[];
  readonly roundWrongAttempts: number;
  readonly mismatchSeq: number;
  readonly mismatchFeedback: MismatchFeedback | null;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: FactorCraftSessionStats;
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

export type FactorCraftAction =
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
  | { readonly type: 'tap-gear'; readonly gearIndex: number; readonly nowMs: number }
  | { readonly type: 'clear-mismatch' }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function getFactorCraftAdaptiveLevel(level: number): FactorCraftAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(FACTOR_CRAFT_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return FACTOR_CRAFT_ADAPTIVE_LEVELS[clamped];
}

export function createFactorCraftStaircase(
  startLevel: number = FACTOR_CRAFT_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: FACTOR_CRAFT_ADAPTIVE_LEVELS.length - 1,
  });
}

/**
 * 2-up / 1-down staircase transition on each resolved adaptive round.
 * A pass requires solving before timeout with `wrongAttempts === 0`.
 */
export function stepFactorCraftAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  passedClean: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createFactorCraftStaircase(currentLevel);
  const hydrated: StaircaseState = {
    ...base,
    consecutivePasses: Math.max(0, Math.min(1, Math.floor(currentCorrectRun))),
  };
  const next = stepStaircase(hydrated, passedClean);
  return {
    nextLevel: next.level,
    nextCorrectRun: next.consecutivePasses,
  };
}

export function computeFactorCraftAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getFactorCraftAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getFactorCraftAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy': {
      const tier = getFactorCraftAdaptiveLevel(0);
      return {
        level: 'easy',
        rounds: 9,
        cols: tier.cols,
        rows: tier.rows,
        gearCount: tier.gearCount,
        minFactor: tier.minFactor,
        maxFactor: tier.maxFactor,
        minProduct: tier.minProduct,
        maxProduct: tier.maxProduct,
        roundTimeMs: tier.roundTimeMs,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    }
    case 'normal': {
      const tier = getFactorCraftAdaptiveLevel(2);
      return {
        level: 'normal',
        rounds: 10,
        cols: tier.cols,
        rows: tier.rows,
        gearCount: tier.gearCount,
        minFactor: tier.minFactor,
        maxFactor: tier.maxFactor,
        minProduct: tier.minProduct,
        maxProduct: tier.maxProduct,
        roundTimeMs: tier.roundTimeMs,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    }
    case 'hard': {
      const tier = getFactorCraftAdaptiveLevel(4);
      return {
        level: 'hard',
        rounds: 12,
        cols: tier.cols,
        rows: tier.rows,
        gearCount: tier.gearCount,
        minFactor: tier.minFactor,
        maxFactor: tier.maxFactor,
        minProduct: tier.minProduct,
        maxProduct: tier.maxProduct,
        roundTimeMs: tier.roundTimeMs,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    }
    case 'expert': {
      const tier = getFactorCraftAdaptiveLevel(6);
      return {
        level: 'expert',
        rounds: 12,
        cols: tier.cols,
        rows: tier.rows,
        gearCount: tier.gearCount,
        minFactor: tier.minFactor,
        maxFactor: tier.maxFactor,
        minProduct: tier.minProduct,
        maxProduct: tier.maxProduct,
        roundTimeMs: tier.roundTimeMs,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    }
    case 'adaptive': {
      const start = getFactorCraftAdaptiveLevel(FACTOR_CRAFT_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        cols: start.cols,
        rows: start.rows,
        gearCount: start.gearCount,
        minFactor: start.minFactor,
        maxFactor: start.maxFactor,
        minProduct: start.minProduct,
        maxProduct: start.maxProduct,
        roundTimeMs: start.roundTimeMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

export function isValidFactorPair(
  gears: readonly GearTile[],
  firstIndex: number,
  secondIndex: number,
  target: number,
): boolean {
  if (firstIndex === secondIndex) return false;
  const a = gears[firstIndex];
  const b = gears[secondIndex];
  if (!a || !b) return false;
  return a.value * b.value === target;
}

interface RoundGenerationSpec {
  readonly cols: RackCols;
  readonly rows: RackRows;
  readonly minFactor: number;
  readonly maxFactor: number;
  readonly minProduct: number;
  readonly maxProduct: number;
  readonly roundTimeMs: number;
  readonly tierLevel: number;
  readonly avoidTarget?: number;
}

function enumerateValidFactorPairs(
  minFactor: number,
  maxFactor: number,
  minProduct: number,
  maxProduct: number,
): readonly (readonly [number, number])[] {
  const distinctPairs: [number, number][] = [];
  for (let p = Math.max(2, minFactor); p <= maxFactor; p += 1) {
    for (let q = p + 1; q <= maxFactor; q += 1) {
      const prod = p * q;
      if (prod >= minProduct && prod <= maxProduct) {
        distinctPairs.push([p, q]);
      }
    }
  }
  if (distinctPairs.length > 0) {
    return distinctPairs;
  }

  // Fallback allowing equal factors on distinct gear slots if a custom range is narrow.
  const allPairs: [number, number][] = [];
  for (let p = Math.max(2, minFactor); p <= maxFactor; p += 1) {
    for (let q = p; q <= maxFactor; q += 1) {
      const prod = p * q;
      if (prod >= minProduct && prod <= maxProduct) {
        allPairs.push([p, q]);
      }
    }
  }
  return allPairs.length > 0 ? allPairs : [[3, 4]];
}

function buildDistractorValues(
  rng: Rng,
  p: number,
  q: number,
  target: number,
  needed: number,
  minFactor: number,
  maxFactor: number,
): number[] {
  const chosen: number[] = [];
  const used = new Set<number>([p, q, target]);
  const lowBound = Math.max(2, minFactor - 1);
  const highBound = maxFactor + 2;

  const canUse = (candidate: number): boolean =>
    candidate >= 2 && candidate !== target && !used.has(candidate);

  const tryPickFromPool = (pool: readonly number[], limit: number) => {
    const fresh = pool.filter(canUse);
    if (fresh.length === 0) return;
    const shuffled = rng.shuffle(fresh);
    for (let i = 0; i < shuffled.length && chosen.length < limit; i += 1) {
      const val = shuffled[i];
      if (canUse(val)) {
        used.add(val);
        chosen.push(val);
      }
    }
  };

  // Tier 1 lures: close near-factors (p ± 1, q ± 1) and near-neighbors (p ± 2, q ± 2).
  const nearImmediate: number[] = [];
  for (const base of [p, q]) {
    for (const delta of [-1, 1]) {
      const cand = base + delta;
      if (cand >= lowBound && cand <= highBound) {
        nearImmediate.push(cand);
      }
    }
  }
  tryPickFromPool(nearImmediate, Math.min(needed, Math.max(2, Math.ceil(needed * 0.5))));

  // Tier 2 lures: values whose last digit matches p/q OR whose product with p/q matches target's last digit.
  const targetLastDigit = target % 10;
  const lastDigitLures: number[] = [];
  for (let v = lowBound; v <= highBound; v += 1) {
    if (!canUse(v)) continue;
    const sharesFactorDigit = v % 10 === p % 10 || v % 10 === q % 10;
    const sharesProductDigit =
      (v * p) % 10 === targetLastDigit || (v * q) % 10 === targetLastDigit;
    if (sharesFactorDigit || sharesProductDigit) {
      lastDigitLures.push(v);
    }
  }
  tryPickFromPool(lastDigitLures, Math.min(needed, Math.max(chosen.length + 2, needed - 1)));

  // Tier 3 lures: ±2 neighbors and remaining in-range integers.
  const inRange: number[] = [];
  for (let v = Math.max(2, minFactor); v <= maxFactor; v += 1) {
    if (canUse(v)) {
      inRange.push(v);
    }
  }
  tryPickFromPool(inRange, needed);

  // Guaranteed deterministic top-up if range is ever smaller than needed.
  let probe = Math.max(2, minFactor);
  while (chosen.length < needed) {
    if (canUse(probe)) {
      used.add(probe);
      chosen.push(probe);
    }
    probe += 1;
  }

  return chosen;
}

function generateRoundFromSpec(
  rng: Rng,
  roundIndex: number,
  spec: RoundGenerationSpec,
): FactorCraftRound {
  const gearCount = spec.cols * spec.rows;
  const allPairs = enumerateValidFactorPairs(
    spec.minFactor,
    spec.maxFactor,
    spec.minProduct,
    spec.maxProduct,
  );
  const filteredPairs =
    spec.avoidTarget !== undefined
      ? allPairs.filter(([a, b]) => a * b !== spec.avoidTarget)
      : allPairs;
  const candidatePairs = filteredPairs.length > 0 ? filteredPairs : allPairs;

  const [p, q] = rng.pick(candidatePairs);
  const target = p * q;

  const distractors = buildDistractorValues(
    rng,
    p,
    q,
    target,
    gearCount - 2,
    spec.minFactor,
    spec.maxFactor,
  );

  const taggedEntries: { readonly value: number; readonly isSolution: boolean }[] = [
    { value: p, isSolution: true },
    { value: q, isSolution: true },
    ...distractors.map((value) => ({ value, isSolution: false })),
  ];

  const shuffled = rng.shuffle(taggedEntries);
  const gears: GearTile[] = [];
  const solFound: number[] = [];

  for (let i = 0; i < shuffled.length; i += 1) {
    const entry = shuffled[i];
    gears.push({
      id: `gear-${i}`,
      index: i,
      value: entry.value,
    });
    if (entry.isSolution) {
      solFound.push(i);
    }
  }

  const solutionIndices: readonly [number, number] = [
    solFound[0] ?? 0,
    solFound[1] ?? 1,
  ];

  return {
    index: roundIndex,
    cols: spec.cols,
    rows: spec.rows,
    target,
    gears,
    solutionIndices,
    timeLimitMs: spec.roundTimeMs,
    tierLevel: spec.tierLevel,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveFactorCraftRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): FactorCraftRound {
  const stepCfg = getFactorCraftAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  return generateRoundFromSpec(rng, roundIndex, {
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    minFactor: stepCfg.minFactor,
    maxFactor: stepCfg.maxFactor,
    minProduct: stepCfg.minProduct,
    maxProduct: stepCfg.maxProduct,
    roundTimeMs: stepCfg.roundTimeMs,
    tierLevel: stepCfg.level,
  });
}

/**
 * Generate a full deterministic session of Prime Split rounds for fixed difficulties.
 */
export function generateFactorCraftSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly FactorCraftRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: FactorCraftRound[] = [];

  const baseTier =
    level === 'easy'
      ? 0
      : level === 'normal'
        ? 2
        : level === 'hard'
          ? 4
          : level === 'expert'
            ? 6
            : FACTOR_CRAFT_ADAPTIVE_START_LEVEL;

  let prevTarget: number | undefined;
  for (let i = 0; i < config.rounds; i += 1) {
    const round = generateRoundFromSpec(rng.fork(`round-${i}`), i, {
      cols: config.cols,
      rows: config.rows,
      minFactor: config.minFactor,
      maxFactor: config.maxFactor,
      minProduct: config.minProduct,
      maxProduct: config.maxProduct,
      roundTimeMs: config.roundTimeMs,
      tierLevel: baseTier,
      avoidTarget: prevTarget,
    });
    rounds.push(round);
    prevTarget = round.target;
  }

  return { config, rounds };
}

export function createEmptyStats(): FactorCraftSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCleared: 0,
    cleanSolves: 0,
    wrongAttempts: 0,
    timeoutCount: 0,
    streak: 0,
    bestStreak: 0,
    solveTimesMs: [],
    totalGearTaps: 0,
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
  round: FactorCraftRound,
  solveMs: number,
  nextStreak: number,
  wrongAttempts: number,
): number {
  const remainingRatio = clamp01(1 - solveMs / Math.max(1, round.timeLimitMs));
  const base = 110;
  const cleanBonus = wrongAttempts === 0 ? 45 : 0;
  const speedBonus = Math.round(remainingRatio * 75);
  const streakBonus = Math.min(nextStreak, 8) * 18;
  const rackBonus = round.rows === 3 ? 30 : 0;
  const tierBonus = round.tierLevel * 8;
  const penalty = Math.min(60, wrongAttempts * 20);
  return Math.max(40, base + cleanBonus + speedBonus + streakBonus + rackBonus + tierBonus - penalty);
}

export function computeSessionSummary(
  stats: FactorCraftSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): FactorCraftSessionSummary {
  const clearRate = stats.roundsPlayed > 0 ? stats.roundsCleared / stats.roundsPlayed : 0;
  const cleanRate = stats.roundsPlayed > 0 ? stats.cleanSolves / stats.roundsPlayed : 0;
  const meanSolveMs = meanOf(stats.solveTimesMs);

  if (forcedNormalized !== null) {
    return {
      clearRate,
      cleanRate,
      meanSolveMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanSolveMs === null || stats.roundsCleared === 0
      ? 0
      : clamp01(1 - (meanSolveMs - 1800) / Math.max(2000, config.roundTimeMs - 1800));
  const streakScore = config.rounds > 0 ? clamp01(stats.bestStreak / config.rounds) : 0;

  const normalizedResult = clamp01(
    clearRate * 0.55 + cleanRate * 0.25 + speedScore * 0.12 + streakScore * 0.08,
  );

  return {
    clearRate,
    cleanRate,
    meanSolveMs,
    normalizedResult,
  };
}

export function createInitialFactorCraftState(): FactorCraftState {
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
    roundWrongAttempts: 0,
    mismatchSeq: 0,
    mismatchFeedback: null,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createFactorCraftStaircase(FACTOR_CRAFT_ADAPTIVE_START_LEVEL),
    adaptiveLevel: FACTOR_CRAFT_ADAPTIVE_START_LEVEL,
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
  const stepCfg = getFactorCraftAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    gearCount: stepCfg.gearCount,
    minFactor: stepCfg.minFactor,
    maxFactor: stepCfg.maxFactor,
    minProduct: stepCfg.minProduct,
    maxProduct: stepCfg.maxProduct,
    roundTimeMs: stepCfg.roundTimeMs,
    challengeRating: computeFactorCraftAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function factorCraftReducer(
  state: FactorCraftState,
  action: FactorCraftAction,
): FactorCraftState {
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
      const staircase = createFactorCraftStaircase(FACTOR_CRAFT_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly FactorCraftRound[];

      if (isAdaptive) {
        const startStep = getFactorCraftAdaptiveLevel(FACTOR_CRAFT_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          cols: startStep.cols,
          rows: startStep.rows,
          gearCount: startStep.gearCount,
          minFactor: startStep.minFactor,
          maxFactor: startStep.maxFactor,
          minProduct: startStep.minProduct,
          maxProduct: startStep.maxProduct,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveFactorCraftRound(
            action.seed,
            0,
            FACTOR_CRAFT_ADAPTIVE_START_LEVEL,
          ),
        ];
      } else {
        const generated = generateFactorCraftSession(action.seed, state.difficulty);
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
        roundWrongAttempts: 0,
        mismatchSeq: 0,
        mismatchFeedback: null,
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

    case 'clear-mismatch': {
      if (state.mismatchFeedback === null) return state;
      return {
        ...state,
        mismatchFeedback: null,
      };
    }

    case 'tap-gear': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;
      if (action.gearIndex < 0 || action.gearIndex >= round.gears.length) return state;

      const nextStatsTap: FactorCraftSessionStats = {
        ...state.stats,
        totalGearTaps: state.stats.totalGearTaps + 1,
      };

      // Tapping the already-selected single gear deselects it.
      if (state.selectedIndices.length === 1 && state.selectedIndices[0] === action.gearIndex) {
        return {
          ...state,
          selectedIndices: [],
          mismatchFeedback: null,
          stats: nextStatsTap,
        };
      }

      // First gear selection of the pair.
      if (state.selectedIndices.length === 0) {
        return {
          ...state,
          selectedIndices: [action.gearIndex],
          mismatchFeedback: null,
          stats: nextStatsTap,
        };
      }

      // Second gear completes a pair: evaluate a * b === target.
      const firstIndex = state.selectedIndices[0];
      const secondIndex = action.gearIndex;
      const gearA = round.gears[firstIndex];
      const gearB = round.gears[secondIndex];
      if (!gearA || !gearB) return state;

      const product = gearA.value * gearB.value;

      if (isValidFactorPair(round.gears, firstIndex, secondIndex, round.target)) {
        const solveMs = Math.max(100, Math.round(action.nowMs - state.roundStartedAtMs));
        const cleanSolve = state.roundWrongAttempts === 0;
        const nextStreak = state.stats.streak + 1;
        const pointsEarned = computePointsForClearedRound(
          round,
          solveMs,
          nextStreak,
          state.roundWrongAttempts,
        );

        // Adaptive staircase pass requires solving before timeout with wrongAttempts === 0.
        const nextStaircase =
          state.difficulty === 'adaptive'
            ? stepStaircase(state.staircase, cleanSolve)
            : state.staircase;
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
          selectedIndices: [firstIndex, secondIndex],
          mismatchFeedback: null,
          staircase: nextStaircase,
          adaptiveLevel: nextStaircase.level,
          adaptiveCorrectRun: nextStaircase.consecutivePasses,
          roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
          stats: {
            ...nextStatsTap,
            score: state.stats.score + pointsEarned,
            roundsPlayed: state.stats.roundsPlayed + 1,
            roundsCleared: state.stats.roundsCleared + 1,
            cleanSolves: state.stats.cleanSolves + (cleanSolve ? 1 : 0),
            streak: nextStreak,
            bestStreak: Math.max(state.stats.bestStreak, nextStreak),
            solveTimesMs: [...state.stats.solveTimesMs, solveMs],
          },
          lastFeedback: {
            kind: 'cleared',
            selectedIndices: [firstIndex, secondIndex],
            solutionIndices: round.solutionIndices,
            factors: [gearA.value, gearB.value],
            product,
            target: round.target,
            wrongAttempts: state.roundWrongAttempts,
            cleanSolve,
            pointsEarned,
            solveMs,
          },
        };
      }

      // Mismatch: increment wrongAttempts, record a × b = product, and immediately clear selection.
      const nextSeq = state.mismatchSeq + 1;
      return {
        ...state,
        selectedIndices: [],
        roundWrongAttempts: state.roundWrongAttempts + 1,
        mismatchSeq: nextSeq,
        mismatchFeedback: {
          id: nextSeq,
          indices: [firstIndex, secondIndex],
          factors: [gearA.value, gearB.value],
          product,
          target: round.target,
          atMs: action.nowMs,
        },
        stats: {
          ...nextStatsTap,
          wrongAttempts: state.stats.wrongAttempts + 1,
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

      const solA = round.gears[round.solutionIndices[0]];
      const solB = round.gears[round.solutionIndices[1]];

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        selectedIndices: [],
        mismatchFeedback: null,
        staircase: nextStaircase,
        adaptiveLevel: nextStaircase.level,
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        roundRemainingMs: 0,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          timeoutCount: state.stats.timeoutCount + 1,
          streak: 0,
        },
        lastFeedback: {
          kind: 'timeout',
          selectedIndices: state.selectedIndices,
          solutionIndices: round.solutionIndices,
          factors: [solA?.value ?? 1, solB?.value ?? round.target],
          product: round.target,
          target: round.target,
          wrongAttempts: state.roundWrongAttempts,
          cleanSolve: false,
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
          mismatchFeedback: null,
          lastFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveFactorCraftRound(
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
          mismatchFeedback: null,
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
        roundWrongAttempts: 0,
        mismatchFeedback: null,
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
      const syntheticStats: FactorCraftSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 240 : cleared * 115,
        roundsPlayed: total,
        roundsCleared: cleared,
        cleanSolves: isWin ? total : 0,
        wrongAttempts: isWin ? 0 : total * 2,
        timeoutCount: total - cleared,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        solveTimesMs: isWin ? [2400, 2700, 3000] : [9200, 10100],
        totalGearTaps: isWin ? total * 2 : total * 4,
      };
      const forcedAdaptiveLevel = isWin ? FACTOR_CRAFT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createFactorCraftStaircase(forcedAdaptiveLevel);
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
        mismatchFeedback: null,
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
      return assertExhaustive(action, `${GAME_ID}:factorCraftReducer`);
  }
}
