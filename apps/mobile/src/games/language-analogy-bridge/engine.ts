/**
 * Analogy Arch (`language-analogy-bridge`) — deterministic verbal analogy engine.
 *
 * Manages:
 *  - Difficulty profiles (`difficultyConfigFor`)
 *  - 6-level 2-up/1-down adaptive staircase via `@/sdk/adaptive`
 *  - Seen-item LRU deck integration via `@/sdk` (`selectUnseenFirst`, `getSeenIds`, `markSeenIds`)
 *  - Deterministic choice shuffling via `createRng`
 *  - Pure pause-safe session reducer using `assertExhaustive`
 *  - Normalized performance scoring and telemetry
 */
import {
  assertExhaustive,
  createRng,
  getSeenIds,
  markSeenIds,
  selectUnseenFirst,
  type DifficultyLevel,
  type Rng,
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
  ANALOGY_BANK,
  type AnalogyEntry,
  type AnalogyRelation,
  type AnalogyTier,
} from './content/analogy-bank';

export {
  ANALOGY_BANK,
  ANALOGY_RELATIONS,
  ANALOGY_RELATION_LABELS,
  type AnalogyEntry,
  type AnalogyRelation,
  type AnalogyTier,
} from './content/analogy-bank';

export const GAME_ID = 'language-analogy-bridge' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export const ARCH_VIEWBOX_WIDTH = 320;
export const ARCH_VIEWBOX_HEIGHT = 186;

export interface AnalogyChoice {
  readonly id: string;
  readonly text: string;
  readonly isCorrect: boolean;
}

export interface AnalogyRound {
  readonly index: number;
  readonly entry: AnalogyEntry;
  readonly choices: readonly AnalogyChoice[];
  readonly timeLimitMs: number;
  readonly adaptiveLevel: number | null;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tiers: readonly AnalogyTier[];
  readonly challengeRating: number;
}

export interface AnalogyAdaptiveLevelConfig {
  readonly level: number;
  readonly tiers: readonly AnalogyTier[];
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const ANALOGY_ADAPTIVE_START_LEVEL = 2;

/**
 * 6-level 2-up / 1-down adaptive staircase spanning Tiers 1–4 and tightening
 * per-round response windows as the player locks onto deeper verbal relations.
 */
export const ANALOGY_ADAPTIVE_LEVELS: readonly AnalogyAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, tiers: [1], roundTimeMs: 9000, challengeRating: 0.16 },
  { level: 1, tiers: [1, 2], roundTimeMs: 8200, challengeRating: 0.34 },
  { level: 2, tiers: [2], roundTimeMs: 7600, challengeRating: 0.5 },
  { level: 3, tiers: [2, 3], roundTimeMs: 7000, challengeRating: 0.66 },
  { level: 4, tiers: [3, 4], roundTimeMs: 6400, challengeRating: 0.82 },
  { level: 5, tiers: [4], roundTimeMs: 5800, challengeRating: 1.0 },
]);

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenText: string | null;
  readonly expectedAnswer: string;
  readonly bridgeHint: string;
  readonly relation: AnalogyRelation;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface AnalogySessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type AnalogyArchPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface AnalogyArchState {
  readonly phase: AnalogyArchPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly initialSeenIds: readonly string[];
  readonly usedEntryIds: readonly string[];
  readonly rounds: readonly AnalogyRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: AnalogySessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type AnalogyArchAction =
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
  | { readonly type: 'answer'; readonly choiceText: string; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export interface TutorialStepSpec {
  readonly a: string;
  readonly b: string;
  readonly c: string;
  readonly answer: string;
  readonly choices: readonly [string, string, string, string];
  readonly bridgeHint: string;
  readonly prompt: string;
  readonly successMessage: string;
  readonly retryMessage: string;
  readonly actionLabel: string;
}

export const TUTORIAL_STEPS: readonly [TutorialStepSpec, TutorialStepSpec] = Object.freeze([
  {
    a: 'Key',
    b: 'Lock',
    c: 'Oar',
    answer: 'Boat',
    choices: ['Boat', 'Hammer', 'Forest', 'Anchor'],
    bridgeHint: 'Tool used to operate or move',
    prompt: 'Key opens a Lock — pick what an Oar moves.',
    successMessage: 'Exact bridge! Both pairs link a tool to what it operates.',
    retryMessage: 'Look at the top arch: a Key operates a Lock. What does an Oar propel?',
    actionLabel: 'Next Analogy',
  },
  {
    a: 'Whisper',
    b: 'Shout',
    c: 'Warm',
    answer: 'Scorching',
    choices: ['Breezy', 'Scorching', 'Silent', 'Damp'],
    bridgeHint: 'Mild to intense degree',
    prompt: 'Whisper grows into Shout — match the leap in intensity for Warm.',
    successMessage: 'Bridge complete! You are ready to cross the Analogy Arch.',
    retryMessage: 'Whisper to Shout increases intensity — pick the extreme version of Warm.',
    actionLabel: 'Start Playing',
  },
]);

const TIER_POOLS: Readonly<Record<AnalogyTier, readonly AnalogyEntry[]>> = Object.freeze({
  1: Object.freeze(ANALOGY_BANK.filter((e) => e.tier === 1)),
  2: Object.freeze(ANALOGY_BANK.filter((e) => e.tier === 2)),
  3: Object.freeze(ANALOGY_BANK.filter((e) => e.tier === 3)),
  4: Object.freeze(ANALOGY_BANK.filter((e) => e.tier === 4)),
});

/** Record analogy entry IDs in the shared LRU deck so later runs prioritize unseen items. */
export function markAnalogyEntriesSeen(entryIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, entryIds, ANALOGY_BANK.length);
}

export function createAnalogyStaircase(
  startLevel: number = ANALOGY_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: ANALOGY_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getAnalogyAdaptiveLevel(level: number): AnalogyAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(ANALOGY_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return ANALOGY_ADAPTIVE_LEVELS[clamped];
}

export function computeAnalogyAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getAnalogyAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getAnalogyAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: 9000,
        tiers: [1],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: 8000,
        tiers: [1, 2],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: 7000,
        tiers: [2, 3],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: 6000,
        tiers: [3, 4],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: getAnalogyAdaptiveLevel(ANALOGY_ADAPTIVE_START_LEVEL).roundTimeMs,
        tiers: [1, 2, 3, 4],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

export function buildAnalogyRound(
  entry: AnalogyEntry,
  index: number,
  timeLimitMs: number,
  rng: Rng,
  adaptiveLevel: number | null,
): AnalogyRound {
  const shuffled = rng.shuffle([entry.answer, ...entry.distractors]);
  const choices: AnalogyChoice[] = shuffled.map((text, idx) => ({
    id: `c-${idx}`,
    text,
    isCorrect: text === entry.answer,
  }));
  return {
    index,
    entry,
    choices,
    timeLimitMs,
    adaptiveLevel,
  };
}

/**
 * Deterministically draw the next unseen analogy for the live adaptive
 * staircase level, excluding any entries already used in the current session.
 */
export function generateAdaptiveAnalogyRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  seenIds: readonly string[],
  usedEntryIds: readonly string[],
): AnalogyRound {
  const stepCfg = getAnalogyAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const usedSet = new Set(usedEntryIds);

  const tierPool: AnalogyEntry[] = [];
  for (const tier of stepCfg.tiers) {
    for (const entry of TIER_POOLS[tier]) {
      if (!usedSet.has(entry.id)) {
        tierPool.push(entry);
      }
    }
  }

  const fallbackPool =
    tierPool.length > 0
      ? tierPool
      : ANALOGY_BANK.filter((entry) => !usedSet.has(entry.id));
  const activePool = fallbackPool.length > 0 ? fallbackPool : ANALOGY_BANK;

  const picked = selectUnseenFirst(activePool, seenIds, 1, rng.fork('pick'))[0];
  return buildAnalogyRound(
    picked,
    roundIndex,
    stepCfg.roundTimeMs,
    rng.fork('choices'),
    stepCfg.level,
  );
}

/**
 * Deterministic seeded generator for fixed-difficulty sessions using the
 * shared seen-item LRU ordering (`selectUnseenFirst`).
 */
export function generateAnalogySession(
  seed: string,
  level: DifficultyLevel,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): { readonly config: DifficultyConfig; readonly rounds: readonly AnalogyRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);

  let selectedEntries: AnalogyEntry[];
  switch (level) {
    case 'easy':
      selectedEntries = selectUnseenFirst(TIER_POOLS[1], seenIds, 10, rng.fork('tier-1'));
      break;
    case 'normal':
      selectedEntries = [
        ...selectUnseenFirst(TIER_POOLS[1], seenIds, 5, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 7, rng.fork('tier-2')),
      ];
      break;
    case 'hard':
      selectedEntries = [
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 6, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 8, rng.fork('tier-3')),
      ];
      break;
    case 'expert':
      selectedEntries = [
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 6, rng.fork('tier-3')),
        ...selectUnseenFirst(TIER_POOLS[4], seenIds, 10, rng.fork('tier-4')),
      ];
      break;
    case 'adaptive':
      selectedEntries = [
        ...selectUnseenFirst(TIER_POOLS[1], seenIds, 3, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_POOLS[2], seenIds, 3, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_POOLS[3], seenIds, 3, rng.fork('tier-3')),
        ...selectUnseenFirst(TIER_POOLS[4], seenIds, 3, rng.fork('tier-4')),
      ];
      break;
  }

  const rounds = selectedEntries.map((entry, idx) =>
    buildAnalogyRound(
      entry,
      idx,
      config.roundTimeMs,
      rng.fork(`choices-${idx}`),
      null,
    ),
  );

  return { config, rounds };
}

export function createEmptyStats(): AnalogySessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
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
  round: AnalogyRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const tierBonus = (round.entry.tier - 1) * 20;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + tierBonus + speedBonus + streakBonus;
}

export interface AnalogySessionSummary {
  readonly accuracy: number;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: AnalogySessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): AnalogySessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 900) / Math.max(1000, config.roundTimeMs - 900));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(
    accuracy * 0.74 + speedScore * 0.16 + streakScore * 0.1,
  );

  return {
    accuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialAnalogyArchState(): AnalogyArchState {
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
    initialSeenIds: [],
    usedEntryIds: [],
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createAnalogyStaircase(ANALOGY_ADAPTIVE_START_LEVEL),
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
  stats: AnalogySessionStats,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): AnalogySessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

export function analogyArchReducer(
  state: AnalogyArchState,
  action: AnalogyArchAction,
): AnalogyArchState {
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
      const seenIds = action.seenIds ?? getSeenIds(GAME_ID);
      const baseConfig = difficultyConfigFor(state.difficulty);
      const initialStaircase = createAnalogyStaircase(ANALOGY_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let rounds: readonly AnalogyRound[];
      let usedEntryIds: readonly string[];

      if (isAdaptive) {
        const startCfg = getAnalogyAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startCfg.roundTimeMs,
          tiers: startCfg.tiers,
          challengeRating: startCfg.challengeRating,
        };
        const firstRound = generateAdaptiveAnalogyRound(
          action.seed,
          0,
          initialStaircase.level,
          seenIds,
          [],
        );
        rounds = [firstRound];
        usedEntryIds = [firstRound.entry.id];
      } else {
        const generated = generateAnalogySession(action.seed, state.difficulty, seenIds);
        config = generated.config;
        rounds = generated.rounds;
        usedEntryIds = generated.rounds.map((r) => r.entry.id);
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
        initialSeenIds: seenIds,
        usedEntryIds,
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: initialStaircase,
        adaptiveLevelsHistory: isAdaptive ? [initialStaircase.level] : [],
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

      const reactionMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choiceText === round.entry.answer;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getAnalogyAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                tiers: stepCfg.tiers,
                challengeRating: computeAnalogyAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          isCorrect,
          false,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenText: action.choiceText,
          expectedAnswer: round.entry.answer,
          bridgeHint: round.entry.bridgeHint,
          relation: round.entry.relation,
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
          ? stepStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getAnalogyAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                tiers: stepCfg.tiers,
                challengeRating: computeAnalogyAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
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
          chosenText: null,
          expectedAnswer: round.entry.answer,
          bridgeHint: round.entry.bridgeHint,
          relation: round.entry.relation,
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
      let nextUsed = state.usedEntryIds;
      let nextHistory = state.adaptiveLevelsHistory;

      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveAnalogyRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.initialSeenIds,
          state.usedEntryIds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextUsed = [...state.usedEntryIds, nextAdaptiveRound.entry.id];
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
        usedEntryIds: nextUsed,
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
      const syntheticStats: AnalogySessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 190 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1350, 1480, 1520] : [4800, 5200],
      };

      const forcedLevel = isWin ? ANALOGY_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createAnalogyStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getAnalogyAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                tiers: stepCfg.tiers,
                challengeRating: stepCfg.challengeRating,
              };
            })()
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
      return assertExhaustive(action, `${GAME_ID}:analogyArchReducer`);
  }
}
