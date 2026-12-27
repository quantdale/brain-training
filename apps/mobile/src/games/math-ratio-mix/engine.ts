/**
 * Potion Ratio (`math-ratio-mix`) — deterministic Clockwork Spire alchemist
 * proportional scaling & recipe ratio engine.
 *
 * Every round guarantees exact positive-integer scaling with zero rounding
 * ambiguity across three progressive mechanics:
 *  - Type A (`direct-scale`, Tiers 0..2): simplified ratio `a : b` + exact
 *    multiple of one ingredient -> find the exact scaled companion ingredient.
 *  - Type B (`part-to-whole`, Tiers 2..4): simplified ratio `a : b` + exact
 *    total batch `(a + b) * k` -> find the exact requested ingredient.
 *  - Type C (`three-part`, Tiers 5..6): simplified 3-part ratio `a : b : c` +
 *    either one given ingredient or total batch `(a + b + c) * k` -> find the
 *    requested ingredient or pair sum.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-ratio-mix';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type IngredientId = 'azure' | 'gold' | 'jade';

export interface IngredientMeta {
  readonly id: IngredientId;
  readonly name: string;
  readonly shortBadge: string;
  readonly emblem: 'A' | 'G' | 'J';
}

export const INGREDIENT_META: Readonly<Record<IngredientId, IngredientMeta>> = Object.freeze({
  azure: { id: 'azure', name: 'Azure', shortBadge: 'AZURE', emblem: 'A' },
  gold: { id: 'gold', name: 'Gold', shortBadge: 'GOLD', emblem: 'G' },
  jade: { id: 'jade', name: 'Jade', shortBadge: 'JADE', emblem: 'J' },
});

export type RatioProblemType = 'direct-scale' | 'part-to-whole' | 'three-part';

export const RATIO_PROBLEM_TYPES: readonly RatioProblemType[] = [
  'direct-scale',
  'part-to-whole',
  'three-part',
] as const;

export interface PotionPartSpec {
  readonly ingredient: IngredientId;
  /** Simplified integer ratio part (>= 1). */
  readonly parts: number;
  /** Exact scaled drops for this round (`parts * scaleFactor`). */
  readonly exactDrops: number;
}

export interface RatioOption {
  /** Authoritative exact positive integer answer value (>= 1). */
  readonly value: number;
  /** Clean choice label (e.g. `"12 Gold"` or `"15 drops"`). */
  readonly display: string;
}

export interface PotionRatioRound {
  readonly index: number;
  readonly problemType: RatioProblemType;
  /** Bold mode badge (`DIRECT SCALE`, `TOTAL BATCH`, `3-PART BREW`). */
  readonly modeBadge: string;
  /** Flavorful Clockwork Spire alchemist elixir title. */
  readonly potionTitle: string;
  /** Ordered ingredient parts (`2` for 2-part, `3` for 3-part). */
  readonly parts: readonly PotionPartSpec[];
  /** Exact sum of ratio parts (`a + b` or `a + b + c`). */
  readonly totalParts: number;
  /** Authoritative positive integer scale factor `k`. */
  readonly scaleFactor: number;
  /** Exact total batch drops (`totalParts * scaleFactor`). */
  readonly totalDrops: number;
  /** Whether the clue gives a single ingredient or the full batch total. */
  readonly givenKind: 'part' | 'total';
  /** Given ingredient when `givenKind === 'part'`, otherwise `null`. */
  readonly givenIngredient: IngredientId | null;
  /** Given exact integer measure in drops. */
  readonly givenDrops: number;
  /** Requested ingredient(s): 1 for single ingredient, 2 for pair sum. */
  readonly targetIngredients: readonly IngredientId[];
  /** Target label (e.g. `"Gold"` or `"Azure + Gold"`). */
  readonly targetLabel: string;
  /** Authoritative positive integer answer in drops. */
  readonly answerDrops: number;
  /** Simplified ratio string (e.g. `"2 Azure : 3 Gold"`). */
  readonly ratioLabel: string;
  /** Given clue string (e.g. `"8 Azure"` or `"Total = 25 drops"`). */
  readonly givenLabel: string;
  /** Concise prompt line displayed on the recipe banner. */
  readonly prompt: string;
  /** Four strictly distinct positive integer options. */
  readonly options: readonly RatioOption[];
  /** Index into `options` matching `answerDrops`. */
  readonly correctIndex: number;
  /** Concise proportional scaling rule revealed on feedback. */
  readonly shortcut: string;
  /** Per-round countdown limit in milliseconds. */
  readonly roundLimitMs: number;
  /** True when tight proportional distractors are active. */
  readonly tightDistractors: boolean;
  /** True when a 3-part round asks for a pair sum of two ingredients. */
  readonly isPairSum: boolean;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundLimitMs: number;
  readonly types: readonly RatioProblemType[];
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

export interface PotionRatioSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly threePartCorrect: number;
  readonly threePartTotal: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly correctReactionTimesMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
  /** Normalized `[0, 1]` session accuracy. */
  readonly accuracy: number;
}

export type PotionRatioPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface PotionRatioAdaptiveLevelConfig {
  readonly level: number;
  readonly types: readonly RatioProblemType[];
  readonly roundLimitMs: number;
  readonly tightDistractors: boolean;
  readonly challengeRating: number;
}

export const POTION_RATIO_ADAPTIVE_START_LEVEL = 2;

export const POTION_RATIO_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-tier 2-up / 1-down adaptive staircase (`0..6`) scaling from 2-part direct
 * multiples -> part-to-whole totals -> 3-part ratios with tighter timers
 * (`16000 -> 10000`) and live `challengeRating` (`0.22 -> 0.94`).
 */
export const POTION_RATIO_ADAPTIVE_LEVELS: readonly PotionRatioAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      types: ['direct-scale'],
      roundLimitMs: 16000,
      tightDistractors: false,
      challengeRating: 0.22,
    },
    {
      level: 1,
      types: ['direct-scale'],
      roundLimitMs: 15000,
      tightDistractors: false,
      challengeRating: 0.34,
    },
    {
      level: 2,
      types: ['direct-scale', 'part-to-whole'],
      roundLimitMs: 14000,
      tightDistractors: false,
      challengeRating: 0.46,
    },
    {
      level: 3,
      types: ['part-to-whole'],
      roundLimitMs: 13000,
      tightDistractors: false,
      challengeRating: 0.58,
    },
    {
      level: 4,
      types: ['part-to-whole'],
      roundLimitMs: 12000,
      tightDistractors: true,
      challengeRating: 0.7,
    },
    {
      level: 5,
      types: ['three-part'],
      roundLimitMs: 11000,
      tightDistractors: false,
      challengeRating: 0.82,
    },
    {
      level: 6,
      types: ['three-part'],
      roundLimitMs: 10000,
      tightDistractors: true,
      challengeRating: 0.94,
    },
  ]);

export interface PotionRatioState {
  readonly phase: PotionRatioPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly PotionRatioRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: PotionRatioSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type PotionRatioAction =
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

const POTION_TITLES: readonly string[] = [
  'Starlight Elixir',
  'Clockwork Draught',
  'Lumen Tonic',
  'Aether Essence',
  'Solstice Vial',
  'Chrono Serum',
  'Spire Nectar',
  'Gilded Tincture',
  'Prism Infusion',
  'Astrolabe Dew',
  'Emerald Philter',
  'Pendulum Brew',
];

/** Euclidean GCD for verifying simplified integer ratios. */
export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/** GCD across an array of positive integers. */
export function gcdAll(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let result = Math.abs(Math.trunc(values[0]));
  for (let i = 1; i < values.length; i += 1) {
    result = gcd(result, values[i]);
  }
  return result;
}

/** Bold recipe badge label for each problem type. */
export function modeBadgeFor(problemType: RatioProblemType): string {
  switch (problemType) {
    case 'direct-scale':
      return 'DIRECT SCALE';
    case 'part-to-whole':
      return 'TOTAL BATCH';
    case 'three-part':
      return '3-PART BREW';
  }
}

/** Format target ingredient label (`"Gold"` or `"Azure + Gold"`). */
export function formatTargetLabel(targetIngredients: readonly IngredientId[]): string {
  return targetIngredients.map((id) => INGREDIENT_META[id].name).join(' + ');
}

/** Format an option choice cleanly (`"6 Gold"` for single target, `"15 drops"` for pair sum). */
export function formatOptionDisplay(
  value: number,
  targetIngredients: readonly IngredientId[],
): string {
  const clean = Math.trunc(value);
  if (targetIngredients.length === 1) {
    return `${clean} ${INGREDIENT_META[targetIngredients[0]].name}`;
  }
  return `${clean} drops`;
}

export function getPotionRatioAdaptiveLevel(level: number): PotionRatioAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(POTION_RATIO_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return POTION_RATIO_ADAPTIVE_LEVELS[clamped];
}

export function createPotionRatioStaircase(
  initialLevel = POTION_RATIO_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, POTION_RATIO_STAIRCASE_CONFIG);
}

/** 2-up / 1-down staircase step delegating directly to `@/sdk/adaptive`. */
export function stepPotionRatioAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

/** Compute live adaptive challengeRating in `[0, 1]` from settled tier and tier history. */
export function computePotionRatioAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getPotionRatioAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getPotionRatioAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.7 + avg * 0.3) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundLimitMs: 16000,
        types: ['direct-scale'],
        tightDistractors: false,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundLimitMs: 14000,
        types: ['direct-scale', 'part-to-whole'],
        tightDistractors: false,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundLimitMs: 12000,
        types: ['part-to-whole', 'three-part'],
        tightDistractors: false,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundLimitMs: 10000,
        types: ['three-part'],
        tightDistractors: true,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getPotionRatioAdaptiveLevel(POTION_RATIO_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        roundLimitMs: start.roundLimitMs,
        types: start.types,
        tightDistractors: start.tightDistractors,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

interface RawRatioProblem {
  readonly problemType: RatioProblemType;
  readonly rawParts: readonly { readonly ingredient: IngredientId; readonly parts: number }[];
  readonly scaleFactor: number;
  readonly givenKind: 'part' | 'total';
  readonly givenIngredient: IngredientId | null;
  readonly targetIngredients: readonly IngredientId[];
  readonly signature: string;
}

function buildDirectScalePool(
  ratios: readonly (readonly [number, number])[],
  multipliers: readonly number[],
): RawRatioProblem[] {
  const out: RawRatioProblem[] = [];
  for (const [a, b] of ratios) {
    if (gcd(a, b) !== 1 || a === b) continue;
    for (const k of multipliers) {
      // Given Azure -> find Gold
      out.push({
        problemType: 'direct-scale',
        rawParts: [
          { ingredient: 'azure', parts: a },
          { ingredient: 'gold', parts: b },
        ],
        scaleFactor: k,
        givenKind: 'part',
        givenIngredient: 'azure',
        targetIngredients: ['gold'],
        signature: `direct:${a}:${b}:k${k}:az->go`,
      });
      // Given Gold -> find Azure
      out.push({
        problemType: 'direct-scale',
        rawParts: [
          { ingredient: 'azure', parts: a },
          { ingredient: 'gold', parts: b },
        ],
        scaleFactor: k,
        givenKind: 'part',
        givenIngredient: 'gold',
        targetIngredients: ['azure'],
        signature: `direct:${a}:${b}:k${k}:go->az`,
      });
    }
  }
  return out;
}

function buildPartToWholePool(
  ratios: readonly (readonly [number, number])[],
  multipliers: readonly number[],
): RawRatioProblem[] {
  const out: RawRatioProblem[] = [];
  for (const [a, b] of ratios) {
    if (gcd(a, b) !== 1 || a === b) continue;
    for (const k of multipliers) {
      for (const target of ['gold', 'azure'] as const) {
        out.push({
          problemType: 'part-to-whole',
          rawParts: [
            { ingredient: 'azure', parts: a },
            { ingredient: 'gold', parts: b },
          ],
          scaleFactor: k,
          givenKind: 'total',
          givenIngredient: null,
          targetIngredients: [target],
          signature: `whole:${a}:${b}:k${k}:->${target}`,
        });
      }
    }
  }
  return out;
}

function buildThreePartPool(
  ratios: readonly (readonly [number, number, number])[],
  multipliers: readonly number[],
  includePairSums: boolean,
): RawRatioProblem[] {
  const out: RawRatioProblem[] = [];
  const ingredients: readonly IngredientId[] = ['azure', 'gold', 'jade'];

  for (const [a, b, c] of ratios) {
    if (gcdAll([a, b, c]) !== 1) continue;
    const rawParts = [
      { ingredient: 'azure' as const, parts: a },
      { ingredient: 'gold' as const, parts: b },
      { ingredient: 'jade' as const, parts: c },
    ];
    for (const k of multipliers) {
      // Variant 1: Given total batch -> find single ingredient
      for (const target of ingredients) {
        out.push({
          problemType: 'three-part',
          rawParts,
          scaleFactor: k,
          givenKind: 'total',
          givenIngredient: null,
          targetIngredients: [target],
          signature: `tri:${a}:${b}:${c}:k${k}:tot->${target}`,
        });
      }
      // Variant 2: Given one ingredient -> find another single ingredient
      for (const given of ingredients) {
        for (const target of ingredients) {
          if (given === target) continue;
          const givenParts = rawParts.find((p) => p.ingredient === given)!.parts;
          const targetParts = rawParts.find((p) => p.ingredient === target)!.parts;
          if (givenParts === targetParts) continue;
          out.push({
            problemType: 'three-part',
            rawParts,
            scaleFactor: k,
            givenKind: 'part',
            givenIngredient: given,
            targetIngredients: [target],
            signature: `tri:${a}:${b}:${c}:k${k}:${given}->${target}`,
          });
        }
      }
      // Variant 3 (Tier 6 / Expert): Pair sum from total or from remaining ingredient
      if (includePairSums) {
        const pairs: readonly (readonly [IngredientId, IngredientId, IngredientId])[] = [
          ['azure', 'gold', 'jade'],
          ['gold', 'jade', 'azure'],
          ['azure', 'jade', 'gold'],
        ];
        for (const [t1, t2, rem] of pairs) {
          out.push({
            problemType: 'three-part',
            rawParts,
            scaleFactor: k,
            givenKind: 'total',
            givenIngredient: null,
            targetIngredients: [t1, t2],
            signature: `tri:${a}:${b}:${c}:k${k}:tot->${t1}+${t2}`,
          });
          out.push({
            problemType: 'three-part',
            rawParts,
            scaleFactor: k,
            givenKind: 'part',
            givenIngredient: rem,
            targetIngredients: [t1, t2],
            signature: `tri:${a}:${b}:${c}:k${k}:${rem}->${t1}+${t2}`,
          });
        }
      }
    }
  }
  return out;
}

/**
 * Curated exact-integer problem pools for each discrete adaptive tier `0..6`.
 */
function buildTierProblemPool(tier: number): readonly RawRatioProblem[] {
  switch (tier) {
    case 0:
      // Simple 2-part direct multiples (small clean ratios & factors 2..5)
      return buildDirectScalePool(
        [
          [1, 2],
          [1, 3],
          [1, 4],
          [2, 1],
          [3, 1],
          [2, 3],
          [3, 2],
        ],
        [2, 3, 4, 5],
      );

    case 1:
      // Richer 2-part direct multiples (non-unit ratios & factors 3..7)
      return buildDirectScalePool(
        [
          [2, 3],
          [3, 2],
          [2, 5],
          [5, 2],
          [3, 4],
          [4, 3],
          [3, 5],
          [5, 3],
          [1, 5],
        ],
        [3, 4, 5, 6, 7],
      );

    case 2:
      // Bridge tier: 2-part direct scaling + introductory part-to-whole totals
      return [
        ...buildDirectScalePool(
          [
            [2, 5],
            [3, 4],
            [3, 5],
            [4, 5],
            [5, 3],
            [3, 7],
          ],
          [4, 5, 6, 7, 8],
        ),
        ...buildPartToWholePool(
          [
            [1, 2],
            [1, 3],
            [1, 4],
            [2, 3],
            [3, 2],
            [3, 1],
          ],
          [3, 4, 5, 6],
        ),
      ];

    case 3:
      // Part-to-whole totals across richer 2-part ratios
      return buildPartToWholePool(
        [
          [2, 3],
          [3, 2],
          [2, 5],
          [5, 2],
          [3, 4],
          [4, 3],
          [3, 5],
          [5, 3],
          [4, 5],
        ],
        [3, 4, 5, 6, 7, 8],
      );

    case 4:
      // Larger part-to-whole totals with tighter distractors
      return buildPartToWholePool(
        [
          [3, 5],
          [4, 5],
          [5, 4],
          [3, 7],
          [7, 3],
          [5, 6],
          [6, 5],
          [4, 7],
          [5, 7],
        ],
        [4, 5, 6, 7, 8, 9],
      );

    case 5:
      // 3-part ratios from single ingredient or total batch
      return buildThreePartPool(
        [
          [1, 2, 3],
          [1, 2, 4],
          [1, 3, 4],
          [2, 3, 4],
          [2, 3, 5],
          [1, 2, 5],
          [1, 3, 5],
          [3, 2, 1],
        ],
        [2, 3, 4, 5, 6],
        false,
      );

    case 6:
    default:
      // Expert 3-part ratios including pair sums & larger multipliers + tight distractors
      return buildThreePartPool(
        [
          [1, 2, 3],
          [1, 3, 4],
          [2, 3, 4],
          [2, 3, 5],
          [2, 4, 5],
          [3, 4, 5],
          [2, 3, 6],
          [1, 3, 5],
        ],
        [3, 4, 5, 6, 7, 8],
        true,
      );
  }
}

function buildDistractorValues(
  rng: Rng,
  problem: RawRatioProblem,
  parts: readonly PotionPartSpec[],
  totalParts: number,
  givenDrops: number,
  answerDrops: number,
  tightDistractors: boolean,
): readonly number[] {
  const k = problem.scaleFactor;
  const targetPartsSum = problem.targetIngredients.reduce(
    (sum, id) => sum + (parts.find((p) => p.ingredient === id)?.parts ?? 0),
    0,
  );
  const candidates: number[] = [];

  const addCandidate = (value: number) => {
    const clean = Math.trunc(value);
    if (!Number.isFinite(clean) || clean < 1 || clean === answerDrops) return;
    if (!candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  // 1. Swapped part misconception (answering a different ingredient or complement part)
  for (const p of parts) {
    if (!problem.targetIngredients.includes(p.ingredient)) {
      addCandidate(p.exactDrops);
    }
  }
  if (problem.targetIngredients.length === 2) {
    // Pair sum vs single target component or alternative pair sum
    for (const id of problem.targetIngredients) {
      const part = parts.find((p) => p.ingredient === id);
      if (part) addCandidate(part.exactDrops);
    }
    for (let i = 0; i < parts.length; i += 1) {
      for (let j = i + 1; j < parts.length; j += 1) {
        addCandidate(parts[i].exactDrops + parts[j].exactDrops);
      }
    }
  }

  // 2. Additive offset misconception instead of multiplicative scaling
  if (problem.givenKind === 'part' && problem.givenIngredient !== null) {
    const givenPart = parts.find((p) => p.ingredient === problem.givenIngredient)?.parts ?? 1;
    const additiveDelta = givenDrops - givenPart;
    addCandidate(targetPartsSum + additiveDelta);
  } else {
    // Part-to-whole misconception: subtracting target parts or adding scale factor
    addCandidate(givenDrops - targetPartsSum);
    addCandidate(targetPartsSum + k);
    addCandidate(totalParts * targetPartsSum);
  }

  // 3. Off-by-one multiplier `(k ± 1) * targetPartsSum`
  if (k > 2) {
    addCandidate(targetPartsSum * (k - 1));
  }
  addCandidate(targetPartsSum * (k + 1));

  // 4. Off-by-one target part count `(targetPartsSum ± 1) * k`
  if (targetPartsSum > 1) {
    addCandidate((targetPartsSum - 1) * k);
  }
  addCandidate((targetPartsSum + 1) * k);

  // 5. Tight offsets when tightDistractors is active
  if (tightDistractors) {
    const tightDeltas = [-k, k, -targetPartsSum, targetPartsSum, -2, 2, -3, 3, -1, 1, -4, 4];
    for (const delta of tightDeltas) {
      addCandidate(answerDrops + delta);
    }
  } else {
    const nearbyDeltas = [-2, 2, -3, 3, -4, 4, -1, 1, 5, -5, 6, -6];
    for (const delta of nearbyDeltas) {
      addCandidate(answerDrops + delta);
    }
  }

  const shuffleInPlace = (arr: number[]) => {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = rng.nextIntRange(0, i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  };

  let pool: number[];
  if (tightDistractors) {
    // Sort closest to answer so tight tier stays genuinely close
    const sorted = [...candidates].sort(
      (a, b) => Math.abs(a - answerDrops) - Math.abs(b - answerDrops),
    );
    pool = sorted.slice(0, Math.min(6, sorted.length));
    shuffleInPlace(pool);
  } else {
    // Prefer conceptual distractors (first ~6 added) before generic nearby deltas
    const conceptual = candidates.slice(0, Math.min(6, candidates.length));
    const extras = candidates.slice(conceptual.length);
    shuffleInPlace(conceptual);
    shuffleInPlace(extras);
    pool = [...conceptual, ...extras];
  }

  const picked: number[] = [];
  for (const val of pool) {
    if (picked.length >= 3) break;
    if (!picked.includes(val) && val !== answerDrops && val >= 1) {
      picked.push(val);
    }
  }

  // Guaranteed deterministic fallback to strictly 3 unique positive integers
  let offset = 1;
  while (picked.length < 3) {
    const up = answerDrops + offset;
    if (!picked.includes(up) && up !== answerDrops) {
      picked.push(up);
      if (picked.length >= 3) break;
    }
    const down = answerDrops - offset;
    if (down >= 1 && !picked.includes(down) && down !== answerDrops) {
      picked.push(down);
    }
    offset += 1;
  }

  return picked;
}

function buildShortcut(
  problem: RawRatioProblem,
  parts: readonly PotionPartSpec[],
  totalParts: number,
  givenDrops: number,
  answerDrops: number,
): string {
  const k = problem.scaleFactor;
  const targetPartsSum = problem.targetIngredients.reduce(
    (sum, id) => sum + (parts.find((p) => p.ingredient === id)?.parts ?? 0),
    0,
  );
  const answerDisplay = formatOptionDisplay(answerDrops, problem.targetIngredients);

  if (problem.givenKind === 'part' && problem.givenIngredient !== null) {
    const givenSpec = parts.find((p) => p.ingredient === problem.givenIngredient)!;
    const givenName = INGREDIENT_META[problem.givenIngredient].name;
    if (problem.targetIngredients.length === 2) {
      const [t1, t2] = problem.targetIngredients;
      const p1 = parts.find((p) => p.ingredient === t1)!.parts;
      const p2 = parts.find((p) => p.ingredient === t2)!.parts;
      return `${givenDrops} ÷ ${givenSpec.parts} = ×${k} → (${p1}+${p2}) × ${k} = ${answerDisplay}`;
    }
    return `${givenDrops} ${givenName} ÷ ${givenSpec.parts} = ×${k} → ${targetPartsSum} × ${k} = ${answerDisplay}`;
  }

  if (problem.targetIngredients.length === 2) {
    const [t1, t2] = problem.targetIngredients;
    const p1 = parts.find((p) => p.ingredient === t1)!.parts;
    const p2 = parts.find((p) => p.ingredient === t2)!.parts;
    return `${totalParts} parts = ${givenDrops} → 1 part = ${k} → (${p1}+${p2}) × ${k} = ${answerDisplay}`;
  }
  return `${totalParts} parts = ${givenDrops} → 1 part = ${k} → ${targetPartsSum} × ${k} = ${answerDisplay}`;
}

function materializeRound(
  rng: Rng,
  index: number,
  problem: RawRatioProblem,
  roundLimitMs: number,
  tightDistractors: boolean,
): PotionRatioRound {
  const k = problem.scaleFactor;
  const parts: PotionPartSpec[] = problem.rawParts.map((p) => ({
    ingredient: p.ingredient,
    parts: p.parts,
    exactDrops: p.parts * k,
  }));
  const totalParts = parts.reduce((sum, p) => sum + p.parts, 0);
  const totalDrops = totalParts * k;
  const givenDrops =
    problem.givenKind === 'total'
      ? totalDrops
      : (parts.find((p) => p.ingredient === problem.givenIngredient)?.exactDrops ?? totalDrops);
  const answerDrops = problem.targetIngredients.reduce(
    (sum, id) => sum + (parts.find((p) => p.ingredient === id)?.exactDrops ?? 0),
    0,
  );

  const ratioLabel = parts
    .map((p) => `${p.parts} ${INGREDIENT_META[p.ingredient].name}`)
    .join(' : ');
  const targetLabel = formatTargetLabel(problem.targetIngredients);
  const givenLabel =
    problem.givenKind === 'total'
      ? `Total = ${totalDrops} drops`
      : `${givenDrops} ${INGREDIENT_META[problem.givenIngredient!].name}`;
  const prompt =
    problem.givenKind === 'total'
      ? `Total ${totalDrops} drops → ? ${targetLabel}`
      : `${givenDrops} ${INGREDIENT_META[problem.givenIngredient!].name} → ? ${targetLabel}`;

  const shortcut = buildShortcut(problem, parts, totalParts, givenDrops, answerDrops);
  const distractors = buildDistractorValues(
    rng,
    problem,
    parts,
    totalParts,
    givenDrops,
    answerDrops,
    tightDistractors,
  );

  const allValues = [answerDrops, ...distractors];
  // Fisher-Yates deterministic shuffle
  for (let i = allValues.length - 1; i > 0; i -= 1) {
    const j = rng.nextIntRange(0, i + 1);
    const tmp = allValues[i];
    allValues[i] = allValues[j];
    allValues[j] = tmp;
  }

  const options: RatioOption[] = allValues.map((value) => ({
    value,
    display: formatOptionDisplay(value, problem.targetIngredients),
  }));
  const correctIndex = options.findIndex((o) => o.value === answerDrops);

  return {
    index,
    problemType: problem.problemType,
    modeBadge: modeBadgeFor(problem.problemType),
    potionTitle: POTION_TITLES[rng.nextIntRange(0, POTION_TITLES.length)],
    parts,
    totalParts,
    scaleFactor: k,
    totalDrops,
    givenKind: problem.givenKind,
    givenIngredient: problem.givenIngredient,
    givenDrops,
    targetIngredients: problem.targetIngredients,
    targetLabel,
    answerDrops,
    ratioLabel,
    givenLabel,
    prompt,
    options,
    correctIndex,
    shortcut,
    roundLimitMs,
    tightDistractors,
    isPairSum: problem.targetIngredients.length > 1,
  };
}

/**
 * Deterministic 2-step tutorial rounds matching the specification:
 *  - Step 0: `1 Azure : 2 Gold`, `3 Azure` -> `6 Gold`
 *  - Step 1: `2 Azure : 3 Gold`, `Total 15` -> `9 Gold`
 */
export function buildTutorialRound(step: 0 | 1): PotionRatioRound {
  if (step === 0) {
    const parts: readonly PotionPartSpec[] = [
      { ingredient: 'azure', parts: 1, exactDrops: 3 },
      { ingredient: 'gold', parts: 2, exactDrops: 6 },
    ];
    const targetIngredients: readonly IngredientId[] = ['gold'];
    const optionValues = [4, 5, 6, 9];
    return {
      index: 0,
      problemType: 'direct-scale',
      modeBadge: modeBadgeFor('direct-scale'),
      potionTitle: 'Starlight Elixir',
      parts,
      totalParts: 3,
      scaleFactor: 3,
      totalDrops: 9,
      givenKind: 'part',
      givenIngredient: 'azure',
      givenDrops: 3,
      targetIngredients,
      targetLabel: 'Gold',
      answerDrops: 6,
      ratioLabel: '1 Azure : 2 Gold',
      givenLabel: '3 Azure',
      prompt: '3 Azure → ? Gold',
      options: optionValues.map((value) => ({
        value,
        display: formatOptionDisplay(value, targetIngredients),
      })),
      correctIndex: 2,
      shortcut: '3 Azure ÷ 1 = ×3 → 2 × 3 = 6 Gold',
      roundLimitMs: 16000,
      tightDistractors: false,
      isPairSum: false,
    };
  }

  const parts: readonly PotionPartSpec[] = [
    { ingredient: 'azure', parts: 2, exactDrops: 6 },
    { ingredient: 'gold', parts: 3, exactDrops: 9 },
  ];
  const targetIngredients: readonly IngredientId[] = ['gold'];
  const optionValues = [6, 9, 10, 12];
  return {
    index: 1,
    problemType: 'part-to-whole',
    modeBadge: modeBadgeFor('part-to-whole'),
    potionTitle: 'Clockwork Draught',
    parts,
    totalParts: 5,
    scaleFactor: 3,
    totalDrops: 15,
    givenKind: 'total',
    givenIngredient: null,
    givenDrops: 15,
    targetIngredients,
    targetLabel: 'Gold',
    answerDrops: 9,
    ratioLabel: '2 Azure : 3 Gold',
    givenLabel: 'Total = 15 drops',
    prompt: 'Total 15 drops → ? Gold',
    options: optionValues.map((value) => ({
      value,
      display: formatOptionDisplay(value, targetIngredients),
    })),
    correctIndex: 1,
    shortcut: '5 parts = 15 → 1 part = 3 → 3 × 3 = 9 Gold',
    roundLimitMs: 14000,
    tightDistractors: false,
    isPairSum: false,
  };
}

function roundSignature(r: PotionRatioRound): string {
  const partsSig = r.parts.map((p) => p.parts).join(':');
  const givenSig = r.givenKind === 'total' ? 'tot' : (r.givenIngredient ?? 'part');
  const targetSig = r.targetIngredients.join('+');
  return `${r.problemType}:${partsSig}:k${r.scaleFactor}:${givenSig}->${targetSig}`;
}

function pickFromTierPool(
  rng: Rng,
  tier: number,
  preferredType: RatioProblemType | null,
  usedSignatures: ReadonlySet<string>,
): RawRatioProblem {
  const pool = buildTierProblemPool(tier);
  const typeFiltered =
    preferredType !== null ? pool.filter((p) => p.problemType === preferredType) : pool;
  const scoped = typeFiltered.length > 0 ? typeFiltered : pool;
  const fresh = scoped.filter((p) => !usedSignatures.has(p.signature));
  const source = fresh.length > 0 ? fresh : scoped;
  return rng.pick(source);
}

/**
 * Generate a single deterministic adaptive round at the live staircase level `0..6`.
 */
export function generateAdaptivePotionRatioRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly PotionRatioRound[],
): PotionRatioRound {
  const stepCfg = getPotionRatioAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const usedSignatures = new Set(previousRounds.map(roundSignature));
  const prevType = previousRounds[previousRounds.length - 1]?.problemType ?? null;
  const preferredTypes =
    stepCfg.types.length > 1 ? stepCfg.types.filter((tp) => tp !== prevType) : stepCfg.types;
  const preferredType = rng.pick(preferredTypes);

  const problem = pickFromTierPool(rng, stepCfg.level, preferredType, usedSignatures);
  return materializeRound(
    rng,
    roundIndex,
    problem,
    stepCfg.roundLimitMs,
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
        tiers.push(progress < 0.4 ? 1 : progress < 0.75 ? 2 : 3);
        break;
      case 'hard':
        tiers.push(progress < 0.45 ? 3 : progress < 0.75 ? 4 : 5);
        break;
      case 'expert':
        tiers.push(progress < 0.4 ? 5 : 6);
        break;
      case 'adaptive':
        tiers.push(POTION_RATIO_ADAPTIVE_START_LEVEL);
        break;
    }
  }
  return tiers;
}

/**
 * Deterministic seeded generator for a full session of Potion Ratio rounds.
 */
export function generatePotionRatioSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly PotionRatioRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const tierPlan = tierSequenceForFixedDifficulty(level, config.rounds);
  const rounds: PotionRatioRound[] = [];
  const usedSignatures = new Set<string>();

  for (let i = 0; i < config.rounds; i += 1) {
    const tier = tierPlan[i];
    const tierCfg = getPotionRatioAdaptiveLevel(tier);
    const prevType = rounds[rounds.length - 1]?.problemType ?? null;
    const typePool =
      tierCfg.types.length > 1 ? tierCfg.types.filter((tp) => tp !== prevType) : tierCfg.types;
    const preferredType = rng.pick(typePool);

    const problem = pickFromTierPool(rng, tier, preferredType, usedSignatures);
    usedSignatures.add(problem.signature);

    const tight = config.tightDistractors || tierCfg.tightDistractors;
    rounds.push(materializeRound(rng, i, problem, config.roundLimitMs, tight));
  }

  return { config, rounds };
}

export function createEmptyStats(): PotionRatioSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    threePartCorrect: 0,
    threePartTotal: 0,
    streak: 0,
    maxStreak: 0,
    correctReactionTimesMs: [],
    meanCorrectRtMs: null,
    accuracy: 0,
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
  round: PotionRatioRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.roundLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const typeBonus =
    round.problemType === 'three-part'
      ? round.isPairSum
        ? 45
        : 30
      : round.problemType === 'part-to-whole'
        ? 15
        : 0;
  const tightBonus = round.tightDistractors ? 20 : 0;
  return base + speedBonus + streakBonus + typeBonus + tightBonus;
}

export interface PotionRatioSessionSummary {
  /** Normalized `[0, 1]` session accuracy. */
  readonly accuracy: number;
  readonly threePartAccuracy: number | null;
  readonly meanCorrectRtMs: number | null;
  readonly maxStreak: number;
  /** Normalized `[0, 1]` overall session result for XP & rating pipeline. */
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: PotionRatioSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): PotionRatioSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const threePartAccuracy =
    stats.threePartTotal > 0 ? clamp01(stats.threePartCorrect / stats.threePartTotal) : null;
  const meanCorrectRtMs = meanOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      threePartAccuracy,
      meanCorrectRtMs,
      maxStreak: stats.maxStreak,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanCorrectRtMs === null
      ? 0
      : clamp01(1 - (meanCorrectRtMs - 1400) / Math.max(2000, config.roundLimitMs - 1400));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.maxStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.75 + speedScore * 0.15 + streakScore * 0.1);

  return {
    accuracy,
    threePartAccuracy,
    meanCorrectRtMs,
    maxStreak: stats.maxStreak,
    normalizedResult,
  };
}

export function createInitialPotionRatioState(): PotionRatioState {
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
    staircase: createPotionRatioStaircase(POTION_RATIO_ADAPTIVE_START_LEVEL),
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
  stats: PotionRatioSessionStats,
  round: PotionRatioRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): PotionRatioSessionStats {
  const roundsPlayed = stats.roundsPlayed + 1;
  const correctCount = stats.correctCount + (correct ? 1 : 0);
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed,
    correctCount,
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    threePartCorrect:
      stats.threePartCorrect + (round.problemType === 'three-part' && correct ? 1 : 0),
    threePartTotal: stats.threePartTotal + (round.problemType === 'three-part' ? 1 : 0),
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    correctReactionTimesMs,
    meanCorrectRtMs: meanOf(correctReactionTimesMs),
    accuracy: clamp01(correctCount / roundsPlayed),
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  history: readonly number[],
): DifficultyConfig {
  const stepCfg = getPotionRatioAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundLimitMs: stepCfg.roundLimitMs,
    types: stepCfg.types,
    tightDistractors: stepCfg.tightDistractors,
    challengeRating: computePotionRatioAdaptiveChallengeRating(nextLevel, history),
  };
}

export function potionRatioReducer(
  state: PotionRatioState,
  action: PotionRatioAction,
): PotionRatioState {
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
      const startStaircase = createPotionRatioStaircase(POTION_RATIO_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly PotionRatioRound[];

      if (isAdaptive) {
        const startStep = getPotionRatioAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundLimitMs: startStep.roundLimitMs,
          types: startStep.types,
          tightDistractors: startStep.tightDistractors,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptivePotionRatioRound(action.seed, 0, startStaircase.level, []),
        ];
      } else {
        const generated = generatePotionRatioSession(action.seed, state.difficulty);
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
          ? stepPotionRatioAdaptiveStaircase(state.staircase, isCorrect)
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
          chosenIndex: action.optionIndex,
          correctIndex: round.correctIndex,
          answerDisplay: formatOptionDisplay(round.answerDrops, round.targetIngredients),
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
          ? stepPotionRatioAdaptiveStaircase(state.staircase, false)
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
          answerDisplay: formatOptionDisplay(round.answerDrops, round.targetIngredients),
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
        const nextAdaptiveRound = generateAdaptivePotionRatioRound(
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const threePartTotal = Math.max(1, Math.floor(total * 0.3));
      const correctRts = isWin ? [1680, 1920, 1790] : [6400];
      const syntheticStats: PotionRatioSessionStats = {
        score: isWin ? total * 185 : correct * 105,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        timeoutCount: 0,
        threePartCorrect: isWin ? threePartTotal : 0,
        threePartTotal,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        correctReactionTimesMs: correctRts,
        meanCorrectRtMs: meanOf(correctRts),
        accuracy: clamp01(correct / total),
      };

      const forcedLevel = isWin ? POTION_RATIO_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStepCfg = getPotionRatioAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: forcedStepCfg.roundLimitMs,
              types: forcedStepCfg.types,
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
            ? createPotionRatioStaircase(forcedLevel)
            : state.staircase,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.18,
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
      return assertExhaustive(action, `${GAME_ID}:potionRatioReducer`);
  }
}
