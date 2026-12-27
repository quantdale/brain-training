/**
 * Lantern Order (`memory-spatial-order`) — deterministic Simultaneous Spatial-Order Recall engine.
 *
 * Inspired by the classic Chimp Test: each round displays `lanternCount` numbered
 * glowing lanterns (`1..lanternCount`) simultaneously placed on distinct stone
 * tiles of a `4×4` or `5×5` courtyard grid during a timed study window. Once
 * study ends (or the player taps "Hide Lanterns"), every lantern masks into an
 * identical glowing orb and the player must tap them in strict ascending order
 * `1 → 2 → … → lanternCount`.
 *
 * Supports all 5 difficulty profiles including a real 7-tier 2-up/1-down adaptive
 * staircase (`@/sdk/adaptive`) scaling span (`4 → 9`), grid (`4×4 → 5×5`),
 * study window (`3400ms → 1700ms`), and live `challengeRating` (`0.22 → 0.94`).
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import { createStaircaseState, stepStaircase, type StaircaseState } from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'memory-spatial-order';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export interface GridCoord {
  readonly row: number;
  readonly col: number;
}

export interface LanternPlacement {
  /** 1-indexed ascending sequence number (`1..lanternCount`). */
  readonly order: number;
  readonly row: number;
  readonly col: number;
}

export interface LanternOrderRound {
  readonly index: number;
  readonly gridSize: number;
  readonly lanternCount: number;
  /** Numbered lanterns sorted ascending by `order` (`1..lanternCount`), all on distinct cells. */
  readonly lanterns: readonly LanternPlacement[];
  /**
   * `gridSize × gridSize` lookup matrix mapping each cell to its `1..lanternCount`
   * lantern number, or `null` when the courtyard stone is empty.
   */
  readonly grid: readonly (readonly (number | null)[])[];
  readonly studyMs: number;
  readonly adaptiveLevel: number | null;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly gridSize: number;
  readonly lanternCount: number;
  readonly studyMs: number;
  readonly challengeRating: number;
}

export interface LanternOrderAdaptiveLevelConfig {
  readonly level: number;
  readonly gridSize: number;
  readonly lanternCount: number;
  readonly studyMs: number;
  readonly challengeRating: number;
}

/**
 * 7-tier 2-up / 1-down dynamic adaptive staircase for Lantern Order (`0..6`, starting at 2).
 * Scales lantern count (`4, 4, 5, 6, 7, 8, 9`), grid (`4×4` on 0..4, `5×5` on 5..6),
 * study window (`3400ms → 1700ms`), and live `challengeRating` (`0.22 → 0.94`).
 */
export const LANTERN_ORDER_ADAPTIVE_LEVELS: readonly LanternOrderAdaptiveLevelConfig[] =
  Object.freeze([
    { level: 0, gridSize: 4, lanternCount: 4, studyMs: 3400, challengeRating: 0.22 },
    { level: 1, gridSize: 4, lanternCount: 4, studyMs: 2800, challengeRating: 0.34 },
    { level: 2, gridSize: 4, lanternCount: 5, studyMs: 2600, challengeRating: 0.48 },
    { level: 3, gridSize: 4, lanternCount: 6, studyMs: 2400, challengeRating: 0.62 },
    { level: 4, gridSize: 4, lanternCount: 7, studyMs: 2200, challengeRating: 0.74 },
    { level: 5, gridSize: 5, lanternCount: 8, studyMs: 2000, challengeRating: 0.85 },
    { level: 6, gridSize: 5, lanternCount: 9, studyMs: 1700, challengeRating: 0.94 },
  ]);

export const LANTERN_ORDER_ADAPTIVE_START_LEVEL = 2;

/** Brief full-reveal beat after clearing or missing a round. */
export const ROUND_FEEDBACK_MS = 1050;

export function coordKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function getLanternOrderAdaptiveLevel(level: number): LanternOrderAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(LANTERN_ORDER_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return LANTERN_ORDER_ADAPTIVE_LEVELS[clamped];
}

export function createLanternOrderStaircase(
  startLevel = LANTERN_ORDER_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: LANTERN_ORDER_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepLanternOrderStaircase(
  staircase: StaircaseState,
  roundPerfect: boolean,
): StaircaseState {
  return stepStaircase(staircase, roundPerfect);
}

export function computeLanternOrderAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getLanternOrderAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) {
    return clamp01(settled);
  }
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getLanternOrderAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 6,
        gridSize: 4,
        lanternCount: 4,
        studyMs: 3400,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 8,
        gridSize: 4,
        lanternCount: 5,
        studyMs: 2600,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 9,
        gridSize: 4,
        lanternCount: 6,
        studyMs: 2200,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 10,
        gridSize: 5,
        lanternCount: 8,
        studyMs: 1600,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getLanternOrderAdaptiveLevel(LANTERN_ORDER_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 8,
        gridSize: start.gridSize,
        lanternCount: start.lanternCount,
        studyMs: start.studyMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Deterministically generate one Lantern Order round using `createRng`.
 * Places `1..lanternCount` on strictly distinct cells of a `gridSize × gridSize` board.
 */
export function generateLanternOrderRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly gridSize: number;
  readonly lanternCount: number;
  readonly studyMs: number;
  readonly streamTag: string;
  readonly adaptiveLevel?: number | null;
}): LanternOrderRound {
  const {
    seed,
    roundIndex,
    gridSize,
    lanternCount,
    studyMs,
    streamTag,
    adaptiveLevel = null,
  } = options;

  if (gridSize < 3) {
    throw new RangeError(`Invalid Lantern Order gridSize: ${gridSize} (must be >= 3)`);
  }
  const totalCells = gridSize * gridSize;
  if (lanternCount < 2 || lanternCount > totalCells) {
    throw new RangeError(
      `Invalid Lantern Order lanternCount: ${lanternCount} for ${gridSize}×${gridSize} grid`,
    );
  }

  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${streamTag}::${seed}::r${roundIndex}`);

  const allCells: GridCoord[] = [];
  for (let row = 0; row < gridSize; row += 1) {
    for (let col = 0; col < gridSize; col += 1) {
      allCells.push({ row, col });
    }
  }

  const chosenCells = rng.shuffle(allCells).slice(0, lanternCount);
  const grid: (number | null)[][] = Array.from({ length: gridSize }, () =>
    Array.from({ length: gridSize }, () => null),
  );

  const lanterns: LanternPlacement[] = chosenCells.map((cell, idx) => {
    const order = idx + 1;
    grid[cell.row][cell.col] = order;
    return Object.freeze({ order, row: cell.row, col: cell.col });
  });

  return {
    index: roundIndex,
    gridSize,
    lanternCount,
    lanterns: Object.freeze(lanterns),
    grid: Object.freeze(grid.map((row) => Object.freeze(row))),
    studyMs,
    adaptiveLevel,
  };
}

/** Generate a single deterministic adaptive round at the live staircase tier. */
export function generateAdaptiveLanternOrderRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): LanternOrderRound {
  const stepCfg = getLanternOrderAdaptiveLevel(adaptiveLevel);
  return generateLanternOrderRound({
    seed,
    roundIndex,
    gridSize: stepCfg.gridSize,
    lanternCount: stepCfg.lanternCount,
    studyMs: stepCfg.studyMs,
    streamTag: `adaptive-lvl${stepCfg.level}`,
    adaptiveLevel: stepCfg.level,
  });
}

/** Generate a full deterministic non-adaptive session of Lantern Order rounds. */
export function generateLanternOrderSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly LanternOrderRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: LanternOrderRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    rounds.push(
      generateLanternOrderRound({
        seed,
        roundIndex: i,
        gridSize: config.gridSize,
        lanternCount: config.lanternCount,
        studyMs: config.studyMs,
        streamTag: level,
        adaptiveLevel: null,
      }),
    );
  }
  return { config, rounds };
}

export type LanternOrderPhase = 'intro' | 'study' | 'recall' | 'feedback' | 'results';

export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface TapFeedback {
  readonly kind: 'correct' | 'wrong';
  readonly row: number;
  readonly col: number;
  readonly seq: number;
}

export interface RoundOutcome {
  readonly roundIndex: number;
  readonly perfect: boolean;
  readonly recalledCount: number;
  readonly totalCount: number;
  readonly missedOrder: number | null;
  readonly wrongCoord: GridCoord | null;
  readonly bonusPoints: number;
}

export interface LanternOrderStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly perfectRounds: number;
  readonly highestSpan: number;
  readonly totalCorrectTaps: number;
  readonly totalPossibleTaps: number;
  readonly totalMistakes: number;
  readonly combo: number;
  readonly bestCombo: number;
  readonly roundAccuracies: readonly number[];
  readonly tapTimesMs: readonly number[];
}

export interface LanternOrderState {
  readonly phase: LanternOrderPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly LanternOrderRound[];
  readonly roundIndex: number;
  /** Next ascending lantern number the player must tap (`1..lanternCount`). */
  readonly nextExpected: number;
  /** Numbers already tapped correctly in the current round (`1..nextExpected-1`). */
  readonly collectedOrders: readonly number[];
  readonly wrongCoord: GridCoord | null;
  readonly missedOrder: number | null;
  readonly studyDeadlineMs: number;
  readonly studyRemainingMs: number;
  readonly lastTapAtMs: number;
  readonly tapElapsedBeforePauseMs: number;
  readonly tapSeq: number;
  readonly lastTapFeedback: TapFeedback | null;
  readonly lastRoundOutcome: RoundOutcome | null;
  readonly stats: LanternOrderStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type LanternOrderAction =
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
  | { readonly type: 'tap-cell'; readonly row: number; readonly col: number; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): LanternOrderStats {
  return {
    score: 0,
    roundsPlayed: 0,
    perfectRounds: 0,
    highestSpan: 0,
    totalCorrectTaps: 0,
    totalPossibleTaps: 0,
    totalMistakes: 0,
    combo: 0,
    bestCombo: 0,
    roundAccuracies: [],
    tapTimesMs: [],
  };
}

export function computeRoundClearBonus(lanternCount: number, combo: number): number {
  const base = 90 + lanternCount * 24;
  const comboBonus = Math.min(Math.max(0, combo - 1), 6) * 20;
  return base + comboBonus;
}

export interface LanternOrderSummary {
  /** Normalized recall accuracy in `[0, 1]` across all lanterns attempted. */
  readonly accuracy: number;
  readonly perfectRate: number;
  readonly highestSpan: number;
  readonly perfectRounds: number;
  readonly meanTapMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: LanternOrderStats,
  forcedNormalized: number | null = null,
): LanternOrderSummary {
  const accuracy =
    stats.totalPossibleTaps > 0
      ? clamp01(stats.totalCorrectTaps / stats.totalPossibleTaps)
      : stats.roundAccuracies.length > 0
        ? clamp01(
            stats.roundAccuracies.reduce((acc, v) => acc + v, 0) / stats.roundAccuracies.length,
          )
        : 0;
  const perfectRate =
    stats.roundsPlayed > 0 ? clamp01(stats.perfectRounds / stats.roundsPlayed) : 0;
  const meanTapMs =
    stats.tapTimesMs.length > 0
      ? Math.round(stats.tapTimesMs.reduce((acc, ms) => acc + ms, 0) / stats.tapTimesMs.length)
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      perfectRate,
      highestSpan: stats.highestSpan,
      perfectRounds: stats.perfectRounds,
      meanTapMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const normalizedResult = clamp01(accuracy * 0.65 + perfectRate * 0.35);

  return {
    accuracy,
    perfectRate,
    highestSpan: stats.highestSpan,
    perfectRounds: stats.perfectRounds,
    meanTapMs,
    normalizedResult,
  };
}

export function createInitialLanternOrderState(): LanternOrderState {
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
    nextExpected: 1,
    collectedOrders: [],
    wrongCoord: null,
    missedOrder: null,
    studyDeadlineMs: 0,
    studyRemainingMs: 0,
    lastTapAtMs: 0,
    tapElapsedBeforePauseMs: 0,
    tapSeq: 0,
    lastTapFeedback: null,
    lastRoundOutcome: null,
    stats: createEmptyStats(),
    staircase: createLanternOrderStaircase(),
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
  const stepCfg = getLanternOrderAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    gridSize: stepCfg.gridSize,
    lanternCount: stepCfg.lanternCount,
    studyMs: stepCfg.studyMs,
    challengeRating: computeLanternOrderAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function lanternOrderReducer(
  state: LanternOrderState,
  action: LanternOrderAction,
): LanternOrderState {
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
      const staircase = createLanternOrderStaircase(LANTERN_ORDER_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly LanternOrderRound[];

      if (isAdaptive) {
        const startStep = getLanternOrderAdaptiveLevel(LANTERN_ORDER_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          gridSize: startStep.gridSize,
          lanternCount: startStep.lanternCount,
          studyMs: startStep.studyMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveLanternOrderRound(action.seed, 0, LANTERN_ORDER_ADAPTIVE_START_LEVEL),
        ];
      } else {
        const generated = generateLanternOrderSession(action.seed, state.difficulty);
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
        nextExpected: 1,
        collectedOrders: [],
        wrongCoord: null,
        missedOrder: null,
        studyDeadlineMs: action.nowMs + firstRound.studyMs,
        studyRemainingMs: firstRound.studyMs,
        lastTapAtMs: action.nowMs,
        tapElapsedBeforePauseMs: 0,
        tapSeq: 0,
        lastTapFeedback: null,
        lastRoundOutcome: null,
        stats: createEmptyStats(),
        staircase,
        adaptiveLevelsHistory: isAdaptive ? [LANTERN_ORDER_ADAPTIVE_START_LEVEL] : [],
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
        phase: 'recall',
        studyRemainingMs: 0,
        lastTapAtMs: action.nowMs,
        tapElapsedBeforePauseMs: 0,
        lastTapFeedback: null,
      };
    }

    case 'tap-cell': {
      if (state.phase !== 'recall' || state.paused) return state;
      const currentRound = state.rounds[state.roundIndex];
      if (!currentRound) return state;

      if (
        action.row < 0 ||
        action.row >= currentRound.gridSize ||
        action.col < 0 ||
        action.col >= currentRound.gridSize
      ) {
        return state;
      }

      const cellOrder = currentRound.grid[action.row][action.col];
      // Empty cells are dimmed/unclickable; already-collected lanterns are ignored.
      if (cellOrder === null || state.collectedOrders.includes(cellOrder)) {
        return state;
      }

      const nextSeq = state.tapSeq + 1;
      const tapDurationMs = Math.max(50, action.nowMs - state.lastTapAtMs);

      if (cellOrder === state.nextExpected) {
        const nextCollected = [...state.collectedOrders, cellOrder];
        const tapPoints = 20;
        const completedRound = nextCollected.length >= currentRound.lanternCount;

        if (completedRound) {
          const nextCombo = state.stats.combo + 1;
          const nextBestCombo = Math.max(state.stats.bestCombo, nextCombo);
          const bonusPoints = computeRoundClearBonus(currentRound.lanternCount, nextCombo);
          const nextStaircase =
            state.difficulty === 'adaptive'
              ? stepLanternOrderStaircase(state.staircase, true)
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
            nextExpected: state.nextExpected + 1,
            collectedOrders: nextCollected,
            wrongCoord: null,
            missedOrder: null,
            lastTapAtMs: action.nowMs,
            tapSeq: nextSeq,
            lastTapFeedback: { kind: 'correct', row: action.row, col: action.col, seq: nextSeq },
            lastRoundOutcome: {
              roundIndex: state.roundIndex,
              perfect: true,
              recalledCount: currentRound.lanternCount,
              totalCount: currentRound.lanternCount,
              missedOrder: null,
              wrongCoord: null,
              bonusPoints,
            },
            stats: {
              ...state.stats,
              score: state.stats.score + tapPoints + bonusPoints,
              roundsPlayed: state.stats.roundsPlayed + 1,
              perfectRounds: state.stats.perfectRounds + 1,
              highestSpan: Math.max(state.stats.highestSpan, currentRound.lanternCount),
              totalCorrectTaps: state.stats.totalCorrectTaps + 1,
              totalPossibleTaps: state.stats.totalPossibleTaps + currentRound.lanternCount,
              combo: nextCombo,
              bestCombo: nextBestCombo,
              roundAccuracies: [...state.stats.roundAccuracies, 1],
              tapTimesMs: [...state.stats.tapTimesMs, tapDurationMs],
            },
          };
        }

        return {
          ...state,
          nextExpected: state.nextExpected + 1,
          collectedOrders: nextCollected,
          lastTapAtMs: action.nowMs,
          tapSeq: nextSeq,
          lastTapFeedback: { kind: 'correct', row: action.row, col: action.col, seq: nextSeq },
          stats: {
            ...state.stats,
            score: state.stats.score + tapPoints,
            totalCorrectTaps: state.stats.totalCorrectTaps + 1,
            tapTimesMs: [...state.stats.tapTimesMs, tapDurationMs],
          },
        };
      }

      // Wrong lantern tapped: end round cleanly, record partial progress & accuracy, reveal missed lantern.
      const recalledCount = state.collectedOrders.length;
      const roundAccuracy = clamp01(recalledCount / currentRound.lanternCount);
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepLanternOrderStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStaircase(
              state.config,
              nextStaircase.level,
              state.adaptiveLevelsHistory,
            )
          : state.config;
      const wrongCoord: GridCoord = { row: action.row, col: action.col };

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        wrongCoord,
        missedOrder: state.nextExpected,
        lastTapAtMs: action.nowMs,
        tapSeq: nextSeq,
        lastTapFeedback: { kind: 'wrong', row: action.row, col: action.col, seq: nextSeq },
        lastRoundOutcome: {
          roundIndex: state.roundIndex,
          perfect: false,
          recalledCount,
          totalCount: currentRound.lanternCount,
          missedOrder: state.nextExpected,
          wrongCoord,
          bonusPoints: 0,
        },
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          highestSpan: Math.max(state.stats.highestSpan, recalledCount),
          totalPossibleTaps: state.stats.totalPossibleTaps + currentRound.lanternCount,
          totalMistakes: state.stats.totalMistakes + 1,
          combo: 0,
          roundAccuracies: [...state.stats.roundAccuracies, roundAccuracy],
          tapTimesMs: [...state.stats.tapTimesMs, tapDurationMs],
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
          lastTapFeedback: null,
          lastRoundOutcome: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveLanternOrderRound(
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
          lastTapFeedback: null,
          lastRoundOutcome: null,
        };
      }

      return {
        ...state,
        phase: 'study',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        nextExpected: 1,
        collectedOrders: [],
        wrongCoord: null,
        missedOrder: null,
        studyDeadlineMs: action.nowMs + nextRound.studyMs,
        studyRemainingMs: nextRound.studyMs,
        lastTapAtMs: action.nowMs,
        tapElapsedBeforePauseMs: 0,
        lastTapFeedback: null,
        lastRoundOutcome: null,
      };
    }

    case 'pause': {
      const inSession =
        state.phase === 'study' || state.phase === 'recall' || state.phase === 'feedback';
      if (!inSession || state.paused) return state;

      return {
        ...state,
        paused: true,
        studyRemainingMs:
          state.phase === 'study'
            ? Math.max(0, state.studyDeadlineMs - action.nowMs)
            : state.studyRemainingMs,
        tapElapsedBeforePauseMs:
          state.phase === 'recall'
            ? Math.max(0, action.nowMs - state.lastTapAtMs)
            : state.tapElapsedBeforePauseMs,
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
        return {
          ...state,
          paused: false,
          lastTapAtMs: action.nowMs - state.tapElapsedBeforePauseMs,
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
      const span = isWin ? Math.max(state.config.lanternCount, 7) : Math.max(1, state.config.lanternCount - 2);
      const totalPossible = roundsCount * state.config.lanternCount;
      const syntheticStats: LanternOrderStats = {
        score: isWin ? roundsCount * 310 : 40,
        roundsPlayed: roundsCount,
        perfectRounds: isWin ? roundsCount : 0,
        highestSpan: isWin ? span : 1,
        totalCorrectTaps: isWin ? totalPossible : Math.min(roundsCount, totalPossible),
        totalPossibleTaps: totalPossible,
        totalMistakes: isWin ? 0 : roundsCount,
        combo: isWin ? roundsCount : 0,
        bestCombo: isWin ? roundsCount : 0,
        roundAccuracies: Array.from({ length: roundsCount }, () => (isWin ? 1 : 0.15)),
        tapTimesMs: isWin ? Array.from({ length: roundsCount * 4 }, () => 520) : [900],
      };
      const forcedAdaptiveLevel = isWin ? LANTERN_ORDER_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStaircase(state.config, forcedAdaptiveLevel, [])
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createLanternOrderStaircase(forcedAdaptiveLevel)
          : state.staircase;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        lastTapFeedback: null,
        lastRoundOutcome: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.14,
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
      return assertExhaustive(action, `${GAME_ID}:lanternOrderReducer`);
  }
}
