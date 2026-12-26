/**
 * Glyph Shift — deterministic Number-Letter Task Switching engine
 * (Rogers & Monsell, 1995).
 *
 * Each trial illuminates one quadrant of a 2×2 Aurora grid with an unambiguous
 * letter–number pair (vowels A/E/U, consonants G/K/M/R/T; digits 2–9):
 *  - Top half (`top-left`, `top-right`) -> judge LETTER (Vowel = Left, Consonant = Right).
 *  - Bottom half (`bottom-left`, `bottom-right`) -> judge NUMBER (Odd = Left, Even = Right).
 *
 * Tracks explicit Switch vs Stay trial accuracy & correct reaction times to
 * compute Rogers & Monsell switch cost (`meanSwitchCorrectRt - meanStayCorrectRt`),
 * and drives a real 7-level 3-up/1-down adaptive staircase via `@/sdk/adaptive`.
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

export const GAME_ID = 'flexibility-number-letter';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

/** Unambiguous symbol pools (zero O/0 or I/1 visual confusion). */
export const VOWELS = ['A', 'E', 'U'] as const;
export const CONSONANTS = ['G', 'K', 'M', 'R', 'T'] as const;
export const ODD_DIGITS = ['3', '5', '7', '9'] as const;
export const EVEN_DIGITS = ['2', '4', '6', '8'] as const;

export type GlyphVowel = (typeof VOWELS)[number];
export type GlyphConsonant = (typeof CONSONANTS)[number];
export type GlyphLetter = GlyphVowel | GlyphConsonant;
export type GlyphDigit = (typeof ODD_DIGITS)[number] | (typeof EVEN_DIGITS)[number];

export type Quadrant = 'top-left' | 'top-right' | 'bottom-right' | 'bottom-left';
export type TaskRule = 'letter' | 'number';
export type ResponseSide = 'left' | 'right';
export type TrialKind = 'opening' | 'stay' | 'switch';
export type ScheduleMode = 'clockwise' | 'random';

export const CLOCKWISE_QUADRANTS: readonly Quadrant[] = [
  'top-left',
  'top-right',
  'bottom-right',
  'bottom-left',
] as const;

const TOP_QUADRANTS: readonly Quadrant[] = ['top-left', 'top-right'] as const;
const BOTTOM_QUADRANTS: readonly Quadrant[] = ['bottom-left', 'bottom-right'] as const;

export interface GlyphShiftRound {
  readonly index: number;
  readonly quadrant: Quadrant;
  readonly rule: TaskRule;
  readonly letter: GlyphLetter;
  readonly digit: GlyphDigit;
  readonly pairLabel: string;
  readonly expectedSide: ResponseSide;
  /** Whether the active-half rule changed from the immediately preceding trial. */
  readonly trialKind: TrialKind;
  readonly isSwitch: boolean;
  readonly isStay: boolean;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly scheduleMode: ScheduleMode;
  readonly switchRate: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenSide: ResponseSide | null;
  readonly expectedSide: ResponseSide;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface GlyphShiftSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly switchCorrect: number;
  readonly switchTotal: number;
  readonly stayCorrect: number;
  readonly stayTotal: number;
  readonly letterCorrect: number;
  readonly letterTotal: number;
  readonly numberCorrect: number;
  readonly numberTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly switchCorrectReactionTimesMs: readonly number[];
  readonly stayCorrectReactionTimesMs: readonly number[];
}

export type GlyphShiftPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface GlyphShiftAdaptiveLevelConfig {
  readonly level: number;
  readonly scheduleMode: ScheduleMode;
  readonly switchRate: number;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const GLYPH_SHIFT_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-tier 3-up / 1-down dynamic adaptive staircase for Glyph Shift.
 * Steps from predictable clockwise sweeps (levels 0–1) into progressively
 * faster, higher-frequency random task switches (levels 2–6).
 */
export const GLYPH_SHIFT_ADAPTIVE_LEVELS: readonly GlyphShiftAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    scheduleMode: 'clockwise',
    switchRate: 0.5,
    roundTimeMs: 3400,
    challengeRating: 0.16,
  },
  {
    level: 1,
    scheduleMode: 'clockwise',
    switchRate: 0.5,
    roundTimeMs: 2900,
    challengeRating: 0.30,
  },
  {
    level: 2,
    scheduleMode: 'random',
    switchRate: 0.35,
    roundTimeMs: 2600,
    challengeRating: 0.46,
  },
  {
    level: 3,
    scheduleMode: 'random',
    switchRate: 0.50,
    roundTimeMs: 2350,
    challengeRating: 0.62,
  },
  {
    level: 4,
    scheduleMode: 'random',
    switchRate: 0.60,
    roundTimeMs: 2100,
    challengeRating: 0.76,
  },
  {
    level: 5,
    scheduleMode: 'random',
    switchRate: 0.70,
    roundTimeMs: 1850,
    challengeRating: 0.88,
  },
  {
    level: 6,
    scheduleMode: 'random',
    switchRate: 0.78,
    roundTimeMs: 1650,
    challengeRating: 1.0,
  },
]);

export interface GlyphShiftState {
  readonly phase: GlyphShiftPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly GlyphShiftRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: GlyphShiftSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type GlyphShiftAction =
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
  | { readonly type: 'answer'; readonly side: ResponseSide; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function taskRuleForQuadrant(quadrant: Quadrant): TaskRule {
  return quadrant === 'top-left' || quadrant === 'top-right' ? 'letter' : 'number';
}

export function nextClockwiseQuadrant(quadrant: Quadrant): Quadrant {
  const idx = CLOCKWISE_QUADRANTS.indexOf(quadrant);
  return CLOCKWISE_QUADRANTS[(idx + 1) % CLOCKWISE_QUADRANTS.length];
}

export function sameRowSiblingQuadrant(quadrant: Quadrant): Quadrant {
  switch (quadrant) {
    case 'top-left':
      return 'top-right';
    case 'top-right':
      return 'top-left';
    case 'bottom-left':
      return 'bottom-right';
    case 'bottom-right':
      return 'bottom-left';
  }
}

export function oppositeSide(side: ResponseSide): ResponseSide {
  return side === 'left' ? 'right' : 'left';
}

export function isVowel(letter: string): boolean {
  return (VOWELS as readonly string[]).includes(letter);
}

export function isOddDigit(digit: string): boolean {
  return (ODD_DIGITS as readonly string[]).includes(digit);
}

export function expectedSideFor(
  quadrant: Quadrant,
  letter: GlyphLetter,
  digit: GlyphDigit,
): ResponseSide {
  const rule = taskRuleForQuadrant(quadrant);
  if (rule === 'letter') {
    return isVowel(letter) ? 'left' : 'right';
  }
  return isOddDigit(digit) ? 'left' : 'right';
}

export function createGlyphShiftStaircase(
  initialLevel = GLYPH_SHIFT_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '3-up-1-down',
    maxTier: GLYPH_SHIFT_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getGlyphShiftAdaptiveLevel(level: number): GlyphShiftAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(GLYPH_SHIFT_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return GLYPH_SHIFT_ADAPTIVE_LEVELS[clamped];
}

export function stepGlyphShiftStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeGlyphShiftAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getGlyphShiftAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getGlyphShiftAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 16,
        roundTimeMs: 3400,
        scheduleMode: 'clockwise',
        switchRate: 0.5,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 20,
        roundTimeMs: 2650,
        scheduleMode: 'clockwise',
        switchRate: 0.5,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 22,
        roundTimeMs: 2200,
        scheduleMode: 'random',
        switchRate: 0.55,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 24,
        roundTimeMs: 1800,
        scheduleMode: 'random',
        switchRate: 0.72,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 20,
        roundTimeMs: 2600,
        scheduleMode: 'random',
        switchRate: 0.35,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

interface NextPairResult {
  readonly letter: GlyphLetter;
  readonly digit: GlyphDigit;
  readonly expectedSide: ResponseSide;
}

/**
 * Draw an unambiguous letter–digit pair with balanced 50/50 vowel/consonant
 * and odd/even rates while avoiding back-to-back duplicate pairs and 3+
 * identical expected button taps in a row.
 */
function pickBalancedPair(
  rng: ReturnType<typeof createRng>,
  quadrant: Quadrant,
  prev: GlyphShiftRound | null,
  prev2: GlyphShiftRound | null,
): NextPairResult {
  const rule = taskRuleForQuadrant(quadrant);
  const avoidPrevSide =
    prev !== null && prev2 !== null && prev.expectedSide === prev2.expectedSide;

  let desiredSide: ResponseSide = rng.next() < 0.5 ? 'left' : 'right';
  if (avoidPrevSide && prev !== null && desiredSide === prev.expectedSide) {
    desiredSide = oppositeSide(prev.expectedSide);
  }

  let letter: GlyphLetter;
  let digit: GlyphDigit;
  if (rule === 'letter') {
    letter = desiredSide === 'left' ? rng.pick(VOWELS) : rng.pick(CONSONANTS);
    digit = rng.next() < 0.5 ? rng.pick(ODD_DIGITS) : rng.pick(EVEN_DIGITS);
  } else {
    digit = desiredSide === 'left' ? rng.pick(ODD_DIGITS) : rng.pick(EVEN_DIGITS);
    letter = rng.next() < 0.5 ? rng.pick(VOWELS) : rng.pick(CONSONANTS);
  }

  // Prevent an identical (letter, digit) pair repeating immediately.
  if (prev !== null && prev.letter === letter && prev.digit === digit) {
    if (rule === 'letter') {
      const pool = desiredSide === 'left' ? VOWELS : CONSONANTS;
      const alts = pool.filter((item) => item !== prev.letter);
      letter = alts.length > 0 ? rng.pick(alts) : letter;
    } else {
      const pool = desiredSide === 'left' ? ODD_DIGITS : EVEN_DIGITS;
      const alts = pool.filter((item) => item !== prev.digit);
      digit = alts.length > 0 ? rng.pick(alts) : digit;
    }
  }

  return {
    letter,
    digit,
    expectedSide: expectedSideFor(quadrant, letter, digit),
  };
}

/**
 * Choose the next quadrant so the pair always hops to a fresh quadrant.
 * Stay trials hop horizontally within the same half; Switch trials hop across
 * the horizontal midline to the opposite half.
 */
function pickNextQuadrant(
  rng: ReturnType<typeof createRng>,
  roundIndex: number,
  scheduleMode: ScheduleMode,
  switchRate: number,
  previousRounds: readonly GlyphShiftRound[],
): Quadrant {
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  if (roundIndex === 0 || prev === null) {
    return scheduleMode === 'clockwise' ? 'top-left' : rng.pick(CLOCKWISE_QUADRANTS);
  }
  if (scheduleMode === 'clockwise') {
    return nextClockwiseQuadrant(prev.quadrant);
  }

  // Cap streaks of >3 consecutive identical switch/stay transitions so every
  // random session produces clean switch-cost telemetry.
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

  let shouldSwitch = rng.next() < switchRate;
  if (sameTransitionRun >= 3) {
    shouldSwitch = lastKind === 'stay';
  }

  if (!shouldSwitch) {
    return sameRowSiblingQuadrant(prev.quadrant);
  }
  const oppositeRow = prev.rule === 'letter' ? BOTTOM_QUADRANTS : TOP_QUADRANTS;
  return rng.pick(oppositeRow);
}

function buildRound(
  roundIndex: number,
  quadrant: Quadrant,
  letter: GlyphLetter,
  digit: GlyphDigit,
  timeLimitMs: number,
  prev: GlyphShiftRound | null,
): GlyphShiftRound {
  const rule = taskRuleForQuadrant(quadrant);
  const trialKind: TrialKind =
    prev === null ? 'opening' : prev.rule === rule ? 'stay' : 'switch';
  return {
    index: roundIndex,
    quadrant,
    rule,
    letter,
    digit,
    pairLabel: `${letter} ${digit}`,
    expectedSide: expectedSideFor(quadrant, letter, digit),
    trialKind,
    isSwitch: trialKind === 'switch',
    isStay: trialKind === 'stay',
    timeLimitMs,
  };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 */
export function generateAdaptiveGlyphShiftRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly GlyphShiftRound[],
): GlyphShiftRound {
  const stepCfg = getGlyphShiftAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;

  const quadrant = pickNextQuadrant(
    rng,
    roundIndex,
    stepCfg.scheduleMode,
    stepCfg.switchRate,
    previousRounds,
  );
  const { letter, digit } = pickBalancedPair(rng, quadrant, prev, prev2);
  return buildRound(roundIndex, quadrant, letter, digit, stepCfg.roundTimeMs, prev);
}

/**
 * Deterministic seeded generator for a full session of Glyph Shift rounds.
 */
export function generateGlyphShiftSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly GlyphShiftRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: GlyphShiftRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const prev = rounds[rounds.length - 1] ?? null;
    const prev2 = rounds[rounds.length - 2] ?? null;

    const quadrant = pickNextQuadrant(
      rng,
      i,
      config.scheduleMode,
      config.switchRate,
      rounds,
    );
    const { letter, digit } = pickBalancedPair(rng, quadrant, prev, prev2);

    // Subtle pace tightening across Hard and Expert sessions.
    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(1350, Math.round(config.roundTimeMs * paceScale));
    rounds.push(buildRound(i, quadrant, letter, digit, timeLimitMs, prev));
  }

  return { config, rounds };
}

export function createEmptyStats(): GlyphShiftSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    switchCorrect: 0,
    switchTotal: 0,
    stayCorrect: 0,
    stayTotal: 0,
    letterCorrect: 0,
    letterTotal: 0,
    numberCorrect: 0,
    numberTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    switchCorrectReactionTimesMs: [],
    stayCorrectReactionTimesMs: [],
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
  round: GlyphShiftRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const switchBonus = round.isSwitch ? 30 : 0;
  return base + speedBonus + streakBonus + switchBonus;
}

export interface GlyphShiftSessionSummary {
  readonly accuracy: number;
  readonly switchAccuracy: number | null;
  readonly stayAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly meanSwitchCorrectRtMs: number | null;
  readonly meanStayCorrectRtMs: number | null;
  /** Rogers & Monsell switch cost: `meanSwitchCorrectRt - meanStayCorrectRt`. */
  readonly switchCostMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: GlyphShiftSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): GlyphShiftSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const switchAccuracy =
    stats.switchTotal > 0 ? stats.switchCorrect / stats.switchTotal : null;
  const stayAccuracy =
    stats.stayTotal > 0 ? stats.stayCorrect / stats.stayTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const meanSwitchCorrectRtMs = meanOf(stats.switchCorrectReactionTimesMs);
  const meanStayCorrectRtMs = meanOf(stats.stayCorrectReactionTimesMs);
  const switchCostMs =
    meanSwitchCorrectRtMs !== null && meanStayCorrectRtMs !== null
      ? meanSwitchCorrectRtMs - meanStayCorrectRtMs
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      switchAccuracy,
      stayAccuracy,
      meanReactionMs,
      meanSwitchCorrectRtMs,
      meanStayCorrectRtMs,
      switchCostMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 400) / Math.max(600, config.roundTimeMs - 400));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;
  const switchScore = switchAccuracy ?? accuracy;

  const normalizedResult = clamp01(
    accuracy * 0.58 + switchScore * 0.16 + speedScore * 0.16 + streakScore * 0.1,
  );

  return {
    accuracy,
    switchAccuracy,
    stayAccuracy,
    meanReactionMs,
    meanSwitchCorrectRtMs,
    meanStayCorrectRtMs,
    switchCostMs,
    normalizedResult,
  };
}

export function createInitialGlyphShiftState(): GlyphShiftState {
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
    staircase: createGlyphShiftStaircase(),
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
  stats: GlyphShiftSessionStats,
  round: GlyphShiftRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): GlyphShiftSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const switchCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isSwitch
      ? [...stats.switchCorrectReactionTimesMs, reactionMs]
      : stats.switchCorrectReactionTimesMs;
  const stayCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isStay
      ? [...stats.stayCorrectReactionTimesMs, reactionMs]
      : stats.stayCorrectReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    switchCorrect: stats.switchCorrect + (round.isSwitch && correct ? 1 : 0),
    switchTotal: stats.switchTotal + (round.isSwitch ? 1 : 0),
    stayCorrect: stats.stayCorrect + (round.isStay && correct ? 1 : 0),
    stayTotal: stats.stayTotal + (round.isStay ? 1 : 0),
    letterCorrect: stats.letterCorrect + (round.rule === 'letter' && correct ? 1 : 0),
    letterTotal: stats.letterTotal + (round.rule === 'letter' ? 1 : 0),
    numberCorrect: stats.numberCorrect + (round.rule === 'number' && correct ? 1 : 0),
    numberTotal: stats.numberTotal + (round.rule === 'number' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    switchCorrectReactionTimesMs,
    stayCorrectReactionTimesMs,
  };
}

function adaptiveConfigFromLevel(
  baseConfig: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getGlyphShiftAdaptiveLevel(level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    scheduleMode: stepCfg.scheduleMode,
    switchRate: stepCfg.switchRate,
    challengeRating: computeGlyphShiftAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function glyphShiftReducer(
  state: GlyphShiftState,
  action: GlyphShiftAction,
): GlyphShiftState {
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
      const freshStaircase = createGlyphShiftStaircase(GLYPH_SHIFT_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly GlyphShiftRound[];
      if (isAdaptive) {
        const startStep = getGlyphShiftAdaptiveLevel(freshStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          scheduleMode: startStep.scheduleMode,
          switchRate: startStep.switchRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveGlyphShiftRound(action.seed, 0, freshStaircase.level, []),
        ];
      } else {
        const generated = generateGlyphShiftSession(action.seed, state.difficulty);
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
      const isCorrect = action.side === round.expectedSide;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepGlyphShiftStaircase(state.staircase, isCorrect)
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
          isCorrect,
          false,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenSide: action.side,
          expectedSide: round.expectedSide,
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
          ? stepGlyphShiftStaircase(state.staircase, false)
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
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenSide: null,
          expectedSide: round.expectedSide,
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
        const nextAdaptiveRound = generateAdaptiveGlyphShiftRound(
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
      const switchTotal = Math.max(1, Math.floor((total - 1) / 2));
      const stayTotal = Math.max(1, total - 1 - switchTotal);
      const switchCorrect = isWin ? switchTotal : 0;
      const stayCorrect = isWin ? stayTotal : Math.min(stayTotal, correct);
      const syntheticStats: GlyphShiftSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 170 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        switchCorrect,
        switchTotal,
        stayCorrect,
        stayTotal,
        letterCorrect: Math.floor(correct / 2),
        letterTotal: Math.floor(total / 2),
        numberCorrect: correct - Math.floor(correct / 2),
        numberTotal: total - Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [480, 540, 610] : [1320, 1490],
        switchCorrectReactionTimesMs: isWin ? [610, 630] : [1560],
        stayCorrectReactionTimesMs: isWin ? [480, 500] : [1320],
      };
      const forcedAdaptiveLevel = isWin ? GLYPH_SHIFT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createGlyphShiftStaircase(forcedAdaptiveLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getGlyphShiftAdaptiveLevel(forcedAdaptiveLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                scheduleMode: stepCfg.scheduleMode,
                switchRate: stepCfg.switchRate,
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
      return assertExhaustive(action, `${GAME_ID}:glyphShiftReducer`);
  }
}
