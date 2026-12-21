/**
 * Beacon Drift — deterministic Flanker Attention game engine.
 *
 * Generates shifting 5-glider canyon formations (Row, Column, Cross,
 * V-Formation, Diagonal) using the SDK's deterministic seeded RNG
 * (`createRng`), manages pause-safe round timing and reaction-time telemetry,
 * and computes normalized performance scores.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'attention-flanker-arrows';
export const GAME_VERSION = '1.1.0';
export const GENERATOR_VERSION = '1.1.0';
export { SCORING_VERSION } from './versions';

export const SKY_VIEWBOX_WIDTH = 300;
export const SKY_VIEWBOX_HEIGHT = 196;

export type Direction = 'up' | 'down' | 'left' | 'right';

export const DIRECTIONS: readonly Direction[] = ['up', 'left', 'right', 'down'] as const;

export type FormationType =
  | 'row'
  | 'column'
  | 'cross'
  | 'v-up'
  | 'v-down'
  | 'diagonal-ne'
  | 'diagonal-nw';

export interface GliderSlot {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly isLeader: boolean;
  readonly direction: Direction;
}

export interface FlankerRound {
  readonly index: number;
  readonly formation: FormationType;
  readonly leaderDirection: Direction;
  readonly flankerDirection: Direction;
  readonly isCongruent: boolean;
  /** When true, the center glider wears a ruby diamond and the player must tap the OPPOSITE direction. */
  readonly isInverse: boolean;
  readonly expectedDirection: Direction;
  readonly timeLimitMs: number;
  readonly gliders: readonly GliderSlot[];
  readonly leaderPos: { readonly x: number; readonly y: number };
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly incongruentRate: number;
  readonly inverseRate: number;
  readonly formations: readonly FormationType[];
  readonly allowDrift: boolean;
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

export interface FlankerSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly congruentCorrect: number;
  readonly congruentTotal: number;
  readonly incongruentCorrect: number;
  readonly incongruentTotal: number;
  readonly inverseCorrect: number;
  readonly inverseTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly congruentReactionTimesMs: readonly number[];
  readonly incongruentReactionTimesMs: readonly number[];
}

export type BeaconDriftPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface FlankerAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly incongruentRate: number;
  readonly inverseRate: number;
  readonly formations: readonly FormationType[];
  readonly allowDrift: boolean;
  readonly challengeRating: number;
}

export const FLANKER_ADAPTIVE_START_LEVEL = 2;

export interface BeaconDriftState {
  readonly phase: BeaconDriftPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly FlankerRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: FlankerSessionStats;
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

export type BeaconDriftAction =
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

export function oppositeDirection(dir: Direction): Direction {
  switch (dir) {
    case 'up':
      return 'down';
    case 'down':
      return 'up';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
  }
}

/** Rotation in degrees for an SVG glider whose base artwork points UP (north). */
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
    case 'down':
      return 'Down';
    case 'left':
      return 'Left';
    case 'right':
      return 'Right';
  }
}

const ALL_FORMATIONS: readonly FormationType[] = [
  'row',
  'column',
  'cross',
  'v-up',
  'v-down',
  'diagonal-ne',
  'diagonal-nw',
];

/**
 * 7-step 3-up / 1-down dynamic adaptive staircase for Beacon Drift.
 * Steps response window, flanker incongruence rate, and crimson-inverse rate.
 */
export const FLANKER_ADAPTIVE_LEVELS: readonly FlankerAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    roundTimeMs: 3200,
    incongruentRate: 0.42,
    inverseRate: 0,
    formations: ['row', 'column', 'cross'],
    allowDrift: false,
    challengeRating: 0.18,
  },
  {
    level: 1,
    roundTimeMs: 2850,
    incongruentRate: 0.56,
    inverseRate: 0,
    formations: ['row', 'column', 'cross', 'v-up', 'v-down'],
    allowDrift: true,
    challengeRating: 0.34,
  },
  {
    level: 2,
    roundTimeMs: 2500,
    incongruentRate: 0.66,
    inverseRate: 0.06,
    formations: ALL_FORMATIONS,
    allowDrift: true,
    challengeRating: 0.50,
  },
  {
    level: 3,
    roundTimeMs: 2250,
    incongruentRate: 0.74,
    inverseRate: 0.14,
    formations: ALL_FORMATIONS,
    allowDrift: true,
    challengeRating: 0.64,
  },
  {
    level: 4,
    roundTimeMs: 2000,
    incongruentRate: 0.80,
    inverseRate: 0.22,
    formations: ALL_FORMATIONS,
    allowDrift: true,
    challengeRating: 0.78,
  },
  {
    level: 5,
    roundTimeMs: 1800,
    incongruentRate: 0.85,
    inverseRate: 0.30,
    formations: ALL_FORMATIONS,
    allowDrift: true,
    challengeRating: 0.90,
  },
  {
    level: 6,
    roundTimeMs: 1620,
    incongruentRate: 0.90,
    inverseRate: 0.36,
    formations: ALL_FORMATIONS,
    allowDrift: true,
    challengeRating: 1.0,
  },
]);

export function getFlankerAdaptiveLevel(level: number): FlankerAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(FLANKER_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return FLANKER_ADAPTIVE_LEVELS[clamped];
}

/** 3-up / 1-down staircase transition on each resolved adaptive round. */
export function stepFlankerAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const clamped = Math.max(0, Math.min(FLANKER_ADAPTIVE_LEVELS.length - 1, Math.round(currentLevel)));
  if (isCorrect) {
    const nextRun = currentCorrectRun + 1;
    if (nextRun >= 3) {
      return {
        nextLevel: Math.min(FLANKER_ADAPTIVE_LEVELS.length - 1, clamped + 1),
        nextCorrectRun: 0,
      };
    }
    return { nextLevel: clamped, nextCorrectRun: nextRun };
  }
  return {
    nextLevel: Math.max(0, clamped - 1),
    nextCorrectRun: 0,
  };
}

export function computeFlankerAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getFlankerAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getFlankerAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 * Honors recent expected-direction history to prevent 3+ identical taps in a row.
 */
export function generateAdaptiveFlankerRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly FlankerRound[],
): FlankerRound {
  const stepCfg = getFlankerAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const formation = rng.pick(stepCfg.formations);

  // Keep round 0 clear of inverse rules so the player locks into rhythm immediately.
  const isInverse = roundIndex >= 2 && stepCfg.inverseRate > 0 && rng.next() < stepCfg.inverseRate;
  const isCongruent =
    roundIndex === 0 ? rng.next() >= 0.5 : rng.next() >= stepCfg.incongruentRate;

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;
  const prevExpected = prev?.expectedDirection ?? null;
  const avoidPrevExpected =
    prevExpected !== null && prev2?.expectedDirection === prevExpected;

  let leaderDirection = rng.pick(DIRECTIONS);
  let expectedDirection = isInverse ? oppositeDirection(leaderDirection) : leaderDirection;
  if (avoidPrevExpected && expectedDirection === prevExpected) {
    const alternatives = DIRECTIONS.filter((d) => {
      const exp = isInverse ? oppositeDirection(d) : d;
      return exp !== prevExpected;
    });
    leaderDirection = rng.pick(alternatives);
    expectedDirection = isInverse ? oppositeDirection(leaderDirection) : leaderDirection;
  }

  let flankerDirection: Direction;
  if (isCongruent) {
    flankerDirection = leaderDirection;
  } else {
    const opposite = oppositeDirection(leaderDirection);
    const perpendiculars = DIRECTIONS.filter((d) => d !== leaderDirection && d !== opposite);
    flankerDirection = rng.next() < 0.68 ? opposite : rng.pick(perpendiculars);
  }

  let dx = 0;
  let dy = 0;
  if (stepCfg.allowDrift) {
    const bounds = driftBoundsFor(formation);
    dx = bounds.maxDx > 0 ? rng.nextIntRange(-bounds.maxDx, bounds.maxDx + 1) : 0;
    dy = bounds.maxDy > 0 ? rng.nextIntRange(-bounds.maxDy, bounds.maxDy + 1) : 0;
  }

  const timeLimitMs = Math.max(1250, stepCfg.roundTimeMs + (isInverse ? 250 : 0));
  const { gliders, leaderPos } = buildGliderSlots(
    formation,
    leaderDirection,
    flankerDirection,
    dx,
    dy,
  );

  return {
    index: roundIndex,
    formation,
    leaderDirection,
    flankerDirection,
    isCongruent,
    isInverse,
    expectedDirection,
    timeLimitMs,
    gliders,
    leaderPos,
  };
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 16,
        roundTimeMs: 3400,
        incongruentRate: 0.45,
        inverseRate: 0,
        formations: ['row', 'column', 'cross'],
        allowDrift: false,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 18,
        roundTimeMs: 2600,
        incongruentRate: 0.65,
        inverseRate: 0,
        formations: ['row', 'column', 'cross', 'v-up', 'v-down'],
        allowDrift: true,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 20,
        roundTimeMs: 2150,
        incongruentRate: 0.78,
        inverseRate: 0.24,
        formations: ALL_FORMATIONS,
        allowDrift: true,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 24,
        roundTimeMs: 1750,
        incongruentRate: 0.86,
        inverseRate: 0.34,
        formations: ALL_FORMATIONS,
        allowDrift: true,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 20,
        roundTimeMs: 2450,
        incongruentRate: 0.68,
        inverseRate: 0.14,
        formations: ALL_FORMATIONS,
        allowDrift: true,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

interface RawSlot {
  readonly x: number;
  readonly y: number;
  readonly isLeader: boolean;
}

/**
 * 5-glider formation coordinates centered around (150, 98) inside a 300×196
 * sky frame. The center leader is always index 2 so visual symmetry holds.
 */
const FORMATION_OFFSETS: Readonly<Record<FormationType, readonly RawSlot[]>> = {
  row: [
    { x: 46, y: 98, isLeader: false },
    { x: 98, y: 98, isLeader: false },
    { x: 150, y: 98, isLeader: true },
    { x: 202, y: 98, isLeader: false },
    { x: 254, y: 98, isLeader: false },
  ],
  column: [
    { x: 150, y: 26, isLeader: false },
    { x: 150, y: 62, isLeader: false },
    { x: 150, y: 98, isLeader: true },
    { x: 150, y: 134, isLeader: false },
    { x: 150, y: 170, isLeader: false },
  ],
  cross: [
    { x: 150, y: 40, isLeader: false },
    { x: 88, y: 98, isLeader: false },
    { x: 150, y: 98, isLeader: true },
    { x: 212, y: 98, isLeader: false },
    { x: 150, y: 156, isLeader: false },
  ],
  'v-up': [
    { x: 58, y: 146, isLeader: false },
    { x: 104, y: 122, isLeader: false },
    { x: 150, y: 98, isLeader: true },
    { x: 196, y: 122, isLeader: false },
    { x: 242, y: 146, isLeader: false },
  ],
  'v-down': [
    { x: 58, y: 50, isLeader: false },
    { x: 104, y: 74, isLeader: false },
    { x: 150, y: 98, isLeader: true },
    { x: 196, y: 74, isLeader: false },
    { x: 242, y: 50, isLeader: false },
  ],
  'diagonal-ne': [
    { x: 64, y: 148, isLeader: false },
    { x: 107, y: 123, isLeader: false },
    { x: 150, y: 98, isLeader: true },
    { x: 193, y: 73, isLeader: false },
    { x: 236, y: 48, isLeader: false },
  ],
  'diagonal-nw': [
    { x: 64, y: 48, isLeader: false },
    { x: 107, y: 73, isLeader: false },
    { x: 150, y: 98, isLeader: true },
    { x: 193, y: 123, isLeader: false },
    { x: 236, y: 148, isLeader: false },
  ],
};

/** Safe drift bounds per formation so no glider ever clips the canyon sky frame. */
function driftBoundsFor(formation: FormationType): { readonly maxDx: number; readonly maxDy: number } {
  switch (formation) {
    case 'row':
      return { maxDx: 14, maxDy: 24 };
    case 'column':
      return { maxDx: 34, maxDy: 4 };
    case 'cross':
      return { maxDx: 28, maxDy: 12 };
    case 'v-up':
    case 'v-down':
      return { maxDx: 18, maxDy: 14 };
    case 'diagonal-ne':
    case 'diagonal-nw':
      return { maxDx: 20, maxDy: 14 };
  }
}

export function buildGliderSlots(
  formation: FormationType,
  leaderDirection: Direction,
  flankerDirection: Direction,
  dx = 0,
  dy = 0,
): { readonly gliders: readonly GliderSlot[]; readonly leaderPos: { readonly x: number; readonly y: number } } {
  const raw = FORMATION_OFFSETS[formation];
  const gliders: GliderSlot[] = raw.map((slot, idx) => ({
    id: `g-${idx}`,
    x: slot.x + dx,
    y: slot.y + dy,
    isLeader: slot.isLeader,
    direction: slot.isLeader ? leaderDirection : flankerDirection,
  }));
  const leader = gliders.find((g) => g.isLeader) ?? gliders[2];
  return {
    gliders,
    leaderPos: { x: leader.x, y: leader.y },
  };
}

/**
 * Deterministic seeded generator for a full session of Beacon Drift rounds.
 * Uses the SDK's deterministic `createRng` stream so identical `(seed, level)`
 * inputs always yield identical flocks.
 */
export function generateFlankerSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly FlankerRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: FlankerRound[] = [];

  let prevExpected: Direction | null = null;
  let sameExpectedStreak = 0;
  let inverseGenerated = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const formation = rng.pick(config.formations);

    // Keep round 0 clear of inverse rules so the player locks into rhythm immediately.
    let isInverse = false;
    if (config.inverseRate > 0 && i >= 2) {
      const effectiveInverseRate =
        level === 'adaptive' ? (i >= Math.floor(config.rounds * 0.45) ? config.inverseRate : 0) : config.inverseRate;
      const mustEnsureInverse =
        inverseGenerated === 0 && i === config.rounds - 2 && effectiveInverseRate > 0;
      isInverse = mustEnsureInverse || rng.next() < effectiveInverseRate;
      if (isInverse) {
        inverseGenerated += 1;
      }
    }

    // Slightly ramp incongruent interference across the session.
    const effectiveIncongruentRate = Math.min(0.92, config.incongruentRate * (0.88 + 0.22 * progress));
    const isCongruent = i === 0 ? rng.next() >= 0.5 : rng.next() >= effectiveIncongruentRate;

    // Pick leader direction while preventing 3+ identical expected directions in a row.
    let leaderDirection = rng.pick(DIRECTIONS);
    let expectedDirection = isInverse ? oppositeDirection(leaderDirection) : leaderDirection;
    if (expectedDirection === prevExpected && sameExpectedStreak >= 2) {
      const alternatives = DIRECTIONS.filter((d) => {
        const exp = isInverse ? oppositeDirection(d) : d;
        return exp !== prevExpected;
      });
      leaderDirection = rng.pick(alternatives);
      expectedDirection = isInverse ? oppositeDirection(leaderDirection) : leaderDirection;
    }

    if (expectedDirection === prevExpected) {
      sameExpectedStreak += 1;
    } else {
      prevExpected = expectedDirection;
      sameExpectedStreak = 1;
    }

    let flankerDirection: Direction;
    if (isCongruent) {
      flankerDirection = leaderDirection;
    } else {
      // On incongruent rounds, strongly favor the opposite direction (classic
      // flanker maximum interference) with occasional perpendicular lures.
      const opposite = oppositeDirection(leaderDirection);
      const perpendiculars = DIRECTIONS.filter((d) => d !== leaderDirection && d !== opposite);
      flankerDirection = rng.next() < 0.68 ? opposite : rng.pick(perpendiculars);
    }

    let dx = 0;
    let dy = 0;
    if (config.allowDrift) {
      const bounds = driftBoundsFor(formation);
      dx = bounds.maxDx > 0 ? rng.nextIntRange(-bounds.maxDx, bounds.maxDx + 1) : 0;
      dy = bounds.maxDy > 0 ? rng.nextIntRange(-bounds.maxDy, bounds.maxDy + 1) : 0;
    }

    // Subtle pace ramp on Adaptive, Hard, and Expert; inverse rounds grant a brief +250ms read margin.
    const paceScale =
      level === 'adaptive' ? 1 - progress * 0.16 : level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const baseTimeMs = Math.round(config.roundTimeMs * paceScale);
    const timeLimitMs = Math.max(1250, baseTimeMs + (isInverse ? 250 : 0));

    const { gliders, leaderPos } = buildGliderSlots(
      formation,
      leaderDirection,
      flankerDirection,
      dx,
      dy,
    );

    rounds.push({
      index: i,
      formation,
      leaderDirection,
      flankerDirection,
      isCongruent,
      isInverse,
      expectedDirection,
      timeLimitMs,
      gliders,
      leaderPos,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): FlankerSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    congruentCorrect: 0,
    congruentTotal: 0,
    incongruentCorrect: 0,
    incongruentTotal: 0,
    inverseCorrect: 0,
    inverseTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    congruentReactionTimesMs: [],
    incongruentReactionTimesMs: [],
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
  round: FlankerRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const interferenceBonus = round.isCongruent ? 0 : 25;
  const inverseBonus = round.isInverse ? 35 : 0;
  return base + speedBonus + streakBonus + interferenceBonus + inverseBonus;
}

export interface FlankerSessionSummary {
  readonly accuracy: number;
  readonly incongruentAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly flankerEffectMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: FlankerSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): FlankerSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const incongruentAccuracy =
    stats.incongruentTotal > 0 ? stats.incongruentCorrect / stats.incongruentTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const congMean = meanOf(stats.congruentReactionTimesMs);
  const incongMean = meanOf(stats.incongruentReactionTimesMs);
  const flankerEffectMs =
    congMean !== null && incongMean !== null ? incongMean - congMean : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      incongruentAccuracy,
      meanReactionMs,
      flankerEffectMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed efficiency compares mean RT against a generous 400ms ideal to roundTimeMs ceiling.
  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 400) / Math.max(600, config.roundTimeMs - 400));
  const streakScore = config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1);

  return {
    accuracy,
    incongruentAccuracy,
    meanReactionMs,
    flankerEffectMs,
    normalizedResult,
  };
}

export function createInitialBeaconDriftState(): BeaconDriftState {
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
    adaptiveLevel: FLANKER_ADAPTIVE_START_LEVEL,
    adaptiveCorrectRun: 0,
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
  stats: FlankerSessionStats,
  round: FlankerRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): FlankerSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const congruentReactionTimesMs =
    reactionMs !== null && round.isCongruent
      ? [...stats.congruentReactionTimesMs, reactionMs]
      : stats.congruentReactionTimesMs;
  const incongruentReactionTimesMs =
    reactionMs !== null && !round.isCongruent
      ? [...stats.incongruentReactionTimesMs, reactionMs]
      : stats.incongruentReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    congruentCorrect: stats.congruentCorrect + (round.isCongruent && correct ? 1 : 0),
    congruentTotal: stats.congruentTotal + (round.isCongruent ? 1 : 0),
    incongruentCorrect: stats.incongruentCorrect + (!round.isCongruent && correct ? 1 : 0),
    incongruentTotal: stats.incongruentTotal + (!round.isCongruent ? 1 : 0),
    inverseCorrect: stats.inverseCorrect + (round.isInverse && correct ? 1 : 0),
    inverseTotal: stats.inverseTotal + (round.isInverse ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    congruentReactionTimesMs,
    incongruentReactionTimesMs,
  };
}

export function beaconDriftReducer(
  state: BeaconDriftState,
  action: BeaconDriftAction,
): BeaconDriftState {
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
      let config: DifficultyConfig;
      let rounds: readonly FlankerRound[];
      if (isAdaptive) {
        const startStep = getFlankerAdaptiveLevel(FLANKER_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          incongruentRate: startStep.incongruentRate,
          inverseRate: startStep.inverseRate,
          formations: startStep.formations,
          allowDrift: startStep.allowDrift,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveFlankerRound(action.seed, 0, FLANKER_ADAPTIVE_START_LEVEL, []),
        ];
      } else {
        const generated = generateFlankerSession(action.seed, state.difficulty);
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
        adaptiveLevel: FLANKER_ADAPTIVE_START_LEVEL,
        adaptiveCorrectRun: 0,
        adaptiveLevelsHistory: isAdaptive ? [FLANKER_ADAPTIVE_START_LEVEL] : [],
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

      const stepped =
        state.difficulty === 'adaptive'
          ? stepFlankerAdaptiveStaircase(state.adaptiveLevel, state.adaptiveCorrectRun, isCorrect)
          : { nextLevel: state.adaptiveLevel, nextCorrectRun: state.adaptiveCorrectRun };
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getFlankerAdaptiveLevel(stepped.nextLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                incongruentRate: stepCfg.incongruentRate,
                inverseRate: stepCfg.inverseRate,
                formations: stepCfg.formations,
                allowDrift: stepCfg.allowDrift,
                challengeRating: computeFlankerAdaptiveChallengeRating(
                  stepped.nextLevel,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        adaptiveLevel: stepped.nextLevel,
        adaptiveCorrectRun: stepped.nextCorrectRun,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(state.stats, round, isCorrect, false, reactionMs, pointsEarned),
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
      const stepped =
        state.difficulty === 'adaptive'
          ? stepFlankerAdaptiveStaircase(state.adaptiveLevel, state.adaptiveCorrectRun, false)
          : { nextLevel: state.adaptiveLevel, nextCorrectRun: state.adaptiveCorrectRun };
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getFlankerAdaptiveLevel(stepped.nextLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                incongruentRate: stepCfg.incongruentRate,
                inverseRate: stepCfg.inverseRate,
                formations: stepCfg.formations,
                allowDrift: stepCfg.allowDrift,
                challengeRating: computeFlankerAdaptiveChallengeRating(
                  stepped.nextLevel,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;
      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        adaptiveLevel: stepped.nextLevel,
        adaptiveCorrectRun: stepped.nextCorrectRun,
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
        const nextAdaptiveRound = generateAdaptiveFlankerRound(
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
      const syntheticStats: FlankerSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 165 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        congruentCorrect: Math.floor(correct / 2),
        congruentTotal: Math.floor(total / 2),
        incongruentCorrect: correct - Math.floor(correct / 2),
        incongruentTotal: total - Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [460, 490, 510] : [1350, 1480],
        congruentReactionTimesMs: isWin ? [440] : [1280],
        incongruentReactionTimesMs: isWin ? [510] : [1490],
      };
      const forcedAdaptiveLevel = isWin ? FLANKER_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              ...(() => {
                const stepCfg = getFlankerAdaptiveLevel(forcedAdaptiveLevel);
                return {
                  roundTimeMs: stepCfg.roundTimeMs,
                  incongruentRate: stepCfg.incongruentRate,
                  inverseRate: stepCfg.inverseRate,
                  formations: stepCfg.formations,
                  allowDrift: stepCfg.allowDrift,
                  challengeRating: stepCfg.challengeRating,
                };
              })(),
            }
          : state.config;
      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        adaptiveLevel: state.difficulty === 'adaptive' ? forcedAdaptiveLevel : state.adaptiveLevel,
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
      return assertExhaustive(action, `${GAME_ID}:beaconDriftReducer`);
  }
}
