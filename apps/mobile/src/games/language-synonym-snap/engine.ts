/**
 * Word Kin (`language-synonym-snap`) — deterministic synonym & antonym engine.
 *
 * Uses the SDK's deterministic seeded RNG (`createRng`), Seen-Item LRU deck
 * (`selectUnseenFirst`, `getSeenIds`, `markSeenIds`), and 3-up / 1-down
 * psychophysical staircase (`createStaircaseState`, `stepStaircase` from
 * `@/sdk/adaptive`) to run offline-first vocabulary precision sessions.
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
  WORD_BANK,
  type PartOfSpeech,
  type WordBankItem,
  type WordMode,
  type WordTier,
} from './content/word-bank';

export {
  TUTORIAL_WORDS,
  WORD_BANK,
  type PartOfSpeech,
  type WordBankItem,
  type WordMode,
  type WordTier,
} from './content/word-bank';

export const GAME_ID = 'language-synonym-snap' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export interface WordKinRound {
  readonly index: number;
  readonly item: WordBankItem;
  readonly choices: readonly [string, string, string, string];
  readonly correctIndex: number;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tiers: readonly WordTier[];
  readonly challengeRating: number;
}

export interface SynonymAdaptiveLevelConfig {
  readonly level: number;
  readonly tiers: readonly WordTier[];
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const SYNONYM_ADAPTIVE_START_LEVEL = 2;

export const SYNONYM_ADAPTIVE_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '3-up-1-down',
  maxTier: 5,
});

/**
 * 6-level 3-up / 1-down adaptive staircase spanning vocabulary tiers 1..4
 * and tightening/relaxing per-round lantern duration.
 */
export const SYNONYM_ADAPTIVE_LEVELS: readonly SynonymAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, tiers: [1], roundTimeMs: 7_000, challengeRating: 0.16 },
  { level: 1, tiers: [1, 2], roundTimeMs: 6_200, challengeRating: 0.34 },
  { level: 2, tiers: [2], roundTimeMs: 5_600, challengeRating: 0.5 },
  { level: 3, tiers: [2, 3], roundTimeMs: 5_000, challengeRating: 0.66 },
  { level: 4, tiers: [3, 4], roundTimeMs: 4_600, challengeRating: 0.82 },
  { level: 5, tiers: [4], roundTimeMs: 4_200, challengeRating: 1.0 },
]);

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly correctAnswer: string;
  readonly note: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface WordKinSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly synonymCorrect: number;
  readonly synonymTotal: number;
  readonly antonymCorrect: number;
  readonly antonymTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type WordKinPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface WordKinState {
  readonly phase: WordKinPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly seenIds: readonly string[];
  readonly usedWordIds: readonly string[];
  readonly config: DifficultyConfig;
  readonly rounds: readonly WordKinRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: WordKinSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type WordKinAction =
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

const TIER_POOLS: Readonly<Record<WordTier, readonly WordBankItem[]>> = {
  1: Object.freeze(WORD_BANK.filter((item) => item.tier === 1)),
  2: Object.freeze(WORD_BANK.filter((item) => item.tier === 2)),
  3: Object.freeze(WORD_BANK.filter((item) => item.tier === 3)),
  4: Object.freeze(WORD_BANK.filter((item) => item.tier === 4)),
};

export function partOfSpeechLabel(pos: PartOfSpeech): string {
  switch (pos) {
    case 'adj':
      return 'ADJECTIVE';
    case 'verb':
      return 'VERB';
    case 'noun':
      return 'NOUN';
  }
}

export function modeBadgeLabel(mode: WordMode): string {
  return mode === 'synonym' ? 'CLOSEST MEANING' : 'OPPOSITE MEANING';
}

export function getSynonymAdaptiveLevel(level: number): SynonymAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(SYNONYM_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return SYNONYM_ADAPTIVE_LEVELS[clamped];
}

export function createSynonymStaircase(
  initialLevel: number = SYNONYM_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, SYNONYM_ADAPTIVE_STAIRCASE_CONFIG);
}

/** Advance the 3-up / 1-down staircase via `@/sdk/adaptive`. */
export function stepSynonymAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeSynonymAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getSynonymAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getSynonymAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/** Record played word IDs in the shared LRU deck keyed by `GAME_ID`. */
export function markWordKinItemsSeen(wordIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, wordIds, WORD_BANK.length);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 12,
        roundTimeMs: 7_000,
        tiers: [1],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 14,
        roundTimeMs: 5_800,
        tiers: [1, 2],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 16,
        roundTimeMs: 5_000,
        tiers: [2, 3],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 18,
        roundTimeMs: 4_400,
        tiers: [3, 4],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 14,
        roundTimeMs: 5_600,
        tiers: [1, 2, 3, 4],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

/** Build a single round with deterministically shuffled choices via `createRng`. */
export function buildWordRound(
  item: WordBankItem,
  index: number,
  timeLimitMs: number,
  seed: string,
): WordKinRound {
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
    timeLimitMs,
  };
}

/**
 * Deterministically draw the next unused, unseen-first word from the live
 * adaptive staircase level's allowed tier pool.
 */
export function generateAdaptiveWordRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  seenIds: readonly string[],
  usedWordIds: readonly string[],
): WordKinRound {
  const stepCfg = getSynonymAdaptiveLevel(adaptiveLevel);
  const usedSet = new Set(usedWordIds);
  const tierCandidates = WORD_BANK.filter(
    (item) => stepCfg.tiers.includes(item.tier) && !usedSet.has(item.id),
  );
  const pool =
    tierCandidates.length > 0
      ? tierCandidates
      : WORD_BANK.filter((item) => !usedSet.has(item.id));
  const fallbackPool = pool.length > 0 ? pool : WORD_BANK;

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const [picked] = selectUnseenFirst(fallbackPool, seenIds, 1, rng);
  return buildWordRound(picked ?? fallbackPool[0], roundIndex, stepCfg.roundTimeMs, seed);
}

/**
 * Deterministic seeded session generator for fixed difficulties, prioritizing
 * unseen words first via `@/sdk` seen-item LRU helpers.
 */
export function generateWordKinSession(
  seed: string,
  level: DifficultyLevel,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): { readonly config: DifficultyConfig; readonly rounds: readonly WordKinRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);

  let selectedItems: WordBankItem[];
  switch (level) {
    case 'easy':
      selectedItems = selectUnseenFirst(TIER_POOLS[1], seenIds, 12, rng.fork('tier-1'));
      break;
    case 'normal':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[1], seenIds, 5, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 9, rng.fork('tier-2')),
      ];
      break;
    case 'hard':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 6, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 10, rng.fork('tier-3')),
      ];
      break;
    case 'expert':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 6, rng.fork('tier-3')),
        ...selectUnseenFirst(TIER_POOLS[4], seenIds, 12, rng.fork('tier-4')),
      ];
      break;
    case 'adaptive':
      selectedItems = selectUnseenFirst(TIER_POOLS[2], seenIds, config.rounds, rng.fork('tier-2'));
      break;
  }

  const rounds = selectedItems.map((item, idx) =>
    buildWordRound(item, idx, config.roundTimeMs, seed),
  );
  return { config, rounds };
}

export function createEmptyStats(): WordKinSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    synonymCorrect: 0,
    synonymTotal: 0,
    antonymCorrect: 0,
    antonymTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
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
  round: WordKinRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const tierBonus = (round.item.tier - 1) * 15;
  const antonymBonus = round.item.mode === 'antonym' ? 15 : 0;
  return base + speedBonus + streakBonus + tierBonus + antonymBonus;
}

export interface WordKinSessionSummary {
  readonly accuracy: number;
  readonly synonymAccuracy: number | null;
  readonly antonymAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: WordKinSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): WordKinSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const synonymAccuracy =
    stats.synonymTotal > 0 ? stats.synonymCorrect / stats.synonymTotal : null;
  const antonymAccuracy =
    stats.antonymTotal > 0 ? stats.antonymCorrect / stats.antonymTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      synonymAccuracy,
      antonymAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed efficiency compares mean RT against a brisk 900ms ideal to roundTimeMs ceiling.
  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 900) / Math.max(1_000, config.roundTimeMs - 900));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1);

  return {
    accuracy,
    synonymAccuracy,
    antonymAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialWordKinState(): WordKinState {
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
    usedWordIds: [],
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createSynonymStaircase(SYNONYM_ADAPTIVE_START_LEVEL),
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
  stats: WordKinSessionStats,
  round: WordKinRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): WordKinSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const isSynonym = round.item.mode === 'synonym';
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    synonymCorrect: stats.synonymCorrect + (isSynonym && correct ? 1 : 0),
    synonymTotal: stats.synonymTotal + (isSynonym ? 1 : 0),
    antonymCorrect: stats.antonymCorrect + (!isSynonym && correct ? 1 : 0),
    antonymTotal: stats.antonymTotal + (!isSynonym ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

function updateAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getSynonymAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    tiers: stepCfg.tiers,
    challengeRating: computeSynonymAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function wordKinReducer(state: WordKinState, action: WordKinAction): WordKinState {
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
      const startStaircase = createSynonymStaircase(SYNONYM_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let rounds: readonly WordKinRound[];
      let usedWordIds: readonly string[];

      if (isAdaptive) {
        const startStep = getSynonymAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          tiers: startStep.tiers,
          challengeRating: startStep.challengeRating,
        };
        const firstRound = generateAdaptiveWordRound(
          action.seed,
          0,
          startStaircase.level,
          seenIds,
          [],
        );
        rounds = [firstRound];
        usedWordIds = [firstRound.item.id];
      } else {
        const generated = generateWordKinSession(action.seed, state.difficulty, seenIds);
        config = generated.config;
        rounds = generated.rounds;
        usedWordIds = rounds.map((r) => r.item.id);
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
        seenIds,
        usedWordIds,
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
          ? stepSynonymAdaptiveStaircase(state.staircase, isCorrect)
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
          note: round.item.note,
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
          ? stepSynonymAdaptiveStaircase(state.staircase, false)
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
          note: round.item.note,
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
      let nextUsedWordIds = state.usedWordIds;
      let nextHistory = state.adaptiveLevelsHistory;

      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveWordRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.seenIds,
          state.usedWordIds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextUsedWordIds = [...state.usedWordIds, nextAdaptiveRound.item.id];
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
        usedWordIds: nextUsedWordIds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.timeLimitMs,
        roundRemainingMs: nextRound.timeLimitMs,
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
        const elapsedBeforePause = Math.max(0, round.timeLimitMs - state.roundRemainingMs);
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
      const synTotal = Math.ceil(total * 0.6);
      const antTotal = total - synTotal;
      const synCorrect = isWin ? synTotal : Math.min(synTotal, correct);
      const antCorrect = isWin ? antTotal : Math.max(0, correct - synCorrect);

      const syntheticStats: WordKinSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 105,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        synonymCorrect: synCorrect,
        synonymTotal: synTotal,
        antonymCorrect: antCorrect,
        antonymTotal: antTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1180, 1240, 1310] : [3600, 4100],
      };

      const forcedLevel = isWin ? SYNONYM_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive' ? createSynonymStaircase(forcedLevel) : state.staircase;
      const forcedStepCfg = getSynonymAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStepCfg.roundTimeMs,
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
      return assertExhaustive(action, `${GAME_ID}:wordKinReducer`);
  }
}
