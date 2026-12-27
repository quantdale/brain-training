/**
 * Bearing Drift (`spatial-compass-turn`) — deterministic Mental Compass-Heading
 * Rotation engine.
 *
 * Models the 8 compass bearings (`0..7` in 45° clockwise steps: N, NE, E, SE, S,
 * SW, W, NW) and chained clockwise/counterclockwise/flip turn sequences.
 * Guarantees non-zero net rotation on every round, avoids trivial back-to-back
 * cancellations, supports all 5 difficulty presets plus a 7-level 2-up/1-down
 * adaptive staircase (`@/sdk/adaptive`), and exposes a pure session reducer.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import {
  challengeRatingForDifficulty,
  clamp01,
} from '@/components/game-host/studio-persist';

export const GAME_ID = 'spatial-compass-turn';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type CompassHeading = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export type HeadingIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const COMPASS_HEADINGS: readonly CompassHeading[] = Object.freeze([
  'N',
  'NE',
  'E',
  'SE',
  'S',
  'SW',
  'W',
  'NW',
]);

export const CARDINAL_HEADINGS: readonly CompassHeading[] = Object.freeze([
  'N',
  'E',
  'S',
  'W',
]);

export const HEADING_INDICES: readonly HeadingIndex[] = Object.freeze([
  0, 1, 2, 3, 4, 5, 6, 7,
]);

const HEADING_FULL_NAMES: Readonly<Record<CompassHeading, string>> = Object.freeze({
  N: 'North',
  NE: 'Northeast',
  E: 'East',
  SE: 'Southeast',
  S: 'South',
  SW: 'Southwest',
  W: 'West',
  NW: 'Northwest',
});

export type TurnDirection = 'cw' | 'ccw' | 'flip';
export type TurnAngleDeg = 45 | 90 | 135 | 180;

export interface CompassTurn {
  readonly id: string;
  readonly direction: TurnDirection;
  readonly degrees: TurnAngleDeg;
  /** Signed 45° clockwise step delta (`+1` = 45° CW, `-2` = 90° CCW, `+4` = 180° Flip). */
  readonly steps: number;
  readonly label: string;
  readonly accessibilityLabel: string;
}

export const TURN_45_CW: CompassTurn = Object.freeze({
  id: '45-cw',
  direction: 'cw',
  degrees: 45,
  steps: 1,
  label: '45° CW ↻',
  accessibilityLabel: '45 degrees clockwise',
});

export const TURN_45_CCW: CompassTurn = Object.freeze({
  id: '45-ccw',
  direction: 'ccw',
  degrees: 45,
  steps: -1,
  label: '45° CCW ↺',
  accessibilityLabel: '45 degrees counterclockwise',
});

export const TURN_90_CW: CompassTurn = Object.freeze({
  id: '90-cw',
  direction: 'cw',
  degrees: 90,
  steps: 2,
  label: '90° CW ↻',
  accessibilityLabel: '90 degrees clockwise',
});

export const TURN_90_CCW: CompassTurn = Object.freeze({
  id: '90-ccw',
  direction: 'ccw',
  degrees: 90,
  steps: -2,
  label: '90° CCW ↺',
  accessibilityLabel: '90 degrees counterclockwise',
});

export const TURN_135_CW: CompassTurn = Object.freeze({
  id: '135-cw',
  direction: 'cw',
  degrees: 135,
  steps: 3,
  label: '135° CW ↻',
  accessibilityLabel: '135 degrees clockwise',
});

export const TURN_135_CCW: CompassTurn = Object.freeze({
  id: '135-ccw',
  direction: 'ccw',
  degrees: 135,
  steps: -3,
  label: '135° CCW ↺',
  accessibilityLabel: '135 degrees counterclockwise',
});

export const TURN_180_FLIP: CompassTurn = Object.freeze({
  id: '180-flip',
  direction: 'flip',
  degrees: 180,
  steps: 4,
  label: '180° Flip ⇄',
  accessibilityLabel: '180 degree flip',
});

export const CARDINAL_TURNS: readonly CompassTurn[] = Object.freeze([
  TURN_90_CW,
  TURN_90_CCW,
  TURN_180_FLIP,
]);

export const INTERCARDINAL_TURNS: readonly CompassTurn[] = Object.freeze([
  TURN_45_CW,
  TURN_45_CCW,
  TURN_90_CW,
  TURN_90_CCW,
  TURN_180_FLIP,
]);

export const FULL_MIXED_TURNS: readonly CompassTurn[] = Object.freeze([
  TURN_45_CW,
  TURN_45_CCW,
  TURN_90_CW,
  TURN_90_CCW,
  TURN_135_CW,
  TURN_135_CCW,
  TURN_180_FLIP,
]);

export function headingToIndex(heading: CompassHeading): HeadingIndex {
  return COMPASS_HEADINGS.indexOf(heading) as HeadingIndex;
}

export function indexToHeading(index: number): CompassHeading {
  const mod = ((Math.trunc(index) % 8) + 8) % 8;
  return COMPASS_HEADINGS[mod];
}

export function headingToDegrees(heading: CompassHeading): number {
  return headingToIndex(heading) * 45;
}

export function headingFullName(heading: CompassHeading): string {
  return HEADING_FULL_NAMES[heading];
}

export interface CompassPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Project a compass heading (`0° = North` straight up, clockwise positive)
 * onto an SVG circle centered at `(cx, cy)`.
 */
export function compassHeadingToCartesian(
  cx: number,
  cy: number,
  radius: number,
  heading: CompassHeading,
): CompassPoint {
  const rad = (headingToDegrees(heading) * Math.PI) / 180;
  return {
    x: Math.round((cx + radius * Math.sin(rad)) * 100) / 100,
    y: Math.round((cy - radius * Math.cos(rad)) * 100) / 100,
  };
}

/** Apply a single compass turn to a heading using exact mod-8 arithmetic. */
export function applyCompassTurn(
  startHeading: CompassHeading,
  turn: CompassTurn,
): CompassHeading {
  return indexToHeading(headingToIndex(startHeading) + turn.steps);
}

/** Apply an ordered chain of compass turns to a starting heading. */
export function applyCompassTurns(
  startHeading: CompassHeading,
  turns: readonly CompassTurn[],
): CompassHeading {
  let idx: number = headingToIndex(startHeading);
  for (let i = 0; i < turns.length; i += 1) {
    idx += turns[i].steps;
  }
  return indexToHeading(idx);
}

/** Net clockwise steps in `0..7` (`0` indicates trivial net-0 cancellation). */
export function netTurnSteps(turns: readonly CompassTurn[]): number {
  let total = 0;
  for (let i = 0; i < turns.length; i += 1) {
    total += turns[i].steps;
  }
  return ((total % 8) + 8) % 8;
}

/** Shortest unsigned angular distance in degrees (`0, 45, 90, 135, 180`). */
export function headingDistanceDeg(a: CompassHeading, b: CompassHeading): number {
  const diff = Math.abs(headingToIndex(a) - headingToIndex(b));
  return Math.min(diff, 8 - diff) * 45;
}

/** Returns true if two adjacent turns immediately cancel back to 0° mod 360°. */
function areCancellingTurns(a: CompassTurn, b: CompassTurn): boolean {
  return (((a.steps + b.steps) % 8) + 8) % 8 === 0;
}

export interface BearingDriftRound {
  readonly index: number;
  readonly startHeading: CompassHeading;
  readonly turns: readonly CompassTurn[];
  readonly targetHeading: CompassHeading;
  readonly netSteps: number;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundLimitMs: number;
  readonly minTurns: number;
  readonly maxTurns: number;
  readonly startPool: readonly CompassHeading[];
  readonly turnPool: readonly CompassTurn[];
  readonly challengeRating: number;
}

export interface BearingDriftAdaptiveLevelConfig {
  readonly level: number;
  readonly minTurns: number;
  readonly maxTurns: number;
  readonly startPool: readonly CompassHeading[];
  readonly turnPool: readonly CompassTurn[];
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const BEARING_DRIFT_ADAPTIVE_START_LEVEL = 2;

/**
 * 7 discrete adaptive levels (`0..6`) stepped via 2-up/1-down (`@/sdk/adaptive`).
 *  - Levels 0..1: 1 cardinal turn (`90° CW`, `90° CCW`, `180° Flip`) from N/E/S/W.
 *  - Levels 2..3: 2 chained turns (`45°/90°/180°`), non-zero net rotation.
 *  - Levels 4..6: 2–3 chained mixed turns including `135° CW/CCW` from any of 8 bearings.
 */
export const BEARING_DRIFT_ADAPTIVE_LEVELS: readonly BearingDriftAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      minTurns: 1,
      maxTurns: 1,
      startPool: CARDINAL_HEADINGS,
      turnPool: CARDINAL_TURNS,
      roundLimitMs: 14000,
      challengeRating: 0.22,
    },
    {
      level: 1,
      minTurns: 1,
      maxTurns: 1,
      startPool: CARDINAL_HEADINGS,
      turnPool: CARDINAL_TURNS,
      roundLimitMs: 12500,
      challengeRating: 0.34,
    },
    {
      level: 2,
      minTurns: 2,
      maxTurns: 2,
      startPool: CARDINAL_HEADINGS,
      turnPool: INTERCARDINAL_TURNS,
      roundLimitMs: 11800,
      challengeRating: 0.46,
    },
    {
      level: 3,
      minTurns: 2,
      maxTurns: 2,
      startPool: COMPASS_HEADINGS,
      turnPool: INTERCARDINAL_TURNS,
      roundLimitMs: 11000,
      challengeRating: 0.58,
    },
    {
      level: 4,
      minTurns: 2,
      maxTurns: 2,
      startPool: COMPASS_HEADINGS,
      turnPool: FULL_MIXED_TURNS,
      roundLimitMs: 10200,
      challengeRating: 0.70,
    },
    {
      level: 5,
      minTurns: 2,
      maxTurns: 3,
      startPool: COMPASS_HEADINGS,
      turnPool: FULL_MIXED_TURNS,
      roundLimitMs: 9300,
      challengeRating: 0.82,
    },
    {
      level: 6,
      minTurns: 3,
      maxTurns: 3,
      startPool: COMPASS_HEADINGS,
      turnPool: FULL_MIXED_TURNS,
      roundLimitMs: 8500,
      challengeRating: 0.94,
    },
  ]);

export function createBearingDriftStaircase(
  startLevel = BEARING_DRIFT_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: BEARING_DRIFT_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getBearingDriftAdaptiveLevel(
  level: number,
): BearingDriftAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(BEARING_DRIFT_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return BEARING_DRIFT_ADAPTIVE_LEVELS[clamped];
}

export function stepBearingDriftAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeBearingDriftAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getBearingDriftAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getBearingDriftAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundLimitMs: 14000,
        minTurns: 1,
        maxTurns: 1,
        startPool: CARDINAL_HEADINGS,
        turnPool: CARDINAL_TURNS,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundLimitMs: 11800,
        minTurns: 2,
        maxTurns: 2,
        startPool: COMPASS_HEADINGS,
        turnPool: INTERCARDINAL_TURNS,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundLimitMs: 10000,
        minTurns: 2,
        maxTurns: 3,
        startPool: COMPASS_HEADINGS,
        turnPool: FULL_MIXED_TURNS,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 14,
        roundLimitMs: 8500,
        minTurns: 3,
        maxTurns: 3,
        startPool: COMPASS_HEADINGS,
        turnPool: FULL_MIXED_TURNS,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getBearingDriftAdaptiveLevel(BEARING_DRIFT_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        roundLimitMs: start.roundLimitMs,
        minTurns: start.minTurns,
        maxTurns: start.maxTurns,
        startPool: start.startPool,
        turnPool: start.turnPool,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Construct and validate an explicit Bearing Drift round.
 * Rejects empty chains and trivial net-0 rotations (`targetHeading === startHeading`).
 */
export function buildBearingDriftRound(options: {
  readonly index: number;
  readonly startHeading: CompassHeading;
  readonly turns: readonly CompassTurn[];
  readonly timeLimitMs: number;
}): BearingDriftRound {
  const { index, startHeading, turns, timeLimitMs } = options;
  if (turns.length === 0) {
    throw new Error('Bearing Drift round requires at least 1 turn');
  }
  const net = netTurnSteps(turns);
  if (net === 0) {
    throw new Error('Bearing Drift round turns must not cancel to a net-0 rotation');
  }
  const targetHeading = applyCompassTurns(startHeading, turns);
  return {
    index,
    startHeading,
    turns: [...turns],
    targetHeading,
    netSteps: net,
    timeLimitMs,
  };
}

function generateRoundFromPool(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly roundIndex: number;
  readonly minTurns: number;
  readonly maxTurns: number;
  readonly startPool: readonly CompassHeading[];
  readonly turnPool: readonly CompassTurn[];
  readonly timeLimitMs: number;
  readonly previousRounds: readonly BearingDriftRound[];
}): BearingDriftRound {
  const {
    rng,
    roundIndex,
    minTurns,
    maxTurns,
    startPool,
    turnPool,
    timeLimitMs,
    previousRounds,
  } = options;

  const prev = previousRounds[previousRounds.length - 1] ?? null;

  const freshStartPool =
    prev !== null && startPool.length > 1
      ? startPool.filter((heading) => heading !== prev.startHeading)
      : startPool;
  const startHeading = rng.pick(freshStartPool);

  const turnCount =
    minTurns === maxTurns ? minTurns : rng.nextIntRange(minTurns, maxTurns + 1);

  const has135InPool = turnPool.some((turn) => turn.degrees === 135);

  let chosenTurns: CompassTurn[] | null = null;
  for (let attempt = 0; attempt < 48; attempt += 1) {
    const candidate: CompassTurn[] = [];
    for (let step = 0; step < turnCount; step += 1) {
      const prevTurn = candidate[step - 1] ?? null;
      const nonCancelling = prevTurn
        ? turnPool.filter((turn) => !areCancellingTurns(prevTurn, turn))
        : turnPool;
      const poolForStep = nonCancelling.length > 0 ? nonCancelling : turnPool;
      candidate.push(rng.pick(poolForStep));
    }

    if (netTurnSteps(candidate) === 0) continue;

    // On high-tier pools containing 135° turns, encourage at least one non-cardinal turn
    // (45° or 135°) on early attempts so advanced tiers feel genuinely distinct.
    if (
      has135InPool &&
      attempt < 20 &&
      !candidate.some((turn) => turn.degrees === 135 || turn.degrees === 45)
    ) {
      continue;
    }

    // Avoid repeating the exact same target bearing back-to-back on early attempts.
    if (
      prev !== null &&
      attempt < 16 &&
      applyCompassTurns(startHeading, candidate) === prev.targetHeading
    ) {
      continue;
    }

    chosenTurns = candidate;
    break;
  }

  // Deterministic fallback guaranteed non-zero net rotation.
  if (chosenTurns === null) {
    const fallback: CompassTurn[] = [];
    for (let step = 0; step < turnCount; step += 1) {
      fallback.push(turnPool[0] ?? TURN_90_CW);
    }
    if (netTurnSteps(fallback) === 0) {
      const replacement =
        turnPool.find((turn) => {
          const next = [...fallback.slice(0, -1), turn];
          return netTurnSteps(next) !== 0;
        }) ?? TURN_45_CW;
      fallback[fallback.length - 1] = replacement;
    }
    chosenTurns = fallback;
  }

  return buildBearingDriftRound({
    index: roundIndex,
    startHeading,
    turns: chosenTurns,
    timeLimitMs,
  });
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveBearingDriftRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly BearingDriftRound[],
): BearingDriftRound {
  const stepCfg = getBearingDriftAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  return generateRoundFromPool({
    rng,
    roundIndex,
    minTurns: stepCfg.minTurns,
    maxTurns: stepCfg.maxTurns,
    startPool: stepCfg.startPool,
    turnPool: stepCfg.turnPool,
    timeLimitMs: stepCfg.roundLimitMs,
    previousRounds,
  });
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session.
 */
export function generateBearingDriftSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly BearingDriftRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: BearingDriftRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(7200, Math.round(config.roundLimitMs * paceScale));

    const round = generateRoundFromPool({
      rng,
      roundIndex: i,
      minTurns: config.minTurns,
      maxTurns: config.maxTurns,
      startPool: config.startPool,
      turnPool: config.turnPool,
      timeLimitMs,
      previousRounds: rounds,
    });
    rounds.push(round);
  }

  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenHeading: CompassHeading | null;
  readonly targetHeading: CompassHeading;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface BearingDriftStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly correctReactionTimesMs: readonly number[];
  readonly absErrorsDeg: readonly number[];
}

export type BearingDriftPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface BearingDriftState {
  readonly phase: BearingDriftPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly BearingDriftRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: BearingDriftStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type BearingDriftAction =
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
  | { readonly type: 'answer'; readonly heading: CompassHeading; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): BearingDriftStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    streak: 0,
    maxStreak: 0,
    reactionTimesMs: [],
    correctReactionTimesMs: [],
    absErrorsDeg: [],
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
  round: BearingDriftRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 110;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 14;
  const chainBonus = Math.max(0, round.turns.length - 1) * 28;
  const obliqueBonus = round.turns.some(
    (turn) => turn.degrees === 45 || turn.degrees === 135,
  )
    ? 20
    : 0;
  return base + speedBonus + streakBonus + chainBonus + obliqueBonus;
}

export interface BearingDriftSummary {
  readonly accuracy: number;
  readonly meanCorrectRtMs: number | null;
  readonly meanReactionMs: number | null;
  readonly meanAbsErrorDeg: number | null;
  readonly maxStreak: number;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: BearingDriftStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): BearingDriftSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const meanCorrectRtMs = meanOf(stats.correctReactionTimesMs);
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const meanAbsErrorDeg = meanOf(stats.absErrorsDeg);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanCorrectRtMs,
      meanReactionMs,
      meanAbsErrorDeg,
      maxStreak: stats.maxStreak,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedRefMs = meanCorrectRtMs ?? meanReactionMs;
  const speedScore =
    speedRefMs === null
      ? 0
      : clamp01(1 - (speedRefMs - 1100) / Math.max(1800, config.roundLimitMs - 1100));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.maxStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(
    accuracy * 0.76 + speedScore * 0.14 + streakScore * 0.10,
  );

  return {
    accuracy,
    meanCorrectRtMs,
    meanReactionMs,
    meanAbsErrorDeg,
    maxStreak: stats.maxStreak,
    normalizedResult,
  };
}

export function createInitialBearingDriftState(): BearingDriftState {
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
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createBearingDriftStaircase(),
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
  stats: BearingDriftStats,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  absErrorDeg: number | null,
  pointsEarned: number,
): BearingDriftStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;
  const absErrorsDeg =
    absErrorDeg !== null ? [...stats.absErrorsDeg, absErrorDeg] : stats.absErrorsDeg;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    reactionTimesMs,
    correctReactionTimesMs,
    absErrorsDeg,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getBearingDriftAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundLimitMs: stepCfg.roundLimitMs,
    minTurns: stepCfg.minTurns,
    maxTurns: stepCfg.maxTurns,
    startPool: stepCfg.startPool,
    turnPool: stepCfg.turnPool,
    challengeRating: computeBearingDriftAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function bearingDriftReducer(
  state: BearingDriftState,
  action: BearingDriftAction,
): BearingDriftState {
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
      const initialStaircase = createBearingDriftStaircase();
      let config: DifficultyConfig;
      let rounds: readonly BearingDriftRound[];

      if (isAdaptive) {
        const startStep = getBearingDriftAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          roundLimitMs: startStep.roundLimitMs,
          minTurns: startStep.minTurns,
          maxTurns: startStep.maxTurns,
          startPool: startStep.startPool,
          turnPool: startStep.turnPool,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveBearingDriftRound(action.seed, 0, initialStaircase.level, []),
        ];
      } else {
        const generated = generateBearingDriftSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstRound = rounds[0];
      const firstLimit = firstRound?.timeLimitMs ?? config.roundLimitMs;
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
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const reactionMs = Math.max(120, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.heading === round.targetHeading;
      const absErrorDeg = headingDistanceDeg(action.heading, round.targetHeading);
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepBearingDriftAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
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
          absErrorDeg,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenHeading: action.heading,
          targetHeading: round.targetHeading,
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
          ? stepBearingDriftAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, false, true, null, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenHeading: null,
          targetHeading: round.targetHeading,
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
        const nextAdaptiveRound = generateAdaptiveBearingDriftRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.rounds,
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const syntheticStats: BearingDriftStats = {
        ...createEmptyStats(),
        score: isWin ? total * 185 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1900, 2150, 2300] : [6500, 7200],
        correctReactionTimesMs: isWin ? [1900, 2150, 2300] : [6500],
        absErrorsDeg: isWin ? [0, 0, 0] : [45, 90],
      };

      const forcedLevel = isWin ? BEARING_DRIFT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createBearingDriftStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getBearingDriftAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                roundLimitMs: stepCfg.roundLimitMs,
                minTurns: stepCfg.minTurns,
                maxTurns: stepCfg.maxTurns,
                startPool: stepCfg.startPool,
                turnPool: stepCfg.turnPool,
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
        forcedNormalized: isWin ? 0.96 : 0.16,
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
      return assertExhaustive(action, `${GAME_ID}:bearingDriftReducer`);
  }
}
