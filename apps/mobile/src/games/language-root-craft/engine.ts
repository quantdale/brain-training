/**
 * Root Weaver (`language-root-craft`) — deterministic classical etymology engine.
 *
 * Uses the SDK's deterministic seeded RNG (`createRng`), Seen-Item LRU deck
 * (`selectUnseenFirst`, `getSeenIds`, `markSeenIds`), and 2-up / 1-down
 * psychophysical staircase (`createStaircaseState`, `stepStaircase` from
 * `@/sdk/adaptive`) to run offline-first Latin & Greek root mastery sessions.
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
  ROOT_BANK,
  type RootBankItem,
  type RootOrigin,
  type RootTier,
} from './content/root-bank';

export {
  ROOT_BANK,
  TUTORIAL_ROOTS,
  type RootBankItem,
  type RootOrigin,
  type RootTier,
} from './content/root-bank';

export const GAME_ID = 'language-root-craft' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export interface RootWeaverRound {
  readonly index: number;
  readonly item: RootBankItem;
  readonly choices: readonly [string, string, string, string];
  readonly correctIndex: number;
  /** Example words shown before answering (0 on Tier 3-4 / adaptive levels 3-5). */
  readonly visibleExampleWords: readonly string[];
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tiers: readonly RootTier[];
  readonly challengeRating: number;
}

export interface RootAdaptiveLevelConfig {
  readonly level: number;
  readonly tiers: readonly RootTier[];
  /** Number of example-word hints revealed before answering (0, 1, or 2). */
  readonly hintCount: 0 | 1 | 2;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const ROOT_ADAPTIVE_START_LEVEL = 2;

export const ROOT_ADAPTIVE_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 5,
});

/**
 * 6-level 2-up / 1-down adaptive staircase spanning root tiers 1..4,
 * progressively retiring example-word scaffolding and tightening round timers.
 */
export const ROOT_ADAPTIVE_LEVELS: readonly RootAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, tiers: [1], hintCount: 2, roundTimeMs: 9_000, challengeRating: 0.16 },
  { level: 1, tiers: [1, 2], hintCount: 2, roundTimeMs: 8_200, challengeRating: 0.34 },
  { level: 2, tiers: [2], hintCount: 1, roundTimeMs: 7_600, challengeRating: 0.5 },
  { level: 3, tiers: [2, 3], hintCount: 0, roundTimeMs: 7_000, challengeRating: 0.66 },
  { level: 4, tiers: [3, 4], hintCount: 0, roundTimeMs: 6_400, challengeRating: 0.82 },
  { level: 5, tiers: [4], hintCount: 0, roundTimeMs: 5_800, challengeRating: 1.0 },
]);

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenIndex: number | null;
  readonly correctIndex: number;
  readonly correctAnswer: string;
  readonly note: string;
  readonly exampleWords: readonly [string, string];
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface RootWeaverSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly greekCorrect: number;
  readonly greekTotal: number;
  readonly latinCorrect: number;
  readonly latinTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type RootWeaverPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface RootWeaverState {
  readonly phase: RootWeaverPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly seenIds: readonly string[];
  readonly usedRootIds: readonly string[];
  readonly config: DifficultyConfig;
  readonly rounds: readonly RootWeaverRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: RootWeaverSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type RootWeaverAction =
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

const TIER_POOLS: Readonly<Record<RootTier, readonly RootBankItem[]>> = {
  1: Object.freeze(ROOT_BANK.filter((item) => item.tier === 1)),
  2: Object.freeze(ROOT_BANK.filter((item) => item.tier === 2)),
  3: Object.freeze(ROOT_BANK.filter((item) => item.tier === 3)),
  4: Object.freeze(ROOT_BANK.filter((item) => item.tier === 4)),
};

export function originBadgeLabel(origin: RootOrigin): string {
  return origin === 'Greek' ? 'GREEK ROOT' : 'LATIN ROOT';
}

export function getRootAdaptiveLevel(level: number): RootAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(ROOT_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return ROOT_ADAPTIVE_LEVELS[clamped];
}

export function createRootStaircase(
  initialLevel: number = ROOT_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, ROOT_ADAPTIVE_STAIRCASE_CONFIG);
}

/** Advance the 2-up / 1-down staircase via `@/sdk/adaptive`. */
export function stepRootAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeRootAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getRootAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getRootAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/** Record played root IDs in the shared LRU deck keyed by `GAME_ID`. */
export function markRootWeaverItemsSeen(rootIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, rootIds, ROOT_BANK.length);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: 9_000,
        tiers: [1],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: 8_000,
        tiers: [1, 2],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: 7_000,
        tiers: [2, 3],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: 6_000,
        tiers: [3, 4],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: 7_600,
        tiers: [1, 2, 3, 4],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

/**
 * Determine visible pre-answer example words for fixed difficulties:
 *   - Tier 1 shows both example words as warm scaffolding.
 *   - Tier 2 shows 1 example word on normal/hard.
 *   - Tier 3-4 always hide example words until feedback for pure root recall.
 */
export function defaultHintCountForTier(tier: RootTier): 0 | 1 | 2 {
  if (tier === 1) return 2;
  if (tier === 2) return 1;
  return 0;
}

/** Build a single round with deterministically shuffled choices via `createRng`. */
export function buildRootRound(
  item: RootBankItem,
  index: number,
  timeLimitMs: number,
  seed: string,
  hintCount: 0 | 1 | 2 = defaultHintCountForTier(item.tier),
): RootWeaverRound {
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
  // Tier 3-4 never reveal example words before feedback; Tier 1-2 follow hintCount.
  const effectiveHints = item.tier >= 3 ? 0 : hintCount;
  const visibleExampleWords = item.exampleWords.slice(0, effectiveHints);

  return {
    index,
    item,
    choices,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    visibleExampleWords,
    timeLimitMs,
  };
}

/**
 * Deterministically draw the next unused, unseen-first root from the live
 * adaptive staircase level's allowed tier pool.
 */
export function generateAdaptiveRootRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  seenIds: readonly string[],
  usedRootIds: readonly string[],
): RootWeaverRound {
  const stepCfg = getRootAdaptiveLevel(adaptiveLevel);
  const usedSet = new Set(usedRootIds);
  const tierCandidates = ROOT_BANK.filter(
    (item) => stepCfg.tiers.includes(item.tier) && !usedSet.has(item.id),
  );
  const pool =
    tierCandidates.length > 0
      ? tierCandidates
      : ROOT_BANK.filter((item) => !usedSet.has(item.id));
  const fallbackPool = pool.length > 0 ? pool : ROOT_BANK;

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const [picked] = selectUnseenFirst(fallbackPool, seenIds, 1, rng);
  return buildRootRound(
    picked ?? fallbackPool[0],
    roundIndex,
    stepCfg.roundTimeMs,
    seed,
    stepCfg.hintCount,
  );
}

/**
 * Deterministic seeded session generator for fixed difficulties, prioritizing
 * unseen roots first via `@/sdk` seen-item LRU helpers.
 */
export function generateRootWeaverSession(
  seed: string,
  level: DifficultyLevel,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): { readonly config: DifficultyConfig; readonly rounds: readonly RootWeaverRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);

  let selectedItems: RootBankItem[];
  switch (level) {
    case 'easy':
      selectedItems = selectUnseenFirst(TIER_POOLS[1], seenIds, 10, rng.fork('tier-1'));
      break;
    case 'normal':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[1], seenIds, 5, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 7, rng.fork('tier-2')),
      ];
      break;
    case 'hard':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 6, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 8, rng.fork('tier-3')),
      ];
      break;
    case 'expert':
      selectedItems = [
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 6, rng.fork('tier-3')),
        ...selectUnseenFirst(TIER_POOLS[4], seenIds, 10, rng.fork('tier-4')),
      ];
      break;
    case 'adaptive':
      selectedItems = selectUnseenFirst(TIER_POOLS[2], seenIds, config.rounds, rng.fork('tier-2'));
      break;
  }

  const rounds = selectedItems.map((item, idx) =>
    buildRootRound(item, idx, config.roundTimeMs, seed),
  );
  return { config, rounds };
}

export function createEmptyStats(): RootWeaverSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    greekCorrect: 0,
    greekTotal: 0,
    latinCorrect: 0,
    latinTotal: 0,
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
  round: RootWeaverRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const tierBonus = (round.item.tier - 1) * 15;
  const noHintBonus = round.visibleExampleWords.length === 0 ? 20 : 0;
  return base + speedBonus + streakBonus + tierBonus + noHintBonus;
}

export interface RootWeaverSessionSummary {
  readonly accuracy: number;
  readonly greekAccuracy: number | null;
  readonly latinAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: RootWeaverSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): RootWeaverSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const greekAccuracy = stats.greekTotal > 0 ? stats.greekCorrect / stats.greekTotal : null;
  const latinAccuracy = stats.latinTotal > 0 ? stats.latinCorrect / stats.latinTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      greekAccuracy,
      latinAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed efficiency compares mean RT against a crisp 1000ms floor to roundTimeMs ceiling.
  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 1_000) / Math.max(1_000, config.roundTimeMs - 1_000));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1);

  return {
    accuracy,
    greekAccuracy,
    latinAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialRootWeaverState(): RootWeaverState {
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
    usedRootIds: [],
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createRootStaircase(ROOT_ADAPTIVE_START_LEVEL),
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
  stats: RootWeaverSessionStats,
  round: RootWeaverRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): RootWeaverSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const isGreek = round.item.origin === 'Greek';
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    greekCorrect: stats.greekCorrect + (isGreek && correct ? 1 : 0),
    greekTotal: stats.greekTotal + (isGreek ? 1 : 0),
    latinCorrect: stats.latinCorrect + (!isGreek && correct ? 1 : 0),
    latinTotal: stats.latinTotal + (!isGreek ? 1 : 0),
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
  const stepCfg = getRootAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    tiers: stepCfg.tiers,
    challengeRating: computeRootAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function rootWeaverReducer(
  state: RootWeaverState,
  action: RootWeaverAction,
): RootWeaverState {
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
      const startStaircase = createRootStaircase(ROOT_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let rounds: readonly RootWeaverRound[];
      let usedRootIds: readonly string[];

      if (isAdaptive) {
        const startStep = getRootAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          tiers: startStep.tiers,
          challengeRating: startStep.challengeRating,
        };
        const firstRound = generateAdaptiveRootRound(
          action.seed,
          0,
          startStaircase.level,
          seenIds,
          [],
        );
        rounds = [firstRound];
        usedRootIds = [firstRound.item.id];
      } else {
        const generated = generateRootWeaverSession(action.seed, state.difficulty, seenIds);
        config = generated.config;
        rounds = generated.rounds;
        usedRootIds = rounds.map((r) => r.item.id);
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
        usedRootIds,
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
          ? stepRootAdaptiveStaircase(state.staircase, isCorrect)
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
          exampleWords: round.item.exampleWords,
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
          ? stepRootAdaptiveStaircase(state.staircase, false)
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
          exampleWords: round.item.exampleWords,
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
      let nextUsedRootIds = state.usedRootIds;
      let nextHistory = state.adaptiveLevelsHistory;

      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveRootRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.seenIds,
          state.usedRootIds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextUsedRootIds = [...state.usedRootIds, nextAdaptiveRound.item.id];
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
        usedRootIds: nextUsedRootIds,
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
      const greekTotal = Math.ceil(total * 0.45);
      const latinTotal = total - greekTotal;
      const greekCorrect = isWin ? greekTotal : Math.min(greekTotal, correct);
      const latinCorrect = isWin ? latinTotal : Math.max(0, correct - greekCorrect);

      const syntheticStats: RootWeaverSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 180 : correct * 105,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        greekCorrect,
        greekTotal,
        latinCorrect,
        latinTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1_320, 1_410, 1_480] : [4_200, 4_750],
      };

      const forcedLevel = isWin ? ROOT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive' ? createRootStaircase(forcedLevel) : state.staircase;
      const forcedStepCfg = getRootAdaptiveLevel(forcedLevel);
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
      return assertExhaustive(action, `${GAME_ID}:rootWeaverReducer`);
  }
}
