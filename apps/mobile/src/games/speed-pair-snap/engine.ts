/**
 * Snap Pairs — deterministic Speed + Attention clerical perceptual-speed engine.
 *
 * Generates twin alphanumeric reef code strings using the SDK's seeded RNG
 * (`createRng`), drives a real 7-step 3-up/1-down adaptive staircase
 * (`@/sdk/adaptive`), balances ~50% exact match / ~50% mismatch with no 3+
 * identical answers in a row, scales from clear diffs to visual confusables and
 * adjacent transpositions, enforces pause-safe per-trial deadlines, penalizes
 * blind button-mashing, and computes normalized performance scores.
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

export const GAME_ID = 'speed-pair-snap';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type PairChoice = 'same' | 'different';
export type MismatchMode =
  | 'clear'
  | 'confusable'
  | 'confusable-or-transposition'
  | 'middle-subtle';
export type MismatchKind = 'none' | 'clear' | 'confusable' | 'transposition';
export type TrialFeedbackKind = 'correct' | 'wrong' | 'timeout';
export type PairSnapPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

/** Points deducted on an active wrong classification (floor 0) to deter mashing. */
export const WRONG_ANSWER_SCORE_PENALTY = 35;

/** Accuracy threshold below which `normalizedResult` is capped at `accuracy`. */
export const ANTI_MASH_ACCURACY_CAP_THRESHOLD = 0.65;

/** Unambiguous uppercase letters (A..Z excluding O and I). */
export const SAFE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Unambiguous digits (2..9, excluding 0 and 1). */
export const SAFE_DIGITS = '23456789';

/** Combined unambiguous alphanumeric character pool. */
export const SAFE_ALPHABET = `${SAFE_LETTERS}${SAFE_DIGITS}`;

/**
 * Visually confusable character pairs used on mid-to-high tiers to challenge
 * high-speed clerical discrimination.
 */
export const CONFUSABLE_PAIRS: readonly (readonly [string, string])[] = Object.freeze([
  ['M', 'N'],
  ['B', '8'],
  ['5', 'S'],
  ['K', 'X'],
  ['E', 'F'],
  ['C', 'G'],
  ['P', 'R'],
]);

export const CONFUSABLE_MAP: Readonly<Record<string, string>> = Object.freeze(
  CONFUSABLE_PAIRS.reduce<Record<string, string>>((acc, [a, b]) => {
    acc[a] = b;
    acc[b] = a;
    return acc;
  }, {}),
);

const CONFUSABLE_CHARS: readonly string[] = Object.freeze(Object.keys(CONFUSABLE_MAP));

export interface PairSnapTrial {
  readonly index: number;
  readonly topCode: string;
  readonly bottomCode: string;
  readonly expectedChoice: PairChoice;
  readonly mismatchKind: MismatchKind;
  /** Sorted 0-based character positions where `topCode[i] !== bottomCode[i]`. */
  readonly diffIndices: readonly number[];
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface PairSnapAdaptiveLevelConfig {
  readonly level: number;
  readonly codeLength: 3 | 4 | 5 | 6;
  readonly mismatchMode: MismatchMode;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const PAIR_SNAP_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down dynamic adaptive staircase for Snap Pairs.
 * Scales code string length (3..6), mismatch subtlety (clear -> confusable ->
 * transposition -> middle-subtle), and per-trial sprint ceiling.
 */
export const PAIR_SNAP_ADAPTIVE_LEVELS: readonly PairSnapAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      codeLength: 3,
      mismatchMode: 'clear',
      roundTimeMs: 2800,
      challengeRating: 0.16,
    },
    {
      level: 1,
      codeLength: 4,
      mismatchMode: 'clear',
      roundTimeMs: 2500,
      challengeRating: 0.30,
    },
    {
      level: 2,
      codeLength: 4,
      mismatchMode: 'confusable',
      roundTimeMs: 2250,
      challengeRating: 0.46,
    },
    {
      level: 3,
      codeLength: 5,
      mismatchMode: 'confusable',
      roundTimeMs: 2100,
      challengeRating: 0.62,
    },
    {
      level: 4,
      codeLength: 5,
      mismatchMode: 'confusable-or-transposition',
      roundTimeMs: 1950,
      challengeRating: 0.76,
    },
    {
      level: 5,
      codeLength: 6,
      mismatchMode: 'confusable-or-transposition',
      roundTimeMs: 1850,
      challengeRating: 0.88,
    },
    {
      level: 6,
      codeLength: 6,
      mismatchMode: 'middle-subtle',
      roundTimeMs: 1650,
      challengeRating: 1.0,
    },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly trials: number;
  readonly roundTimeMs: number;
  readonly codeLength: 3 | 4 | 5 | 6;
  readonly mismatchMode: MismatchMode;
  readonly challengeRating: number;
}

export interface LastTrialFeedback {
  readonly kind: TrialFeedbackKind;
  readonly chosenChoice: PairChoice | null;
  readonly expectedChoice: PairChoice;
  readonly mismatchKind: MismatchKind;
  readonly diffIndices: readonly number[];
  readonly pointsDelta: number;
  readonly reactionMs: number | null;
}

export interface PairSnapSessionStats {
  readonly score: number;
  readonly trialsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly matchCorrect: number;
  readonly matchTotal: number;
  readonly mismatchCorrect: number;
  readonly mismatchTotal: number;
  readonly subtleCorrect: number;
  readonly subtleTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly correctReactionTimesMs: readonly number[];
}

export interface PairSnapSessionSummary {
  readonly accuracy: number;
  readonly matchAccuracy: number | null;
  readonly mismatchAccuracy: number | null;
  readonly subtleCatchAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly correctMeanReactionMs: number | null;
  readonly normalizedResult: number;
}

export interface PairSnapState {
  readonly phase: PairSnapPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly trials: readonly PairSnapTrial[];
  readonly trialIndex: number;
  readonly trialStartedAtMs: number;
  readonly trialDeadlineMs: number;
  readonly trialRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: PairSnapSessionStats;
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

export type PairSnapAction =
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
  | { readonly type: 'answer'; readonly choice: PairChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'trial-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-trial'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function oppositeChoice(choice: PairChoice): PairChoice {
  return choice === 'same' ? 'different' : 'same';
}

export function choiceLabel(choice: PairChoice): string {
  return choice === 'same' ? 'Exact Match' : 'Different';
}

export function computeDiffIndices(topCode: string, bottomCode: string): readonly number[] {
  const len = Math.max(topCode.length, bottomCode.length);
  const diffs: number[] = [];
  for (let i = 0; i < len; i += 1) {
    if (topCode[i] !== bottomCode[i]) {
      diffs.push(i);
    }
  }
  return diffs;
}

export function getPairSnapAdaptiveLevel(level: number): PairSnapAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(PAIR_SNAP_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return PAIR_SNAP_ADAPTIVE_LEVELS[clamped];
}

export function createPairSnapStaircase(
  startLevel: number = PAIR_SNAP_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: PAIR_SNAP_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepPairSnapAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createPairSnapStaircase(currentLevel);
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

export function computePairSnapAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getPairSnapAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getPairSnapAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        trials: 20,
        roundTimeMs: 2800,
        codeLength: 3,
        mismatchMode: 'clear',
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        trials: 24,
        roundTimeMs: 2250,
        codeLength: 4,
        mismatchMode: 'confusable',
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        trials: 28,
        roundTimeMs: 1950,
        codeLength: 5,
        mismatchMode: 'confusable-or-transposition',
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        trials: 32,
        roundTimeMs: 1650,
        codeLength: 6,
        mismatchMode: 'middle-subtle',
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getPairSnapAdaptiveLevel(PAIR_SNAP_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        trials: 24,
        roundTimeMs: start.roundTimeMs,
        codeLength: start.codeLength,
        mismatchMode: start.mismatchMode,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

function isDigitChar(ch: string): boolean {
  return ch >= '2' && ch <= '9';
}

function pickCharFromPool(
  rng: ReturnType<typeof createRng>,
  pool: string,
  exclude?: string,
): string {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const ch = pool[rng.nextIntRange(0, pool.length)];
    if (ch !== exclude) return ch;
  }
  for (let i = 0; i < pool.length; i += 1) {
    if (pool[i] !== exclude) return pool[i];
  }
  return pool[0];
}

/**
 * Build an alphanumeric code of `length` with balanced letter/digit mix and
 * no identical adjacent characters (ensuring crisp readability and valid
 * adjacent transpositions at any position).
 */
function buildBaseCodeChars(
  rng: ReturnType<typeof createRng>,
  length: number,
  includeConfusableSeed: boolean,
): string[] {
  const chars: string[] = [];
  let digitCount = 0;
  const maxDigits = Math.max(1, Math.floor(length / 2));

  for (let i = 0; i < length; i += 1) {
    const prev = i > 0 ? chars[i - 1] : undefined;
    const mustPickDigit = i === length - 1 && digitCount === 0;
    const wantDigit =
      mustPickDigit || (digitCount < maxDigits && rng.next() < 0.38);
    const pool = wantDigit ? SAFE_DIGITS : SAFE_LETTERS;
    const nextChar = pickCharFromPool(rng, pool, prev);
    chars.push(nextChar);
    if (isDigitChar(nextChar)) {
      digitCount += 1;
    }
  }

  // On confusable tiers, also seed confusable characters into EXACT MATCH trials
  // so players cannot infer "different" merely from seeing an M/N/B/8/5/S glyph.
  if (includeConfusableSeed && !chars.some((ch) => CONFUSABLE_MAP[ch] !== undefined)) {
    const pos = rng.nextIntRange(0, length);
    const prev = pos > 0 ? chars[pos - 1] : undefined;
    const next = pos < length - 1 ? chars[pos + 1] : undefined;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = rng.pick(CONFUSABLE_CHARS);
      if (candidate !== prev && candidate !== next) {
        chars[pos] = candidate;
        break;
      }
    }
  }

  return chars;
}

function chooseTargetAnswer(
  rng: ReturnType<typeof createRng>,
  previousTrials: readonly PairSnapTrial[],
): PairChoice {
  const n = previousTrials.length;
  // Strictly prevent 3+ identical answers in a row (max consecutive run is 2).
  if (n >= 2) {
    const p1 = previousTrials[n - 1].expectedChoice;
    const p2 = previousTrials[n - 2].expectedChoice;
    if (p1 === p2) {
      return oppositeChoice(p1);
    }
  }

  // Soft balance around 50/50 without becoming predictable.
  let sameCount = 0;
  let diffCount = 0;
  for (let i = 0; i < n; i += 1) {
    if (previousTrials[i].expectedChoice === 'same') sameCount += 1;
    else diffCount += 1;
  }
  const imbalance = sameCount - diffCount;
  let sameProbability = 0.5;
  if (imbalance >= 3) sameProbability = 0.3;
  else if (imbalance <= -3) sameProbability = 0.7;

  return rng.next() < sameProbability ? 'same' : 'different';
}

function pickClearReplacement(
  rng: ReturnType<typeof createRng>,
  original: string,
): string {
  const confusablePartner = CONFUSABLE_MAP[original];
  // Prefer switching character class (letter <-> digit) or picking a visually distinct char.
  const primaryPool = isDigitChar(original) ? SAFE_LETTERS : SAFE_DIGITS;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = primaryPool[rng.nextIntRange(0, primaryPool.length)];
    if (candidate !== original && candidate !== confusablePartner) {
      return candidate;
    }
  }
  for (let i = 0; i < SAFE_ALPHABET.length; i += 1) {
    const candidate = SAFE_ALPHABET[i];
    if (candidate !== original && candidate !== confusablePartner) {
      return candidate;
    }
  }
  return original === 'A' ? '7' : 'A';
}

function pickCandidateIndices(length: number, middleOnly: boolean): number[] {
  if (middleOnly && length >= 4) {
    const indices: number[] = [];
    for (let i = 1; i <= length - 2; i += 1) {
      indices.push(i);
    }
    return indices;
  }
  const indices: number[] = [];
  for (let i = 0; i < length; i += 1) {
    indices.push(i);
  }
  return indices;
}

function pickTranspositionStart(
  rng: ReturnType<typeof createRng>,
  chars: readonly string[],
  middleOnly: boolean,
): number | null {
  const minStart = middleOnly && chars.length >= 5 ? 1 : 0;
  const maxStart =
    middleOnly && chars.length >= 5 ? chars.length - 3 : chars.length - 2;
  const validStarts: number[] = [];
  for (let i = minStart; i <= maxStart; i += 1) {
    if (chars[i] !== chars[i + 1]) {
      validStarts.push(i);
    }
  }
  if (validStarts.length === 0) return null;
  return rng.pick(validStarts);
}

function applyMismatchMutation(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly baseChars: readonly string[];
  readonly mismatchMode: MismatchMode;
}): {
  readonly topCode: string;
  readonly bottomCode: string;
  readonly mismatchKind: Exclude<MismatchKind, 'none'>;
  readonly diffIndices: readonly number[];
} {
  const { rng, baseChars, mismatchMode } = params;
  const top = [...baseChars];
  const bottom = [...baseChars];
  const middleOnly = mismatchMode === 'middle-subtle';

  const allowTransposition =
    mismatchMode === 'confusable-or-transposition' ||
    mismatchMode === 'middle-subtle';
  const useTransposition = allowTransposition && rng.next() < 0.5;

  if (useTransposition) {
    const start = pickTranspositionStart(rng, top, middleOnly);
    if (start !== null) {
      const tmp = bottom[start];
      bottom[start] = bottom[start + 1];
      bottom[start + 1] = tmp;
      const topCode = top.join('');
      const bottomCode = bottom.join('');
      return {
        topCode,
        bottomCode,
        mismatchKind: 'transposition',
        diffIndices: [start, start + 1],
      };
    }
  }

  const candidatePositions = pickCandidateIndices(top.length, middleOnly);

  if (mismatchMode === 'clear') {
    const pos = rng.pick(candidatePositions);
    bottom[pos] = pickClearReplacement(rng, top[pos]);
    return {
      topCode: top.join(''),
      bottomCode: bottom.join(''),
      mismatchKind: 'clear',
      diffIndices: [pos],
    };
  }

  // Confusable single-character swap: prefer an existing confusable glyph in the
  // allowed range, otherwise place a confusable pair at a chosen allowed position.
  const existingConfusablePositions = candidatePositions.filter(
    (idx) => CONFUSABLE_MAP[top[idx]] !== undefined,
  );
  if (existingConfusablePositions.length > 0) {
    const pos = rng.pick(existingConfusablePositions);
    bottom[pos] = CONFUSABLE_MAP[top[pos]];
    return {
      topCode: top.join(''),
      bottomCode: bottom.join(''),
      mismatchKind: 'confusable',
      diffIndices: [pos],
    };
  }

  const pos = rng.pick(candidatePositions);
  const [a, b] = rng.pick(CONFUSABLE_PAIRS);
  const swapOrder = rng.next() < 0.5;
  top[pos] = swapOrder ? a : b;
  bottom[pos] = swapOrder ? b : a;
  return {
    topCode: top.join(''),
    bottomCode: bottom.join(''),
    mismatchKind: 'confusable',
    diffIndices: [pos],
  };
}

function buildTrialFromSpec(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly index: number;
  readonly codeLength: 3 | 4 | 5 | 6;
  readonly mismatchMode: MismatchMode;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
  readonly previousTrials: readonly PairSnapTrial[];
}): PairSnapTrial {
  const {
    rng,
    index,
    codeLength,
    mismatchMode,
    timeLimitMs,
    tierLevel,
    previousTrials,
  } = params;

  const expectedChoice = chooseTargetAnswer(rng, previousTrials);
  const prevTop = previousTrials[previousTrials.length - 1]?.topCode ?? null;
  const includeConfusableSeed = mismatchMode !== 'clear';

  let topCode = '';
  let bottomCode = '';
  let mismatchKind: MismatchKind = 'none';
  let diffIndices: readonly number[] = [];

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const baseChars = buildBaseCodeChars(rng, codeLength, includeConfusableSeed);
    if (expectedChoice === 'same') {
      topCode = baseChars.join('');
      bottomCode = topCode;
      mismatchKind = 'none';
      diffIndices = [];
    } else {
      const mutated = applyMismatchMutation({
        rng,
        baseChars,
        mismatchMode,
      });
      topCode = mutated.topCode;
      bottomCode = mutated.bottomCode;
      mismatchKind = mutated.mismatchKind;
      diffIndices = mutated.diffIndices;
    }
    if (topCode !== prevTop) {
      break;
    }
  }

  return {
    index,
    topCode,
    bottomCode,
    expectedChoice,
    mismatchKind,
    diffIndices,
    timeLimitMs,
    tierLevel,
  };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 */
export function generateAdaptivePairSnapTrial(
  seed: string,
  trialIndex: number,
  adaptiveLevel: number,
  previousTrials: readonly PairSnapTrial[],
): PairSnapTrial {
  const stepCfg = getPairSnapAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::t${trialIndex}-lvl${stepCfg.level}`,
  );
  return buildTrialFromSpec({
    rng,
    index: trialIndex,
    codeLength: stepCfg.codeLength,
    mismatchMode: stepCfg.mismatchMode,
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
      return PAIR_SNAP_ADAPTIVE_START_LEVEL;
  }
}

/**
 * Deterministic seeded generator for a full session of Snap Pairs trials.
 */
export function generatePairSnapSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly trials: readonly PairSnapTrial[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const trials: PairSnapTrial[] = [];
  const tierLevel = fixedTierLevelFor(level);

  for (let i = 0; i < config.trials; i += 1) {
    const progress = config.trials > 1 ? i / (config.trials - 1) : 0;
    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.06 : 1;
    const timeLimitMs = Math.max(1450, Math.round(config.roundTimeMs * paceScale));

    const trial = buildTrialFromSpec({
      rng,
      index: i,
      codeLength: config.codeLength,
      mismatchMode: config.mismatchMode,
      timeLimitMs,
      tierLevel,
      previousTrials: trials,
    });
    trials.push(trial);
  }

  return { config, trials };
}

export function createEmptyStats(): PairSnapSessionStats {
  return {
    score: 0,
    trialsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    matchCorrect: 0,
    matchTotal: 0,
    mismatchCorrect: 0,
    mismatchTotal: 0,
    subtleCorrect: 0,
    subtleTotal: 0,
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
  trial: PairSnapTrial,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, trial.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 10) * 12;
  const subtleBonus =
    trial.mismatchKind === 'confusable' || trial.mismatchKind === 'transposition'
      ? 25
      : 0;
  return base + speedBonus + streakBonus + subtleBonus;
}

/**
 * Compute session metrics and anti-exploit normalized score in [0, 1].
 *
 * Weights: accuracy 0.68 + speed 0.22 + streak 0.10.
 * Anti-exploit cap: when accuracy < 0.65, `normalizedResult <= accuracy` so
 * 50% blind button-mashing cannot achieve an inflated score.
 */
export function computeSessionSummary(
  stats: PairSnapSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): PairSnapSessionSummary {
  const accuracy = stats.trialsPlayed > 0 ? stats.correctCount / stats.trialsPlayed : 0;
  const matchAccuracy =
    stats.matchTotal > 0 ? stats.matchCorrect / stats.matchTotal : null;
  const mismatchAccuracy =
    stats.mismatchTotal > 0 ? stats.mismatchCorrect / stats.mismatchTotal : null;
  const subtleCatchAccuracy =
    stats.subtleTotal > 0 ? stats.subtleCorrect / stats.subtleTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const correctMeanReactionMs = meanOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      matchAccuracy,
      mismatchAccuracy,
      subtleCatchAccuracy,
      meanReactionMs,
      correctMeanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.correctCount === 0 || stats.trialsPlayed === 0) {
    return {
      accuracy,
      matchAccuracy,
      mismatchAccuracy,
      subtleCatchAccuracy,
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
          1 - (correctMeanReactionMs - 400) / Math.max(650, config.roundTimeMs - 400),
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
    matchAccuracy,
    mismatchAccuracy,
    subtleCatchAccuracy,
    meanReactionMs,
    correctMeanReactionMs,
    normalizedResult,
  };
}

export function createInitialPairSnapState(): PairSnapState {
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
    staircase: createPairSnapStaircase(PAIR_SNAP_ADAPTIVE_START_LEVEL),
    adaptiveLevel: PAIR_SNAP_ADAPTIVE_START_LEVEL,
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
  stats: PairSnapSessionStats,
  trial: PairSnapTrial,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsDelta: number,
): PairSnapSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  const isMatch = trial.expectedChoice === 'same';
  const isSubtle =
    trial.mismatchKind === 'confusable' || trial.mismatchKind === 'transposition';

  return {
    score: Math.max(0, stats.score + pointsDelta),
    trialsPlayed: stats.trialsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    matchCorrect: stats.matchCorrect + (isMatch && correct ? 1 : 0),
    matchTotal: stats.matchTotal + (isMatch ? 1 : 0),
    mismatchCorrect: stats.mismatchCorrect + (!isMatch && correct ? 1 : 0),
    mismatchTotal: stats.mismatchTotal + (!isMatch ? 1 : 0),
    subtleCorrect: stats.subtleCorrect + (isSubtle && correct ? 1 : 0),
    subtleTotal: stats.subtleTotal + (isSubtle ? 1 : 0),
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
  const stepCfg = getPairSnapAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    codeLength: stepCfg.codeLength,
    mismatchMode: stepCfg.mismatchMode,
    challengeRating: computePairSnapAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function pairSnapReducer(
  state: PairSnapState,
  action: PairSnapAction,
): PairSnapState {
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
      const staircase = createPairSnapStaircase(PAIR_SNAP_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let trials: readonly PairSnapTrial[];

      if (isAdaptive) {
        const startStep = getPairSnapAdaptiveLevel(PAIR_SNAP_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          codeLength: startStep.codeLength,
          mismatchMode: startStep.mismatchMode,
          challengeRating: startStep.challengeRating,
        };
        trials = [
          generateAdaptivePairSnapTrial(action.seed, 0, PAIR_SNAP_ADAPTIVE_START_LEVEL, []),
        ];
      } else {
        const generated = generatePairSnapSession(action.seed, state.difficulty);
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
        adaptiveLevelsHistory: isAdaptive ? [PAIR_SNAP_ADAPTIVE_START_LEVEL] : [],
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
          mismatchKind: trial.mismatchKind,
          diffIndices: trial.diffIndices,
          pointsDelta,
          reactionMs,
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
          mismatchKind: trial.mismatchKind,
          diffIndices: trial.diffIndices,
          pointsDelta: 0,
          reactionMs: null,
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
        const nextAdaptiveTrial = generateAdaptivePairSnapTrial(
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
      const matchTotal = Math.floor(total / 2);
      const mismatchTotal = total - matchTotal;
      const matchCorrect = isWin ? matchTotal : Math.floor(correct / 2);
      const mismatchCorrect = isWin ? mismatchTotal : correct - matchCorrect;
      const subtleTotal = mismatchTotal;
      const subtleCorrect = mismatchCorrect;
      const syntheticStats: PairSnapSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 170 : Math.max(0, correct * 90 - (total - correct) * 20),
        trialsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        matchCorrect,
        matchTotal,
        mismatchCorrect,
        mismatchTotal,
        subtleCorrect,
        subtleTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [480, 510, 540] : [1320, 1480],
        correctReactionTimesMs: isWin ? [480, 510, 540] : [1320],
      };

      const forcedAdaptiveLevel = isWin ? PAIR_SNAP_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createPairSnapStaircase(forcedAdaptiveLevel);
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
      return assertExhaustive(action, `${GAME_ID}:pairSnapReducer`);
  }
}
