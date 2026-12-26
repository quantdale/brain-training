/**
 * Parity Dash — deterministic Speed + Math binary parity classification engine.
 *
 * Generates rapid-fire integer and arithmetic expression trials using the SDK's
 * seeded RNG (`createRng`), drives a real 7-step 3-up/1-down adaptive staircase
 * (`@/sdk/adaptive`), enforces pause-safe per-trial deadlines, penalizes blind
 * button-mashing, and computes normalized performance scores.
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

export const GAME_ID = 'speed-parity-dash';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type ParityChoice = 'odd' | 'even';
export type ParityOperator = '+' | '-' | '*';
export type PromptKind = 'number' | 'expression';
export type TrialFeedbackKind = 'correct' | 'wrong' | 'timeout';
export type ParityDashPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

/** Points deducted on an active wrong classification (floor 0) to deter mashing. */
export const WRONG_ANSWER_SCORE_PENALTY = 35;

/** Accuracy threshold below which `normalizedResult` is capped at `accuracy`. */
export const ANTI_MASH_ACCURACY_CAP_THRESHOLD = 0.65;

export interface ParityTrial {
  readonly index: number;
  readonly kind: PromptKind;
  readonly displayText: string;
  readonly value: number;
  readonly expectedParity: ParityChoice;
  readonly operator: ParityOperator | null;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface ParityAdaptiveLevelConfig {
  readonly level: number;
  readonly minDigits: 1 | 2 | 3 | 4;
  readonly maxDigits: 1 | 2 | 3 | 4;
  readonly expressionRate: number;
  readonly operators: readonly ParityOperator[];
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const PARITY_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down dynamic adaptive staircase for Parity Dash.
 * Scales digit count, expression mix (+, −, ×), and per-trial sprint ceiling.
 */
export const PARITY_ADAPTIVE_LEVELS: readonly ParityAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    minDigits: 1,
    maxDigits: 2,
    expressionRate: 0,
    operators: [],
    roundTimeMs: 2600,
    challengeRating: 0.16,
  },
  {
    level: 1,
    minDigits: 2,
    maxDigits: 2,
    expressionRate: 0,
    operators: [],
    roundTimeMs: 2250,
    challengeRating: 0.30,
  },
  {
    level: 2,
    minDigits: 2,
    maxDigits: 3,
    expressionRate: 0.2,
    operators: ['+', '-'],
    roundTimeMs: 2000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    minDigits: 3,
    maxDigits: 3,
    expressionRate: 0.4,
    operators: ['+', '-'],
    roundTimeMs: 1800,
    challengeRating: 0.62,
  },
  {
    level: 4,
    minDigits: 3,
    maxDigits: 3,
    expressionRate: 0.55,
    operators: ['+', '-', '*'],
    roundTimeMs: 1600,
    challengeRating: 0.76,
  },
  {
    level: 5,
    minDigits: 3,
    maxDigits: 4,
    expressionRate: 0.7,
    operators: ['+', '-', '*'],
    roundTimeMs: 1450,
    challengeRating: 0.88,
  },
  {
    level: 6,
    minDigits: 4,
    maxDigits: 4,
    expressionRate: 0.85,
    operators: ['+', '-', '*'],
    roundTimeMs: 1300,
    challengeRating: 1.0,
  },
]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly trials: number;
  readonly roundTimeMs: number;
  readonly minDigits: 1 | 2 | 3 | 4;
  readonly maxDigits: 1 | 2 | 3 | 4;
  readonly expressionRate: number;
  readonly operators: readonly ParityOperator[];
  readonly challengeRating: number;
}

export interface LastTrialFeedback {
  readonly kind: TrialFeedbackKind;
  readonly chosenParity: ParityChoice | null;
  readonly expectedParity: ParityChoice;
  readonly pointsDelta: number;
  readonly reactionMs: number | null;
  readonly resolvedValue: number;
}

export interface ParitySessionStats {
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

export interface ParitySessionSummary {
  readonly accuracy: number;
  readonly expressionAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly correctMeanReactionMs: number | null;
  readonly normalizedResult: number;
}

export interface ParityDashState {
  readonly phase: ParityDashPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly trials: readonly ParityTrial[];
  readonly trialIndex: number;
  readonly trialStartedAtMs: number;
  readonly trialDeadlineMs: number;
  readonly trialRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: ParitySessionStats;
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

export type ParityDashAction =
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
  | { readonly type: 'answer'; readonly choice: ParityChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'trial-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-trial'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function parityOf(value: number): ParityChoice {
  return Math.abs(Math.trunc(value)) % 2 === 1 ? 'odd' : 'even';
}

export function oppositeParity(choice: ParityChoice): ParityChoice {
  return choice === 'odd' ? 'even' : 'odd';
}

export function parityLabel(choice: ParityChoice): string {
  return choice === 'odd' ? 'Odd' : 'Even';
}

export function getParityAdaptiveLevel(level: number): ParityAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(PARITY_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return PARITY_ADAPTIVE_LEVELS[clamped];
}

export function createParityStaircase(
  startLevel: number = PARITY_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: PARITY_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepParityAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createParityStaircase(currentLevel);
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

export function computeParityAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getParityAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getParityAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        trials: 24,
        roundTimeMs: 2600,
        minDigits: 1,
        maxDigits: 2,
        expressionRate: 0,
        operators: [],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        trials: 28,
        roundTimeMs: 2050,
        minDigits: 2,
        maxDigits: 3,
        expressionRate: 0.25,
        operators: ['+', '-'],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        trials: 32,
        roundTimeMs: 1650,
        minDigits: 3,
        maxDigits: 3,
        expressionRate: 0.55,
        operators: ['+', '-', '*'],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        trials: 36,
        roundTimeMs: 1350,
        minDigits: 3,
        maxDigits: 4,
        expressionRate: 0.8,
        operators: ['+', '-', '*'],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getParityAdaptiveLevel(PARITY_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        trials: 28,
        roundTimeMs: start.roundTimeMs,
        minDigits: start.minDigits,
        maxDigits: start.maxDigits,
        expressionRate: start.expressionRate,
        operators: start.operators,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

function digitBounds(digits: 1 | 2 | 3 | 4): { readonly min: number; readonly max: number } {
  switch (digits) {
    case 1:
      return { min: 1, max: 9 };
    case 2:
      return { min: 10, max: 99 };
    case 3:
      return { min: 100, max: 999 };
    case 4:
      return { min: 1000, max: 9999 };
  }
}

function pickNumberWithParity(
  rng: ReturnType<typeof createRng>,
  minDigits: 1 | 2 | 3 | 4,
  maxDigits: 1 | 2 | 3 | 4,
  targetParity: ParityChoice,
): number {
  const digits =
    minDigits === maxDigits
      ? minDigits
      : (rng.nextIntRange(minDigits, maxDigits + 1) as 1 | 2 | 3 | 4);
  const { min, max } = digitBounds(digits);
  let candidate = rng.nextIntRange(min, max + 1);
  if (parityOf(candidate) !== targetParity) {
    candidate = candidate < max ? candidate + 1 : candidate - 1;
  }
  return candidate;
}

function makeOddInRange(
  rng: ReturnType<typeof createRng>,
  min: number,
  max: number,
): number {
  let n = rng.nextIntRange(min, max + 1);
  if (n % 2 === 0) {
    n = n < max ? n + 1 : n - 1;
  }
  return n;
}

function makeEvenInRange(
  rng: ReturnType<typeof createRng>,
  min: number,
  max: number,
): number {
  let n = rng.nextIntRange(min, max + 1);
  if (n % 2 !== 0) {
    n = n < max ? n + 1 : n - 1;
  }
  return n;
}

function formatOperatorGlyph(op: ParityOperator): string {
  switch (op) {
    case '+':
      return '+';
    case '-':
      return '\u2212'; // typographic minus (−)
    case '*':
      return '\u00D7'; // typographic multiply (×)
  }
}

function buildExpressionWithParity(
  rng: ReturnType<typeof createRng>,
  operator: ParityOperator,
  tierLevel: number,
  targetParity: ParityChoice,
): { readonly displayText: string; readonly value: number } {
  const upper = tierLevel >= 5;
  const mid = tierLevel >= 4;

  if (operator === '+') {
    const aMin = upper ? 17 : mid ? 12 : 7;
    const aMax = upper ? 79 : mid ? 49 : 29;
    const bMin = upper ? 11 : mid ? 6 : 3;
    const bMax = upper ? 59 : mid ? 39 : 19;

    const a = rng.nextIntRange(aMin, aMax + 1);
    let b = rng.nextIntRange(bMin, bMax + 1);
    if (parityOf(a + b) !== targetParity) {
      b = b < bMax ? b + 1 : b - 1;
    }
    const value = a + b;
    return { displayText: `${a} ${formatOperatorGlyph('+')} ${b}`, value };
  }

  if (operator === '-') {
    const aMin = upper ? 24 : mid ? 16 : 12;
    const aMax = upper ? 98 : mid ? 68 : 39;
    const a = rng.nextIntRange(aMin, aMax + 1);
    const bMin = upper ? 7 : mid ? 4 : 3;
    const bMax = Math.max(bMin + 2, Math.min(upper ? 49 : mid ? 29 : 19, a - 2));
    let b = rng.nextIntRange(bMin, bMax + 1);
    if (parityOf(a - b) !== targetParity) {
      b = b < bMax ? b + 1 : b - 1;
    }
    const value = a - b;
    return { displayText: `${a} ${formatOperatorGlyph('-')} ${b}`, value };
  }

  // Multiplication: explicitly balance odd/even targets so players cannot exploit
  // the 75% natural even bias of random products.
  const aMin = upper ? 5 : 3;
  const aMax = upper ? 23 : 15;
  const bMin = 3;
  const bMax = upper ? 19 : 12;

  let a: number;
  let b: number;
  if (targetParity === 'odd') {
    a = makeOddInRange(rng, aMin, aMax);
    b = makeOddInRange(rng, bMin, bMax);
  } else {
    const mix = rng.next();
    if (mix < 0.4) {
      a = makeEvenInRange(rng, aMin, aMax);
      b = makeOddInRange(rng, bMin, bMax);
    } else if (mix < 0.8) {
      a = makeOddInRange(rng, aMin, aMax);
      b = makeEvenInRange(rng, bMin, bMax);
    } else {
      a = makeEvenInRange(rng, aMin, aMax);
      b = makeEvenInRange(rng, bMin, bMax);
    }
  }
  const value = a * b;
  return { displayText: `${a} ${formatOperatorGlyph('*')} ${b}`, value };
}

function chooseTargetParity(
  rng: ReturnType<typeof createRng>,
  previousTrials: readonly ParityTrial[],
): ParityChoice {
  const n = previousTrials.length;
  // Prevent 4+ identical parities in a row so binary sprints stay sharp.
  if (n >= 3) {
    const p1 = previousTrials[n - 1].expectedParity;
    const p2 = previousTrials[n - 2].expectedParity;
    const p3 = previousTrials[n - 3].expectedParity;
    if (p1 === p2 && p2 === p3) {
      return oppositeParity(p1);
    }
  }
  return rng.next() < 0.5 ? 'odd' : 'even';
}

function buildTrialFromSpec(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly index: number;
  readonly minDigits: 1 | 2 | 3 | 4;
  readonly maxDigits: 1 | 2 | 3 | 4;
  readonly expressionRate: number;
  readonly operators: readonly ParityOperator[];
  readonly timeLimitMs: number;
  readonly tierLevel: number;
  readonly previousTrials: readonly ParityTrial[];
}): ParityTrial {
  const {
    rng,
    index,
    minDigits,
    maxDigits,
    expressionRate,
    operators,
    timeLimitMs,
    tierLevel,
    previousTrials,
  } = params;

  const targetParity = chooseTargetParity(rng, previousTrials);
  const prevDisplay = previousTrials[previousTrials.length - 1]?.displayText ?? null;

  // Keep trial 0 as a clean number so the player locks into rhythm immediately.
  const useExpression =
    index > 0 && operators.length > 0 && expressionRate > 0 && rng.next() < expressionRate;

  let displayText = '';
  let value = 0;
  let operator: ParityOperator | null = null;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (useExpression) {
      operator = rng.pick(operators);
      const built = buildExpressionWithParity(rng, operator, tierLevel, targetParity);
      displayText = built.displayText;
      value = built.value;
    } else {
      operator = null;
      value = pickNumberWithParity(rng, minDigits, maxDigits, targetParity);
      displayText = String(value);
    }
    if (displayText !== prevDisplay) {
      break;
    }
  }

  return {
    index,
    kind: useExpression ? 'expression' : 'number',
    displayText,
    value,
    expectedParity: parityOf(value),
    operator,
    timeLimitMs,
    tierLevel,
  };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 */
export function generateAdaptiveParityTrial(
  seed: string,
  trialIndex: number,
  adaptiveLevel: number,
  previousTrials: readonly ParityTrial[],
): ParityTrial {
  const stepCfg = getParityAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::t${trialIndex}-lvl${stepCfg.level}`,
  );
  return buildTrialFromSpec({
    rng,
    index: trialIndex,
    minDigits: stepCfg.minDigits,
    maxDigits: stepCfg.maxDigits,
    expressionRate: stepCfg.expressionRate,
    operators: stepCfg.operators,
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
      return PARITY_ADAPTIVE_START_LEVEL;
  }
}

/**
 * Deterministic seeded generator for a full session of Parity Dash trials.
 */
export function generateParitySession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly trials: readonly ParityTrial[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const trials: ParityTrial[] = [];
  const tierLevel = fixedTierLevelFor(level);

  for (let i = 0; i < config.trials; i += 1) {
    const progress = config.trials > 1 ? i / (config.trials - 1) : 0;
    const effectiveExprRate =
      config.expressionRate > 0
        ? Math.min(0.92, config.expressionRate * (0.8 + 0.35 * progress))
        : 0;
    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(1150, Math.round(config.roundTimeMs * paceScale));

    const trial = buildTrialFromSpec({
      rng,
      index: i,
      minDigits: config.minDigits,
      maxDigits: config.maxDigits,
      expressionRate: effectiveExprRate,
      operators: config.operators,
      timeLimitMs,
      tierLevel,
      previousTrials: trials,
    });
    trials.push(trial);
  }

  return { config, trials };
}

export function createEmptyStats(): ParitySessionStats {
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
  trial: ParityTrial,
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
  stats: ParitySessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): ParitySessionSummary {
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

export function createInitialParityDashState(): ParityDashState {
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
    staircase: createParityStaircase(PARITY_ADAPTIVE_START_LEVEL),
    adaptiveLevel: PARITY_ADAPTIVE_START_LEVEL,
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
  stats: ParitySessionStats,
  trial: ParityTrial,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsDelta: number,
): ParitySessionStats {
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
  const stepCfg = getParityAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    minDigits: stepCfg.minDigits,
    maxDigits: stepCfg.maxDigits,
    expressionRate: stepCfg.expressionRate,
    operators: stepCfg.operators,
    challengeRating: computeParityAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function parityDashReducer(
  state: ParityDashState,
  action: ParityDashAction,
): ParityDashState {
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
      const staircase = createParityStaircase(PARITY_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let trials: readonly ParityTrial[];

      if (isAdaptive) {
        const startStep = getParityAdaptiveLevel(PARITY_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          minDigits: startStep.minDigits,
          maxDigits: startStep.maxDigits,
          expressionRate: startStep.expressionRate,
          operators: startStep.operators,
          challengeRating: startStep.challengeRating,
        };
        trials = [
          generateAdaptiveParityTrial(action.seed, 0, PARITY_ADAPTIVE_START_LEVEL, []),
        ];
      } else {
        const generated = generateParitySession(action.seed, state.difficulty);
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
        adaptiveLevelsHistory: isAdaptive ? [PARITY_ADAPTIVE_START_LEVEL] : [],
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
      const isCorrect = action.choice === trial.expectedParity;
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
          chosenParity: action.choice,
          expectedParity: trial.expectedParity,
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
          chosenParity: null,
          expectedParity: trial.expectedParity,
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
        const nextAdaptiveTrial = generateAdaptiveParityTrial(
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
      const exprTotal = Math.floor(total * 0.4);
      const exprCorrect = isWin ? exprTotal : Math.floor(exprTotal * 0.2);
      const syntheticStats: ParitySessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 170 : Math.max(0, correct * 90 - (total - correct) * 20),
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

      const forcedAdaptiveLevel = isWin ? PARITY_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createParityStaircase(forcedAdaptiveLevel);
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
      return assertExhaustive(action, `${GAME_ID}:parityDashReducer`);
  }
}
