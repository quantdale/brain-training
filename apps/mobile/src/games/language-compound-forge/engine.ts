/**
 * Word Forge (`language-compound-forge`) — deterministic Mednick Remote
 * Associates / compound-word bridge engine.
 *
 * Uses the SDK's deterministic seeded RNG (`createRng`), Seen-Item LRU deck
 * (`selectUnseenFirst`, `getSeenIds`, `markSeenIds`), and 7-level 2-up / 1-down
 * psychophysical staircase (`createStaircaseState`, `stepStaircase` from
 * `@/sdk/adaptive`) to run offline-first compound-bridge sessions.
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
  COMPOUND_BANK,
  type CompoundBankItem,
  type CompoundTier,
} from './content/compound-bank';

export {
  COMPOUND_BANK,
  TUTORIAL_COMPOUNDS,
  type CompoundBankItem,
  type CompoundTier,
} from './content/compound-bank';

export const GAME_ID = 'language-compound-forge' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export interface WordForgeRound {
  readonly index: number;
  readonly item: CompoundBankItem;
  readonly choices: readonly [string, string, string, string];
  readonly correctIndex: number;
  readonly roundLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundLimitMs: number;
  readonly tiers: readonly CompoundTier[];
  readonly challengeRating: number;
}

export interface WordForgeAdaptiveLevelConfig {
  readonly level: number;
  readonly tiers: readonly CompoundTier[];
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const COMPOUND_ADAPTIVE_START_LEVEL = 2;

export const COMPOUND_ADAPTIVE_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-level 2-up / 1-down adaptive staircase (`0..6`, starting at level 2)
 * mapping across compound tiers 1..4 with shrinking `roundLimitMs`
 * (`16000 -> 9500`) and monotonic `challengeRating` (`0.22 -> 0.94`).
 */
export const COMPOUND_ADAPTIVE_LEVELS: readonly WordForgeAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, tiers: [1], roundLimitMs: 16_000, challengeRating: 0.22 },
  { level: 1, tiers: [1, 2], roundLimitMs: 14_800, challengeRating: 0.34 },
  { level: 2, tiers: [2], roundLimitMs: 13_600, challengeRating: 0.46 },
  { level: 3, tiers: [2, 3], roundLimitMs: 12_500, challengeRating: 0.58 },
  { level: 4, tiers: [3], roundLimitMs: 11_400, challengeRating: 0.7 },
  { level: 5, tiers: [3, 4], roundLimitMs: 10_400, challengeRating: 0.82 },
  { level: 6, tiers: [4], roundLimitMs: 9_500, challengeRating: 0.94 },
]);

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly correctAnswer: string;
  readonly examples: readonly [string, string, string];
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface WordForgeSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly correctReactionTimesMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
}

export type WordForgePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface WordForgeState {
  readonly phase: WordForgePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly seenIds: readonly string[];
  readonly usedItemIds: readonly string[];
  readonly config: DifficultyConfig;
  readonly rounds: readonly WordForgeRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: WordForgeSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type WordForgeAction =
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

const TIER_POOLS: Readonly<Record<CompoundTier, readonly CompoundBankItem[]>> = {
  1: Object.freeze(COMPOUND_BANK.filter((item) => item.tier === 1)),
  2: Object.freeze(COMPOUND_BANK.filter((item) => item.tier === 2)),
  3: Object.freeze(COMPOUND_BANK.filter((item) => item.tier === 3)),
  4: Object.freeze(COMPOUND_BANK.filter((item) => item.tier === 4)),
};

export function getWordForgeAdaptiveLevel(level: number): WordForgeAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(COMPOUND_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return COMPOUND_ADAPTIVE_LEVELS[clamped];
}

export function createWordForgeStaircase(
  initialLevel: number = COMPOUND_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, COMPOUND_ADAPTIVE_STAIRCASE_CONFIG);
}

/** Advance the 7-level 2-up / 1-down staircase via `@/sdk/adaptive`. */
export function stepWordForgeAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeWordForgeAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getWordForgeAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getWordForgeAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/** Record played compound IDs in the shared LRU deck keyed by `GAME_ID`. */
export function markWordForgeItemsSeen(itemIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, itemIds, COMPOUND_BANK.length);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundLimitMs: 16_000,
        tiers: [1],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundLimitMs: 13_600,
        tiers: [1, 2],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundLimitMs: 11_400,
        tiers: [2, 3],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundLimitMs: 9_500,
        tiers: [3, 4],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 10,
        roundLimitMs: 13_600,
        tiers: [1, 2, 3, 4],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

/** Build a single round with deterministically shuffled word options via `createRng`. */
export function buildCompoundRound(
  item: CompoundBankItem,
  index: number,
  roundLimitMs: number,
  seed: string,
): WordForgeRound {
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
 * Deterministically draw the next unused, unseen-first puzzle from the live
 * adaptive staircase level's allowed tier pool.
 */
export function generateAdaptiveWordForgeRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  seenIds: readonly string[],
  usedItemIds: readonly string[],
): WordForgeRound {
  const stepCfg = getWordForgeAdaptiveLevel(adaptiveLevel);
  const usedSet = new Set(usedItemIds);
  const tierCandidates = COMPOUND_BANK.filter(
    (item) => stepCfg.tiers.includes(item.tier) && !usedSet.has(item.id),
  );
  const pool =
    tierCandidates.length > 0
      ? tierCandidates
      : COMPOUND_BANK.filter((item) => !usedSet.has(item.id));
  const fallbackPool = pool.length > 0 ? pool : COMPOUND_BANK;

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const [picked] = selectUnseenFirst(fallbackPool, seenIds, 1, rng);
  return buildCompoundRound(picked ?? fallbackPool[0], roundIndex, stepCfg.roundLimitMs, seed);
}

/**
 * Deterministic seeded session generator for fixed difficulties, prioritizing
 * unseen items first via `@/sdk` seen-item LRU helpers.
 */
export function generateWordForgeSession(
  seed: string,
  level: DifficultyLevel,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): { readonly config: DifficultyConfig; readonly rounds: readonly WordForgeRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);

  let selectedItems: CompoundBankItem[];
  switch (level) {
    case 'easy':
      selectedItems = selectUnseenFirst(TIER_POOLS[1], seenIds, 8, rng.fork('tier-1'));
      break;
    case 'normal':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[1], seenIds, 4, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 6, rng.fork('tier-2')),
      ];
      break;
    case 'hard':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 5, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 7, rng.fork('tier-3')),
      ];
      break;
    case 'expert':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 5, rng.fork('tier-3')),
        ...selectUnseenFirst(TIER_POOLS[4], seenIds, 7, rng.fork('tier-4')),
      ];
      break;
    case 'adaptive':
      selectedItems = selectUnseenFirst(TIER_POOLS[2], seenIds, config.rounds, rng.fork('tier-2'));
      break;
  }

  const rounds = selectedItems.map((item, idx) =>
    buildCompoundRound(item, idx, config.roundLimitMs, seed),
  );
  return { config, rounds };
}

export function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round(sum / values.length);
}

export function createEmptyStats(): WordForgeSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    streak: 0,
    maxStreak: 0,
    correctReactionTimesMs: [],
    meanCorrectRtMs: null,
  };
}

export function computePointsForCorrectRound(
  round: WordForgeRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.roundLimitMs));
  const base = 110;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const tierBonus = (round.item.tier - 1) * 20;
  return base + speedBonus + streakBonus + tierBonus;
}

export interface WordForgeSessionSummary {
  readonly accuracy: number;
  readonly meanCorrectRtMs: number | null;
  readonly maxStreak: number;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: WordForgeSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): WordForgeSessionSummary {
  const accuracy = clamp01(stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0);
  const meanCorrectRtMs = stats.meanCorrectRtMs ?? meanOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanCorrectRtMs,
      maxStreak: stats.maxStreak,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed score compares mean correct RT against a 1500ms brisk floor to roundLimitMs ceiling.
  const speedScore =
    meanCorrectRtMs === null
      ? 0
      : clamp01(1 - (meanCorrectRtMs - 1_500) / Math.max(1_000, config.roundLimitMs - 1_500));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.maxStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1);

  return {
    accuracy,
    meanCorrectRtMs,
    maxStreak: stats.maxStreak,
    normalizedResult,
  };
}

export function createInitialWordForgeState(): WordForgeState {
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
    staircase: createWordForgeStaircase(COMPOUND_ADAPTIVE_START_LEVEL),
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
  stats: WordForgeSessionStats,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): WordForgeSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    correctReactionTimesMs,
    meanCorrectRtMs: meanOf(correctReactionTimesMs),
  };
}

function updateAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getWordForgeAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundLimitMs: stepCfg.roundLimitMs,
    tiers: stepCfg.tiers,
    challengeRating: computeWordForgeAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function wordForgeReducer(
  state: WordForgeState,
  action: WordForgeAction,
): WordForgeState {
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
      const startStaircase = createWordForgeStaircase(COMPOUND_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let rounds: readonly WordForgeRound[];
      let usedItemIds: readonly string[];

      if (isAdaptive) {
        const startStep = getWordForgeAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundLimitMs: startStep.roundLimitMs,
          tiers: startStep.tiers,
          challengeRating: startStep.challengeRating,
        };
        const firstRound = generateAdaptiveWordForgeRound(
          action.seed,
          0,
          startStaircase.level,
          seenIds,
          [],
        );
        rounds = [firstRound];
        usedItemIds = [firstRound.item.id];
      } else {
        const generated = generateWordForgeSession(action.seed, state.difficulty, seenIds);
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
          ? stepWordForgeAdaptiveStaircase(state.staircase, isCorrect)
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
        stats: recordRoundOutcome(state.stats, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenIndex: action.choiceIndex,
          correctIndex: round.correctIndex,
          correctAnswer: round.item.answer,
          examples: round.item.examples,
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
          ? stepWordForgeAdaptiveStaircase(state.staircase, false)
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
        stats: recordRoundOutcome(state.stats, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenIndex: null,
          correctIndex: round.correctIndex,
          correctAnswer: round.item.answer,
          examples: round.item.examples,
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
        const nextAdaptiveRound = generateAdaptiveWordForgeRound(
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.15));
      const syntheticRts = isWin ? [1_720, 1_850, 1_960] : [6_400];

      const syntheticStats: WordForgeSessionStats = {
        score: isWin ? total * 195 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        timeoutCount: 0,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        correctReactionTimesMs: syntheticRts,
        meanCorrectRtMs: meanOf(syntheticRts),
      };

      const forcedLevel = isWin ? COMPOUND_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive' ? createWordForgeStaircase(forcedLevel) : state.staircase;
      const forcedStepCfg = getWordForgeAdaptiveLevel(forcedLevel);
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
      return assertExhaustive(action, `${GAME_ID}:wordForgeReducer`);
  }
}
