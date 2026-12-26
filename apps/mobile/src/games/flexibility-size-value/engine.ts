/**
 * Size Clash — deterministic Numerical-Size Stroop Conflict & Rule-Switching engine.
 *
 * Each trial shows two distinct numerals side-by-side (`left` and `right`),
 * where one numeral renders physically HUGE (`fontSize: 58`) and the other
 * renders physically TINY (`fontSize: 22`), under one of two active rules:
 *  - `value`: tap the card showing the GREATER NUMBER.
 *  - `size`:  tap the card showing the PHYSICALLY LARGER numeral.
 *
 * When `largerValueSide === largerSizeSide` the trial is Congruent; when
 * `largerValueSide !== largerSizeSide` it is an Incongruent Size-Value Clash
 * trial (e.g., giant `2` vs tiny `8`). Adaptive mode runs a true 7-tier
 * 3-up / 1-down staircase via `@/sdk/adaptive`.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'flexibility-size-value';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const HUGE_FONT_SIZE = 58;
export const TINY_FONT_SIZE = 22;
export const CLOSE_GAP_MAX_DIFF = 5;

export type Side = 'left' | 'right';
export type SizeClashRule = 'value' | 'size';

export const SIDES: readonly Side[] = ['left', 'right'] as const;

export interface SizeClashRound {
  readonly index: number;
  readonly rule: SizeClashRule;
  /** True when the rule flipped relative to the immediately preceding trial. */
  readonly isRuleSwitch: boolean;
  /** Strictly distinct numeral shown on the LEFT card. */
  readonly leftValue: number;
  /** Strictly distinct numeral shown on the RIGHT card. */
  readonly rightValue: number;
  /** Which card holds the numerically larger value. */
  readonly largerValueSide: Side;
  /** Which card renders physically HUGE (`fontSize: 58`). */
  readonly largerSizeSide: Side;
  /** True when numerical value and physical display size agree. */
  readonly isCongruent: boolean;
  /** Canonical response: `rule === 'value' ? largerValueSide : largerSizeSide`. */
  readonly expectedSide: Side;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly numberMin: number;
  readonly numberMax: number;
  readonly closeGaps: boolean;
  readonly roundTimeMs: number;
  readonly incongruentRate: number;
  readonly switchRate: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenSide: Side | null;
  readonly expectedSide: Side;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface SizeClashSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly congruentCorrect: number;
  readonly congruentTotal: number;
  readonly incongruentCorrect: number;
  readonly incongruentTotal: number;
  readonly ruleSwitchCount: number;
  readonly ruleSwitchCorrect: number;
  readonly valueRuleCorrect: number;
  readonly valueRuleTotal: number;
  readonly sizeRuleCorrect: number;
  readonly sizeRuleTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly congruentReactionTimesMs: readonly number[];
  readonly incongruentReactionTimesMs: readonly number[];
}

export type SizeClashPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface SizeClashAdaptiveLevelConfig {
  readonly level: number;
  readonly numberMin: number;
  readonly numberMax: number;
  readonly closeGaps: boolean;
  readonly roundTimeMs: number;
  readonly incongruentRate: number;
  readonly switchRate: number;
  readonly challengeRating: number;
}

export const SIZE_CLASH_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-tier 3-up / 1-down dynamic adaptive staircase for Size Clash.
 * Tiers 0-3 draw 1..9; Tiers 4-5 draw 10..99; Tier 6 draws close-gap 10..99 pairs.
 */
export const SIZE_CLASH_ADAPTIVE_LEVELS: readonly SizeClashAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      numberMin: 1,
      numberMax: 9,
      closeGaps: false,
      roundTimeMs: 2800,
      incongruentRate: 0.50,
      switchRate: 0.15,
      challengeRating: 0.16,
    },
    {
      level: 1,
      numberMin: 1,
      numberMax: 9,
      closeGaps: false,
      roundTimeMs: 2450,
      incongruentRate: 0.60,
      switchRate: 0.25,
      challengeRating: 0.30,
    },
    {
      level: 2,
      numberMin: 1,
      numberMax: 9,
      closeGaps: false,
      roundTimeMs: 2150,
      incongruentRate: 0.68,
      switchRate: 0.35,
      challengeRating: 0.46,
    },
    {
      level: 3,
      numberMin: 1,
      numberMax: 9,
      closeGaps: false,
      roundTimeMs: 1900,
      incongruentRate: 0.76,
      switchRate: 0.45,
      challengeRating: 0.62,
    },
    {
      level: 4,
      numberMin: 10,
      numberMax: 99,
      closeGaps: false,
      roundTimeMs: 1750,
      incongruentRate: 0.80,
      switchRate: 0.55,
      challengeRating: 0.76,
    },
    {
      level: 5,
      numberMin: 10,
      numberMax: 99,
      closeGaps: false,
      roundTimeMs: 1580,
      incongruentRate: 0.85,
      switchRate: 0.65,
      challengeRating: 0.88,
    },
    {
      level: 6,
      numberMin: 10,
      numberMax: 99,
      closeGaps: true,
      roundTimeMs: 1400,
      incongruentRate: 0.90,
      switchRate: 0.72,
      challengeRating: 1.00,
    },
  ]);

export const SIZE_CLASH_STAIRCASE_CONFIG = Object.freeze({
  rule: '3-up-1-down' as const,
  maxTier: SIZE_CLASH_ADAPTIVE_LEVELS.length - 1,
});

export interface SizeClashState {
  readonly phase: SizeClashPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly SizeClashRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: SizeClashSessionStats;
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

export type SizeClashAction =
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
  | { readonly type: 'answer'; readonly side: Side; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function oppositeSide(side: Side): Side {
  return side === 'left' ? 'right' : 'left';
}

export function oppositeRule(rule: SizeClashRule): SizeClashRule {
  return rule === 'value' ? 'size' : 'value';
}

export function sideLabel(side: Side): string {
  return side === 'left' ? 'Left' : 'Right';
}

export function expectedSideFor(
  rule: SizeClashRule,
  largerValueSide: Side,
  largerSizeSide: Side,
): Side {
  return rule === 'value' ? largerValueSide : largerSizeSide;
}

export function getSizeClashAdaptiveLevel(level: number): SizeClashAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(SIZE_CLASH_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return SIZE_CLASH_ADAPTIVE_LEVELS[clamped];
}

export function createSizeClashStaircase(
  initialLevel = SIZE_CLASH_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, SIZE_CLASH_STAIRCASE_CONFIG);
}

/**
 * Step the shared SDK 3-up / 1-down staircase on each resolved adaptive trial.
 */
export function stepSizeClashAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeSizeClashAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getSizeClashAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getSizeClashAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 18,
        numberMin: 1,
        numberMax: 9,
        closeGaps: false,
        roundTimeMs: 2800,
        incongruentRate: 0.50,
        switchRate: 0.18,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 20,
        numberMin: 1,
        numberMax: 9,
        closeGaps: false,
        roundTimeMs: 2150,
        incongruentRate: 0.68,
        switchRate: 0.35,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 22,
        numberMin: 10,
        numberMax: 99,
        closeGaps: false,
        roundTimeMs: 1750,
        incongruentRate: 0.80,
        switchRate: 0.55,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 26,
        numberMin: 10,
        numberMax: 99,
        closeGaps: true,
        roundTimeMs: 1450,
        incongruentRate: 0.88,
        switchRate: 0.68,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 22,
        numberMin: 1,
        numberMax: 9,
        closeGaps: false,
        roundTimeMs: 2150,
        incongruentRate: 0.68,
        switchRate: 0.35,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

function buildTrialSides(
  rule: SizeClashRule,
  isCongruent: boolean,
  expectedSide: Side,
): { readonly largerValueSide: Side; readonly largerSizeSide: Side } {
  if (isCongruent) {
    return { largerValueSide: expectedSide, largerSizeSide: expectedSide };
  }
  if (rule === 'value') {
    return {
      largerValueSide: expectedSide,
      largerSizeSide: oppositeSide(expectedSide),
    };
  }
  return {
    largerValueSide: oppositeSide(expectedSide),
    largerSizeSide: expectedSide,
  };
}

/**
 * Draw two strictly distinct numerals within `[numberMin, numberMax]` placed so
 * that the numerically larger value sits on `largerValueSide`.
 * When `closeGaps` is true, constrains `1 <= |left - right| <= CLOSE_GAP_MAX_DIFF`.
 */
function drawDistinctPair(
  rng: Rng,
  numberMin: number,
  numberMax: number,
  closeGaps: boolean,
  largerValueSide: Side,
): { readonly leftValue: number; readonly rightValue: number } {
  let low: number;
  let high: number;

  if (closeGaps) {
    const maxGap = Math.max(1, Math.min(CLOSE_GAP_MAX_DIFF, numberMax - numberMin));
    const gap = 1 + rng.nextInt(maxGap);
    low = rng.nextIntRange(numberMin, numberMax - gap + 1);
    high = low + gap;
  } else {
    const span = numberMax - numberMin + 1;
    const first = rng.nextIntRange(numberMin, numberMax + 1);
    const offset = 1 + rng.nextInt(span - 1);
    const second = numberMin + ((first - numberMin + offset) % span);
    low = Math.min(first, second);
    high = Math.max(first, second);
  }

  return largerValueSide === 'left'
    ? { leftValue: high, rightValue: low }
    : { leftValue: low, rightValue: high };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 * Prevents 3+ identical expected taps in a row and guarantees both congruent
 * and incongruent trials plus rule switches appear early in the run.
 */
export function generateAdaptiveSizeClashRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly SizeClashRound[],
): SizeClashRound {
  const stepCfg = getSizeClashAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;

  let rule: SizeClashRule;
  let isRuleSwitch: boolean;
  if (roundIndex === 0 || prev === null) {
    rule = 'value';
    isRuleSwitch = false;
  } else {
    const switchesSoFar = previousRounds.filter((r) => r.isRuleSwitch).length;
    const forceFirstSwitch = roundIndex === 3 && switchesSoFar === 0;
    isRuleSwitch = forceFirstSwitch || rng.next() < stepCfg.switchRate;
    rule = isRuleSwitch ? oppositeRule(prev.rule) : prev.rule;
  }

  const congruentSoFar = previousRounds.filter((r) => r.isCongruent).length;
  const incongruentSoFar = previousRounds.length - congruentSoFar;
  let isCongruent: boolean;
  if (roundIndex === 0) {
    isCongruent = rng.next() < 0.5;
  } else if (roundIndex === 2 && congruentSoFar === 0) {
    isCongruent = true;
  } else if (roundIndex === 2 && incongruentSoFar === 0) {
    isCongruent = false;
  } else {
    isCongruent = rng.next() >= stepCfg.incongruentRate;
  }

  const prevExpected = prev?.expectedSide ?? null;
  const avoidPrevExpected =
    prevExpected !== null && prev2?.expectedSide === prevExpected;
  let expectedSide = rng.pick(SIDES);
  if (avoidPrevExpected && expectedSide === prevExpected) {
    expectedSide = oppositeSide(prevExpected);
  }

  const { largerValueSide, largerSizeSide } = buildTrialSides(
    rule,
    isCongruent,
    expectedSide,
  );
  const { leftValue, rightValue } = drawDistinctPair(
    rng,
    stepCfg.numberMin,
    stepCfg.numberMax,
    stepCfg.closeGaps,
    largerValueSide,
  );

  // Grant a brief +200ms read margin on rule-switch trials.
  const timeLimitMs = Math.max(
    1150,
    stepCfg.roundTimeMs + (isRuleSwitch ? 200 : 0),
  );

  return {
    index: roundIndex,
    rule,
    isRuleSwitch,
    leftValue,
    rightValue,
    largerValueSide,
    largerSizeSide,
    isCongruent,
    expectedSide: expectedSideFor(rule, largerValueSide, largerSizeSide),
    timeLimitMs,
  };
}

/**
 * Deterministic seeded generator for a full session of Size Clash rounds.
 */
export function generateSizeClashSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly SizeClashRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: SizeClashRound[] = [];

  let prevRule: SizeClashRule = 'value';
  let prevExpected: Side | null = null;
  let sameExpectedStreak = 0;
  let switchesGenerated = 0;
  let congruentGenerated = 0;
  let incongruentGenerated = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;

    let rule: SizeClashRule;
    let isRuleSwitch: boolean;
    if (i === 0) {
      rule = 'value';
      isRuleSwitch = false;
    } else {
      const effectiveSwitchRate = Math.min(
        0.78,
        config.switchRate * (0.85 + 0.25 * progress),
      );
      const mustEnsureSwitch = i === 3 && switchesGenerated === 0;
      isRuleSwitch = mustEnsureSwitch || rng.next() < effectiveSwitchRate;
      rule = isRuleSwitch ? oppositeRule(prevRule) : prevRule;
      if (isRuleSwitch) {
        switchesGenerated += 1;
      }
    }
    prevRule = rule;

    const effectiveIncongruentRate = Math.min(
      0.92,
      config.incongruentRate * (0.88 + 0.2 * progress),
    );
    let isCongruent: boolean;
    if (i === 0) {
      isCongruent = rng.next() < 0.5;
    } else if (i === config.rounds - 2 && congruentGenerated === 0) {
      isCongruent = true;
    } else if (i === config.rounds - 1 && incongruentGenerated === 0) {
      isCongruent = false;
    } else {
      isCongruent = rng.next() >= effectiveIncongruentRate;
    }
    if (isCongruent) congruentGenerated += 1;
    else incongruentGenerated += 1;

    let expectedSide = rng.pick(SIDES);
    if (expectedSide === prevExpected && sameExpectedStreak >= 2) {
      expectedSide = oppositeSide(prevExpected);
    }

    if (expectedSide === prevExpected) {
      sameExpectedStreak += 1;
    } else {
      prevExpected = expectedSide;
      sameExpectedStreak = 1;
    }

    const { largerValueSide, largerSizeSide } = buildTrialSides(
      rule,
      isCongruent,
      expectedSide,
    );
    const { leftValue, rightValue } = drawDistinctPair(
      rng,
      config.numberMin,
      config.numberMax,
      config.closeGaps,
      largerValueSide,
    );

    const paceScale =
      level === 'adaptive'
        ? 1 - progress * 0.14
        : level === 'hard' || level === 'expert'
          ? 1 - progress * 0.08
          : 1;
    const baseTimeMs = Math.round(config.roundTimeMs * paceScale);
    const timeLimitMs = Math.max(
      1150,
      baseTimeMs + (isRuleSwitch ? 200 : 0),
    );

    rounds.push({
      index: i,
      rule,
      isRuleSwitch,
      leftValue,
      rightValue,
      largerValueSide,
      largerSizeSide,
      isCongruent,
      expectedSide: expectedSideFor(rule, largerValueSide, largerSizeSide),
      timeLimitMs,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): SizeClashSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    congruentCorrect: 0,
    congruentTotal: 0,
    incongruentCorrect: 0,
    incongruentTotal: 0,
    ruleSwitchCount: 0,
    ruleSwitchCorrect: 0,
    valueRuleCorrect: 0,
    valueRuleTotal: 0,
    sizeRuleCorrect: 0,
    sizeRuleTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    congruentReactionTimesMs: [],
    incongruentReactionTimesMs: [],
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
  round: SizeClashRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const interferenceBonus = round.isCongruent ? 0 : 25;
  const switchBonus = round.isRuleSwitch ? 30 : 0;
  return base + speedBonus + streakBonus + interferenceBonus + switchBonus;
}

export interface SizeClashSessionSummary {
  readonly accuracy: number;
  readonly incongruentAccuracy: number | null;
  readonly ruleSwitchAccuracy: number | null;
  readonly meanReactionMs: number | null;
  /** Numerical-size Stroop interference cost: meanIncongruentRt - meanCongruentRt. */
  readonly sizeClashEffectMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: SizeClashSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): SizeClashSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const incongruentAccuracy =
    stats.incongruentTotal > 0 ? stats.incongruentCorrect / stats.incongruentTotal : null;
  const ruleSwitchAccuracy =
    stats.ruleSwitchCount > 0 ? stats.ruleSwitchCorrect / stats.ruleSwitchCount : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const congMean = meanOf(stats.congruentReactionTimesMs);
  const incongMean = meanOf(stats.incongruentReactionTimesMs);
  const sizeClashEffectMs =
    congMean !== null && incongMean !== null ? incongMean - congMean : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      incongruentAccuracy,
      ruleSwitchAccuracy,
      meanReactionMs,
      sizeClashEffectMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 380) / Math.max(550, config.roundTimeMs - 380));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(
    accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1,
  );

  return {
    accuracy,
    incongruentAccuracy,
    ruleSwitchAccuracy,
    meanReactionMs,
    sizeClashEffectMs,
    normalizedResult,
  };
}

export function createInitialSizeClashState(): SizeClashState {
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
    staircase: createSizeClashStaircase(SIZE_CLASH_ADAPTIVE_START_LEVEL),
    adaptiveLevel: SIZE_CLASH_ADAPTIVE_START_LEVEL,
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
  stats: SizeClashSessionStats,
  round: SizeClashRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): SizeClashSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const congruentReactionTimesMs =
    reactionMs !== null && round.isCongruent
      ? [...stats.congruentReactionTimesMs, reactionMs]
      : stats.congruentReactionTimesMs;
  const incongruentReactionTimesMs =
    reactionMs !== null && !round.isCongruent
      ? [...stats.incongruentReactionTimesMs, reactionMs]
      : stats.incongruentReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    congruentCorrect: stats.congruentCorrect + (round.isCongruent && correct ? 1 : 0),
    congruentTotal: stats.congruentTotal + (round.isCongruent ? 1 : 0),
    incongruentCorrect:
      stats.incongruentCorrect + (!round.isCongruent && correct ? 1 : 0),
    incongruentTotal: stats.incongruentTotal + (!round.isCongruent ? 1 : 0),
    ruleSwitchCount: stats.ruleSwitchCount + (round.isRuleSwitch ? 1 : 0),
    ruleSwitchCorrect:
      stats.ruleSwitchCorrect + (round.isRuleSwitch && correct ? 1 : 0),
    valueRuleCorrect:
      stats.valueRuleCorrect + (round.rule === 'value' && correct ? 1 : 0),
    valueRuleTotal: stats.valueRuleTotal + (round.rule === 'value' ? 1 : 0),
    sizeRuleCorrect:
      stats.sizeRuleCorrect + (round.rule === 'size' && correct ? 1 : 0),
    sizeRuleTotal: stats.sizeRuleTotal + (round.rule === 'size' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    congruentReactionTimesMs,
    incongruentReactionTimesMs,
  };
}

function adaptiveConfigForStep(
  base: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getSizeClashAdaptiveLevel(level);
  return {
    ...base,
    numberMin: stepCfg.numberMin,
    numberMax: stepCfg.numberMax,
    closeGaps: stepCfg.closeGaps,
    roundTimeMs: stepCfg.roundTimeMs,
    incongruentRate: stepCfg.incongruentRate,
    switchRate: stepCfg.switchRate,
    challengeRating: computeSizeClashAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function sizeClashReducer(
  state: SizeClashState,
  action: SizeClashAction,
): SizeClashState {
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
      const freshStaircase = createSizeClashStaircase(SIZE_CLASH_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly SizeClashRound[];

      if (isAdaptive) {
        const startStep = getSizeClashAdaptiveLevel(SIZE_CLASH_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          numberMin: startStep.numberMin,
          numberMax: startStep.numberMax,
          closeGaps: startStep.closeGaps,
          roundTimeMs: startStep.roundTimeMs,
          incongruentRate: startStep.incongruentRate,
          switchRate: startStep.switchRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveSizeClashRound(
            action.seed,
            0,
            SIZE_CLASH_ADAPTIVE_START_LEVEL,
            [],
          ),
        ];
      } else {
        const generated = generateSizeClashSession(action.seed, state.difficulty);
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
      const isCorrect = action.side === round.expectedSide;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepSizeClashAdaptiveStaircase(state.staircase, isCorrect)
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
          chosenSide: action.side,
          expectedSide: round.expectedSide,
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
          ? stepSizeClashAdaptiveStaircase(state.staircase, false)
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
          chosenSide: null,
          expectedSide: round.expectedSide,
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
        const nextAdaptiveRound = generateAdaptiveSizeClashRound(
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
      const switches = Math.max(2, Math.floor(total * 0.35));
      const syntheticStats: SizeClashSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 170 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        congruentCorrect: Math.floor(correct / 2),
        congruentTotal: Math.floor(total / 2),
        incongruentCorrect: correct - Math.floor(correct / 2),
        incongruentTotal: total - Math.floor(total / 2),
        ruleSwitchCount: switches,
        ruleSwitchCorrect: isWin ? switches : 0,
        valueRuleCorrect: Math.ceil(correct / 2),
        valueRuleTotal: Math.ceil(total / 2),
        sizeRuleCorrect: Math.floor(correct / 2),
        sizeRuleTotal: Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [430, 480, 520] : [1320, 1480],
        congruentReactionTimesMs: isWin ? [410] : [1260],
        incongruentReactionTimesMs: isWin ? [520] : [1490],
      };
      const forcedAdaptiveLevel = isWin ? SIZE_CLASH_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getSizeClashAdaptiveLevel(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              numberMin: forcedStep.numberMin,
              numberMax: forcedStep.numberMax,
              closeGaps: forcedStep.closeGaps,
              roundTimeMs: forcedStep.roundTimeMs,
              incongruentRate: forcedStep.incongruentRate,
              switchRate: forcedStep.switchRate,
              challengeRating: forcedStep.challengeRating,
            }
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createSizeClashStaircase(forcedAdaptiveLevel)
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
      return assertExhaustive(action, `${GAME_ID}:sizeClashReducer`);
  }
}
