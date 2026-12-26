/**
 * Lantern Maze (`memory-path-trace`) — deterministic Hidden-Hazard Spatial Navigation Memory engine.
 *
 * Players memorize hidden crimson briar hazards across a stone garden courtyard
 * during a timed study phase, then step orthogonally from Start (bottom row) to
 * Shrine (top row) from memory. Every generated courtyard carves a guaranteed
 * safe path and verifies solvability with an explicit BFS (`hasSafePath`).
 *
 * Supports 5 difficulty profiles including a real 7-tier 2-up/1-down adaptive
 * staircase (`@/sdk/adaptive`) that dynamically adjusts grid dimensions (4×4 → 5×5),
 * briar density, study window, and persisted `challengeRating`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import { createStaircaseState, stepStaircase, type StaircaseState } from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'memory-path-trace';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export interface GridCoord {
  readonly row: number;
  readonly col: number;
}

export interface MazeRound {
  readonly index: number;
  readonly gridSize: number;
  /** `true` denotes a hidden briar hazard; `false` denotes a safe courtyard stone. */
  readonly grid: readonly (readonly boolean[])[];
  readonly hazardCount: number;
  readonly start: GridCoord;
  readonly goal: GridCoord;
  readonly studyMs: number;
  readonly maxMistakes: number;
  readonly shortestPathLength: number;
  readonly adaptiveLevel: number | null;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly gridSize: number;
  readonly hazardCount: number;
  readonly studyMs: number;
  readonly maxMistakes: number;
  readonly challengeRating: number;
}

export interface MazeAdaptiveLevelConfig {
  readonly level: number;
  readonly gridSize: number;
  readonly hazardCount: number;
  readonly studyMs: number;
  readonly challengeRating: number;
}

/**
 * 7-tier 2-up / 1-down dynamic adaptive staircase for Lantern Maze.
 * Steps grid dimensions (4×4 → 5×5), briar density (4 → 13), and study window.
 */
export const MAZE_ADAPTIVE_LEVELS: readonly MazeAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, gridSize: 4, hazardCount: 4, studyMs: 3600, challengeRating: 0.16 },
  { level: 1, gridSize: 4, hazardCount: 5, studyMs: 3200, challengeRating: 0.30 },
  { level: 2, gridSize: 4, hazardCount: 6, studyMs: 2800, challengeRating: 0.46 },
  { level: 3, gridSize: 5, hazardCount: 8, studyMs: 3200, challengeRating: 0.62 },
  { level: 4, gridSize: 5, hazardCount: 10, studyMs: 2900, challengeRating: 0.76 },
  { level: 5, gridSize: 5, hazardCount: 12, studyMs: 2600, challengeRating: 0.88 },
  { level: 6, gridSize: 5, hazardCount: 13, studyMs: 2300, challengeRating: 1.00 },
]);

export const MAZE_ADAPTIVE_START_LEVEL = 2;

/**
 * Reaching 2 briar mistakes ends the round (1 mistake is forgiven so the player
 * can recover from their previous safe stone).
 */
export const MAX_MISTAKES_PER_ROUND = 2;

/** Brief full-board reveal beat after clearing or failing a round. */
export const ROUND_FEEDBACK_MS = 1050;

const ORTHOGONAL_DELTAS: readonly (readonly [number, number])[] = Object.freeze([
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]);

export function coordKey(coord: GridCoord): string {
  return `${coord.row},${coord.col}`;
}

export function coordsEqual(a: GridCoord, b: GridCoord): boolean {
  return a.row === b.row && a.col === b.col;
}

export function isOrthogonallyAdjacent(a: GridCoord, b: GridCoord): boolean {
  return Math.abs(a.row - b.row) + Math.abs(a.col - b.col) === 1;
}

function isInBounds(grid: readonly (readonly boolean[])[], coord: GridCoord): boolean {
  return (
    coord.row >= 0 &&
    coord.row < grid.length &&
    coord.col >= 0 &&
    coord.col < (grid[coord.row]?.length ?? 0)
  );
}

/**
 * Breadth-first search returning the shortest orthogonal safe path from `start`
 * to `goal` (inclusive), or `null` if blocked or out of bounds.
 */
export function findShortestSafePath(
  grid: readonly (readonly boolean[])[],
  start: GridCoord,
  goal: GridCoord,
): readonly GridCoord[] | null {
  if (!isInBounds(grid, start) || !isInBounds(grid, goal)) {
    return null;
  }
  if (grid[start.row][start.col] || grid[goal.row][goal.col]) {
    return null;
  }
  if (coordsEqual(start, goal)) {
    return [start];
  }

  const queue: GridCoord[] = [start];
  const visited = new Set<string>([coordKey(start)]);
  const parent = new Map<string, GridCoord>();

  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;

    for (const [dr, dc] of ORTHOGONAL_DELTAS) {
      const next: GridCoord = { row: current.row + dr, col: current.col + dc };
      if (!isInBounds(grid, next) || grid[next.row][next.col]) {
        continue;
      }
      const key = coordKey(next);
      if (visited.has(key)) {
        continue;
      }
      visited.add(key);
      parent.set(key, current);

      if (coordsEqual(next, goal)) {
        const path: GridCoord[] = [goal];
        let cursor: GridCoord | undefined = current;
        while (cursor !== undefined) {
          path.push(cursor);
          cursor = parent.get(coordKey(cursor));
        }
        path.reverse();
        return path;
      }

      queue.push(next);
    }
  }

  return null;
}

/**
 * Explicit BFS reachability check verifying at least one orthogonal safe path
 * exists from `start` to `goal` without stepping on any briar hazard (`true`).
 */
export function hasSafePath(
  grid: readonly (readonly boolean[])[],
  start: GridCoord,
  goal: GridCoord,
): boolean {
  return findShortestSafePath(grid, start, goal) !== null;
}

export function getMazeAdaptiveLevel(level: number): MazeAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(MAZE_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return MAZE_ADAPTIVE_LEVELS[clamped];
}

export function createMazeStaircase(startLevel = MAZE_ADAPTIVE_START_LEVEL): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: MAZE_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepMazeAdaptiveStaircase(
  staircase: StaircaseState,
  roundPassed: boolean,
): StaircaseState {
  return stepStaircase(staircase, roundPassed);
}

export function computeMazeAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getMazeAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) {
    return clamp01(settled);
  }
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getMazeAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 5,
        gridSize: 4,
        hazardCount: 4,
        studyMs: 3600,
        maxMistakes: MAX_MISTAKES_PER_ROUND,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 5,
        gridSize: 4,
        hazardCount: 6,
        studyMs: 2800,
        maxMistakes: MAX_MISTAKES_PER_ROUND,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 6,
        gridSize: 5,
        hazardCount: 9,
        studyMs: 3000,
        maxMistakes: MAX_MISTAKES_PER_ROUND,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 6,
        gridSize: 5,
        hazardCount: 12,
        studyMs: 2500,
        maxMistakes: MAX_MISTAKES_PER_ROUND,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getMazeAdaptiveLevel(MAZE_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 6,
        gridSize: start.gridSize,
        hazardCount: start.hazardCount,
        studyMs: start.studyMs,
        maxMistakes: MAX_MISTAKES_PER_ROUND,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Carve a guaranteed self-avoiding orthogonal safe path from `start` (bottom row)
 * to `goal` (top row). Length is at most `2 * gridSize - 1` cells, always leaving
 * ample room for up to 6 hazards on 4×4 or 13 hazards on 5×5.
 */
function carveGuaranteedPath(
  rng: ReturnType<typeof createRng>,
  gridSize: number,
  start: GridCoord,
  goal: GridCoord,
): GridCoord[] {
  const path: GridCoord[] = [start];

  if (start.col === goal.col) {
    // Weave 1 column sideways and back so same-column layouts never collapse to a trivial line.
    const shift =
      start.col === 0
        ? 1
        : start.col === gridSize - 1
          ? -1
          : rng.next() < 0.5
            ? -1
            : 1;
    const pivotRow = rng.nextIntRange(1, gridSize - 1);
    const returnRow = rng.nextIntRange(0, pivotRow);

    let r = start.row;
    let c = start.col;
    while (r > pivotRow) {
      r -= 1;
      path.push({ row: r, col: c });
    }
    c += shift;
    path.push({ row: r, col: c });
    while (r > returnRow) {
      r -= 1;
      path.push({ row: r, col: c });
    }
    c -= shift;
    path.push({ row: r, col: c });
    while (r > goal.row) {
      r -= 1;
      path.push({ row: r, col: c });
    }
    return path;
  }

  const colStep = goal.col > start.col ? 1 : -1;
  const moves: ('up' | 'horiz')[] = [];
  for (let i = 0; i < gridSize - 1; i += 1) {
    moves.push('up');
  }
  for (let i = 0; i < Math.abs(goal.col - start.col); i += 1) {
    moves.push('horiz');
  }

  const shuffledMoves = rng.shuffle(moves);
  let r = start.row;
  let c = start.col;
  for (const move of shuffledMoves) {
    if (move === 'up') {
      r -= 1;
    } else {
      c += colStep;
    }
    path.push({ row: r, col: c });
  }

  return path;
}

/**
 * Deterministically generate one Lantern Maze round using `createRng`.
 * Guarantees a safe orthogonal path from `start` to `goal` both by construction
 * and via an explicit `hasSafePath` BFS check.
 */
export function generateMazeRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly gridSize: number;
  readonly hazardCount: number;
  readonly studyMs: number;
  readonly maxMistakes?: number;
  readonly streamTag: string;
  readonly adaptiveLevel?: number | null;
}): MazeRound {
  const {
    seed,
    roundIndex,
    gridSize,
    hazardCount,
    studyMs,
    maxMistakes = MAX_MISTAKES_PER_ROUND,
    streamTag,
    adaptiveLevel = null,
  } = options;

  if (gridSize < 3) {
    throw new RangeError(`Invalid Lantern Maze gridSize: ${gridSize} (must be >= 3)`);
  }

  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${streamTag}::${seed}::r${roundIndex}`);

  const start: GridCoord = { row: gridSize - 1, col: rng.nextInt(gridSize) };
  const goal: GridCoord = { row: 0, col: rng.nextInt(gridSize) };

  const safePath = carveGuaranteedPath(rng, gridSize, start, goal);
  const safePathKeys = new Set(safePath.map(coordKey));

  const nonPathCells: GridCoord[] = [];
  for (let r = 0; r < gridSize; r += 1) {
    for (let c = 0; c < gridSize; c += 1) {
      const coord: GridCoord = { row: r, col: c };
      if (!safePathKeys.has(coordKey(coord))) {
        nonPathCells.push(coord);
      }
    }
  }

  if (hazardCount < 0 || hazardCount > nonPathCells.length) {
    throw new RangeError(
      `Requested ${hazardCount} hazards on ${gridSize}×${gridSize} grid, but only ${nonPathCells.length} non-path cells exist`,
    );
  }

  const grid: boolean[][] = Array.from({ length: gridSize }, () =>
    Array.from({ length: gridSize }, () => false),
  );
  const chosenHazards = rng.shuffle(nonPathCells).slice(0, hazardCount);
  for (const h of chosenHazards) {
    grid[h.row][h.col] = true;
  }

  const shortestPath = findShortestSafePath(grid, start, goal);
  if (!hasSafePath(grid, start, goal) || shortestPath === null) {
    throw new Error(`Lantern Maze generator invariant failed: no safe path for round ${roundIndex}`);
  }

  return {
    index: roundIndex,
    gridSize,
    grid: Object.freeze(grid.map((row) => Object.freeze(row))),
    hazardCount,
    start,
    goal,
    studyMs,
    maxMistakes,
    shortestPathLength: Math.max(1, shortestPath.length - 1),
    adaptiveLevel,
  };
}

/** Generate a single deterministic adaptive round at the live staircase tier. */
export function generateAdaptiveMazeRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): MazeRound {
  const stepCfg = getMazeAdaptiveLevel(adaptiveLevel);
  return generateMazeRound({
    seed,
    roundIndex,
    gridSize: stepCfg.gridSize,
    hazardCount: stepCfg.hazardCount,
    studyMs: stepCfg.studyMs,
    maxMistakes: MAX_MISTAKES_PER_ROUND,
    streamTag: `adaptive-lvl${stepCfg.level}`,
    adaptiveLevel: stepCfg.level,
  });
}

/** Generate a full deterministic non-adaptive session of Lantern Maze rounds. */
export function generateMazeSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly MazeRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: MazeRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    rounds.push(
      generateMazeRound({
        seed,
        roundIndex: i,
        gridSize: config.gridSize,
        hazardCount: config.hazardCount,
        studyMs: config.studyMs,
        maxMistakes: config.maxMistakes,
        streamTag: level,
        adaptiveLevel: null,
      }),
    );
  }
  return { config, rounds };
}

export type LanternMazePhase = 'intro' | 'study' | 'navigate' | 'feedback' | 'results';

export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface StepFeedback {
  readonly kind: 'safe' | 'hazard';
  readonly coord: GridCoord;
  readonly seq: number;
}

export interface RoundOutcome {
  readonly roundIndex: number;
  readonly cleared: boolean;
  readonly mistakes: number;
  readonly steps: number;
  readonly shortestPathLength: number;
  readonly bonusPoints: number;
  readonly passedAdaptive: boolean;
}

export interface MazeSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCleared: number;
  readonly flawlessRounds: number;
  readonly totalSteps: number;
  readonly totalMistakes: number;
  readonly combo: number;
  readonly bestCombo: number;
  readonly roundStepEfficiencies: readonly number[];
  readonly roundClearTimesMs: readonly number[];
}

export interface LanternMazeState {
  readonly phase: LanternMazePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly MazeRound[];
  readonly roundIndex: number;
  readonly currentPos: GridCoord;
  readonly trail: readonly GridCoord[];
  readonly revealedHazards: readonly GridCoord[];
  readonly studyDeadlineMs: number;
  readonly studyRemainingMs: number;
  readonly navigateStartedAtMs: number;
  readonly navigateElapsedBeforePauseMs: number;
  readonly roundMistakes: number;
  readonly roundSteps: number;
  readonly stepSeq: number;
  readonly lastStepFeedback: StepFeedback | null;
  readonly lastRoundOutcome: RoundOutcome | null;
  readonly stats: MazeSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type LanternMazeAction =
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
  | { readonly type: 'step-tile'; readonly row: number; readonly col: number; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): MazeSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCleared: 0,
    flawlessRounds: 0,
    totalSteps: 0,
    totalMistakes: 0,
    combo: 0,
    bestCombo: 0,
    roundStepEfficiencies: [],
    roundClearTimesMs: [],
  };
}

export function computeRoundClearBonus(
  hazardCount: number,
  mistakes: number,
  steps: number,
  shortestPathLength: number,
  combo: number,
): number {
  const base = 140 + hazardCount * 12;
  const flawlessBonus = mistakes === 0 ? 75 : 0;
  const comboBonus = mistakes === 0 ? Math.min(Math.max(0, combo - 1), 5) * 25 : 0;
  const optimalBonus = steps <= shortestPathLength ? 40 : 0;
  return base + flawlessBonus + comboBonus + optimalBonus;
}

export interface MazeSessionSummary {
  readonly roundClearRate: number;
  readonly flawlessRate: number;
  readonly meanStepEfficiency: number;
  readonly meanClearTimeMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: MazeSessionStats,
  forcedNormalized: number | null = null,
): MazeSessionSummary {
  const roundClearRate =
    stats.roundsPlayed > 0 ? clamp01(stats.roundsCleared / stats.roundsPlayed) : 0;
  const flawlessRate =
    stats.roundsPlayed > 0 ? clamp01(stats.flawlessRounds / stats.roundsPlayed) : 0;
  const meanStepEfficiency =
    stats.roundStepEfficiencies.length > 0
      ? clamp01(
          stats.roundStepEfficiencies.reduce((acc, v) => acc + v, 0) /
            stats.roundStepEfficiencies.length,
        )
      : 0;
  const meanClearTimeMs =
    stats.roundClearTimesMs.length > 0
      ? Math.round(
          stats.roundClearTimesMs.reduce((acc, ms) => acc + ms, 0) /
            stats.roundClearTimesMs.length,
        )
      : null;

  if (forcedNormalized !== null) {
    return {
      roundClearRate,
      flawlessRate,
      meanStepEfficiency,
      meanClearTimeMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const mistakeBudget = Math.max(1, stats.roundsPlayed * MAX_MISTAKES_PER_ROUND);
  const mistakeFreeScore =
    stats.roundsPlayed > 0 ? clamp01(1 - stats.totalMistakes / mistakeBudget) : 0;

  const normalizedResult = clamp01(
    roundClearRate * 0.50 +
      flawlessRate * 0.25 +
      meanStepEfficiency * 0.15 +
      mistakeFreeScore * 0.10,
  );

  return {
    roundClearRate,
    flawlessRate,
    meanStepEfficiency,
    meanClearTimeMs,
    normalizedResult,
  };
}

export function createInitialLanternMazeState(): LanternMazeState {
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
    currentPos: { row: 0, col: 0 },
    trail: [],
    revealedHazards: [],
    studyDeadlineMs: 0,
    studyRemainingMs: 0,
    navigateStartedAtMs: 0,
    navigateElapsedBeforePauseMs: 0,
    roundMistakes: 0,
    roundSteps: 0,
    stepSeq: 0,
    lastStepFeedback: null,
    lastRoundOutcome: null,
    stats: createEmptyStats(),
    staircase: createMazeStaircase(),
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
  const stepCfg = getMazeAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    gridSize: stepCfg.gridSize,
    hazardCount: stepCfg.hazardCount,
    studyMs: stepCfg.studyMs,
    challengeRating: computeMazeAdaptiveChallengeRating(nextLevel, levelsHistory),
  };
}

export function lanternMazeReducer(
  state: LanternMazeState,
  action: LanternMazeAction,
): LanternMazeState {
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
      const staircase = createMazeStaircase(MAZE_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly MazeRound[];

      if (isAdaptive) {
        const startStep = getMazeAdaptiveLevel(MAZE_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          gridSize: startStep.gridSize,
          hazardCount: startStep.hazardCount,
          studyMs: startStep.studyMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveMazeRound(action.seed, 0, MAZE_ADAPTIVE_START_LEVEL)];
      } else {
        const generated = generateMazeSession(action.seed, state.difficulty);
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
        currentPos: firstRound.start,
        trail: [firstRound.start],
        revealedHazards: [],
        studyDeadlineMs: action.nowMs + firstRound.studyMs,
        studyRemainingMs: firstRound.studyMs,
        navigateStartedAtMs: action.nowMs,
        navigateElapsedBeforePauseMs: 0,
        roundMistakes: 0,
        roundSteps: 0,
        stepSeq: 0,
        lastStepFeedback: null,
        lastRoundOutcome: null,
        stats: createEmptyStats(),
        staircase,
        adaptiveLevelsHistory: isAdaptive ? [MAZE_ADAPTIVE_START_LEVEL] : [],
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
        phase: 'navigate',
        studyRemainingMs: 0,
        navigateStartedAtMs: action.nowMs,
        navigateElapsedBeforePauseMs: 0,
        lastStepFeedback: null,
      };
    }

    case 'step-tile': {
      if (state.phase !== 'navigate' || state.paused) return state;
      const currentRound = state.rounds[state.roundIndex];
      if (!currentRound) return state;

      const target: GridCoord = { row: action.row, col: action.col };
      if (!isInBounds(currentRound.grid, target)) return state;
      if (!isOrthogonallyAdjacent(state.currentPos, target)) return state;

      // Ignore repeated taps on an already revealed briar tile.
      if (state.revealedHazards.some((h) => coordsEqual(h, target))) {
        return state;
      }

      const nextSeq = state.stepSeq + 1;
      const isHazard = currentRound.grid[target.row][target.col];

      if (isHazard) {
        const nextRevealed = [...state.revealedHazards, target];
        const nextMistakes = state.roundMistakes + 1;
        const nextTotalMistakes = state.stats.totalMistakes + 1;

        if (nextMistakes >= currentRound.maxMistakes) {
          const nextStaircase =
            state.difficulty === 'adaptive'
              ? stepMazeAdaptiveStaircase(state.staircase, false)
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
            revealedHazards: nextRevealed,
            roundMistakes: nextMistakes,
            stepSeq: nextSeq,
            lastStepFeedback: { kind: 'hazard', coord: target, seq: nextSeq },
            lastRoundOutcome: {
              roundIndex: state.roundIndex,
              cleared: false,
              mistakes: nextMistakes,
              steps: state.roundSteps,
              shortestPathLength: currentRound.shortestPathLength,
              bonusPoints: 0,
              passedAdaptive: false,
            },
            stats: {
              ...state.stats,
              roundsPlayed: state.stats.roundsPlayed + 1,
              totalMistakes: nextTotalMistakes,
              combo: 0,
            },
          };
        }

        // Forgiving 1st mistake: reveal briar, stay on previous safe tile.
        return {
          ...state,
          revealedHazards: nextRevealed,
          roundMistakes: nextMistakes,
          stepSeq: nextSeq,
          lastStepFeedback: { kind: 'hazard', coord: target, seq: nextSeq },
          stats: {
            ...state.stats,
            totalMistakes: nextTotalMistakes,
            combo: 0,
          },
        };
      }

      // Safe tile step!
      const alreadyVisited = state.trail.some((c) => coordsEqual(c, target));
      const nextTrail = alreadyVisited ? state.trail : [...state.trail, target];
      const nextSteps = state.roundSteps + 1;
      const stepPoints = alreadyVisited ? 0 : 15;

      if (coordsEqual(target, currentRound.goal)) {
        const passedAdaptive = state.roundMistakes === 0;
        const nextCombo = passedAdaptive ? state.stats.combo + 1 : 0;
        const nextBestCombo = Math.max(state.stats.bestCombo, nextCombo);
        const bonusPoints = computeRoundClearBonus(
          currentRound.hazardCount,
          state.roundMistakes,
          nextSteps,
          currentRound.shortestPathLength,
          nextCombo,
        );
        const clearTimeMs = Math.max(200, action.nowMs - state.navigateStartedAtMs);
        const stepEfficiency = clamp01(currentRound.shortestPathLength / Math.max(1, nextSteps));

        const nextStaircase =
          state.difficulty === 'adaptive'
            ? stepMazeAdaptiveStaircase(state.staircase, passedAdaptive)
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
          currentPos: target,
          trail: nextTrail,
          roundSteps: nextSteps,
          stepSeq: nextSeq,
          lastStepFeedback: { kind: 'safe', coord: target, seq: nextSeq },
          lastRoundOutcome: {
            roundIndex: state.roundIndex,
            cleared: true,
            mistakes: state.roundMistakes,
            steps: nextSteps,
            shortestPathLength: currentRound.shortestPathLength,
            bonusPoints,
            passedAdaptive,
          },
          stats: {
            ...state.stats,
            score: state.stats.score + stepPoints + bonusPoints,
            roundsPlayed: state.stats.roundsPlayed + 1,
            roundsCleared: state.stats.roundsCleared + 1,
            flawlessRounds: state.stats.flawlessRounds + (passedAdaptive ? 1 : 0),
            totalSteps: state.stats.totalSteps + 1,
            combo: nextCombo,
            bestCombo: nextBestCombo,
            roundStepEfficiencies: [...state.stats.roundStepEfficiencies, stepEfficiency],
            roundClearTimesMs: [...state.stats.roundClearTimesMs, clearTimeMs],
          },
        };
      }

      return {
        ...state,
        currentPos: target,
        trail: nextTrail,
        roundSteps: nextSteps,
        stepSeq: nextSeq,
        lastStepFeedback: { kind: 'safe', coord: target, seq: nextSeq },
        stats: {
          ...state.stats,
          score: state.stats.score + stepPoints,
          totalSteps: state.stats.totalSteps + 1,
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
          lastStepFeedback: null,
          lastRoundOutcome: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveMazeRound(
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
          lastStepFeedback: null,
          lastRoundOutcome: null,
        };
      }

      return {
        ...state,
        phase: 'study',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        currentPos: nextRound.start,
        trail: [nextRound.start],
        revealedHazards: [],
        studyDeadlineMs: action.nowMs + nextRound.studyMs,
        studyRemainingMs: nextRound.studyMs,
        navigateStartedAtMs: action.nowMs,
        navigateElapsedBeforePauseMs: 0,
        roundMistakes: 0,
        roundSteps: 0,
        lastStepFeedback: null,
        lastRoundOutcome: null,
      };
    }

    case 'pause': {
      const inSession =
        state.phase === 'study' || state.phase === 'navigate' || state.phase === 'feedback';
      if (!inSession || state.paused) return state;

      return {
        ...state,
        paused: true,
        studyRemainingMs:
          state.phase === 'study'
            ? Math.max(0, state.studyDeadlineMs - action.nowMs)
            : state.studyRemainingMs,
        navigateElapsedBeforePauseMs:
          state.phase === 'navigate'
            ? Math.max(0, action.nowMs - state.navigateStartedAtMs)
            : state.navigateElapsedBeforePauseMs,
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
      if (state.phase === 'navigate') {
        return {
          ...state,
          paused: false,
          navigateStartedAtMs: action.nowMs - state.navigateElapsedBeforePauseMs,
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
      const syntheticStats: MazeSessionStats = {
        score: isWin ? roundsCount * 340 : 60,
        roundsPlayed: roundsCount,
        roundsCleared: isWin ? roundsCount : 0,
        flawlessRounds: isWin ? roundsCount : 0,
        totalSteps: isWin ? roundsCount * 5 : roundsCount * 2,
        totalMistakes: isWin ? 0 : roundsCount * MAX_MISTAKES_PER_ROUND,
        combo: isWin ? roundsCount : 0,
        bestCombo: isWin ? roundsCount : 0,
        roundStepEfficiencies: isWin ? Array.from({ length: roundsCount }, () => 0.96) : [],
        roundClearTimesMs: isWin ? Array.from({ length: roundsCount }, () => 4800) : [],
      };
      const forcedAdaptiveLevel = isWin ? MAZE_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStaircase(state.config, forcedAdaptiveLevel, [])
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createMazeStaircase(forcedAdaptiveLevel)
          : state.staircase;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        lastStepFeedback: null,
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
      return assertExhaustive(action, `${GAME_ID}:lanternMazeReducer`);
  }
}
