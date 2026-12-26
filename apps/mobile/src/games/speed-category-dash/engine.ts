/**
 * Word Rush (`speed-category-dash`) — deterministic Speed + Language semantic
 * category sorting engine.
 *
 * Uses the SDK's seeded RNG (`createRng`), Seen-Item LRU deck over category
 * pairs (`selectUnseenFirst`, `markSeenIds`), and a real 7-step 3-up / 1-down
 * adaptive staircase (`@/sdk/adaptive`) that dynamically tightens per-word
 * sprint deadlines and accelerates category-block shifts.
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
  CATEGORY_PAIRS,
  type BinSide,
  type CategoryPair,
  type CategoryWordItem,
} from './content/category-pairs';

export {
  CATEGORY_PAIRS,
  TUTORIAL_PAIR,
  type BinSide,
  type CategoryPair,
  type CategoryWordItem,
} from './content/category-pairs';

export const GAME_ID = 'speed-category-dash' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export type TrialFeedbackKind = 'correct' | 'wrong' | 'timeout';
export type CategoryDashPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

/** Points deducted on an active wrong sort (floor 0) to deter button-mashing. */
export const WRONG_ANSWER_SCORE_PENALTY = 35;

/** Accuracy threshold below which `normalizedResult` is capped at `accuracy`. */
export const ANTI_MASH_ACCURACY_CAP_THRESHOLD = 0.65;

export interface CategoryTrial {
  readonly index: number;
  readonly pairId: string;
  readonly leftLabel: string;
  readonly rightLabel: string;
  readonly itemId: string;
  readonly word: string;
  readonly expectedSide: BinSide;
  readonly blockIndex: number;
  readonly isBlockSwitch: boolean;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface CategoryAdaptiveLevelConfig {
  readonly level: number;
  /** Number of consecutive words before shifting bins, or `null` for 1 pair/session. */
  readonly switchEvery: number | null;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const CATEGORY_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down dynamic adaptive staircase for Word Rush.
 * Scales category-block switch cadence and per-word sprint time limits.
 */
export const CATEGORY_ADAPTIVE_LEVELS: readonly CategoryAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, switchEvery: null, roundTimeMs: 2700, challengeRating: 0.16 },
  { level: 1, switchEvery: null, roundTimeMs: 2350, challengeRating: 0.30 },
  { level: 2, switchEvery: 10, roundTimeMs: 2100, challengeRating: 0.46 },
  { level: 3, switchEvery: 8, roundTimeMs: 1900, challengeRating: 0.62 },
  { level: 4, switchEvery: 6, roundTimeMs: 1700, challengeRating: 0.76 },
  { level: 5, switchEvery: 5, roundTimeMs: 1520, challengeRating: 0.88 },
  { level: 6, switchEvery: 4, roundTimeMs: 1380, challengeRating: 1.0 },
]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly trials: number;
  readonly roundTimeMs: number;
  readonly switchEvery: number | null;
  readonly challengeRating: number;
}

export interface LastTrialFeedback {
  readonly kind: TrialFeedbackKind;
  readonly chosenSide: BinSide | null;
  readonly expectedSide: BinSide;
  readonly expectedBinLabel: string;
  readonly pointsDelta: number;
  readonly reactionMs: number | null;
  readonly word: string;
}

export interface CategorySessionStats {
  readonly score: number;
  readonly trialsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly switchCorrect: number;
  readonly switchTotal: number;
  readonly blocksPlayed: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly correctReactionTimesMs: readonly number[];
}

export interface CategorySessionSummary {
  readonly accuracy: number;
  readonly switchAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly correctMeanReactionMs: number | null;
  readonly normalizedResult: number;
}

export interface CategoryDashState {
  readonly phase: CategoryDashPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly seenPairIds: readonly string[];
  readonly pairOrder: readonly CategoryPair[];
  readonly pairCursor: number;
  readonly blockIndex: number;
  readonly trialsInBlock: number;
  readonly usedPairIds: readonly string[];
  readonly config: DifficultyConfig;
  readonly trials: readonly CategoryTrial[];
  readonly trialIndex: number;
  readonly trialStartedAtMs: number;
  readonly trialDeadlineMs: number;
  readonly trialRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: CategorySessionStats;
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

export type CategoryDashAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
      readonly seenPairIds?: readonly string[];
    }
  | { readonly type: 'answer'; readonly choice: BinSide; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'trial-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-trial'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function oppositeSide(side: BinSide): BinSide {
  return side === 'left' ? 'right' : 'left';
}

export function binLabelForTrial(trial: CategoryTrial, side: BinSide): string {
  return side === 'left' ? trial.leftLabel : trial.rightLabel;
}

export function getCategoryAdaptiveLevel(level: number): CategoryAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(CATEGORY_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return CATEGORY_ADAPTIVE_LEVELS[clamped];
}

export function createCategoryStaircase(
  startLevel: number = CATEGORY_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: CATEGORY_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepCategoryAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createCategoryStaircase(currentLevel);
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

export function computeCategoryAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getCategoryAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getCategoryAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/** Record played category pair IDs in the shared LRU deck keyed by `GAME_ID`. */
export function markCategoryPairsSeen(pairIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, pairIds, CATEGORY_PAIRS.length);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        trials: 20,
        roundTimeMs: 2700,
        switchEvery: null,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        trials: 24,
        roundTimeMs: 2100,
        switchEvery: 12,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        trials: 28,
        roundTimeMs: 1700,
        switchEvery: 7,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        trials: 32,
        roundTimeMs: 1420,
        switchEvery: 4,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getCategoryAdaptiveLevel(CATEGORY_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        trials: 24,
        roundTimeMs: start.roundTimeMs,
        switchEvery: start.switchEvery,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Deterministically order all category pairs so unseen pairs appear first
 * (shuffled via `createRng`), followed by oldest-seen pairs.
 */
export function orderCategoryPairsForSession(
  seed: string,
  level: DifficultyLevel,
  seenPairIds: readonly string[] = [],
): readonly CategoryPair[] {
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${CONTENT_VERSION}::pairs::${level}::${seed}`,
  );
  return Object.freeze(
    selectUnseenFirst(CATEGORY_PAIRS, seenPairIds, CATEGORY_PAIRS.length, rng),
  );
}

function chooseTargetSide(
  rng: ReturnType<typeof createRng>,
  previousTrials: readonly CategoryTrial[],
): BinSide {
  const n = previousTrials.length;
  // Prevent 4+ consecutive words on the same side so binary sorting stays crisp.
  if (n >= 3) {
    const s1 = previousTrials[n - 1].expectedSide;
    const s2 = previousTrials[n - 2].expectedSide;
    const s3 = previousTrials[n - 3].expectedSide;
    if (s1 === s2 && s2 === s3) {
      return oppositeSide(s1);
    }
  }
  return rng.next() < 0.5 ? 'left' : 'right';
}

function pickWordForPair(
  rng: ReturnType<typeof createRng>,
  pair: CategoryPair,
  targetSide: BinSide,
  previousTrials: readonly CategoryTrial[],
): CategoryWordItem {
  const sideItems = pair.items.filter((item) => item.side === targetSide);
  const lastWordId = previousTrials[previousTrials.length - 1]?.itemId ?? null;

  // Prefer words from this pair that haven't been used yet in the current session.
  const usedInPair = new Set<string>();
  for (let i = 0; i < previousTrials.length; i += 1) {
    if (previousTrials[i].pairId === pair.id) {
      usedInPair.add(previousTrials[i].itemId);
    }
  }

  const unused = sideItems.filter((item) => !usedInPair.has(item.id));
  if (unused.length > 0) {
    return rng.pick(unused);
  }

  // If a long single-pair session recycles all 8 words on one side, avoid immediate repeats.
  const nonAdjacent = sideItems.filter((item) => item.id !== lastWordId);
  return rng.pick(nonAdjacent.length > 0 ? nonAdjacent : sideItems);
}

function buildTrialFromSpec(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly index: number;
  readonly pair: CategoryPair;
  readonly blockIndex: number;
  readonly isBlockSwitch: boolean;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
  readonly previousTrials: readonly CategoryTrial[];
}): CategoryTrial {
  const {
    rng,
    index,
    pair,
    blockIndex,
    isBlockSwitch,
    timeLimitMs,
    tierLevel,
    previousTrials,
  } = params;

  const targetSide = chooseTargetSide(rng, previousTrials);
  const item = pickWordForPair(rng, pair, targetSide, previousTrials);

  return {
    index,
    pairId: pair.id,
    leftLabel: pair.leftLabel,
    rightLabel: pair.rightLabel,
    itemId: item.id,
    word: item.word,
    expectedSide: item.side,
    blockIndex,
    isBlockSwitch,
    timeLimitMs,
    tierLevel,
  };
}

export interface AdaptiveTrialStepResult {
  readonly trial: CategoryTrial;
  readonly nextPairCursor: number;
  readonly nextBlockIndex: number;
  readonly nextTrialsInBlock: number;
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level,
 * shifting to the next category pair when the active level's block cadence
 * is reached.
 */
export function generateAdaptiveCategoryTrial(params: {
  readonly seed: string;
  readonly trialIndex: number;
  readonly adaptiveLevel: number;
  readonly pairOrder: readonly CategoryPair[];
  readonly pairCursor: number;
  readonly blockIndex: number;
  readonly trialsInBlock: number;
  readonly previousTrials: readonly CategoryTrial[];
}): AdaptiveTrialStepResult {
  const {
    seed,
    trialIndex,
    adaptiveLevel,
    pairOrder,
    pairCursor,
    blockIndex,
    trialsInBlock,
    previousTrials,
  } = params;

  const stepCfg = getCategoryAdaptiveLevel(adaptiveLevel);
  const safeOrder = pairOrder.length > 0 ? pairOrder : CATEGORY_PAIRS;

  const shouldSwitch =
    trialIndex > 0 &&
    stepCfg.switchEvery !== null &&
    trialsInBlock >= stepCfg.switchEvery;

  const nextPairCursor = shouldSwitch
    ? (pairCursor + 1) % safeOrder.length
    : pairCursor % safeOrder.length;
  const nextBlockIndex = shouldSwitch ? blockIndex + 1 : blockIndex;
  const nextTrialsInBlock = shouldSwitch ? 1 : trialsInBlock + 1;
  const pair = safeOrder[nextPairCursor];

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${CONTENT_VERSION}::adaptive::${seed}::t${trialIndex}-lvl${stepCfg.level}-p${pair.id}`,
  );

  const trial = buildTrialFromSpec({
    rng,
    index: trialIndex,
    pair,
    blockIndex: nextBlockIndex,
    isBlockSwitch: shouldSwitch,
    timeLimitMs: stepCfg.roundTimeMs,
    tierLevel: stepCfg.level,
    previousTrials,
  });

  return {
    trial,
    nextPairCursor,
    nextBlockIndex,
    nextTrialsInBlock,
  };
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
      return CATEGORY_ADAPTIVE_START_LEVEL;
  }
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session of Word Rush.
 */
export function generateCategorySession(
  seed: string,
  level: DifficultyLevel,
  seenPairIds: readonly string[] = [],
): {
  readonly config: DifficultyConfig;
  readonly pairOrder: readonly CategoryPair[];
  readonly trials: readonly CategoryTrial[];
} {
  const config = difficultyConfigFor(level);
  const pairOrder = orderCategoryPairsForSession(seed, level, seenPairIds);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${CONTENT_VERSION}::${level}::${seed}`,
  );
  const trials: CategoryTrial[] = [];
  const tierLevel = fixedTierLevelFor(level);

  let pairCursor = 0;
  let blockIndex = 0;
  let trialsInBlock = 0;

  for (let i = 0; i < config.trials; i += 1) {
    const shouldSwitch =
      i > 0 && config.switchEvery !== null && trialsInBlock >= config.switchEvery;
    if (shouldSwitch) {
      pairCursor = (pairCursor + 1) % pairOrder.length;
      blockIndex += 1;
      trialsInBlock = 0;
    }

    const pair = pairOrder[pairCursor];
    const progress = config.trials > 1 ? i / (config.trials - 1) : 0;
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(1200, Math.round(config.roundTimeMs * paceScale));

    const trial = buildTrialFromSpec({
      rng,
      index: i,
      pair,
      blockIndex,
      isBlockSwitch: shouldSwitch,
      timeLimitMs,
      tierLevel,
      previousTrials: trials,
    });
    trials.push(trial);
    trialsInBlock += 1;
  }

  return { config, pairOrder, trials };
}

export function createEmptyStats(): CategorySessionStats {
  return {
    score: 0,
    trialsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    switchCorrect: 0,
    switchTotal: 0,
    blocksPlayed: 1,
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
  trial: CategoryTrial,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, trial.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 10) * 12;
  const switchBonus = trial.isBlockSwitch ? 30 : 0;
  return base + speedBonus + streakBonus + switchBonus;
}

/**
 * Compute session metrics and anti-exploit normalized score in [0, 1].
 *
 * Weights: accuracy 0.68 + speed 0.22 + streak 0.10.
 * Anti-exploit cap: when accuracy < 0.65, `normalizedResult <= accuracy` so
 * 50% blind button-mashing cannot achieve an inflated score.
 */
export function computeSessionSummary(
  stats: CategorySessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): CategorySessionSummary {
  const accuracy = stats.trialsPlayed > 0 ? stats.correctCount / stats.trialsPlayed : 0;
  const switchAccuracy =
    stats.switchTotal > 0 ? stats.switchCorrect / stats.switchTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const correctMeanReactionMs = meanOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      switchAccuracy,
      meanReactionMs,
      correctMeanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.correctCount === 0 || stats.trialsPlayed === 0) {
    return {
      accuracy,
      switchAccuracy,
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
          1 - (correctMeanReactionMs - 380) / Math.max(600, config.roundTimeMs - 380),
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
    switchAccuracy,
    meanReactionMs,
    correctMeanReactionMs,
    normalizedResult,
  };
}

export function createInitialCategoryDashState(): CategoryDashState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    seenPairIds: [],
    pairOrder: CATEGORY_PAIRS,
    pairCursor: 0,
    blockIndex: 0,
    trialsInBlock: 0,
    usedPairIds: [],
    config: difficultyConfigFor(difficulty),
    trials: [],
    trialIndex: 0,
    trialStartedAtMs: 0,
    trialDeadlineMs: 0,
    trialRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createCategoryStaircase(CATEGORY_ADAPTIVE_START_LEVEL),
    adaptiveLevel: CATEGORY_ADAPTIVE_START_LEVEL,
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

function appendUniquePairId(
  existing: readonly string[],
  pairId: string,
): readonly string[] {
  if (existing.includes(pairId)) return existing;
  return [...existing, pairId];
}

function recordTrialOutcome(
  stats: CategorySessionStats,
  trial: CategoryTrial,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsDelta: number,
): CategorySessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  return {
    score: Math.max(0, stats.score + pointsDelta),
    trialsPlayed: stats.trialsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    switchCorrect: stats.switchCorrect + (trial.isBlockSwitch && correct ? 1 : 0),
    switchTotal: stats.switchTotal + (trial.isBlockSwitch ? 1 : 0),
    blocksPlayed: Math.max(stats.blocksPlayed, trial.blockIndex + 1),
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
  const stepCfg = getCategoryAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    switchEvery: stepCfg.switchEvery,
    challengeRating: computeCategoryAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function categoryDashReducer(
  state: CategoryDashState,
  action: CategoryDashAction,
): CategoryDashState {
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
      const seenPairIds = action.seenPairIds ?? [];
      const baseConfig = difficultyConfigFor(state.difficulty);
      const staircase = createCategoryStaircase(CATEGORY_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let pairOrder: readonly CategoryPair[];
      let trials: readonly CategoryTrial[];
      let pairCursor = 0;
      let blockIndex = 0;
      let trialsInBlock = 0;

      if (isAdaptive) {
        const startStep = getCategoryAdaptiveLevel(CATEGORY_ADAPTIVE_START_LEVEL);
        pairOrder = orderCategoryPairsForSession(action.seed, 'adaptive', seenPairIds);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          switchEvery: startStep.switchEvery,
          challengeRating: startStep.challengeRating,
        };
        const firstStep = generateAdaptiveCategoryTrial({
          seed: action.seed,
          trialIndex: 0,
          adaptiveLevel: CATEGORY_ADAPTIVE_START_LEVEL,
          pairOrder,
          pairCursor: 0,
          blockIndex: 0,
          trialsInBlock: 0,
          previousTrials: [],
        });
        trials = [firstStep.trial];
        pairCursor = firstStep.nextPairCursor;
        blockIndex = firstStep.nextBlockIndex;
        trialsInBlock = firstStep.nextTrialsInBlock;
      } else {
        const generated = generateCategorySession(
          action.seed,
          state.difficulty,
          seenPairIds,
        );
        config = generated.config;
        pairOrder = generated.pairOrder;
        trials = generated.trials;
      }

      const firstTrial = trials[0];
      const firstLimit = firstTrial?.timeLimitMs ?? config.roundTimeMs;
      const usedPairIds = firstTrial ? [firstTrial.pairId] : [];

      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        seenPairIds,
        pairOrder,
        pairCursor,
        blockIndex,
        trialsInBlock,
        usedPairIds,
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
        adaptiveLevelsHistory: isAdaptive ? [CATEGORY_ADAPTIVE_START_LEVEL] : [],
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
          expectedBinLabel: binLabelForTrial(trial, trial.expectedSide),
          pointsDelta,
          reactionMs,
          word: trial.word,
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
          expectedBinLabel: binLabelForTrial(trial, trial.expectedSide),
          pointsDelta: 0,
          reactionMs: null,
          word: trial.word,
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
      let nextPairCursor = state.pairCursor;
      let nextBlockIndex = state.blockIndex;
      let nextTrialsInBlock = state.trialsInBlock;

      if (state.difficulty === 'adaptive' && nextIndex >= state.trials.length) {
        const step = generateAdaptiveCategoryTrial({
          seed: state.seed,
          trialIndex: nextIndex,
          adaptiveLevel: state.adaptiveLevel,
          pairOrder: state.pairOrder,
          pairCursor: state.pairCursor,
          blockIndex: state.blockIndex,
          trialsInBlock: state.trialsInBlock,
          previousTrials: state.trials,
        });
        nextTrials = [...state.trials, step.trial];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
        nextPairCursor = step.nextPairCursor;
        nextBlockIndex = step.nextBlockIndex;
        nextTrialsInBlock = step.nextTrialsInBlock;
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
        pairCursor: nextPairCursor,
        blockIndex: nextBlockIndex,
        trialsInBlock: nextTrialsInBlock,
        usedPairIds: appendUniquePairId(state.usedPairIds, nextTrial.pairId),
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
      const switchTotal = state.config.switchEvery !== null ? Math.max(1, Math.floor(total / state.config.switchEvery) - 1) : 0;
      const switchCorrect = isWin ? switchTotal : 0;
      const syntheticStats: CategorySessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 168 : Math.max(0, correct * 90 - (total - correct) * 20),
        trialsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        switchCorrect,
        switchTotal,
        blocksPlayed: switchTotal + 1,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [430, 460, 490] : [1320, 1460],
        correctReactionTimesMs: isWin ? [430, 460, 490] : [1320],
      };

      const forcedAdaptiveLevel = isWin ? CATEGORY_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createCategoryStaircase(forcedAdaptiveLevel);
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
      return assertExhaustive(action, `${GAME_ID}:categoryDashReducer`);
  }
}
