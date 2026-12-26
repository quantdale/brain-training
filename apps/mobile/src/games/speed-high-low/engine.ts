/**
 * Tide Surge — deterministic Speed + Math continuous relative-magnitude engine.
 *
 * Chains each surging reef buoy reading against the previous buoy value using
 * the SDK's seeded RNG (`createRng`), guarantees strict inequality (`now !== prev`),
 * balances Higher/Lower directions (blocking 4+ monotonic streaks), mixes quick
 * 2-term add/sub expressions on upper tiers (Levels 4–6), drives a real 7-step
 * 3-up/1-down adaptive staircase (`@/sdk/adaptive`), enforces pause-safe per-trial
 * deadlines, and caps accuracy below 0.65 to prevent blind button-mashing.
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

export const GAME_ID = 'speed-high-low';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type HighLowChoice = 'lower' | 'higher';
export type HighLowOperator = '+' | '-';
export type PromptKind = 'number' | 'expression';
export type TrialFeedbackKind = 'correct' | 'wrong' | 'timeout';
export type HighLowPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

/** Points deducted on an active wrong comparison (floor 0) to deter mashing. */
export const WRONG_ANSWER_SCORE_PENALTY = 35;

/** Accuracy threshold below which `normalizedResult` is capped at `accuracy`. */
export const ANTI_MASH_ACCURACY_CAP_THRESHOLD = 0.65;

export interface HighLowTrial {
  readonly index: number;
  readonly previousValue: number;
  readonly kind: PromptKind;
  readonly displayText: string;
  readonly value: number;
  readonly expectedChoice: HighLowChoice;
  readonly operator: HighLowOperator | null;
  readonly gap: number;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface HighLowAdaptiveLevelConfig {
  readonly level: number;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minGap: number;
  readonly maxGap: number;
  readonly expressionRate: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const HIGH_LOW_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down dynamic adaptive staircase for Tide Surge.
 * Scales number range, gap tightness, quick add/sub expression mix, and deadline.
 */
export const HIGH_LOW_ADAPTIVE_LEVELS: readonly HighLowAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      minValue: 1,
      maxValue: 99,
      minGap: 10,
      maxGap: 30,
      expressionRate: 0,
      roundTimeMs: 2500,
      challengeRating: 0.16,
    },
    {
      level: 1,
      minValue: 1,
      maxValue: 99,
      minGap: 5,
      maxGap: 18,
      expressionRate: 0,
      roundTimeMs: 2150,
      challengeRating: 0.30,
    },
    {
      level: 2,
      minValue: 10,
      maxValue: 199,
      minGap: 3,
      maxGap: 14,
      expressionRate: 0,
      roundTimeMs: 1900,
      challengeRating: 0.46,
    },
    {
      level: 3,
      minValue: 10,
      maxValue: 499,
      minGap: 2,
      maxGap: 10,
      expressionRate: 0,
      roundTimeMs: 1700,
      challengeRating: 0.62,
    },
    {
      level: 4,
      minValue: 10,
      maxValue: 999,
      minGap: 1,
      maxGap: 8,
      expressionRate: 0.2,
      roundTimeMs: 1550,
      challengeRating: 0.76,
    },
    {
      level: 5,
      minValue: 10,
      maxValue: 999,
      minGap: 1,
      maxGap: 6,
      expressionRate: 0.35,
      roundTimeMs: 1420,
      challengeRating: 0.88,
    },
    {
      level: 6,
      minValue: 10,
      maxValue: 999,
      minGap: 1,
      maxGap: 4,
      expressionRate: 0.5,
      roundTimeMs: 1300,
      challengeRating: 1.0,
    },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly trials: number;
  readonly roundTimeMs: number;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minGap: number;
  readonly maxGap: number;
  readonly expressionRate: number;
  readonly challengeRating: number;
}

export interface LastTrialFeedback {
  readonly kind: TrialFeedbackKind;
  readonly chosenChoice: HighLowChoice | null;
  readonly expectedChoice: HighLowChoice;
  readonly pointsDelta: number;
  readonly reactionMs: number | null;
  readonly resolvedValue: number;
}

export interface HighLowSessionStats {
  readonly score: number;
  readonly trialsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly numberCorrect: number;
  readonly numberTotal: number;
  readonly expressionCorrect: number;
  readonly expressionTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly correctReactionTimesMs: readonly number[];
}

export interface HighLowSessionSummary {
  readonly accuracy: number;
  readonly expressionAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly correctMeanReactionMs: number | null;
  readonly normalizedResult: number;
}

export interface TideSurgeState {
  readonly phase: HighLowPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly trials: readonly HighLowTrial[];
  readonly trialIndex: number;
  readonly trialStartedAtMs: number;
  readonly trialDeadlineMs: number;
  readonly trialRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: HighLowSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevel: number;
  readonly adaptiveCorrectRun: number;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type TideSurgeAction =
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
  | { readonly type: 'answer'; readonly choice: HighLowChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'trial-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-trial'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function compareRelative(
  currentValue: number,
  previousValue: number,
): HighLowChoice {
  return currentValue > previousValue ? 'higher' : 'lower';
}

export function oppositeChoice(choice: HighLowChoice): HighLowChoice {
  return choice === 'higher' ? 'lower' : 'higher';
}

export function choiceLabel(choice: HighLowChoice): string {
  return choice === 'higher' ? 'Higher' : 'Lower';
}

export function getHighLowAdaptiveLevel(level: number): HighLowAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(HIGH_LOW_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return HIGH_LOW_ADAPTIVE_LEVELS[clamped];
}

export function createHighLowStaircase(
  startLevel: number = HIGH_LOW_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: HIGH_LOW_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepHighLowAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createHighLowStaircase(currentLevel);
  const hydrated: StaircaseState = {
    ...base,
    consecutivePasses: Math.max(0, Math.min(2, Math.floor(currentCorrectRun))),
  };
  const next = stepStaircase(hydrated, isCorrect);
  return {
    nextLevel: next.level,
    nextCorrectRun: next.consecutivePasses,
  };
}

export function computeHighLowAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getHighLowAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getHighLowAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy': {
      const tier = HIGH_LOW_ADAPTIVE_LEVELS[0];
      return {
        level: 'easy',
        trials: 22,
        roundTimeMs: tier.roundTimeMs,
        minValue: tier.minValue,
        maxValue: tier.maxValue,
        minGap: tier.minGap,
        maxGap: tier.maxGap,
        expressionRate: tier.expressionRate,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    }
    case 'normal': {
      const tier = HIGH_LOW_ADAPTIVE_LEVELS[2];
      return {
        level: 'normal',
        trials: 26,
        roundTimeMs: tier.roundTimeMs,
        minValue: tier.minValue,
        maxValue: tier.maxValue,
        minGap: tier.minGap,
        maxGap: tier.maxGap,
        expressionRate: tier.expressionRate,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    }
    case 'hard': {
      const tier = HIGH_LOW_ADAPTIVE_LEVELS[4];
      return {
        level: 'hard',
        trials: 30,
        roundTimeMs: tier.roundTimeMs,
        minValue: tier.minValue,
        maxValue: tier.maxValue,
        minGap: tier.minGap,
        maxGap: tier.maxGap,
        expressionRate: tier.expressionRate,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    }
    case 'expert': {
      const tier = HIGH_LOW_ADAPTIVE_LEVELS[6];
      return {
        level: 'expert',
        trials: 34,
        roundTimeMs: tier.roundTimeMs,
        minValue: tier.minValue,
        maxValue: tier.maxValue,
        minGap: tier.minGap,
        maxGap: tier.maxGap,
        expressionRate: tier.expressionRate,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    }
    case 'adaptive': {
      const start = getHighLowAdaptiveLevel(HIGH_LOW_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        trials: 26,
        roundTimeMs: start.roundTimeMs,
        minValue: start.minValue,
        maxValue: start.maxValue,
        minGap: start.minGap,
        maxGap: start.maxGap,
        expressionRate: start.expressionRate,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

function generateInitialAnchor(
  rng: ReturnType<typeof createRng>,
  minValue: number,
  maxValue: number,
  maxGap: number,
): number {
  const span = maxValue - minValue;
  const margin = Math.min(Math.max(maxGap, Math.floor(span * 0.15)), Math.floor(span * 0.35));
  const lo = minValue + margin;
  const hi = Math.max(lo, maxValue - margin);
  return rng.nextIntRange(lo, hi + 1);
}

function chooseDirectionAndNextValue(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly previousValue: number;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minGap: number;
  readonly maxGap: number;
  readonly previousTrials: readonly HighLowTrial[];
}): { readonly value: number; readonly expectedChoice: HighLowChoice; readonly gap: number } {
  const { rng, previousValue, minValue, maxValue, minGap, maxGap, previousTrials } = params;

  // Prevent 4+ monotonic steps in a row so relative comparisons stay alternating and sharp.
  const n = previousTrials.length;
  let mustBreakRun: HighLowChoice | null = null;
  if (n >= 3) {
    const c1 = previousTrials[n - 1].expectedChoice;
    const c2 = previousTrials[n - 2].expectedChoice;
    const c3 = previousTrials[n - 3].expectedChoice;
    if (c1 === c2 && c2 === c3) {
      mustBreakRun = oppositeChoice(c1);
    }
  }

  // After an adaptive step-down from a wider tier, previousValue may exceed maxValue.
  // Favor stepping back down toward [minValue, maxValue] unless breaking a 3-run.
  const effectiveMax =
    previousValue > maxValue && mustBreakRun === 'higher'
      ? Math.min(999, previousValue + maxGap)
      : maxValue;

  const canLower = previousValue - minGap >= minValue;
  const canHigher = previousValue + minGap <= effectiveMax;

  let direction: HighLowChoice;
  if (mustBreakRun === 'higher' && canHigher) {
    direction = 'higher';
  } else if (mustBreakRun === 'lower' && canLower) {
    direction = 'lower';
  } else if (canHigher && canLower) {
    direction = rng.next() < 0.5 ? 'higher' : 'lower';
  } else if (canHigher) {
    direction = 'higher';
  } else {
    direction = 'lower';
  }

  const maxFeasibleGap =
    direction === 'higher'
      ? Math.min(maxGap, effectiveMax - previousValue)
      : Math.min(maxGap, previousValue - minValue);

  const clampedMaxGap = Math.max(minGap, maxFeasibleGap);
  const gap =
    minGap >= clampedMaxGap ? minGap : rng.nextIntRange(minGap, clampedMaxGap + 1);
  const value = direction === 'higher' ? previousValue + gap : previousValue - gap;

  return {
    value,
    expectedChoice: compareRelative(value, previousValue),
    gap: Math.abs(value - previousValue),
  };
}

function buildQuickExpression(
  rng: ReturnType<typeof createRng>,
  targetValue: number,
  previousValue: number,
  operator: HighLowOperator,
): { readonly displayText: string; readonly value: number } {
  const gap = Math.abs(targetValue - previousValue);

  if (operator === '+') {
    // Choose b so a < previousValue when target > previousValue (e.g. prev 42, now 38 + 7),
    // preventing trivial eyeball shortcuts without computing the sum.
    const wantCross = targetValue > previousValue;
    const rawMinB = wantCross ? gap + 2 : Math.max(3, Math.min(gap + 1, 8));
    const safeMaxB = Math.max(2, Math.min(24, targetValue - 2));
    const minB = Math.min(rawMinB, safeMaxB);
    let b = minB >= safeMaxB ? minB : rng.nextIntRange(minB, safeMaxB + 1);
    let a = targetValue - b;

    if (a === previousValue) {
      if (b + 1 <= safeMaxB) {
        b += 1;
      } else if (b - 1 >= 2) {
        b -= 1;
      }
      a = targetValue - b;
    }

    return {
      displayText: `${a} + ${b}`,
      value: a + b,
    };
  }

  // Subtraction: choose b so a > previousValue when target < previousValue
  // (e.g. prev 42, now 48 − 9), requiring actual subtraction to decide Higher vs Lower.
  const wantCross = targetValue < previousValue;
  const minB = wantCross ? gap + 2 : 3;
  const maxB = Math.max(minB + 4, 22);
  let b = rng.nextIntRange(minB, maxB + 1);
  let a = targetValue + b;

  if (a === previousValue) {
    b += 1;
    a = targetValue + b;
  }

  return {
    displayText: `${a} \u2212 ${b}`,
    value: a - b,
  };
}

function buildTrialFromSpec(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly index: number;
  readonly previousValue: number;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minGap: number;
  readonly maxGap: number;
  readonly expressionRate: number;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
  readonly previousTrials: readonly HighLowTrial[];
}): HighLowTrial {
  const {
    rng,
    index,
    previousValue,
    minValue,
    maxValue,
    minGap,
    maxGap,
    expressionRate,
    timeLimitMs,
    tierLevel,
    previousTrials,
  } = params;

  const { value, expectedChoice, gap } = chooseDirectionAndNextValue({
    rng,
    previousValue,
    minValue,
    maxValue,
    minGap,
    maxGap,
    previousTrials,
  });

  // Keep trial 0 as a clean number so the player locks into the tide beat immediately.
  const canUseExpression =
    index > 0 && expressionRate > 0 && value >= 6 && rng.next() < expressionRate;

  let displayText = String(value);
  let operator: HighLowOperator | null = null;
  let kind: PromptKind = 'number';

  if (canUseExpression) {
    operator = rng.next() < 0.5 ? '+' : '-';
    const built = buildQuickExpression(rng, value, previousValue, operator);
    displayText = built.displayText;
    kind = 'expression';
  }

  return {
    index,
    previousValue,
    kind,
    displayText,
    value,
    expectedChoice,
    operator,
    gap,
    timeLimitMs,
    tierLevel,
  };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 * Chains directly from the previous trial's resolved value.
 */
export function generateAdaptiveHighLowTrial(
  seed: string,
  trialIndex: number,
  adaptiveLevel: number,
  previousTrials: readonly HighLowTrial[],
): HighLowTrial {
  const stepCfg = getHighLowAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::t${trialIndex}-lvl${stepCfg.level}`,
  );
  const previousValue =
    previousTrials.length > 0
      ? previousTrials[previousTrials.length - 1].value
      : generateInitialAnchor(rng, stepCfg.minValue, stepCfg.maxValue, stepCfg.maxGap);

  return buildTrialFromSpec({
    rng,
    index: trialIndex,
    previousValue,
    minValue: stepCfg.minValue,
    maxValue: stepCfg.maxValue,
    minGap: stepCfg.minGap,
    maxGap: stepCfg.maxGap,
    expressionRate: stepCfg.expressionRate,
    timeLimitMs: stepCfg.roundTimeMs,
    tierLevel: stepCfg.level,
    previousTrials,
  });
}

function fixedTierLevelFor(level: DifficultyLevel): number {
  switch (level) {
    case 'easy':
      return 0;
    case 'normal':
      return 2;
    case 'hard':
      return 4;
    case 'expert':
      return 6;
    case 'adaptive':
      return HIGH_LOW_ADAPTIVE_START_LEVEL;
  }
}

/**
 * Deterministic seeded generator for a full continuous session of Tide Surge trials.
 */
export function generateHighLowSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly trials: readonly HighLowTrial[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const trials: HighLowTrial[] = [];
  const tierLevel = fixedTierLevelFor(level);

  let previousValue = generateInitialAnchor(
    rng,
    config.minValue,
    config.maxValue,
    config.maxGap,
  );

  for (let i = 0; i < config.trials; i += 1) {
    const progress = config.trials > 1 ? i / (config.trials - 1) : 0;
    const effectiveExprRate =
      config.expressionRate > 0
        ? Math.min(0.65, config.expressionRate * (0.85 + 0.3 * progress))
        : 0;
    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(1150, Math.round(config.roundTimeMs * paceScale));

    const trial = buildTrialFromSpec({
      rng,
      index: i,
      previousValue,
      minValue: config.minValue,
      maxValue: config.maxValue,
      minGap: config.minGap,
      maxGap: config.maxGap,
      expressionRate: effectiveExprRate,
      timeLimitMs,
      tierLevel,
      previousTrials: trials,
    });
    trials.push(trial);
    previousValue = trial.value;
  }

  return { config, trials };
}

export function createEmptyStats(): HighLowSessionStats {
  return {
    score: 0,
    trialsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    numberCorrect: 0,
    numberTotal: 0,
    expressionCorrect: 0,
    expressionTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    correctReactionTimesMs: [],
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

export function computePointsForCorrectTrial(
  trial: HighLowTrial,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, trial.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 10) * 12;
  const expressionBonus = trial.kind === 'expression' ? 25 : 0;
  return base + speedBonus + streakBonus + expressionBonus;
}

/**
 * Compute session metrics and anti-exploit normalized score in [0, 1].
 *
 * Weights: accuracy 0.68 + speed 0.22 + streak 0.10.
 * Anti-exploit cap: when accuracy < 0.65, `normalizedResult <= accuracy` so
 * 50% blind button-mashing cannot achieve an inflated score.
 */
export function computeSessionSummary(
  stats: HighLowSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): HighLowSessionSummary {
  const accuracy = stats.trialsPlayed > 0 ? stats.correctCount / stats.trialsPlayed : 0;
  const expressionAccuracy =
    stats.expressionTotal > 0 ? stats.expressionCorrect / stats.expressionTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const correctMeanReactionMs = meanOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      expressionAccuracy,
      meanReactionMs,
      correctMeanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.correctCount === 0 || stats.trialsPlayed === 0) {
    return {
      accuracy,
      expressionAccuracy,
      meanReactionMs,
      correctMeanReactionMs,
      normalizedResult: 0,
    };
  }

  // Speed score uses correct reaction times only so fast wrong mashing earns zero speed credit.
  const speedScore =
    correctMeanReactionMs === null
      ? 0
      : clamp01(
          1 - (correctMeanReactionMs - 350) / Math.max(600, config.roundTimeMs - 350),
        );
  const streakScore =
    config.trials > 0 ? clamp01(stats.bestStreak / Math.min(12, config.trials)) : 0;

  const weighted = clamp01(accuracy * 0.68 + speedScore * 0.22 + streakScore * 0.1);
  const normalizedResult =
    accuracy < ANTI_MASH_ACCURACY_CAP_THRESHOLD
      ? clamp01(Math.min(weighted, accuracy))
      : weighted;

  return {
    accuracy,
    expressionAccuracy,
    meanReactionMs,
    correctMeanReactionMs,
    normalizedResult,
  };
}

export function createInitialTideSurgeState(): TideSurgeState {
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
    trials: [],
    trialIndex: 0,
    trialStartedAtMs: 0,
    trialDeadlineMs: 0,
    trialRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createHighLowStaircase(HIGH_LOW_ADAPTIVE_START_LEVEL),
    adaptiveLevel: HIGH_LOW_ADAPTIVE_START_LEVEL,
    adaptiveCorrectRun: 0,
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function recordTrialOutcome(
  stats: HighLowSessionStats,
  trial: HighLowTrial,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsDelta: number,
): HighLowSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  const isExpr = trial.kind === 'expression';
  return {
    score: Math.max(0, stats.score + pointsDelta),
    trialsPlayed: stats.trialsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    numberCorrect: stats.numberCorrect + (!isExpr && correct ? 1 : 0),
    numberTotal: stats.numberTotal + (!isExpr ? 1 : 0),
    expressionCorrect: stats.expressionCorrect + (isExpr && correct ? 1 : 0),
    expressionTotal: stats.expressionTotal + (isExpr ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    correctReactionTimesMs,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getHighLowAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    minValue: stepCfg.minValue,
    maxValue: stepCfg.maxValue,
    minGap: stepCfg.minGap,
    maxGap: stepCfg.maxGap,
    expressionRate: stepCfg.expressionRate,
    challengeRating: computeHighLowAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function tideSurgeReducer(
  state: TideSurgeState,
  action: TideSurgeAction,
): TideSurgeState {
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
      const staircase = createHighLowStaircase(HIGH_LOW_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let trials: readonly HighLowTrial[];

      if (isAdaptive) {
        const startStep = getHighLowAdaptiveLevel(HIGH_LOW_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          minValue: startStep.minValue,
          maxValue: startStep.maxValue,
          minGap: startStep.minGap,
          maxGap: startStep.maxGap,
          expressionRate: startStep.expressionRate,
          challengeRating: startStep.challengeRating,
        };
        trials = [
          generateAdaptiveHighLowTrial(action.seed, 0, HIGH_LOW_ADAPTIVE_START_LEVEL, []),
        ];
      } else {
        const generated = generateHighLowSession(action.seed, state.difficulty);
        config = generated.config;
        trials = generated.trials;
      }

      const firstTrial = trials[0];
      const firstLimit = firstTrial?.timeLimitMs ?? config.roundTimeMs;

      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        trials,
        trialIndex: 0,
        trialStartedAtMs: action.nowMs,
        trialDeadlineMs: action.nowMs + firstLimit,
        trialRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase,
        adaptiveLevel: staircase.level,
        adaptiveCorrectRun: staircase.consecutivePasses,
        adaptiveLevelsHistory: isAdaptive ? [HIGH_LOW_ADAPTIVE_START_LEVEL] : [],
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
      const remaining = Math.max(0, state.trialDeadlineMs - action.nowMs);
      if (remaining === state.trialRemainingMs) return state;
      return {
        ...state,
        trialRemainingMs: remaining,
      };
    }

    case 'answer': {
      if (state.phase !== 'playing' || state.paused) return state;
      const trial = state.trials[state.trialIndex];
      if (!trial) return state;
      if (action.nowMs >= state.trialDeadlineMs) {
        return state;
      }

      const reactionMs = Math.max(50, Math.round(action.nowMs - state.trialStartedAtMs));
      const isCorrect = action.choice === trial.expectedChoice;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsDelta = isCorrect
        ? computePointsForCorrectTrial(trial, reactionMs, nextStreak)
        : -WRONG_ANSWER_SCORE_PENALTY;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepStaircase(state.staircase, isCorrect)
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
        adaptiveLevel: nextStaircase.level,
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        trialRemainingMs: Math.max(0, state.trialDeadlineMs - action.nowMs),
        stats: recordTrialOutcome(
          state.stats,
          trial,
          isCorrect,
          false,
          reactionMs,
          pointsDelta,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenChoice: action.choice,
          expectedChoice: trial.expectedChoice,
          pointsDelta,
          reactionMs,
          resolvedValue: trial.value,
        },
      };
    }

    case 'trial-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const trial = state.trials[state.trialIndex];
      if (!trial) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepStaircase(state.staircase, false)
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
        adaptiveLevel: nextStaircase.level,
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        trialRemainingMs: 0,
        stats: recordTrialOutcome(state.stats, trial, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenChoice: null,
          expectedChoice: trial.expectedChoice,
          pointsDelta: 0,
          reactionMs: null,
          resolvedValue: trial.value,
        },
      };
    }

    case 'advance-trial': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.trialIndex + 1;
      const totalPlanned = state.config.trials;
      if (nextIndex >= totalPlanned) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      let nextTrials = state.trials;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.trials.length) {
        const nextAdaptiveTrial = generateAdaptiveHighLowTrial(
          state.seed,
          nextIndex,
          state.adaptiveLevel,
          state.trials,
        );
        nextTrials = [...state.trials, nextAdaptiveTrial];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
      }

      const nextTrial = nextTrials[nextIndex];
      if (!nextTrial) {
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
        trials: nextTrials,
        adaptiveLevelsHistory: nextHistory,
        trialIndex: nextIndex,
        trialStartedAtMs: action.nowMs,
        trialDeadlineMs: action.nowMs + nextTrial.timeLimitMs,
        trialRemainingMs: nextTrial.timeLimitMs,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'playing'
          ? Math.max(0, state.trialDeadlineMs - action.nowMs)
          : state.trialRemainingMs;
      return {
        ...state,
        paused: true,
        trialRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const trial = state.trials[state.trialIndex];
      if (state.phase === 'playing' && trial) {
        const elapsedBeforePause = Math.max(0, trial.timeLimitMs - state.trialRemainingMs);
        return {
          ...state,
          paused: false,
          trialStartedAtMs: action.nowMs - elapsedBeforePause,
          trialDeadlineMs: action.nowMs + state.trialRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const total = state.config.trials;
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const exprTotal = Math.floor(total * 0.25);
      const exprCorrect = isWin ? exprTotal : Math.floor(exprTotal * 0.2);
      const syntheticStats: HighLowSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 165 : Math.max(0, correct * 90 - (total - correct) * 20),
        trialsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        numberCorrect: correct - exprCorrect,
        numberTotal: total - exprTotal,
        expressionCorrect: exprCorrect,
        expressionTotal: exprTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [410, 440, 470] : [1280, 1410],
        correctReactionTimesMs: isWin ? [410, 440, 470] : [1280],
      };

      const forcedAdaptiveLevel = isWin ? HIGH_LOW_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createHighLowStaircase(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, forcedAdaptiveLevel, [])
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: state.difficulty === 'adaptive' ? forcedStaircase : state.staircase,
        adaptiveLevel:
          state.difficulty === 'adaptive' ? forcedAdaptiveLevel : state.adaptiveLevel,
        adaptiveCorrectRun: 0,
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
      return assertExhaustive(action, `${GAME_ID}:tideSurgeReducer`);
  }
}
