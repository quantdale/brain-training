/**
 * Deal Hunter — pure deterministic game engine, generator, and scoring.
 *
 * All prices are computed in exact integer cents so mental-math comparisons
 * never suffer from floating-point rounding drift. Every generated round
 * guarantees a strict winner separated by at least 50 cents ($0.50).
 */
import { createRng, type DifficultyLevel, type Rng } from '@/sdk';
import { challengeRatingForDifficulty } from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-deal-hunter';
export { SCORING_VERSION } from './versions';

/** Minimum strict price separation between the two deals (50 cents = $0.50). */
export const MIN_SPREAD_CENTS = 50;

/** Milliseconds the revealed prices + winner stamp remain visible before advancing. */
export const REVEAL_DURATION_MS = 750;
/** Extended miss reveal hold so players can read the mental-math breakdown. */
export const MISS_REVEAL_DURATION_MS = 1400;
export const TIMEOUT_REVEAL_MS = 1400;

export type DealVariety = 'discount-showdown' | 'bundle-vs-single' | 'cash-vs-percent';
export type DealSide = 'left' | 'right';
export type BadgeTone = 'cobalt' | 'amber' | 'mint' | 'violet' | 'coral';

export interface DealTag {
  /** Primary display headline on the price tag (e.g. "$80", "3 for $15", "$4.50"). */
  readonly headline: string;
  /** Optional subtle secondary context beneath the headline (e.g. "each", "regular"). */
  readonly subline?: string;
  /** Vibrant merchant ribbon badge (e.g. "25% OFF", "3-PACK", "$15 OFF", "+10% TIP"). */
  readonly badge: string;
  /** Jewel-gouache ribbon color tone. */
  readonly badgeTone: BadgeTone;
  /** Exact comparable value in cents (final total price, or per-item price for bundles). */
  readonly effectiveCents: number;
  /** Human-readable revealed price (e.g. "$60.00" or "$4.50/ea"). */
  readonly revealLabel: string;
  /** Short mental-math breakdown shown in accessibility / diagnostics. */
  readonly breakdown: string;
}

export interface DealRound {
  readonly roundIndex: number;
  readonly variety: DealVariety;
  /** Concise prompt telling the player what metric to minimize. */
  readonly prompt: string;
  /** Short category pill label. */
  readonly varietyLabel: string;
  /** Whether comparisons are per-item ("/ea") or total price (""). */
  readonly unitSuffix: '' | '/ea';
  readonly left: DealTag;
  readonly right: DealTag;
  readonly winner: DealSide;
  /** Positive savings in cents (`Math.abs(left - right)`), always >= 50. */
  readonly savingsCents: number;
  /** Formatted savings callout (e.g. "$2.50" or "$0.50/ea"). */
  readonly savingsLabel: string;
  /** Round time limit in ms. */
  readonly budgetMs: number;
  /** Effective tier used to generate this round (tracks adaptive scaling). */
  readonly tier: Exclude<DifficultyLevel, 'adaptive'>;
  /** Stable signature used to prevent consecutive duplicate matchups. */
  readonly signature: string;
}

export interface DealDifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly budgetMs: number;
  readonly minSpreadCents: number;
  readonly maxSpreadCents: number;
  readonly allowBundles: boolean;
  readonly allowTipAndFlat: boolean;
  readonly allowStackedDiscounts: boolean;
}

export const DEAL_DIFFICULTY_CONFIGS: Readonly<Record<DifficultyLevel, DealDifficultyConfig>> = {
  easy: {
    level: 'easy',
    rounds: 10,
    budgetMs: 14000,
    minSpreadCents: 200,
    maxSpreadCents: 1600,
    allowBundles: true,
    allowTipAndFlat: false,
    allowStackedDiscounts: false,
  },
  normal: {
    level: 'normal',
    rounds: 12,
    budgetMs: 11000,
    minSpreadCents: 100,
    maxSpreadCents: 800,
    allowBundles: true,
    allowTipAndFlat: false,
    allowStackedDiscounts: false,
  },
  hard: {
    level: 'hard',
    rounds: 14,
    budgetMs: 9000,
    minSpreadCents: 50,
    maxSpreadCents: 450,
    allowBundles: true,
    allowTipAndFlat: true,
    allowStackedDiscounts: false,
  },
  expert: {
    level: 'expert',
    rounds: 16,
    budgetMs: 7500,
    minSpreadCents: 50,
    maxSpreadCents: 250,
    allowBundles: true,
    allowTipAndFlat: true,
    allowStackedDiscounts: true,
  },
  adaptive: {
    level: 'adaptive',
    rounds: 12,
    budgetMs: 11000,
    minSpreadCents: 100,
    maxSpreadCents: 800,
    allowBundles: true,
    allowTipAndFlat: true,
    allowStackedDiscounts: true,
  },
};

export const ADAPTIVE_TIERS: readonly Exclude<DifficultyLevel, 'adaptive'>[] = [
  'easy',
  'normal',
  'hard',
  'expert',
];

export function getDifficultyConfig(level: DifficultyLevel): DealDifficultyConfig {
  return DEAL_DIFFICULTY_CONFIGS[level] ?? DEAL_DIFFICULTY_CONFIGS.normal;
}

export function difficultyParamsRecord(
  level: DifficultyLevel,
): Record<string, number | string | boolean> {
  const cfg = getDifficultyConfig(level);
  return {
    rounds: cfg.rounds,
    budgetMs: cfg.budgetMs,
    minSpreadCents: cfg.minSpreadCents,
    maxSpreadCents: cfg.maxSpreadCents,
    allowStackedDiscounts: cfg.allowStackedDiscounts,
    allowTipAndFlat: cfg.allowTipAndFlat,
  };
}

/** Format integer cents as currency: `6000` -> `"$60.00"`, `450` -> `"$4.50"`. */
export function formatCentsExact(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}$${dollars}.${rem < 10 ? `0${rem}` : String(rem)}`;
}

/** Format integer cents concisely for tags: `6000` -> `"$60"`, `450` -> `"$4.50"`. */
export function formatCentsCompact(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  if (rem === 0) return `$${dollars}`;
  return `$${dollars}.${rem < 10 ? `0${rem}` : String(rem)}`;
}

// ---------------------------------------------------------------------------
// Deterministic Deal Generators (all integer cents, guaranteed >= 50¢ spread)
// ---------------------------------------------------------------------------

const EASY_PRICES = [20, 30, 40, 50, 60, 80, 100, 120] as const;
const NORMAL_PRICES = [20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140] as const;
const HARD_PRICES = [30, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 100, 110, 120] as const;

const EASY_PCTS = [10, 20, 25, 50] as const;
const NORMAL_PCTS = [10, 15, 20, 25, 30, 40, 50] as const;
const HARD_PCTS = [10, 15, 20, 25, 30, 35, 40, 45, 50] as const;

interface StackedSpec {
  readonly base: number;
  readonly firstPct: number;
  readonly secondPct: number;
  readonly finalCents: number;
}

const STACKED_SPECS: readonly StackedSpec[] = [
  { base: 100, firstPct: 20, secondPct: 10, finalCents: 7200 },
  { base: 100, firstPct: 25, secondPct: 20, finalCents: 6000 },
  { base: 100, firstPct: 30, secondPct: 10, finalCents: 6300 },
  { base: 100, firstPct: 40, secondPct: 10, finalCents: 5400 },
  { base: 100, firstPct: 50, secondPct: 10, finalCents: 4500 },
  { base: 80, firstPct: 25, secondPct: 20, finalCents: 4800 },
  { base: 80, firstPct: 20, secondPct: 25, finalCents: 4800 },
  { base: 80, firstPct: 50, secondPct: 10, finalCents: 3600 },
  { base: 60, firstPct: 25, secondPct: 20, finalCents: 3600 },
  { base: 50, firstPct: 20, secondPct: 10, finalCents: 3600 },
  { base: 120, firstPct: 25, secondPct: 20, finalCents: 7200 },
  { base: 200, firstPct: 20, secondPct: 10, finalCents: 14400 },
];

function computeDiscountCents(baseDollars: number, pct: number): number {
  return baseDollars * (100 - pct);
}

function isCleanCents(cents: number, stepCents: 25 | 50): boolean {
  return cents > 0 && cents % stepCents === 0;
}

interface RawPair {
  readonly variety: DealVariety;
  readonly prompt: string;
  readonly varietyLabel: string;
  readonly unitSuffix: '' | '/ea';
  readonly a: DealTag;
  readonly b: DealTag;
}

function tryBuildDiscountShowdown(
  rng: Rng,
  tier: Exclude<DifficultyLevel, 'adaptive'>,
): RawPair | null {
  const cfg = DEAL_DIFFICULTY_CONFIGS[tier];
  const prices = tier === 'easy' ? EASY_PRICES : tier === 'normal' ? NORMAL_PRICES : HARD_PRICES;
  const pcts = tier === 'easy' ? EASY_PCTS : tier === 'normal' ? NORMAL_PCTS : HARD_PCTS;
  const stepCents: 25 | 50 = tier === 'easy' || tier === 'normal' ? 50 : 25;

  // On expert, include ~35% stacked-discount showdowns (e.g. 20% + 10% OFF vs 30% OFF).
  if (cfg.allowStackedDiscounts && rng.next() < 0.35) {
    const spec = rng.pick(STACKED_SPECS);
    const stackedTag: DealTag = {
      headline: `$${spec.base}`,
      subline: 'stacked deal',
      badge: `${spec.firstPct}% + ${spec.secondPct}% OFF`,
      badgeTone: 'violet',
      effectiveCents: spec.finalCents,
      revealLabel: formatCentsExact(spec.finalCents),
      breakdown: `$${spec.base} − ${spec.firstPct}% − ${spec.secondPct}% = ${formatCentsExact(spec.finalCents)}`,
    };

    // Build a compelling rival single-discount tag within the spread window.
    for (let attempt = 0; attempt < 28; attempt += 1) {
      const rivalBase =
        attempt < 6 ? spec.base : rng.pick(HARD_PRICES);
      const rivalPct =
        attempt < 4 ? spec.firstPct + spec.secondPct : rng.pick(HARD_PCTS);
      if (rivalPct >= 80 || rivalPct <= 0) continue;
      const rivalCents = computeDiscountCents(rivalBase, rivalPct);
      if (!isCleanCents(rivalCents, 25)) continue;
      const diff = Math.abs(stackedTag.effectiveCents - rivalCents);
      if (diff >= cfg.minSpreadCents && diff <= cfg.maxSpreadCents) {
        const rivalTag: DealTag = {
          headline: `$${rivalBase}`,
          subline: 'list price',
          badge: `${rivalPct}% OFF`,
          badgeTone: 'cobalt',
          effectiveCents: rivalCents,
          revealLabel: formatCentsExact(rivalCents),
          breakdown: `$${rivalBase} − ${rivalPct}% = ${formatCentsExact(rivalCents)}`,
        };
        return {
          variety: 'discount-showdown',
          prompt: 'Pick the lower final price',
          varietyLabel: 'STACKED DEAL',
          unitSuffix: '',
          a: stackedTag,
          b: rivalTag,
        };
      }
    }
  }

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const baseA = rng.pick(prices);
    const pctA = rng.pick(pcts);
    const baseB = rng.pick(prices);
    const pctB = rng.pick(pcts);

    // Avoid trivial same-price same-discount or strictly-dominated obvious pairs on normal+.
    if (baseA === baseB && pctA === pctB) continue;
    if (tier !== 'easy' && ((baseA < baseB && pctA > pctB) || (baseB < baseA && pctB > pctA))) {
      continue;
    }

    const finalA = computeDiscountCents(baseA, pctA);
    const finalB = computeDiscountCents(baseB, pctB);
    if (!isCleanCents(finalA, stepCents) || !isCleanCents(finalB, stepCents)) continue;

    const diff = Math.abs(finalA - finalB);
    if (diff < Math.max(MIN_SPREAD_CENTS, cfg.minSpreadCents) || diff > cfg.maxSpreadCents) {
      continue;
    }

    return {
      variety: 'discount-showdown',
      prompt: 'Pick the lower final price',
      varietyLabel: 'DISCOUNT SHOWDOWN',
      unitSuffix: '',
      a: {
        headline: `$${baseA}`,
        subline: 'list price',
        badge: `${pctA}% OFF`,
        badgeTone: 'cobalt',
        effectiveCents: finalA,
        revealLabel: formatCentsExact(finalA),
        breakdown: `$${baseA} − ${pctA}% = ${formatCentsExact(finalA)}`,
      },
      b: {
        headline: `$${baseB}`,
        subline: 'list price',
        badge: `${pctB}% OFF`,
        badgeTone: 'amber',
        effectiveCents: finalB,
        revealLabel: formatCentsExact(finalB),
        breakdown: `$${baseB} − ${pctB}% = ${formatCentsExact(finalB)}`,
      },
    };
  }

  return null;
}

function tryBuildBundleVsSingle(
  rng: Rng,
  tier: Exclude<DifficultyLevel, 'adaptive'>,
): RawPair | null {
  const unitStep = tier === 'easy' || tier === 'normal' ? 50 : 25;
  const qtys =
    tier === 'easy'
      ? ([2, 3, 4, 5] as const)
      : tier === 'normal'
        ? ([3, 4, 5, 6] as const)
        : ([3, 4, 5, 6, 8] as const);

  const minUnitDiff = tier === 'easy' ? 100 : 50;
  const maxUnitDiff = tier === 'easy' ? 300 : tier === 'normal' ? 200 : tier === 'hard' ? 125 : 100;
  const vsBundle = tier !== 'easy' && rng.next() < 0.4;

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const qtyA = rng.pick(qtys);
    const minUnitUnits = tier === 'easy' ? 4 : 6; // * unitStep => $2.00+ or $1.50+
    const maxUnitUnits = tier === 'easy' ? 18 : 32;
    const unitA = rng.nextIntRange(minUnitUnits, maxUnitUnits) * unitStep;
    const totalA = qtyA * unitA;

    // Keep bundle shelf price realistic: whole dollars on easy/normal, .00 or .50 on hard/expert.
    if (tier === 'easy' || tier === 'normal') {
      if (totalA % 100 !== 0) continue;
    } else if (totalA % 50 !== 0) {
      continue;
    }

    const deltaSteps = rng.nextIntRange(
      Math.max(1, Math.ceil(minUnitDiff / unitStep)),
      Math.max(2, Math.floor(maxUnitDiff / unitStep) + 1),
    );
    const sign = rng.next() < 0.5 ? 1 : -1;
    const unitB = unitA + sign * deltaSteps * unitStep;
    if (unitB < 100 || unitB > 1500) continue;

    const diff = Math.abs(unitA - unitB);
    if (diff < MIN_SPREAD_CENTS) continue;

    const tagA: DealTag = {
      headline: `${qtyA} for ${formatCentsCompact(totalA)}`,
      subline: 'bundle pack',
      badge: `${qtyA}-PACK`,
      badgeTone: 'violet',
      effectiveCents: unitA,
      revealLabel: `${formatCentsExact(unitA)}/ea`,
      breakdown: `${formatCentsCompact(totalA)} ÷ ${qtyA} = ${formatCentsExact(unitA)}/ea`,
    };

    if (vsBundle) {
      const otherQtys = qtys.filter((q) => q !== qtyA);
      const qtyB = rng.pick(otherQtys);
      const totalB = qtyB * unitB;
      if (tier === 'normal' && totalB % 100 !== 0) continue;
      if (totalB % 50 !== 0) continue;
      if (totalA === totalB) continue;

      const tagB: DealTag = {
        headline: `${qtyB} for ${formatCentsCompact(totalB)}`,
        subline: 'bundle pack',
        badge: `${qtyB}-PACK`,
        badgeTone: 'amber',
        effectiveCents: unitB,
        revealLabel: `${formatCentsExact(unitB)}/ea`,
        breakdown: `${formatCentsCompact(totalB)} ÷ ${qtyB} = ${formatCentsExact(unitB)}/ea`,
      };

      return {
        variety: 'bundle-vs-single',
        prompt: 'Pick the lower price per item',
        varietyLabel: 'BUNDLE SHOWDOWN',
        unitSuffix: '/ea',
        a: tagA,
        b: tagB,
      };
    }

    const tagB: DealTag = {
      headline: formatCentsExact(unitB),
      subline: 'per item',
      badge: 'SINGLE ITEM',
      badgeTone: 'cobalt',
      effectiveCents: unitB,
      revealLabel: `${formatCentsExact(unitB)}/ea`,
      breakdown: `${formatCentsExact(unitB)} each`,
    };

    return {
      variety: 'bundle-vs-single',
      prompt: 'Pick the lower price per item',
      varietyLabel: 'BUNDLE VS SINGLE',
      unitSuffix: '/ea',
      a: tagA,
      b: tagB,
    };
  }

  return null;
}

function tryBuildCashVsPercent(
  rng: Rng,
  tier: Exclude<DifficultyLevel, 'adaptive'>,
): RawPair | null {
  const cfg = DEAL_DIFFICULTY_CONFIGS[tier];
  const prices = tier === 'easy' ? EASY_PRICES : tier === 'normal' ? NORMAL_PRICES : HARD_PRICES;
  const pcts = tier === 'easy' ? EASY_PCTS : tier === 'normal' ? NORMAL_PCTS : HARD_PCTS;
  const stepCents: 25 | 50 = tier === 'easy' || tier === 'normal' ? 50 : 25;

  // On hard/expert, include ~45% "+Tip / +Tax vs Flat Price" matchups!
  if (cfg.allowTipAndFlat && rng.next() < 0.45) {
    const tipPcts = [10, 15, 20, 25] as const;
    for (let attempt = 0; attempt < 36; attempt += 1) {
      const base = rng.pick(HARD_PRICES);
      const pct = rng.pick(tipPcts);
      const totalCents = base * (100 + pct);
      if (!isCleanCents(totalCents, 25)) continue;

      const labelKind = rng.next() < 0.6 ? 'TIP' : 'TAX';
      const spreadSteps = rng.nextIntRange(
        Math.max(2, Math.ceil(cfg.minSpreadCents / 25)),
        Math.max(3, Math.floor(cfg.maxSpreadCents / 25) + 1),
      );
      const sign = rng.next() < 0.5 ? 1 : -1;
      const flatCents = totalCents + sign * spreadSteps * 25;
      // Keep flat price clean (.00 or .50).
      if (flatCents <= base * 100 || flatCents % 50 !== 0) continue;

      const diff = Math.abs(totalCents - flatCents);
      if (diff < MIN_SPREAD_CENTS || diff > cfg.maxSpreadCents) continue;

      return {
        variety: 'cash-vs-percent',
        prompt: 'Pick the lower total bill',
        varietyLabel: `${labelKind} VS FLAT`,
        unitSuffix: '',
        a: {
          headline: `$${base}`,
          subline: 'subtotal',
          badge: `+${pct}% ${labelKind}`,
          badgeTone: 'coral',
          effectiveCents: totalCents,
          revealLabel: formatCentsExact(totalCents),
          breakdown: `$${base} + ${pct}% = ${formatCentsExact(totalCents)}`,
        },
        b: {
          headline: formatCentsCompact(flatCents),
          subline: 'all included',
          badge: 'FLAT PRICE',
          badgeTone: 'mint',
          effectiveCents: flatCents,
          revealLabel: formatCentsExact(flatCents),
          breakdown: `${formatCentsExact(flatCents)} flat`,
        },
      };
    }
  }

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const base = rng.pick(prices);
    const pct = rng.pick(pcts);
    const pctFinal = computeDiscountCents(base, pct);
    if (!isCleanCents(pctFinal, stepCents)) continue;

    // Vary base slightly on hard/expert (~35% of the time) or keep same base for crisp mental math.
    const sameBase = tier === 'easy' || rng.next() < 0.65;
    const cashBase = sameBase ? base : rng.pick(prices);
    const pctDiscountDollars = (base * pct) / 100;

    // Pick a cash-off amount near the equivalent discount so the comparison is genuinely engaging.
    const minCash = Math.max(5, Math.floor(pctDiscountDollars - 12));
    const maxCash = Math.min(cashBase - 5, Math.ceil(pctDiscountDollars + 12));
    if (maxCash <= minCash) continue;

    const cashOff = rng.nextIntRange(minCash, maxCash + 1);
    const cashFinal = (cashBase - cashOff) * 100;
    if (cashFinal <= 0) continue;

    const diff = Math.abs(cashFinal - pctFinal);
    if (diff < Math.max(MIN_SPREAD_CENTS, cfg.minSpreadCents) || diff > cfg.maxSpreadCents) {
      continue;
    }

    return {
      variety: 'cash-vs-percent',
      prompt: 'Pick the lower final price',
      varietyLabel: 'COUPON VS PERCENT',
      unitSuffix: '',
      a: {
        headline: `$${cashBase}`,
        subline: 'list price',
        badge: `$${cashOff} OFF`,
        badgeTone: 'mint',
        effectiveCents: cashFinal,
        revealLabel: formatCentsExact(cashFinal),
        breakdown: `$${cashBase} − $${cashOff} = ${formatCentsExact(cashFinal)}`,
      },
      b: {
        headline: `$${base}`,
        subline: 'list price',
        badge: `${pct}% OFF`,
        badgeTone: 'amber',
        effectiveCents: pctFinal,
        revealLabel: formatCentsExact(pctFinal),
        breakdown: `$${base} − ${pct}% = ${formatCentsExact(pctFinal)}`,
      },
    };
  }

  return null;
}

/** Deterministic guaranteed-valid fallback pairs so generation can never fail. */
const FALLBACK_PAIRS: readonly RawPair[] = [
  {
    variety: 'discount-showdown',
    prompt: 'Pick the lower final price',
    varietyLabel: 'DISCOUNT SHOWDOWN',
    unitSuffix: '',
    a: {
      headline: '$80',
      subline: 'list price',
      badge: '25% OFF',
      badgeTone: 'cobalt',
      effectiveCents: 6000,
      revealLabel: '$60.00',
      breakdown: '$80 − 25% = $60.00',
    },
    b: {
      headline: '$70',
      subline: 'list price',
      badge: '15% OFF',
      badgeTone: 'amber',
      effectiveCents: 5950,
      revealLabel: '$59.50',
      breakdown: '$70 − 15% = $59.50',
    },
  },
  {
    variety: 'bundle-vs-single',
    prompt: 'Pick the lower price per item',
    varietyLabel: 'BUNDLE VS SINGLE',
    unitSuffix: '/ea',
    a: {
      headline: '3 for $15',
      subline: 'bundle pack',
      badge: '3-PACK',
      badgeTone: 'violet',
      effectiveCents: 500,
      revealLabel: '$5.00/ea',
      breakdown: '$15 ÷ 3 = $5.00/ea',
    },
    b: {
      headline: '$4.50',
      subline: 'per item',
      badge: 'SINGLE ITEM',
      badgeTone: 'cobalt',
      effectiveCents: 450,
      revealLabel: '$4.50/ea',
      breakdown: '$4.50 each',
    },
  },
  {
    variety: 'cash-vs-percent',
    prompt: 'Pick the lower final price',
    varietyLabel: 'COUPON VS PERCENT',
    unitSuffix: '',
    a: {
      headline: '$60',
      subline: 'list price',
      badge: '$15 OFF',
      badgeTone: 'mint',
      effectiveCents: 4500,
      revealLabel: '$45.00',
      breakdown: '$60 − $15 = $45.00',
    },
    b: {
      headline: '$60',
      subline: 'list price',
      badge: '20% OFF',
      badgeTone: 'amber',
      effectiveCents: 4800,
      revealLabel: '$48.00',
      breakdown: '$60 − 20% = $48.00',
    },
  },
];

function finalizeRound(
  raw: RawPair,
  roundIndex: number,
  budgetMs: number,
  tier: Exclude<DifficultyLevel, 'adaptive'>,
  rng: Rng,
): DealRound {
  const swap = rng.next() < 0.5;
  const left = swap ? raw.b : raw.a;
  const right = swap ? raw.a : raw.b;
  const winner: DealSide = left.effectiveCents < right.effectiveCents ? 'left' : 'right';
  const savingsCents = Math.abs(left.effectiveCents - right.effectiveCents);
  const savingsLabel = `${formatCentsExact(savingsCents)}${raw.unitSuffix}`;
  const signature = `${raw.variety}|${left.headline}:${left.badge}|${right.headline}:${right.badge}`;

  return {
    roundIndex,
    variety: raw.variety,
    prompt: raw.prompt,
    varietyLabel: raw.varietyLabel,
    unitSuffix: raw.unitSuffix,
    left,
    right,
    winner,
    savingsCents,
    savingsLabel,
    budgetMs,
    tier,
    signature,
  };
}

const VARIETY_ROTATION: readonly DealVariety[] = [
  'discount-showdown',
  'bundle-vs-single',
  'cash-vs-percent',
];

/**
 * Generate a single deterministic Deal Hunter round for `(seed, roundIndex, tier)`.
 *
 * Uses a forked RNG stream per round so adaptive difficulty changes never
 * corrupt or reshuffle earlier rounds.
 */
export function generateDealRound(params: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly tier: Exclude<DifficultyLevel, 'adaptive'>;
  readonly previousSignature?: string | null;
}): DealRound {
  const { seed, roundIndex, tier, previousSignature = null } = params;
  const cfg = DEAL_DIFFICULTY_CONFIGS[tier];
  const roundRng = createRng(seed).fork(`round-${roundIndex}-${tier}`);

  // Rotate varieties cleanly across rounds with seeded jitter so all 3 show up regularly.
  const baseVariety = VARIETY_ROTATION[(roundIndex + roundRng.nextInt(3)) % VARIETY_ROTATION.length];
  const order: DealVariety[] = [
    baseVariety,
    ...VARIETY_ROTATION.filter((v) => v !== baseVariety),
  ];

  for (let retry = 0; retry < 4; retry += 1) {
    const attemptRng = retry === 0 ? roundRng : roundRng.fork(`retry-${retry}`);
    for (const variety of order) {
      let raw: RawPair | null = null;
      if (variety === 'discount-showdown') {
        raw = tryBuildDiscountShowdown(attemptRng, tier);
      } else if (variety === 'bundle-vs-single') {
        raw = tryBuildBundleVsSingle(attemptRng, tier);
      } else {
        raw = tryBuildCashVsPercent(attemptRng, tier);
      }

      if (raw !== null) {
        const candidate = finalizeRound(raw, roundIndex, cfg.budgetMs, tier, attemptRng);
        if (candidate.signature !== previousSignature || retry === 3) {
          return candidate;
        }
      }
    }
  }

  const fallback = FALLBACK_PAIRS[roundIndex % FALLBACK_PAIRS.length];
  return finalizeRound(fallback, roundIndex, cfg.budgetMs, tier, roundRng);
}

/** Resolve next adaptive tier index (0..3) based on recent outcome & streak. */
export function nextAdaptiveTierIndex(
  currentIndex: number,
  outcome: 'correct' | 'wrong' | 'timeout',
  nextStreak: number,
): number {
  if (outcome === 'correct') {
    if (nextStreak >= 2 && nextStreak % 2 === 0) {
      return Math.min(ADAPTIVE_TIERS.length - 1, currentIndex + 1);
    }
    return currentIndex;
  }
  return Math.max(0, currentIndex - 1);
}

/** Map the live settled adaptive tier index (0..3) to a canonical [0, 1] challengeRating. */
export function adaptiveChallengeRatingForTierIndex(tierIndex: number): number {
  const clamped = Math.max(0, Math.min(ADAPTIVE_TIERS.length - 1, Math.round(tierIndex)));
  return challengeRatingForDifficulty(ADAPTIVE_TIERS[clamped]);
}

// ---------------------------------------------------------------------------
// Scoring & Normalization
// ---------------------------------------------------------------------------

export const BASE_CORRECT_POINTS = 100;
export const MAX_SPEED_BONUS = 50;
export const STREAK_STEP_BONUS = 10;
export const MAX_STREAK_BONUS = 50;

export function scoreDealRound(params: {
  readonly correct: boolean;
  readonly remainingMs: number;
  readonly budgetMs: number;
  readonly streakAfter: number;
}): number {
  if (!params.correct) return 0;
  const speedRatio =
    params.budgetMs > 0
      ? Math.max(0, Math.min(1, params.remainingMs / params.budgetMs))
      : 0;
  const speedBonus = Math.round(speedRatio * MAX_SPEED_BONUS);
  const streakBonus = Math.min(
    MAX_STREAK_BONUS,
    Math.max(0, params.streakAfter - 1) * STREAK_STEP_BONUS,
  );
  return BASE_CORRECT_POINTS + speedBonus + streakBonus;
}

export interface DealSessionSummary {
  readonly roundsPlayed: number;
  readonly roundsCorrect: number;
  readonly timeouts: number;
  readonly score: number;
  readonly bestStreak: number;
  readonly totalSavedCents: number;
  readonly totalReactionMs: number;
  readonly totalSpeedRatioSum: number;
}

export function computeNormalizedDealPerformance(summary: DealSessionSummary): number {
  if (summary.roundsPlayed <= 0) return 0;
  const accuracy = summary.roundsCorrect / summary.roundsPlayed;
  const avgSpeed =
    summary.roundsCorrect > 0
      ? summary.totalSpeedRatioSum / summary.roundsCorrect
      : 0;
  const raw = accuracy * 0.8 + accuracy * avgSpeed * 0.2;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1, raw));
}

/** Deterministic tutorial showcase round ($80 25% OFF vs $70 10% OFF). */
export const TUTORIAL_DEAL_ROUND: DealRound = Object.freeze<DealRound>({
  roundIndex: 0,
  variety: 'discount-showdown',
  prompt: 'Tap the lower final price',
  varietyLabel: 'PRACTICE DEAL',
  unitSuffix: '',
  left: {
    headline: '$80',
    subline: 'list price',
    badge: '25% OFF',
    badgeTone: 'cobalt',
    effectiveCents: 6000,
    revealLabel: '$60.00',
    breakdown: '$80 − 25% = $60.00',
  },
  right: {
    headline: '$70',
    subline: 'list price',
    badge: '10% OFF',
    badgeTone: 'amber',
    effectiveCents: 6300,
    revealLabel: '$63.00',
    breakdown: '$70 − 10% = $63.00',
  },
  winner: 'left',
  savingsCents: 300,
  savingsLabel: '$3.00',
  budgetMs: 14000,
  tier: 'easy',
  signature: 'tutorial|$80:25% OFF|$70:10% OFF',
});
