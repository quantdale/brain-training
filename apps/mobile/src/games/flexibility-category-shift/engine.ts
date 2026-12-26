/**
 * Facet Shift — deterministic 3-Dimensional Shifting Comparison engine.
 *
 * Each trial displays two sculpted Aurora relic cards carrying three
 * colorblind-safe visual dimensions:
 *  - `shape`: `'circle' | 'triangle' | 'diamond' | 'star'`
 *  - `count`: `1 | 2 | 3`
 *  - `fill`:  `'solid' | 'striped' | 'hollow'`
 *
 * The player taps `SAME` or `DIFFERENT` judging ONLY the active dimension
 * (`shape`, `count`, or `fill`) while ignoring conflicting lures on the two
 * inactive dimensions. Adaptive mode drives a true 7-tier 3-up / 1-down
 * staircase via `@/sdk/adaptive`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import {
  challengeRatingForDifficulty,
  clamp01,
} from '@/components/game-host/studio-persist';

export const GAME_ID = 'flexibility-category-shift';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type CardShape = 'circle' | 'triangle' | 'diamond' | 'star';
export type CardCount = 1 | 2 | 3;
export type CardFill = 'solid' | 'striped' | 'hollow';
export type FacetDimension = 'shape' | 'count' | 'fill';
export type MatchChoice = 'same' | 'different';

export const CARD_SHAPES: readonly CardShape[] = Object.freeze([
  'circle',
  'triangle',
  'diamond',
  'star',
]);

export const CARD_COUNTS: readonly CardCount[] = Object.freeze([1, 2, 3]);

export const CARD_FILLS: readonly CardFill[] = Object.freeze([
  'solid',
  'striped',
  'hollow',
]);

export const ALL_DIMENSIONS: readonly FacetDimension[] = Object.freeze([
  'shape',
  'count',
  'fill',
]);

export const TWO_DIMENSIONS: readonly FacetDimension[] = Object.freeze([
  'shape',
  'count',
]);

export const MATCH_CHOICES: readonly MatchChoice[] = Object.freeze([
  'same',
  'different',
]);

export interface RelicCard {
  readonly shape: CardShape;
  readonly count: CardCount;
  readonly fill: CardFill;
}

export interface FacetShiftRound {
  readonly index: number;
  readonly dimension: FacetDimension;
  /** True when the active dimension changed relative to the immediately preceding trial. */
  readonly isRuleSwitch: boolean;
  /** True when `index > 0` and the active dimension stayed the same as the preceding trial. */
  readonly isStay: boolean;
  readonly leftCard: RelicCard;
  readonly rightCard: RelicCard;
  /** Canonical answer judging ONLY `dimension`. */
  readonly expectedChoice: MatchChoice;
  /** Number of inactive dimensions whose match-status opposes `expectedChoice`. */
  readonly inactiveConflictCount: 0 | 1 | 2;
  /** True when BOTH inactive dimensions oppose the active dimension (maximum lure). */
  readonly isHighConflict: boolean;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly dimensions: readonly FacetDimension[];
  /** Fixed switch cadence (every N trials) when non-null; otherwise `switchRate` governs switches. */
  readonly switchEvery: number | null;
  readonly switchRate: number | null;
  readonly roundTimeMs: number;
  readonly highConflictRate: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenChoice: MatchChoice | null;
  readonly expectedChoice: MatchChoice;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface FacetShiftStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly switchCorrect: number;
  readonly switchTotal: number;
  readonly stayCorrect: number;
  readonly stayTotal: number;
  readonly highConflictCorrect: number;
  readonly highConflictTotal: number;
  readonly shapeCorrect: number;
  readonly shapeTotal: number;
  readonly countCorrect: number;
  readonly countTotal: number;
  readonly fillCorrect: number;
  readonly fillTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly switchCorrectReactionTimesMs: readonly number[];
  readonly stayCorrectReactionTimesMs: readonly number[];
}

export type FacetShiftPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface FacetAdaptiveLevelConfig {
  readonly level: number;
  readonly dimensions: readonly FacetDimension[];
  readonly switchEvery: number | null;
  readonly switchRate: number | null;
  readonly roundTimeMs: number;
  readonly highConflictRate: number;
  readonly challengeRating: number;
}

export const FACET_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-tier 3-up / 1-down dynamic adaptive staircase for Facet Shift.
 * Scales active dimensions (2 -> 3), rule-switch cadence/rate, response window,
 * and high-conflict lure density.
 */
export const FACET_ADAPTIVE_LEVELS: readonly FacetAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    dimensions: TWO_DIMENSIONS,
    switchEvery: 6,
    switchRate: null,
    roundTimeMs: 3200,
    highConflictRate: 0.25,
    challengeRating: 0.16,
  },
  {
    level: 1,
    dimensions: TWO_DIMENSIONS,
    switchEvery: 4,
    switchRate: null,
    roundTimeMs: 2800,
    highConflictRate: 0.35,
    challengeRating: 0.30,
  },
  {
    level: 2,
    dimensions: ALL_DIMENSIONS,
    switchEvery: 4,
    switchRate: null,
    roundTimeMs: 2600,
    highConflictRate: 0.45,
    challengeRating: 0.46,
  },
  {
    level: 3,
    dimensions: ALL_DIMENSIONS,
    switchEvery: null,
    switchRate: 0.38,
    roundTimeMs: 2350,
    highConflictRate: 0.56,
    challengeRating: 0.62,
  },
  {
    level: 4,
    dimensions: ALL_DIMENSIONS,
    switchEvery: null,
    switchRate: 0.50,
    roundTimeMs: 2100,
    highConflictRate: 0.74,
    challengeRating: 0.76,
  },
  {
    level: 5,
    dimensions: ALL_DIMENSIONS,
    switchEvery: null,
    switchRate: 0.62,
    roundTimeMs: 1880,
    highConflictRate: 0.84,
    challengeRating: 0.88,
  },
  {
    level: 6,
    dimensions: ALL_DIMENSIONS,
    switchEvery: null,
    switchRate: 0.72,
    roundTimeMs: 1680,
    highConflictRate: 0.94,
    challengeRating: 1.00,
  },
]);

export const FACET_STAIRCASE_CONFIG = Object.freeze({
  rule: '3-up-1-down' as const,
  maxTier: FACET_ADAPTIVE_LEVELS.length - 1,
});

export interface FacetShiftState {
  readonly phase: FacetShiftPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly FacetShiftRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: FacetShiftStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevel: number;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type FacetShiftAction =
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
  | { readonly type: 'answer'; readonly choice: MatchChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function oppositeChoice(choice: MatchChoice): MatchChoice {
  return choice === 'same' ? 'different' : 'same';
}

export function choiceLabel(choice: MatchChoice): string {
  return choice === 'same' ? 'Same' : 'Different';
}

export function dimensionTitle(dimension: FacetDimension): string {
  switch (dimension) {
    case 'shape':
      return 'MATCH SHAPE?';
    case 'count':
      return 'MATCH COUNT?';
    case 'fill':
      return 'MATCH FILL?';
  }
}

export function dimensionShortLabel(dimension: FacetDimension): string {
  switch (dimension) {
    case 'shape':
      return 'Shape';
    case 'count':
      return 'Count';
    case 'fill':
      return 'Fill';
  }
}

export function shapeLabel(shape: CardShape): string {
  switch (shape) {
    case 'circle':
      return 'Circle';
    case 'triangle':
      return 'Triangle';
    case 'diamond':
      return 'Diamond';
    case 'star':
      return 'Star';
  }
}

export function fillLabel(fill: CardFill): string {
  switch (fill) {
    case 'solid':
      return 'Solid';
    case 'striped':
      return 'Striped';
    case 'hollow':
      return 'Hollow';
  }
}

export function cardSummaryLabel(card: RelicCard): string {
  const plural = card.count === 1 ? '' : 's';
  return `${card.count} ${fillLabel(card.fill)} ${shapeLabel(card.shape)}${plural}`;
}

export function cardsMatchOnDimension(
  left: RelicCard,
  right: RelicCard,
  dimension: FacetDimension,
): boolean {
  switch (dimension) {
    case 'shape':
      return left.shape === right.shape;
    case 'count':
      return left.count === right.count;
    case 'fill':
      return left.fill === right.fill;
  }
}

export function expectedChoiceFor(
  left: RelicCard,
  right: RelicCard,
  dimension: FacetDimension,
): MatchChoice {
  return cardsMatchOnDimension(left, right, dimension) ? 'same' : 'different';
}

export function countInactiveConflicts(
  left: RelicCard,
  right: RelicCard,
  dimension: FacetDimension,
): 0 | 1 | 2 {
  const activeMatches = cardsMatchOnDimension(left, right, dimension);
  let conflicts = 0;
  for (let i = 0; i < ALL_DIMENSIONS.length; i += 1) {
    const dim = ALL_DIMENSIONS[i];
    if (dim === dimension) continue;
    const dimMatches = cardsMatchOnDimension(left, right, dim);
    if (dimMatches !== activeMatches) {
      conflicts += 1;
    }
  }
  return conflicts as 0 | 1 | 2;
}

export function getFacetAdaptiveLevel(level: number): FacetAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(FACET_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return FACET_ADAPTIVE_LEVELS[clamped];
}

export function createFacetStaircase(
  initialLevel = FACET_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, FACET_STAIRCASE_CONFIG);
}

/**
 * Step the shared SDK 3-up / 1-down staircase on each resolved adaptive trial.
 */
export function stepFacetAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeFacetAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getFacetAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getFacetAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 16,
        dimensions: TWO_DIMENSIONS,
        switchEvery: 5,
        switchRate: null,
        roundTimeMs: 3100,
        highConflictRate: 0.25,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 20,
        dimensions: ALL_DIMENSIONS,
        switchEvery: null,
        switchRate: 0.36,
        roundTimeMs: 2550,
        highConflictRate: 0.50,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 22,
        dimensions: ALL_DIMENSIONS,
        switchEvery: null,
        switchRate: 0.52,
        roundTimeMs: 2100,
        highConflictRate: 0.74,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 26,
        dimensions: ALL_DIMENSIONS,
        switchEvery: null,
        switchRate: 0.68,
        roundTimeMs: 1720,
        highConflictRate: 0.90,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 20,
        dimensions: ALL_DIMENSIONS,
        switchEvery: 4,
        switchRate: null,
        roundTimeMs: 2600,
        highConflictRate: 0.45,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

function pickDifferent<T>(
  rng: ReturnType<typeof createRng>,
  pool: readonly T[],
  exclude: T,
): T {
  const candidates = pool.filter((item) => item !== exclude);
  return rng.pick(candidates);
}

function buildRelicCardPair(
  rng: ReturnType<typeof createRng>,
  dimension: FacetDimension,
  expectedChoice: MatchChoice,
  wantHighConflict: boolean,
): { readonly leftCard: RelicCard; readonly rightCard: RelicCard } {
  const leftCard: RelicCard = {
    shape: rng.pick(CARD_SHAPES),
    count: rng.pick(CARD_COUNTS),
    fill: rng.pick(CARD_FILLS),
  };

  const activeMatches = expectedChoice === 'same';
  const inactiveDims = ALL_DIMENSIONS.filter((dim) => dim !== dimension);

  // For each dimension, decide whether rightCard should match leftCard.
  const matchFlags: Record<FacetDimension, boolean> = {
    shape: false,
    count: false,
    fill: false,
  };
  matchFlags[dimension] = activeMatches;

  if (wantHighConflict) {
    // High-conflict lure: BOTH inactive dimensions oppose the active dimension.
    matchFlags[inactiveDims[0]] = !activeMatches;
    matchFlags[inactiveDims[1]] = !activeMatches;
  } else {
    // Moderate/low conflict: 0 or 1 inactive dimensions oppose the active dimension.
    const conflictCount = rng.next() < 0.6 ? 1 : 0;
    if (conflictCount === 0) {
      matchFlags[inactiveDims[0]] = activeMatches;
      matchFlags[inactiveDims[1]] = activeMatches;
    } else {
      const conflictIdx = rng.next() < 0.5 ? 0 : 1;
      matchFlags[inactiveDims[conflictIdx]] = !activeMatches;
      matchFlags[inactiveDims[1 - conflictIdx]] = activeMatches;
    }
  }

  const rightCard: RelicCard = {
    shape: matchFlags.shape
      ? leftCard.shape
      : pickDifferent(rng, CARD_SHAPES, leftCard.shape),
    count: matchFlags.count
      ? leftCard.count
      : pickDifferent(rng, CARD_COUNTS, leftCard.count),
    fill: matchFlags.fill
      ? leftCard.fill
      : pickDifferent(rng, CARD_FILLS, leftCard.fill),
  };

  return { leftCard, rightCard };
}

function trailingDimensionRunLength(previousRounds: readonly FacetShiftRound[]): number {
  if (previousRounds.length === 0) return 0;
  const lastDim = previousRounds[previousRounds.length - 1].dimension;
  let run = 0;
  for (let i = previousRounds.length - 1; i >= 0; i -= 1) {
    if (previousRounds[i].dimension === lastDim) {
      run += 1;
    } else {
      break;
    }
  }
  return run;
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 * Keeps SAME / DIFFERENT balanced (~50/50), prevents 3+ identical expected taps
 * in a row, and obeys the active tier's dimension set and switch cadence/rate.
 */
export function generateAdaptiveFacetShiftRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly FacetShiftRound[],
): FacetShiftRound {
  const stepCfg = getFacetAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;

  let dimension: FacetDimension;
  let isRuleSwitch: boolean;
  let isStay: boolean;

  if (roundIndex === 0 || prev === null) {
    dimension = 'shape';
    isRuleSwitch = false;
    isStay = false;
  } else {
    const prevAllowed = stepCfg.dimensions.includes(prev.dimension);
    const switchesSoFar = previousRounds.filter((r) => r.isRuleSwitch).length;
    const staysSoFar = previousRounds.filter((r) => r.isStay).length;

    if (!prevAllowed) {
      isRuleSwitch = true;
    } else if (stepCfg.switchEvery !== null) {
      const runLen = trailingDimensionRunLength(previousRounds);
      isRuleSwitch = runLen >= stepCfg.switchEvery;
    } else {
      const rate = stepCfg.switchRate ?? 0.5;
      if (roundIndex === 3 && switchesSoFar === 0) {
        isRuleSwitch = true;
      } else if (roundIndex === 4 && staysSoFar === 0) {
        isRuleSwitch = false;
      } else {
        isRuleSwitch = rng.next() < rate;
      }
    }

    isStay = !isRuleSwitch;
    if (isRuleSwitch) {
      const otherDims = stepCfg.dimensions.filter((d) => d !== prev.dimension);
      dimension = rng.pick(otherDims);
    } else {
      dimension = prev.dimension;
    }
  }

  // Keep SAME / DIFFERENT balanced around 50/50 and cap identical answer streaks at 2.
  const sameSoFar = previousRounds.filter((r) => r.expectedChoice === 'same').length;
  const diffSoFar = previousRounds.length - sameSoFar;
  const sameProbability =
    sameSoFar > diffSoFar ? 0.34 : diffSoFar > sameSoFar ? 0.66 : 0.5;
  let expectedChoice: MatchChoice =
    rng.next() < sameProbability ? 'same' : 'different';

  if (
    prev !== null &&
    prev2 !== null &&
    prev.expectedChoice === prev2.expectedChoice &&
    expectedChoice === prev.expectedChoice
  ) {
    expectedChoice = oppositeChoice(prev.expectedChoice);
  }

  const highConflictSoFar = previousRounds.filter((r) => r.isHighConflict).length;
  const forceConflict = roundIndex === 2 && highConflictSoFar === 0;
  const wantHighConflict = forceConflict || rng.next() < stepCfg.highConflictRate;

  const { leftCard, rightCard } = buildRelicCardPair(
    rng,
    dimension,
    expectedChoice,
    wantHighConflict,
  );
  const inactiveConflictCount = countInactiveConflicts(leftCard, rightCard, dimension);
  // Brief +220ms orientation margin when the rule switches.
  const timeLimitMs = Math.max(
    1300,
    stepCfg.roundTimeMs + (isRuleSwitch ? 220 : 0),
  );

  return {
    index: roundIndex,
    dimension,
    isRuleSwitch,
    isStay,
    leftCard,
    rightCard,
    expectedChoice: expectedChoiceFor(leftCard, rightCard, dimension),
    inactiveConflictCount,
    isHighConflict: inactiveConflictCount === 2,
    timeLimitMs,
  };
}

/**
 * Deterministic seeded generator for a full fixed-difficulty Facet Shift session.
 * Guarantees exact 50/50 SAME/DIFFERENT balance for even round counts, caps
 * identical consecutive expected choices at 2, and includes both switch/stay
 * trials and high-conflict lures.
 */
export function generateFacetShiftSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly FacetShiftRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: FacetShiftRound[] = [];

  let sameRemaining = Math.floor(config.rounds / 2);
  let diffRemaining = config.rounds - sameRemaining;
  let highConflictGenerated = 0;
  let switchesGenerated = 0;
  let staysGenerated = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    const prev = i > 0 ? rounds[i - 1] : null;
    const prev2 = i > 1 ? rounds[i - 2] : null;
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;

    let dimension: FacetDimension;
    let isRuleSwitch: boolean;
    let isStay: boolean;

    if (i === 0 || prev === null) {
      dimension = 'shape';
      isRuleSwitch = false;
      isStay = false;
    } else if (config.switchEvery !== null) {
      const runLen = trailingDimensionRunLength(rounds);
      isRuleSwitch = runLen >= config.switchEvery;
      isStay = !isRuleSwitch;
      if (isRuleSwitch) {
        const otherDims = config.dimensions.filter((d) => d !== prev.dimension);
        dimension = rng.pick(otherDims);
        switchesGenerated += 1;
      } else {
        dimension = prev.dimension;
        staysGenerated += 1;
      }
    } else {
      const baseRate = config.switchRate ?? 0.4;
      const effectiveRate = Math.min(0.78, baseRate * (0.88 + 0.22 * progress));
      if (i === 3 && switchesGenerated === 0) {
        isRuleSwitch = true;
      } else if (i === 4 && staysGenerated === 0) {
        isRuleSwitch = false;
      } else {
        isRuleSwitch = rng.next() < effectiveRate;
      }
      isStay = !isRuleSwitch;
      if (isRuleSwitch) {
        const otherDims = config.dimensions.filter((d) => d !== prev.dimension);
        dimension = rng.pick(otherDims);
        switchesGenerated += 1;
      } else {
        dimension = prev.dimension;
        staysGenerated += 1;
      }
    }

    // Balanced SAME / DIFFERENT selection respecting remaining quotas and max-2 streak.
    let expectedChoice: MatchChoice;
    const avoidChoice =
      prev !== null && prev2 !== null && prev.expectedChoice === prev2.expectedChoice
        ? prev.expectedChoice
        : null;

    if (sameRemaining === 0) {
      expectedChoice = 'different';
    } else if (diffRemaining === 0) {
      expectedChoice = 'same';
    } else if (avoidChoice === 'same') {
      expectedChoice = 'different';
    } else if (avoidChoice === 'different') {
      expectedChoice = 'same';
    } else {
      const totalLeft = sameRemaining + diffRemaining;
      expectedChoice = rng.next() < sameRemaining / totalLeft ? 'same' : 'different';
    }

    if (expectedChoice === 'same') {
      sameRemaining -= 1;
    } else {
      diffRemaining -= 1;
    }

    const effectiveConflictRate = Math.min(
      0.95,
      config.highConflictRate * (0.9 + 0.18 * progress),
    );
    const mustIncludeConflict = i === config.rounds - 1 && highConflictGenerated === 0;
    const wantHighConflict =
      mustIncludeConflict || rng.next() < effectiveConflictRate;

    const { leftCard, rightCard } = buildRelicCardPair(
      rng,
      dimension,
      expectedChoice,
      wantHighConflict,
    );
    const inactiveConflictCount = countInactiveConflicts(leftCard, rightCard, dimension);
    if (inactiveConflictCount === 2) {
      highConflictGenerated += 1;
    }

    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const baseTimeMs = Math.round(config.roundTimeMs * paceScale);
    const timeLimitMs = Math.max(
      1300,
      baseTimeMs + (isRuleSwitch ? 220 : 0),
    );

    rounds.push({
      index: i,
      dimension,
      isRuleSwitch,
      isStay,
      leftCard,
      rightCard,
      expectedChoice: expectedChoiceFor(leftCard, rightCard, dimension),
      inactiveConflictCount,
      isHighConflict: inactiveConflictCount === 2,
      timeLimitMs,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): FacetShiftStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    switchCorrect: 0,
    switchTotal: 0,
    stayCorrect: 0,
    stayTotal: 0,
    highConflictCorrect: 0,
    highConflictTotal: 0,
    shapeCorrect: 0,
    shapeTotal: 0,
    countCorrect: 0,
    countTotal: 0,
    fillCorrect: 0,
    fillTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    switchCorrectReactionTimesMs: [],
    stayCorrectReactionTimesMs: [],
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
  round: FacetShiftRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const conflictBonus = round.isHighConflict ? 25 : 0;
  const switchBonus = round.isRuleSwitch ? 30 : 0;
  return base + speedBonus + streakBonus + conflictBonus + switchBonus;
}

export interface FacetShiftSessionSummary {
  readonly accuracy: number;
  readonly switchAccuracy: number | null;
  readonly stayAccuracy: number | null;
  readonly highConflictAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly meanSwitchCorrectRtMs: number | null;
  readonly meanStayCorrectRtMs: number | null;
  /** Dimensional shift switch cost: `meanSwitchCorrectRt - meanStayCorrectRt`. */
  readonly switchCostMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: FacetShiftStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): FacetShiftSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const switchAccuracy =
    stats.switchTotal > 0 ? stats.switchCorrect / stats.switchTotal : null;
  const stayAccuracy =
    stats.stayTotal > 0 ? stats.stayCorrect / stats.stayTotal : null;
  const highConflictAccuracy =
    stats.highConflictTotal > 0
      ? stats.highConflictCorrect / stats.highConflictTotal
      : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const meanSwitchCorrectRtMs = meanOf(stats.switchCorrectReactionTimesMs);
  const meanStayCorrectRtMs = meanOf(stats.stayCorrectReactionTimesMs);
  const switchCostMs =
    meanSwitchCorrectRtMs !== null && meanStayCorrectRtMs !== null
      ? meanSwitchCorrectRtMs - meanStayCorrectRtMs
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      switchAccuracy,
      stayAccuracy,
      highConflictAccuracy,
      meanReactionMs,
      meanSwitchCorrectRtMs,
      meanStayCorrectRtMs,
      switchCostMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 420) / Math.max(600, config.roundTimeMs - 420));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;
  const switchScore = switchAccuracy ?? accuracy;

  const normalizedResult = clamp01(
    accuracy * 0.58 + switchScore * 0.16 + speedScore * 0.16 + streakScore * 0.1,
  );

  return {
    accuracy,
    switchAccuracy,
    stayAccuracy,
    highConflictAccuracy,
    meanReactionMs,
    meanSwitchCorrectRtMs,
    meanStayCorrectRtMs,
    switchCostMs,
    normalizedResult,
  };
}

export function createInitialFacetShiftState(): FacetShiftState {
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
    staircase: createFacetStaircase(FACET_ADAPTIVE_START_LEVEL),
    adaptiveLevel: FACET_ADAPTIVE_START_LEVEL,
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
  stats: FacetShiftStats,
  round: FacetShiftRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): FacetShiftStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const switchCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isRuleSwitch
      ? [...stats.switchCorrectReactionTimesMs, reactionMs]
      : stats.switchCorrectReactionTimesMs;
  const stayCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isStay
      ? [...stats.stayCorrectReactionTimesMs, reactionMs]
      : stats.stayCorrectReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    switchCorrect: stats.switchCorrect + (round.isRuleSwitch && correct ? 1 : 0),
    switchTotal: stats.switchTotal + (round.isRuleSwitch ? 1 : 0),
    stayCorrect: stats.stayCorrect + (round.isStay && correct ? 1 : 0),
    stayTotal: stats.stayTotal + (round.isStay ? 1 : 0),
    highConflictCorrect:
      stats.highConflictCorrect + (round.isHighConflict && correct ? 1 : 0),
    highConflictTotal: stats.highConflictTotal + (round.isHighConflict ? 1 : 0),
    shapeCorrect: stats.shapeCorrect + (round.dimension === 'shape' && correct ? 1 : 0),
    shapeTotal: stats.shapeTotal + (round.dimension === 'shape' ? 1 : 0),
    countCorrect: stats.countCorrect + (round.dimension === 'count' && correct ? 1 : 0),
    countTotal: stats.countTotal + (round.dimension === 'count' ? 1 : 0),
    fillCorrect: stats.fillCorrect + (round.dimension === 'fill' && correct ? 1 : 0),
    fillTotal: stats.fillTotal + (round.dimension === 'fill' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    switchCorrectReactionTimesMs,
    stayCorrectReactionTimesMs,
  };
}

function adaptiveConfigForStep(
  base: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getFacetAdaptiveLevel(level);
  return {
    ...base,
    dimensions: stepCfg.dimensions,
    switchEvery: stepCfg.switchEvery,
    switchRate: stepCfg.switchRate,
    roundTimeMs: stepCfg.roundTimeMs,
    highConflictRate: stepCfg.highConflictRate,
    challengeRating: computeFacetAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function facetShiftReducer(
  state: FacetShiftState,
  action: FacetShiftAction,
): FacetShiftState {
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
      const freshStaircase = createFacetStaircase(FACET_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly FacetShiftRound[];

      if (isAdaptive) {
        const startStep = getFacetAdaptiveLevel(FACET_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          dimensions: startStep.dimensions,
          switchEvery: startStep.switchEvery,
          switchRate: startStep.switchRate,
          roundTimeMs: startStep.roundTimeMs,
          highConflictRate: startStep.highConflictRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveFacetShiftRound(
            action.seed,
            0,
            FACET_ADAPTIVE_START_LEVEL,
            [],
          ),
        ];
      } else {
        const generated = generateFacetShiftSession(action.seed, state.difficulty);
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
        staircase: freshStaircase,
        adaptiveLevel: freshStaircase.level,
        adaptiveLevelsHistory: isAdaptive ? [freshStaircase.level] : [],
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
      const reactionMs = Math.max(
        60,
        Math.round(action.nowMs - state.roundStartedAtMs),
      );
      const isCorrect = action.choice === round.expectedChoice;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepFacetAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStep(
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
        adaptiveLevel: nextStaircase.level,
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
          chosenChoice: action.choice,
          expectedChoice: round.expectedChoice,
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
          ? stepFacetAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStep(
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
        adaptiveLevel: nextStaircase.level,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenChoice: null,
          expectedChoice: round.expectedChoice,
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
        const nextAdaptiveRound = generateAdaptiveFacetShiftRound(
          state.seed,
          nextIndex,
          state.adaptiveLevel,
          state.rounds,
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
      if (
        (state.phase !== 'playing' && state.phase !== 'feedback') ||
        state.paused
      ) {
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
        const elapsedBeforePause = Math.max(
          0,
          round.timeLimitMs - state.roundRemainingMs,
        );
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
      const switches = Math.max(2, Math.floor(total * 0.4));
      const stays = Math.max(1, total - 1 - switches);
      const highConflicts = Math.max(2, Math.floor(total * 0.5));
      const syntheticStats: FacetShiftStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        switchCorrect: isWin ? switches : 0,
        switchTotal: switches,
        stayCorrect: isWin ? stays : Math.min(correct, stays),
        stayTotal: stays,
        highConflictCorrect: isWin ? highConflicts : 0,
        highConflictTotal: highConflicts,
        shapeCorrect: Math.ceil(correct / 3),
        shapeTotal: Math.ceil(total / 3),
        countCorrect: Math.floor(correct / 3),
        countTotal: Math.floor(total / 3),
        fillCorrect: correct - Math.ceil(correct / 3) - Math.floor(correct / 3),
        fillTotal: total - Math.ceil(total / 3) - Math.floor(total / 3),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [450, 520, 610] : [1360, 1520],
        switchCorrectReactionTimesMs: isWin ? [610] : [],
        stayCorrectReactionTimesMs: isWin ? [450] : [1360],
      };

      const forcedAdaptiveLevel = isWin ? FACET_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getFacetAdaptiveLevel(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              dimensions: forcedStep.dimensions,
              switchEvery: forcedStep.switchEvery,
              switchRate: forcedStep.switchRate,
              roundTimeMs: forcedStep.roundTimeMs,
              highConflictRate: forcedStep.highConflictRate,
              challengeRating: forcedStep.challengeRating,
            }
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createFacetStaircase(forcedAdaptiveLevel)
          : state.staircase;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        adaptiveLevel:
          state.difficulty === 'adaptive'
            ? forcedAdaptiveLevel
            : state.adaptiveLevel,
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
      return assertExhaustive(action, `${GAME_ID}:facetShiftReducer`);
  }
}
