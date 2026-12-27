/**
 * Reverse Trail — deterministic Direction-Reversing Motor-Order Inhibition
 * engine (`flexibility-go-reverse`).
 *
 * Each round lays out `stoneCount` (3, 4, or 5) strictly distinct integer
 * stepping stones in shuffled positions beneath a colorblind-safe Aurora
 * direction banner:
 *  - `ascending`  -> `LOW → HIGH ↑` (tap smallest to largest)
 *  - `descending` -> `HIGH → LOW ↓` (tap largest to smallest)
 *
 * Inhibition & Perseveration Integrity:
 *  - Stones are strictly distinct integers and shuffled so they never start
 *    already sorted in the target direction.
 *  - Upper tiers introduce close numbers and signed negative integers (e.g.,
 *    `-12, -4, 3, 9, 15`) requiring sign-aware ordering under reversed cues.
 *  - Tapping the OPPOSITE-direction starting stone on step 0 (e.g., tapping
 *    the lowest stone immediately after a switch to `descending`, or the
 *    highest stone on `ascending`) is tracked as a `perseverationError`.
 *
 * Adaptive Staircase:
 *  - Drives a 7-level discrete `2-up-1-down` staircase (`0..6`, starting at
 *    level 2) via `@/sdk/adaptive`, scaling `stoneCount` (`3, 4, 4, 4, 5, 5, 5`),
 *    `flipRate` (`0.35 -> 0.75`), negative integers on levels `4..6`,
 *    `roundLimitMs` (`11000 -> 6200`), and live `challengeRating` (`0.22 -> 0.94`).
 */
import {
  assertExhaustive,
  createRng,
  createStaircaseState,
  stepStaircase,
  type DifficultyLevel,
  type Rng,
  type StaircaseState,
} from '@/sdk';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'flexibility-go-reverse';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type TrailDirection = 'ascending' | 'descending';
export type TrialKind = 'opening' | 'stay' | 'switch';

export interface DirectionDescriptor {
  readonly id: TrailDirection;
  readonly badgeLabel: string;
  readonly shortRule: string;
}

export const DIRECTION_DESCRIPTORS: Readonly<Record<TrailDirection, DirectionDescriptor>> =
  Object.freeze({
    ascending: {
      id: 'ascending',
      badgeLabel: 'LOW → HIGH ↑',
      shortRule: 'Smallest to largest',
    },
    descending: {
      id: 'descending',
      badgeLabel: 'HIGH → LOW ↓',
      shortRule: 'Largest to smallest',
    },
  });

export interface ReverseTrailRound {
  readonly index: number;
  readonly direction: TrailDirection;
  /** Strictly distinct integers in shuffled display order. */
  readonly stones: readonly number[];
  /** Target tap order for the active direction. */
  readonly expectedOrder: readonly number[];
  /** Starting stone of the opposite direction (perseveration trap on step 0). */
  readonly oppositeFirstStone: number;
  readonly trialKind: TrialKind;
  readonly isDirectionFlip: boolean;
  readonly isDirectionStay: boolean;
  readonly includesNegatives: boolean;
  readonly timeLimitMs: number;
}

export interface ReverseTrailAdaptiveLevelConfig {
  readonly level: number;
  readonly stoneCount: 3 | 4 | 5;
  readonly flipRate: number;
  readonly allowNegatives: boolean;
  readonly closeSpacing: boolean;
  readonly minValue: number;
  readonly maxValue: number;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const REVERSE_TRAIL_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level discrete `2-up-1-down` adaptive staircase (`0..6`, starting at level 2).
 */
export const REVERSE_TRAIL_ADAPTIVE_LEVELS: readonly ReverseTrailAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      stoneCount: 3,
      flipRate: 0.35,
      allowNegatives: false,
      closeSpacing: false,
      minValue: 1,
      maxValue: 20,
      roundLimitMs: 11000,
      challengeRating: 0.22,
    },
    {
      level: 1,
      stoneCount: 4,
      flipRate: 0.42,
      allowNegatives: false,
      closeSpacing: false,
      minValue: 1,
      maxValue: 30,
      roundLimitMs: 10000,
      challengeRating: 0.34,
    },
    {
      level: 2,
      stoneCount: 4,
      flipRate: 0.5,
      allowNegatives: false,
      closeSpacing: false,
      minValue: 1,
      maxValue: 40,
      roundLimitMs: 9200,
      challengeRating: 0.48,
    },
    {
      level: 3,
      stoneCount: 4,
      flipRate: 0.56,
      allowNegatives: false,
      closeSpacing: true,
      minValue: 2,
      maxValue: 48,
      roundLimitMs: 8400,
      challengeRating: 0.62,
    },
    {
      level: 4,
      stoneCount: 5,
      flipRate: 0.62,
      allowNegatives: true,
      closeSpacing: true,
      minValue: -18,
      maxValue: 22,
      roundLimitMs: 7600,
      challengeRating: 0.74,
    },
    {
      level: 5,
      stoneCount: 5,
      flipRate: 0.68,
      allowNegatives: true,
      closeSpacing: true,
      minValue: -24,
      maxValue: 24,
      roundLimitMs: 6900,
      challengeRating: 0.85,
    },
    {
      level: 6,
      stoneCount: 5,
      flipRate: 0.75,
      allowNegatives: true,
      closeSpacing: true,
      minValue: -30,
      maxValue: 30,
      roundLimitMs: 6200,
      challengeRating: 0.94,
    },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly stoneCount: 3 | 4 | 5;
  readonly flipRate: number;
  readonly allowNegatives: boolean;
  readonly closeSpacing: boolean;
  readonly minValue: number;
  readonly maxValue: number;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly wrongStone: number | null;
  readonly expectedStone: number;
  readonly isPerseveration: boolean;
  readonly pointsEarned: number;
  readonly roundMs: number | null;
}

export interface ReverseTrailSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly perseverationErrors: number;
  readonly switchCorrect: number;
  readonly switchTotal: number;
  readonly stayCorrect: number;
  readonly stayTotal: number;
  readonly stonesCleared: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly roundTimesMs: readonly number[];
  readonly switchCorrectRoundTimesMs: readonly number[];
  readonly stayCorrectRoundTimesMs: readonly number[];
}

export type ReverseTrailPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface ReverseTrailState {
  readonly phase: ReverseTrailPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly ReverseTrailRound[];
  readonly roundIndex: number;
  readonly tappedStones: readonly number[];
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: ReverseTrailSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type ReverseTrailAction =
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
  | { readonly type: 'tap-stone'; readonly value: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function oppositeDirection(direction: TrailDirection): TrailDirection {
  return direction === 'ascending' ? 'descending' : 'ascending';
}

export function sortStonesForDirection(
  stones: readonly number[],
  direction: TrailDirection,
): readonly number[] {
  const copy = [...stones];
  copy.sort((a, b) => (direction === 'ascending' ? a - b : b - a));
  return copy;
}

/**
 * Returns true when the player taps the opposite-direction starting stone as
 * their first tap of the round (e.g., tapping the lowest stone immediately
 * after a switch to `descending`).
 */
export function isPerseverationTap(
  round: ReverseTrailRound,
  tappedCount: number,
  tappedValue: number,
): boolean {
  return tappedCount === 0 && tappedValue === round.oppositeFirstStone;
}

export function createReverseTrailStaircase(
  initialLevel = REVERSE_TRAIL_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: REVERSE_TRAIL_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getReverseTrailAdaptiveLevel(level: number): ReverseTrailAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(REVERSE_TRAIL_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return REVERSE_TRAIL_ADAPTIVE_LEVELS[clamped];
}

export function stepReverseTrailStaircase(
  staircase: StaircaseState,
  passed: boolean,
): StaircaseState {
  return stepStaircase(staircase, passed);
}

export function computeReverseTrailAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getReverseTrailAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getReverseTrailAdaptiveLevel(lvl).challengeRating,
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
        stoneCount: 3,
        flipRate: 0.35,
        allowNegatives: false,
        closeSpacing: false,
        minValue: 1,
        maxValue: 20,
        roundLimitMs: 11000,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        stoneCount: 4,
        flipRate: 0.5,
        allowNegatives: false,
        closeSpacing: false,
        minValue: 1,
        maxValue: 40,
        roundLimitMs: 9200,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        stoneCount: 5,
        flipRate: 0.62,
        allowNegatives: true,
        closeSpacing: true,
        minValue: -18,
        maxValue: 22,
        roundLimitMs: 7600,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 14,
        stoneCount: 5,
        flipRate: 0.75,
        allowNegatives: true,
        closeSpacing: true,
        minValue: -30,
        maxValue: 30,
        roundLimitMs: 6200,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startCfg = getReverseTrailAdaptiveLevel(REVERSE_TRAIL_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        stoneCount: startCfg.stoneCount,
        flipRate: startCfg.flipRate,
        allowNegatives: startCfg.allowNegatives,
        closeSpacing: startCfg.closeSpacing,
        minValue: startCfg.minValue,
        maxValue: startCfg.maxValue,
        roundLimitMs: startCfg.roundLimitMs,
        challengeRating: startCfg.challengeRating,
      };
    }
  }
}

interface RoundGenerationProfile {
  readonly stoneCount: 3 | 4 | 5;
  readonly flipRate: number;
  readonly allowNegatives: boolean;
  readonly closeSpacing: boolean;
  readonly minValue: number;
  readonly maxValue: number;
  readonly roundLimitMs: number;
}

/**
 * Pick the next trail direction using `flipRate` while capping long stretches
 * of identical transitions so every session reliably yields both direction
 * flips and stay trials for `switchAccuracy` telemetry.
 */
function pickNextDirection(
  rng: Rng,
  roundIndex: number,
  flipRate: number,
  previousRounds: readonly ReverseTrailRound[],
): TrailDirection {
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  if (roundIndex === 0 || prev === null) {
    return rng.next() < 0.5 ? 'ascending' : 'descending';
  }

  let sameTransitionRun = 0;
  const lastKind = prev.trialKind;
  if (lastKind !== 'opening') {
    for (let i = previousRounds.length - 1; i >= 1; i -= 1) {
      if (previousRounds[i].trialKind === lastKind) {
        sameTransitionRun += 1;
      } else {
        break;
      }
    }
  }

  let shouldFlip = rng.next() < flipRate;

  // Guarantee at least one direction reversal early in every run.
  const hasAnyFlip = previousRounds.some((r) => r.isDirectionFlip);
  if (!hasAnyFlip && roundIndex >= 2) {
    shouldFlip = true;
  } else if (sameTransitionRun >= 3) {
    shouldFlip = lastKind === 'stay';
  }

  return shouldFlip ? oppositeDirection(prev.direction) : prev.direction;
}

function sameSequence(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Generate `stoneCount` strictly distinct integers honoring `allowNegatives`
 * and `closeSpacing`, then shuffle them so they never start trivially sorted
 * in `direction`.
 */
function generateShuffledStones(
  rng: Rng,
  profile: RoundGenerationProfile,
  direction: TrailDirection,
  prev: ReverseTrailRound | null,
): readonly number[] {
  const { stoneCount, allowNegatives, closeSpacing, minValue, maxValue } = profile;
  const chosen = new Set<number>();

  if (allowNegatives) {
    const negLow = Math.min(-6, minValue);
    const posHigh = Math.max(6, maxValue);
    // Guarantee at least 2 negatives and 2 positives on 5-stone signed tiers so
    // sign-aware ordering (e.g. -12 < -4 < 3 < 9 < 15) is always exercised.
    const targetNegatives = stoneCount >= 5 ? 2 : 1;
    const targetPositives = stoneCount >= 5 ? 2 : 1;

    // Anchor a tight signed window when closeSpacing is active.
    const negAnchor = closeSpacing
      ? rng.nextIntRange(Math.max(negLow, -18), -3)
      : rng.nextIntRange(negLow, -2);
    chosen.add(negAnchor);

    while (Array.from(chosen).filter((v) => v < 0).length < targetNegatives) {
      const candidate = closeSpacing
        ? Math.max(negLow, Math.min(-1, negAnchor + rng.nextIntRange(-7, 8)))
        : rng.nextIntRange(negLow, 0);
      if (candidate < 0) chosen.add(candidate);
    }

    // Include a sign-mirror lure (e.g., +|negAnchor| ± 2) for extra inhibition load.
    const mirrorSeed = Math.max(
      1,
      Math.min(posHigh, Math.abs(negAnchor) + rng.nextIntRange(-2, 3)),
    );
    chosen.add(mirrorSeed);

    while (Array.from(chosen).filter((v) => v > 0).length < targetPositives) {
      const candidate = closeSpacing
        ? Math.max(1, Math.min(posHigh, mirrorSeed + rng.nextIntRange(-6, 7)))
        : rng.nextIntRange(1, posHigh + 1);
      if (candidate > 0) chosen.add(candidate);
    }

    // Fill remaining slot(s) from the full signed range.
    let guard = 0;
    while (chosen.size < stoneCount && guard < 64) {
      guard += 1;
      const candidate = rng.nextIntRange(negLow, posHigh + 1);
      chosen.add(candidate);
    }
  } else if (closeSpacing) {
    const span = Math.min(12, Math.max(stoneCount + 3, maxValue - minValue));
    const windowLow = rng.nextIntRange(minValue, Math.max(minValue + 1, maxValue - span + 1));
    const windowHigh = Math.min(maxValue, windowLow + span);
    let guard = 0;
    while (chosen.size < stoneCount && guard < 64) {
      guard += 1;
      chosen.add(rng.nextIntRange(windowLow, windowHigh + 1));
    }
  } else {
    let guard = 0;
    while (chosen.size < stoneCount && guard < 64) {
      guard += 1;
      chosen.add(rng.nextIntRange(minValue, maxValue + 1));
    }
  }

  // Deterministic fill fallback if narrow range caused collisions.
  let fill = minValue;
  while (chosen.size < stoneCount) {
    if (!chosen.has(fill)) chosen.add(fill);
    fill += 1;
  }

  const values = Array.from(chosen);
  const expectedOrder = sortStonesForDirection(values, direction);
  let shuffled = rng.shuffle(values);

  // Never serve stones already sorted in the target direction (or identical to
  // the prior round's exact display sequence).
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const isTargetSorted = sameSequence(shuffled, expectedOrder);
    const isSameAsPrev = prev !== null && sameSequence(shuffled, prev.stones);
    if (!isTargetSorted && !isSameAsPrev) break;
    shuffled = rng.shuffle(values);
  }

  if (sameSequence(shuffled, expectedOrder)) {
    const adjusted = [...shuffled];
    const lastIdx = adjusted.length - 1;
    const tmp = adjusted[0];
    adjusted[0] = adjusted[lastIdx];
    adjusted[lastIdx] = tmp;
    return adjusted;
  }

  return shuffled;
}

function buildRound(
  rng: Rng,
  roundIndex: number,
  direction: TrailDirection,
  profile: RoundGenerationProfile,
  timeLimitMs: number,
  prev: ReverseTrailRound | null,
): ReverseTrailRound {
  const stones = generateShuffledStones(rng, profile, direction, prev);
  const expectedOrder = sortStonesForDirection(stones, direction);
  const oppositeFirstStone = expectedOrder[expectedOrder.length - 1];
  const trialKind: TrialKind =
    prev === null ? 'opening' : prev.direction === direction ? 'stay' : 'switch';

  return {
    index: roundIndex,
    direction,
    stones,
    expectedOrder,
    oppositeFirstStone,
    trialKind,
    isDirectionFlip: trialKind === 'switch',
    isDirectionStay: trialKind === 'stay',
    includesNegatives: stones.some((n) => n < 0),
    timeLimitMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveReverseTrailRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly ReverseTrailRound[],
): ReverseTrailRound {
  const stepCfg = getReverseTrailAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const direction = pickNextDirection(rng, roundIndex, stepCfg.flipRate, previousRounds);
  return buildRound(rng, roundIndex, direction, stepCfg, stepCfg.roundLimitMs, prev);
}

/**
 * Deterministic seeded generator for a full session of Reverse Trail rounds.
 */
export function generateReverseTrailSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly ReverseTrailRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: ReverseTrailRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const prev = rounds[rounds.length - 1] ?? null;
    const direction = pickNextDirection(rng, i, config.flipRate, rounds);
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(4800, Math.round(config.roundLimitMs * paceScale));
    rounds.push(buildRound(rng, i, direction, config, timeLimitMs, prev));
  }

  return { config, rounds };
}

export function createEmptyStats(): ReverseTrailSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    perseverationErrors: 0,
    switchCorrect: 0,
    switchTotal: 0,
    stayCorrect: 0,
    stayTotal: 0,
    stonesCleared: 0,
    streak: 0,
    bestStreak: 0,
    roundTimesMs: [],
    switchCorrectRoundTimesMs: [],
    stayCorrectRoundTimesMs: [],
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

export function computePointsForClearedRound(
  round: ReverseTrailRound,
  roundMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - roundMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const stoneBonus = (round.stones.length - 3) * 20;
  const speedBonus = Math.round(remainingRatio * 70);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const flipBonus = round.isDirectionFlip ? 30 : 0;
  const negativeBonus = round.includesNegatives ? 20 : 0;
  return base + stoneBonus + speedBonus + streakBonus + flipBonus + negativeBonus;
}

export interface ReverseTrailSessionSummary {
  readonly accuracy: number;
  readonly switchAccuracy: number | null;
  readonly stayAccuracy: number | null;
  readonly perseverationErrors: number;
  readonly meanRoundMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: ReverseTrailSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): ReverseTrailSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const switchAccuracy =
    stats.switchTotal > 0 ? clamp01(stats.switchCorrect / stats.switchTotal) : null;
  const stayAccuracy =
    stats.stayTotal > 0 ? clamp01(stats.stayCorrect / stats.stayTotal) : null;
  const meanRoundMs = meanOf(stats.roundTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      switchAccuracy,
      stayAccuracy,
      perseverationErrors: stats.perseverationErrors,
      meanRoundMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanRoundMs === null
      ? 0
      : clamp01(1 - (meanRoundMs - 1400) / Math.max(1800, config.roundLimitMs - 1400));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;
  const switchScore = switchAccuracy ?? accuracy;

  const normalizedResult = clamp01(
    accuracy * 0.56 + switchScore * 0.2 + speedScore * 0.14 + streakScore * 0.1,
  );

  return {
    accuracy,
    switchAccuracy,
    stayAccuracy,
    perseverationErrors: stats.perseverationErrors,
    meanRoundMs,
    normalizedResult,
  };
}

export function createInitialReverseTrailState(): ReverseTrailState {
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
    tappedStones: [],
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createReverseTrailStaircase(),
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
  stats: ReverseTrailSessionStats,
  round: ReverseTrailRound,
  correct: boolean,
  timedOut: boolean,
  isPerseveration: boolean,
  stonesClearedThisRound: number,
  roundMs: number | null,
  pointsEarned: number,
): ReverseTrailSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const roundTimesMs =
    correct && roundMs !== null ? [...stats.roundTimesMs, roundMs] : stats.roundTimesMs;
  const switchCorrectRoundTimesMs =
    correct && roundMs !== null && round.isDirectionFlip
      ? [...stats.switchCorrectRoundTimesMs, roundMs]
      : stats.switchCorrectRoundTimesMs;
  const stayCorrectRoundTimesMs =
    correct && roundMs !== null && round.isDirectionStay
      ? [...stats.stayCorrectRoundTimesMs, roundMs]
      : stats.stayCorrectRoundTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    perseverationErrors: stats.perseverationErrors + (isPerseveration ? 1 : 0),
    switchCorrect: stats.switchCorrect + (round.isDirectionFlip && correct ? 1 : 0),
    switchTotal: stats.switchTotal + (round.isDirectionFlip ? 1 : 0),
    stayCorrect: stats.stayCorrect + (round.isDirectionStay && correct ? 1 : 0),
    stayTotal: stats.stayTotal + (round.isDirectionStay ? 1 : 0),
    stonesCleared: stats.stonesCleared + stonesClearedThisRound,
    streak: nextStreak,
    bestStreak: nextBestStreak,
    roundTimesMs,
    switchCorrectRoundTimesMs,
    stayCorrectRoundTimesMs,
  };
}

function adaptiveConfigFromLevel(
  baseConfig: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getReverseTrailAdaptiveLevel(level);
  return {
    ...baseConfig,
    stoneCount: stepCfg.stoneCount,
    flipRate: stepCfg.flipRate,
    allowNegatives: stepCfg.allowNegatives,
    closeSpacing: stepCfg.closeSpacing,
    minValue: stepCfg.minValue,
    maxValue: stepCfg.maxValue,
    roundLimitMs: stepCfg.roundLimitMs,
    challengeRating: computeReverseTrailAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function reverseTrailReducer(
  state: ReverseTrailState,
  action: ReverseTrailAction,
): ReverseTrailState {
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
      const freshStaircase = createReverseTrailStaircase(REVERSE_TRAIL_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly ReverseTrailRound[];
      if (isAdaptive) {
        const startStep = getReverseTrailAdaptiveLevel(freshStaircase.level);
        config = {
          ...baseConfig,
          stoneCount: startStep.stoneCount,
          flipRate: startStep.flipRate,
          allowNegatives: startStep.allowNegatives,
          closeSpacing: startStep.closeSpacing,
          minValue: startStep.minValue,
          maxValue: startStep.maxValue,
          roundLimitMs: startStep.roundLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveReverseTrailRound(action.seed, 0, freshStaircase.level, []),
        ];
      } else {
        const generated = generateReverseTrailSession(action.seed, state.difficulty);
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
        tappedStones: [],
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: freshStaircase,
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

    case 'tap-stone': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;
      if (!round.stones.includes(action.value)) return state;
      if (state.tappedStones.includes(action.value)) return state;

      const stepIndex = state.tappedStones.length;
      const expectedStone = round.expectedOrder[stepIndex];
      if (expectedStone === undefined) return state;

      if (action.value === expectedStone) {
        const nextTapped = [...state.tappedStones, action.value];
        const roundCompleted = nextTapped.length >= round.expectedOrder.length;
        if (!roundCompleted) {
          return {
            ...state,
            tappedStones: nextTapped,
            roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
          };
        }

        const roundMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
        const nextStreak = state.stats.streak + 1;
        const pointsEarned = computePointsForClearedRound(round, roundMs, nextStreak);
        const nextStaircase =
          state.difficulty === 'adaptive'
            ? stepReverseTrailStaircase(state.staircase, true)
            : state.staircase;
        const nextConfig =
          state.difficulty === 'adaptive'
            ? adaptiveConfigFromLevel(
                state.config,
                nextStaircase.level,
                state.adaptiveLevelsHistory,
              )
            : state.config;

        return {
          ...state,
          phase: 'feedback',
          tappedStones: nextTapped,
          config: nextConfig,
          staircase: nextStaircase,
          roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
          stats: recordRoundOutcome(
            state.stats,
            round,
            true,
            false,
            false,
            nextTapped.length,
            roundMs,
            pointsEarned,
          ),
          lastFeedback: {
            kind: 'correct',
            wrongStone: null,
            expectedStone,
            isPerseveration: false,
            pointsEarned,
            roundMs,
          },
        };
      }

      // Out-of-order stone triggers a crisp crimson miss and records a
      // perseveration error if the player tapped the opposite-direction first stone.
      const isPerseveration = isPerseverationTap(round, stepIndex, action.value);
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepReverseTrailStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigFromLevel(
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
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          false,
          false,
          isPerseveration,
          state.tappedStones.length,
          null,
          0,
        ),
        lastFeedback: {
          kind: 'wrong',
          wrongStone: action.value,
          expectedStone,
          isPerseveration,
          pointsEarned: 0,
          roundMs: null,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      const expectedStone =
        round.expectedOrder[state.tappedStones.length] ?? round.expectedOrder[0];
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepReverseTrailStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigFromLevel(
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
        roundRemainingMs: 0,
        stats: recordRoundOutcome(
          state.stats,
          round,
          false,
          true,
          false,
          state.tappedStones.length,
          null,
          0,
        ),
        lastFeedback: {
          kind: 'timeout',
          wrongStone: null,
          expectedStone,
          isPerseveration: false,
          pointsEarned: 0,
          roundMs: null,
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
        const nextAdaptiveRound = generateAdaptiveReverseTrailRound(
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
        tappedStones: [],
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
      const switchTotal = Math.max(2, Math.floor((total - 1) * 0.55));
      const stayTotal = Math.max(1, total - 1 - switchTotal);
      const switchCorrect = isWin ? switchTotal : 0;
      const stayCorrect = isWin ? stayTotal : Math.min(stayTotal, correct);
      const syntheticStats: ReverseTrailSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 210 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        perseverationErrors: isWin ? 0 : Math.max(1, Math.floor((total - correct) * 0.6)),
        switchCorrect,
        switchTotal,
        stayCorrect,
        stayTotal,
        stonesCleared: correct * state.config.stoneCount,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        roundTimesMs: isWin ? [2400, 2650, 2850] : [6100, 6800],
        switchCorrectRoundTimesMs: isWin ? [2750, 2900] : [],
        stayCorrectRoundTimesMs: isWin ? [2300, 2450] : [6100],
      };
      const forcedAdaptiveLevel = isWin ? REVERSE_TRAIL_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createReverseTrailStaircase(forcedAdaptiveLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigFromLevel(state.config, forcedAdaptiveLevel, [])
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
        forcedNormalized: isWin ? 0.95 : 0.15,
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
      return assertExhaustive(action, `${GAME_ID}:reverseTrailReducer`);
  }
}
