/**
 * Letter Surge (`speed-vowel-sprint`) — deterministic Speed + Language
 * orthographic & lexical decision sprint engine.
 *
 * Uses the SDK's seeded RNG (`createRng`), Seen-Item LRU deck over the 120-item
 * lexical bank (`selectUnseenFirst`, `markSeenIds`), and a real 7-step
 * 3-up / 1-down adaptive staircase (`@/sdk/adaptive`) that scales from fast
 * single-letter runes (Levels 0..2) into Meyer & Schvaneveldt lexical decision
 * sprints (Levels 3..6) with shrinking trial deadlines (`2500ms -> 1150ms`)
 * and live `challengeRating` (`0.20 -> 0.94`).
 */
import {
  assertExhaustive,
  createRng,
  markSeenIds,
  selectUnseenFirst,
  type DifficultyLevel,
} from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import {
  challengeRatingForDifficulty,
  clamp01,
} from '@/components/game-host/studio-persist';

import {
  CONSONANT_LETTERS,
  LEXICAL_BANK,
  PSEUDOWORD_ITEMS,
  REAL_WORD_ITEMS,
  VOWEL_LETTERS,
  type LexicalItem,
  type SprintMode,
  type SprintSide,
} from './content/lexical-bank';

export {
  CONSONANT_LETTERS,
  LEXICAL_BANK,
  PSEUDOWORD_ITEMS,
  PSEUDOWORD_TOKENS,
  REAL_WORD_ITEMS,
  REAL_WORD_TOKENS,
  TUTORIAL_LETTER,
  TUTORIAL_PSEUDOWORD,
  VOWEL_LETTERS,
  type LexicalItem,
  type SprintMode,
  type SprintSide,
} from './content/lexical-bank';

export const GAME_ID = 'speed-vowel-sprint' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export type TrialFeedbackKind = 'correct' | 'wrong' | 'timeout';
export type LetterSurgePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

/** Points deducted on an active wrong sprint tap (floor 0) to deter mashing. */
export const WRONG_ANSWER_SCORE_PENALTY = 35;

/** Accuracy threshold below which `normalizedResult` is capped at `accuracy`. */
export const ANTI_MASH_ACCURACY_CAP_THRESHOLD = 0.65;

export interface ModeLabels {
  readonly modeHeader: string;
  readonly leftLabel: string;
  readonly rightLabel: string;
}

export interface LetterSurgeTrial {
  readonly index: number;
  readonly mode: SprintMode;
  readonly modeHeader: string;
  readonly leftLabel: string;
  readonly rightLabel: string;
  readonly itemId: string;
  readonly stimulus: string;
  readonly expectedSide: SprintSide;
  readonly isModeShift: boolean;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface LetterSurgeAdaptiveLevelConfig {
  readonly level: number;
  readonly mode: SprintMode;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const LETTER_SURGE_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down dynamic adaptive staircase for Letter Surge.
 * Levels 0..2 train orthographic Vowel/Consonant speed; Levels 3..6 escalate
 * into Meyer & Schvaneveldt Real Word vs. Fake Word lexical decision sprints.
 */
export const LETTER_SURGE_ADAPTIVE_LEVELS: readonly LetterSurgeAdaptiveLevelConfig[] =
  Object.freeze([
    { level: 0, mode: 'letter', roundTimeMs: 2500, challengeRating: 0.20 },
    { level: 1, mode: 'letter', roundTimeMs: 2200, challengeRating: 0.32 },
    { level: 2, mode: 'letter', roundTimeMs: 1950, challengeRating: 0.45 },
    { level: 3, mode: 'lexical', roundTimeMs: 1750, challengeRating: 0.60 },
    { level: 4, mode: 'lexical', roundTimeMs: 1550, challengeRating: 0.72 },
    { level: 5, mode: 'lexical', roundTimeMs: 1350, challengeRating: 0.84 },
    { level: 6, mode: 'lexical', roundTimeMs: 1150, challengeRating: 0.94 },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly trials: number;
  readonly mode: SprintMode;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export interface LastTrialFeedback {
  readonly kind: TrialFeedbackKind;
  readonly chosenSide: SprintSide | null;
  readonly expectedSide: SprintSide;
  readonly expectedPaddleLabel: string;
  readonly pointsDelta: number;
  readonly reactionMs: number | null;
  readonly stimulus: string;
}

export interface LetterSurgeSessionStats {
  readonly score: number;
  readonly trialsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly letterTotal: number;
  readonly letterCorrect: number;
  readonly lexicalTotal: number;
  readonly lexicalCorrect: number;
  readonly lexicalAccuracy: number | null;
  readonly streak: number;
  readonly maxStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly correctReactionTimesMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
}

export interface LetterSurgeSessionSummary {
  readonly accuracy: number;
  readonly letterAccuracy: number | null;
  readonly lexicalAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly meanCorrectRtMs: number | null;
  readonly maxStreak: number;
  readonly normalizedResult: number;
}

export interface OrderedLexicalPool {
  readonly realOrder: readonly LexicalItem[];
  readonly fakeOrder: readonly LexicalItem[];
}

export interface LetterSurgeState {
  readonly phase: LetterSurgePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly seenItemIds: readonly string[];
  readonly lexicalPool: OrderedLexicalPool;
  readonly realCursor: number;
  readonly fakeCursor: number;
  readonly usedLexicalIds: readonly string[];
  readonly config: DifficultyConfig;
  readonly trials: readonly LetterSurgeTrial[];
  readonly trialIndex: number;
  readonly trialStartedAtMs: number;
  readonly trialDeadlineMs: number;
  readonly trialRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: LetterSurgeSessionStats;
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

export type LetterSurgeAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
      readonly seenItemIds?: readonly string[];
    }
  | { readonly type: 'answer'; readonly choice: SprintSide; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'trial-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-trial'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function oppositeSide(side: SprintSide): SprintSide {
  return side === 'left' ? 'right' : 'left';
}

export function modeLabelsFor(mode: SprintMode): ModeLabels {
  if (mode === 'letter') {
    return {
      modeHeader: 'VOWEL OR CONSONANT',
      leftLabel: 'VOWEL',
      rightLabel: 'CONSONANT',
    };
  }
  return {
    modeHeader: 'REAL OR FAKE WORD',
    leftLabel: 'REAL WORD',
    rightLabel: 'FAKE WORD',
  };
}

export function paddleLabelForTrial(trial: LetterSurgeTrial, side: SprintSide): string {
  return side === 'left' ? trial.leftLabel : trial.rightLabel;
}

export function getLetterSurgeAdaptiveLevel(
  level: number,
): LetterSurgeAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(LETTER_SURGE_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return LETTER_SURGE_ADAPTIVE_LEVELS[clamped];
}

export function createLetterSurgeStaircase(
  startLevel: number = LETTER_SURGE_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: LETTER_SURGE_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepLetterSurgeAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createLetterSurgeStaircase(currentLevel);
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

export function computeLetterSurgeAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getLetterSurgeAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getLetterSurgeAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/** Record played lexical item IDs in the shared LRU deck keyed by `GAME_ID`. */
export function markLexicalItemsSeen(itemIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, itemIds, LEXICAL_BANK.length);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        trials: 18,
        mode: 'letter',
        roundTimeMs: 2500,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        trials: 22,
        mode: 'lexical',
        roundTimeMs: 1850,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        trials: 26,
        mode: 'lexical',
        roundTimeMs: 1500,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        trials: 30,
        mode: 'lexical',
        roundTimeMs: 1180,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getLetterSurgeAdaptiveLevel(LETTER_SURGE_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        trials: 24,
        mode: start.mode,
        roundTimeMs: start.roundTimeMs,
        challengeRating: start.challengeRating,
      };
    }
  }
}

/**
 * Deterministically order both real words and pseudowords so unseen lexical
 * tokens appear first (shuffled via `createRng`), followed by oldest-seen tokens.
 */
export function orderLexicalPoolForSession(
  seed: string,
  level: DifficultyLevel,
  seenItemIds: readonly string[] = [],
): OrderedLexicalPool {
  const realRng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${CONTENT_VERSION}::real::${level}::${seed}`,
  );
  const fakeRng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${CONTENT_VERSION}::fake::${level}::${seed}`,
  );
  return Object.freeze({
    realOrder: Object.freeze(
      selectUnseenFirst(REAL_WORD_ITEMS, seenItemIds, REAL_WORD_ITEMS.length, realRng),
    ),
    fakeOrder: Object.freeze(
      selectUnseenFirst(PSEUDOWORD_ITEMS, seenItemIds, PSEUDOWORD_ITEMS.length, fakeRng),
    ),
  });
}

/**
 * Pick the next expected side while guaranteeing:
 *  - at most 3 consecutive identical answers, and
 *  - a balanced ~50/50 split across the session (max running drift of 3).
 */
function chooseTargetSide(
  rng: ReturnType<typeof createRng>,
  previousTrials: readonly LetterSurgeTrial[],
): SprintSide {
  const n = previousTrials.length;
  if (n >= 3) {
    const s1 = previousTrials[n - 1].expectedSide;
    const s2 = previousTrials[n - 2].expectedSide;
    const s3 = previousTrials[n - 3].expectedSide;
    if (s1 === s2 && s2 === s3) {
      return oppositeSide(s1);
    }
  }

  let leftCount = 0;
  let rightCount = 0;
  for (let i = 0; i < n; i += 1) {
    if (previousTrials[i].expectedSide === 'left') {
      leftCount += 1;
    } else {
      rightCount += 1;
    }
  }
  if (leftCount - rightCount >= 3) return 'right';
  if (rightCount - leftCount >= 3) return 'left';

  return rng.next() < 0.5 ? 'left' : 'right';
}

function pickLetterRune(
  rng: ReturnType<typeof createRng>,
  targetSide: SprintSide,
  previousTrials: readonly LetterSurgeTrial[],
): string {
  const pool = targetSide === 'left' ? VOWEL_LETTERS : CONSONANT_LETTERS;
  const lastStimulus = previousTrials[previousTrials.length - 1]?.stimulus ?? null;
  const nonAdjacent = pool.filter((letter) => letter !== lastStimulus);
  return rng.pick(nonAdjacent.length > 0 ? nonAdjacent : pool);
}

export interface AdaptiveTrialStepResult {
  readonly trial: LetterSurgeTrial;
  readonly nextRealCursor: number;
  readonly nextFakeCursor: number;
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level,
 * seamlessly shifting between `letter` (Levels 0..2) and `lexical` (Levels 3..6).
 */
export function generateAdaptiveLetterSurgeTrial(params: {
  readonly seed: string;
  readonly trialIndex: number;
  readonly adaptiveLevel: number;
  readonly lexicalPool: OrderedLexicalPool;
  readonly realCursor: number;
  readonly fakeCursor: number;
  readonly previousTrials: readonly LetterSurgeTrial[];
}): AdaptiveTrialStepResult {
  const {
    seed,
    trialIndex,
    adaptiveLevel,
    lexicalPool,
    realCursor,
    fakeCursor,
    previousTrials,
  } = params;

  const stepCfg = getLetterSurgeAdaptiveLevel(adaptiveLevel);
  const labels = modeLabelsFor(stepCfg.mode);
  const prevTrial = previousTrials[previousTrials.length - 1] ?? null;
  const isModeShift = prevTrial !== null && prevTrial.mode !== stepCfg.mode;

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${CONTENT_VERSION}::adaptive::${seed}::t${trialIndex}-lvl${stepCfg.level}-${stepCfg.mode}`,
  );
  const targetSide = chooseTargetSide(rng, previousTrials);

  if (stepCfg.mode === 'letter') {
    const letter = pickLetterRune(rng, targetSide, previousTrials);
    return {
      trial: {
        index: trialIndex,
        mode: 'letter',
        modeHeader: labels.modeHeader,
        leftLabel: labels.leftLabel,
        rightLabel: labels.rightLabel,
        itemId: `letter:${letter.toLowerCase()}`,
        stimulus: letter,
        expectedSide: targetSide,
        isModeShift,
        timeLimitMs: stepCfg.roundTimeMs,
        tierLevel: stepCfg.level,
      },
      nextRealCursor: realCursor,
      nextFakeCursor: fakeCursor,
    };
  }

  const realList = lexicalPool.realOrder.length > 0 ? lexicalPool.realOrder : REAL_WORD_ITEMS;
  const fakeList = lexicalPool.fakeOrder.length > 0 ? lexicalPool.fakeOrder : PSEUDOWORD_ITEMS;

  if (targetSide === 'left') {
    const item = realList[realCursor % realList.length];
    return {
      trial: {
        index: trialIndex,
        mode: 'lexical',
        modeHeader: labels.modeHeader,
        leftLabel: labels.leftLabel,
        rightLabel: labels.rightLabel,
        itemId: item.id,
        stimulus: item.token,
        expectedSide: 'left',
        isModeShift,
        timeLimitMs: stepCfg.roundTimeMs,
        tierLevel: stepCfg.level,
      },
      nextRealCursor: realCursor + 1,
      nextFakeCursor: fakeCursor,
    };
  }

  const item = fakeList[fakeCursor % fakeList.length];
  return {
    trial: {
      index: trialIndex,
      mode: 'lexical',
      modeHeader: labels.modeHeader,
      leftLabel: labels.leftLabel,
      rightLabel: labels.rightLabel,
      itemId: item.id,
      stimulus: item.token,
      expectedSide: 'right',
      isModeShift,
      timeLimitMs: stepCfg.roundTimeMs,
      tierLevel: stepCfg.level,
    },
    nextRealCursor: realCursor,
    nextFakeCursor: fakeCursor + 1,
  };
}

function fixedTierLevelFor(level: DifficultyLevel): number {
  switch (level) {
    case 'easy':
      return 0;
    case 'normal':
      return 3;
    case 'hard':
      return 4;
    case 'expert':
      return 6;
    case 'adaptive':
      return LETTER_SURGE_ADAPTIVE_START_LEVEL;
  }
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session of Letter Surge.
 */
export function generateLetterSurgeSession(
  seed: string,
  level: DifficultyLevel,
  seenItemIds: readonly string[] = [],
): {
  readonly config: DifficultyConfig;
  readonly lexicalPool: OrderedLexicalPool;
  readonly trials: readonly LetterSurgeTrial[];
} {
  const config = difficultyConfigFor(level);
  const lexicalPool = orderLexicalPoolForSession(seed, level, seenItemIds);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${CONTENT_VERSION}::${level}::${seed}`,
  );
  const labels = modeLabelsFor(config.mode);
  const tierLevel = fixedTierLevelFor(level);

  const trials: LetterSurgeTrial[] = [];
  let realCursor = 0;
  let fakeCursor = 0;

  for (let i = 0; i < config.trials; i += 1) {
    const progress = config.trials > 1 ? i / (config.trials - 1) : 0;
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.06 : 1;
    const timeLimitMs = Math.max(1150, Math.round(config.roundTimeMs * paceScale));
    const targetSide = chooseTargetSide(rng, trials);

    if (config.mode === 'letter') {
      const letter = pickLetterRune(rng, targetSide, trials);
      trials.push({
        index: i,
        mode: 'letter',
        modeHeader: labels.modeHeader,
        leftLabel: labels.leftLabel,
        rightLabel: labels.rightLabel,
        itemId: `letter:${letter.toLowerCase()}`,
        stimulus: letter,
        expectedSide: targetSide,
        isModeShift: false,
        timeLimitMs,
        tierLevel,
      });
    } else if (targetSide === 'left') {
      const item = lexicalPool.realOrder[realCursor % lexicalPool.realOrder.length];
      realCursor += 1;
      trials.push({
        index: i,
        mode: 'lexical',
        modeHeader: labels.modeHeader,
        leftLabel: labels.leftLabel,
        rightLabel: labels.rightLabel,
        itemId: item.id,
        stimulus: item.token,
        expectedSide: 'left',
        isModeShift: false,
        timeLimitMs,
        tierLevel,
      });
    } else {
      const item = lexicalPool.fakeOrder[fakeCursor % lexicalPool.fakeOrder.length];
      fakeCursor += 1;
      trials.push({
        index: i,
        mode: 'lexical',
        modeHeader: labels.modeHeader,
        leftLabel: labels.leftLabel,
        rightLabel: labels.rightLabel,
        itemId: item.id,
        stimulus: item.token,
        expectedSide: 'right',
        isModeShift: false,
        timeLimitMs,
        tierLevel,
      });
    }
  }

  return { config, lexicalPool, trials };
}

export function createEmptyStats(): LetterSurgeSessionStats {
  return {
    score: 0,
    trialsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    letterTotal: 0,
    letterCorrect: 0,
    lexicalTotal: 0,
    lexicalCorrect: 0,
    lexicalAccuracy: null,
    streak: 0,
    maxStreak: 0,
    reactionTimesMs: [],
    correctReactionTimesMs: [],
    meanCorrectRtMs: null,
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
  trial: LetterSurgeTrial,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, trial.timeLimitMs));
  const base = trial.mode === 'lexical' ? 120 : 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 10) * 12;
  const shiftBonus = trial.isModeShift ? 30 : 0;
  return base + speedBonus + streakBonus + shiftBonus;
}

/**
 * Compute session metrics and anti-exploit normalized score in [0, 1].
 *
 * Weights: accuracy 0.68 + speed 0.22 + streak 0.10.
 * Anti-exploit cap: when accuracy < 0.65, `normalizedResult <= accuracy` so
 * 50% blind tapping cannot achieve an inflated score.
 */
export function computeSessionSummary(
  stats: LetterSurgeSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): LetterSurgeSessionSummary {
  const accuracy =
    stats.trialsPlayed > 0 ? clamp01(stats.correctCount / stats.trialsPlayed) : 0;
  const letterAccuracy =
    stats.letterTotal > 0 ? clamp01(stats.letterCorrect / stats.letterTotal) : null;
  const lexicalAccuracy =
    stats.lexicalTotal > 0 ? clamp01(stats.lexicalCorrect / stats.lexicalTotal) : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const meanCorrectRtMs = meanOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      letterAccuracy,
      lexicalAccuracy,
      meanReactionMs,
      meanCorrectRtMs,
      maxStreak: stats.maxStreak,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.correctCount === 0 || stats.trialsPlayed === 0) {
    return {
      accuracy,
      letterAccuracy,
      lexicalAccuracy,
      meanReactionMs,
      meanCorrectRtMs,
      maxStreak: stats.maxStreak,
      normalizedResult: 0,
    };
  }

  const speedScore =
    meanCorrectRtMs === null
      ? 0
      : clamp01(
          1 - (meanCorrectRtMs - 340) / Math.max(550, config.roundTimeMs - 340),
        );
  const streakScore =
    config.trials > 0 ? clamp01(stats.maxStreak / Math.min(12, config.trials)) : 0;

  const weighted = clamp01(accuracy * 0.68 + speedScore * 0.22 + streakScore * 0.1);
  const normalizedResult =
    accuracy < ANTI_MASH_ACCURACY_CAP_THRESHOLD
      ? clamp01(Math.min(weighted, accuracy))
      : weighted;

  return {
    accuracy,
    letterAccuracy,
    lexicalAccuracy,
    meanReactionMs,
    meanCorrectRtMs,
    maxStreak: stats.maxStreak,
    normalizedResult,
  };
}

export function createInitialLetterSurgeState(): LetterSurgeState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    seenItemIds: [],
    lexicalPool: {
      realOrder: REAL_WORD_ITEMS,
      fakeOrder: PSEUDOWORD_ITEMS,
    },
    realCursor: 0,
    fakeCursor: 0,
    usedLexicalIds: [],
    config: difficultyConfigFor(difficulty),
    trials: [],
    trialIndex: 0,
    trialStartedAtMs: 0,
    trialDeadlineMs: 0,
    trialRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createLetterSurgeStaircase(LETTER_SURGE_ADAPTIVE_START_LEVEL),
    adaptiveLevel: LETTER_SURGE_ADAPTIVE_START_LEVEL,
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

function appendUniqueId(
  existing: readonly string[],
  itemId: string,
): readonly string[] {
  if (existing.includes(itemId)) return existing;
  return [...existing, itemId];
}

function recordTrialOutcome(
  stats: LetterSurgeSessionStats,
  trial: LetterSurgeTrial,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsDelta: number,
): LetterSurgeSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  const letterTotal = stats.letterTotal + (trial.mode === 'letter' ? 1 : 0);
  const letterCorrect = stats.letterCorrect + (trial.mode === 'letter' && correct ? 1 : 0);
  const lexicalTotal = stats.lexicalTotal + (trial.mode === 'lexical' ? 1 : 0);
  const lexicalCorrect =
    stats.lexicalCorrect + (trial.mode === 'lexical' && correct ? 1 : 0);

  return {
    score: Math.max(0, stats.score + pointsDelta),
    trialsPlayed: stats.trialsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    letterTotal,
    letterCorrect,
    lexicalTotal,
    lexicalCorrect,
    lexicalAccuracy: lexicalTotal > 0 ? clamp01(lexicalCorrect / lexicalTotal) : null,
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    reactionTimesMs,
    correctReactionTimesMs,
    meanCorrectRtMs: meanOf(correctReactionTimesMs),
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getLetterSurgeAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    mode: stepCfg.mode,
    roundTimeMs: stepCfg.roundTimeMs,
    challengeRating: computeLetterSurgeAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function letterSurgeReducer(
  state: LetterSurgeState,
  action: LetterSurgeAction,
): LetterSurgeState {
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
      const seenItemIds = action.seenItemIds ?? [];
      const baseConfig = difficultyConfigFor(state.difficulty);
      const staircase = createLetterSurgeStaircase(LETTER_SURGE_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let lexicalPool: OrderedLexicalPool;
      let trials: readonly LetterSurgeTrial[];
      let realCursor = 0;
      let fakeCursor = 0;

      if (isAdaptive) {
        const startStep = getLetterSurgeAdaptiveLevel(LETTER_SURGE_ADAPTIVE_START_LEVEL);
        lexicalPool = orderLexicalPoolForSession(action.seed, 'adaptive', seenItemIds);
        config = {
          ...baseConfig,
          mode: startStep.mode,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        const firstStep = generateAdaptiveLetterSurgeTrial({
          seed: action.seed,
          trialIndex: 0,
          adaptiveLevel: LETTER_SURGE_ADAPTIVE_START_LEVEL,
          lexicalPool,
          realCursor: 0,
          fakeCursor: 0,
          previousTrials: [],
        });
        trials = [firstStep.trial];
        realCursor = firstStep.nextRealCursor;
        fakeCursor = firstStep.nextFakeCursor;
      } else {
        const generated = generateLetterSurgeSession(
          action.seed,
          state.difficulty,
          seenItemIds,
        );
        config = generated.config;
        lexicalPool = generated.lexicalPool;
        trials = generated.trials;
      }

      const firstTrial = trials[0];
      const firstLimit = firstTrial?.timeLimitMs ?? config.roundTimeMs;
      const usedLexicalIds =
        firstTrial && firstTrial.mode === 'lexical' ? [firstTrial.itemId] : [];

      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        seenItemIds,
        lexicalPool,
        realCursor,
        fakeCursor,
        usedLexicalIds,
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
        adaptiveLevelsHistory: isAdaptive ? [LETTER_SURGE_ADAPTIVE_START_LEVEL] : [],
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
      const isCorrect = action.choice === trial.expectedSide;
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
          chosenSide: action.choice,
          expectedSide: trial.expectedSide,
          expectedPaddleLabel: paddleLabelForTrial(trial, trial.expectedSide),
          pointsDelta,
          reactionMs,
          stimulus: trial.stimulus,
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
          chosenSide: null,
          expectedSide: trial.expectedSide,
          expectedPaddleLabel: paddleLabelForTrial(trial, trial.expectedSide),
          pointsDelta: 0,
          reactionMs: null,
          stimulus: trial.stimulus,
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
      let nextRealCursor = state.realCursor;
      let nextFakeCursor = state.fakeCursor;

      if (state.difficulty === 'adaptive' && nextIndex >= state.trials.length) {
        const step = generateAdaptiveLetterSurgeTrial({
          seed: state.seed,
          trialIndex: nextIndex,
          adaptiveLevel: state.adaptiveLevel,
          lexicalPool: state.lexicalPool,
          realCursor: state.realCursor,
          fakeCursor: state.fakeCursor,
          previousTrials: state.trials,
        });
        nextTrials = [...state.trials, step.trial];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
        nextRealCursor = step.nextRealCursor;
        nextFakeCursor = step.nextFakeCursor;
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
        realCursor: nextRealCursor,
        fakeCursor: nextFakeCursor,
        usedLexicalIds:
          nextTrial.mode === 'lexical'
            ? appendUniqueId(state.usedLexicalIds, nextTrial.itemId)
            : state.usedLexicalIds,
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
      const isLexicalHeavy = state.config.mode === 'lexical' || state.difficulty === 'adaptive';
      const lexicalTotal = isLexicalHeavy ? Math.max(1, Math.floor(total * 0.75)) : 0;
      const lexicalCorrect = isWin ? lexicalTotal : Math.floor(lexicalTotal * 0.2);
      const letterTotal = total - lexicalTotal;
      const letterCorrect = Math.max(0, Math.min(letterTotal, correct - lexicalCorrect));
      const correctRts = isWin ? [390, 420, 450] : [1180];

      const syntheticStats: LetterSurgeSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 176 : Math.max(0, correct * 90 - (total - correct) * 20),
        trialsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        letterTotal,
        letterCorrect,
        lexicalTotal,
        lexicalCorrect,
        lexicalAccuracy:
          lexicalTotal > 0 ? clamp01(lexicalCorrect / lexicalTotal) : null,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? correctRts : [1180, 1340],
        correctReactionTimesMs: correctRts,
        meanCorrectRtMs: meanOf(correctRts),
      };

      const forcedAdaptiveLevel = isWin ? LETTER_SURGE_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createLetterSurgeStaircase(forcedAdaptiveLevel);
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
      return assertExhaustive(action, `${GAME_ID}:letterSurgeReducer`);
  }
}
