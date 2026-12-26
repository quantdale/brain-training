/**
 * Chrono Dial (`math-clock-delta`) — deterministic analog clock reading &
 * modular 12-hour time arithmetic engine.
 *
 * All clock positions are exact integer minutes modulo 720 (`0..719`), where
 * `0` represents `12:00` and `719` represents `11:59`. Every shift uses exact
 * Euclidean modulo `((startMin + deltaMin) % 720 + 720) % 720`, formatted cleanly
 * as `1:00`–`12:59`.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'math-clock-delta';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const DIAL_VIEWBOX_SIZE = 196;
export const MINUTES_PER_DIAL = 720;

export type DialStyle = 'full' | 'minimal';

export interface ClockTimeParts {
  /** 12-hour clock hour (`1..12`). */
  readonly hour: number;
  /** Minute within the hour (`0..59`). */
  readonly minute: number;
}

export interface ChronoRound {
  readonly index: number;
  /** Starting analog dial time in exact minutes modulo 720 (`0..719`). */
  readonly startMin: number;
  /** Non-zero signed shift in minutes (positive = forward, negative = backward). */
  readonly deltaMin: number;
  /** Exact target time in minutes modulo 720 (`0..719`). */
  readonly targetMin: number;
  /** Exactly 4 strictly distinct candidate clock times (in minutes modulo 720). */
  readonly choices: readonly number[];
  /** Index (`0..3`) of `targetMin` inside `choices`. */
  readonly correctIndex: number;
  /** Full 1–12 numerals on Tiers 0–3, minimalist 12/3/6/9 ticks on Tiers 4–6. */
  readonly dialStyle: DialStyle;
  /** True when the shift reaches or crosses the 12:00 clock boundary. */
  readonly crossesTwelve: boolean;
  /** Per-round countdown budget in milliseconds. */
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly minuteStep: number;
  readonly deltaMinuteStep: number;
  readonly minAbsDelta: number;
  readonly maxAbsDelta: number;
  readonly allowBackward: boolean;
  readonly preferCrossTwelve: boolean;
  readonly dialStyle: DialStyle;
  readonly tightLures: boolean;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenMin: number | null;
  readonly targetMin: number;
  readonly stepText: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface ChronoSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly backwardCorrect: number;
  readonly backwardTotal: number;
  readonly crossTwelveCorrect: number;
  readonly crossTwelveTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type ChronoDialPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface ChronoAdaptiveLevelConfig {
  readonly level: number;
  readonly minuteStep: number;
  readonly deltaMinuteStep: number;
  readonly minAbsDelta: number;
  readonly maxAbsDelta: number;
  readonly allowBackward: boolean;
  readonly preferCrossTwelve: boolean;
  readonly dialStyle: DialStyle;
  readonly tightLures: boolean;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const CHRONO_ADAPTIVE_START_LEVEL = 2;

export const CHRONO_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-tier 2-up / 1-down adaptive staircase (levels 0..6) for Chrono Dial.
 *
 * - Levels 0..3 render full 1–12 numerals; Levels 4..6 switch to the minimalist
 *   12/3/6/9 cardinal dial.
 * - Levels 5..6 introduce 1-minute precision shifts and tight ±5m / ±1h lures.
 */
export const CHRONO_ADAPTIVE_LEVELS: readonly ChronoAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    minuteStep: 15,
    deltaMinuteStep: 15,
    minAbsDelta: 15,
    maxAbsDelta: 45,
    allowBackward: false,
    preferCrossTwelve: false,
    dialStyle: 'full',
    tightLures: false,
    roundTimeMs: 11000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    minuteStep: 5,
    deltaMinuteStep: 5,
    minAbsDelta: 15,
    maxAbsDelta: 90,
    allowBackward: false,
    preferCrossTwelve: false,
    dialStyle: 'full',
    tightLures: false,
    roundTimeMs: 10500,
    challengeRating: 0.3,
  },
  {
    level: 2,
    minuteStep: 5,
    deltaMinuteStep: 5,
    minAbsDelta: 20,
    maxAbsDelta: 105,
    allowBackward: true,
    preferCrossTwelve: false,
    dialStyle: 'full',
    tightLures: false,
    roundTimeMs: 10000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    minuteStep: 5,
    deltaMinuteStep: 5,
    minAbsDelta: 35,
    maxAbsDelta: 165,
    allowBackward: true,
    preferCrossTwelve: true,
    dialStyle: 'full',
    tightLures: false,
    roundTimeMs: 9500,
    challengeRating: 0.62,
  },
  {
    level: 4,
    minuteStep: 5,
    deltaMinuteStep: 5,
    minAbsDelta: 45,
    maxAbsDelta: 230,
    allowBackward: true,
    preferCrossTwelve: true,
    dialStyle: 'minimal',
    tightLures: false,
    roundTimeMs: 9000,
    challengeRating: 0.76,
  },
  {
    level: 5,
    minuteStep: 5,
    deltaMinuteStep: 1,
    minAbsDelta: 40,
    maxAbsDelta: 265,
    allowBackward: true,
    preferCrossTwelve: true,
    dialStyle: 'minimal',
    tightLures: true,
    roundTimeMs: 8500,
    challengeRating: 0.88,
  },
  {
    level: 6,
    minuteStep: 5,
    deltaMinuteStep: 1,
    minAbsDelta: 65,
    maxAbsDelta: 345,
    allowBackward: true,
    preferCrossTwelve: true,
    dialStyle: 'minimal',
    tightLures: true,
    roundTimeMs: 7800,
    challengeRating: 1.0,
  },
]);

export interface ChronoDialState {
  readonly phase: ChronoDialPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly ChronoRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: ChronoSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type ChronoDialAction =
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
  | { readonly type: 'answer'; readonly choiceMin: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

/**
 * Exact non-negative modulo-720 normalization (`0..719`), where `0` is `12:00`
 * and `719` is `11:59`.
 */
export function normalizeClockMinutes(totalMinutes: number): number {
  const truncated = Math.trunc(totalMinutes);
  return ((truncated % MINUTES_PER_DIAL) + MINUTES_PER_DIAL) % MINUTES_PER_DIAL;
}

/** Convert 12-hour `(hour, minute)` coordinates into exact minutes modulo 720. */
export function toClockMinutes(hour: number, minute: number): number {
  const h = ((Math.trunc(hour) % 12) + 12) % 12;
  return normalizeClockMinutes(h * 60 + Math.trunc(minute));
}

/** Split exact minutes modulo 720 into 12-hour `{ hour: 1..12, minute: 0..59 }`. */
export function splitClockMinutes(clockMin: number): ClockTimeParts {
  const norm = normalizeClockMinutes(clockMin);
  const rawHour = Math.floor(norm / 60);
  return {
    hour: rawHour === 0 ? 12 : rawHour,
    minute: norm % 60,
  };
}

/** Format exact minutes modulo 720 cleanly as `1:00`–`12:59`. */
export function formatClockTime(clockMin: number): string {
  const { hour, minute } = splitClockMinutes(clockMin);
  return `${hour}:${String(minute).padStart(2, '0')}`;
}

/** Exact modulo-720 time shift: `((startMin + deltaMin) % 720 + 720) % 720`. */
export function applyTimeDelta(startMin: number, deltaMin: number): number {
  return normalizeClockMinutes(startMin + deltaMin);
}

/**
 * Exact hour hand angle in degrees clockwise from 12 o'clock, smoothly
 * interpolated by `(minute / 60) * 30°`.
 */
export function hourHandAngleDeg(clockMin: number): number {
  const norm = normalizeClockMinutes(clockMin);
  const hour12 = Math.floor(norm / 60);
  const minute = norm % 60;
  return hour12 * 30 + (minute / 60) * 30;
}

/** Exact minute hand angle in degrees clockwise from 12 o'clock (`minute * 6°`). */
export function minuteHandAngleDeg(clockMin: number): number {
  const norm = normalizeClockMinutes(clockMin);
  return (norm % 60) * 6;
}

/**
 * Returns `true` when applying `deltaMin` from `startMin` reaches or crosses
 * the 12:00 dial boundary (`0` / `720`).
 */
export function crossesTwelveBoundary(startMin: number, deltaMin: number): boolean {
  const normStart = normalizeClockMinutes(startMin);
  if (deltaMin > 0) {
    return normStart > 0 && normStart + deltaMin >= MINUTES_PER_DIAL;
  }
  if (deltaMin < 0) {
    return normStart + deltaMin < 0;
  }
  return false;
}

/**
 * Format signed shift for the prominent stage delta badge:
 * e.g. `+ 45 min`, `+ 1 hr 35 min`, `− 50 min`, `− 2 hr 25 min`.
 */
export function formatDeltaBadge(deltaMin: number): string {
  const sign = deltaMin < 0 ? '−' : '+';
  const abs = Math.abs(Math.trunc(deltaMin));
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  if (hours > 0 && minutes > 0) {
    return `${sign} ${hours} hr ${minutes} min`;
  }
  if (hours > 0) {
    return `${sign} ${hours} hr`;
  }
  return `${sign} ${minutes} min`;
}

/** Compact delta magnitude string (`45m`, `1h 35m`, `2h`) for equation readouts. */
export function formatDeltaCompact(deltaMin: number): string {
  const abs = Math.abs(Math.trunc(deltaMin));
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}m`;
}

/**
 * Build concise post-round calculation readout:
 * e.g. `2:45 + 1h 35m = 4:20` or `12:20 − 35m = 11:45`.
 */
export function formatClockStepExplanation(
  startMin: number,
  deltaMin: number,
  targetMin: number,
): string {
  const op = deltaMin < 0 ? '−' : '+';
  return `${formatClockTime(startMin)} ${op} ${formatDeltaCompact(deltaMin)} = ${formatClockTime(targetMin)}`;
}

export function getChronoAdaptiveLevel(level: number): ChronoAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(CHRONO_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return CHRONO_ADAPTIVE_LEVELS[clamped];
}

export function createChronoStaircase(initialLevel = CHRONO_ADAPTIVE_START_LEVEL): StaircaseState {
  return createStaircaseState(initialLevel, CHRONO_STAIRCASE_CONFIG);
}

/** 2-up / 1-down staircase step delegating directly to `@/sdk/adaptive`. */
export function stepChronoAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeChronoAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getChronoAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getChronoAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy': {
      const tier = getChronoAdaptiveLevel(0);
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: tier.roundTimeMs,
        minuteStep: tier.minuteStep,
        deltaMinuteStep: tier.deltaMinuteStep,
        minAbsDelta: tier.minAbsDelta,
        maxAbsDelta: tier.maxAbsDelta,
        allowBackward: tier.allowBackward,
        preferCrossTwelve: tier.preferCrossTwelve,
        dialStyle: tier.dialStyle,
        tightLures: tier.tightLures,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    }
    case 'normal': {
      const tier = getChronoAdaptiveLevel(2);
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: tier.roundTimeMs,
        minuteStep: tier.minuteStep,
        deltaMinuteStep: tier.deltaMinuteStep,
        minAbsDelta: tier.minAbsDelta,
        maxAbsDelta: tier.maxAbsDelta,
        allowBackward: tier.allowBackward,
        preferCrossTwelve: tier.preferCrossTwelve,
        dialStyle: tier.dialStyle,
        tightLures: tier.tightLures,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    }
    case 'hard': {
      const tier = getChronoAdaptiveLevel(4);
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: tier.roundTimeMs,
        minuteStep: tier.minuteStep,
        deltaMinuteStep: tier.deltaMinuteStep,
        minAbsDelta: tier.minAbsDelta,
        maxAbsDelta: tier.maxAbsDelta,
        allowBackward: tier.allowBackward,
        preferCrossTwelve: tier.preferCrossTwelve,
        dialStyle: tier.dialStyle,
        tightLures: tier.tightLures,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    }
    case 'expert': {
      const tier = getChronoAdaptiveLevel(6);
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: tier.roundTimeMs,
        minuteStep: tier.minuteStep,
        deltaMinuteStep: tier.deltaMinuteStep,
        minAbsDelta: tier.minAbsDelta,
        maxAbsDelta: tier.maxAbsDelta,
        allowBackward: tier.allowBackward,
        preferCrossTwelve: tier.preferCrossTwelve,
        dialStyle: tier.dialStyle,
        tightLures: tier.tightLures,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    }
    case 'adaptive': {
      const start = getChronoAdaptiveLevel(CHRONO_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: start.roundTimeMs,
        minuteStep: start.minuteStep,
        deltaMinuteStep: start.deltaMinuteStep,
        minAbsDelta: start.minAbsDelta,
        maxAbsDelta: start.maxAbsDelta,
        allowBackward: start.allowBackward,
        preferCrossTwelve: start.preferCrossTwelve,
        dialStyle: start.dialStyle,
        tightLures: start.tightLures,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

interface GenerationBounds {
  readonly minuteStep: number;
  readonly deltaMinuteStep: number;
  readonly minAbsDelta: number;
  readonly maxAbsDelta: number;
  readonly allowBackward: boolean;
  readonly preferCrossTwelve: boolean;
  readonly dialStyle: DialStyle;
  readonly tightLures: boolean;
  readonly roundTimeMs: number;
}

function roundSignature(startMin: number, deltaMin: number): string {
  return `${startMin}:${deltaMin}`;
}

function shuffleWithRng<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = rng.nextIntRange(0, i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Pick plausible hour-carry, sign-flip, and minute-tick distractors that are
 * strictly distinct from `targetMin` and from each other.
 */
function buildChoicesForRound(
  rng: Rng,
  startMin: number,
  deltaMin: number,
  targetMin: number,
  bounds: GenerationBounds,
): { readonly choices: readonly number[]; readonly correctIndex: number } {
  const distractors: number[] = [];
  const seen = new Set<number>([targetMin]);

  const tryAdd = (candidate: number): boolean => {
    const norm = normalizeClockMinutes(candidate);
    if (seen.has(norm)) return false;
    seen.add(norm);
    distractors.push(norm);
    return true;
  };

  // 1. Plausible hour-carry / borrow error (±60 min — most common mental-clock mistake).
  const hourCarryOffsets = rng.next() < 0.5 ? [-60, 60] : [60, -60];
  tryAdd(targetMin + hourCarryOffsets[0]);

  // 2. Plausible sign-flip lure (applying the opposite direction from startMin),
  //    avoiding repeating startMin or matching an existing choice.
  const signFlip = applyTimeDelta(startMin, -deltaMin);
  const useSignFlip =
    signFlip !== startMin &&
    signFlip !== targetMin &&
    (bounds.allowBackward ? rng.next() < 0.72 : rng.next() < 0.45);
  if (useSignFlip && distractors.length < 3) {
    tryAdd(signFlip);
  }

  // 3. Minute-tick and secondary hour-carry lures tailored to tier precision.
  const tickLurePool: number[] =
    bounds.minuteStep >= 15
      ? shuffleWithRng(rng, [-15, 15, -30, 30, hourCarryOffsets[1], -45, 45])
      : bounds.tightLures
        ? shuffleWithRng(rng, [-5, 5, hourCarryOffsets[1], -10, 10, -55, 55, -65, 65])
        : shuffleWithRng(rng, [-10, 10, -5, 5, hourCarryOffsets[1], -15, 15, -65, 65]);

  for (const offset of tickLurePool) {
    if (distractors.length >= 3) break;
    tryAdd(targetMin + offset);
  }

  // 4. Deterministic fallback offsets guaranteeing 4 distinct choices in all cases.
  const fallbackOffsets = [120, -120, 20, -20, 25, -25, 35, -35, 75, -75, 1, -1];
  for (const offset of fallbackOffsets) {
    if (distractors.length >= 3) break;
    tryAdd(targetMin + offset);
  }

  const choices = shuffleWithRng(rng, [targetMin, distractors[0], distractors[1], distractors[2]]);
  const correctIndex = choices.indexOf(targetMin);
  return { choices, correctIndex };
}

/**
 * Pick a signed minute delta within `[minAbsDelta, maxAbsDelta]`, avoiding
 * trivial exact-hour multiples so every round exercises minute arithmetic.
 */
function pickSignedDelta(
  rng: Rng,
  bounds: GenerationBounds,
  forceSign: 1 | -1 | null,
): number {
  // On 1-min tiers (levels 5-6), mix ~55% 1-min precision shifts with ~45% 5-min shifts.
  const effectiveStep =
    bounds.deltaMinuteStep === 1 && rng.next() < 0.45 ? 5 : bounds.deltaMinuteStep;

  const candidates: number[] = [];
  for (let d = bounds.minAbsDelta; d <= bounds.maxAbsDelta; d += 1) {
    if (d % effectiveStep !== 0) continue;
    if (d % 60 === 0) continue;
    if (bounds.deltaMinuteStep === 1 && effectiveStep === 1 && d % 5 === 0) continue;
    candidates.push(d);
  }

  const mag =
    candidates.length > 0
      ? rng.pick(candidates)
      : Math.max(effectiveStep, Math.round(bounds.minAbsDelta / effectiveStep) * effectiveStep);

  let sign: 1 | -1 = 1;
  if (bounds.allowBackward) {
    sign = forceSign ?? (rng.next() < 0.5 ? -1 : 1);
  }
  return sign * mag;
}

/**
 * Pick a starting analog time aligned cleanly to `minuteStep` (`15` or `5`),
 * biasing toward 12:00-crossing starts when `preferCrossTwelve` is enabled.
 */
function pickStartMinutes(
  rng: Rng,
  deltaMin: number,
  bounds: GenerationBounds,
  requireCrossTwelve: boolean,
  usedSignatures: ReadonlySet<string>,
): number {
  const step = Math.max(1, bounds.minuteStep);
  const allStarts: number[] = [];
  for (let m = 0; m < MINUTES_PER_DIAL; m += step) {
    // Avoid `12:00` when delta is small on higher tiers so hands stay interesting.
    allStarts.push(m);
  }

  const crossing = allStarts.filter(
    (start) =>
      crossesTwelveBoundary(start, deltaMin) && !usedSignatures.has(roundSignature(start, deltaMin)),
  );
  if (requireCrossTwelve && crossing.length > 0) {
    return rng.pick(crossing);
  }

  const fresh = allStarts.filter((start) => !usedSignatures.has(roundSignature(start, deltaMin)));
  if (fresh.length > 0) {
    return rng.pick(fresh);
  }

  return rng.pick(allStarts);
}

function generateSingleRound(
  rng: Rng,
  index: number,
  bounds: GenerationBounds,
  usedSignatures: ReadonlySet<string>,
  forceSign: 1 | -1 | null = null,
  forceCrossTwelve = false,
): ChronoRound {
  const deltaMin = pickSignedDelta(rng, bounds, forceSign);
  const shouldCross =
    forceCrossTwelve || (bounds.preferCrossTwelve && rng.next() < 0.65);
  const startMin = pickStartMinutes(rng, deltaMin, bounds, shouldCross, usedSignatures);
  const targetMin = applyTimeDelta(startMin, deltaMin);
  const { choices, correctIndex } = buildChoicesForRound(
    rng,
    startMin,
    deltaMin,
    targetMin,
    bounds,
  );

  return {
    index,
    startMin,
    deltaMin,
    targetMin,
    choices,
    correctIndex,
    dialStyle: bounds.dialStyle,
    crossesTwelve: crossesTwelveBoundary(startMin, deltaMin),
    timeLimitMs: bounds.roundTimeMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveChronoRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly ChronoRound[],
): ChronoRound {
  const stepCfg = getChronoAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const usedSignatures = new Set(previousRounds.map((r) => roundSignature(r.startMin, r.deltaMin)));

  // Balance forward and backward signs smoothly when backward shifts are active.
  let forceSign: 1 | -1 | null = null;
  if (stepCfg.allowBackward && previousRounds.length >= 2) {
    const last1 = previousRounds[previousRounds.length - 1];
    const last2 = previousRounds[previousRounds.length - 2];
    if (last1.deltaMin < 0 && last2.deltaMin < 0) {
      forceSign = 1;
    } else if (last1.deltaMin > 0 && last2.deltaMin > 0) {
      forceSign = -1;
    }
  }

  return generateSingleRound(rng, roundIndex, stepCfg, usedSignatures, forceSign);
}

/**
 * Deterministic seeded generator for a full session of Chrono Dial rounds.
 */
export function generateChronoSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly ChronoRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: ChronoRound[] = [];
  const usedSignatures = new Set<string>();

  // Balanced forward/backward plan when backward shifts are unlocked.
  const signPlan: (1 | -1)[] = [];
  if (config.allowBackward) {
    const backwardCount = Math.floor(config.rounds / 2);
    for (let i = 0; i < config.rounds; i += 1) {
      signPlan.push(i < backwardCount ? -1 : 1);
    }
    const shuffled = shuffleWithRng(rng, signPlan);
    signPlan.splice(0, signPlan.length, ...shuffled);
  } else {
    for (let i = 0; i < config.rounds; i += 1) {
      signPlan.push(1);
    }
  }

  for (let i = 0; i < config.rounds; i += 1) {
    const forceCross = config.preferCrossTwelve && i % 2 === 1;
    const round = generateSingleRound(rng, i, config, usedSignatures, signPlan[i], forceCross);
    usedSignatures.add(roundSignature(round.startMin, round.deltaMin));
    rounds.push(round);
  }

  return { config, rounds };
}

export function createEmptyStats(): ChronoSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    backwardCorrect: 0,
    backwardTotal: 0,
    crossTwelveCorrect: 0,
    crossTwelveTotal: 0,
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
  round: ChronoRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const backwardBonus = round.deltaMin < 0 ? 20 : 0;
  const crossTwelveBonus = round.crossesTwelve ? 20 : 0;
  const minimalDialBonus = round.dialStyle === 'minimal' ? 15 : 0;
  return base + speedBonus + streakBonus + backwardBonus + crossTwelveBonus + minimalDialBonus;
}

export interface ChronoSessionSummary {
  readonly accuracy: number;
  readonly backwardAccuracy: number | null;
  readonly crossTwelveAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: ChronoSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): ChronoSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const backwardAccuracy =
    stats.backwardTotal > 0 ? stats.backwardCorrect / stats.backwardTotal : null;
  const crossTwelveAccuracy =
    stats.crossTwelveTotal > 0 ? stats.crossTwelveCorrect / stats.crossTwelveTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      backwardAccuracy,
      crossTwelveAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 1100) / Math.max(1200, config.roundTimeMs - 1100));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.74 + speedScore * 0.16 + streakScore * 0.1);

  return {
    accuracy,
    backwardAccuracy,
    crossTwelveAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialChronoDialState(): ChronoDialState {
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
    staircase: createChronoStaircase(CHRONO_ADAPTIVE_START_LEVEL),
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
  stats: ChronoSessionStats,
  round: ChronoRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): ChronoSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const isBackward = round.deltaMin < 0;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    backwardCorrect: stats.backwardCorrect + (isBackward && correct ? 1 : 0),
    backwardTotal: stats.backwardTotal + (isBackward ? 1 : 0),
    crossTwelveCorrect: stats.crossTwelveCorrect + (round.crossesTwelve && correct ? 1 : 0),
    crossTwelveTotal: stats.crossTwelveTotal + (round.crossesTwelve ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  history: readonly number[],
): DifficultyConfig {
  const stepCfg = getChronoAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    minuteStep: stepCfg.minuteStep,
    deltaMinuteStep: stepCfg.deltaMinuteStep,
    minAbsDelta: stepCfg.minAbsDelta,
    maxAbsDelta: stepCfg.maxAbsDelta,
    allowBackward: stepCfg.allowBackward,
    preferCrossTwelve: stepCfg.preferCrossTwelve,
    dialStyle: stepCfg.dialStyle,
    tightLures: stepCfg.tightLures,
    challengeRating: computeChronoAdaptiveChallengeRating(nextLevel, history),
  };
}

export function chronoDialReducer(
  state: ChronoDialState,
  action: ChronoDialAction,
): ChronoDialState {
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
      const startStaircase = createChronoStaircase(CHRONO_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly ChronoRound[];

      if (isAdaptive) {
        const startStep = getChronoAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          minuteStep: startStep.minuteStep,
          deltaMinuteStep: startStep.deltaMinuteStep,
          minAbsDelta: startStep.minAbsDelta,
          maxAbsDelta: startStep.maxAbsDelta,
          allowBackward: startStep.allowBackward,
          preferCrossTwelve: startStep.preferCrossTwelve,
          dialStyle: startStep.dialStyle,
          tightLures: startStep.tightLures,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveChronoRound(action.seed, 0, startStaircase.level, [])];
      } else {
        const generated = generateChronoSession(action.seed, state.difficulty);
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
        staircase: startStaircase,
        adaptiveLevelsHistory: isAdaptive ? [startStaircase.level] : [],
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
      const chosenNorm = normalizeClockMinutes(action.choiceMin);
      const isCorrect = chosenNorm === round.targetMin;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepChronoAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase.level, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(state.stats, round, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenMin: chosenNorm,
          targetMin: round.targetMin,
          stepText: formatClockStepExplanation(round.startMin, round.deltaMin, round.targetMin),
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
          ? stepChronoAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, nextStaircase.level, state.adaptiveLevelsHistory)
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenMin: null,
          targetMin: round.targetMin,
          stepText: formatClockStepExplanation(round.startMin, round.deltaMin, round.targetMin),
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
        const nextAdaptiveRound = generateAdaptiveChronoRound(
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.15));
      const half = Math.floor(total / 2);
      const syntheticStats: ChronoSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 185 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        backwardCorrect: isWin ? half : 0,
        backwardTotal: half,
        crossTwelveCorrect: isWin ? half : 0,
        crossTwelveTotal: half,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1650, 1820, 1940] : [6400, 7100],
      };

      const forcedLevel = isWin ? CHRONO_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStepCfg = getChronoAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStepCfg.roundTimeMs,
              minuteStep: forcedStepCfg.minuteStep,
              deltaMinuteStep: forcedStepCfg.deltaMinuteStep,
              minAbsDelta: forcedStepCfg.minAbsDelta,
              maxAbsDelta: forcedStepCfg.maxAbsDelta,
              allowBackward: forcedStepCfg.allowBackward,
              preferCrossTwelve: forcedStepCfg.preferCrossTwelve,
              dialStyle: forcedStepCfg.dialStyle,
              tightLures: forcedStepCfg.tightLures,
              challengeRating: forcedStepCfg.challengeRating,
            }
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase:
          state.difficulty === 'adaptive'
            ? createChronoStaircase(forcedLevel)
            : state.staircase,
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
      return assertExhaustive(action, `${GAME_ID}:chronoDialReducer`);
  }
}
