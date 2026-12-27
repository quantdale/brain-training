/**
 * Prism Trio — exact mathematical SET card-trio completion engine.
 *
 * Every prism card is a point in the 4-attribute ternary space Z_3^4:
 *   - shape: 'diamond' | 'circle' | 'triangle'
 *   - count: 1 | 2 | 3
 *   - fill:  'solid' | 'striped' | 'hollow'
 *   - color: 0 (Teal, solid border) | 1 (Amber, dashed border) | 2 (Violet, double-dot badge)
 *
 * Given any two distinct cards (cardA, cardB), the unique third card cardC
 * completing a valid SET satisfies `c_i = (3 - ((a_i + b_i) % 3)) % 3` in every
 * attribute (all 3 identical OR all 3 distinct).
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

type PrismRng = ReturnType<typeof createRng>;

export const GAME_ID = 'logic-set-trio';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type TernaryAttr = 0 | 1 | 2;
export type PrismShape = 'diamond' | 'circle' | 'triangle';
export type PrismCount = 1 | 2 | 3;
export type PrismFill = 'solid' | 'striped' | 'hollow';
export type PrismColor = 0 | 1 | 2;

export type PrismTuple = readonly [TernaryAttr, TernaryAttr, TernaryAttr, TernaryAttr];

export interface PrismCard {
  readonly shape: PrismShape;
  readonly count: PrismCount;
  readonly fill: PrismFill;
  readonly color: PrismColor;
}

export const PRISM_SHAPES: readonly [PrismShape, PrismShape, PrismShape] = [
  'diamond',
  'circle',
  'triangle',
] as const;

export const PRISM_COUNTS: readonly [PrismCount, PrismCount, PrismCount] = [1, 2, 3] as const;

export const PRISM_FILLS: readonly [PrismFill, PrismFill, PrismFill] = [
  'solid',
  'striped',
  'hollow',
] as const;

export const PRISM_COLORS: readonly [PrismColor, PrismColor, PrismColor] = [0, 1, 2] as const;

export type PrismColorBorderCue = 'solid' | 'dashed' | 'double-dot';

export interface PrismColorSpec {
  readonly id: PrismColor;
  readonly name: string;
  readonly hex: string;
  readonly darkHex: string;
  readonly borderCue: PrismColorBorderCue;
  readonly cueLabel: string;
}

/** Colorblind-safe color specs with distinct non-color frame cues. */
export const PRISM_COLOR_SPECS: Readonly<Record<PrismColor, PrismColorSpec>> = {
  0: {
    id: 0,
    name: 'Teal',
    hex: '#0D9488',
    darkHex: '#14B8A6',
    borderCue: 'solid',
    cueLabel: 'solid border',
  },
  1: {
    id: 1,
    name: 'Amber',
    hex: '#D97706',
    darkHex: '#F59E0B',
    borderCue: 'dashed',
    cueLabel: 'dashed border',
  },
  2: {
    id: 2,
    name: 'Violet',
    hex: '#7C3AED',
    darkHex: '#A78BFA',
    borderCue: 'double-dot',
    cueLabel: 'double-dot badge',
  },
};

export const SHAPE_LABELS: Readonly<Record<PrismShape, string>> = {
  diamond: 'Diamond',
  circle: 'Circle',
  triangle: 'Triangle',
};

export const FILL_LABELS: Readonly<Record<PrismFill, string>> = {
  solid: 'Solid',
  striped: 'Striped',
  hollow: 'Hollow',
};

const ATTR_NAMES: readonly [string, string, string, string] = [
  'shape',
  'count',
  'fill',
  'color',
];

/**
 * Compute the unique ternary attribute completing a SET with `(a, b)`:
 * returns `a` when `a === b` (all-same), or the unique remaining value in `{0, 1, 2}`
 * when `a !== b` (all-different).
 */
export function completeSetAttr(a: TernaryAttr, b: TernaryAttr): TernaryAttr {
  return ((3 - ((a + b) % 3)) % 3) as TernaryAttr;
}

export function cardToTuple(card: PrismCard): PrismTuple {
  const shapeIdx = PRISM_SHAPES.indexOf(card.shape) as TernaryAttr;
  const countIdx = (card.count - 1) as TernaryAttr;
  const fillIdx = PRISM_FILLS.indexOf(card.fill) as TernaryAttr;
  const colorIdx = card.color as TernaryAttr;
  return [shapeIdx, countIdx, fillIdx, colorIdx];
}

export function tupleToCard(tuple: PrismTuple): PrismCard {
  return {
    shape: PRISM_SHAPES[tuple[0]],
    count: PRISM_COUNTS[tuple[1]],
    fill: PRISM_FILLS[tuple[2]],
    color: PRISM_COLORS[tuple[3]],
  };
}

/** Canonical collision-free signature across all 4 prism card attributes. */
export function cardSignature(card: PrismCard): string {
  return `${card.shape}:${card.count}:${card.fill}:${card.color}`;
}

export function cardsEqual(a: PrismCard, b: PrismCard): boolean {
  return (
    a.shape === b.shape &&
    a.count === b.count &&
    a.fill === b.fill &&
    a.color === b.color
  );
}

/** Number of attributes (0..4) where cards `a` and `b` differ. */
export function cardHammingDistance(a: PrismCard, b: PrismCard): number {
  let diff = 0;
  if (a.shape !== b.shape) diff += 1;
  if (a.count !== b.count) diff += 1;
  if (a.fill !== b.fill) diff += 1;
  if (a.color !== b.color) diff += 1;
  return diff;
}

/**
 * Given any two cards `cardA` and `cardB`, compute the unique third card `cardC`
 * that completes a mathematical SET attribute-by-attribute.
 */
export function computeUniqueThirdCard(a: PrismCard, b: PrismCard): PrismCard {
  const ta = cardToTuple(a);
  const tb = cardToTuple(b);
  return tupleToCard([
    completeSetAttr(ta[0], tb[0]),
    completeSetAttr(ta[1], tb[1]),
    completeSetAttr(ta[2], tb[2]),
    completeSetAttr(ta[3], tb[3]),
  ]);
}

/**
 * Returns `true` iff `(a, b, c)` are 3 pairwise-distinct prism cards whose 4
 * ternary attributes are each all-same or all-different (`(a_i + b_i + c_i) % 3 === 0`).
 */
export function isValidSetTrio(a: PrismCard, b: PrismCard, c: PrismCard): boolean {
  if (cardsEqual(a, b) || cardsEqual(b, c) || cardsEqual(a, c)) {
    return false;
  }
  const ta = cardToTuple(a);
  const tb = cardToTuple(b);
  const tc = cardToTuple(c);
  for (let i = 0; i < 4; i += 1) {
    if ((ta[i] + tb[i] + tc[i]) % 3 !== 0) {
      return false;
    }
  }
  return true;
}

export function countVaryingAttributes(a: PrismCard, b: PrismCard): number {
  return cardHammingDistance(a, b);
}

export function describeSetRule(cardA: PrismCard, cardB: PrismCard): string {
  const ta = cardToTuple(cardA);
  const tb = cardToTuple(cardB);
  const sameAttrs: string[] = [];
  const diffAttrs: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    if (ta[i] === tb[i]) {
      sameAttrs.push(ATTR_NAMES[i]);
    } else {
      diffAttrs.push(ATTR_NAMES[i]);
    }
  }
  const joinList = (items: readonly string[]): string => {
    if (items.length <= 1) return items[0] ?? '';
    if (items.length === 2) return `${items[0]} & ${items[1]}`;
    return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`;
  };
  if (sameAttrs.length === 0) {
    return 'All 4 attributes differ across the trio: shape, count, fill & color.';
  }
  return `Same ${joinList(sameAttrs)}; all-different ${joinList(diffAttrs)}.`;
}

export interface PrismAdaptiveLevelConfig {
  readonly level: number;
  readonly varyingAttrs: 2 | 3 | 4;
  readonly strictOneAttrOff: boolean;
  readonly oneAttrOffCount: 1 | 2 | 3;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const PRISM_ADAPTIVE_START_LEVEL = 2;

export const PRISM_STAIRCASE_CONFIG: StaircaseConfig = {
  rule: '2-up-1-down',
  maxTier: 6,
};

/**
 * 7-level 2-up / 1-down adaptive staircase (`0..6`, starting at level 2):
 *  - levels 0..1: 2 varying attributes, 1–2 attr-off distractors
 *  - level 2:     3 varying attributes, 1–2 attr-off distractors
 *  - level 3:     3 varying attributes, strict 1-attr-off lures
 *  - levels 4..6: 4 varying attributes, strict 1-attr-off lures + faster clock
 */
export const PRISM_ADAPTIVE_LEVELS: readonly PrismAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    varyingAttrs: 2,
    strictOneAttrOff: false,
    oneAttrOffCount: 1,
    roundLimitMs: 18000,
    challengeRating: 0.22,
  },
  {
    level: 1,
    varyingAttrs: 2,
    strictOneAttrOff: false,
    oneAttrOffCount: 1,
    roundLimitMs: 16500,
    challengeRating: 0.34,
  },
  {
    level: 2,
    varyingAttrs: 3,
    strictOneAttrOff: false,
    oneAttrOffCount: 2,
    roundLimitMs: 15000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    varyingAttrs: 3,
    strictOneAttrOff: true,
    oneAttrOffCount: 3,
    roundLimitMs: 13800,
    challengeRating: 0.58,
  },
  {
    level: 4,
    varyingAttrs: 4,
    strictOneAttrOff: true,
    oneAttrOffCount: 3,
    roundLimitMs: 12600,
    challengeRating: 0.70,
  },
  {
    level: 5,
    varyingAttrs: 4,
    strictOneAttrOff: true,
    oneAttrOffCount: 3,
    roundLimitMs: 11500,
    challengeRating: 0.82,
  },
  {
    level: 6,
    varyingAttrs: 4,
    strictOneAttrOff: true,
    oneAttrOffCount: 3,
    roundLimitMs: 10500,
    challengeRating: 0.94,
  },
]);

export function getPrismAdaptiveLevel(level: number): PrismAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(PRISM_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return PRISM_ADAPTIVE_LEVELS[clamped];
}

export function createInitialPrismStaircase(
  startLevel = PRISM_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, PRISM_STAIRCASE_CONFIG);
}

export function stepPrismStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computePrismAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getPrismAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getPrismAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundLimitMs: number;
  readonly tierSchedule: readonly number[];
  readonly challengeRating: number;
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundLimitMs: 18000,
        tierSchedule: [0, 0, 0, 1, 1, 1, 2, 2],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundLimitMs: 15000,
        tierSchedule: [0, 1, 1, 2, 2, 2, 3, 3, 4, 4],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundLimitMs: 12600,
        tierSchedule: [2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundLimitMs: 10500,
        tierSchedule: [3, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 6],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 10,
        roundLimitMs: getPrismAdaptiveLevel(PRISM_ADAPTIVE_START_LEVEL).roundLimitMs,
        tierSchedule: [PRISM_ADAPTIVE_START_LEVEL],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

export interface PrismRound {
  readonly index: number;
  readonly tierLevel: number;
  readonly varyingCount: 2 | 3 | 4;
  readonly cardA: PrismCard;
  readonly cardB: PrismCard;
  readonly solution: PrismCard;
  readonly options: readonly [PrismCard, PrismCard, PrismCard, PrismCard];
  readonly expectedIndex: number;
  readonly expectedSignature: string;
  readonly ruleExplanation: string;
  readonly roundLimitMs: number;
}

function buildOneAttrOffPool(
  rng: PrismRng,
  cardA: PrismCard,
  cardB: PrismCard,
  cardC: PrismCard,
): PrismCard[] {
  const ta = cardToTuple(cardA);
  const tb = cardToTuple(cardB);
  const tc = cardToTuple(cardC);
  const varyingLures: PrismCard[] = [];
  const constantLures: PrismCard[] = [];

  for (let attrIdx = 0; attrIdx < 4; attrIdx += 1) {
    const isVarying = ta[attrIdx] !== tb[attrIdx];
    for (const delta of [1, 2] as const) {
      const nextTuple: [TernaryAttr, TernaryAttr, TernaryAttr, TernaryAttr] = [
        tc[0],
        tc[1],
        tc[2],
        tc[3],
      ];
      nextTuple[attrIdx] = ((tc[attrIdx] + delta) % 3) as TernaryAttr;
      const candidate = tupleToCard(nextTuple);
      if (isVarying) {
        varyingLures.push(candidate);
      } else {
        constantLures.push(candidate);
      }
    }
  }

  return [...rng.shuffle(varyingLures), ...rng.shuffle(constantLures)];
}

function buildTwoAttrOffPool(rng: PrismRng, cardC: PrismCard): PrismCard[] {
  const tc = cardToTuple(cardC);
  const pool: PrismCard[] = [];
  for (let i = 0; i < 4; i += 1) {
    for (let j = i + 1; j < 4; j += 1) {
      for (const di of [1, 2] as const) {
        for (const dj of [1, 2] as const) {
          const nextTuple: [TernaryAttr, TernaryAttr, TernaryAttr, TernaryAttr] = [
            tc[0],
            tc[1],
            tc[2],
            tc[3],
          ];
          nextTuple[i] = ((tc[i] + di) % 3) as TernaryAttr;
          nextTuple[j] = ((tc[j] + dj) % 3) as TernaryAttr;
          pool.push(tupleToCard(nextTuple));
        }
      }
    }
  }
  return rng.shuffle(pool);
}

function buildDistractors(
  rng: PrismRng,
  cardA: PrismCard,
  cardB: PrismCard,
  solution: PrismCard,
  stepCfg: PrismAdaptiveLevelConfig,
): readonly [PrismCard, PrismCard, PrismCard] {
  const forbidden = new Set<string>([
    cardSignature(cardA),
    cardSignature(cardB),
    cardSignature(solution),
  ]);
  const distractors: PrismCard[] = [];

  const tryAdd = (candidate: PrismCard): boolean => {
    if (distractors.length >= 3) return false;
    const sig = cardSignature(candidate);
    if (forbidden.has(sig)) return false;
    // Mathematical guarantee: only `solution` can form a valid SET with (cardA, cardB).
    if (isValidSetTrio(cardA, cardB, candidate)) return false;
    forbidden.add(sig);
    distractors.push(candidate);
    return true;
  };

  const oneOffPool = buildOneAttrOffPool(rng, cardA, cardB, solution);
  const twoOffPool = buildTwoAttrOffPool(rng, solution);

  if (stepCfg.strictOneAttrOff) {
    for (const cand of oneOffPool) {
      tryAdd(cand);
      if (distractors.length >= 3) break;
    }
  } else {
    let oneAdded = 0;
    for (const cand of oneOffPool) {
      if (oneAdded >= stepCfg.oneAttrOffCount) break;
      if (tryAdd(cand)) oneAdded += 1;
    }
    for (const cand of twoOffPool) {
      tryAdd(cand);
      if (distractors.length >= 3) break;
    }
    for (const cand of oneOffPool) {
      tryAdd(cand);
      if (distractors.length >= 3) break;
    }
  }

  if (distractors.length !== 3) {
    throw new Error(`${GAME_ID}: failed to assemble 3 distinct distractor cards`);
  }

  return [distractors[0], distractors[1], distractors[2]];
}

/**
 * Generate a deterministic, zero-ambiguity Prism Trio round at the requested tier (0..6).
 */
export function generatePrismRound(
  seed: string,
  roundIndex: number,
  tierLevel: number,
  namespace: string = 'fixed',
): PrismRound {
  const stepCfg = getPrismAdaptiveLevel(tierLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${namespace}::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const tupleA: [TernaryAttr, TernaryAttr, TernaryAttr, TernaryAttr] = [
    rng.nextInt(3) as TernaryAttr,
    rng.nextInt(3) as TernaryAttr,
    rng.nextInt(3) as TernaryAttr,
    rng.nextInt(3) as TernaryAttr,
  ];

  const varyingIndices = new Set<number>(
    rng.shuffle([0, 1, 2, 3]).slice(0, stepCfg.varyingAttrs),
  );

  const tupleB: [TernaryAttr, TernaryAttr, TernaryAttr, TernaryAttr] = [
    tupleA[0],
    tupleA[1],
    tupleA[2],
    tupleA[3],
  ];

  for (const idx of varyingIndices) {
    const delta = (rng.nextInt(2) + 1) as 1 | 2;
    tupleB[idx] = ((tupleA[idx] + delta) % 3) as TernaryAttr;
  }

  const cardA = tupleToCard(tupleA);
  const cardB = tupleToCard(tupleB);
  const solution = computeUniqueThirdCard(cardA, cardB);

  const [d0, d1, d2] = buildDistractors(rng, cardA, cardB, solution, stepCfg);
  const shuffled = rng.shuffle([solution, d0, d1, d2]);
  const expectedSignature = cardSignature(solution);
  const expectedIndex = shuffled.findIndex(
    (card) => cardSignature(card) === expectedSignature,
  );

  if (expectedIndex < 0 || expectedIndex > 3) {
    throw new Error(`${GAME_ID}: unique SET solution missing from option cards`);
  }

  return {
    index: roundIndex,
    tierLevel: stepCfg.level,
    varyingCount: stepCfg.varyingAttrs,
    cardA,
    cardB,
    solution,
    options: [shuffled[0], shuffled[1], shuffled[2], shuffled[3]],
    expectedIndex,
    expectedSignature,
    ruleExplanation: describeSetRule(cardA, cardB),
    roundLimitMs: stepCfg.roundLimitMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptivePrismRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): PrismRound {
  return generatePrismRound(seed, roundIndex, adaptiveLevel, 'adaptive');
}

/**
 * Deterministic seeded generator for a full non-adaptive Prism Trio session.
 */
export function generatePrismSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly PrismRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: PrismRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    const tier =
      config.tierSchedule[Math.min(i, config.tierSchedule.length - 1)] ??
      PRISM_ADAPTIVE_START_LEVEL;
    rounds.push(generatePrismRound(seed, i, tier, level));
  }
  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly expectedIndex: number;
  readonly ruleExplanation: string;
  readonly pointsEarned: number;
  readonly rtMs: number | null;
}

export interface PrismSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly correctRtMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
}

export type PrismTrioPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface PrismTrioState {
  readonly phase: PrismTrioPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly PrismRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: PrismSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type PrismTrioAction =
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

export function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round(sum / values.length);
}

export function createEmptyStats(): PrismSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    streak: 0,
    maxStreak: 0,
    correctRtMs: [],
    meanCorrectRtMs: null,
  };
}

export function computePointsForCorrectRound(
  round: PrismRound,
  rtMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - rtMs / Math.max(1, round.roundLimitMs));
  const base = 100;
  const tierBonus = round.tierLevel * 20;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + tierBonus + speedBonus + streakBonus;
}

export interface PrismSessionSummary {
  readonly accuracy: number;
  readonly meanCorrectRtMs: number | null;
  readonly maxStreak: number;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: PrismSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): PrismSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const meanCorrectRtMs = stats.meanCorrectRtMs;

  if (forcedNormalized !== null) {
    return {
      accuracy,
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
    meanCorrectRtMs,
    maxStreak: stats.maxStreak,
    normalizedResult,
  };
}

export function createInitialPrismTrioState(): PrismTrioState {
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
    staircase: createInitialPrismStaircase(PRISM_ADAPTIVE_START_LEVEL),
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
  stats: PrismSessionStats,
  correct: boolean,
  timedOut: boolean,
  rtMs: number | null,
  pointsEarned: number,
): PrismSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const nextCorrectRtMs =
    correct && rtMs !== null ? [...stats.correctRtMs, rtMs] : stats.correctRtMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    correctRtMs: nextCorrectRtMs,
    meanCorrectRtMs: meanOf(nextCorrectRtMs),
  };
}

export function prismTrioReducer(
  state: PrismTrioState,
  action: PrismTrioAction,
): PrismTrioState {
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
      const startStaircase = createInitialPrismStaircase(PRISM_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly PrismRound[];
      if (isAdaptive) {
        const startStep = getPrismAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundLimitMs: startStep.roundLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptivePrismRound(action.seed, 0, startStaircase.level)];
      } else {
        const generated = generatePrismSession(action.seed, state.difficulty);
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
      const rtMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.optionIndex === round.expectedIndex;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, rtMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepPrismStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getPrismAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundLimitMs: stepCfg.roundLimitMs,
                challengeRating: computePrismAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(state.stats, isCorrect, false, rtMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenIndex: action.optionIndex,
          expectedIndex: round.expectedIndex,
          ruleExplanation: round.ruleExplanation,
          pointsEarned,
          rtMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepPrismStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getPrismAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundLimitMs: stepCfg.roundLimitMs,
                challengeRating: computePrismAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenIndex: null,
          expectedIndex: round.expectedIndex,
          ruleExplanation: round.ruleExplanation,
          pointsEarned: 0,
          rtMs: null,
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
        const nextAdaptiveRound = generateAdaptivePrismRound(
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
      const syntheticRt = isWin ? [2400, 2700, 2200] : [9200, 10800];
      const syntheticStats: PrismSessionStats = {
        score: isWin ? total * 220 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        timeoutCount: 0,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        correctRtMs: syntheticRt,
        meanCorrectRtMs: meanOf(syntheticRt),
      };
      const forcedLevel = isWin ? PRISM_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getPrismAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: forcedStep.roundLimitMs,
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
            ? createInitialPrismStaircase(forcedLevel)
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
      return assertExhaustive(action, `${GAME_ID}:prismTrioReducer`);
  }
}
