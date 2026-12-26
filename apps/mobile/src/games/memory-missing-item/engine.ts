/**
 * Vanished Relic (`memory-missing-item`) — deterministic Kim's Game / Visual
 * Change-Detection Recall engine.
 *
 * Players study a courtyard tray of 5–10 distinct sculpted relics before a
 * 450ms velvet curtain falls (preventing raw motion/afterimage cues), then
 * identify which single relic vanished from 4 choices when the tray reopens.
 *
 * Supports all 5 difficulty profiles including a real 7-tier 2-up/1-down
 * adaptive staircase (`@/sdk/adaptive`) that dynamically adjusts relic count,
 * study window, tray-position shuffling, and persisted `challengeRating`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import { createStaircaseState, stepStaircase, type StaircaseState } from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'memory-missing-item';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type RelicId =
  | 'crown'
  | 'key'
  | 'lantern'
  | 'shell'
  | 'leaf'
  | 'hourglass'
  | 'bell'
  | 'feather'
  | 'compass'
  | 'chalice'
  | 'gem'
  | 'scroll';

export interface RelicMeta {
  readonly id: RelicId;
  readonly label: string;
  readonly lightColor: string;
  readonly darkColor: string;
  readonly lightBg: string;
  readonly darkBg: string;
}

/**
 * 12 sculpted relics — each pairs a unique SVG silhouette with a distinct
 * jewel-gouache hue and concise label for full colorblind accessibility.
 */
export const RELIC_CATALOG: readonly RelicMeta[] = Object.freeze([
  {
    id: 'crown',
    label: 'Crown',
    lightColor: '#B45309',
    darkColor: '#FBBF24',
    lightBg: '#FEF3C7',
    darkBg: 'rgba(146, 64, 14, 0.42)',
  },
  {
    id: 'key',
    label: 'Key',
    lightColor: '#9A3412',
    darkColor: '#FB923C',
    lightBg: '#FFEDD5',
    darkBg: 'rgba(124, 45, 18, 0.44)',
  },
  {
    id: 'lantern',
    label: 'Lantern',
    lightColor: '#C2410C',
    darkColor: '#FDBA74',
    lightBg: '#FFF1E6',
    darkBg: 'rgba(154, 52, 18, 0.44)',
  },
  {
    id: 'shell',
    label: 'Shell',
    lightColor: '#BE185D',
    darkColor: '#F472B6',
    lightBg: '#FCE7F3',
    darkBg: 'rgba(131, 24, 67, 0.44)',
  },
  {
    id: 'leaf',
    label: 'Leaf',
    lightColor: '#15803D',
    darkColor: '#4ADE80',
    lightBg: '#DCFCE7',
    darkBg: 'rgba(20, 83, 45, 0.44)',
  },
  {
    id: 'hourglass',
    label: 'Hourglass',
    lightColor: '#7C2D12',
    darkColor: '#FCD34D',
    lightBg: '#FEF9C3',
    darkBg: 'rgba(113, 63, 18, 0.44)',
  },
  {
    id: 'bell',
    label: 'Bell',
    lightColor: '#A16207',
    darkColor: '#FDE047',
    lightBg: '#FEFCE8',
    darkBg: 'rgba(133, 77, 14, 0.44)',
  },
  {
    id: 'feather',
    label: 'Feather',
    lightColor: '#0E7490',
    darkColor: '#22D3EE',
    lightBg: '#CFFAFE',
    darkBg: 'rgba(22, 78, 99, 0.46)',
  },
  {
    id: 'compass',
    label: 'Compass',
    lightColor: '#0F766E',
    darkColor: '#2DD4BF',
    lightBg: '#CCFBF1',
    darkBg: 'rgba(17, 94, 89, 0.46)',
  },
  {
    id: 'chalice',
    label: 'Chalice',
    lightColor: '#86198F',
    darkColor: '#E879F9',
    lightBg: '#FAE8FF',
    darkBg: 'rgba(112, 26, 117, 0.46)',
  },
  {
    id: 'gem',
    label: 'Gem',
    lightColor: '#1D4ED8',
    darkColor: '#60A5FA',
    lightBg: '#DBEAFE',
    darkBg: 'rgba(30, 58, 138, 0.46)',
  },
  {
    id: 'scroll',
    label: 'Scroll',
    lightColor: '#6D28D9',
    darkColor: '#C4B5FD',
    lightBg: '#EDE9FE',
    darkBg: 'rgba(76, 29, 149, 0.46)',
  },
]);

const RELIC_BY_ID: Readonly<Record<RelicId, RelicMeta>> = Object.freeze(
  RELIC_CATALOG.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<RelicId, RelicMeta>,
  ),
);

export function getRelicMeta(id: RelicId): RelicMeta {
  return RELIC_BY_ID[id];
}

export const CURTAIN_MS = 450;
export const FEEDBACK_BEAT_MS = 950;
export const CHOICE_COUNT = 4;

export interface RelicAdaptiveLevelConfig {
  readonly level: number;
  readonly itemCount: number;
  readonly studyMs: number;
  readonly shuffleOnRecall: boolean;
  readonly recallTimeLimitMs: number;
  readonly challengeRating: number;
}

/**
 * 7-tier 2-up / 1-down dynamic adaptive staircase for Vanished Relic.
 * Levels 0–1 preserve tray positions; levels 2–6 shuffle remaining relics
 * after the curtain falls so players must recall relic identities.
 */
export const RELIC_ADAPTIVE_LEVELS: readonly RelicAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    itemCount: 5,
    studyMs: 3800,
    shuffleOnRecall: false,
    recallTimeLimitMs: 12000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    itemCount: 6,
    studyMs: 3600,
    shuffleOnRecall: false,
    recallTimeLimitMs: 11500,
    challengeRating: 0.30,
  },
  {
    level: 2,
    itemCount: 6,
    studyMs: 3500,
    shuffleOnRecall: true,
    recallTimeLimitMs: 11000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    itemCount: 7,
    studyMs: 3400,
    shuffleOnRecall: true,
    recallTimeLimitMs: 10500,
    challengeRating: 0.62,
  },
  {
    level: 4,
    itemCount: 8,
    studyMs: 3300,
    shuffleOnRecall: true,
    recallTimeLimitMs: 10000,
    challengeRating: 0.76,
  },
  {
    level: 5,
    itemCount: 9,
    studyMs: 3200,
    shuffleOnRecall: true,
    recallTimeLimitMs: 9500,
    challengeRating: 0.88,
  },
  {
    level: 6,
    itemCount: 10,
    studyMs: 3000,
    shuffleOnRecall: true,
    recallTimeLimitMs: 9000,
    challengeRating: 1.00,
  },
]);

export const RELIC_ADAPTIVE_START_LEVEL = 2;

export function getRelicAdaptiveLevel(level: number): RelicAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(RELIC_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return RELIC_ADAPTIVE_LEVELS[clamped];
}

export function createRelicStaircase(startLevel = RELIC_ADAPTIVE_START_LEVEL): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: RELIC_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepRelicAdaptiveStaircase(
  staircase: StaircaseState,
  roundCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, roundCorrect);
}

export function computeRelicAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getRelicAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) {
    return clamp01(settled);
  }
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getRelicAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly itemCount: number;
  readonly studyMs: number;
  readonly shuffleOnRecall: boolean;
  readonly recallTimeLimitMs: number;
  readonly challengeRating: number;
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        itemCount: 5,
        studyMs: 3800,
        shuffleOnRecall: false,
        recallTimeLimitMs: 12000,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        itemCount: 6,
        studyMs: 3500,
        shuffleOnRecall: true,
        recallTimeLimitMs: 11000,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        itemCount: 8,
        studyMs: 3300,
        shuffleOnRecall: true,
        recallTimeLimitMs: 10000,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        itemCount: 10,
        studyMs: 3000,
        shuffleOnRecall: true,
        recallTimeLimitMs: 9000,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getRelicAdaptiveLevel(RELIC_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        itemCount: start.itemCount,
        studyMs: start.studyMs,
        shuffleOnRecall: start.shuffleOnRecall,
        recallTimeLimitMs: start.recallTimeLimitMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

export interface RelicRound {
  readonly index: number;
  readonly itemCount: number;
  readonly studyMs: number;
  readonly recallTimeLimitMs: number;
  readonly shuffleOnRecall: boolean;
  readonly adaptiveLevel: number | null;
  /** Exact `itemCount` distinct relics shown during study. */
  readonly studyItems: readonly RelicId[];
  /** Exact single relic removed while the curtain is down. */
  readonly vanishedRelic: RelicId;
  /** Exact `itemCount - 1` remaining relics shown when the tray reopens. */
  readonly recallItems: readonly RelicId[];
  /** Exact 4 distinct choices: 1 vanished relic + 3 plausible distractors. */
  readonly choices: readonly RelicId[];
}

function sameOrder(a: readonly RelicId[], b: readonly RelicId[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Deterministically generate one Vanished Relic round using `createRng`.
 *
 * Distractors intentionally mix off-tray relics (never seen on the study tray)
 * with remaining-tray relics so players cannot bypass memory by scanning only
 * the reopened tray.
 */
export function generateRelicRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly itemCount: number;
  readonly studyMs: number;
  readonly recallTimeLimitMs: number;
  readonly shuffleOnRecall: boolean;
  readonly streamTag: string;
  readonly adaptiveLevel?: number | null;
}): RelicRound {
  const {
    seed,
    roundIndex,
    itemCount,
    studyMs,
    recallTimeLimitMs,
    shuffleOnRecall,
    streamTag,
    adaptiveLevel = null,
  } = options;

  if (itemCount < 4 || itemCount > RELIC_CATALOG.length - 2) {
    throw new RangeError(
      `Invalid itemCount ${itemCount}; expected integer in [4, ${RELIC_CATALOG.length - 2}]`,
    );
  }

  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${streamTag}::${seed}::r${roundIndex}`);
  const shuffledCatalog = rng.shuffle(RELIC_CATALOG).map((r) => r.id);
  const studyItems = shuffledCatalog.slice(0, itemCount);
  const offTrayPool = shuffledCatalog.slice(itemCount);

  const vanishedIndex = rng.nextInt(itemCount);
  const vanishedRelic = studyItems[vanishedIndex];
  const remainingInOrder = studyItems.filter((id) => id !== vanishedRelic);

  let recallItems: readonly RelicId[];
  if (shuffleOnRecall) {
    const shuffled = rng.shuffle(remainingInOrder);
    if (shuffled.length >= 2 && sameOrder(shuffled, remainingInOrder)) {
      // Guarantee visible rearrangement when shuffling is enabled.
      recallItems = [...shuffled.slice(1), shuffled[0]];
    } else {
      recallItems = shuffled;
    }
  } else {
    recallItems = remainingInOrder;
  }

  // Mix 2 off-tray distractors + 1 remaining-tray distractor (always 3 total distractors).
  const offTrayDistractors = rng.shuffle(offTrayPool).slice(0, Math.min(2, offTrayPool.length));
  const remainingNeeded = CHOICE_COUNT - 1 - offTrayDistractors.length;
  const onTrayDistractors = rng.shuffle(remainingInOrder).slice(0, remainingNeeded);
  const choices = rng.shuffle([vanishedRelic, ...offTrayDistractors, ...onTrayDistractors]);

  return {
    index: roundIndex,
    itemCount,
    studyMs,
    recallTimeLimitMs,
    shuffleOnRecall,
    adaptiveLevel,
    studyItems,
    vanishedRelic,
    recallItems,
    choices,
  };
}

/** Generate one deterministic adaptive round at the current staircase tier. */
export function generateAdaptiveRelicRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): RelicRound {
  const stepCfg = getRelicAdaptiveLevel(adaptiveLevel);
  return generateRelicRound({
    seed,
    roundIndex,
    itemCount: stepCfg.itemCount,
    studyMs: stepCfg.studyMs,
    recallTimeLimitMs: stepCfg.recallTimeLimitMs,
    shuffleOnRecall: stepCfg.shuffleOnRecall,
    streamTag: `adaptive-lvl${stepCfg.level}`,
    adaptiveLevel: stepCfg.level,
  });
}

/** Generate a full deterministic non-adaptive session of Vanished Relic rounds. */
export function generateRelicSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly RelicRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: RelicRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    rounds.push(
      generateRelicRound({
        seed,
        roundIndex: i,
        itemCount: config.itemCount,
        studyMs: config.studyMs,
        recallTimeLimitMs: config.recallTimeLimitMs,
        shuffleOnRecall: config.shuffleOnRecall,
        streamTag: level,
        adaptiveLevel: null,
      }),
    );
  }
  return { config, rounds };
}

export type VanishedRelicPhase =
  | 'intro'
  | 'study'
  | 'curtain'
  | 'recall'
  | 'feedback'
  | 'results';

export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface RoundOutcome {
  readonly roundIndex: number;
  readonly correct: boolean;
  readonly timedOut: boolean;
  readonly selectedRelic: RelicId | null;
  readonly vanishedRelic: RelicId;
  readonly pointsEarned: number;
  readonly recallTimeMs: number;
  readonly streak: number;
}

export interface VanishedRelicStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctRounds: number;
  readonly wrongRounds: number;
  readonly timeouts: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly recallTimesMs: readonly number[];
  readonly maxItemCountCleared: number;
}

export interface VanishedRelicState {
  readonly phase: VanishedRelicPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly RelicRound[];
  readonly roundIndex: number;
  readonly studyDeadlineMs: number;
  readonly studyRemainingMs: number;
  readonly recallStartedAtMs: number;
  readonly recallDeadlineMs: number;
  readonly recallRemainingMs: number;
  readonly lastOutcome: RoundOutcome | null;
  readonly stats: VanishedRelicStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type VanishedRelicAction =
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
  | { readonly type: 'tick-study'; readonly nowMs: number }
  | { readonly type: 'end-study'; readonly nowMs: number }
  | { readonly type: 'end-curtain'; readonly nowMs: number }
  | { readonly type: 'tick-recall'; readonly nowMs: number }
  | { readonly type: 'select-choice'; readonly relicId: RelicId; readonly nowMs: number }
  | { readonly type: 'recall-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): VanishedRelicStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctRounds: 0,
    wrongRounds: 0,
    timeouts: 0,
    streak: 0,
    bestStreak: 0,
    recallTimesMs: [],
    maxItemCountCleared: 0,
  };
}

export function computeRoundPoints(options: {
  readonly itemCount: number;
  readonly shuffleOnRecall: boolean;
  readonly remainingMs: number;
  readonly timeLimitMs: number;
  readonly nextStreak: number;
}): number {
  const { itemCount, shuffleOnRecall, remainingMs, timeLimitMs, nextStreak } = options;
  const base = 100;
  const itemBonus = Math.max(0, itemCount - 5) * 12;
  const shuffleBonus = shuffleOnRecall ? 15 : 0;
  const speedRatio = clamp01(remainingMs / Math.max(1, timeLimitMs));
  const speedBonus = Math.round(speedRatio * 55);
  const streakBonus = Math.min(Math.max(0, nextStreak - 1), 6) * 20;
  return base + itemBonus + shuffleBonus + speedBonus + streakBonus;
}

export interface VanishedRelicSummary {
  readonly accuracy: number;
  readonly meanRecallTimeMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: VanishedRelicStats,
  forcedNormalized: number | null = null,
  referenceRecallLimitMs = 11000,
): VanishedRelicSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctRounds / stats.roundsPlayed) : 0;
  const meanRecallTimeMs =
    stats.recallTimesMs.length > 0
      ? Math.round(
          stats.recallTimesMs.reduce((sum, ms) => sum + ms, 0) / stats.recallTimesMs.length,
        )
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanRecallTimeMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.roundsPlayed === 0 || stats.correctRounds === 0) {
    return {
      accuracy,
      meanRecallTimeMs,
      normalizedResult: 0,
    };
  }

  const speedScore =
    meanRecallTimeMs !== null
      ? clamp01(1 - meanRecallTimeMs / Math.max(2000, referenceRecallLimitMs))
      : 0;
  const streakTarget = Math.max(4, Math.min(8, stats.roundsPlayed));
  const streakScore = clamp01(stats.bestStreak / streakTarget);
  const normalizedResult = clamp01(accuracy * 0.72 + speedScore * 0.16 + streakScore * 0.12);

  return {
    accuracy,
    meanRecallTimeMs,
    normalizedResult,
  };
}

export function createInitialVanishedRelicState(): VanishedRelicState {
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
    rounds: [],
    roundIndex: 0,
    studyDeadlineMs: 0,
    studyRemainingMs: 0,
    recallStartedAtMs: 0,
    recallDeadlineMs: 0,
    recallRemainingMs: 0,
    lastOutcome: null,
    stats: createEmptyStats(),
    staircase: createRelicStaircase(),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function adaptiveConfigForStaircase(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getRelicAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    itemCount: stepCfg.itemCount,
    studyMs: stepCfg.studyMs,
    shuffleOnRecall: stepCfg.shuffleOnRecall,
    recallTimeLimitMs: stepCfg.recallTimeLimitMs,
    challengeRating: computeRelicAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function vanishedRelicReducer(
  state: VanishedRelicState,
  action: VanishedRelicAction,
): VanishedRelicState {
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
      const staircase = createRelicStaircase(RELIC_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly RelicRound[];

      if (isAdaptive) {
        const startStep = getRelicAdaptiveLevel(RELIC_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          itemCount: startStep.itemCount,
          studyMs: startStep.studyMs,
          shuffleOnRecall: startStep.shuffleOnRecall,
          recallTimeLimitMs: startStep.recallTimeLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveRelicRound(action.seed, 0, RELIC_ADAPTIVE_START_LEVEL)];
      } else {
        const generated = generateRelicSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstRound = rounds[0];
      return {
        ...state,
        phase: 'study',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        studyDeadlineMs: action.nowMs + firstRound.studyMs,
        studyRemainingMs: firstRound.studyMs,
        recallStartedAtMs: action.nowMs,
        recallDeadlineMs: action.nowMs + firstRound.recallTimeLimitMs,
        recallRemainingMs: firstRound.recallTimeLimitMs,
        lastOutcome: null,
        stats: createEmptyStats(),
        staircase,
        adaptiveLevelsHistory: isAdaptive ? [RELIC_ADAPTIVE_START_LEVEL] : [],
        forced: false,
        forcedNormalized: null,
        persistState: 'idle',
        persistedXp: 0,
        persistedCoins: 0,
        lastError: null,
      };
    }

    case 'tick-study': {
      if (state.phase !== 'study' || state.paused) return state;
      const remaining = Math.max(0, state.studyDeadlineMs - action.nowMs);
      if (remaining === state.studyRemainingMs) return state;
      return {
        ...state,
        studyRemainingMs: remaining,
      };
    }

    case 'end-study': {
      if (state.phase !== 'study' || state.paused) return state;
      return {
        ...state,
        phase: 'curtain',
        studyRemainingMs: 0,
      };
    }

    case 'end-curtain': {
      if (state.phase !== 'curtain' || state.paused) return state;
      const currentRound = state.rounds[state.roundIndex];
      if (!currentRound) return state;
      return {
        ...state,
        phase: 'recall',
        recallStartedAtMs: action.nowMs,
        recallDeadlineMs: action.nowMs + currentRound.recallTimeLimitMs,
        recallRemainingMs: currentRound.recallTimeLimitMs,
      };
    }

    case 'tick-recall': {
      if (state.phase !== 'recall' || state.paused) return state;
      const remaining = Math.max(0, state.recallDeadlineMs - action.nowMs);
      if (remaining === state.recallRemainingMs) return state;
      return {
        ...state,
        recallRemainingMs: remaining,
      };
    }

    case 'select-choice': {
      if (state.phase !== 'recall' || state.paused) return state;
      const currentRound = state.rounds[state.roundIndex];
      if (!currentRound) return state;
      if (!currentRound.choices.includes(action.relicId)) return state;

      const remainingMs = Math.max(0, state.recallDeadlineMs - action.nowMs);
      const recallTimeMs = Math.max(
        100,
        Math.min(currentRound.recallTimeLimitMs, action.nowMs - state.recallStartedAtMs),
      );
      const correct = action.relicId === currentRound.vanishedRelic;
      const nextStreak = correct ? state.stats.streak + 1 : 0;
      const nextBestStreak = Math.max(state.stats.bestStreak, nextStreak);
      const pointsEarned = correct
        ? computeRoundPoints({
            itemCount: currentRound.itemCount,
            shuffleOnRecall: currentRound.shuffleOnRecall,
            remainingMs,
            timeLimitMs: currentRound.recallTimeLimitMs,
            nextStreak,
          })
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepRelicAdaptiveStaircase(state.staircase, correct)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStaircase(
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
        recallRemainingMs: remainingMs,
        lastOutcome: {
          roundIndex: state.roundIndex,
          correct,
          timedOut: false,
          selectedRelic: action.relicId,
          vanishedRelic: currentRound.vanishedRelic,
          pointsEarned,
          recallTimeMs,
          streak: nextStreak,
        },
        stats: {
          score: state.stats.score + pointsEarned,
          roundsPlayed: state.stats.roundsPlayed + 1,
          correctRounds: state.stats.correctRounds + (correct ? 1 : 0),
          wrongRounds: state.stats.wrongRounds + (correct ? 0 : 1),
          timeouts: state.stats.timeouts,
          streak: nextStreak,
          bestStreak: nextBestStreak,
          recallTimesMs: correct
            ? [...state.stats.recallTimesMs, recallTimeMs]
            : state.stats.recallTimesMs,
          maxItemCountCleared: correct
            ? Math.max(state.stats.maxItemCountCleared, currentRound.itemCount)
            : state.stats.maxItemCountCleared,
        },
      };
    }

    case 'recall-timeout': {
      if (state.phase !== 'recall' || state.paused) return state;
      const currentRound = state.rounds[state.roundIndex];
      if (!currentRound) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepRelicAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStaircase(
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
        recallRemainingMs: 0,
        lastOutcome: {
          roundIndex: state.roundIndex,
          correct: false,
          timedOut: true,
          selectedRelic: null,
          vanishedRelic: currentRound.vanishedRelic,
          pointsEarned: 0,
          recallTimeMs: currentRound.recallTimeLimitMs,
          streak: 0,
        },
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          wrongRounds: state.stats.wrongRounds + 1,
          timeouts: state.stats.timeouts + 1,
          streak: 0,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= state.config.rounds) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastOutcome: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveRelicRound(
          state.seed,
          nextIndex,
          state.staircase.level,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastOutcome: null,
        };
      }

      return {
        ...state,
        phase: 'study',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        studyDeadlineMs: action.nowMs + nextRound.studyMs,
        studyRemainingMs: nextRound.studyMs,
        recallStartedAtMs: action.nowMs,
        recallDeadlineMs: action.nowMs + nextRound.recallTimeLimitMs,
        recallRemainingMs: nextRound.recallTimeLimitMs,
        lastOutcome: null,
      };
    }

    case 'pause': {
      const inSession =
        state.phase === 'study' ||
        state.phase === 'curtain' ||
        state.phase === 'recall' ||
        state.phase === 'feedback';
      if (!inSession || state.paused) return state;

      return {
        ...state,
        paused: true,
        studyRemainingMs:
          state.phase === 'study'
            ? Math.max(0, state.studyDeadlineMs - action.nowMs)
            : state.studyRemainingMs,
        recallRemainingMs:
          state.phase === 'recall'
            ? Math.max(0, state.recallDeadlineMs - action.nowMs)
            : state.recallRemainingMs,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      if (state.phase === 'study') {
        return {
          ...state,
          paused: false,
          studyDeadlineMs: action.nowMs + state.studyRemainingMs,
        };
      }
      if (state.phase === 'recall') {
        const currentRound = state.rounds[state.roundIndex];
        const elapsedBeforePause = currentRound
          ? Math.max(0, currentRound.recallTimeLimitMs - state.recallRemainingMs)
          : 0;
        return {
          ...state,
          paused: false,
          recallStartedAtMs: action.nowMs - elapsedBeforePause,
          recallDeadlineMs: action.nowMs + state.recallRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const roundsCount = state.config.rounds;
      const correctRounds = isWin ? roundsCount : Math.max(1, Math.floor(roundsCount * 0.2));
      const wrongRounds = roundsCount - correctRounds;
      const syntheticStats: VanishedRelicStats = {
        score: isWin ? roundsCount * 195 : correctRounds * 115,
        roundsPlayed: roundsCount,
        correctRounds,
        wrongRounds,
        timeouts: isWin ? 0 : Math.floor(wrongRounds / 2),
        streak: isWin ? roundsCount : 0,
        bestStreak: isWin ? roundsCount : 1,
        recallTimesMs: isWin ? [1600, 1450, 1750, 1500] : [6800],
        maxItemCountCleared: isWin ? state.config.itemCount : 5,
      };
      const forcedAdaptiveLevel = isWin ? RELIC_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStaircase(state.config, forcedAdaptiveLevel, [])
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createRelicStaircase(forcedAdaptiveLevel)
          : state.staircase;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        lastOutcome: null,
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
      return assertExhaustive(action, `${GAME_ID}:vanishedRelicReducer`);
  }
}
