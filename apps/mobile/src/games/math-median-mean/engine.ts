/**
 * Balance Point (`math-median-mean`) — deterministic Exact-Integer Mental
 * Statistics engine (Mean, Median, Range).
 *
 * Every generated stone set (3–7 numbered brass stones, including even-length
 * 4- and 6-stone sets) is constructed so ALL THREE statistics — `MEAN`,
 * `MEDIAN`, and `RANGE` — are exact integers (`sum % n === 0`, even-pair
 * middle elements share parity). Mid-to-upper tiers shuffle stones unsorted
 * and enforce skewed distributions (`mean !== median`) so the non-target
 * statistic acts as a sharp statistical trap distractor.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import {
  challengeRatingForDifficulty,
  clamp01,
} from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-median-mean';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type StatMetric = 'mean' | 'median' | 'range';

export const STAT_METRICS: readonly StatMetric[] = ['mean', 'median', 'range'] as const;

export interface BalancePointRound {
  readonly index: number;
  readonly metric: StatMetric;
  /** Bold metric badge label (`MEAN (Average)`, `MEDIAN (Middle)`, `RANGE (High − Low)`). */
  readonly metricBadge: string;
  /** Displayed brass stone values (sorted on Tiers 0..1, shuffled unsorted on Tiers 2..6). */
  readonly stones: readonly number[];
  /** Sorted ascending copy for verification and feedback explanation. */
  readonly sortedStones: readonly number[];
  /** Whether the displayed stones are presented sorted ascending. */
  readonly sortedDisplay: boolean;
  /** Exact integer Mean of `stones` (`sum % length === 0`). */
  readonly meanValue: number;
  /** Exact integer Median of `stones`. */
  readonly medianValue: number;
  /** Exact integer Range (`max - min`) of `stones`. */
  readonly rangeValue: number;
  /** Authoritative exact integer target answer for `metric`. */
  readonly answer: number;
  /** Four strictly unique integer answer options (`new Set(options).size === 4`). */
  readonly options: readonly number[];
  /** Index into `options` matching `answer`. */
  readonly correctIndex: number;
  /** Concise post-round arithmetic explanation (e.g. `Sum 40 ÷ 5 = 8`). */
  readonly shortcut: string;
  /** Per-round countdown limit in milliseconds. */
  readonly roundLimitMs: number;
  /** Adaptive tier level (`0..6`) used to generate this round. */
  readonly tierLevel: number;
}

export interface BalancePointAdaptiveLevelConfig {
  readonly level: number;
  readonly stoneCounts: readonly (3 | 4 | 5 | 6 | 7)[];
  readonly sortedDisplay: boolean;
  readonly requireSkew: boolean;
  readonly allowNegatives: boolean;
  readonly minVal: number;
  readonly maxVal: number;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const BALANCE_POINT_ADAPTIVE_START_LEVEL = 2;

export const BALANCE_POINT_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-level 2-up / 1-down adaptive staircase (`0..6`, starting at level 2)
 * scaling stone count (`3 -> 7`), sorted vs unsorted display, skewed
 * mean-vs-median trap lures, negative stones on Level 6, `roundLimitMs`
 * (`15000 -> 9500`), and live `challengeRating` (`0.22 -> 0.94`).
 */
export const BALANCE_POINT_ADAPTIVE_LEVELS: readonly BalancePointAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      stoneCounts: [3],
      sortedDisplay: true,
      requireSkew: false,
      allowNegatives: false,
      minVal: 1,
      maxVal: 16,
      roundLimitMs: 15000,
      challengeRating: 0.22,
    },
    {
      level: 1,
      stoneCounts: [3, 4, 5],
      sortedDisplay: true,
      requireSkew: false,
      allowNegatives: false,
      minVal: 2,
      maxVal: 22,
      roundLimitMs: 14000,
      challengeRating: 0.34,
    },
    {
      level: 2,
      stoneCounts: [5],
      sortedDisplay: false,
      requireSkew: true,
      allowNegatives: false,
      minVal: 2,
      maxVal: 28,
      roundLimitMs: 13000,
      challengeRating: 0.46,
    },
    {
      level: 3,
      stoneCounts: [5, 6],
      sortedDisplay: false,
      requireSkew: true,
      allowNegatives: false,
      minVal: 2,
      maxVal: 34,
      roundLimitMs: 12000,
      challengeRating: 0.58,
    },
    {
      level: 4,
      stoneCounts: [5, 6],
      sortedDisplay: false,
      requireSkew: true,
      allowNegatives: false,
      minVal: 3,
      maxVal: 42,
      roundLimitMs: 11200,
      challengeRating: 0.7,
    },
    {
      level: 5,
      stoneCounts: [6, 7],
      sortedDisplay: false,
      requireSkew: true,
      allowNegatives: false,
      minVal: 2,
      maxVal: 48,
      roundLimitMs: 10300,
      challengeRating: 0.82,
    },
    {
      level: 6,
      stoneCounts: [7],
      sortedDisplay: false,
      requireSkew: true,
      allowNegatives: true,
      minVal: -10,
      maxVal: 48,
      roundLimitMs: 9500,
      challengeRating: 0.94,
    },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundLimitMs: number;
  readonly sortedDisplay: boolean;
  readonly minStones: number;
  readonly maxStones: number;
  readonly allowNegatives: boolean;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly metric: StatMetric;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly answer: number;
  readonly shortcut: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface MetricTally {
  readonly correct: number;
  readonly total: number;
}

export type StatCounts = Readonly<Record<StatMetric, MetricTally>>;
export type StatAccuracy = Readonly<Record<StatMetric, number | null>>;

export interface BalancePointSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly correctReactionTimesMs: readonly number[];
  readonly reactionTimesMs: readonly number[];
  readonly statCounts: StatCounts;
}

export interface BalancePointSessionSummary {
  /** Normalized accuracy in `[0, 1]`. */
  readonly accuracy: number;
  /** Mean reaction time across correct answers, or `null` if none. */
  readonly meanCorrectRtMs: number | null;
  /** Per-metric accuracy (`[0, 1]` or `null` when that metric was not tested). */
  readonly statAccuracy: StatAccuracy;
  /** Normalized session result in `[0, 1]`. */
  readonly normalizedResult: number;
}

export type BalancePointPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface BalancePointState {
  readonly phase: BalancePointPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly BalancePointRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: BalancePointSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type BalancePointAction =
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

/** Format a signed integer cleanly using the typographic minus sign for negative numbers. */
export function formatSignedInteger(value: number): string {
  const clean = Math.trunc(value);
  if (clean < 0) {
    return `\u2212${Math.abs(clean)}`;
  }
  return String(clean);
}

/** Bold metric badge label displayed on the Clockwork Spire brass scale tray. */
export function metricBadgeFor(metric: StatMetric): string {
  switch (metric) {
    case 'mean':
      return 'MEAN (Average)';
    case 'median':
      return 'MEDIAN (Middle)';
    case 'range':
      return 'RANGE (High \u2212 Low)';
    default:
      return assertExhaustive(metric, `${GAME_ID}:metricBadgeFor`);
  }
}

/** Exact arithmetic mean of a non-empty stone set (`sum / n`). */
export function computeMean(stones: readonly number[]): number {
  if (stones.length === 0) {
    throw new Error(`${GAME_ID}: computeMean requires at least one stone`);
  }
  let sum = 0;
  for (let i = 0; i < stones.length; i += 1) {
    sum += stones[i];
  }
  return sum / stones.length;
}

/** Exact median of a non-empty stone set (middle element or average of the two middle elements). */
export function computeMedian(stones: readonly number[]): number {
  if (stones.length === 0) {
    throw new Error(`${GAME_ID}: computeMedian requires at least one stone`);
  }
  const sorted = [...stones].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Exact range (`max - min`) of a non-empty stone set. */
export function computeRange(stones: readonly number[]): number {
  if (stones.length === 0) {
    throw new Error(`${GAME_ID}: computeRange requires at least one stone`);
  }
  let min = stones[0];
  let max = stones[0];
  for (let i = 1; i < stones.length; i += 1) {
    const val = stones[i];
    if (val < min) min = val;
    if (val > max) max = val;
  }
  return max - min;
}

/** Dispatch exact statistic computation for a metric. */
export function computeMetric(stones: readonly number[], metric: StatMetric): number {
  switch (metric) {
    case 'mean':
      return computeMean(stones);
    case 'median':
      return computeMedian(stones);
    case 'range':
      return computeRange(stones);
    default:
      return assertExhaustive(metric, `${GAME_ID}:computeMetric`);
  }
}

export function getBalancePointAdaptiveLevel(
  level: number,
): BalancePointAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(BALANCE_POINT_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return BALANCE_POINT_ADAPTIVE_LEVELS[clamped];
}

export function createBalancePointStaircase(
  initialLevel = BALANCE_POINT_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, BALANCE_POINT_STAIRCASE_CONFIG);
}

/** 2-up / 1-down staircase transition delegating directly to `@/sdk/adaptive`. */
export function stepBalancePointAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

/** Compute live adaptive `challengeRating` bounded within `[0.22, 0.94]`. */
export function computeBalancePointAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getBalancePointAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getBalancePointAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.7 + avg * 0.3) * 1000) / 1000);
}

/**
 * Difficulty profile for all 5 canonical `DifficultyLevel`s:
 * `easy` (8 rounds), `normal` (10 rounds), `hard` (12 rounds),
 * `expert` (12 rounds), `adaptive` (10 rounds).
 */
export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundLimitMs: 14500,
        sortedDisplay: true,
        minStones: 3,
        maxStones: 5,
        allowNegatives: false,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundLimitMs: 12500,
        sortedDisplay: false,
        minStones: 5,
        maxStones: 6,
        allowNegatives: false,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundLimitMs: 10800,
        sortedDisplay: false,
        minStones: 5,
        maxStones: 7,
        allowNegatives: false,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundLimitMs: 9500,
        sortedDisplay: false,
        minStones: 6,
        maxStones: 7,
        allowNegatives: true,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getBalancePointAdaptiveLevel(BALANCE_POINT_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        roundLimitMs: start.roundLimitMs,
        sortedDisplay: start.sortedDisplay,
        minStones: start.stoneCounts[0],
        maxStones: start.stoneCounts[start.stoneCounts.length - 1],
        allowNegatives: start.allowNegatives,
        challengeRating: start.challengeRating,
      };
    }
    default:
      return assertExhaustive(level, `${GAME_ID}:difficultyConfigFor`);
  }
}

function isMonotonic(values: readonly number[]): boolean {
  if (values.length <= 2) return true;
  let nonDecreasing = true;
  let nonIncreasing = true;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < values[i - 1]) nonDecreasing = false;
    if (values[i] > values[i - 1]) nonIncreasing = false;
  }
  return nonDecreasing || nonIncreasing;
}

/**
 * Construct a sorted integer stone set of length `n` (`3..7`) whose Mean,
 * Median, and Range are ALL guaranteed exact integers.
 *
 * Invariants guaranteed by construction:
 * - `sum(sorted) % n === 0` (exact integer Mean)
 * - For even `n`, `(sorted[n/2 - 1] + sorted[n/2]) % 2 === 0` (exact integer Median)
 * - At least 3 distinct stone values (`sorted[0] < middle < sorted[n-1]`)
 * - If `requireSkew`: `computeMean(sorted) !== computeMedian(sorted)`
 * - If `!allowNegatives`: every stone `>= 0`
 */
function constructExactSortedStones(
  rng: Rng,
  n: 3 | 4 | 5 | 6 | 7,
  tierCfg: BalancePointAdaptiveLevelConfig,
  includeNegative: boolean,
): number[] {
  const isEven = n % 2 === 0;
  const skewRight = !tierCfg.requireSkew ? true : includeNegative ? true : rng.next() < 0.5;

  // Choose an interior median value leaving clear room for lower and upper stones.
  const midLow = includeNegative ? 4 : Math.max(tierCfg.minVal + 3, 5);
  const midHigh = Math.max(
    midLow + 2,
    Math.min(tierCfg.maxVal - 8, includeNegative ? 18 : Math.floor((tierCfg.minVal + tierCfg.maxVal) * 0.52)),
  );
  const midTarget = rng.nextIntRange(midLow, midHigh + 1);

  // Build middle anchor(s). For even length, symmetric offset guarantees exact integer median.
  let m1 = midTarget;
  let m2 = midTarget;
  if (isEven) {
    const halfGap = rng.nextIntRange(0, 4);
    m1 = Math.max(includeNegative ? 1 : tierCfg.minVal + 2, midTarget - halfGap);
    // Keep same parity as m1 so (m1 + m2) / 2 is always an exact integer.
    m2 = m1 + 2 * halfGap;
  }

  const lowerCount = isEven ? n / 2 - 1 : Math.floor(n / 2);
  const upperCount = lowerCount;

  const lower: number[] = [];
  for (let i = 0; i < lowerCount; i += 1) {
    if (includeNegative && i === 0) {
      lower.push(rng.nextIntRange(tierCfg.minVal, 0));
    } else if (includeNegative && i === 1 && rng.next() < 0.5) {
      lower.push(rng.nextIntRange(Math.max(tierCfg.minVal, -6), 0));
    } else if (tierCfg.requireSkew && !skewRight && i === 0) {
      // Pull bottom stone down for a crisp left-skewed distribution (mean < median).
      const dropFloor = tierCfg.allowNegatives ? tierCfg.minVal : Math.max(0, tierCfg.minVal);
      const dropMax = Math.max(dropFloor + 1, m1 - 4);
      lower.push(rng.nextIntRange(dropFloor, dropMax));
    } else {
      const spanLow = tierCfg.requireSkew && skewRight ? Math.max(0, m1 - 4) : Math.max(0, tierCfg.minVal);
      const spanHigh = Math.max(spanLow + 1, m1);
      lower.push(rng.nextIntRange(spanLow, spanHigh + 1));
    }
  }
  lower.sort((a, b) => a - b);
  // Guarantee strictly smaller minimum than middle anchor.
  if (lower.length > 0 && lower[0] >= m1) {
    lower[0] = Math.max(tierCfg.allowNegatives ? tierCfg.minVal : 0, m1 - 2);
  }
  if (includeNegative && lower[0] >= 0) {
    lower[0] = rng.nextIntRange(tierCfg.minVal, 0);
  }

  const upper: number[] = [];
  for (let i = 0; i < upperCount; i += 1) {
    if (tierCfg.requireSkew && skewRight && i === upperCount - 1) {
      // Pull top stone up for a crisp right-skewed distribution (mean > median).
      const spikeLow = m2 + 5;
      const spikeHigh = Math.max(spikeLow + 4, tierCfg.maxVal);
      upper.push(rng.nextIntRange(spikeLow, spikeHigh + 1));
    } else {
      const spanHigh =
        tierCfg.requireSkew && !skewRight
          ? Math.min(tierCfg.maxVal, m2 + 4)
          : Math.max(m2 + 3, Math.min(tierCfg.maxVal, m2 + 9));
      upper.push(rng.nextIntRange(m2, Math.max(m2 + 1, spanHigh + 1)));
    }
  }
  upper.sort((a, b) => a - b);
  // Guarantee strictly larger maximum than middle anchor.
  if (upper.length > 0 && upper[upper.length - 1] <= m2) {
    upper[upper.length - 1] = m2 + 2;
  }

  const sorted = isEven ? [...lower, m1, m2, ...upper] : [...lower, midTarget, ...upper];

  // Enforce exact integer Mean (sum % n === 0) by adjusting only the outer extreme
  // stone (`sorted[n - 1]` or `sorted[0]`), which NEVER touches the middle element(s)
  // and strictly preserves sorted order and exact even-pair median parity.
  let sum = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    sum += sorted[i];
  }
  const rem = ((sum % n) + n) % n;
  if (rem !== 0) {
    const canDropMin =
      !skewRight &&
      (tierCfg.allowNegatives || sorted[0] - rem >= 0) &&
      sorted[0] - rem < m1;
    if (canDropMin) {
      sorted[0] -= rem;
    } else {
      sorted[n - 1] += n - rem;
    }
  }

  // Enforce mean !== median on skewed tiers (Levels 2..6) so the other statistic
  // is a sharp, distinct trap distractor. Shifting an extreme by a multiple of `n`
  // shifts `mean` by an exact integer while preserving `sum % n === 0` and `median`.
  if (tierCfg.requireSkew && computeMean(sorted) === computeMedian(sorted)) {
    const stepMult = rng.next() < 0.5 ? 2 : 1;
    const canDropSkew =
      !skewRight &&
      (tierCfg.allowNegatives || sorted[0] - n * stepMult >= 0);
    if (canDropSkew) {
      sorted[0] -= n * stepMult;
    } else {
      sorted[n - 1] += n * stepMult;
    }
  }

  // Keep negative-stone invariant intact if requested on Level 6.
  if (includeNegative && sorted[0] >= 0) {
    const dropSteps = Math.ceil((sorted[0] + 1) / n);
    sorted[0] -= dropSteps * n;
    if (tierCfg.requireSkew && computeMean(sorted) === computeMedian(sorted)) {
      sorted[n - 1] += n;
    }
  }

  return sorted;
}

function shuffleUnsorted(rng: Rng, sorted: readonly number[]): number[] {
  const shuffled = [...rng.shuffle(sorted)];
  if (!isMonotonic(shuffled)) {
    return shuffled;
  }
  // Deterministic non-monotonic arrangement: place middle, max, min first so
  // `arr[0] < arr[1] > arr[2]`.
  const mid = Math.floor(sorted.length / 2);
  const placed: number[] = [sorted[mid], sorted[sorted.length - 1], sorted[0]];
  for (let i = 1; i < sorted.length - 1; i += 1) {
    if (i !== mid) {
      placed.push(sorted[i]);
    }
  }
  return placed;
}

function buildShortcut(
  metric: StatMetric,
  sortedStones: readonly number[],
  meanValue: number,
  medianValue: number,
  rangeValue: number,
): string {
  const n = sortedStones.length;
  switch (metric) {
    case 'mean': {
      const sum = meanValue * n;
      return `Sum ${formatSignedInteger(sum)} \u00F7 ${n} = ${formatSignedInteger(meanValue)}`;
    }
    case 'median': {
      const mid = Math.floor(n / 2);
      if (n % 2 === 1) {
        return `Middle of [${sortedStones.map(formatSignedInteger).join(', ')}] \u2192 ${formatSignedInteger(medianValue)}`;
      }
      const left = sortedStones[mid - 1];
      const right = sortedStones[mid];
      return `Middle (${formatSignedInteger(left)} + ${formatSignedInteger(right)}) \u00F7 2 = ${formatSignedInteger(medianValue)}`;
    }
    case 'range': {
      const low = sortedStones[0];
      const high = sortedStones[n - 1];
      const lowText = low < 0 ? `(${formatSignedInteger(low)})` : formatSignedInteger(low);
      return `${formatSignedInteger(high)} \u2212 ${lowText} = ${formatSignedInteger(rangeValue)}`;
    }
    default:
      return assertExhaustive(metric, `${GAME_ID}:buildShortcut`);
  }
}

/**
 * Build 3 strictly distinct plausible integer distractors tailored to `metric`
 * (including statistical trap lures like Mean-vs-Median confusion, unsorted
 * middle stone, forgetting to subtract min, and sign errors on negative mins).
 */
function buildDistractors(
  rng: Rng,
  metric: StatMetric,
  stones: readonly number[],
  sortedStones: readonly number[],
  meanValue: number,
  medianValue: number,
  rangeValue: number,
  answer: number,
  allowNegatives: boolean,
): readonly number[] {
  const minVal = sortedStones[0];
  const maxVal = sortedStones[sortedStones.length - 1];
  const unsortedMid = stones[Math.floor(stones.length / 2)];
  const midIdx = Math.floor(sortedStones.length / 2);

  const traps: number[] = [];
  const near: number[] = [];

  const pushUnique = (list: number[], candidate: number) => {
    const clean = Math.trunc(candidate);
    if (!Number.isFinite(clean) || clean === answer) return;
    if (!allowNegatives && clean < 0) return;
    if (metric === 'range' && clean < 1) return;
    if (!list.includes(clean)) {
      list.push(clean);
    }
  };

  if (metric === 'mean') {
    // Primary trap: Median (especially deadly on skewed sets where mean !== median).
    pushUnique(traps, medianValue);
    // Secondary traps: unsorted middle stone, range (if within reasonable proximity), off-by-1 rounding.
    if (unsortedMid !== medianValue) pushUnique(traps, unsortedMid);
    if (Math.abs(rangeValue - answer) <= 12) pushUnique(traps, rangeValue);
    pushUnique(near, answer + 1);
    pushUnique(near, answer - 1);
    pushUnique(near, answer + 2);
    pushUnique(near, answer - 2);
    pushUnique(near, answer + 3);
    pushUnique(near, answer - 3);
  } else if (metric === 'median') {
    // Primary trap: Mean (classic Mean-vs-Median confusion on skewed sets).
    pushUnique(traps, meanValue);
    // Secondary trap: literal middle stone BEFORE sorting!
    pushUnique(traps, unsortedMid);
    // Neighbor sorted elements just off center.
    if (midIdx > 0) pushUnique(traps, sortedStones[midIdx - 1]);
    if (midIdx + 1 < sortedStones.length) pushUnique(traps, sortedStones[midIdx + 1]);
    pushUnique(near, answer + 1);
    pushUnique(near, answer - 1);
    pushUnique(near, answer + 2);
    pushUnique(near, answer - 2);
    pushUnique(near, answer + 3);
    pushUnique(near, answer - 3);
  } else {
    // RANGE traps: sign error on negative min (`max - |min|`), forgetting to subtract min (`max`),
    // using first/last of unsorted array (`|last - first|`), or picking mean/median.
    if (minVal < 0) {
      pushUnique(traps, maxVal - Math.abs(minVal));
    }
    pushUnique(traps, maxVal);
    pushUnique(traps, Math.abs(stones[stones.length - 1] - stones[0]));
    pushUnique(traps, meanValue);
    pushUnique(traps, medianValue);
    pushUnique(near, answer + 1);
    pushUnique(near, answer - 1);
    pushUnique(near, answer + 2);
    pushUnique(near, answer - 2);
    pushUnique(near, answer + 3);
    pushUnique(near, answer - 3);
  }

  const chosen: number[] = [];
  const used = new Set<number>([answer]);

  const take = (candidate: number) => {
    if (chosen.length >= 3 || used.has(candidate)) return;
    used.add(candidate);
    chosen.push(candidate);
  };

  // Always lock in the strongest trap lure first (e.g., median when asking mean, or vice versa).
  if (traps.length > 0) {
    take(traps[0]);
  }
  const restTraps = rng.shuffle(traps.slice(1));
  for (let i = 0; i < restTraps.length && chosen.length < 2; i += 1) {
    take(restTraps[i]);
  }
  const shuffledNear = rng.shuffle(near);
  for (let i = 0; i < shuffledNear.length && chosen.length < 3; i += 1) {
    take(shuffledNear[i]);
  }
  for (let i = 0; i < restTraps.length && chosen.length < 3; i += 1) {
    take(restTraps[i]);
  }

  // Deterministic top-up guaranteeing strictly 4 unique integers.
  let offset = 1;
  while (chosen.length < 3) {
    take(answer + offset);
    if (chosen.length < 3) {
      const lowerCand = answer - offset;
      if (allowNegatives || lowerCand >= (metric === 'range' ? 1 : 0)) {
        take(lowerCand);
      }
    }
    offset += 1;
  }

  return chosen;
}

function generateRoundForTier(
  rng: Rng,
  roundIndex: number,
  tierLevel: number,
  metric: StatMetric,
  roundLimitMsOverride?: number,
): BalancePointRound {
  const tierCfg = getBalancePointAdaptiveLevel(tierLevel);
  const stoneCount = rng.pick(tierCfg.stoneCounts);
  const includeNegative = tierCfg.allowNegatives && rng.next() < 0.65;

  const sortedStones = constructExactSortedStones(
    rng,
    stoneCount,
    tierCfg,
    includeNegative,
  );
  const stones = tierCfg.sortedDisplay
    ? [...sortedStones]
    : shuffleUnsorted(rng, sortedStones);

  const meanValue = computeMean(stones);
  const medianValue = computeMedian(stones);
  const rangeValue = computeRange(stones);
  const answer = computeMetric(stones, metric);

  const distractors = buildDistractors(
    rng,
    metric,
    stones,
    sortedStones,
    meanValue,
    medianValue,
    rangeValue,
    answer,
    tierCfg.allowNegatives,
  );

  const options = rng.shuffle([answer, ...distractors]);
  const correctIndex = options.indexOf(answer);

  return {
    index: roundIndex,
    metric,
    metricBadge: metricBadgeFor(metric),
    stones,
    sortedStones,
    sortedDisplay: tierCfg.sortedDisplay,
    meanValue,
    medianValue,
    rangeValue,
    answer,
    options,
    correctIndex,
    shortcut: buildShortcut(metric, sortedStones, meanValue, medianValue, rangeValue),
    roundLimitMs: roundLimitMsOverride ?? tierCfg.roundLimitMs,
    tierLevel: tierCfg.level,
  };
}

function pickNextMetric(rng: Rng, previousMetric: StatMetric | null): StatMetric {
  const candidates =
    previousMetric !== null
      ? STAT_METRICS.filter((m) => m !== previousMetric)
      : STAT_METRICS;
  return rng.pick(candidates);
}

/**
 * Generate a single deterministic adaptive round at the live staircase level `0..6`.
 */
export function generateAdaptiveBalancePointRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly BalancePointRound[] = [],
): BalancePointRound {
  const stepCfg = getBalancePointAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prevMetric = previousRounds[previousRounds.length - 1]?.metric ?? null;
  const metric = pickNextMetric(rng, prevMetric);
  return generateRoundForTier(rng, roundIndex, stepCfg.level, metric);
}

function tierSequenceForFixedDifficulty(
  level: DifficultyLevel,
  count: number,
): readonly number[] {
  const tiers: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const progress = count > 1 ? i / (count - 1) : 0;
    switch (level) {
      case 'easy':
        tiers.push(progress < 0.5 ? 0 : 1);
        break;
      case 'normal':
        tiers.push(progress < 0.5 ? 2 : 3);
        break;
      case 'hard':
        tiers.push(progress < 0.5 ? 4 : 5);
        break;
      case 'expert':
        tiers.push(progress < 0.35 ? 5 : 6);
        break;
      case 'adaptive':
        tiers.push(BALANCE_POINT_ADAPTIVE_START_LEVEL);
        break;
      default:
        assertExhaustive(level, `${GAME_ID}:tierSequenceForFixedDifficulty`);
    }
  }
  return tiers;
}

/**
 * Generate a full deterministic session of Balance Point rounds for fixed difficulties.
 */
export function generateBalancePointSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly BalancePointRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const tierPlan = tierSequenceForFixedDifficulty(level, config.rounds);
  const rounds: BalancePointRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const roundRng = rng.fork(`round-${i}`);
    const prevMetric = rounds[rounds.length - 1]?.metric ?? null;
    // Guarantee balanced coverage of mean, median, and range across a session.
    const metric =
      i < STAT_METRICS.length
        ? STAT_METRICS[i]
        : pickNextMetric(roundRng, prevMetric);
    rounds.push(
      generateRoundForTier(roundRng, i, tierPlan[i], metric, config.roundLimitMs),
    );
  }

  return { config, rounds };
}

export function createEmptyStatCounts(): StatCounts {
  return {
    mean: { correct: 0, total: 0 },
    median: { correct: 0, total: 0 },
    range: { correct: 0, total: 0 },
  };
}

export function createEmptyStats(): BalancePointSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    streak: 0,
    bestStreak: 0,
    correctReactionTimesMs: [],
    reactionTimesMs: [],
    statCounts: createEmptyStatCounts(),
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
  round: BalancePointRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.roundLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const complexityBonus = round.tierLevel * 10 + (round.sortedDisplay ? 0 : 15);
  return base + speedBonus + streakBonus + complexityBonus;
}

export function computeStatAccuracy(statCounts: StatCounts): StatAccuracy {
  const rate = (tally: MetricTally): number | null =>
    tally.total > 0 ? clamp01(tally.correct / tally.total) : null;
  return {
    mean: rate(statCounts.mean),
    median: rate(statCounts.median),
    range: rate(statCounts.range),
  };
}

export function computeSessionSummary(
  stats: BalancePointSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): BalancePointSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const meanCorrectRtMs = meanOf(stats.correctReactionTimesMs);
  const statAccuracy = computeStatAccuracy(stats.statCounts);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanCorrectRtMs,
      statAccuracy,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanCorrectRtMs === null
      ? 0
      : clamp01(
          1 - (meanCorrectRtMs - 1600) / Math.max(2000, config.roundLimitMs - 1600),
        );
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(
    accuracy * 0.74 + speedScore * 0.16 + streakScore * 0.1,
  );

  return {
    accuracy,
    meanCorrectRtMs,
    statAccuracy,
    normalizedResult,
  };
}

export function createInitialBalancePointState(): BalancePointState {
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
    staircase: createBalancePointStaircase(BALANCE_POINT_ADAPTIVE_START_LEVEL),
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
  stats: BalancePointSessionStats,
  round: BalancePointRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): BalancePointSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  const prevTally = stats.statCounts[round.metric];
  const nextStatCounts: StatCounts = {
    ...stats.statCounts,
    [round.metric]: {
      correct: prevTally.correct + (correct ? 1 : 0),
      total: prevTally.total + 1,
    },
  };

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    correctReactionTimesMs,
    reactionTimesMs,
    statCounts: nextStatCounts,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  history: readonly number[],
): DifficultyConfig {
  const stepCfg = getBalancePointAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundLimitMs: stepCfg.roundLimitMs,
    sortedDisplay: stepCfg.sortedDisplay,
    minStones: stepCfg.stoneCounts[0],
    maxStones: stepCfg.stoneCounts[stepCfg.stoneCounts.length - 1],
    allowNegatives: stepCfg.allowNegatives,
    challengeRating: computeBalancePointAdaptiveChallengeRating(nextLevel, history),
  };
}

export function balancePointReducer(
  state: BalancePointState,
  action: BalancePointAction,
): BalancePointState {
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
      const startStaircase = createBalancePointStaircase(
        BALANCE_POINT_ADAPTIVE_START_LEVEL,
      );
      let config: DifficultyConfig;
      let rounds: readonly BalancePointRound[];

      if (isAdaptive) {
        const startStep = getBalancePointAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundLimitMs: startStep.roundLimitMs,
          sortedDisplay: startStep.sortedDisplay,
          minStones: startStep.stoneCounts[0],
          maxStones: startStep.stoneCounts[startStep.stoneCounts.length - 1],
          allowNegatives: startStep.allowNegatives,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveBalancePointRound(action.seed, 0, startStaircase.level, []),
        ];
      } else {
        const generated = generateBalancePointSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstRound = rounds[0];
      const firstLimit = firstRound?.roundLimitMs ?? config.roundLimitMs;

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

      const reactionMs = Math.max(60, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.optionIndex === round.correctIndex;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepBalancePointAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(
              state.config,
              nextStaircase.level,
              state.adaptiveLevelsHistory,
            )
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
          metric: round.metric,
          chosenIndex: action.optionIndex,
          correctIndex: round.correctIndex,
          answer: round.answer,
          shortcut: round.shortcut,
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
          ? stepBalancePointAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(
              state.config,
              nextStaircase.level,
              state.adaptiveLevelsHistory,
            )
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
          metric: round.metric,
          chosenIndex: null,
          correctIndex: round.correctIndex,
          answer: round.answer,
          shortcut: round.shortcut,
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
        const nextAdaptiveRound = generateAdaptiveBalancePointRound(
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
        roundDeadlineMs: action.nowMs + nextRound.roundLimitMs,
        roundRemainingMs: nextRound.roundLimitMs,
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
        const elapsedBeforePause = Math.max(0, round.roundLimitMs - state.roundRemainingMs);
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.15));
      const perMetric = Math.max(1, Math.floor(total / 3));
      const syntheticStats: BalancePointSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        correctReactionTimesMs: isWin ? [1950, 2100, 1880] : [6400],
        reactionTimesMs: isWin ? [1950, 2100, 1880] : [6400, 7100],
        statCounts: {
          mean: { correct: isWin ? perMetric : 0, total: perMetric },
          median: { correct: isWin ? perMetric : 1, total: perMetric },
          range: { correct: isWin ? total - perMetric * 2 : 0, total: total - perMetric * 2 },
        },
      };

      const forcedLevel = isWin ? BALANCE_POINT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStepCfg = getBalancePointAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: forcedStepCfg.roundLimitMs,
              sortedDisplay: forcedStepCfg.sortedDisplay,
              minStones: forcedStepCfg.stoneCounts[0],
              maxStones: forcedStepCfg.stoneCounts[forcedStepCfg.stoneCounts.length - 1],
              allowNegatives: forcedStepCfg.allowNegatives,
              challengeRating: forcedStepCfg.challengeRating,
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
            ? createBalancePointStaircase(forcedLevel)
            : state.staircase,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.15,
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
      return assertExhaustive(action, `${GAME_ID}:balancePointReducer`);
  }
}
