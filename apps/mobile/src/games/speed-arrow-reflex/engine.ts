/**
 * Current Compass (`speed-arrow-reflex`) — deterministic high-speed 4-choice
 * directional reflex engine with 90° Clockwise Golden Eddy twists.
 *
 * Uses the SDK's deterministic seeded RNG (`createRng`) and 3-up / 1-down
 * adaptive staircase (`createStaircaseState` / `stepStaircase`) over 7 discrete
 * speed & eddy-frequency tiers, manages pause-safe trial timing and reaction
 * telemetry, and computes bounded normalized performance scores in `[0, 1]`.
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

export const GAME_ID = 'speed-arrow-reflex';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const COMPASS_VIEWBOX_WIDTH = 300;
export const COMPASS_VIEWBOX_HEIGHT = 212;

export type Direction = 'up' | 'right' | 'down' | 'left';

export const DIRECTIONS: readonly Direction[] = ['up', 'right', 'down', 'left'] as const;

export interface CompassRound {
  readonly index: number;
  /** Visual heading of the coral compass arrow. */
  readonly arrowDirection: Direction;
  /**
   * When false (Calm Ring): tap `arrowDirection` directly.
   * When true (Golden Eddy Ring): tap `rotateClockwise90(arrowDirection)`.
   */
  readonly isEddy: boolean;
  readonly expectedDirection: Direction;
  readonly timeLimitMs: number;
  /** Subtle deterministic decorative wave phase for coral backdrop variety. */
  readonly wavePhase: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly eddyRate: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenDirection: Direction | null;
  readonly expectedDirection: Direction;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface CompassSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly directCorrect: number;
  readonly directTotal: number;
  readonly eddyCorrect: number;
  readonly eddyTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly directReactionTimesMs: readonly number[];
  readonly eddyReactionTimesMs: readonly number[];
}

export type CurrentCompassPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface CompassAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly eddyRate: number;
  readonly challengeRating: number;
}

export const COMPASS_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down dynamic adaptive staircase for Current Compass.
 * Tightens the response window and increases Golden Eddy 90° CW frequency.
 */
export const COMPASS_ADAPTIVE_LEVELS: readonly CompassAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, roundTimeMs: 2500, eddyRate: 0.0, challengeRating: 0.16 },
  { level: 1, roundTimeMs: 2150, eddyRate: 0.15, challengeRating: 0.30 },
  { level: 2, roundTimeMs: 1850, eddyRate: 0.28, challengeRating: 0.46 },
  { level: 3, roundTimeMs: 1620, eddyRate: 0.38, challengeRating: 0.62 },
  { level: 4, roundTimeMs: 1420, eddyRate: 0.48, challengeRating: 0.76 },
  { level: 5, roundTimeMs: 1260, eddyRate: 0.56, challengeRating: 0.88 },
  { level: 6, roundTimeMs: 1120, eddyRate: 0.65, challengeRating: 1.00 },
]);

export interface CurrentCompassState {
  readonly phase: CurrentCompassPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly CompassRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: CompassSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevel: number;
  readonly adaptiveCorrectRun: number;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type CurrentCompassAction =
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
  | { readonly type: 'answer'; readonly direction: Direction; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

/** Rotate a cardinal direction 90° clockwise (`up→right→down→left→up`). */
export function rotateClockwise90(dir: Direction): Direction {
  switch (dir) {
    case 'up':
      return 'right';
    case 'right':
      return 'down';
    case 'down':
      return 'left';
    case 'left':
      return 'up';
  }
}

/** Opposite cardinal direction (180° turn). */
export function oppositeDirection(dir: Direction): Direction {
  switch (dir) {
    case 'up':
      return 'down';
    case 'right':
      return 'left';
    case 'down':
      return 'up';
    case 'left':
      return 'right';
  }
}

/** Rotation in degrees for an SVG current arrow whose base artwork points UP (north). */
export function directionRotationDeg(dir: Direction): number {
  switch (dir) {
    case 'up':
      return 0;
    case 'right':
      return 90;
    case 'down':
      return 180;
    case 'left':
      return 270;
  }
}

export function directionLabel(dir: Direction): string {
  switch (dir) {
    case 'up':
      return 'Up';
    case 'right':
      return 'Right';
    case 'down':
      return 'Down';
    case 'left':
      return 'Left';
  }
}

export function expectedDirectionFor(arrowDirection: Direction, isEddy: boolean): Direction {
  return isEddy ? rotateClockwise90(arrowDirection) : arrowDirection;
}

export function createCompassStaircase(
  initialLevel = COMPASS_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '3-up-1-down',
    maxTier: COMPASS_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getCompassAdaptiveLevel(level: number): CompassAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(COMPASS_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return COMPASS_ADAPTIVE_LEVELS[clamped];
}

/** 3-up / 1-down staircase transition on each resolved adaptive round. */
export function stepCompassAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createCompassStaircase(currentLevel);
  const seeded: StaircaseState = {
    ...base,
    consecutivePasses: Math.max(0, Math.floor(currentCorrectRun)),
  };
  const next = stepStaircase(seeded, isCorrect);
  return {
    nextLevel: next.level,
    nextCorrectRun: next.consecutivePasses,
  };
}

export function computeCompassAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getCompassAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getCompassAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 * Round 0 is always calm (`isEddy: false`) and recent expected directions are
 * checked so the same expected direction never repeats 3+ times in a row.
 */
export function generateAdaptiveCompassRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly CompassRound[],
): CompassRound {
  const stepCfg = getCompassAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  // Round 0 is always calm so players lock into tempo cleanly.
  const isEddy = roundIndex > 0 && stepCfg.eddyRate > 0 && rng.next() < stepCfg.eddyRate;

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;
  const prevExpected = prev?.expectedDirection ?? null;
  const avoidPrevExpected =
    prevExpected !== null && prev2?.expectedDirection === prevExpected;

  let arrowDirection = rng.pick(DIRECTIONS);
  let expectedDirection = expectedDirectionFor(arrowDirection, isEddy);
  if (avoidPrevExpected && expectedDirection === prevExpected) {
    const alternatives = DIRECTIONS.filter(
      (d) => expectedDirectionFor(d, isEddy) !== prevExpected,
    );
    arrowDirection = rng.pick(alternatives);
    expectedDirection = expectedDirectionFor(arrowDirection, isEddy);
  }

  const wavePhase = rng.nextIntRange(0, 4);

  return {
    index: roundIndex,
    arrowDirection,
    isEddy,
    expectedDirection,
    timeLimitMs: stepCfg.roundTimeMs,
    wavePhase,
  };
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 18,
        roundTimeMs: 2450,
        eddyRate: 0.0,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 20,
        roundTimeMs: 1900,
        eddyRate: 0.26,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 24,
        roundTimeMs: 1500,
        eddyRate: 0.44,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 28,
        roundTimeMs: 1200,
        eddyRate: 0.60,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startStep = getCompassAdaptiveLevel(COMPASS_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 22,
        roundTimeMs: startStep.roundTimeMs,
        eddyRate: startStep.eddyRate,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session of
 * Current Compass rounds. Round 0 is always calm (`isEddy: false`) and the
 * expected direction never repeats 3+ times consecutively.
 */
export function generateCompassSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly CompassRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: CompassRound[] = [];

  let prevExpected: Direction | null = null;
  let sameExpectedStreak = 0;
  let eddyGenerated = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;

    // Round 0 is always calm so players establish rhythm before eddy turns appear.
    let isEddy = false;
    if (i > 0 && config.eddyRate > 0) {
      const mustEnsureEddy = eddyGenerated === 0 && i === config.rounds - 2;
      isEddy = mustEnsureEddy || rng.next() < config.eddyRate;
      if (isEddy) {
        eddyGenerated += 1;
      }
    }

    let arrowDirection = rng.pick(DIRECTIONS);
    let expectedDirection = expectedDirectionFor(arrowDirection, isEddy);
    if (expectedDirection === prevExpected && sameExpectedStreak >= 2) {
      const alternatives = DIRECTIONS.filter(
        (d) => expectedDirectionFor(d, isEddy) !== prevExpected,
      );
      arrowDirection = rng.pick(alternatives);
      expectedDirection = expectedDirectionFor(arrowDirection, isEddy);
    }

    if (expectedDirection === prevExpected) {
      sameExpectedStreak += 1;
    } else {
      prevExpected = expectedDirection;
      sameExpectedStreak = 1;
    }

    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(1050, Math.round(config.roundTimeMs * paceScale));
    const wavePhase = rng.nextIntRange(0, 4);

    rounds.push({
      index: i,
      arrowDirection,
      isEddy,
      expectedDirection,
      timeLimitMs,
      wavePhase,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): CompassSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    directCorrect: 0,
    directTotal: 0,
    eddyCorrect: 0,
    eddyTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    directReactionTimesMs: [],
    eddyReactionTimesMs: [],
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
  round: CompassRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 75);
  const streakBonus = Math.min(nextStreak, 10) * 12;
  const eddyBonus = round.isEddy ? 35 : 0;
  return base + speedBonus + streakBonus + eddyBonus;
}

export interface CompassSessionSummary {
  readonly accuracy: number;
  readonly directAccuracy: number | null;
  readonly eddyAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly eddyCostMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: CompassSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): CompassSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const directAccuracy =
    stats.directTotal > 0 ? stats.directCorrect / stats.directTotal : null;
  const eddyAccuracy =
    stats.eddyTotal > 0 ? stats.eddyCorrect / stats.eddyTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const directMean = meanOf(stats.directReactionTimesMs);
  const eddyMean = meanOf(stats.eddyReactionTimesMs);
  const eddyCostMs =
    directMean !== null && eddyMean !== null ? eddyMean - directMean : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      directAccuracy,
      eddyAccuracy,
      meanReactionMs,
      eddyCostMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed efficiency compares mean RT against a brisk 320ms floor up to the round window ceiling.
  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 320) / Math.max(500, config.roundTimeMs - 320));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(12, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.68 + speedScore * 0.22 + streakScore * 0.1);

  return {
    accuracy,
    directAccuracy,
    eddyAccuracy,
    meanReactionMs,
    eddyCostMs,
    normalizedResult,
  };
}

export function createInitialCurrentCompassState(): CurrentCompassState {
  const difficulty: DifficultyLevel = 'normal';
  const staircase = createCompassStaircase(COMPASS_ADAPTIVE_START_LEVEL);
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
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase,
    adaptiveLevel: staircase.level,
    adaptiveCorrectRun: staircase.consecutivePasses,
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
  stats: CompassSessionStats,
  round: CompassRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): CompassSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const directReactionTimesMs =
    reactionMs !== null && !round.isEddy
      ? [...stats.directReactionTimesMs, reactionMs]
      : stats.directReactionTimesMs;
  const eddyReactionTimesMs =
    reactionMs !== null && round.isEddy
      ? [...stats.eddyReactionTimesMs, reactionMs]
      : stats.eddyReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    directCorrect: stats.directCorrect + (!round.isEddy && correct ? 1 : 0),
    directTotal: stats.directTotal + (!round.isEddy ? 1 : 0),
    eddyCorrect: stats.eddyCorrect + (round.isEddy && correct ? 1 : 0),
    eddyTotal: stats.eddyTotal + (round.isEddy ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    directReactionTimesMs,
    eddyReactionTimesMs,
  };
}

export function currentCompassReducer(
  state: CurrentCompassState,
  action: CurrentCompassAction,
): CurrentCompassState {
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
      const freshStaircase = createCompassStaircase(COMPASS_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly CompassRound[];

      if (isAdaptive) {
        const startStep = getCompassAdaptiveLevel(freshStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          eddyRate: startStep.eddyRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveCompassRound(action.seed, 0, freshStaircase.level, []),
        ];
      } else {
        const generated = generateCompassSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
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
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: freshStaircase,
        adaptiveLevel: freshStaircase.level,
        adaptiveCorrectRun: freshStaircase.consecutivePasses,
        adaptiveLevelsHistory: isAdaptive ? [freshStaircase.level] : [],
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

      const reactionMs = Math.max(60, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.direction === round.expectedDirection;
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
              const stepCfg = getCompassAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                eddyRate: stepCfg.eddyRate,
                challengeRating: computeCompassAdaptiveChallengeRating(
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
        adaptiveLevel: nextStaircase.level,
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          isCorrect,
          false,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenDirection: action.direction,
          expectedDirection: round.expectedDirection,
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
              const stepCfg = getCompassAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                eddyRate: stepCfg.eddyRate,
                challengeRating: computeCompassAdaptiveChallengeRating(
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
        adaptiveLevel: nextStaircase.level,
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenDirection: null,
          expectedDirection: round.expectedDirection,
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
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveCompassRound(
          state.seed,
          nextIndex,
          state.adaptiveLevel,
          state.rounds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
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
      const directTotal = Math.ceil(total * 0.65);
      const eddyTotal = total - directTotal;
      const directCorrect = isWin ? directTotal : Math.min(directTotal, correct);
      const eddyCorrect = isWin ? eddyTotal : Math.max(0, correct - directCorrect);

      const syntheticStats: CompassSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        directCorrect,
        directTotal,
        eddyCorrect,
        eddyTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [380, 420, 460] : [1150, 1290],
        directReactionTimesMs: isWin ? [380, 410] : [1120],
        eddyReactionTimesMs: isWin ? [460] : [1320],
      };

      const forcedAdaptiveLevel = isWin ? COMPASS_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createCompassStaircase(forcedAdaptiveLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getCompassAdaptiveLevel(forcedAdaptiveLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                eddyRate: stepCfg.eddyRate,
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
        adaptiveLevel:
          state.difficulty === 'adaptive' ? forcedAdaptiveLevel : state.adaptiveLevel,
        adaptiveCorrectRun: 0,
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
      return assertExhaustive(action, `${GAME_ID}:currentCompassReducer`);
  }
}
