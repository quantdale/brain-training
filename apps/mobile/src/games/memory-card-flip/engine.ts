/**
 * Lantern Pairs — deterministic Spatial Memory Pair-Matching engine.
 *
 * Players preview a courtyard grid of botanical & lantern emblem tiles before
 * they flip facedown, then uncover every matching pair in as few moves as
 * possible. Supports 5 difficulty profiles including a real 6-tier 2-up/1-down
 * adaptive staircase (`@/sdk/adaptive`) that dynamically adjusts grid size,
 * preview window, board timer, and persisted `challengeRating`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import { createStaircaseState, stepStaircase, type StaircaseState } from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'memory-card-flip';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type LanternSymbolId =
  | 'sun'
  | 'moon'
  | 'star'
  | 'blossom'
  | 'compass'
  | 'bell'
  | 'prism'
  | 'leaf'
  | 'crown'
  | 'anchor';

export interface LanternSymbolMeta {
  readonly id: LanternSymbolId;
  readonly label: string;
  readonly lightColor: string;
  readonly darkColor: string;
  readonly lightBg: string;
  readonly darkBg: string;
}

/**
 * 10 botanical/lantern emblems — each pairs a unique SVG silhouette with a
 * distinct jewel-gouache hue so pairs remain 100% colorblind-accessible.
 */
export const LANTERN_SYMBOLS: readonly LanternSymbolMeta[] = Object.freeze([
  {
    id: 'sun',
    label: 'Sun',
    lightColor: '#C2590A',
    darkColor: '#FBBF24',
    lightBg: '#FEF3C7',
    darkBg: 'rgba(120, 63, 12, 0.42)',
  },
  {
    id: 'moon',
    label: 'Moon',
    lightColor: '#3730A3',
    darkColor: '#A5B4FC',
    lightBg: '#E0E7FF',
    darkBg: 'rgba(49, 46, 129, 0.46)',
  },
  {
    id: 'star',
    label: 'Star',
    lightColor: '#C63D27',
    darkColor: '#FB7185',
    lightBg: '#FFE4E6',
    darkBg: 'rgba(136, 19, 55, 0.44)',
  },
  {
    id: 'blossom',
    label: 'Blossom',
    lightColor: '#BE185D',
    darkColor: '#F472B6',
    lightBg: '#FCE7F3',
    darkBg: 'rgba(131, 24, 67, 0.44)',
  },
  {
    id: 'compass',
    label: 'Compass',
    lightColor: '#0F766E',
    darkColor: '#2DD4BF',
    lightBg: '#CCFBF1',
    darkBg: 'rgba(17, 94, 89, 0.44)',
  },
  {
    id: 'bell',
    label: 'Bell',
    lightColor: '#9A3412',
    darkColor: '#FDBA74',
    lightBg: '#FFEDD5',
    darkBg: 'rgba(124, 45, 18, 0.44)',
  },
  {
    id: 'prism',
    label: 'Prism',
    lightColor: '#6D28D9',
    darkColor: '#C4B5FD',
    lightBg: '#EDE9FE',
    darkBg: 'rgba(76, 29, 149, 0.46)',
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
    id: 'crown',
    label: 'Crown',
    lightColor: '#86198F',
    darkColor: '#E879F9',
    lightBg: '#FAE8FF',
    darkBg: 'rgba(112, 26, 117, 0.44)',
  },
  {
    id: 'anchor',
    label: 'Anchor',
    lightColor: '#1D4ED8',
    darkColor: '#60A5FA',
    lightBg: '#DBEAFE',
    darkBg: 'rgba(30, 58, 138, 0.46)',
  },
]);

const SYMBOL_BY_ID: Readonly<Record<LanternSymbolId, LanternSymbolMeta>> = Object.freeze(
  LANTERN_SYMBOLS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<LanternSymbolId, LanternSymbolMeta>,
  ),
);

export function getLanternSymbolMeta(symbolId: LanternSymbolId): LanternSymbolMeta {
  return SYMBOL_BY_ID[symbolId];
}

export interface LanternCard {
  readonly index: number;
  readonly id: string;
  readonly symbolId: LanternSymbolId;
  readonly matched: boolean;
}

export interface LanternBoard {
  readonly index: number;
  readonly cols: number;
  readonly rows: number;
  readonly pairs: number;
  readonly previewMs: number;
  readonly timeLimitMs: number;
  readonly adaptiveLevel: number | null;
  readonly cards: readonly LanternCard[];
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly boards: number;
  readonly cols: number;
  readonly rows: number;
  readonly pairs: number;
  readonly previewMs: number;
  readonly timeLimitMs: number;
  readonly challengeRating: number;
}

export interface LanternAdaptiveLevelConfig {
  readonly level: number;
  readonly cols: number;
  readonly rows: number;
  readonly pairs: number;
  readonly previewMs: number;
  readonly timeLimitMs: number;
  readonly challengeRating: number;
}

/**
 * 6-tier 2-up / 1-down dynamic adaptive staircase for Lantern Pairs.
 * Steps grid dimensions (3×4 → 4×4 → 4×5), preview peek window, and board timer.
 */
export const LANTERN_ADAPTIVE_LEVELS: readonly LanternAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    cols: 3,
    rows: 4,
    pairs: 6,
    previewMs: 2600,
    timeLimitMs: 45000,
    challengeRating: 0.18,
  },
  {
    level: 1,
    cols: 3,
    rows: 4,
    pairs: 6,
    previewMs: 2000,
    timeLimitMs: 38000,
    challengeRating: 0.34,
  },
  {
    level: 2,
    cols: 4,
    rows: 4,
    pairs: 8,
    previewMs: 2200,
    timeLimitMs: 52000,
    challengeRating: 0.50,
  },
  {
    level: 3,
    cols: 4,
    rows: 4,
    pairs: 8,
    previewMs: 1650,
    timeLimitMs: 44000,
    challengeRating: 0.66,
  },
  {
    level: 4,
    cols: 4,
    rows: 5,
    pairs: 10,
    previewMs: 1900,
    timeLimitMs: 62000,
    challengeRating: 0.82,
  },
  {
    level: 5,
    cols: 4,
    rows: 5,
    pairs: 10,
    previewMs: 1300,
    timeLimitMs: 52000,
    challengeRating: 1.00,
  },
]);

export const LANTERN_ADAPTIVE_START_LEVEL = 2;

/**
 * Move efficiency threshold (`pairs / flips >= 0.55`) required alongside a
 * pre-timeout clear for a board to count as a "pass" in the adaptive staircase.
 * Here one "flip" (move) is one 2-card pair attempt, so a flawless clear has
 * `flips === pairs` (`efficiency === 1.0`).
 */
export const BOARD_PASS_EFFICIENCY_THRESHOLD = 0.55;

export const MISMATCH_REVEAL_MS = 550;
export const BOARD_COMPLETE_BEAT_MS = 900;

export function getLanternAdaptiveLevel(level: number): LanternAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(LANTERN_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return LANTERN_ADAPTIVE_LEVELS[clamped];
}

export function createLanternStaircase(startLevel = LANTERN_ADAPTIVE_START_LEVEL): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: LANTERN_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepLanternAdaptiveStaircase(
  staircase: StaircaseState,
  boardPassed: boolean,
): StaircaseState {
  return stepStaircase(staircase, boardPassed);
}

/**
 * A board passes the adaptive gate iff every pair is matched before timeout
 * with move efficiency `pairs / flips >= 0.55`.
 */
export function didBoardPassAdaptive(
  pairs: number,
  matchedPairs: number,
  flips: number,
  timedOut: boolean,
): boolean {
  if (timedOut || pairs <= 0 || matchedPairs < pairs || flips <= 0) {
    return false;
  }
  return pairs / flips >= BOARD_PASS_EFFICIENCY_THRESHOLD;
}

export function computeLanternAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getLanternAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) {
    return clamp01(settled);
  }
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getLanternAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        boards: 3,
        cols: 3,
        rows: 4,
        pairs: 6,
        previewMs: 2800,
        timeLimitMs: 48000,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        boards: 3,
        cols: 4,
        rows: 4,
        pairs: 8,
        previewMs: 2200,
        timeLimitMs: 52000,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        boards: 4,
        cols: 4,
        rows: 4,
        pairs: 8,
        previewMs: 1650,
        timeLimitMs: 44000,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        boards: 4,
        cols: 4,
        rows: 5,
        pairs: 10,
        previewMs: 1400,
        timeLimitMs: 56000,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getLanternAdaptiveLevel(LANTERN_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        boards: 4,
        cols: start.cols,
        rows: start.rows,
        pairs: start.pairs,
        previewMs: start.previewMs,
        timeLimitMs: start.timeLimitMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Deterministically generate one lantern pair board using `createRng`.
 * Guarantees `cards.length === cols * rows === 2 * pairs` with exact pairs.
 */
export function generateLanternBoard(options: {
  readonly seed: string;
  readonly boardIndex: number;
  readonly cols: number;
  readonly rows: number;
  readonly pairs: number;
  readonly previewMs: number;
  readonly timeLimitMs: number;
  readonly streamTag: string;
  readonly adaptiveLevel?: number | null;
}): LanternBoard {
  const {
    seed,
    boardIndex,
    cols,
    rows,
    pairs,
    previewMs,
    timeLimitMs,
    streamTag,
    adaptiveLevel = null,
  } = options;
  if (pairs * 2 !== cols * rows) {
    throw new RangeError(
      `Invalid lantern board dimensions: 2 * pairs (${pairs * 2}) !== cols * rows (${cols * rows})`,
    );
  }
  if (pairs > LANTERN_SYMBOLS.length) {
    throw new RangeError(
      `Requested ${pairs} pairs, but only ${LANTERN_SYMBOLS.length} symbols exist`,
    );
  }

  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${streamTag}::${seed}::b${boardIndex}`);
  const chosenSymbols = rng
    .shuffle(LANTERN_SYMBOLS)
    .slice(0, pairs)
    .map((s) => s.id);
  const deck = rng.shuffle([...chosenSymbols, ...chosenSymbols]);

  const cards: LanternCard[] = deck.map((symbolId, index) => ({
    index,
    id: `c-${index}`,
    symbolId,
    matched: false,
  }));

  return {
    index: boardIndex,
    cols,
    rows,
    pairs,
    previewMs,
    timeLimitMs,
    adaptiveLevel,
    cards,
  };
}

/** Generate a single deterministic adaptive board at the live staircase tier. */
export function generateAdaptiveLanternBoard(
  seed: string,
  boardIndex: number,
  adaptiveLevel: number,
): LanternBoard {
  const stepCfg = getLanternAdaptiveLevel(adaptiveLevel);
  return generateLanternBoard({
    seed,
    boardIndex,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    pairs: stepCfg.pairs,
    previewMs: stepCfg.previewMs,
    timeLimitMs: stepCfg.timeLimitMs,
    streamTag: `adaptive-lvl${stepCfg.level}`,
    adaptiveLevel: stepCfg.level,
  });
}

/** Generate a full deterministic non-adaptive session of Lantern Pairs boards. */
export function generateLanternSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly boards: readonly LanternBoard[] } {
  const config = difficultyConfigFor(level);
  const boards: LanternBoard[] = [];
  for (let i = 0; i < config.boards; i += 1) {
    boards.push(
      generateLanternBoard({
        seed,
        boardIndex: i,
        cols: config.cols,
        rows: config.rows,
        pairs: config.pairs,
        previewMs: config.previewMs,
        timeLimitMs: config.timeLimitMs,
        streamTag: level,
        adaptiveLevel: null,
      }),
    );
  }
  return { config, boards };
}

export type LanternPairsPhase =
  | 'intro'
  | 'preview'
  | 'playing'
  | 'mismatch'
  | 'board-complete'
  | 'results';

export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface MatchFeedback {
  readonly kind: 'match' | 'mismatch';
  readonly points: number;
  readonly combo: number;
}

export interface BoardOutcome {
  readonly boardIndex: number;
  readonly cleared: boolean;
  readonly timedOut: boolean;
  readonly pairsMatched: number;
  readonly totalPairs: number;
  readonly flips: number;
  readonly efficiency: number;
  readonly bonusPoints: number;
  readonly passedAdaptive: boolean;
}

export interface LanternSessionStats {
  readonly score: number;
  readonly boardsPlayed: number;
  readonly boardsCleared: number;
  readonly totalPairs: number;
  readonly totalMatchedPairs: number;
  readonly totalFlips: number;
  readonly totalMismatches: number;
  readonly combo: number;
  readonly bestCombo: number;
  readonly boardEfficiencies: readonly number[];
  readonly boardClearTimesMs: readonly number[];
}

export interface LanternPairsState {
  readonly phase: LanternPairsPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly boards: readonly LanternBoard[];
  readonly boardIndex: number;
  readonly cards: readonly LanternCard[];
  readonly revealedIndices: readonly number[];
  readonly previewDeadlineMs: number;
  readonly previewRemainingMs: number;
  readonly boardStartedAtMs: number;
  readonly boardDeadlineMs: number;
  readonly boardRemainingMs: number;
  readonly boardFlips: number;
  readonly boardMatches: number;
  readonly boardMismatches: number;
  readonly lastMatchFeedback: MatchFeedback | null;
  readonly lastBoardOutcome: BoardOutcome | null;
  readonly stats: LanternSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type LanternPairsAction =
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
  | { readonly type: 'tick-preview'; readonly nowMs: number }
  | { readonly type: 'end-preview'; readonly nowMs: number }
  | { readonly type: 'tick-play'; readonly nowMs: number }
  | { readonly type: 'flip-card'; readonly cardIndex: number; readonly nowMs: number }
  | { readonly type: 'resolve-mismatch'; readonly nowMs: number }
  | { readonly type: 'board-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-board'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): LanternSessionStats {
  return {
    score: 0,
    boardsPlayed: 0,
    boardsCleared: 0,
    totalPairs: 0,
    totalMatchedPairs: 0,
    totalFlips: 0,
    totalMismatches: 0,
    combo: 0,
    bestCombo: 0,
    boardEfficiencies: [],
    boardClearTimesMs: [],
  };
}

export function computeMatchPoints(nextCombo: number): number {
  const base = 100;
  const comboBonus = Math.min(Math.max(0, nextCombo - 1), 6) * 25;
  return base + comboBonus;
}

export function computeBoardClearBonus(
  remainingMs: number,
  timeLimitMs: number,
  efficiency: number,
): number {
  const timeRatio = clamp01(remainingMs / Math.max(1, timeLimitMs));
  const speedBonus = Math.round(timeRatio * 150);
  const efficiencyBonus = Math.round(clamp01(efficiency) * 120);
  return speedBonus + efficiencyBonus;
}

export interface LanternSessionSummary {
  readonly pairCompletionRate: number;
  readonly moveEfficiency: number;
  readonly boardClearRate: number;
  readonly meanClearTimeMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: LanternSessionStats,
  forcedNormalized: number | null = null,
): LanternSessionSummary {
  const pairCompletionRate =
    stats.totalPairs > 0 ? clamp01(stats.totalMatchedPairs / stats.totalPairs) : 0;
  const moveEfficiency =
    stats.totalFlips > 0 ? clamp01(stats.totalMatchedPairs / stats.totalFlips) : 0;
  const boardClearRate =
    stats.boardsPlayed > 0 ? clamp01(stats.boardsCleared / stats.boardsPlayed) : 0;
  const meanClearTimeMs =
    stats.boardClearTimesMs.length > 0
      ? Math.round(
          stats.boardClearTimesMs.reduce((acc, ms) => acc + ms, 0) /
            stats.boardClearTimesMs.length,
        )
      : null;

  if (forcedNormalized !== null) {
    return {
      pairCompletionRate,
      moveEfficiency,
      boardClearRate,
      meanClearTimeMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const comboTarget = Math.min(8, Math.max(4, stats.totalPairs || 6));
  const comboScore = clamp01(stats.bestCombo / comboTarget);
  const normalizedResult = clamp01(
    pairCompletionRate * 0.45 +
      moveEfficiency * 0.35 +
      boardClearRate * 0.12 +
      comboScore * 0.08,
  );

  return {
    pairCompletionRate,
    moveEfficiency,
    boardClearRate,
    meanClearTimeMs,
    normalizedResult,
  };
}

export function createInitialLanternPairsState(): LanternPairsState {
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
    boards: [],
    boardIndex: 0,
    cards: [],
    revealedIndices: [],
    previewDeadlineMs: 0,
    previewRemainingMs: 0,
    boardStartedAtMs: 0,
    boardDeadlineMs: 0,
    boardRemainingMs: 0,
    boardFlips: 0,
    boardMatches: 0,
    boardMismatches: 0,
    lastMatchFeedback: null,
    lastBoardOutcome: null,
    stats: createEmptyStats(),
    staircase: createLanternStaircase(),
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
  const stepCfg = getLanternAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    pairs: stepCfg.pairs,
    previewMs: stepCfg.previewMs,
    timeLimitMs: stepCfg.timeLimitMs,
    challengeRating: computeLanternAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function lanternPairsReducer(
  state: LanternPairsState,
  action: LanternPairsAction,
): LanternPairsState {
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
      const staircase = createLanternStaircase(LANTERN_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let boards: readonly LanternBoard[];

      if (isAdaptive) {
        const startStep = getLanternAdaptiveLevel(LANTERN_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          cols: startStep.cols,
          rows: startStep.rows,
          pairs: startStep.pairs,
          previewMs: startStep.previewMs,
          timeLimitMs: startStep.timeLimitMs,
          challengeRating: startStep.challengeRating,
        };
        boards = [generateAdaptiveLanternBoard(action.seed, 0, LANTERN_ADAPTIVE_START_LEVEL)];
      } else {
        const generated = generateLanternSession(action.seed, state.difficulty);
        config = generated.config;
        boards = generated.boards;
      }

      const firstBoard = boards[0];
      return {
        ...state,
        phase: 'preview',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        boards,
        boardIndex: 0,
        cards: firstBoard.cards,
        revealedIndices: [],
        previewDeadlineMs: action.nowMs + firstBoard.previewMs,
        previewRemainingMs: firstBoard.previewMs,
        boardStartedAtMs: action.nowMs,
        boardDeadlineMs: action.nowMs + firstBoard.timeLimitMs,
        boardRemainingMs: firstBoard.timeLimitMs,
        boardFlips: 0,
        boardMatches: 0,
        boardMismatches: 0,
        lastMatchFeedback: null,
        lastBoardOutcome: null,
        stats: createEmptyStats(),
        staircase,
        adaptiveLevelsHistory: isAdaptive ? [LANTERN_ADAPTIVE_START_LEVEL] : [],
        forced: false,
        forcedNormalized: null,
        persistState: 'idle',
        persistedXp: 0,
        persistedCoins: 0,
        lastError: null,
      };
    }

    case 'tick-preview': {
      if (state.phase !== 'preview' || state.paused) return state;
      const remaining = Math.max(0, state.previewDeadlineMs - action.nowMs);
      if (remaining === state.previewRemainingMs) return state;
      return {
        ...state,
        previewRemainingMs: remaining,
      };
    }

    case 'end-preview': {
      if (state.phase !== 'preview' || state.paused) return state;
      const currentBoard = state.boards[state.boardIndex];
      if (!currentBoard) return state;
      return {
        ...state,
        phase: 'playing',
        previewRemainingMs: 0,
        boardStartedAtMs: action.nowMs,
        boardDeadlineMs: action.nowMs + currentBoard.timeLimitMs,
        boardRemainingMs: currentBoard.timeLimitMs,
        revealedIndices: [],
        lastMatchFeedback: null,
      };
    }

    case 'tick-play': {
      if (state.phase !== 'playing' || state.paused) return state;
      const remaining = Math.max(0, state.boardDeadlineMs - action.nowMs);
      if (remaining === state.boardRemainingMs) return state;
      return {
        ...state,
        boardRemainingMs: remaining,
      };
    }

    case 'flip-card': {
      if (state.phase !== 'playing' || state.paused) return state;
      const currentBoard = state.boards[state.boardIndex];
      if (!currentBoard) return state;
      if (action.nowMs >= state.boardDeadlineMs) return state;

      const { cardIndex } = action;
      if (cardIndex < 0 || cardIndex >= state.cards.length) return state;
      const targetCard = state.cards[cardIndex];
      if (!targetCard || targetCard.matched) return state;
      if (state.revealedIndices.includes(cardIndex)) return state;
      if (state.revealedIndices.length >= 2) return state;

      // First card of a pair attempt: reveal it immediately.
      if (state.revealedIndices.length === 0) {
        return {
          ...state,
          revealedIndices: [cardIndex],
          lastMatchFeedback: null,
        };
      }

      // Second card of a pair attempt: evaluate match vs mismatch.
      const firstIndex = state.revealedIndices[0];
      const firstCard = state.cards[firstIndex];
      if (!firstCard) return state;

      const nextBoardFlips = state.boardFlips + 1;
      const nextTotalFlips = state.stats.totalFlips + 1;

      if (firstCard.symbolId === targetCard.symbolId) {
        const nextCards = state.cards.map((card, idx) =>
          idx === firstIndex || idx === cardIndex ? { ...card, matched: true } : card,
        );
        const nextCombo = state.stats.combo + 1;
        const nextBestCombo = Math.max(state.stats.bestCombo, nextCombo);
        const matchPoints = computeMatchPoints(nextCombo);
        const nextBoardMatches = state.boardMatches + 1;
        const nextTotalMatchedPairs = state.stats.totalMatchedPairs + 1;

        // Board cleared when every pair on this board is matched.
        if (nextBoardMatches >= currentBoard.pairs) {
          const remainingMs = Math.max(0, state.boardDeadlineMs - action.nowMs);
          const clearTimeMs = Math.max(200, currentBoard.timeLimitMs - remainingMs);
          const efficiency = clamp01(currentBoard.pairs / nextBoardFlips);
          const bonusPoints = computeBoardClearBonus(
            remainingMs,
            currentBoard.timeLimitMs,
            efficiency,
          );
          const passedAdaptive = didBoardPassAdaptive(
            currentBoard.pairs,
            nextBoardMatches,
            nextBoardFlips,
            false,
          );
          const nextStaircase =
            state.difficulty === 'adaptive'
              ? stepLanternAdaptiveStaircase(state.staircase, passedAdaptive)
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
            phase: 'board-complete',
            config: nextConfig,
            staircase: nextStaircase,
            cards: nextCards,
            revealedIndices: [],
            boardRemainingMs: remainingMs,
            boardFlips: nextBoardFlips,
            boardMatches: nextBoardMatches,
            lastMatchFeedback: {
              kind: 'match',
              points: matchPoints,
              combo: nextCombo,
            },
            lastBoardOutcome: {
              boardIndex: state.boardIndex,
              cleared: true,
              timedOut: false,
              pairsMatched: nextBoardMatches,
              totalPairs: currentBoard.pairs,
              flips: nextBoardFlips,
              efficiency,
              bonusPoints,
              passedAdaptive,
            },
            stats: {
              ...state.stats,
              score: state.stats.score + matchPoints + bonusPoints,
              boardsPlayed: state.stats.boardsPlayed + 1,
              boardsCleared: state.stats.boardsCleared + 1,
              totalPairs: state.stats.totalPairs + currentBoard.pairs,
              totalMatchedPairs: nextTotalMatchedPairs,
              totalFlips: nextTotalFlips,
              combo: nextCombo,
              bestCombo: nextBestCombo,
              boardEfficiencies: [...state.stats.boardEfficiencies, efficiency],
              boardClearTimesMs: [...state.stats.boardClearTimesMs, clearTimeMs],
            },
          };
        }

        return {
          ...state,
          cards: nextCards,
          revealedIndices: [],
          boardFlips: nextBoardFlips,
          boardMatches: nextBoardMatches,
          lastMatchFeedback: {
            kind: 'match',
            points: matchPoints,
            combo: nextCombo,
          },
          stats: {
            ...state.stats,
            score: state.stats.score + matchPoints,
            totalMatchedPairs: nextTotalMatchedPairs,
            totalFlips: nextTotalFlips,
            combo: nextCombo,
            bestCombo: nextBestCombo,
          },
        };
      }

      // Mismatch: show both cards briefly (`MISMATCH_REVEAL_MS`) while freezing remaining timer.
      const frozenRemainingMs = Math.max(0, state.boardDeadlineMs - action.nowMs);
      return {
        ...state,
        phase: 'mismatch',
        revealedIndices: [firstIndex, cardIndex],
        boardRemainingMs: frozenRemainingMs,
        boardFlips: nextBoardFlips,
        boardMismatches: state.boardMismatches + 1,
        lastMatchFeedback: {
          kind: 'mismatch',
          points: 0,
          combo: 0,
        },
        stats: {
          ...state.stats,
          totalFlips: nextTotalFlips,
          totalMismatches: state.stats.totalMismatches + 1,
          combo: 0,
        },
      };
    }

    case 'resolve-mismatch': {
      if (state.phase !== 'mismatch' || state.paused) return state;
      return {
        ...state,
        phase: 'playing',
        revealedIndices: [],
        lastMatchFeedback: null,
        boardDeadlineMs: action.nowMs + state.boardRemainingMs,
      };
    }

    case 'board-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const currentBoard = state.boards[state.boardIndex];
      if (!currentBoard) return state;

      const efficiency =
        state.boardFlips > 0 ? clamp01(state.boardMatches / state.boardFlips) : 0;
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepLanternAdaptiveStaircase(state.staircase, false)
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
        phase: 'board-complete',
        config: nextConfig,
        staircase: nextStaircase,
        revealedIndices: [],
        boardRemainingMs: 0,
        lastMatchFeedback: null,
        lastBoardOutcome: {
          boardIndex: state.boardIndex,
          cleared: false,
          timedOut: true,
          pairsMatched: state.boardMatches,
          totalPairs: currentBoard.pairs,
          flips: state.boardFlips,
          efficiency,
          bonusPoints: 0,
          passedAdaptive: false,
        },
        stats: {
          ...state.stats,
          boardsPlayed: state.stats.boardsPlayed + 1,
          totalPairs: state.stats.totalPairs + currentBoard.pairs,
          combo: 0,
          boardEfficiencies: [...state.stats.boardEfficiencies, efficiency],
        },
      };
    }

    case 'advance-board': {
      if (state.phase !== 'board-complete' || state.paused) return state;
      const nextIndex = state.boardIndex + 1;
      if (nextIndex >= state.config.boards) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          revealedIndices: [],
          lastMatchFeedback: null,
          lastBoardOutcome: null,
        };
      }

      let nextBoards = state.boards;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.boards.length) {
        const nextAdaptiveBoard = generateAdaptiveLanternBoard(
          state.seed,
          nextIndex,
          state.staircase.level,
        );
        nextBoards = [...state.boards, nextAdaptiveBoard];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextBoard = nextBoards[nextIndex];
      if (!nextBoard) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          revealedIndices: [],
          lastMatchFeedback: null,
          lastBoardOutcome: null,
        };
      }

      return {
        ...state,
        phase: 'preview',
        boards: nextBoards,
        adaptiveLevelsHistory: nextHistory,
        boardIndex: nextIndex,
        cards: nextBoard.cards,
        revealedIndices: [],
        previewDeadlineMs: action.nowMs + nextBoard.previewMs,
        previewRemainingMs: nextBoard.previewMs,
        boardStartedAtMs: action.nowMs,
        boardDeadlineMs: action.nowMs + nextBoard.timeLimitMs,
        boardRemainingMs: nextBoard.timeLimitMs,
        boardFlips: 0,
        boardMatches: 0,
        boardMismatches: 0,
        lastMatchFeedback: null,
        lastBoardOutcome: null,
      };
    }

    case 'pause': {
      const inSession =
        state.phase === 'preview' ||
        state.phase === 'playing' ||
        state.phase === 'mismatch' ||
        state.phase === 'board-complete';
      if (!inSession || state.paused) return state;

      return {
        ...state,
        paused: true,
        previewRemainingMs:
          state.phase === 'preview'
            ? Math.max(0, state.previewDeadlineMs - action.nowMs)
            : state.previewRemainingMs,
        boardRemainingMs:
          state.phase === 'playing'
            ? Math.max(0, state.boardDeadlineMs - action.nowMs)
            : state.boardRemainingMs,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      if (state.phase === 'preview') {
        return {
          ...state,
          paused: false,
          previewDeadlineMs: action.nowMs + state.previewRemainingMs,
        };
      }
      if (state.phase === 'playing') {
        const currentBoard = state.boards[state.boardIndex];
        const elapsedBeforePause = currentBoard
          ? Math.max(0, currentBoard.timeLimitMs - state.boardRemainingMs)
          : 0;
        return {
          ...state,
          paused: false,
          boardStartedAtMs: action.nowMs - elapsedBeforePause,
          boardDeadlineMs: action.nowMs + state.boardRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const boardsCount = state.config.boards;
      const pairsPerBoard = state.config.pairs;
      const totalPairs = boardsCount * pairsPerBoard;
      const matchedPairs = isWin ? totalPairs : Math.max(1, Math.floor(totalPairs * 0.2));
      const flips = isWin ? totalPairs + 2 : totalPairs * 2;
      const syntheticStats: LanternSessionStats = {
        score: isWin ? totalPairs * 155 : matchedPairs * 100,
        boardsPlayed: boardsCount,
        boardsCleared: isWin ? boardsCount : 0,
        totalPairs,
        totalMatchedPairs: matchedPairs,
        totalFlips: flips,
        totalMismatches: Math.max(0, flips - matchedPairs),
        combo: isWin ? pairsPerBoard : 0,
        bestCombo: isWin ? pairsPerBoard : 1,
        boardEfficiencies: isWin ? [0.95, 0.92, 0.96] : [0.22],
        boardClearTimesMs: isWin ? [14200, 15100, 13800] : [],
      };
      const forcedAdaptiveLevel = isWin ? LANTERN_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStaircase(state.config, forcedAdaptiveLevel, [])
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createLanternStaircase(forcedAdaptiveLevel)
          : state.staircase;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        revealedIndices: [],
        lastMatchFeedback: null,
        lastBoardOutcome: null,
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
      return assertExhaustive(action, `${GAME_ID}:lanternPairsReducer`);
  }
}
