/**
 * Split & Tip (`math-percent-tip`) — deterministic Clockwork Café receipt
 * percentage, discount, bill-split, and compound-total engine.
 *
 * Every monetary quantity is represented as an exact non-negative integer in
 * cents (`amountCents`), completely eliminating floating-point rounding bugs.
 * All target answers are exact whole dollars or `.50` increments (`% 50 === 0`).
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-percent-tip';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type ReceiptMode = 'tip' | 'sale' | 'split' | 'total';

export const RECEIPT_MODES: readonly ReceiptMode[] = ['tip', 'sale', 'split', 'total'] as const;

export interface MoneyOption {
  /** Exact integer cents (always positive, multiple of 50). */
  readonly amountCents: number;
  /** Clean currency display (e.g. `"$6"` or `"$7.50"`). */
  readonly display: string;
}

export interface ReceiptLineItem {
  readonly label: string;
  readonly value: string;
  readonly emphasis?: 'normal' | 'accent';
}

export interface SplitTipRound {
  readonly index: number;
  readonly mode: ReceiptMode;
  /** Bold receipt mode badge label (`TIP AMOUNT`, `SALE PRICE`, `EVEN SPLIT`, `TOTAL WITH TIP`). */
  readonly modeBadge: string;
  /** Short café ticket item label (e.g. `"Latte & Scone"`). */
  readonly cafeItem: string;
  /** Concise prompt line (e.g. `"15% tip on $40"`). */
  readonly prompt: string;
  /** Target row label on the receipt (e.g. `"Tip Amount"`, `"Each Pays"`). */
  readonly targetLabel: string;
  /** Crisp itemized receipt breakdown lines. */
  readonly lines: readonly ReceiptLineItem[];
  /** Base subtotal in exact integer cents. */
  readonly billCents: number;
  /** Applied tip/discount percentage, or `null` for pure splits. */
  readonly percent: number | null;
  /** Number of equal diners when splitting, or `null` when unsplit. */
  readonly splitWays: number | null;
  /** Authoritative ground-truth answer in exact integer cents. */
  readonly answerCents: number;
  /** Four distinct plausible monetary choices. */
  readonly options: readonly MoneyOption[];
  /** Index into `options` matching `answerCents`. */
  readonly correctIndex: number;
  /** Concise mental arithmetic shortcut revealed on feedback. */
  readonly shortcut: string;
  /** Per-round countdown limit in milliseconds. */
  readonly timeLimitMs: number;
  /** True when the round combines tip + split into a two-step calculation. */
  readonly isCompound: boolean;
  /** True when tight distractors (`±$0.50`, `±$1`, `±$2`) were used. */
  readonly tightDistractors: boolean;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly modes: readonly ReceiptMode[];
  readonly tightDistractors: boolean;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly answerDisplay: string;
  readonly shortcut: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface SplitTipSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly compoundCorrect: number;
  readonly compoundTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type SplitTipPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface SplitTipAdaptiveLevelConfig {
  readonly level: number;
  readonly modes: readonly ReceiptMode[];
  readonly roundTimeMs: number;
  readonly tightDistractors: boolean;
  readonly challengeRating: number;
}

export const SPLIT_TIP_ADAPTIVE_START_LEVEL = 2;

export const SPLIT_TIP_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-tier 2-up / 1-down adaptive staircase (levels 0..6) for Split & Tip.
 */
export const SPLIT_TIP_ADAPTIVE_LEVELS: readonly SplitTipAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    modes: ['tip', 'split'],
    roundTimeMs: 10000,
    tightDistractors: false,
    challengeRating: 0.16,
  },
  {
    level: 1,
    modes: ['tip', 'split'],
    roundTimeMs: 9500,
    tightDistractors: false,
    challengeRating: 0.3,
  },
  {
    level: 2,
    modes: ['tip', 'sale', 'split'],
    roundTimeMs: 9000,
    tightDistractors: false,
    challengeRating: 0.46,
  },
  {
    level: 3,
    modes: ['tip', 'sale', 'split'],
    roundTimeMs: 8500,
    tightDistractors: false,
    challengeRating: 0.62,
  },
  {
    level: 4,
    modes: ['total', 'sale'],
    roundTimeMs: 8500,
    tightDistractors: false,
    challengeRating: 0.76,
  },
  {
    level: 5,
    modes: ['total'],
    roundTimeMs: 9000,
    tightDistractors: false,
    challengeRating: 0.88,
  },
  {
    level: 6,
    modes: ['total', 'sale'],
    roundTimeMs: 8000,
    tightDistractors: true,
    challengeRating: 1.0,
  },
]);

export interface SplitTipState {
  readonly phase: SplitTipPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly SplitTipRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: SplitTipSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type SplitTipAction =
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

const CAFE_ITEMS: readonly string[] = [
  'Espresso & Croissant',
  'Oat Latte & Scone',
  'Pour-Over & Tart',
  'Matcha & Brioche',
  'Clockwork Brunch',
  'Pastry Tasting Box',
  'Cold Brew & Bagel',
  'Afternoon Tea Set',
  'Roastery Coffee Bag',
  'Café Lunch Table',
  'Cappuccino & Cake',
  'Roaster Group Tab',
];

/**
 * Format exact integer cents cleanly (`600` -> `"$6"`, `750` -> `"$7.50"`).
 * Pure integer arithmetic — zero floating-point division.
 */
export function formatCents(amountCents: number): string {
  const clean = Math.trunc(amountCents);
  const sign = clean < 0 ? '-' : '';
  const abs = Math.abs(clean);
  const dollars = Math.floor(abs / 100);
  const cents = abs % 100;
  if (cents === 0) {
    return `${sign}$${dollars}`;
  }
  return `${sign}$${dollars}.${String(cents).padStart(2, '0')}`;
}

/**
 * Compute exact `percent`% of `billCents` using integer arithmetic.
 * Returns `null` if the percentage does not yield exact integer cents.
 */
export function exactPercentCents(billCents: number, percent: number): number | null {
  const num = billCents * percent;
  if (num % 100 !== 0) return null;
  return num / 100;
}

/**
 * Compute exact integer division of `amountCents` by `ways`.
 * Returns `null` if not evenly divisible to exact integer cents.
 */
export function exactSplitCents(amountCents: number, ways: number): number | null {
  if (ways <= 0 || amountCents % ways !== 0) return null;
  return amountCents / ways;
}

/** Bold receipt badge label for each mode. */
export function modeBadgeFor(mode: ReceiptMode): string {
  switch (mode) {
    case 'tip':
      return 'TIP AMOUNT';
    case 'sale':
      return 'SALE PRICE';
    case 'split':
      return 'EVEN SPLIT';
    case 'total':
      return 'TOTAL WITH TIP';
  }
}

export function getSplitTipAdaptiveLevel(level: number): SplitTipAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(SPLIT_TIP_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return SPLIT_TIP_ADAPTIVE_LEVELS[clamped];
}

export function createSplitTipStaircase(
  initialLevel = SPLIT_TIP_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, SPLIT_TIP_STAIRCASE_CONFIG);
}

/** 2-up / 1-down staircase step delegating directly to `@/sdk/adaptive`. */
export function stepSplitTipAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeSplitTipAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getSplitTipAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getSplitTipAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: 10000,
        modes: ['tip', 'split'],
        tightDistractors: false,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: 9000,
        modes: ['tip', 'sale', 'split'],
        tightDistractors: false,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: 8500,
        modes: ['tip', 'sale', 'split', 'total'],
        tightDistractors: false,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: 8000,
        modes: ['total', 'sale'],
        tightDistractors: true,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getSplitTipAdaptiveLevel(SPLIT_TIP_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: start.roundTimeMs,
        modes: start.modes,
        tightDistractors: start.tightDistractors,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

interface RawReceiptProblem {
  readonly mode: ReceiptMode;
  readonly billCents: number;
  readonly percent: number | null;
  readonly splitWays: number | null;
  readonly answerCents: number;
  readonly isCompound: boolean;
  readonly signature: string;
}

function buildTipShortcut(billCents: number, percent: number, tipCents: number): string {
  const tenPct = exactPercentCents(billCents, 10);
  const fivePct = exactPercentCents(billCents, 5);
  if (percent === 15 && tenPct !== null && fivePct !== null) {
    return `10% = ${formatCents(tenPct)} + 5% = ${formatCents(fivePct)} → ${formatCents(tipCents)}`;
  }
  if (percent === 20 && tenPct !== null) {
    return `10% = ${formatCents(tenPct)} → ×2 = ${formatCents(tipCents)}`;
  }
  if (percent === 50) {
    return `Half of ${formatCents(billCents)} = ${formatCents(tipCents)}`;
  }
  if (percent === 25) {
    return `Quarter of ${formatCents(billCents)} = ${formatCents(tipCents)}`;
  }
  return `${percent}% of ${formatCents(billCents)} = ${formatCents(tipCents)}`;
}

function buildSaleShortcut(billCents: number, percent: number, saleCents: number): string {
  const discountCents = billCents - saleCents;
  return `${percent}% off = -${formatCents(discountCents)} → ${formatCents(billCents)} - ${formatCents(discountCents)} = ${formatCents(saleCents)}`;
}

function buildSplitShortcut(billCents: number, splitWays: number, eachCents: number): string {
  if (splitWays === 4 && billCents % 200 === 0) {
    const half = billCents / 2;
    return `Half = ${formatCents(half)} → ÷2 = ${formatCents(eachCents)} each`;
  }
  return `${formatCents(billCents)} ÷ ${splitWays} = ${formatCents(eachCents)} each`;
}

function buildTotalShortcut(
  billCents: number,
  percent: number,
  splitWays: number | null,
  answerCents: number,
): string {
  const tipCents = exactPercentCents(billCents, percent) ?? 0;
  const totalCents = billCents + tipCents;
  if (splitWays !== null) {
    return `${formatCents(billCents)} + ${formatCents(tipCents)} = ${formatCents(totalCents)} → ÷${splitWays} = ${formatCents(answerCents)}`;
  }
  return `${percent}% tip = ${formatCents(tipCents)} → ${formatCents(billCents)} + ${formatCents(tipCents)} = ${formatCents(answerCents)}`;
}

function createTipCandidates(billsDollars: readonly number[], percents: readonly number[]): RawReceiptProblem[] {
  const out: RawReceiptProblem[] = [];
  for (const d of billsDollars) {
    const billCents = d * 100;
    for (const pct of percents) {
      const tipCents = exactPercentCents(billCents, pct);
      if (tipCents === null || tipCents < 100 || tipCents % 50 !== 0) continue;
      out.push({
        mode: 'tip',
        billCents,
        percent: pct,
        splitWays: null,
        answerCents: tipCents,
        isCompound: false,
        signature: `tip:${billCents}:${pct}`,
      });
    }
  }
  return out;
}

function createSaleCandidates(billsDollars: readonly number[], percents: readonly number[]): RawReceiptProblem[] {
  const out: RawReceiptProblem[] = [];
  for (const d of billsDollars) {
    const billCents = d * 100;
    for (const pct of percents) {
      const discountCents = exactPercentCents(billCents, pct);
      if (discountCents === null || discountCents < 100) continue;
      const saleCents = billCents - discountCents;
      if (saleCents < 100 || saleCents % 50 !== 0) continue;
      out.push({
        mode: 'sale',
        billCents,
        percent: pct,
        splitWays: null,
        answerCents: saleCents,
        isCompound: false,
        signature: `sale:${billCents}:${pct}`,
      });
    }
  }
  return out;
}

function createSplitCandidates(
  billsDollars: readonly number[],
  waysList: readonly number[],
  requireHalfDollarOnly = false,
): RawReceiptProblem[] {
  const out: RawReceiptProblem[] = [];
  for (const d of billsDollars) {
    const billCents = d * 100;
    for (const ways of waysList) {
      const eachCents = exactSplitCents(billCents, ways);
      if (eachCents === null || eachCents < 200 || eachCents % 50 !== 0) continue;
      if (requireHalfDollarOnly && eachCents % 100 === 0) continue;
      out.push({
        mode: 'split',
        billCents,
        percent: null,
        splitWays: ways,
        answerCents: eachCents,
        isCompound: false,
        signature: `split:${billCents}:${ways}`,
      });
    }
  }
  return out;
}

function createTotalCandidates(
  billsDollars: readonly number[],
  percents: readonly number[],
): RawReceiptProblem[] {
  const out: RawReceiptProblem[] = [];
  for (const d of billsDollars) {
    const billCents = d * 100;
    for (const pct of percents) {
      const tipCents = exactPercentCents(billCents, pct);
      if (tipCents === null || tipCents < 100) continue;
      const totalCents = billCents + tipCents;
      if (totalCents % 50 !== 0) continue;
      out.push({
        mode: 'total',
        billCents,
        percent: pct,
        splitWays: null,
        answerCents: totalCents,
        isCompound: false,
        signature: `total:${billCents}:${pct}`,
      });
    }
  }
  return out;
}

function createCompoundTotalCandidates(
  billsDollars: readonly number[],
  percents: readonly number[],
  waysList: readonly number[],
): RawReceiptProblem[] {
  const out: RawReceiptProblem[] = [];
  for (const d of billsDollars) {
    const billCents = d * 100;
    for (const pct of percents) {
      const tipCents = exactPercentCents(billCents, pct);
      if (tipCents === null || tipCents < 100) continue;
      const totalCents = billCents + tipCents;
      for (const ways of waysList) {
        const eachCents = exactSplitCents(totalCents, ways);
        if (eachCents === null || eachCents < 500 || eachCents % 50 !== 0) continue;
        out.push({
          mode: 'total',
          billCents,
          percent: pct,
          splitWays: ways,
          answerCents: eachCents,
          isCompound: true,
          signature: `compound:${billCents}:${pct}:${ways}`,
        });
      }
    }
  }
  return out;
}

/**
 * Build the curated exact-cent problem pool for each discrete adaptive tier `0..6`.
 */
function buildTierProblemPool(tier: number): readonly RawReceiptProblem[] {
  switch (tier) {
    case 0:
      // 10%/20%/50% tips & 2-way splits
      return [
        ...createTipCandidates([20, 30, 40, 50, 60, 70, 80, 90, 100, 120], [10, 20, 50]),
        ...createSplitCandidates(
          [16, 18, 22, 24, 26, 28, 32, 34, 36, 38, 42, 44, 46, 48, 54, 56, 64, 68, 72, 84],
          [2],
        ),
      ];

    case 1:
      // 10%/15%/20%/25% tips & 2-4 way splits
      return [
        ...createTipCandidates([20, 40, 60, 80, 100, 120], [15, 25]),
        ...createTipCandidates([25, 35, 45, 55, 65, 75, 85, 95], [10, 20]),
        ...createTipCandidates([24, 28, 32, 36, 48, 64, 72], [25]),
        ...createSplitCandidates(
          [24, 27, 30, 36, 42, 45, 48, 54, 60, 66, 72, 75, 84, 90, 96],
          [2, 3, 4],
        ),
      ];

    case 2:
      // Tips + sale discounts + splits
      return [
        ...createTipCandidates([20, 40, 60, 80, 100, 120], [15, 20, 25]),
        ...createSaleCandidates([30, 40, 45, 50, 60, 65, 70, 75, 80, 85, 90, 100, 120], [10, 20, 25]),
        ...createSplitCandidates(
          [32, 36, 44, 48, 52, 56, 60, 64, 68, 72, 75, 80, 84, 90, 96, 100, 108, 120],
          [3, 4, 5],
        ),
      ];

    case 3:
      // 15%/25% on non-round bills ($30, $50, $70, $90, $110...) + challenging splits
      return [
        ...createTipCandidates([30, 50, 70, 90, 110, 130], [15]),
        ...createTipCandidates([22, 26, 30, 34, 38, 42, 46, 50, 54, 58, 62, 66, 70, 74, 78, 86, 90], [25]),
        ...createSaleCandidates([30, 50, 70, 90, 45, 55, 65, 75, 85, 95], [15, 20, 25]),
        ...createSplitCandidates([38, 42, 46, 50, 54, 58, 62, 66, 70, 74, 78, 86, 90, 94], [4]),
        ...createSplitCandidates([45, 51, 57, 63, 69, 75, 81, 87, 93, 96, 108, 114], [6]),
      ];

    case 4:
      // Total with tip + sale prices
      return [
        ...createTotalCandidates([30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 140], [15, 20]),
        ...createTotalCandidates([24, 32, 36, 44, 48, 52, 56, 64, 68, 72, 84, 96], [25]),
        ...createSaleCandidates([35, 45, 55, 65, 75, 85, 95, 110, 120, 130, 140], [15, 20, 25, 30]),
      ];

    case 5:
      // Compound: bill + tip split by N (15%/20% on $60..$180)
      return [
        ...createCompoundTotalCandidates(
          [60, 70, 75, 80, 90, 100, 110, 120, 125, 140, 150, 160, 180],
          [20],
          [2, 3, 4, 5, 6],
        ),
        ...createCompoundTotalCandidates(
          [60, 80, 100, 120, 140, 160, 180],
          [15],
          [2, 3, 4, 5, 6],
        ),
      ];

    case 6:
    default:
      // Tight distractors + compound totals & non-round totals/sales
      return [
        ...createCompoundTotalCandidates(
          [60, 70, 75, 80, 90, 100, 110, 120, 125, 140, 150, 160, 180],
          [15, 20],
          [3, 4, 5, 6],
        ),
        ...createCompoundTotalCandidates([64, 80, 96, 120, 144, 160], [25], [3, 4, 5, 6]),
        ...createTotalCandidates([50, 70, 90, 110, 130, 150], [15]),
        ...createSaleCandidates([50, 70, 85, 90, 110, 130], [15, 25, 30]),
      ];
  }
}

function buildDistractorCents(
  rng: Rng,
  problem: RawReceiptProblem,
  tightDistractors: boolean,
): readonly number[] {
  const answer = problem.answerCents;
  const hasHalfDollar = answer % 100 !== 0;
  const candidates: number[] = [];

  const addCandidate = (value: number) => {
    const clean = Math.trunc(value);
    if (clean < 50 || clean === answer || clean % 50 !== 0) return;
    if (!candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  if (tightDistractors) {
    // Tier 6 / Expert: tight cluster around the exact answer (±$0.50, ±$1, ±$2, ±$1.50)
    const tightDeltas = hasHalfDollar
      ? [-50, 50, -100, 100, -150, 150, -200, 200]
      : [-100, 100, -200, 200, -50, 50, -150, 150, 300, -300];
    for (const delta of tightDeltas) {
      addCandidate(answer + delta);
    }
  } else {
    // Domain-plausible calculation errors first (wrong tip %, wrong split count, off-by-$1/$2)
    if (problem.mode === 'tip' && problem.percent !== null) {
      const altPercents = [
        problem.percent - 5,
        problem.percent + 5,
        problem.percent - 10,
        problem.percent + 10,
      ];
      for (const altPct of altPercents) {
        if (altPct <= 0) continue;
        const alt = exactPercentCents(problem.billCents, altPct);
        if (alt !== null && alt % 50 === 0) addCandidate(alt);
      }
    } else if (problem.mode === 'sale' && problem.percent !== null) {
      const altPercents = [
        problem.percent - 5,
        problem.percent + 5,
        problem.percent - 10,
        problem.percent + 10,
      ];
      for (const altPct of altPercents) {
        if (altPct <= 0 || altPct >= 90) continue;
        const disc = exactPercentCents(problem.billCents, altPct);
        if (disc !== null && (problem.billCents - disc) % 50 === 0) {
          addCandidate(problem.billCents - disc);
        }
      }
    } else if (problem.mode === 'total' && problem.percent !== null) {
      const altPercents = [problem.percent - 5, problem.percent + 5, problem.percent + 10];
      for (const altPct of altPercents) {
        if (altPct <= 0) continue;
        const altTip = exactPercentCents(problem.billCents, altPct);
        if (altTip === null) continue;
        const altTotal = problem.billCents + altTip;
        if (problem.splitWays !== null) {
          const altEach = exactSplitCents(altTotal, problem.splitWays);
          if (altEach !== null && altEach % 50 === 0) addCandidate(altEach);
        } else if (altTotal % 50 === 0) {
          addCandidate(altTotal);
        }
      }
      if (problem.splitWays !== null) {
        const noTipSplit = exactSplitCents(problem.billCents, problem.splitWays);
        if (noTipSplit !== null && noTipSplit % 50 === 0) addCandidate(noTipSplit);
      }
    } else if (problem.mode === 'split' && problem.splitWays !== null) {
      for (const deltaWays of [-1, 1]) {
        const altWays = problem.splitWays + deltaWays;
        if (altWays >= 2) {
          const alt = exactSplitCents(problem.billCents, altWays);
          if (alt !== null && alt % 50 === 0) addCandidate(alt);
        }
      }
    }

    // Add balanced nearby offsets matching .50 parity when answer ends in .50
    const nearbyDeltas = hasHalfDollar
      ? [-100, 100, -50, 50, -200, 200, -150, 150, 300, -300]
      : [-200, 200, -100, 100, -300, 300, -400, 400, 500, -500];
    for (const delta of nearbyDeltas) {
      addCandidate(answer + delta);
    }
  }

  // Prefer matching .50 parity for at least two distractors when answer ends in .50 so it doesn't stand out.
  const sameParity = candidates.filter((c) => (c % 100 !== 0) === hasHalfDollar);
  const diffParity = candidates.filter((c) => (c % 100 !== 0) !== hasHalfDollar);

  const shuffleInPlace = (arr: number[]) => {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = rng.nextIntRange(0, i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  };

  // Keep closer candidates near the front for tight distractors, otherwise shuffle within buckets.
  if (!tightDistractors) {
    shuffleInPlace(sameParity);
    shuffleInPlace(diffParity);
  } else {
    // Slight deterministic jitter among the closest tight candidates.
    const topTight = candidates.slice(0, Math.min(6, candidates.length));
    shuffleInPlace(topTight);
    const chosen = topTight.slice(0, 3);
    let step = 50;
    while (chosen.length < 3) {
      const fallback = answer + step;
      if (!chosen.includes(fallback) && fallback !== answer) {
        chosen.push(fallback);
      }
      step += 50;
    }
    return chosen;
  }

  const picked: number[] = [];
  for (const val of sameParity) {
    if (picked.length >= 2) break;
    picked.push(val);
  }
  const remainder = [...sameParity.slice(picked.length), ...diffParity];
  for (const val of remainder) {
    if (picked.length >= 3) break;
    if (!picked.includes(val)) picked.push(val);
  }

  let fallbackOffset = 100;
  while (picked.length < 3) {
    const candidate = answer + fallbackOffset;
    if (!picked.includes(candidate) && candidate !== answer) {
      picked.push(candidate);
    }
    fallbackOffset += 100;
  }

  return picked;
}

function materializeRound(
  rng: Rng,
  index: number,
  problem: RawReceiptProblem,
  timeLimitMs: number,
  tightDistractors: boolean,
): SplitTipRound {
  const billDisplay = formatCents(problem.billCents);
  const cafeItem = CAFE_ITEMS[rng.nextIntRange(0, CAFE_ITEMS.length)];

  let prompt = '';
  let targetLabel = '';
  let lines: ReceiptLineItem[] = [];
  let shortcut = '';

  switch (problem.mode) {
    case 'tip': {
      const pct = problem.percent ?? 15;
      prompt = `${pct}% tip on ${billDisplay}`;
      targetLabel = 'Tip Amount';
      lines = [
        { label: 'Subtotal', value: billDisplay },
        { label: 'Tip Rate', value: `${pct}%`, emphasis: 'accent' },
      ];
      shortcut = buildTipShortcut(problem.billCents, pct, problem.answerCents);
      break;
    }
    case 'sale': {
      const pct = problem.percent ?? 20;
      prompt = `${pct}% off ${billDisplay}`;
      targetLabel = 'Sale Price';
      lines = [
        { label: 'Menu Price', value: billDisplay },
        { label: 'Discount', value: `-${pct}%`, emphasis: 'accent' },
      ];
      shortcut = buildSaleShortcut(problem.billCents, pct, problem.answerCents);
      break;
    }
    case 'split': {
      const ways = problem.splitWays ?? 2;
      prompt = `Split ${billDisplay} among ${ways}`;
      targetLabel = 'Each Pays';
      lines = [
        { label: 'Table Bill', value: billDisplay },
        { label: 'Diners', value: `${ways} ways`, emphasis: 'accent' },
      ];
      shortcut = buildSplitShortcut(problem.billCents, ways, problem.answerCents);
      break;
    }
    case 'total': {
      const pct = problem.percent ?? 15;
      if (problem.splitWays !== null) {
        prompt = `${billDisplay} + ${pct}% tip, split ${problem.splitWays} ways`;
        targetLabel = 'Each Pays';
        lines = [
          { label: 'Subtotal', value: billDisplay },
          { label: 'Add Tip', value: `+${pct}%`, emphasis: 'accent' },
          { label: 'Split', value: `${problem.splitWays} ways` },
        ];
      } else {
        prompt = `${billDisplay} bill + ${pct}% tip`;
        targetLabel = 'Total Due';
        lines = [
          { label: 'Subtotal', value: billDisplay },
          { label: 'Add Tip', value: `+${pct}%`, emphasis: 'accent' },
        ];
      }
      shortcut = buildTotalShortcut(
        problem.billCents,
        pct,
        problem.splitWays,
        problem.answerCents,
      );
      break;
    }
    default:
      assertExhaustive(problem.mode, `${GAME_ID}:materializeRound`);
  }

  const distractorCents = buildDistractorCents(rng, problem, tightDistractors);
  const allCents = [problem.answerCents, ...distractorCents];
  // Shuffle all 4 options deterministically via Fisher-Yates.
  for (let i = allCents.length - 1; i > 0; i -= 1) {
    const j = rng.nextIntRange(0, i + 1);
    const tmp = allCents[i];
    allCents[i] = allCents[j];
    allCents[j] = tmp;
  }

  const options: MoneyOption[] = allCents.map((amountCents) => ({
    amountCents,
    display: formatCents(amountCents),
  }));
  const correctIndex = options.findIndex((o) => o.amountCents === problem.answerCents);

  return {
    index,
    mode: problem.mode,
    modeBadge: modeBadgeFor(problem.mode),
    cafeItem,
    prompt,
    targetLabel,
    lines,
    billCents: problem.billCents,
    percent: problem.percent,
    splitWays: problem.splitWays,
    answerCents: problem.answerCents,
    options,
    correctIndex,
    shortcut,
    timeLimitMs,
    isCompound: problem.isCompound,
    tightDistractors,
  };
}

function pickFromTierPool(
  rng: Rng,
  tier: number,
  preferredMode: ReceiptMode | null,
  usedSignatures: ReadonlySet<string>,
): RawReceiptProblem {
  const pool = buildTierProblemPool(tier);
  const modeFiltered =
    preferredMode !== null ? pool.filter((p) => p.mode === preferredMode) : pool;
  const scoped = modeFiltered.length > 0 ? modeFiltered : pool;
  const fresh = scoped.filter((p) => !usedSignatures.has(p.signature));
  const source = fresh.length > 0 ? fresh : scoped;
  return rng.pick(source);
}

/**
 * Generate a single deterministic adaptive round at the live staircase level `0..6`.
 */
export function generateAdaptiveSplitTipRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly SplitTipRound[],
): SplitTipRound {
  const stepCfg = getSplitTipAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const usedSignatures = new Set(
    previousRounds.map(
      (r) =>
        `${r.isCompound ? 'compound' : r.mode}:${r.billCents}:${r.percent ?? r.splitWays ?? 0}${r.isCompound && r.splitWays !== null ? `:${r.splitWays}` : ''}`,
    ),
  );

  // Rotate modes gently so players get lively variety within the active tier's modes.
  const prevMode = previousRounds[previousRounds.length - 1]?.mode ?? null;
  const preferredModes =
    stepCfg.modes.length > 1
      ? stepCfg.modes.filter((m) => m !== prevMode)
      : stepCfg.modes;
  const preferredMode = rng.pick(preferredModes);

  const problem = pickFromTierPool(rng, stepCfg.level, preferredMode, usedSignatures);
  return materializeRound(
    rng,
    roundIndex,
    problem,
    stepCfg.roundTimeMs,
    stepCfg.tightDistractors,
  );
}

function tierSequenceForFixedDifficulty(level: DifficultyLevel, count: number): readonly number[] {
  const tiers: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const progress = count > 1 ? i / (count - 1) : 0;
    switch (level) {
      case 'easy':
        tiers.push(progress < 0.6 ? 0 : 1);
        break;
      case 'normal':
        tiers.push(progress < 0.25 ? 1 : progress < 0.85 ? 2 : 3);
        break;
      case 'hard':
        tiers.push(progress < 0.5 ? 3 : 4);
        break;
      case 'expert':
        tiers.push(progress < 0.4 ? 5 : 6);
        break;
      case 'adaptive':
        tiers.push(SPLIT_TIP_ADAPTIVE_START_LEVEL);
        break;
    }
  }
  return tiers;
}

/**
 * Deterministic seeded generator for a full session of Split & Tip rounds.
 */
export function generateSplitTipSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly SplitTipRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const tierPlan = tierSequenceForFixedDifficulty(level, config.rounds);
  const rounds: SplitTipRound[] = [];
  const usedSignatures = new Set<string>();

  for (let i = 0; i < config.rounds; i += 1) {
    const tier = tierPlan[i];
    const tierCfg = getSplitTipAdaptiveLevel(tier);
    const prevMode = rounds[rounds.length - 1]?.mode ?? null;
    const modePool =
      tierCfg.modes.length > 1
        ? tierCfg.modes.filter((m) => m !== prevMode)
        : tierCfg.modes;
    const preferredMode = rng.pick(modePool);

    const problem = pickFromTierPool(rng, tier, preferredMode, usedSignatures);
    usedSignatures.add(problem.signature);

    const tight = config.tightDistractors || tierCfg.tightDistractors;
    rounds.push(materializeRound(rng, i, problem, config.roundTimeMs, tight));
  }

  return { config, rounds };
}

export function createEmptyStats(): SplitTipSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    compoundCorrect: 0,
    compoundTotal: 0,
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
  round: SplitTipRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const compoundBonus = round.isCompound ? 35 : round.mode === 'total' ? 20 : 0;
  const tightBonus = round.tightDistractors ? 25 : 0;
  return base + speedBonus + streakBonus + compoundBonus + tightBonus;
}

export interface SplitTipSessionSummary {
  readonly accuracy: number;
  readonly compoundAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: SplitTipSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): SplitTipSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const compoundAccuracy =
    stats.compoundTotal > 0 ? stats.compoundCorrect / stats.compoundTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      compoundAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 1100) / Math.max(1500, config.roundTimeMs - 1100));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.74 + speedScore * 0.16 + streakScore * 0.1);

  return {
    accuracy,
    compoundAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialSplitTipState(): SplitTipState {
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
    staircase: createSplitTipStaircase(SPLIT_TIP_ADAPTIVE_START_LEVEL),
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
  stats: SplitTipSessionStats,
  round: SplitTipRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): SplitTipSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    compoundCorrect: stats.compoundCorrect + (round.isCompound && correct ? 1 : 0),
    compoundTotal: stats.compoundTotal + (round.isCompound ? 1 : 0),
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
  const stepCfg = getSplitTipAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    modes: stepCfg.modes,
    tightDistractors: stepCfg.tightDistractors,
    challengeRating: computeSplitTipAdaptiveChallengeRating(nextLevel, history),
  };
}

export function splitTipReducer(
  state: SplitTipState,
  action: SplitTipAction,
): SplitTipState {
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
      const startStaircase = createSplitTipStaircase(SPLIT_TIP_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly SplitTipRound[];

      if (isAdaptive) {
        const startStep = getSplitTipAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          modes: startStep.modes,
          tightDistractors: startStep.tightDistractors,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveSplitTipRound(action.seed, 0, startStaircase.level, [])];
      } else {
        const generated = generateSplitTipSession(action.seed, state.difficulty);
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
          ? stepSplitTipAdaptiveStaircase(state.staircase, isCorrect)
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
          answerDisplay: formatCents(round.answerCents),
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
          ? stepSplitTipAdaptiveStaircase(state.staircase, false)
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
          answerDisplay: formatCents(round.answerCents),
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
        const nextAdaptiveRound = generateAdaptiveSplitTipRound(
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
      const compoundTotal = Math.max(1, Math.floor(total * 0.25));
      const syntheticStats: SplitTipSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        compoundCorrect: isWin ? compoundTotal : 0,
        compoundTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1420, 1650, 1580] : [5200, 6100],
      };

      const forcedLevel = isWin ? SPLIT_TIP_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStepCfg = getSplitTipAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStepCfg.roundTimeMs,
              modes: forcedStepCfg.modes,
              tightDistractors: forcedStepCfg.tightDistractors,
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
            ? createSplitTipStaircase(forcedLevel)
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
      return assertExhaustive(action, `${GAME_ID}:splitTipReducer`);
  }
}
