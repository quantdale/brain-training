/**
 * Set Rings — deterministic Venn-Diagram Set-Logic Classification & Region Probing engine.
 *
 * Evaluates two overlapping Astrolabe predicate rings (Ring A & Ring B) across
 * a 7-level adaptive staircase (2-up / 1-down via `@/sdk/adaptive`).
 * Supports two complementary round modes:
 *   - `'place-item'`: classify a candidate integer into `only-a`, `both`, `only-b`, or `neither`.
 *   - `'pick-item'`: identify the unique integer among 4 candidates that satisfies a
 *     highlighted Venn region predicate, mathematically verified via `evaluateVennRegion`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

type VennRng = ReturnType<typeof createRng>;

export const GAME_ID = 'logic-venn-probe';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type VennRegion = 'only-a' | 'both' | 'only-b' | 'neither';

export const VENN_REGIONS: readonly VennRegion[] = [
  'only-a',
  'both',
  'only-b',
  'neither',
] as const;

export interface VennRegionMeta {
  readonly region: VennRegion;
  readonly label: string;
  readonly shortLabel: string;
  readonly formula: string;
  readonly detail: string;
}

export const VENN_REGION_META: Readonly<Record<VennRegion, VennRegionMeta>> = {
  'only-a': {
    region: 'only-a',
    label: 'ONLY A',
    shortLabel: 'ONLY A',
    formula: 'A \u2216 B',
    detail: 'A and NOT B',
  },
  both: {
    region: 'both',
    label: 'BOTH',
    shortLabel: 'BOTH (A \u2229 B)',
    formula: 'A \u2229 B',
    detail: 'Both A and B',
  },
  'only-b': {
    region: 'only-b',
    label: 'ONLY B',
    shortLabel: 'ONLY B',
    formula: 'B \u2216 A',
    detail: 'B and NOT A',
  },
  neither: {
    region: 'neither',
    label: 'NEITHER',
    shortLabel: 'NEITHER',
    formula: '\u00ACA \u2227 \u00ACB',
    detail: 'Not A and Not B',
  },
};

export type VennRoundMode = 'place-item' | 'pick-item';

export type VennRuleKind =
  | 'even'
  | 'odd'
  | 'gt'
  | 'lt'
  | 'multiple-of'
  | 'not-divisible-by'
  | 'contains-digit'
  | 'prime'
  | 'square'
  | 'digit-sum-gte';

export interface VennRule {
  readonly id: string;
  readonly kind: VennRuleKind;
  readonly param?: number;
  readonly label: string;
  readonly shortLabel: string;
}

export interface VennRound {
  readonly index: number;
  readonly tierLevel: number;
  readonly mode: VennRoundMode;
  readonly ruleA: VennRule;
  readonly ruleB: VennRule;
  /** Target number to classify when `mode === 'place-item'`; equals `expectedNumber` when `'pick-item'`. */
  readonly targetNumber: number;
  /** Target Venn region to probe when `mode === 'pick-item'`; equals `expectedRegion` when `'place-item'`. */
  readonly targetRegion: VennRegion;
  /** Exact Venn region for `expectedNumber`. */
  readonly expectedRegion: VennRegion;
  /** Exact candidate integer for `expectedRegion`. */
  readonly expectedNumber: number;
  /** Four distinct integer candidates when `mode === 'pick-item'` (empty array for `'place-item'`). */
  readonly candidates: readonly number[];
  readonly timeLimitMs: number;
}

export interface VennAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
  readonly pickItemProbability: number;
  readonly preferNegationTarget: boolean;
  readonly minNumber: number;
  readonly maxNumber: number;
}

export const VENN_ADAPTIVE_START_LEVEL = 2;

export const VENN_STAIRCASE_CONFIG: StaircaseConfig = {
  rule: '2-up-1-down',
  maxTier: 6,
};

/**
 * 7-step 2-up / 1-down adaptive staircase for Set Rings.
 * Progresses from parity/threshold placement through multiples, digit tests,
 * primes/squares, negation region probing, and compound rules.
 */
export const VENN_ADAPTIVE_LEVELS: readonly VennAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    roundTimeMs: 11000,
    challengeRating: 0.16,
    pickItemProbability: 0,
    preferNegationTarget: false,
    minNumber: 2,
    maxNumber: 24,
  },
  {
    level: 1,
    roundTimeMs: 10000,
    challengeRating: 0.30,
    pickItemProbability: 0,
    preferNegationTarget: false,
    minNumber: 2,
    maxNumber: 35,
  },
  {
    level: 2,
    roundTimeMs: 9500,
    challengeRating: 0.46,
    pickItemProbability: 0,
    preferNegationTarget: false,
    minNumber: 2,
    maxNumber: 42,
  },
  {
    level: 3,
    roundTimeMs: 10000,
    challengeRating: 0.62,
    pickItemProbability: 0.5,
    preferNegationTarget: false,
    minNumber: 2,
    maxNumber: 45,
  },
  {
    level: 4,
    roundTimeMs: 9500,
    challengeRating: 0.76,
    pickItemProbability: 0.55,
    preferNegationTarget: false,
    minNumber: 2,
    maxNumber: 49,
  },
  {
    level: 5,
    roundTimeMs: 9000,
    challengeRating: 0.88,
    pickItemProbability: 0.75,
    preferNegationTarget: true,
    minNumber: 2,
    maxNumber: 49,
  },
  {
    level: 6,
    roundTimeMs: 8200,
    challengeRating: 1.0,
    pickItemProbability: 0.55,
    preferNegationTarget: true,
    minNumber: 2,
    maxNumber: 55,
  },
]);

export function getVennAdaptiveLevel(level: number): VennAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(VENN_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return VENN_ADAPTIVE_LEVELS[clamped];
}

export function createInitialVennStaircase(
  startLevel = VENN_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, VENN_STAIRCASE_CONFIG);
}

export function stepVennStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeVennAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getVennAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getVennAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tierSchedule: readonly number[];
  readonly challengeRating: number;
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: 11000,
        tierSchedule: [0, 0, 0, 0, 1, 1, 1, 1, 2, 2],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: 10000,
        tierSchedule: [0, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: 9500,
        tierSchedule: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 6, 6],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: 8800,
        tierSchedule: [3, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: getVennAdaptiveLevel(VENN_ADAPTIVE_START_LEVEL).roundTimeMs,
        tierSchedule: [VENN_ADAPTIVE_START_LEVEL],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

// ---------------------------------------------------------------------------
// Rule Library & Pure Boolean Evaluator
// ---------------------------------------------------------------------------

export function isPrimeInteger(n: number): boolean {
  if (!Number.isInteger(n) || n < 2) return false;
  if (n === 2) return true;
  if (n % 2 === 0) return false;
  for (let d = 3; d * d <= n; d += 2) {
    if (n % d === 0) return false;
  }
  return true;
}

export function isSquareInteger(n: number): boolean {
  if (!Number.isInteger(n) || n < 1) return false;
  const root = Math.round(Math.sqrt(n));
  return root * root === n;
}

export function sumOfDigits(n: number): number {
  let value = Math.abs(Math.trunc(n));
  let sum = 0;
  while (value > 0) {
    sum += value % 10;
    value = Math.floor(value / 10);
  }
  return sum;
}

export function makeEvenRule(): VennRule {
  return { id: 'even', kind: 'even', label: 'Even', shortLabel: 'Even' };
}

export function makeOddRule(): VennRule {
  return { id: 'odd', kind: 'odd', label: 'Odd', shortLabel: 'Odd' };
}

export function makeGtRule(threshold: number): VennRule {
  return {
    id: `gt-${threshold}`,
    kind: 'gt',
    param: threshold,
    label: `> ${threshold}`,
    shortLabel: `> ${threshold}`,
  };
}

export function makeLtRule(threshold: number): VennRule {
  return {
    id: `lt-${threshold}`,
    kind: 'lt',
    param: threshold,
    label: `< ${threshold}`,
    shortLabel: `< ${threshold}`,
  };
}

export function makeMultipleRule(divisor: number): VennRule {
  return {
    id: `mult-${divisor}`,
    kind: 'multiple-of',
    param: divisor,
    label: `Multiple of ${divisor}`,
    shortLabel: `Mult. of ${divisor}`,
  };
}

export function makeNotDivisibleRule(divisor: number): VennRule {
  return {
    id: `not-div-${divisor}`,
    kind: 'not-divisible-by',
    param: divisor,
    label: `Not divisible by ${divisor}`,
    shortLabel: `Not div. by ${divisor}`,
  };
}

export function makeContainsDigitRule(digit: number): VennRule {
  return {
    id: `digit-${digit}`,
    kind: 'contains-digit',
    param: digit,
    label: `Contains digit ${digit}`,
    shortLabel: `Digit ${digit}`,
  };
}

export function makePrimeRule(): VennRule {
  return { id: 'prime', kind: 'prime', label: 'Prime', shortLabel: 'Prime' };
}

export function makeSquareRule(): VennRule {
  return {
    id: 'square',
    kind: 'square',
    label: 'Square number',
    shortLabel: 'Square',
  };
}

export function makeDigitSumGteRule(threshold: number): VennRule {
  return {
    id: `dsum-gte-${threshold}`,
    kind: 'digit-sum-gte',
    param: threshold,
    label: `Sum of digits \u2265 ${threshold}`,
    shortLabel: `Digit sum \u2265 ${threshold}`,
  };
}

/**
 * Pure boolean evaluation of a single set predicate against an integer.
 */
export function evaluateVennRule(n: number, rule: VennRule): boolean {
  switch (rule.kind) {
    case 'even':
      return n % 2 === 0;
    case 'odd':
      return Math.abs(n) % 2 === 1;
    case 'gt':
      return n > (rule.param ?? 0);
    case 'lt':
      return n < (rule.param ?? 0);
    case 'multiple-of': {
      const divisor = rule.param ?? 1;
      return divisor !== 0 && n % divisor === 0;
    }
    case 'not-divisible-by': {
      const divisor = rule.param ?? 1;
      return divisor !== 0 && n % divisor !== 0;
    }
    case 'contains-digit':
      return String(Math.abs(n)).includes(String(rule.param ?? 0));
    case 'prime':
      return isPrimeInteger(n);
    case 'square':
      return isSquareInteger(n);
    case 'digit-sum-gte':
      return sumOfDigits(n) >= (rule.param ?? 0);
    default:
      return assertExhaustive(rule.kind, `${GAME_ID}:evaluateVennRule`);
  }
}

/**
 * Authoritative evaluator mapping an integer and two set predicates `(ruleA, ruleB)`
 * to its exact Venn region: `'only-a'`, `'both'`, `'only-b'`, or `'neither'`.
 */
export function evaluateVennRegion(
  n: number,
  ruleA: VennRule,
  ruleB: VennRule,
): VennRegion {
  const inA = evaluateVennRule(n, ruleA);
  const inB = evaluateVennRule(n, ruleB);
  if (inA && inB) return 'both';
  if (inA && !inB) return 'only-a';
  if (!inA && inB) return 'only-b';
  return 'neither';
}

/**
 * Format a concise verification strip explaining why `n` belongs to its region,
 * e.g. `18: Multiple of 3 ✓ · Even ✓ → BOTH`.
 */
export function formatVerificationStrip(
  n: number,
  ruleA: VennRule,
  ruleB: VennRule,
): string {
  const inA = evaluateVennRule(n, ruleA);
  const inB = evaluateVennRule(n, ruleB);
  const region = evaluateVennRegion(n, ruleA, ruleB);
  const markA = inA ? '\u2713' : '\u2717';
  const markB = inB ? '\u2713' : '\u2717';
  return `${n}: ${ruleA.shortLabel} ${markA} \u00B7 ${ruleB.shortLabel} ${markB} \u2192 ${VENN_REGION_META[region].label}`;
}

export interface UniquePickVerification {
  readonly valid: boolean;
  readonly matchingCount: number;
  readonly matchingNumber: number | null;
}

/**
 * Mathematically verify that a `'pick-item'` candidate set has 4 distinct integers
 * and **exactly one** candidate evaluates to `targetRegion`.
 */
export function verifyUniquePickCandidates(
  candidates: readonly number[],
  targetRegion: VennRegion,
  ruleA: VennRule,
  ruleB: VennRule,
): UniquePickVerification {
  if (candidates.length !== 4 || new Set(candidates).size !== 4) {
    return { valid: false, matchingCount: 0, matchingNumber: null };
  }
  const matches = candidates.filter(
    (n) => evaluateVennRegion(n, ruleA, ruleB) === targetRegion,
  );
  if (matches.length !== 1) {
    return { valid: false, matchingCount: matches.length, matchingNumber: null };
  }
  return { valid: true, matchingCount: 1, matchingNumber: matches[0] };
}

type RulePair = readonly [VennRule, VennRule];

/**
 * Curated tier rule-pair pools. Every pair is guaranteed to produce non-empty
 * buckets in all 4 Venn regions within its tier's integer range.
 */
const TIER_RULE_PAIRS: Readonly<Record<number, readonly RulePair[]>> = {
  0: [
    [makeEvenRule(), makeGtRule(10)],
    [makeOddRule(), makeGtRule(10)],
    [makeEvenRule(), makeLtRule(10)],
    [makeOddRule(), makeLtRule(10)],
    [makeEvenRule(), makeGtRule(12)],
    [makeOddRule(), makeLtRule(12)],
  ],
  1: [
    [makeMultipleRule(3), makeGtRule(15)],
    [makeMultipleRule(3), makeLtRule(15)],
    [makeMultipleRule(5), makeGtRule(15)],
    [makeMultipleRule(5), makeLtRule(20)],
    [makeMultipleRule(3), makeEvenRule()],
    [makeMultipleRule(5), makeOddRule()],
    [makeMultipleRule(3), makeMultipleRule(5)],
  ],
  2: [
    [makeMultipleRule(3), makeMultipleRule(4)],
    [makeMultipleRule(4), makeMultipleRule(5)],
    [makeMultipleRule(3), makeMultipleRule(5)],
    [makeMultipleRule(4), makeGtRule(18)],
    [makeMultipleRule(6), makeLtRule(25)],
    [makeMultipleRule(6), makeGtRule(15)],
    [makeMultipleRule(3), makeOddRule()],
    [makeMultipleRule(5), makeEvenRule()],
  ],
  3: [
    [makeMultipleRule(3), makeContainsDigitRule(2)],
    [makeMultipleRule(3), makeContainsDigitRule(3)],
    [makeMultipleRule(4), makeContainsDigitRule(2)],
    [makeMultipleRule(5), makeContainsDigitRule(2)],
    [makeEvenRule(), makeContainsDigitRule(3)],
    [makeOddRule(), makeContainsDigitRule(2)],
    [makeMultipleRule(3), makeContainsDigitRule(1)],
    [makeMultipleRule(6), makeGtRule(20)],
  ],
  4: [
    [makePrimeRule(), makeGtRule(15)],
    [makePrimeRule(), makeLtRule(20)],
    [makePrimeRule(), makeContainsDigitRule(3)],
    [makePrimeRule(), makeContainsDigitRule(1)],
    [makeSquareRule(), makeEvenRule()],
    [makeSquareRule(), makeOddRule()],
    [makeSquareRule(), makeGtRule(15)],
    [makeMultipleRule(3), makeSquareRule()],
    [makeMultipleRule(4), makeGtRule(20)],
    [makeMultipleRule(7), makeOddRule()],
  ],
  5: [
    [makePrimeRule(), makeContainsDigitRule(2)],
    [makePrimeRule(), makeGtRule(20)],
    [makeSquareRule(), makeEvenRule()],
    [makeSquareRule(), makeLtRule(30)],
    [makeMultipleRule(3), makeNotDivisibleRule(4)],
    [makeMultipleRule(4), makeNotDivisibleRule(3)],
    [makeMultipleRule(5), makeNotDivisibleRule(2)],
    [makePrimeRule(), makeDigitSumGteRule(8)],
  ],
  6: [
    [makeMultipleRule(3), makeNotDivisibleRule(4)],
    [makeMultipleRule(3), makeDigitSumGteRule(8)],
    [makePrimeRule(), makeDigitSumGteRule(8)],
    [makePrimeRule(), makeDigitSumGteRule(7)],
    [makeNotDivisibleRule(4), makeDigitSumGteRule(8)],
    [makeSquareRule(), makeDigitSumGteRule(9)],
    [makeMultipleRule(4), makeDigitSumGteRule(8)],
    [makeNotDivisibleRule(3), makeMultipleRule(5)],
    [makeMultipleRule(7), makeNotDivisibleRule(2)],
  ],
};

function partitionByRegion(
  minNumber: number,
  maxNumber: number,
  ruleA: VennRule,
  ruleB: VennRule,
): Record<VennRegion, number[]> {
  const buckets: Record<VennRegion, number[]> = {
    'only-a': [],
    both: [],
    'only-b': [],
    neither: [],
  };
  for (let n = minNumber; n <= maxNumber; n += 1) {
    const region = evaluateVennRegion(n, ruleA, ruleB);
    buckets[region].push(n);
  }
  return buckets;
}

function pickFrom<T>(rng: VennRng, items: readonly T[]): T {
  const index = Math.floor(rng.next() * items.length);
  return items[Math.min(items.length - 1, Math.max(0, index))];
}

function chooseTargetRegion(
  rng: VennRng,
  preferNegation: boolean,
): VennRegion {
  if (!preferNegation) {
    return pickFrom(rng, VENN_REGIONS);
  }
  // On tiers 5–6 in pick-item mode, emphasize negation regions (`only-a`, `only-b`, `neither`).
  if (rng.next() < 0.85) {
    const negationRegions: readonly VennRegion[] = ['only-a', 'only-b', 'neither'];
    return pickFrom(rng, negationRegions);
  }
  return 'both';
}

/**
 * Generate a single deterministic, mathematically verified Set Rings round
 * at the requested tier level (0..6).
 */
export function generateVennRound(
  seed: string,
  roundIndex: number,
  tierLevel: number,
  namespace: string = 'fixed',
): VennRound {
  const stepCfg = getVennAdaptiveLevel(tierLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${namespace}::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const pairs = TIER_RULE_PAIRS[stepCfg.level] ?? TIER_RULE_PAIRS[0];
  const basePair = pickFrom(rng, pairs);
  const swapRings = rng.next() < 0.5;
  const ruleA = swapRings ? basePair[1] : basePair[0];
  const ruleB = swapRings ? basePair[0] : basePair[1];

  const buckets = partitionByRegion(
    stepCfg.minNumber,
    stepCfg.maxNumber,
    ruleA,
    ruleB,
  );

  for (const region of VENN_REGIONS) {
    if (buckets[region].length === 0) {
      throw new Error(
        `${GAME_ID}: empty Venn region "${region}" for (${ruleA.id}, ${ruleB.id}) at tier ${stepCfg.level}`,
      );
    }
  }

  const mode: VennRoundMode =
    stepCfg.pickItemProbability > 0 && rng.next() < stepCfg.pickItemProbability
      ? 'pick-item'
      : 'place-item';

  if (mode === 'place-item') {
    const chosenRegion = pickFrom(rng, VENN_REGIONS);
    const targetNumber = pickFrom(rng, buckets[chosenRegion]);
    const expectedRegion = evaluateVennRegion(targetNumber, ruleA, ruleB);

    return {
      index: roundIndex,
      tierLevel: stepCfg.level,
      mode,
      ruleA,
      ruleB,
      targetNumber,
      targetRegion: expectedRegion,
      expectedRegion,
      expectedNumber: targetNumber,
      candidates: [],
      timeLimitMs: stepCfg.roundTimeMs,
    };
  }

  // Mode `'pick-item'`: choose 1 candidate from `targetRegion` and 1 distractor
  // from each of the 3 remaining distinct Venn regions — mathematically unique!
  const targetRegion = chooseTargetRegion(rng, stepCfg.preferNegationTarget);
  const expectedNumber = pickFrom(rng, buckets[targetRegion]);
  const distractors: number[] = [];
  for (const region of VENN_REGIONS) {
    if (region === targetRegion) continue;
    distractors.push(pickFrom(rng, buckets[region]));
  }
  const candidates = rng.shuffle([expectedNumber, ...distractors]);

  const verification = verifyUniquePickCandidates(
    candidates,
    targetRegion,
    ruleA,
    ruleB,
  );
  if (!verification.valid || verification.matchingNumber !== expectedNumber) {
    throw new Error(
      `${GAME_ID}: pick-item uniqueness violation at tier ${stepCfg.level} (matches=${verification.matchingCount})`,
    );
  }

  return {
    index: roundIndex,
    tierLevel: stepCfg.level,
    mode,
    ruleA,
    ruleB,
    targetNumber: expectedNumber,
    targetRegion,
    expectedRegion: targetRegion,
    expectedNumber,
    candidates,
    timeLimitMs: stepCfg.roundTimeMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveVennRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): VennRound {
  return generateVennRound(seed, roundIndex, adaptiveLevel, 'adaptive');
}

/**
 * Deterministic seeded generator for a full non-adaptive Set Rings session.
 */
export function generateVennSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly VennRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: VennRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    const tier =
      config.tierSchedule[Math.min(i, config.tierSchedule.length - 1)] ??
      VENN_ADAPTIVE_START_LEVEL;
    rounds.push(generateVennRound(seed, i, tier, level));
  }
  return { config, rounds };
}

// ---------------------------------------------------------------------------
// Session State, Scoring & Pure Reducer
// ---------------------------------------------------------------------------

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly mode: VennRoundMode;
  readonly chosenRegion: VennRegion | null;
  readonly expectedRegion: VennRegion;
  readonly chosenNumber: number | null;
  readonly expectedNumber: number;
  readonly highlightRegion: VennRegion;
  readonly verificationText: string;
  readonly pointsEarned: number;
  readonly solveTimeMs: number | null;
}

export interface VennSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly placeCorrect: number;
  readonly placeTotal: number;
  readonly pickCorrect: number;
  readonly pickTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly solveTimesMs: readonly number[];
}

export type SetRingsPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface SetRingsState {
  readonly phase: SetRingsPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly VennRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: VennSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type SetRingsAction =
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
  | { readonly type: 'answer-region'; readonly region: VennRegion; readonly nowMs: number }
  | { readonly type: 'answer-number'; readonly choice: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): VennSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    placeCorrect: 0,
    placeTotal: 0,
    pickCorrect: 0,
    pickTotal: 0,
    streak: 0,
    bestStreak: 0,
    solveTimesMs: [],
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
  round: VennRound,
  solveTimeMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - solveTimeMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const tierBonus = round.tierLevel * 20;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + tierBonus + speedBonus + streakBonus;
}

export interface VennSessionSummary {
  readonly accuracy: number;
  readonly pickAccuracy: number | null;
  readonly meanSolveMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: VennSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): VennSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const pickAccuracy = stats.pickTotal > 0 ? stats.pickCorrect / stats.pickTotal : null;
  const meanSolveMs = meanOf(stats.solveTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      pickAccuracy,
      meanSolveMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanSolveMs === null
      ? 0
      : clamp01(1 - (meanSolveMs - 1200) / Math.max(2000, config.roundTimeMs - 1200));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;
  const normalizedResult = clamp01(accuracy * 0.75 + speedScore * 0.15 + streakScore * 0.1);

  return {
    accuracy,
    pickAccuracy,
    meanSolveMs,
    normalizedResult,
  };
}

export function createInitialSetRingsState(): SetRingsState {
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
    staircase: createInitialVennStaircase(VENN_ADAPTIVE_START_LEVEL),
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
  stats: VennSessionStats,
  round: VennRound,
  correct: boolean,
  timedOut: boolean,
  solveTimeMs: number | null,
  pointsEarned: number,
): VennSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const solveTimesMs =
    solveTimeMs !== null ? [...stats.solveTimesMs, solveTimeMs] : stats.solveTimesMs;
  const isPlace = round.mode === 'place-item';
  const isPick = round.mode === 'pick-item';

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    placeCorrect: stats.placeCorrect + (isPlace && correct ? 1 : 0),
    placeTotal: stats.placeTotal + (isPlace ? 1 : 0),
    pickCorrect: stats.pickCorrect + (isPick && correct ? 1 : 0),
    pickTotal: stats.pickTotal + (isPick ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    solveTimesMs,
  };
}

function applyAdaptiveStep(
  state: SetRingsState,
  isCorrect: boolean,
): { readonly staircase: StaircaseState; readonly config: DifficultyConfig } {
  if (state.difficulty !== 'adaptive') {
    return { staircase: state.staircase, config: state.config };
  }
  const nextStaircase = stepVennStaircase(state.staircase, isCorrect);
  const stepCfg = getVennAdaptiveLevel(nextStaircase.level);
  return {
    staircase: nextStaircase,
    config: {
      ...state.config,
      roundTimeMs: stepCfg.roundTimeMs,
      challengeRating: computeVennAdaptiveChallengeRating(
        nextStaircase.level,
        state.adaptiveLevelsHistory,
      ),
    },
  };
}

export function setRingsReducer(
  state: SetRingsState,
  action: SetRingsAction,
): SetRingsState {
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
      const startStaircase = createInitialVennStaircase(VENN_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly VennRound[];
      if (isAdaptive) {
        const startStep = getVennAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveVennRound(action.seed, 0, startStaircase.level)];
      } else {
        const generated = generateVennSession(action.seed, state.difficulty);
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

    case 'answer-region': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round || round.mode !== 'place-item') return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const solveTimeMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.region === round.expectedRegion;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, solveTimeMs, nextStreak)
        : 0;
      const adaptive = applyAdaptiveStep(state, isCorrect);

      return {
        ...state,
        phase: 'feedback',
        config: adaptive.config,
        staircase: adaptive.staircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          isCorrect,
          false,
          solveTimeMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          mode: round.mode,
          chosenRegion: action.region,
          expectedRegion: round.expectedRegion,
          chosenNumber: round.targetNumber,
          expectedNumber: round.expectedNumber,
          highlightRegion: round.expectedRegion,
          verificationText: formatVerificationStrip(
            round.targetNumber,
            round.ruleA,
            round.ruleB,
          ),
          pointsEarned,
          solveTimeMs,
        },
      };
    }

    case 'answer-number': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round || round.mode !== 'pick-item') return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const solveTimeMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choice === round.expectedNumber;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, solveTimeMs, nextStreak)
        : 0;
      const adaptive = applyAdaptiveStep(state, isCorrect);

      return {
        ...state,
        phase: 'feedback',
        config: adaptive.config,
        staircase: adaptive.staircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          isCorrect,
          false,
          solveTimeMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          mode: round.mode,
          chosenRegion: evaluateVennRegion(action.choice, round.ruleA, round.ruleB),
          expectedRegion: round.expectedRegion,
          chosenNumber: action.choice,
          expectedNumber: round.expectedNumber,
          highlightRegion: round.expectedRegion,
          verificationText: formatVerificationStrip(
            round.expectedNumber,
            round.ruleA,
            round.ruleB,
          ),
          pointsEarned,
          solveTimeMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      const adaptive = applyAdaptiveStep(state, false);

      return {
        ...state,
        phase: 'feedback',
        config: adaptive.config,
        staircase: adaptive.staircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          mode: round.mode,
          chosenRegion: null,
          expectedRegion: round.expectedRegion,
          chosenNumber: null,
          expectedNumber: round.expectedNumber,
          highlightRegion: round.expectedRegion,
          verificationText: formatVerificationStrip(
            round.expectedNumber,
            round.ruleA,
            round.ruleB,
          ),
          pointsEarned: 0,
          solveTimeMs: null,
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
        const nextAdaptiveRound = generateAdaptiveVennRound(
          state.seed,
          nextIndex,
          state.staircase.level,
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
      const syntheticStats: VennSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 205 : correct * 105,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        placeCorrect: isWin ? Math.ceil(total / 2) : 1,
        placeTotal: Math.ceil(total / 2),
        pickCorrect: isWin ? Math.floor(total / 2) : 0,
        pickTotal: Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        solveTimesMs: isWin ? [2400, 2700, 2200] : [7800, 8600],
      };
      const forcedLevel = isWin ? VENN_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getVennAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStep.roundTimeMs,
              challengeRating: forcedStep.challengeRating,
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
            ? createInitialVennStaircase(forcedLevel)
            : state.staircase,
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
      return assertExhaustive(action, `${GAME_ID}:setRingsReducer`);
  }
}
