/**
 * Ratio Scales (`math-fraction-compare`) — deterministic proportion & fraction
 * comparison engine.
 *
 * Every scale item is an exact positive rational `{ num, den }` (`den > 0`)
 * rendered as a fraction (`5/8`), whole-integer percentage (`35%` = 35/100),
 * or clean two-digit decimal (`0.45` = 45/100). All ground-truth comparisons
 * use exact integer cross-multiplication (`left.num * right.den` vs
 * `right.num * left.den`), eliminating floating-point precision hazards.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-fraction-compare';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const SCALE_VIEWBOX_WIDTH = 320;
export const SCALE_VIEWBOX_HEIGHT = 200;

export type ValueFormat = 'fraction' | 'percent' | 'decimal';
export type ComparisonChoice = 'left' | 'equal' | 'right';

export const COMPARISON_CHOICES: readonly ComparisonChoice[] = ['left', 'equal', 'right'] as const;

export interface RationalValue {
  /** Exact positive integer numerator. */
  readonly num: number;
  /** Exact positive integer denominator. */
  readonly den: number;
  /** Visual presentation format. */
  readonly format: ValueFormat;
  /** Exact displayed string (e.g. `"5/8"`, `"75%"`, `"0.45"`). */
  readonly display: string;
}

export interface RatioRound {
  readonly index: number;
  readonly left: RationalValue;
  readonly right: RationalValue;
  readonly expected: ComparisonChoice;
  readonly timeLimitMs: number;
  /** Exact absolute difference |left - right| for telemetry & testing. */
  readonly gap: number;
  /** True when the two sides use different presentation formats. */
  readonly isMixedFormat: boolean;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly minDen: number;
  readonly maxDen: number;
  readonly minGap: number;
  readonly maxGap: number;
  readonly formats: readonly ValueFormat[];
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosen: ComparisonChoice | null;
  readonly expected: ComparisonChoice;
  readonly comparisonText: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface RatioSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly equalCorrect: number;
  readonly equalTotal: number;
  readonly mixedCorrect: number;
  readonly mixedTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type RatioScalesPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface RatioAdaptiveLevelConfig {
  readonly level: number;
  readonly minDen: number;
  readonly maxDen: number;
  readonly minGap: number;
  readonly maxGap: number;
  readonly formats: readonly ValueFormat[];
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const RATIO_ADAPTIVE_START_LEVEL = 2;

export const RATIO_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '3-up-1-down',
  maxTier: 6,
});

/**
 * 7-tier 3-up / 1-down adaptive staircase (levels 0..6) for Ratio Scales.
 */
export const RATIO_ADAPTIVE_LEVELS: readonly RatioAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    minDen: 2,
    maxDen: 6,
    minGap: 0.12,
    maxGap: 0.5,
    formats: ['fraction'],
    roundTimeMs: 5500,
    challengeRating: 0.16,
  },
  {
    level: 1,
    minDen: 2,
    maxDen: 8,
    minGap: 0.08,
    maxGap: 0.34,
    formats: ['fraction'],
    roundTimeMs: 4800,
    challengeRating: 0.3,
  },
  {
    level: 2,
    minDen: 3,
    maxDen: 10,
    minGap: 0.05,
    maxGap: 0.24,
    formats: ['fraction', 'percent'],
    roundTimeMs: 4400,
    challengeRating: 0.46,
  },
  {
    level: 3,
    minDen: 4,
    maxDen: 12,
    minGap: 0.035,
    maxGap: 0.16,
    formats: ['fraction', 'percent', 'decimal'],
    roundTimeMs: 4000,
    challengeRating: 0.62,
  },
  {
    level: 4,
    minDen: 5,
    maxDen: 14,
    minGap: 0.02,
    maxGap: 0.11,
    formats: ['fraction', 'percent', 'decimal'],
    roundTimeMs: 3600,
    challengeRating: 0.76,
  },
  {
    level: 5,
    minDen: 6,
    maxDen: 16,
    minGap: 0.012,
    maxGap: 0.07,
    formats: ['fraction', 'percent', 'decimal'],
    roundTimeMs: 3200,
    challengeRating: 0.88,
  },
  {
    level: 6,
    minDen: 7,
    maxDen: 18,
    minGap: 0.008,
    maxGap: 0.048,
    formats: ['fraction', 'percent', 'decimal'],
    roundTimeMs: 2800,
    challengeRating: 1.0,
  },
]);

export interface RatioScalesState {
  readonly phase: RatioScalesPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly RatioRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: RatioSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type RatioScalesAction =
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
  | { readonly type: 'answer'; readonly choice: ComparisonChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

/** Euclidean greatest common divisor for positive integers. */
export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Exact integer cross-multiplication comparison — zero floating-point error.
 * Returns `'left'` when `left > right`, `'right'` when `right > left`, or `'equal'`.
 */
export function compareRationals(
  left: Pick<RationalValue, 'num' | 'den'>,
  right: Pick<RationalValue, 'num' | 'den'>,
): ComparisonChoice {
  const lhs = left.num * right.den;
  const rhs = right.num * left.den;
  if (lhs > rhs) return 'left';
  if (rhs > lhs) return 'right';
  return 'equal';
}

/** Exact rational gap `|left - right|` computed from integer cross-difference. */
export function rationalGap(
  left: Pick<RationalValue, 'num' | 'den'>,
  right: Pick<RationalValue, 'num' | 'den'>,
): number {
  return Math.abs(left.num * right.den - right.num * left.den) / (left.den * right.den);
}

/** Construct a fraction rational value (`num/den`). */
export function makeFraction(num: number, den: number): RationalValue {
  return {
    num,
    den,
    format: 'fraction',
    display: `${num}/${den}`,
  };
}

/** Construct an exact whole-integer percentage rational value (`pct/100`). */
export function makePercent(pct: number): RationalValue {
  const clean = Math.round(pct);
  return {
    num: clean,
    den: 100,
    format: 'percent',
    display: `${clean}%`,
  };
}

/** Construct an exact hundredths decimal rational value (`hundredths/100`). */
export function makeDecimal(hundredths: number): RationalValue {
  const clean = Math.round(hundredths);
  const whole = Math.floor(clean / 100);
  const frac = String(clean % 100).padStart(2, '0');
  return {
    num: clean,
    den: 100,
    format: 'decimal',
    display: `${whole}.${frac}`,
  };
}

/** Format any rational as a clean percentage string for post-round explanations. */
export function formatRationalAsPercent(val: Pick<RationalValue, 'num' | 'den'>): string {
  const pct = (val.num / val.den) * 100;
  const roundedTenths = Math.round(pct * 10) / 10;
  if (Number.isInteger(roundedTenths)) {
    return `${roundedTenths}%`;
  }
  return `${roundedTenths.toFixed(1)}%`;
}

/**
 * Build concise post-round comparison readout:
 * e.g. `5/8 (62.5%) > 7/12 (58.3%)` or `3/4 = 75%`.
 */
export function formatComparisonExplanation(
  left: RationalValue,
  right: RationalValue,
  expected: ComparisonChoice,
): string {
  if (expected === 'equal') {
    if (left.format === 'percent' || right.format === 'percent') {
      return `${left.display} = ${right.display}`;
    }
    return `${left.display} = ${right.display} (${formatRationalAsPercent(left)})`;
  }
  const symbol = expected === 'left' ? '>' : '<';
  const leftLabel =
    left.format === 'percent' ? left.display : `${left.display} (${formatRationalAsPercent(left)})`;
  const rightLabel =
    right.format === 'percent'
      ? right.display
      : `${right.display} (${formatRationalAsPercent(right)})`;
  return `${leftLabel} ${symbol} ${rightLabel}`;
}

export function choiceLabel(choice: ComparisonChoice): string {
  switch (choice) {
    case 'left':
      return 'Left';
    case 'equal':
      return 'Equal';
    case 'right':
      return 'Right';
  }
}

export function getRatioAdaptiveLevel(level: number): RatioAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(RATIO_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return RATIO_ADAPTIVE_LEVELS[clamped];
}

export function createRatioStaircase(initialLevel = RATIO_ADAPTIVE_START_LEVEL): StaircaseState {
  return createStaircaseState(initialLevel, RATIO_STAIRCASE_CONFIG);
}

/** 3-up / 1-down staircase step delegating directly to `@/sdk/adaptive`. */
export function stepRatioAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeRatioAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getRatioAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getRatioAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 14,
        roundTimeMs: 5500,
        minDen: 2,
        maxDen: 6,
        minGap: 0.12,
        maxGap: 0.5,
        formats: ['fraction'],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 16,
        roundTimeMs: 4400,
        minDen: 3,
        maxDen: 10,
        minGap: 0.05,
        maxGap: 0.24,
        formats: ['fraction', 'percent'],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 18,
        roundTimeMs: 3600,
        minDen: 4,
        maxDen: 14,
        minGap: 0.02,
        maxGap: 0.12,
        formats: ['fraction', 'percent', 'decimal'],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 20,
        roundTimeMs: 2800,
        minDen: 6,
        maxDen: 18,
        minGap: 0.008,
        maxGap: 0.05,
        formats: ['fraction', 'percent', 'decimal'],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getRatioAdaptiveLevel(RATIO_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 16,
        roundTimeMs: start.roundTimeMs,
        minDen: start.minDen,
        maxDen: start.maxDen,
        minGap: start.minGap,
        maxGap: start.maxGap,
        formats: start.formats,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

interface GenerationBounds {
  readonly minDen: number;
  readonly maxDen: number;
  readonly minGap: number;
  readonly maxGap: number;
  readonly formats: readonly ValueFormat[];
  readonly roundTimeMs: number;
}

const COARSE_HUNDREDTHS: readonly number[] = [
  10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90,
];

const FINE_HUNDREDTHS: readonly number[] = [
  10, 12, 15, 18, 20, 22, 24, 25, 28, 30, 32, 35, 38, 40, 42, 45, 48, 50, 52, 55, 58, 60, 62, 65,
  68, 70, 72, 75, 78, 80, 82, 85, 88, 90,
];

function pairSignature(a: RationalValue, b: RationalValue): string {
  return a.display < b.display ? `${a.display}::${b.display}` : `${b.display}::${a.display}`;
}

/**
 * Build all valid distinct-representation equal pairs for a generation bound.
 * Never emits identical literal display strings (e.g. never `3/4` vs `3/4`).
 */
function buildEqualPairPool(bounds: GenerationBounds): readonly (readonly [RationalValue, RationalValue])[] {
  const pairs: (readonly [RationalValue, RationalValue])[] = [];
  const seen = new Set<string>();
  const allowPercent = bounds.formats.includes('percent');
  const allowDecimal = bounds.formats.includes('decimal');

  const pushUnique = (a: RationalValue, b: RationalValue) => {
    if (a.display === b.display) return;
    if (compareRationals(a, b) !== 'equal') return;
    const sig = pairSignature(a, b);
    if (seen.has(sig)) return;
    seen.add(sig);
    pairs.push([a, b]);
  };

  // 1. Equivalent fraction pairs (reduced a/b vs scaled (k*a)/(k*b) and scaled multiples).
  const scaledCap = Math.max(bounds.maxDen, 10);
  for (let b = 2; b <= Math.min(bounds.maxDen, 9); b += 1) {
    for (let a = 1; a < b; a += 1) {
      if (gcd(a, b) !== 1) continue;
      const base = makeFraction(a, b);
      const multiples: RationalValue[] = [base];
      for (let k = 2; b * k <= scaledCap; k += 1) {
        multiples.push(makeFraction(a * k, b * k));
      }
      for (let i = 0; i < multiples.length; i += 1) {
        for (let j = i + 1; j < multiples.length; j += 1) {
          pushUnique(multiples[i], multiples[j]);
        }
      }
    }
  }

  // 2. Fraction <-> exact whole-integer percent / clean decimal pairs.
  if (allowPercent || allowDecimal) {
    const fracMaxDen = Math.max(bounds.maxDen, 10);
    for (let den = 2; den <= fracMaxDen; den += 1) {
      for (let num = 1; num < den; num += 1) {
        if ((num * 100) % den !== 0) continue;
        const pct = (num * 100) / den;
        if (pct < 10 || pct > 90) continue;
        const frac = makeFraction(num, den);
        if (allowPercent) {
          pushUnique(frac, makePercent(pct));
        }
        if (allowDecimal) {
          pushUnique(frac, makeDecimal(pct));
        }
      }
    }
  }

  // 3. Clean percent <-> clean decimal pairs when both are active.
  if (allowPercent && allowDecimal) {
    for (const pct of COARSE_HUNDREDTHS) {
      pushUnique(makePercent(pct), makeDecimal(pct));
    }
  }

  return pairs;
}

/**
 * Build all valid unequal pairs `(greater, lesser)` within `[minGap, maxGap]`.
 * Guarantees at least one side is a fraction (or mixed percent/decimal) so
 * players always perform genuine ratio conversion rather than trivial integer comparison.
 */
function buildUnequalPairPool(
  bounds: GenerationBounds,
): readonly (readonly [RationalValue, RationalValue])[] {
  const allowPercent = bounds.formats.includes('percent');
  const allowDecimal = bounds.formats.includes('decimal');
  const fractions: RationalValue[] = [];

  for (let den = bounds.minDen; den <= bounds.maxDen; den += 1) {
    for (let num = 1; num < den; num += 1) {
      if (gcd(num, den) !== 1) continue;
      fractions.push(makeFraction(num, den));
    }
  }

  const hundredthsSource = bounds.minGap <= 0.025 ? FINE_HUNDREDTHS : COARSE_HUNDREDTHS;
  const percents: RationalValue[] = allowPercent ? hundredthsSource.map(makePercent) : [];
  const decimals: RationalValue[] = allowDecimal ? hundredthsSource.map(makeDecimal) : [];

  const pool: (readonly [RationalValue, RationalValue])[] = [];
  const seen = new Set<string>();

  const consider = (a: RationalValue, b: RationalValue) => {
    const cmp = compareRationals(a, b);
    if (cmp === 'equal') return;
    const gap = rationalGap(a, b);
    if (gap < bounds.minGap || gap > bounds.maxGap) return;
    const greater = cmp === 'left' ? a : b;
    const lesser = cmp === 'left' ? b : a;
    const sig = pairSignature(greater, lesser);
    if (seen.has(sig)) return;
    seen.add(sig);
    pool.push([greater, lesser]);
  };

  // Fraction vs Fraction
  for (let i = 0; i < fractions.length; i += 1) {
    for (let j = i + 1; j < fractions.length; j += 1) {
      consider(fractions[i], fractions[j]);
    }
  }

  // Fraction vs Percent
  for (const frac of fractions) {
    for (const pct of percents) {
      consider(frac, pct);
    }
  }

  // Fraction vs Decimal
  for (const frac of fractions) {
    for (const dec of decimals) {
      consider(frac, dec);
    }
  }

  return pool;
}

function buildRoundFromPair(
  index: number,
  left: RationalValue,
  right: RationalValue,
  timeLimitMs: number,
): RatioRound {
  const expected = compareRationals(left, right);
  return {
    index,
    left,
    right,
    expected,
    timeLimitMs,
    gap: rationalGap(left, right),
    isMixedFormat: left.format !== right.format,
  };
}

function generateSingleRound(
  rng: Rng,
  index: number,
  targetChoice: ComparisonChoice,
  bounds: GenerationBounds,
  usedSignatures: ReadonlySet<string>,
): RatioRound {
  if (targetChoice === 'equal') {
    const equalPool = buildEqualPairPool(bounds);
    const fresh = equalPool.filter(([a, b]) => !usedSignatures.has(pairSignature(a, b)));
    const source = fresh.length > 0 ? fresh : equalPool;

    // Prefer mixed-format equal pairs ~60% of the time when multiple formats are enabled.
    const mixed = source.filter(([a, b]) => a.format !== b.format);
    const pickedPool =
      bounds.formats.length > 1 && mixed.length > 0 && rng.next() < 0.62 ? mixed : source;
    const [a, b] = rng.pick(pickedPool);
    const swap = rng.next() < 0.5;
    const left = swap ? b : a;
    const right = swap ? a : b;
    return buildRoundFromPair(index, left, right, bounds.roundTimeMs);
  }

  let unequalPool = buildUnequalPairPool(bounds);
  if (unequalPool.length === 0) {
    // Broaden bounds slightly as a deterministic safety fallback.
    unequalPool = buildUnequalPairPool({
      ...bounds,
      minDen: 2,
      maxDen: Math.max(bounds.maxDen, 10),
      minGap: Math.min(bounds.minGap, 0.008),
      maxGap: 0.6,
    });
  }

  const fresh = unequalPool.filter(([a, b]) => !usedSignatures.has(pairSignature(a, b)));
  const source = fresh.length > 0 ? fresh : unequalPool;

  // Prefer mixed-format pairs ~50% of the time when percent/decimal formats are unlocked.
  const mixed = source.filter(([a, b]) => a.format !== b.format);
  const pickedPool =
    bounds.formats.length > 1 && mixed.length > 0 && rng.next() < 0.52 ? mixed : source;
  const [greater, lesser] = rng.pick(pickedPool);
  const left = targetChoice === 'left' ? greater : lesser;
  const right = targetChoice === 'left' ? lesser : greater;
  return buildRoundFromPair(index, left, right, bounds.roundTimeMs);
}

/**
 * Choose target answer for an adaptive round targeting ~21% equal, ~39.5% left,
 * ~39.5% right while preventing 3+ identical answers in a row.
 */
function pickAdaptiveTargetChoice(
  rng: Rng,
  previousRounds: readonly RatioRound[],
): ComparisonChoice {
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;
  const blocked: ComparisonChoice | null =
    prev !== null && prev2 !== null && prev.expected === prev2.expected ? prev.expected : null;

  const totalSoFar = previousRounds.length;
  const equalSoFar = previousRounds.filter((r) => r.expected === 'equal').length;
  const leftSoFar = previousRounds.filter((r) => r.expected === 'left').length;
  const rightSoFar = previousRounds.filter((r) => r.expected === 'right').length;

  // Keep equal rate close to 21% across the session (and never equal on round 0 so players
  // immediately see a clear tilt comparison first, or allow equal from round 1 onward).
  const expectedEqualSoFar = (totalSoFar + 1) * 0.21;
  let equalWeight = totalSoFar === 0 ? 0.14 : equalSoFar < expectedEqualSoFar ? 0.25 : 0.14;
  let leftWeight = leftSoFar <= rightSoFar ? 0.43 : 0.35;
  let rightWeight = rightSoFar <= leftSoFar ? 0.43 : 0.35;

  if (blocked === 'equal') equalWeight = 0;
  if (blocked === 'left') leftWeight = 0;
  if (blocked === 'right') rightWeight = 0;

  const totalWeight = equalWeight + leftWeight + rightWeight;
  const roll = rng.next() * totalWeight;
  if (roll < equalWeight) return 'equal';
  if (roll < equalWeight + leftWeight) return 'left';
  return 'right';
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveRatioRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly RatioRound[],
): RatioRound {
  const stepCfg = getRatioAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const usedSignatures = new Set(previousRounds.map((r) => pairSignature(r.left, r.right)));
  const targetChoice = pickAdaptiveTargetChoice(rng, previousRounds);
  return generateSingleRound(rng, roundIndex, targetChoice, stepCfg, usedSignatures);
}

/**
 * Build a balanced, shuffled sequence of expected outcomes hitting ~18-24% `'equal'`,
 * ~38-41% `'left'`, and ~38-41% `'right'` without 3+ consecutive identical outcomes.
 */
function buildSessionOutcomePlan(rng: Rng, totalRounds: number): readonly ComparisonChoice[] {
  const equalCount = Math.max(1, Math.round(totalRounds * 0.21));
  const remaining = totalRounds - equalCount;
  const leftExtra = remaining % 2 === 1 && rng.next() < 0.5 ? 1 : 0;
  const leftCount = Math.floor(remaining / 2) + leftExtra;
  const rightCount = remaining - leftCount;

  const plan: ComparisonChoice[] = [];
  for (let i = 0; i < equalCount; i += 1) plan.push('equal');
  for (let i = 0; i < leftCount; i += 1) plan.push('left');
  for (let i = 0; i < rightCount; i += 1) plan.push('right');

  // Fisher-Yates shuffle via deterministic RNG.
  for (let i = plan.length - 1; i > 0; i -= 1) {
    const j = rng.nextIntRange(0, i + 1);
    const tmp = plan[i];
    plan[i] = plan[j];
    plan[j] = tmp;
  }

  // Repair any triple streak deterministically by swapping with a different future/past slot.
  for (let i = 2; i < plan.length; i += 1) {
    if (plan[i] === plan[i - 1] && plan[i] === plan[i - 2]) {
      let swapIdx = -1;
      for (let j = i + 1; j < plan.length; j += 1) {
        if (plan[j] !== plan[i]) {
          swapIdx = j;
          break;
        }
      }
      if (swapIdx === -1) {
        for (let j = 0; j < i - 1; j += 1) {
          if (plan[j] !== plan[i] && (j === 0 || plan[j - 1] !== plan[i])) {
            swapIdx = j;
            break;
          }
        }
      }
      if (swapIdx !== -1) {
        const tmp = plan[i];
        plan[i] = plan[swapIdx];
        plan[swapIdx] = tmp;
      }
    }
  }

  return plan;
}

/**
 * Deterministic seeded generator for a full session of Ratio Scales rounds.
 */
export function generateRatioSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly RatioRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const outcomePlan = buildSessionOutcomePlan(rng, config.rounds);
  const rounds: RatioRound[] = [];
  const usedSignatures = new Set<string>();

  for (let i = 0; i < config.rounds; i += 1) {
    const round = generateSingleRound(rng, i, outcomePlan[i], config, usedSignatures);
    usedSignatures.add(pairSignature(round.left, round.right));
    rounds.push(round);
  }

  return { config, rounds };
}

export function createEmptyStats(): RatioSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    equalCorrect: 0,
    equalTotal: 0,
    mixedCorrect: 0,
    mixedTotal: 0,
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
  round: RatioRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const precisionBonus = round.expected === 'equal' ? 30 : round.gap <= 0.04 ? 25 : 0;
  const mixedBonus = round.isMixedFormat ? 20 : 0;
  return base + speedBonus + streakBonus + precisionBonus + mixedBonus;
}

export interface RatioSessionSummary {
  readonly accuracy: number;
  readonly equalAccuracy: number | null;
  readonly mixedAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: RatioSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): RatioSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const equalAccuracy = stats.equalTotal > 0 ? stats.equalCorrect / stats.equalTotal : null;
  const mixedAccuracy = stats.mixedTotal > 0 ? stats.mixedCorrect / stats.mixedTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      equalAccuracy,
      mixedAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 550) / Math.max(800, config.roundTimeMs - 550));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.74 + speedScore * 0.16 + streakScore * 0.1);

  return {
    accuracy,
    equalAccuracy,
    mixedAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialRatioScalesState(): RatioScalesState {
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
    staircase: createRatioStaircase(RATIO_ADAPTIVE_START_LEVEL),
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
  stats: RatioSessionStats,
  round: RatioRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): RatioSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const isEqual = round.expected === 'equal';

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    equalCorrect: stats.equalCorrect + (isEqual && correct ? 1 : 0),
    equalTotal: stats.equalTotal + (isEqual ? 1 : 0),
    mixedCorrect: stats.mixedCorrect + (round.isMixedFormat && correct ? 1 : 0),
    mixedTotal: stats.mixedTotal + (round.isMixedFormat ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  history: readonly number[],
): DifficultyConfig {
  const stepCfg = getRatioAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    minDen: stepCfg.minDen,
    maxDen: stepCfg.maxDen,
    minGap: stepCfg.minGap,
    maxGap: stepCfg.maxGap,
    formats: stepCfg.formats,
    challengeRating: computeRatioAdaptiveChallengeRating(nextLevel, history),
  };
}

export function ratioScalesReducer(
  state: RatioScalesState,
  action: RatioScalesAction,
): RatioScalesState {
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
      const startStaircase = createRatioStaircase(RATIO_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly RatioRound[];

      if (isAdaptive) {
        const startStep = getRatioAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          minDen: startStep.minDen,
          maxDen: startStep.maxDen,
          minGap: startStep.minGap,
          maxGap: startStep.maxGap,
          formats: startStep.formats,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveRatioRound(action.seed, 0, startStaircase.level, [])];
      } else {
        const generated = generateRatioSession(action.seed, state.difficulty);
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
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }

      const reactionMs = Math.max(60, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choice === round.expected;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepRatioAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase.level, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(state.stats, round, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosen: action.choice,
          expected: round.expected,
          comparisonText: formatComparisonExplanation(round.left, round.right, round.expected),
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
          ? stepRatioAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase.level, state.adaptiveLevelsHistory)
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
          chosen: null,
          expected: round.expected,
          comparisonText: formatComparisonExplanation(round.left, round.right, round.expected),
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
        const nextAdaptiveRound = generateAdaptiveRatioRound(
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.15));
      const equalTotal = Math.max(1, Math.round(total * 0.2));
      const syntheticStats: RatioSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 170 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        equalCorrect: isWin ? equalTotal : 0,
        equalTotal,
        mixedCorrect: isWin ? Math.floor(total / 2) : 0,
        mixedTotal: Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [820, 910, 960] : [2650, 2980],
      };

      const forcedLevel = isWin ? RATIO_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStepCfg = getRatioAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStepCfg.roundTimeMs,
              minDen: forcedStepCfg.minDen,
              maxDen: forcedStepCfg.maxDen,
              minGap: forcedStepCfg.minGap,
              maxGap: forcedStepCfg.maxGap,
              formats: forcedStepCfg.formats,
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
            ? createRatioStaircase(forcedLevel)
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
      return assertExhaustive(action, `${GAME_ID}:ratioScalesReducer`);
  }
}
