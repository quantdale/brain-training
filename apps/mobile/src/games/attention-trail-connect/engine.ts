/**
 * Starlight Trail — deterministic Trail Making (Part A & Part B) attention engine.
 *
 * Places numbered (`1 → 2 → 3 …`) or alternating number-letter (`1 → A → 2 → B …`)
 * star nodes on a jittered 4×3 or 4×4 constellation grid using the SDK's seeded
 * RNG (`createRng`), guaranteeing zero overlap across phone through tablet sizes.
 * Adaptive mode runs a live 6-level 2-up / 1-down staircase via `@/sdk`.
 */
import {
  assertExhaustive,
  createRng,
  createStaircaseState,
  stepStaircase,
  type DifficultyLevel,
  type StaircaseState,
} from '@/sdk';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'attention-trail-connect';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

/** Logical SVG coordinate space for constellation lines & node centers. */
export const BOARD_COLS = 4;
export const BOARD_VIEWBOX_WIDTH = 320;
export const BOARD_HEIGHT_3_ROW = 234;
export const BOARD_HEIGHT_4_ROW = 288;
export const NODE_SIZE = 48;

export const NODE_TAP_POINTS = 25;
export const WRONG_TAP_PENALTY = 15;

export type TrailMode = 'numeric' | 'alternating';

export interface TrailNode {
  readonly id: string;
  /** Zero-based position in the expected tap sequence (`0 .. nodeCount - 1`). */
  readonly orderIndex: number;
  /** Visible node label (`'1'`, `'2'`, ... or `'1'`, `'A'`, `'2'`, `'B'`, ...). */
  readonly label: string;
  /** Grid column index (`0 .. BOARD_COLS - 1`). */
  readonly col: number;
  /** Grid row index (`0 .. rows - 1`). */
  readonly row: number;
  /** Center X coordinate in `[0, BOARD_VIEWBOX_WIDTH]`. */
  readonly x: number;
  /** Center Y coordinate in `[0, boardHeight]`. */
  readonly y: number;
}

export interface TrailRound {
  readonly index: number;
  readonly mode: TrailMode;
  readonly nodeCount: number;
  readonly cols: number;
  readonly rows: 3 | 4;
  readonly boardHeight: number;
  readonly timeLimitMs: number;
  readonly nodes: readonly TrailNode[];
}

export interface DifficultyRoundSpec {
  readonly mode: TrailMode;
  readonly nodeCount: number;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly minNodes: number;
  readonly maxNodes: number;
  readonly primaryMode: TrailMode | 'mixed';
  readonly roundTimeMs: number;
  readonly challengeRating: number;
  readonly roundPlan: readonly DifficultyRoundSpec[];
}

export interface TrailAdaptiveLevelConfig {
  readonly level: number;
  readonly nodeCount: number;
  readonly mode: TrailMode;
  readonly timeLimitMs: number;
  readonly challengeRating: number;
}

export const TRAIL_ADAPTIVE_START_LEVEL = 2;

/**
 * 6-level 2-up / 1-down adaptive staircase (levels 0..5).
 * A round passes when completed before timeout with `wrongTaps <= 1`.
 */
export const TRAIL_ADAPTIVE_LEVELS: readonly TrailAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    nodeCount: 6,
    mode: 'numeric',
    timeLimitMs: 16_000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    nodeCount: 8,
    mode: 'numeric',
    timeLimitMs: 18_000,
    challengeRating: 0.32,
  },
  {
    level: 2,
    nodeCount: 8,
    mode: 'alternating',
    timeLimitMs: 20_000,
    challengeRating: 0.48,
  },
  {
    level: 3,
    nodeCount: 10,
    mode: 'alternating',
    timeLimitMs: 22_000,
    challengeRating: 0.65,
  },
  {
    level: 4,
    nodeCount: 12,
    mode: 'alternating',
    timeLimitMs: 24_000,
    challengeRating: 0.82,
  },
  {
    level: 5,
    nodeCount: 14,
    mode: 'alternating',
    timeLimitMs: 25_000,
    challengeRating: 1.0,
  },
]);

export type RoundFeedbackKind = 'completed' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly pointsEarned: number;
  readonly wrongTaps: number;
  readonly elapsedMs: number;
  readonly nodesConnected: number;
  readonly totalNodes: number;
}

export interface TrailSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCompleted: number;
  readonly roundsTimedOut: number;
  readonly cleanRounds: number;
  readonly correctTaps: number;
  readonly wrongTaps: number;
  readonly stepTimesMs: readonly number[];
  readonly roundCompletionTimesMs: readonly number[];
  readonly numericCompletionTimesMs: readonly number[];
  readonly alternatingCompletionTimesMs: readonly number[];
}

export type StarlightTrailPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface StarlightTrailState {
  readonly phase: StarlightTrailPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly TrailRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastNodeTapMs: number;
  readonly nextOrderIndex: number;
  readonly roundWrongTaps: number;
  readonly wrongFlashNodeId: string | null;
  readonly wrongFlashSeq: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: TrailSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type StarlightTrailAction =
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
  | { readonly type: 'tap-node'; readonly nodeId: string; readonly nowMs: number }
  | { readonly type: 'clear-wrong-flash' }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

/** Build exact Trail Making labels (`1..N` or `1,A,2,B,...`). */
export function buildTrailLabels(mode: TrailMode, nodeCount: number): readonly string[] {
  const safeCount = Math.max(2, Math.min(16, Math.round(nodeCount)));
  const labels: string[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    if (mode === 'numeric') {
      labels.push(String(i + 1));
    } else if (i % 2 === 0) {
      labels.push(String(Math.floor(i / 2) + 1));
    } else {
      labels.push(String.fromCharCode(65 + Math.floor(i / 2)));
    }
  }
  return labels;
}

export function trailModeBadgeLabel(mode: TrailMode): string {
  return mode === 'numeric' ? '1 → 2 → 3' : '1 → A → 2 → B';
}

export function getTrailAdaptiveLevel(level: number): TrailAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(TRAIL_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return TRAIL_ADAPTIVE_LEVELS[clamped];
}

export function createTrailStaircase(startLevel = TRAIL_ADAPTIVE_START_LEVEL): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: TRAIL_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepTrailAdaptiveStaircase(
  staircase: StaircaseState,
  completedBeforeTimeout: boolean,
  roundWrongTaps: number,
): StaircaseState {
  const passed = completedBeforeTimeout && roundWrongTaps <= 1;
  return stepStaircase(staircase, passed);
}

export function computeTrailAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getTrailAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getTrailAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 4,
        minNodes: 6,
        maxNodes: 8,
        primaryMode: 'numeric',
        roundTimeMs: 17_000,
        challengeRating: challengeRatingForDifficulty('easy'),
        roundPlan: [
          { mode: 'numeric', nodeCount: 6, timeLimitMs: 16_000 },
          { mode: 'numeric', nodeCount: 6, timeLimitMs: 16_000 },
          { mode: 'numeric', nodeCount: 8, timeLimitMs: 18_000 },
          { mode: 'numeric', nodeCount: 8, timeLimitMs: 18_000 },
        ],
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 4,
        minNodes: 8,
        maxNodes: 10,
        primaryMode: 'mixed',
        roundTimeMs: 20_000,
        challengeRating: challengeRatingForDifficulty('normal'),
        roundPlan: [
          { mode: 'numeric', nodeCount: 8, timeLimitMs: 18_000 },
          { mode: 'alternating', nodeCount: 8, timeLimitMs: 20_000 },
          { mode: 'numeric', nodeCount: 10, timeLimitMs: 20_000 },
          { mode: 'alternating', nodeCount: 10, timeLimitMs: 22_000 },
        ],
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 5,
        minNodes: 10,
        maxNodes: 12,
        primaryMode: 'alternating',
        roundTimeMs: 23_000,
        challengeRating: challengeRatingForDifficulty('hard'),
        roundPlan: [
          { mode: 'alternating', nodeCount: 10, timeLimitMs: 22_000 },
          { mode: 'alternating', nodeCount: 10, timeLimitMs: 22_000 },
          { mode: 'alternating', nodeCount: 12, timeLimitMs: 24_000 },
          { mode: 'alternating', nodeCount: 12, timeLimitMs: 24_000 },
          { mode: 'alternating', nodeCount: 12, timeLimitMs: 23_000 },
        ],
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 5,
        minNodes: 12,
        maxNodes: 14,
        primaryMode: 'alternating',
        roundTimeMs: 24_500,
        challengeRating: challengeRatingForDifficulty('expert'),
        roundPlan: [
          { mode: 'alternating', nodeCount: 12, timeLimitMs: 23_000 },
          { mode: 'alternating', nodeCount: 12, timeLimitMs: 23_000 },
          { mode: 'alternating', nodeCount: 14, timeLimitMs: 25_000 },
          { mode: 'alternating', nodeCount: 14, timeLimitMs: 25_000 },
          { mode: 'alternating', nodeCount: 14, timeLimitMs: 24_000 },
        ],
      };
    case 'adaptive': {
      const start = getTrailAdaptiveLevel(TRAIL_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 5,
        minNodes: 6,
        maxNodes: 14,
        primaryMode: 'mixed',
        roundTimeMs: start.timeLimitMs,
        challengeRating: start.challengeRating,
        roundPlan: [],
      };
    }
  }
}

/**
 * Deterministic generator for one constellation round.
 *
 * Uses a 4×3 grid for `<= 12` nodes and a 4×4 grid for `13..16` nodes,
 * applying bounded cell jitter so every 48×48 dp node maintains at least
 * 12 dp of clearance from every neighbor and from the frame boundary.
 */
export function generateTrailRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly mode: TrailMode;
  readonly nodeCount: number;
  readonly timeLimitMs: number;
  readonly streamKey: string;
}): TrailRound {
  const { seed, roundIndex, mode, nodeCount, timeLimitMs, streamKey } = options;
  const rows: 3 | 4 = nodeCount > 12 ? 4 : 3;
  const cols = BOARD_COLS;
  const boardHeight = rows === 4 ? BOARD_HEIGHT_4_ROW : BOARD_HEIGHT_3_ROW;
  const cellW = BOARD_VIEWBOX_WIDTH / cols;
  const cellH = boardHeight / rows;
  const maxDx = 8;
  const maxDy = rows === 4 ? 6 : 8;

  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${streamKey}::${seed}::r${roundIndex}`);
  const totalSlots = cols * rows;
  const slotIndices = Array.from({ length: totalSlots }, (_, idx) => idx);
  const chosenSlots = rng.shuffle(slotIndices).slice(0, nodeCount);
  const labels = buildTrailLabels(mode, nodeCount);

  const nodes: TrailNode[] = labels.map((label, orderIndex) => {
    const slot = chosenSlots[orderIndex];
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const dx = rng.nextIntRange(-maxDx, maxDx + 1);
    const dy = rng.nextIntRange(-maxDy, maxDy + 1);
    const x = Math.round((col + 0.5) * cellW + dx);
    const y = Math.round((row + 0.5) * cellH + dy);
    return {
      id: `n-${roundIndex}-${orderIndex}`,
      orderIndex,
      label,
      col,
      row,
      x,
      y,
    };
  });

  return {
    index: roundIndex,
    mode,
    nodeCount: labels.length,
    cols,
    rows,
    boardHeight,
    timeLimitMs,
    nodes,
  };
}

/** Generate a single deterministic adaptive round at the live staircase level. */
export function generateAdaptiveTrailRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): TrailRound {
  const stepCfg = getTrailAdaptiveLevel(adaptiveLevel);
  return generateTrailRound({
    seed,
    roundIndex,
    mode: stepCfg.mode,
    nodeCount: stepCfg.nodeCount,
    timeLimitMs: stepCfg.timeLimitMs,
    streamKey: `adaptive-lvl${stepCfg.level}`,
  });
}

/** Generate a deterministic full session for a fixed difficulty profile. */
export function generateTrailSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly TrailRound[] } {
  const config = difficultyConfigFor(level);
  if (level === 'adaptive') {
    const rounds = Array.from({ length: config.rounds }, (_, idx) =>
      generateAdaptiveTrailRound(seed, idx, TRAIL_ADAPTIVE_START_LEVEL),
    );
    return { config, rounds };
  }

  const rounds = config.roundPlan.map((spec, idx) =>
    generateTrailRound({
      seed,
      roundIndex: idx,
      mode: spec.mode,
      nodeCount: spec.nodeCount,
      timeLimitMs: spec.timeLimitMs,
      streamKey: level,
    }),
  );
  return { config, rounds };
}

export function createEmptyStats(): TrailSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCompleted: 0,
    roundsTimedOut: 0,
    cleanRounds: 0,
    correctTaps: 0,
    wrongTaps: 0,
    stepTimesMs: [],
    roundCompletionTimesMs: [],
    numericCompletionTimesMs: [],
    alternatingCompletionTimesMs: [],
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

export function computeRoundCompletionBonus(
  round: TrailRound,
  elapsedMs: number,
  roundWrongTaps: number,
): number {
  const remainingRatio = clamp01(1 - elapsedMs / Math.max(1, round.timeLimitMs));
  const baseBonus = 120;
  const speedBonus = Math.round(remainingRatio * 140);
  const cleanBonus = roundWrongTaps === 0 ? 60 : roundWrongTaps === 1 ? 25 : 0;
  const modeBonus = round.mode === 'alternating' ? 40 : 0;
  return baseBonus + speedBonus + cleanBonus + modeBonus;
}

export interface TrailSessionSummary {
  readonly completionRate: number;
  readonly tapAccuracy: number;
  readonly meanRoundMs: number | null;
  readonly meanStepMs: number | null;
  readonly meanNumericRoundMs: number | null;
  readonly meanAlternatingRoundMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: TrailSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): TrailSessionSummary {
  const completionRate =
    stats.roundsPlayed > 0 ? stats.roundsCompleted / stats.roundsPlayed : 0;
  const totalTaps = stats.correctTaps + stats.wrongTaps;
  const tapAccuracy = totalTaps > 0 ? stats.correctTaps / totalTaps : 0;
  const meanRoundMs = meanOf(stats.roundCompletionTimesMs);
  const meanStepMs = meanOf(stats.stepTimesMs);
  const meanNumericRoundMs = meanOf(stats.numericCompletionTimesMs);
  const meanAlternatingRoundMs = meanOf(stats.alternatingCompletionTimesMs);

  if (forcedNormalized !== null) {
    return {
      completionRate,
      tapAccuracy,
      meanRoundMs,
      meanStepMs,
      meanNumericRoundMs,
      meanAlternatingRoundMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed efficiency rewards finishing trails well within the round time budget.
  const idealRoundMs = Math.max(2_400, config.roundTimeMs * 0.28);
  const speedScore =
    meanRoundMs === null
      ? 0
      : clamp01(1 - (meanRoundMs - idealRoundMs) / Math.max(4_000, config.roundTimeMs - idealRoundMs));

  const normalizedResult = clamp01(
    completionRate * 0.55 + tapAccuracy * 0.25 + speedScore * 0.2,
  );

  return {
    completionRate,
    tapAccuracy,
    meanRoundMs,
    meanStepMs,
    meanNumericRoundMs,
    meanAlternatingRoundMs,
    normalizedResult,
  };
}

export function createInitialStarlightTrailState(): StarlightTrailState {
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
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastNodeTapMs: 0,
    nextOrderIndex: 0,
    roundWrongTaps: 0,
    wrongFlashNodeId: null,
    wrongFlashSeq: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createTrailStaircase(TRAIL_ADAPTIVE_START_LEVEL),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function withAdaptiveStepConfig(
  config: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getTrailAdaptiveLevel(nextStaircase.level);
  return {
    ...config,
    roundTimeMs: stepCfg.timeLimitMs,
    challengeRating: computeTrailAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function starlightTrailReducer(
  state: StarlightTrailState,
  action: StarlightTrailAction,
): StarlightTrailState {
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
      const initialStaircase = createTrailStaircase(TRAIL_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly TrailRound[];

      if (isAdaptive) {
        const startStep = getTrailAdaptiveLevel(initialStaircase.level);
        config = {
          ...difficultyConfigFor('adaptive'),
          roundTimeMs: startStep.timeLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveTrailRound(action.seed, 0, initialStaircase.level)];
      } else {
        const generated = generateTrailSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstLimit = rounds[0]?.timeLimitMs ?? config.roundTimeMs;
      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastNodeTapMs: action.nowMs,
        nextOrderIndex: 0,
        roundWrongTaps: 0,
        wrongFlashNodeId: null,
        wrongFlashSeq: 0,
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

    case 'clear-wrong-flash':
      if (state.wrongFlashNodeId === null) return state;
      return {
        ...state,
        wrongFlashNodeId: null,
      };

    case 'tap-node': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const node = round.nodes.find((n) => n.id === action.nodeId);
      if (!node) return state;

      // Ignore taps on already-connected stars so accidental double-taps never penalize.
      if (node.orderIndex < state.nextOrderIndex) return state;

      const remainingMs = Math.max(0, state.roundDeadlineMs - action.nowMs);

      if (node.orderIndex !== state.nextOrderIndex) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          roundWrongTaps: state.roundWrongTaps + 1,
          wrongFlashNodeId: node.id,
          wrongFlashSeq: state.wrongFlashSeq + 1,
          stats: {
            ...state.stats,
            score: Math.max(0, state.stats.score - WRONG_TAP_PENALTY),
            wrongTaps: state.stats.wrongTaps + 1,
          },
        };
      }

      const nextOrderIndex = state.nextOrderIndex + 1;
      const stepMs = Math.max(80, Math.round(action.nowMs - state.lastNodeTapMs));
      const nextStepTimes = [...state.stats.stepTimesMs, stepMs];
      const isRoundComplete = nextOrderIndex >= round.nodes.length;

      if (!isRoundComplete) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          lastNodeTapMs: action.nowMs,
          nextOrderIndex,
          wrongFlashNodeId: null,
          stats: {
            ...state.stats,
            score: state.stats.score + NODE_TAP_POINTS,
            correctTaps: state.stats.correctTaps + 1,
            stepTimesMs: nextStepTimes,
          },
        };
      }

      const elapsedMs = Math.max(200, Math.round(action.nowMs - state.roundStartedAtMs));
      const bonus = computeRoundCompletionBonus(round, elapsedMs, state.roundWrongTaps);
      const roundPoints = NODE_TAP_POINTS + bonus;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepTrailAdaptiveStaircase(state.staircase, true, state.roundWrongTaps)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? withAdaptiveStepConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: remainingMs,
        lastNodeTapMs: action.nowMs,
        nextOrderIndex,
        wrongFlashNodeId: null,
        stats: {
          ...state.stats,
          score: state.stats.score + roundPoints,
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsCompleted: state.stats.roundsCompleted + 1,
          cleanRounds: state.stats.cleanRounds + (state.roundWrongTaps === 0 ? 1 : 0),
          correctTaps: state.stats.correctTaps + 1,
          stepTimesMs: nextStepTimes,
          roundCompletionTimesMs: [...state.stats.roundCompletionTimesMs, elapsedMs],
          numericCompletionTimesMs:
            round.mode === 'numeric'
              ? [...state.stats.numericCompletionTimesMs, elapsedMs]
              : state.stats.numericCompletionTimesMs,
          alternatingCompletionTimesMs:
            round.mode === 'alternating'
              ? [...state.stats.alternatingCompletionTimesMs, elapsedMs]
              : state.stats.alternatingCompletionTimesMs,
        },
        lastFeedback: {
          kind: 'completed',
          pointsEarned: roundPoints,
          wrongTaps: state.roundWrongTaps,
          elapsedMs,
          nodesConnected: round.nodes.length,
          totalNodes: round.nodes.length,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepTrailAdaptiveStaircase(state.staircase, false, state.roundWrongTaps)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? withAdaptiveStepConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        wrongFlashNodeId: null,
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsTimedOut: state.stats.roundsTimedOut + 1,
        },
        lastFeedback: {
          kind: 'timeout',
          pointsEarned: 0,
          wrongTaps: state.roundWrongTaps,
          elapsedMs: round.timeLimitMs,
          nodesConnected: state.nextOrderIndex,
          totalNodes: round.nodes.length,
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
          lastFeedback: null,
          wrongFlashNodeId: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      let nextConfig = state.config;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveTrailRound(
          state.seed,
          nextIndex,
          state.staircase.level,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
        nextConfig = withAdaptiveStepConfig(state.config, state.staircase, nextHistory);
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
          wrongFlashNodeId: null,
        };
      }

      return {
        ...state,
        phase: 'playing',
        config: nextConfig,
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.timeLimitMs,
        roundRemainingMs: nextRound.timeLimitMs,
        lastNodeTapMs: action.nowMs,
        nextOrderIndex: 0,
        roundWrongTaps: 0,
        wrongFlashNodeId: null,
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
          lastNodeTapMs: action.nowMs,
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
      const completed = isWin ? total : Math.max(0, Math.floor(total * 0.2));
      const syntheticStats: TrailSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 480 : 120,
        roundsPlayed: total,
        roundsCompleted: completed,
        roundsTimedOut: total - completed,
        cleanRounds: isWin ? total : 0,
        correctTaps: isWin ? total * 10 : 6,
        wrongTaps: isWin ? 0 : 9,
        stepTimesMs: isWin ? [540, 610, 580] : [1_600, 1_850],
        roundCompletionTimesMs: isWin ? [6_400, 6_800, 7_100] : [18_200],
        numericCompletionTimesMs: isWin ? [5_600] : [16_000],
        alternatingCompletionTimesMs: isWin ? [6_900] : [19_400],
      };
      const forcedLevel = isWin ? TRAIL_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createTrailStaircase(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: getTrailAdaptiveLevel(forcedLevel).timeLimitMs,
              challengeRating: getTrailAdaptiveLevel(forcedLevel).challengeRating,
            }
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: state.difficulty === 'adaptive' ? forcedStaircase : state.staircase,
        lastFeedback: null,
        wrongFlashNodeId: null,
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
      return assertExhaustive(action, `${GAME_ID}:starlightTrailReducer`);
  }
}
