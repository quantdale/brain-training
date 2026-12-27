/**
 * Affix Shift (`language-prefix-sense`) — deterministic morphological affix engine.
 *
 * Uses the SDK's deterministic seeded RNG (`createRng`), Seen-Item LRU deck
 * (`selectUnseenFirst`, `getSeenIds`, `markSeenIds`), and 2-up / 1-down
 * psychophysical staircase (`createStaircaseState`, `stepStaircase` from
 * `@/sdk/adaptive`) to run offline-first prefix & suffix mastery sessions.
 */
import {
  assertExhaustive,
  createRng,
  getSeenIds,
  markSeenIds,
  selectUnseenFirst,
  type DifficultyLevel,
} from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

import {
  AFFIX_BANK,
  type AffixBankItem,
  type AffixKind,
  type AffixTier,
} from './content/affix-bank';

export {
  AFFIX_BANK,
  TUTORIAL_AFFIX_ITEMS,
  type AffixBankItem,
  type AffixKind,
  type AffixTier,
} from './content/affix-bank';

export const GAME_ID = 'language-prefix-sense' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export interface AffixShiftRound {
  readonly index: number;
  readonly item: AffixBankItem;
  readonly choices: readonly [string, string, string, string];
  readonly correctIndex: number;
  readonly roundLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundLimitMs: number;
  readonly tiers: readonly AffixTier[];
  readonly challengeRating: number;
}

export interface AffixAdaptiveLevelConfig {
  readonly level: number;
  readonly tiers: readonly AffixTier[];
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const AFFIX_ADAPTIVE_START_LEVEL = 2;

export const AFFIX_ADAPTIVE_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-level 2-up / 1-down adaptive staircase (`0..6`, starting at level 2)
 * scaling across Tiers 1..4 with shrinking `roundLimitMs` (15000 -> 9500)
 * and rising `challengeRating` (0.22 -> 0.94).
 */
export const AFFIX_ADAPTIVE_LEVELS: readonly AffixAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, tiers: [1], roundLimitMs: 15_000, challengeRating: 0.22 },
  { level: 1, tiers: [1, 2], roundLimitMs: 14_000, challengeRating: 0.34 },
  { level: 2, tiers: [2], roundLimitMs: 13_000, challengeRating: 0.46 },
  { level: 3, tiers: [2, 3], roundLimitMs: 12_000, challengeRating: 0.58 },
  { level: 4, tiers: [3], roundLimitMs: 11_200, challengeRating: 0.7 },
  { level: 5, tiers: [3, 4], roundLimitMs: 10_300, challengeRating: 0.82 },
  { level: 6, tiers: [4], roundLimitMs: 9_500, challengeRating: 0.94 },
]);

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly correctAnswer: string;
  readonly formedWord: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface AffixShiftSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly prefixCorrect: number;
  readonly prefixTotal: number;
  readonly suffixCorrect: number;
  readonly suffixTotal: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly correctReactionTimesMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
  /** Normalized `[0, 1]` session accuracy. */
  readonly accuracy: number;
}

export type AffixShiftPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface AffixShiftState {
  readonly phase: AffixShiftPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly seenIds: readonly string[];
  readonly usedItemIds: readonly string[];
  readonly config: DifficultyConfig;
  readonly rounds: readonly AffixShiftRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: AffixShiftSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type AffixShiftAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
      readonly seenIds?: readonly string[];
    }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'answer'; readonly choiceIndex: number; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

const TIER_POOLS: Readonly<Record<AffixTier, readonly AffixBankItem[]>> = {
  1: Object.freeze(AFFIX_BANK.filter((item) => item.tier === 1)),
  2: Object.freeze(AFFIX_BANK.filter((item) => item.tier === 2)),
  3: Object.freeze(AFFIX_BANK.filter((item) => item.tier === 3)),
  4: Object.freeze(AFFIX_BANK.filter((item) => item.tier === 4)),
};

export function affixKindBadgeLabel(kind: AffixKind): string {
  return kind === 'prefix' ? 'PREFIX' : 'SUFFIX';
}

export function getAffixAdaptiveLevel(level: number): AffixAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(AFFIX_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return AFFIX_ADAPTIVE_LEVELS[clamped];
}

export function createAffixStaircase(
  initialLevel: number = AFFIX_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, AFFIX_ADAPTIVE_STAIRCASE_CONFIG);
}

/** Advance the 2-up / 1-down staircase via `@/sdk/adaptive`. */
export function stepAffixAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeAffixAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getAffixAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getAffixAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/** Record played affix item IDs in the shared LRU deck keyed by `GAME_ID`. */
export function markAffixShiftItemsSeen(itemIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, itemIds, AFFIX_BANK.length);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundLimitMs: 15_000,
        tiers: [1],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundLimitMs: 13_500,
        tiers: [1, 2],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundLimitMs: 11_500,
        tiers: [2, 3],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundLimitMs: 9_800,
        tiers: [3, 4],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 10,
        roundLimitMs: 13_000,
        tiers: [1, 2, 3, 4],
        challengeRating: getAffixAdaptiveLevel(AFFIX_ADAPTIVE_START_LEVEL).challengeRating,
      };
  }
}

/** Build a single round with deterministically shuffled affix choices via `createRng`. */
export function buildAffixRound(
  item: AffixBankItem,
  index: number,
  roundLimitMs: number,
  seed: string,
): AffixShiftRound {
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::choices::${seed}::r${index}::${item.id}`);
  const rawChoices = [item.answer, item.distractors[0], item.distractors[1], item.distractors[2]];
  const shuffled = rng.shuffle(rawChoices);
  const choices: readonly [string, string, string, string] = [
    shuffled[0],
    shuffled[1],
    shuffled[2],
    shuffled[3],
  ];
  const correctIndex = choices.indexOf(item.answer);

  return {
    index,
    item,
    choices,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    roundLimitMs,
  };
}

/**
 * Deterministically draw the next unused, unseen-first affix item from the live
 * adaptive staircase level's allowed tier pool.
 */
export function generateAdaptiveAffixRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  seenIds: readonly string[],
  usedItemIds: readonly string[],
): AffixShiftRound {
  const stepCfg = getAffixAdaptiveLevel(adaptiveLevel);
  const usedSet = new Set(usedItemIds);
  const tierCandidates = AFFIX_BANK.filter(
    (item) => stepCfg.tiers.includes(item.tier) && !usedSet.has(item.id),
  );
  const pool =
    tierCandidates.length > 0
      ? tierCandidates
      : AFFIX_BANK.filter((item) => !usedSet.has(item.id));
  const fallbackPool = pool.length > 0 ? pool : AFFIX_BANK;

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const [picked] = selectUnseenFirst(fallbackPool, seenIds, 1, rng);
  return buildAffixRound(picked ?? fallbackPool[0], roundIndex, stepCfg.roundLimitMs, seed);
}

/**
 * Deterministic seeded session generator for fixed difficulties, prioritizing
 * unseen items first via `@/sdk` seen-item LRU helpers.
 */
export function generateAffixShiftSession(
  seed: string,
  level: DifficultyLevel,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): { readonly config: DifficultyConfig; readonly rounds: readonly AffixShiftRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);

  let selectedItems: AffixBankItem[];
  switch (level) {
    case 'easy':
      selectedItems = selectUnseenFirst(TIER_POOLS[1], seenIds, 8, rng.fork('tier-1'));
      break;
    case 'normal':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[1], seenIds, 5, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 5, rng.fork('tier-2')),
      ];
      break;
    case 'hard':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 6, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 6, rng.fork('tier-3')),
      ];
      break;
    case 'expert':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 6, rng.fork('tier-3')),
        ...selectUnseenFirst(TIER_POOLS[4], seenIds, 6, rng.fork('tier-4')),
      ];
      break;
    case 'adaptive':
      selectedItems = selectUnseenFirst(TIER_POOLS[2], seenIds, config.rounds, rng.fork('tier-2'));
      break;
  }

  const rounds = selectedItems.map((item, idx) =>
    buildAffixRound(item, idx, config.roundLimitMs, seed),
  );
  return { config, rounds };
}

export function createEmptyStats(): AffixShiftSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    prefixCorrect: 0,
    prefixTotal: 0,
    suffixCorrect: 0,
    suffixTotal: 0,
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
  round: AffixShiftRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.roundLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const tierBonus = (round.item.tier - 1) * 20;
  return base + speedBonus + streakBonus + tierBonus;
}

export interface AffixShiftSessionSummary {
  readonly accuracy: number;
  readonly prefixAccuracy: number | null;
  readonly suffixAccuracy: number | null;
  readonly meanCorrectRtMs: number | null;
  readonly maxStreak: number;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: AffixShiftSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): AffixShiftSessionSummary {
  const accuracy = clamp01(stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0);
  const prefixAccuracy = stats.prefixTotal > 0 ? stats.prefixCorrect / stats.prefixTotal : null;
  const suffixAccuracy = stats.suffixTotal > 0 ? stats.suffixCorrect / stats.suffixTotal : null;
  const meanCorrectRtMs = stats.meanCorrectRtMs ?? meanOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      prefixAccuracy,
      suffixAccuracy,
      meanCorrectRtMs,
      maxStreak: stats.maxStreak,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed efficiency compares mean correct RT against a 1200ms floor to roundLimitMs ceiling.
  const speedScore =
    meanCorrectRtMs === null
      ? 0
      : clamp01(1 - (meanCorrectRtMs - 1_200) / Math.max(1_000, config.roundLimitMs - 1_200));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.maxStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.74 + speedScore * 0.16 + streakScore * 0.1);

  return {
    accuracy,
    prefixAccuracy,
    suffixAccuracy,
    meanCorrectRtMs,
    maxStreak: stats.maxStreak,
    normalizedResult,
  };
}

export function createInitialAffixShiftState(): AffixShiftState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    seenIds: [],
    usedItemIds: [],
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createAffixStaircase(AFFIX_ADAPTIVE_START_LEVEL),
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
  stats: AffixShiftSessionStats,
  round: AffixShiftRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): AffixShiftSessionStats {
  const nextRoundsPlayed = stats.roundsPlayed + 1;
  const nextCorrectCount = stats.correctCount + (correct ? 1 : 0);
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const isPrefix = round.item.kind === 'prefix';
  const nextCorrectRts =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: nextRoundsPlayed,
    correctCount: nextCorrectCount,
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    prefixCorrect: stats.prefixCorrect + (isPrefix && correct ? 1 : 0),
    prefixTotal: stats.prefixTotal + (isPrefix ? 1 : 0),
    suffixCorrect: stats.suffixCorrect + (!isPrefix && correct ? 1 : 0),
    suffixTotal: stats.suffixTotal + (!isPrefix ? 1 : 0),
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    correctReactionTimesMs: nextCorrectRts,
    meanCorrectRtMs: meanOf(nextCorrectRts),
    accuracy: clamp01(nextCorrectCount / nextRoundsPlayed),
  };
}

function updateAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getAffixAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundLimitMs: stepCfg.roundLimitMs,
    tiers: stepCfg.tiers,
    challengeRating: computeAffixAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function affixShiftReducer(
  state: AffixShiftState,
  action: AffixShiftAction,
): AffixShiftState {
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
      const seenIds = action.seenIds ?? [];
      const baseConfig = difficultyConfigFor(state.difficulty);
      const startStaircase = createAffixStaircase(AFFIX_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let rounds: readonly AffixShiftRound[];
      let usedItemIds: readonly string[];

      if (isAdaptive) {
        const startStep = getAffixAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundLimitMs: startStep.roundLimitMs,
          tiers: startStep.tiers,
          challengeRating: startStep.challengeRating,
        };
        const firstRound = generateAdaptiveAffixRound(
          action.seed,
          0,
          startStaircase.level,
          seenIds,
          [],
        );
        rounds = [firstRound];
        usedItemIds = [firstRound.item.id];
      } else {
        const generated = generateAffixShiftSession(action.seed, state.difficulty, seenIds);
        config = generated.config;
        rounds = generated.rounds;
        usedItemIds = rounds.map((r) => r.item.id);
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
        seenIds,
        usedItemIds,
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
      if (action.choiceIndex < 0 || action.choiceIndex >= round.choices.length) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const reactionMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choiceIndex === round.correctIndex;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepAffixAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? updateAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(state.stats, round, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenIndex: action.choiceIndex,
          correctIndex: round.correctIndex,
          correctAnswer: round.item.answer,
          formedWord: round.item.formedWord,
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
          ? stepAffixAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? updateAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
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
          correctAnswer: round.item.answer,
          formedWord: round.item.formedWord,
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
      let nextUsedItemIds = state.usedItemIds;
      let nextHistory = state.adaptiveLevelsHistory;

      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveAffixRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.seenIds,
          state.usedItemIds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextUsedItemIds = [...state.usedItemIds, nextAdaptiveRound.item.id];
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
        usedItemIds: nextUsedItemIds,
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
      const prefixTotal = Math.ceil(total * 0.5);
      const suffixTotal = total - prefixTotal;
      const prefixCorrect = isWin ? prefixTotal : Math.min(prefixTotal, correct);
      const suffixCorrect = isWin ? suffixTotal : Math.max(0, correct - prefixCorrect);
      const syntheticRts = isWin ? [1_450, 1_580, 1_620] : [4_800, 5_400];

      const syntheticStats: AffixShiftSessionStats = {
        score: isWin ? total * 185 : correct * 105,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        timeoutCount: 0,
        prefixCorrect,
        prefixTotal,
        suffixCorrect,
        suffixTotal,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        correctReactionTimesMs: syntheticRts,
        meanCorrectRtMs: meanOf(syntheticRts),
        accuracy: clamp01(correct / Math.max(1, total)),
      };

      const forcedLevel = isWin ? AFFIX_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive' ? createAffixStaircase(forcedLevel) : state.staircase;
      const forcedStepCfg = getAffixAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: forcedStepCfg.roundLimitMs,
              tiers: forcedStepCfg.tiers,
              challengeRating: forcedStepCfg.challengeRating,
            }
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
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
      return assertExhaustive(action, `${GAME_ID}:affixShiftReducer`);
  }
}
