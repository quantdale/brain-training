/**
 * Measure Craft (`math-unit-convert`) — deterministic unit & travel-rate
 * conversion engine.
 *
 * Every quantity is represented as an exact scaled positive integer
 * `{ scaled, scale }` representing `scaled / 10^scale` in canonical form
 * (no trailing decimal zeros). All conversions, travel-rate distances,
 * distractor lures, and answer checks run strictly on exact integer arithmetic
 * so zero floating-point rounding error can ever occur.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-unit-convert';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const GAUGE_VIEWBOX_WIDTH = 320;
export const GAUGE_VIEWBOX_HEIGHT = 188;

export type ConversionDomain = 'time' | 'length' | 'weight' | 'volume' | 'rate';

export const CONVERSION_DOMAINS: readonly ConversionDomain[] = [
  'time',
  'length',
  'weight',
  'volume',
  'rate',
] as const;

export interface ExactDecimal {
  /** Strictly positive integer scaled by `10^scale`. */
  readonly scaled: number;
  /** Non-negative integer power-of-10 scale (canonical: no trailing zeros). */
  readonly scale: number;
}

export interface UnitChoiceOption {
  readonly value: ExactDecimal;
  readonly display: string;
}

export interface UnitConvertRound {
  readonly index: number;
  readonly tier: number;
  readonly domain: ConversionDomain;
  readonly sourceDisplay: string;
  readonly targetUnit: string;
  readonly answer: ExactDecimal;
  readonly answerDisplay: string;
  readonly options: readonly UnitChoiceOption[];
  readonly correctIndex: number;
  readonly ruleText: string;
  readonly timeLimitMs: number;
  readonly promptKey: string;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tiers: readonly number[];
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly ruleText: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface UnitSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly rateCorrect: number;
  readonly rateTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type MeasureCraftPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface UnitAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
  readonly tightLures: boolean;
}

export const UNIT_ADAPTIVE_START_LEVEL = 2;

export const UNIT_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-tier 2-up / 1-down adaptive staircase (levels 0..6) for Measure Craft.
 */
export const UNIT_ADAPTIVE_LEVELS: readonly UnitAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, roundTimeMs: 10000, challengeRating: 0.16, tightLures: false },
  { level: 1, roundTimeMs: 9500, challengeRating: 0.3, tightLures: false },
  { level: 2, roundTimeMs: 9000, challengeRating: 0.46, tightLures: false },
  { level: 3, roundTimeMs: 8500, challengeRating: 0.62, tightLures: false },
  { level: 4, roundTimeMs: 8500, challengeRating: 0.76, tightLures: false },
  { level: 5, roundTimeMs: 8200, challengeRating: 0.88, tightLures: false },
  { level: 6, roundTimeMs: 7400, challengeRating: 1.0, tightLures: true },
]);

export interface MeasureCraftState {
  readonly phase: MeasureCraftPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly UnitConvertRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: UnitSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type MeasureCraftAction =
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

/**
 * Canonicalize an exact positive decimal `{ scaled, scale }` so trailing zeros
 * after the decimal point are stripped.
 */
export function makeExact(scaled: number, scale = 0): ExactDecimal {
  let s = Math.trunc(scaled);
  let sc = Math.max(0, Math.trunc(scale));
  if (!Number.isFinite(s) || s <= 0) {
    throw new Error(`Expected strictly positive scaled integer, received ${scaled}`);
  }
  while (sc > 0 && s % 10 === 0) {
    s = Math.trunc(s / 10);
    sc -= 1;
  }
  return { scaled: s, scale: sc };
}

/** Exact equality on canonical scaled integers. */
export function exactEquals(a: ExactDecimal, b: ExactDecimal): boolean {
  const ca = makeExact(a.scaled, a.scale);
  const cb = makeExact(b.scaled, b.scale);
  return ca.scaled === cb.scaled && ca.scale === cb.scale;
}

/** Unique string key for an exact decimal value. */
export function exactKey(d: ExactDecimal): string {
  const c = makeExact(d.scaled, d.scale);
  return `${c.scaled}e-${c.scale}`;
}

/** Exact multiplication by a positive integer factor. */
export function multiplyExactByInt(d: ExactDecimal, factor: number): ExactDecimal {
  return makeExact(d.scaled * Math.trunc(factor), d.scale);
}

/** Exact shift by `10^exp` (positive multiplies, negative divides). */
export function scaleExactByPow10(d: ExactDecimal, exp: number): ExactDecimal {
  const e = Math.trunc(exp);
  if (e === 0) return makeExact(d.scaled, d.scale);
  if (e > 0) {
    if (d.scale >= e) {
      return makeExact(d.scaled, d.scale - e);
    }
    return makeExact(d.scaled * 10 ** (e - d.scale), 0);
  }
  return makeExact(d.scaled, d.scale + -e);
}

/**
 * Exact integer division by a positive integer divisor.
 * Returns `null` if the quotient does not terminate within `maxExtraScale` decimal places.
 */
export function divideExactByInt(
  d: ExactDecimal,
  divisor: number,
  maxExtraScale = 3,
): ExactDecimal | null {
  const div = Math.trunc(divisor);
  if (div <= 0) return null;
  for (let extra = 0; extra <= maxExtraScale; extra += 1) {
    const numerator = d.scaled * 10 ** extra;
    if (numerator % div === 0) {
      return makeExact(numerator / div, d.scale + extra);
    }
  }
  return null;
}

/** Exact addition of two positive decimals. */
export function addExact(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const scale = Math.max(a.scale, b.scale);
  const lhs = a.scaled * 10 ** (scale - a.scale);
  const rhs = b.scaled * 10 ** (scale - b.scale);
  return makeExact(lhs + rhs, scale);
}

/** Exact positive subtraction (`a - b`), returning `null` if `a <= b`. */
export function subExact(a: ExactDecimal, b: ExactDecimal): ExactDecimal | null {
  const scale = Math.max(a.scale, b.scale);
  const lhs = a.scaled * 10 ** (scale - a.scale);
  const rhs = b.scaled * 10 ** (scale - b.scale);
  const diff = lhs - rhs;
  if (diff <= 0) return null;
  return makeExact(diff, scale);
}

function formatIntegerWithCommas(n: number): string {
  const str = String(Math.trunc(n));
  if (str.length <= 3) return str;
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const fromRight = str.length - i;
    if (i > 0 && fromRight % 3 === 0) {
      out += ',';
    }
    out += str[i];
  }
  return out;
}

/** Format an exact decimal cleanly with comma thousands separators and zero trailing zeros. */
export function formatExactDecimal(d: ExactDecimal): string {
  const c = makeExact(d.scaled, d.scale);
  if (c.scale === 0) {
    return formatIntegerWithCommas(c.scaled);
  }
  const pow = 10 ** c.scale;
  const intPart = Math.floor(c.scaled / pow);
  const fracPart = String(c.scaled % pow).padStart(c.scale, '0');
  return `${formatIntegerWithCommas(intPart)}.${fracPart}`;
}

export function formatWithUnit(d: ExactDecimal, unit: string): string {
  return `${formatExactDecimal(d)} ${unit}`;
}

export function domainLabel(domain: ConversionDomain): string {
  switch (domain) {
    case 'time':
      return 'TIME';
    case 'length':
      return 'LENGTH';
    case 'weight':
      return 'WEIGHT';
    case 'volume':
      return 'VOLUME';
    case 'rate':
      return 'TRAVEL RATE';
  }
}

export function getUnitAdaptiveLevel(level: number): UnitAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(UNIT_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return UNIT_ADAPTIVE_LEVELS[clamped];
}

export function createUnitStaircase(initialLevel = UNIT_ADAPTIVE_START_LEVEL): StaircaseState {
  return createStaircaseState(initialLevel, UNIT_STAIRCASE_CONFIG);
}

/** 2-up / 1-down staircase step delegating directly to `@/sdk/adaptive`. */
export function stepUnitAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeUnitAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getUnitAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getUnitAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: 10000,
        tiers: [0, 1],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: 9000,
        tiers: [1, 2, 3],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: 8500,
        tiers: [3, 4, 5],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: 7400,
        tiers: [4, 5, 6],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getUnitAdaptiveLevel(UNIT_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: start.roundTimeMs,
        tiers: [start.level],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

interface DirectConversionSpec {
  readonly kind: 'convert';
  readonly domain: Exclude<ConversionDomain, 'rate'>;
  readonly source: ExactDecimal;
  readonly sourceUnit: string;
  readonly targetUnit: string;
  readonly direction: 'forward' | 'reverse';
  readonly factor: 10 | 24 | 60 | 100 | 1000;
  readonly rulePrefix: string;
}

interface TravelRateSpec {
  readonly kind: 'rate';
  readonly domain: 'rate';
  readonly speedKmh: number;
  readonly duration: ExactDecimal;
  readonly durationUnit: 'hr' | 'min';
  readonly targetUnit: 'km';
}

type ConversionSpec = DirectConversionSpec | TravelRateSpec;

function cv(
  domain: Exclude<ConversionDomain, 'rate'>,
  scaled: number,
  scale: number,
  sourceUnit: string,
  targetUnit: string,
  direction: 'forward' | 'reverse',
  factor: 10 | 24 | 60 | 100 | 1000,
  rulePrefix: string,
): DirectConversionSpec {
  return {
    kind: 'convert',
    domain,
    source: makeExact(scaled, scale),
    sourceUnit,
    targetUnit,
    direction,
    factor,
    rulePrefix,
  };
}

function rt(speedKmh: number, scaled: number, scale: number, durationUnit: 'hr' | 'min'): TravelRateSpec {
  return {
    kind: 'rate',
    domain: 'rate',
    speedKmh,
    duration: makeExact(scaled, scale),
    durationUnit,
    targetUnit: 'km',
  };
}

/**
 * Curated exact conversion pools for adaptive tiers 0..6.
 * Every entry is verified to resolve to an exact terminating decimal via integer math.
 */
const TIER_SPEC_POOLS: readonly (readonly ConversionSpec[])[] = [
  // Tier 0: whole-number metric (km->m, m->cm, cm->mm, kg->g, L->mL)
  [
    cv('length', 2, 0, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 3, 0, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 5, 0, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 7, 0, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 9, 0, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 2, 0, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 4, 0, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 6, 0, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 8, 0, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 3, 0, 'cm', 'mm', 'forward', 10, '1 cm = 10 mm'),
    cv('length', 7, 0, 'cm', 'mm', 'forward', 10, '1 cm = 10 mm'),
    cv('length', 12, 0, 'cm', 'mm', 'forward', 10, '1 cm = 10 mm'),
    cv('weight', 2, 0, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 3, 0, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 5, 0, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 6, 0, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 8, 0, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('volume', 2, 0, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 4, 0, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 5, 0, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 7, 0, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 9, 0, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
  ],

  // Tier 1: whole-number time & metric (including clean whole-number reverse metric)
  [
    cv('time', 2, 0, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 3, 0, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 4, 0, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 5, 0, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 2, 0, 'min', 'sec', 'forward', 60, '1 min = 60 sec'),
    cv('time', 3, 0, 'min', 'sec', 'forward', 60, '1 min = 60 sec'),
    cv('time', 4, 0, 'min', 'sec', 'forward', 60, '1 min = 60 sec'),
    cv('time', 2, 0, 'days', 'hr', 'forward', 24, '1 day = 24 hr'),
    cv('time', 3, 0, 'days', 'hr', 'forward', 24, '1 day = 24 hr'),
    cv('time', 4, 0, 'days', 'hr', 'forward', 24, '1 day = 24 hr'),
    cv('length', 300, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('length', 500, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('length', 800, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('length', 2000, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 4000, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 60, 0, 'mm', 'cm', 'reverse', 10, '1 cm = 10 mm'),
    cv('length', 90, 0, 'mm', 'cm', 'reverse', 10, '1 cm = 10 mm'),
    cv('weight', 3000, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('weight', 5000, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('weight', 7000, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('volume', 2000, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('volume', 4000, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('volume', 6000, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
  ],

  // Tier 2: half-unit decimals (1.5 hr, 2.5 kg, 3.5 km, 1.5 L, etc.)
  [
    cv('time', 15, 1, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 25, 1, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 35, 1, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 45, 1, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 15, 1, 'min', 'sec', 'forward', 60, '1 min = 60 sec'),
    cv('time', 25, 1, 'min', 'sec', 'forward', 60, '1 min = 60 sec'),
    cv('time', 15, 1, 'days', 'hr', 'forward', 24, '1 day = 24 hr'),
    cv('time', 25, 1, 'days', 'hr', 'forward', 24, '1 day = 24 hr'),
    cv('length', 15, 1, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 25, 1, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 35, 1, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 45, 1, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 15, 1, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 25, 1, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 35, 1, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 45, 1, 'cm', 'mm', 'forward', 10, '1 cm = 10 mm'),
    cv('weight', 15, 1, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 25, 1, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 35, 1, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 55, 1, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('volume', 15, 1, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 25, 1, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 35, 1, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 45, 1, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
  ],

  // Tier 3: quarter & tenth decimals (1.25 L, 0.75 kg, 2.4 km, 1.75 kg, etc.)
  [
    cv('time', 25, 2, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 75, 2, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 125, 2, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 175, 2, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 225, 2, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 75, 2, 'min', 'sec', 'forward', 60, '1 min = 60 sec'),
    cv('time', 125, 2, 'min', 'sec', 'forward', 60, '1 min = 60 sec'),
    cv('time', 125, 2, 'days', 'hr', 'forward', 24, '1 day = 24 hr'),
    cv('length', 4, 1, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 24, 1, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 34, 1, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 125, 2, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 75, 2, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 14, 1, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 32, 1, 'm', 'cm', 'forward', 100, '1 m = 100 cm'),
    cv('length', 26, 1, 'cm', 'mm', 'forward', 10, '1 cm = 10 mm'),
    cv('weight', 75, 2, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 125, 2, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 175, 2, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 6, 1, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 28, 1, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('volume', 25, 2, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 75, 2, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 125, 2, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 225, 2, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 16, 1, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
  ],

  // Tier 4: reverse conversions (210 min->hr, 750 mL->L, 600 g->kg) + simple travel rates
  [
    cv('time', 90, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 150, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 210, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 270, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 45, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 150, 0, 'sec', 'min', 'reverse', 60, '1 min = 60 sec'),
    cv('time', 36, 0, 'hr', 'days', 'reverse', 24, '1 day = 24 hr'),
    cv('time', 60, 0, 'hr', 'days', 'reverse', 24, '1 day = 24 hr'),
    cv('length', 450, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('length', 250, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('length', 650, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('length', 1500, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 2400, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 45, 0, 'mm', 'cm', 'reverse', 10, '1 cm = 10 mm'),
    cv('weight', 600, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('weight', 750, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('weight', 1500, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('volume', 750, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('volume', 400, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('volume', 1500, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    rt(60, 25, 1, 'hr'),
    rt(80, 2, 0, 'hr'),
    rt(50, 3, 0, 'hr'),
    rt(40, 25, 1, 'hr'),
    rt(60, 15, 1, 'hr'),
    rt(100, 15, 1, 'hr'),
    rt(80, 25, 1, 'hr'),
    rt(90, 2, 0, 'hr'),
  ],

  // Tier 5: fractional-hour travel rates (60 km/h x 45 min, 80 km/h x 1.5 hr, 90 km/h x 40 min) + reverse metric
  [
    rt(60, 45, 0, 'min'),
    rt(60, 35, 0, 'min'),
    rt(80, 15, 1, 'hr'),
    rt(80, 45, 0, 'min'),
    rt(80, 15, 0, 'min'),
    rt(90, 40, 0, 'min'),
    rt(90, 20, 0, 'min'),
    rt(90, 15, 1, 'hr'),
    rt(120, 20, 0, 'min'),
    rt(120, 35, 0, 'min'),
    rt(120, 45, 0, 'min'),
    rt(72, 25, 0, 'min'),
    rt(75, 20, 0, 'min'),
    rt(45, 40, 0, 'min'),
    rt(100, 125, 2, 'hr'),
    rt(60, 225, 2, 'hr'),
    cv('weight', 1250, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('weight', 350, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('length', 3400, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 450, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 275, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('volume', 1750, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('volume', 850, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('time', 135, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 165, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 42, 0, 'hr', 'days', 'reverse', 24, '1 day = 24 hr'),
  ],

  // Tier 6: rapid multi-domain conversions + tight factor-of-10 & x60-vs-x100 lures
  [
    cv('time', 275, 2, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 325, 2, 'hr', 'min', 'forward', 60, '1 hr = 60 min'),
    cv('time', 225, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 195, 0, 'min', 'hr', 'reverse', 60, '1 hr = 60 min'),
    cv('time', 135, 0, 'sec', 'min', 'reverse', 60, '1 min = 60 sec'),
    cv('time', 66, 0, 'hr', 'days', 'reverse', 24, '1 day = 24 hr'),
    cv('length', 8, 2, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 35, 2, 'km', 'm', 'forward', 1000, '1 km = 1,000 m'),
    cv('length', 4250, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 75, 0, 'm', 'km', 'reverse', 1000, '1 km = 1,000 m'),
    cv('length', 65, 0, 'cm', 'm', 'reverse', 100, '1 m = 100 cm'),
    cv('length', 145, 1, 'cm', 'mm', 'forward', 10, '1 cm = 10 mm'),
    cv('weight', 5, 2, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 45, 2, 'kg', 'g', 'forward', 1000, '1 kg = 1,000 g'),
    cv('weight', 2650, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('weight', 85, 0, 'g', 'kg', 'reverse', 1000, '1 kg = 1,000 g'),
    cv('volume', 6, 2, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    cv('volume', 3150, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('volume', 90, 0, 'mL', 'L', 'reverse', 1000, '1 L = 1,000 mL'),
    cv('volume', 275, 2, 'L', 'mL', 'forward', 1000, '1 L = 1,000 mL'),
    rt(90, 50, 0, 'min'),
    rt(72, 35, 0, 'min'),
    rt(84, 25, 0, 'min'),
    rt(96, 45, 0, 'min'),
    rt(108, 20, 0, 'min'),
    rt(75, 16, 1, 'hr'),
    rt(64, 125, 2, 'hr'),
    rt(120, 175, 2, 'hr'),
  ],
];

function computeExactAnswer(spec: ConversionSpec): ExactDecimal {
  if (spec.kind === 'rate') {
    const product = multiplyExactByInt(spec.duration, spec.speedKmh);
    if (spec.durationUnit === 'hr') {
      return product;
    }
    const exact = divideExactByInt(product, 60, 3);
    if (!exact) {
      throw new Error(`Non-exact travel rate spec: ${spec.speedKmh} km/h for ${formatExactDecimal(spec.duration)} min`);
    }
    return exact;
  }

  if (spec.direction === 'forward') {
    if (spec.factor === 10) return scaleExactByPow10(spec.source, 1);
    if (spec.factor === 100) return scaleExactByPow10(spec.source, 2);
    if (spec.factor === 1000) return scaleExactByPow10(spec.source, 3);
    return multiplyExactByInt(spec.source, spec.factor);
  }

  if (spec.factor === 10) return scaleExactByPow10(spec.source, -1);
  if (spec.factor === 100) return scaleExactByPow10(spec.source, -2);
  if (spec.factor === 1000) return scaleExactByPow10(spec.source, -3);
  const exact = divideExactByInt(spec.source, spec.factor, 3);
  if (!exact) {
    throw new Error(`Non-exact reverse conversion: ${formatExactDecimal(spec.source)} ÷ ${spec.factor}`);
  }
  return exact;
}

function buildRuleExplanation(spec: ConversionSpec, answer: ExactDecimal): string {
  const answerText = formatWithUnit(answer, spec.targetUnit);
  if (spec.kind === 'rate') {
    const durText = formatExactDecimal(spec.duration);
    if (spec.durationUnit === 'hr') {
      return `d = v × t · ${spec.speedKmh} × ${durText} = ${answerText}`;
    }
    return `d = v × (min ÷ 60) · ${spec.speedKmh} × ${durText} ÷ 60 = ${answerText}`;
  }
  const srcText = formatExactDecimal(spec.source);
  const op = spec.direction === 'forward' ? '×' : '÷';
  const factorText = formatIntegerWithCommas(spec.factor);
  return `${spec.rulePrefix} · ${srcText} ${op} ${factorText} = ${answerText}`;
}

function specPromptKey(spec: ConversionSpec): string {
  if (spec.kind === 'rate') {
    return `rate:${spec.speedKmh}:${exactKey(spec.duration)}:${spec.durationUnit}`;
  }
  return `${spec.domain}:${exactKey(spec.source)}:${spec.sourceUnit}->${spec.targetUnit}`;
}

function specSourceDisplay(spec: ConversionSpec): string {
  if (spec.kind === 'rate') {
    return `${spec.speedKmh} km/h · ${formatWithUnit(spec.duration, spec.durationUnit)}`;
  }
  return formatWithUnit(spec.source, spec.sourceUnit);
}

/**
 * Generate 3 strictly positive, distinct, domain-authentic distractor values
 * (including classic ×10/÷10 decimal shifts and ×60-vs-×100 traps).
 */
function buildDistractorValues(
  spec: ConversionSpec,
  answer: ExactDecimal,
  tightLures: boolean,
  rng: Rng,
): readonly ExactDecimal[] {
  const maxAllowedScale = Math.max(3, answer.scale + 1);
  const candidates: ExactDecimal[] = [];

  const pushCandidate = (candidate: ExactDecimal | null) => {
    if (!candidate) return;
    if (candidate.scale > maxAllowedScale) return;
    candidates.push(candidate);
  };

  if (spec.kind === 'convert') {
    if (spec.factor === 60) {
      // Classic ×60 vs ×100 and ±quarter/half-hour traps
      if (spec.direction === 'forward') {
        pushCandidate(scaleExactByPow10(spec.source, 2)); // ×100 decimal-time trap
        pushCandidate(multiplyExactByInt(spec.source, 50)); // ×50 trap
        pushCandidate(addExact(answer, makeExact(30, 0)));
        pushCandidate(subExact(answer, makeExact(30, 0)));
        pushCandidate(addExact(answer, makeExact(15, 0)));
        pushCandidate(subExact(answer, makeExact(15, 0)));
        pushCandidate(addExact(answer, makeExact(60, 0)));
        pushCandidate(scaleExactByPow10(answer, 1));
      } else {
        pushCandidate(scaleExactByPow10(spec.source, -2)); // ÷100 decimal-time trap
        pushCandidate(scaleExactByPow10(answer, 1));
        pushCandidate(addExact(answer, makeExact(5, 1)));
        pushCandidate(subExact(answer, makeExact(5, 1)));
        pushCandidate(addExact(answer, makeExact(25, 2)));
        pushCandidate(subExact(answer, makeExact(25, 2)));
        pushCandidate(addExact(answer, makeExact(1, 0)));
        pushCandidate(divideExactByInt(spec.source, 30, 2));
      }
    } else if (spec.factor === 24) {
      if (spec.direction === 'forward') {
        pushCandidate(multiplyExactByInt(spec.source, 12)); // 12-hour clock trap
        pushCandidate(scaleExactByPow10(spec.source, 1)); // ×10 trap
        pushCandidate(addExact(answer, makeExact(12, 0)));
        pushCandidate(subExact(answer, makeExact(12, 0)));
        pushCandidate(addExact(answer, makeExact(24, 0)));
      } else {
        pushCandidate(divideExactByInt(spec.source, 12, 2)); // ÷12 trap
        pushCandidate(scaleExactByPow10(spec.source, -1)); // ÷10 trap
        pushCandidate(addExact(answer, makeExact(5, 1)));
        pushCandidate(subExact(answer, makeExact(5, 1)));
        pushCandidate(addExact(answer, makeExact(1, 0)));
      }
    } else {
      // Metric powers of 10: classic ×10 / ÷10 / ×100 / ÷100 decimal-shift traps
      pushCandidate(scaleExactByPow10(answer, -1));
      pushCandidate(scaleExactByPow10(answer, 1));
      if (tightLures) {
        pushCandidate(scaleExactByPow10(answer, -2));
        pushCandidate(scaleExactByPow10(answer, 2));
      } else {
        pushCandidate(scaleExactByPow10(answer, 2));
        pushCandidate(scaleExactByPow10(answer, -2));
      }
      // Subtle half / double / place-value offset backups
      pushCandidate(multiplyExactByInt(answer, 2));
      pushCandidate(divideExactByInt(answer, 2, 3));
      const unitStep = makeExact(1, answer.scale);
      pushCandidate(addExact(answer, unitStep));
      pushCandidate(subExact(answer, unitStep));
    }
  } else {
    // Travel rate traps
    if (spec.durationUnit === 'min') {
      // Classic ÷100 instead of ÷60 trap (e.g. 90 km/h × 40 min -> 36 km)
      const pctTrap = divideExactByInt(multiplyExactByInt(spec.duration, spec.speedKmh), 100, 2);
      pushCandidate(pctTrap);
      pushCandidate(makeExact(spec.speedKmh, 0));
      pushCandidate(addExact(answer, makeExact(15, 0)));
      pushCandidate(subExact(answer, makeExact(15, 0)));
      pushCandidate(addExact(answer, makeExact(10, 0)));
      pushCandidate(subExact(answer, makeExact(10, 0)));
      pushCandidate(multiplyExactByInt(answer, 2));
      pushCandidate(divideExactByInt(answer, 2, 2));
    } else {
      const halfSpeed = divideExactByInt(makeExact(spec.speedKmh, 0), 2, 1);
      if (halfSpeed) {
        pushCandidate(addExact(answer, halfSpeed));
        pushCandidate(subExact(answer, halfSpeed));
      }
      pushCandidate(scaleExactByPow10(answer, 1));
      pushCandidate(scaleExactByPow10(answer, -1));
      pushCandidate(addExact(answer, makeExact(20, 0)));
      pushCandidate(subExact(answer, makeExact(20, 0)));
      pushCandidate(addExact(answer, makeExact(30, 0)));
      pushCandidate(subExact(answer, makeExact(30, 0)));
    }
  }

  // Deterministic universal backups so 3 distinct distractors are always guaranteed.
  pushCandidate(addExact(answer, makeExact(5, answer.scale)));
  pushCandidate(addExact(answer, makeExact(10, answer.scale)));
  pushCandidate(addExact(answer, makeExact(15, answer.scale)));
  pushCandidate(multiplyExactByInt(answer, 3));

  const seenKeys = new Set<string>([exactKey(answer)]);
  const seenFormatted = new Set<string>([formatExactDecimal(answer)]);
  const uniquePool: ExactDecimal[] = [];

  for (const cand of candidates) {
    const k = exactKey(cand);
    const fmt = formatExactDecimal(cand);
    if (seenKeys.has(k) || seenFormatted.has(fmt)) continue;
    seenKeys.add(k);
    seenFormatted.add(fmt);
    uniquePool.push(cand);
  }

  // Keep the sharpest top traps (first 2) and pick the 3rd from the remaining top pool
  // for variety while preserving classic ×10/÷10 and ×60-vs-×100 traps.
  if (uniquePool.length <= 3) {
    return uniquePool.slice(0, 3);
  }

  if (tightLures) {
    // Tier 6 keeps the tightest top-3 lures directly.
    return uniquePool.slice(0, 3);
  }

  const chosen: ExactDecimal[] = [uniquePool[0], uniquePool[1]];
  const rest = uniquePool.slice(2, Math.min(uniquePool.length, 6));
  chosen.push(rng.pick(rest));
  return chosen;
}

function shuffleWithRng<T>(items: readonly T[], rng: Rng): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = rng.nextIntRange(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildRoundFromSpec(
  spec: ConversionSpec,
  index: number,
  tier: number,
  timeLimitMs: number,
  tightLures: boolean,
  rng: Rng,
): UnitConvertRound {
  const answer = computeExactAnswer(spec);
  const distractors = buildDistractorValues(spec, answer, tightLures, rng);
  const rawOptions: UnitChoiceOption[] = [answer, ...distractors].map((val) => ({
    value: val,
    display: formatWithUnit(val, spec.targetUnit),
  }));
  const shuffled = shuffleWithRng(rawOptions, rng);
  const correctIndex = shuffled.findIndex((opt) => exactEquals(opt.value, answer));

  return {
    index,
    tier,
    domain: spec.domain,
    sourceDisplay: specSourceDisplay(spec),
    targetUnit: spec.targetUnit,
    answer,
    answerDisplay: formatWithUnit(answer, spec.targetUnit),
    options: shuffled,
    correctIndex,
    ruleText: buildRuleExplanation(spec, answer),
    timeLimitMs,
    promptKey: specPromptKey(spec),
  };
}

/**
 * Pick a deterministic spec from a tier pool while avoiding repeats and balancing domains.
 */
function pickSpecForTier(
  tier: number,
  rng: Rng,
  usedKeys: ReadonlySet<string>,
  lastDomain: ConversionDomain | null,
): ConversionSpec {
  const clampedTier = Math.max(0, Math.min(TIER_SPEC_POOLS.length - 1, Math.round(tier)));
  const pool = TIER_SPEC_POOLS[clampedTier];
  const fresh = pool.filter((s) => !usedKeys.has(specPromptKey(s)));
  const base = fresh.length > 0 ? fresh : pool;

  if (lastDomain !== null) {
    const diffDomain = base.filter((s) => s.domain !== lastDomain);
    if (diffDomain.length > 0) {
      return rng.pick(diffDomain);
    }
  }
  return rng.pick(base);
}

/**
 * Generate a single deterministic adaptive round at the live staircase level (0..6).
 */
export function generateAdaptiveUnitRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly UnitConvertRound[],
): UnitConvertRound {
  const stepCfg = getUnitAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const usedKeys = new Set(previousRounds.map((r) => r.promptKey));
  const lastDomain = previousRounds[previousRounds.length - 1]?.domain ?? null;
  const spec = pickSpecForTier(stepCfg.level, rng, usedKeys, lastDomain);
  return buildRoundFromSpec(
    spec,
    roundIndex,
    stepCfg.level,
    stepCfg.roundTimeMs,
    stepCfg.tightLures,
    rng,
  );
}

/**
 * Deterministic seeded generator for a full session of Measure Craft rounds.
 */
export function generateUnitSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly UnitConvertRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: UnitConvertRound[] = [];
  const usedKeys = new Set<string>();

  for (let i = 0; i < config.rounds; i += 1) {
    // Progress smoothly across the difficulty's tier band from start to finish.
    const tierPos = Math.min(
      config.tiers.length - 1,
      Math.floor((i * config.tiers.length) / Math.max(1, config.rounds)),
    );
    const tier = config.tiers[tierPos];
    const stepCfg = getUnitAdaptiveLevel(tier);
    const lastDomain = rounds[rounds.length - 1]?.domain ?? null;
    const spec = pickSpecForTier(tier, rng, usedKeys, lastDomain);
    const round = buildRoundFromSpec(
      spec,
      i,
      tier,
      config.roundTimeMs,
      stepCfg.tightLures,
      rng,
    );
    usedKeys.add(round.promptKey);
    rounds.push(round);
  }

  return { config, rounds };
}

/**
 * Deterministic tutorial practice rounds matching the 2-step guided tutorial:
 * - Step 0: `2.5 km → ? m` -> `2,500 m`
 * - Step 1: `1.5 hr → ? min` -> `90 min`
 */
export function buildTutorialRound(step: 0 | 1): UnitConvertRound {
  if (step === 0) {
    const answer = makeExact(2500, 0);
    const options: readonly UnitChoiceOption[] = [
      { value: makeExact(250, 0), display: '250 m' },
      { value: answer, display: '2,500 m' },
      { value: makeExact(25000, 0), display: '25,000 m' },
      { value: makeExact(25, 0), display: '25 m' },
    ];
    return {
      index: 0,
      tier: 2,
      domain: 'length',
      sourceDisplay: '2.5 km',
      targetUnit: 'm',
      answer,
      answerDisplay: '2,500 m',
      options,
      correctIndex: 1,
      ruleText: '1 km = 1,000 m · 2.5 × 1,000 = 2,500 m',
      timeLimitMs: 9000,
      promptKey: 'tutorial:step0',
    };
  }

  const answer = makeExact(90, 0);
  const options: readonly UnitChoiceOption[] = [
    { value: makeExact(150, 0), display: '150 min' },
    { value: makeExact(75, 0), display: '75 min' },
    { value: answer, display: '90 min' },
    { value: makeExact(120, 0), display: '120 min' },
  ];
  return {
    index: 1,
    tier: 2,
    domain: 'time',
    sourceDisplay: '1.5 hr',
    targetUnit: 'min',
    answer,
    answerDisplay: '90 min',
    options,
    correctIndex: 2,
    ruleText: '1 hr = 60 min · 1.5 × 60 = 90 min',
    timeLimitMs: 9000,
    promptKey: 'tutorial:step1',
  };
}

export function createEmptyStats(): UnitSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    rateCorrect: 0,
    rateTotal: 0,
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
  round: UnitConvertRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const tierBonus = round.tier * 8;
  const rateBonus = round.domain === 'rate' ? 25 : 0;
  return base + speedBonus + streakBonus + tierBonus + rateBonus;
}

export interface UnitSessionSummary {
  readonly accuracy: number;
  readonly rateAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: UnitSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): UnitSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const rateAccuracy = stats.rateTotal > 0 ? stats.rateCorrect / stats.rateTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      rateAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 900) / Math.max(1200, config.roundTimeMs - 900));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.74 + speedScore * 0.16 + streakScore * 0.1);

  return {
    accuracy,
    rateAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialMeasureCraftState(): MeasureCraftState {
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
    staircase: createUnitStaircase(UNIT_ADAPTIVE_START_LEVEL),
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
  stats: UnitSessionStats,
  round: UnitConvertRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): UnitSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const isRate = round.domain === 'rate';

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    rateCorrect: stats.rateCorrect + (isRate && correct ? 1 : 0),
    rateTotal: stats.rateTotal + (isRate ? 1 : 0),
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
  const stepCfg = getUnitAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    tiers: [stepCfg.level],
    challengeRating: computeUnitAdaptiveChallengeRating(nextLevel, history),
  };
}

export function measureCraftReducer(
  state: MeasureCraftState,
  action: MeasureCraftAction,
): MeasureCraftState {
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
      const startStaircase = createUnitStaircase(UNIT_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly UnitConvertRound[];

      if (isAdaptive) {
        const startStep = getUnitAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          tiers: [startStep.level],
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveUnitRound(action.seed, 0, startStaircase.level, [])];
      } else {
        const generated = generateUnitSession(action.seed, state.difficulty);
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
          ? stepUnitAdaptiveStaircase(state.staircase, isCorrect)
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
          chosenIndex: action.optionIndex,
          correctIndex: round.correctIndex,
          ruleText: round.ruleText,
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
          ? stepUnitAdaptiveStaircase(state.staircase, false)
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
          chosenIndex: null,
          correctIndex: round.correctIndex,
          ruleText: round.ruleText,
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
        const nextAdaptiveRound = generateAdaptiveUnitRound(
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
      const syntheticStats: UnitSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        rateCorrect: isWin ? 2 : 0,
        rateTotal: 2,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1150, 1320, 1410] : [5200, 6100],
      };

      const forcedLevel = isWin ? UNIT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStepCfg = getUnitAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStepCfg.roundTimeMs,
              tiers: [forcedStepCfg.level],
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
            ? createUnitStaircase(forcedLevel)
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
      return assertExhaustive(action, `${GAME_ID}:measureCraftReducer`);
  }
}
