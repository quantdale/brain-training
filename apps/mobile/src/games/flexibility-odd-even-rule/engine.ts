/**
 * Parity Flip — deterministic Monsell/Meiran Bivalent Numerical Task-Switching engine.
 *
 * Each trial presents a 2-digit number in `11..99` (never `50`) under one of two
 * active rules mapped onto shared dual-labeled paddles:
 *  - `'magnitude'` (`SIZE vs 50`): `< 50` = Left paddle, `> 50` = Right paddle.
 *  - `'parity'` (`ODD / EVEN`): `ODD` = Left paddle, `EVEN` = Right paddle.
 *
 * A stimulus is **congruent** when both rules map to the same paddle (e.g., `23`
 * -> Left/Left; `68` -> Right/Right) and **incongruent** when the rules map to
 * opposing paddles (e.g., `24` -> Left vs Right; `73` -> Right vs Left).
 *
 * Computes exact psychophysical `switchCostMs` (`meanSwitchCorrectRt - meanStayCorrectRt`)
 * and `incongruencyCostMs` (`meanIncongruentCorrectRt - meanCongruentCorrectRt`),
 * and drives a 7-tier 3-up / 1-down staircase via `@/sdk/adaptive`.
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

export const GAME_ID = 'flexibility-odd-even-rule';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const STAGE_VIEWBOX_WIDTH = 300;
export const STAGE_VIEWBOX_HEIGHT = 188;

export const MIN_STIMULUS = 11;
export const MAX_STIMULUS = 99;
export const FORBIDDEN_STIMULUS = 50;

export type Side = 'left' | 'right';
export type ParityFlipRule = 'magnitude' | 'parity';
export type Congruency = 'congruent' | 'incongruent';

export const SIDES: readonly Side[] = Object.freeze(['left', 'right']);
export const RULES: readonly ParityFlipRule[] = Object.freeze([
  'magnitude',
  'parity',
]);

export interface ParityFlipRound {
  readonly index: number;
  readonly rule: ParityFlipRule;
  /** True when the rule flipped relative to the immediately preceding trial. */
  readonly isRuleSwitch: boolean;
  /** True when `index > 0` and the rule matched the immediately preceding trial. */
  readonly isStay: boolean;
  /** 2-digit stimulus in `11..99`, never `50`. */
  readonly value: number;
  readonly congruency: Congruency;
  readonly isIncongruent: boolean;
  /** Canonical paddle response under `rule` for `value`. */
  readonly expectedSide: Side;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly switchRate: number;
  readonly incongruentRate: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenSide: Side | null;
  readonly expectedSide: Side;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface ParityFlipStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly switchCorrect: number;
  readonly switchTotal: number;
  readonly stayCorrect: number;
  readonly stayTotal: number;
  readonly congruentCorrect: number;
  readonly congruentTotal: number;
  readonly incongruentCorrect: number;
  readonly incongruentTotal: number;
  readonly magnitudeCorrect: number;
  readonly magnitudeTotal: number;
  readonly parityCorrect: number;
  readonly parityTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly switchCorrectReactionTimesMs: readonly number[];
  readonly stayCorrectReactionTimesMs: readonly number[];
  readonly congruentCorrectReactionTimesMs: readonly number[];
  readonly incongruentCorrectReactionTimesMs: readonly number[];
}

export type ParityFlipPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface ParityFlipAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly switchRate: number;
  readonly incongruentRate: number;
  readonly challengeRating: number;
}

export const PARITY_FLIP_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-tier 3-up / 1-down dynamic adaptive staircase for Parity Flip.
 * Scales switch probability (`0.25 -> 0.65`), incongruency rate (`0.30 -> 0.78`),
 * trial deadline (`3400ms -> 1550ms`), and live `challengeRating` (`0.22 -> 0.94`).
 */
export const PARITY_FLIP_ADAPTIVE_LEVELS: readonly ParityFlipAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      roundTimeMs: 3400,
      switchRate: 0.25,
      incongruentRate: 0.30,
      challengeRating: 0.22,
    },
    {
      level: 1,
      roundTimeMs: 3050,
      switchRate: 0.32,
      incongruentRate: 0.38,
      challengeRating: 0.34,
    },
    {
      level: 2,
      roundTimeMs: 2700,
      switchRate: 0.39,
      incongruentRate: 0.46,
      challengeRating: 0.46,
    },
    {
      level: 3,
      roundTimeMs: 2380,
      switchRate: 0.46,
      incongruentRate: 0.54,
      challengeRating: 0.58,
    },
    {
      level: 4,
      roundTimeMs: 2080,
      switchRate: 0.53,
      incongruentRate: 0.62,
      challengeRating: 0.70,
    },
    {
      level: 5,
      roundTimeMs: 1800,
      switchRate: 0.59,
      incongruentRate: 0.70,
      challengeRating: 0.82,
    },
    {
      level: 6,
      roundTimeMs: 1550,
      switchRate: 0.65,
      incongruentRate: 0.78,
      challengeRating: 0.94,
    },
  ]);

export const PARITY_FLIP_STAIRCASE_CONFIG = Object.freeze({
  rule: '3-up-1-down' as const,
  maxTier: PARITY_FLIP_ADAPTIVE_LEVELS.length - 1,
});

export interface ParityFlipState {
  readonly phase: ParityFlipPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly ParityFlipRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: ParityFlipStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevel: number;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type ParityFlipAction =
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
  | { readonly type: 'answer'; readonly side: Side; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

// Partition 11..99 (excluding 50) by (magnitudeSide, paritySide) once at module load.
const POOL_MAG_LEFT_PAR_LEFT: readonly number[] = (() => {
  const nums: number[] = [];
  for (let n = MIN_STIMULUS; n < FORBIDDEN_STIMULUS; n += 1) {
    if (n % 2 !== 0) nums.push(n);
  }
  return Object.freeze(nums);
})();

const POOL_MAG_RIGHT_PAR_RIGHT: readonly number[] = (() => {
  const nums: number[] = [];
  for (let n = FORBIDDEN_STIMULUS + 1; n <= MAX_STIMULUS; n += 1) {
    if (n % 2 === 0) nums.push(n);
  }
  return Object.freeze(nums);
})();

const POOL_MAG_LEFT_PAR_RIGHT: readonly number[] = (() => {
  const nums: number[] = [];
  for (let n = MIN_STIMULUS; n < FORBIDDEN_STIMULUS; n += 1) {
    if (n % 2 === 0) nums.push(n);
  }
  return Object.freeze(nums);
})();

const POOL_MAG_RIGHT_PAR_LEFT: readonly number[] = (() => {
  const nums: number[] = [];
  for (let n = FORBIDDEN_STIMULUS + 1; n <= MAX_STIMULUS; n += 1) {
    if (n % 2 !== 0) nums.push(n);
  }
  return Object.freeze(nums);
})();

export function oppositeSide(side: Side): Side {
  return side === 'left' ? 'right' : 'left';
}

export function oppositeRule(rule: ParityFlipRule): ParityFlipRule {
  return rule === 'magnitude' ? 'parity' : 'magnitude';
}

export function sideLabel(side: Side): string {
  return side === 'left' ? 'Left' : 'Right';
}

export function ruleTitle(rule: ParityFlipRule): string {
  return rule === 'magnitude' ? 'SIZE vs 50' : 'ODD / EVEN';
}

export function isValidStimulusNumber(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= MIN_STIMULUS &&
    value <= MAX_STIMULUS &&
    value !== FORBIDDEN_STIMULUS
  );
}

/**
 * Canonical paddle mapping:
 *  - `'magnitude'`: `< 50` -> `'left'`, `> 50` -> `'right'`
 *  - `'parity'`: `ODD` -> `'left'`, `EVEN` -> `'right'`
 */
export function expectedSideForRule(value: number, rule: ParityFlipRule): Side {
  if (rule === 'magnitude') {
    return value < FORBIDDEN_STIMULUS ? 'left' : 'right';
  }
  return value % 2 !== 0 ? 'left' : 'right';
}

/**
 * A number is `'congruent'` when both rules point to the same paddle
 * (e.g. `23` -> Left/Left, `68` -> Right/Right) and `'incongruent'` when the
 * two rules point to opposite paddles (e.g. `24` -> Left vs Right, `73` -> Right vs Left).
 */
export function classifyCongruency(value: number): Congruency {
  return expectedSideForRule(value, 'magnitude') ===
    expectedSideForRule(value, 'parity')
    ? 'congruent'
    : 'incongruent';
}

export function getParityFlipAdaptiveLevel(
  level: number,
): ParityFlipAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(PARITY_FLIP_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return PARITY_FLIP_ADAPTIVE_LEVELS[clamped];
}

export function createParityFlipStaircase(
  initialLevel = PARITY_FLIP_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, PARITY_FLIP_STAIRCASE_CONFIG);
}

/**
 * Step the shared SDK 3-up / 1-down staircase on each resolved adaptive trial.
 */
export function stepParityFlipAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeParityFlipAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getParityFlipAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getParityFlipAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 18,
        roundTimeMs: 3300,
        switchRate: 0.26,
        incongruentRate: 0.32,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 22,
        roundTimeMs: 2650,
        switchRate: 0.40,
        incongruentRate: 0.50,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 26,
        roundTimeMs: 2100,
        switchRate: 0.54,
        incongruentRate: 0.66,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 30,
        roundTimeMs: 1650,
        switchRate: 0.66,
        incongruentRate: 0.78,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 22,
        roundTimeMs: 2700,
        switchRate: 0.39,
        incongruentRate: 0.46,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

function poolForTarget(
  rule: ParityFlipRule,
  expectedSide: Side,
  congruency: Congruency,
): readonly number[] {
  const otherSide =
    congruency === 'congruent' ? expectedSide : oppositeSide(expectedSide);
  const magSide = rule === 'magnitude' ? expectedSide : otherSide;
  const parSide = rule === 'parity' ? expectedSide : otherSide;

  if (magSide === 'left' && parSide === 'left') return POOL_MAG_LEFT_PAR_LEFT;
  if (magSide === 'right' && parSide === 'right') return POOL_MAG_RIGHT_PAR_RIGHT;
  if (magSide === 'left' && parSide === 'right') return POOL_MAG_LEFT_PAR_RIGHT;
  return POOL_MAG_RIGHT_PAR_LEFT;
}

function pickStimulusValue(
  rng: ReturnType<typeof createRng>,
  rule: ParityFlipRule,
  expectedSide: Side,
  congruency: Congruency,
  prevValue: number | null,
): number {
  const pool = poolForTarget(rule, expectedSide, congruency);
  const filtered =
    prevValue !== null ? pool.filter((n) => n !== prevValue) : pool;
  return rng.pick(filtered.length > 0 ? filtered : pool);
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 * Guarantees valid 2-digit numbers (never 50), avoids immediate numeral repeats,
 * caps identical expected-paddle streaks at 2, and ensures switch/stay plus
 * congruent/incongruent trials appear early.
 */
export function generateAdaptiveParityFlipRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly ParityFlipRound[],
): ParityFlipRound {
  const stepCfg = getParityFlipAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;

  let rule: ParityFlipRule;
  let isRuleSwitch: boolean;
  let isStay: boolean;

  if (roundIndex === 0 || prev === null) {
    rule = 'magnitude';
    isRuleSwitch = false;
    isStay = false;
  } else {
    const switchesSoFar = previousRounds.filter((r) => r.isRuleSwitch).length;
    const staysSoFar = previousRounds.filter((r) => r.isStay).length;
    if (roundIndex === 3 && switchesSoFar === 0) {
      isRuleSwitch = true;
    } else if (roundIndex === 4 && staysSoFar === 0) {
      isRuleSwitch = false;
    } else {
      isRuleSwitch = rng.next() < stepCfg.switchRate;
    }
    isStay = !isRuleSwitch;
    rule = isRuleSwitch ? oppositeRule(prev.rule) : prev.rule;
  }

  // Keep Left/Right responses balanced and cap identical response runs at 2.
  const leftSoFar = previousRounds.filter((r) => r.expectedSide === 'left').length;
  const rightSoFar = previousRounds.length - leftSoFar;
  const leftProb =
    leftSoFar > rightSoFar ? 0.34 : rightSoFar > leftSoFar ? 0.66 : 0.5;
  let expectedSide: Side = rng.next() < leftProb ? 'left' : 'right';

  if (
    prev !== null &&
    prev2 !== null &&
    prev.expectedSide === prev2.expectedSide &&
    expectedSide === prev.expectedSide
  ) {
    expectedSide = oppositeSide(prev.expectedSide);
  }

  const incongruentSoFar = previousRounds.filter((r) => r.isIncongruent).length;
  const congruentSoFar = previousRounds.length - incongruentSoFar;
  let congruency: Congruency;
  if (roundIndex === 2 && incongruentSoFar === 0) {
    congruency = 'incongruent';
  } else if (roundIndex === 3 && congruentSoFar === 0) {
    congruency = 'congruent';
  } else {
    congruency =
      rng.next() < stepCfg.incongruentRate ? 'incongruent' : 'congruent';
  }

  const value = pickStimulusValue(
    rng,
    rule,
    expectedSide,
    congruency,
    prev?.value ?? null,
  );
  const actualCongruency = classifyCongruency(value);
  // Brief +200ms orientation margin on rule flips.
  const timeLimitMs = Math.max(
    1350,
    stepCfg.roundTimeMs + (isRuleSwitch ? 200 : 0),
  );

  return {
    index: roundIndex,
    rule,
    isRuleSwitch,
    isStay,
    value,
    congruency: actualCongruency,
    isIncongruent: actualCongruency === 'incongruent',
    expectedSide: expectedSideForRule(value, rule),
    timeLimitMs,
  };
}

/**
 * Deterministic seeded generator for a full Parity Flip session.
 */
export function generateParityFlipSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly ParityFlipRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: ParityFlipRound[] = [];

  let leftRemaining = Math.floor(config.rounds / 2);
  let rightRemaining = config.rounds - leftRemaining;
  let switchesGenerated = 0;
  let staysGenerated = 0;
  let incongruentGenerated = 0;
  let congruentGenerated = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    const prev = i > 0 ? rounds[i - 1] : null;
    const prev2 = i > 1 ? rounds[i - 2] : null;
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;

    let rule: ParityFlipRule;
    let isRuleSwitch: boolean;
    let isStay: boolean;

    if (i === 0 || prev === null) {
      rule = 'magnitude';
      isRuleSwitch = false;
      isStay = false;
    } else {
      const effectiveSwitchRate = Math.min(
        0.78,
        config.switchRate * (0.88 + 0.22 * progress),
      );
      if (i === 3 && switchesGenerated === 0) {
        isRuleSwitch = true;
      } else if (i === 4 && staysGenerated === 0) {
        isRuleSwitch = false;
      } else {
        isRuleSwitch = rng.next() < effectiveSwitchRate;
      }
      isStay = !isRuleSwitch;
      rule = isRuleSwitch ? oppositeRule(prev.rule) : prev.rule;
      if (isRuleSwitch) switchesGenerated += 1;
      else staysGenerated += 1;
    }

    // Balanced Left/Right selection respecting remaining quotas and max-2 run cap.
    let expectedSide: Side;
    const avoidSide =
      prev !== null && prev2 !== null && prev.expectedSide === prev2.expectedSide
        ? prev.expectedSide
        : null;

    if (leftRemaining === 0) {
      expectedSide = 'right';
    } else if (rightRemaining === 0) {
      expectedSide = 'left';
    } else if (avoidSide === 'left') {
      expectedSide = 'right';
    } else if (avoidSide === 'right') {
      expectedSide = 'left';
    } else {
      const totalLeft = leftRemaining + rightRemaining;
      expectedSide = rng.next() < leftRemaining / totalLeft ? 'left' : 'right';
    }

    if (expectedSide === 'left') leftRemaining -= 1;
    else rightRemaining -= 1;

    const effectiveIncongruentRate = Math.min(
      0.86,
      config.incongruentRate * (0.9 + 0.18 * progress),
    );
    let congruency: Congruency;
    if (i === config.rounds - 2 && congruentGenerated === 0) {
      congruency = 'congruent';
    } else if (i === config.rounds - 1 && incongruentGenerated === 0) {
      congruency = 'incongruent';
    } else {
      congruency =
        rng.next() < effectiveIncongruentRate ? 'incongruent' : 'congruent';
    }

    if (congruency === 'incongruent') incongruentGenerated += 1;
    else congruentGenerated += 1;

    const value = pickStimulusValue(
      rng,
      rule,
      expectedSide,
      congruency,
      prev?.value ?? null,
    );
    const actualCongruency = classifyCongruency(value);

    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const baseTimeMs = Math.round(config.roundTimeMs * paceScale);
    const timeLimitMs = Math.max(
      1350,
      baseTimeMs + (isRuleSwitch ? 200 : 0),
    );

    rounds.push({
      index: i,
      rule,
      isRuleSwitch,
      isStay,
      value,
      congruency: actualCongruency,
      isIncongruent: actualCongruency === 'incongruent',
      expectedSide: expectedSideForRule(value, rule),
      timeLimitMs,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): ParityFlipStats {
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
    congruentCorrect: 0,
    congruentTotal: 0,
    incongruentCorrect: 0,
    incongruentTotal: 0,
    magnitudeCorrect: 0,
    magnitudeTotal: 0,
    parityCorrect: 0,
    parityTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    switchCorrectReactionTimesMs: [],
    stayCorrectReactionTimesMs: [],
    congruentCorrectReactionTimesMs: [],
    incongruentCorrectReactionTimesMs: [],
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
  round: ParityFlipRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const switchBonus = round.isRuleSwitch ? 30 : 0;
  const incongruencyBonus = round.isIncongruent ? 25 : 0;
  return base + speedBonus + streakBonus + switchBonus + incongruencyBonus;
}

export interface ParityFlipSessionSummary {
  /** Normalized `[0, 1]` session accuracy. */
  readonly accuracy: number;
  readonly switchAccuracy: number | null;
  readonly stayAccuracy: number | null;
  readonly congruentAccuracy: number | null;
  readonly incongruentAccuracy: number | null;
  readonly meanReactionMs: number | null;
  /** Psychophysical switch cost: `meanSwitchCorrectRt - meanStayCorrectRt`. */
  readonly switchCostMs: number | null;
  /** Psychophysical bivalent incongruency cost: `meanIncongruentCorrectRt - meanCongruentCorrectRt`. */
  readonly incongruencyCostMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: ParityFlipStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): ParityFlipSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0
      ? clamp01(stats.correctCount / stats.roundsPlayed)
      : 0;
  const switchAccuracy =
    stats.switchTotal > 0 ? stats.switchCorrect / stats.switchTotal : null;
  const stayAccuracy =
    stats.stayTotal > 0 ? stats.stayCorrect / stats.stayTotal : null;
  const congruentAccuracy =
    stats.congruentTotal > 0
      ? stats.congruentCorrect / stats.congruentTotal
      : null;
  const incongruentAccuracy =
    stats.incongruentTotal > 0
      ? stats.incongruentCorrect / stats.incongruentTotal
      : null;

  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const switchMean = meanOf(stats.switchCorrectReactionTimesMs);
  const stayMean = meanOf(stats.stayCorrectReactionTimesMs);
  const switchCostMs =
    switchMean !== null && stayMean !== null ? switchMean - stayMean : null;

  const congruentMean = meanOf(stats.congruentCorrectReactionTimesMs);
  const incongruentMean = meanOf(stats.incongruentCorrectReactionTimesMs);
  const incongruencyCostMs =
    incongruentMean !== null && congruentMean !== null
      ? incongruentMean - congruentMean
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      switchAccuracy,
      stayAccuracy,
      congruentAccuracy,
      incongruentAccuracy,
      meanReactionMs,
      switchCostMs,
      incongruencyCostMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(
          1 - (meanReactionMs - 380) / Math.max(600, config.roundTimeMs - 380),
        );
  const streakScore =
    config.rounds > 0
      ? clamp01(stats.bestStreak / Math.min(10, config.rounds))
      : 0;

  const normalizedResult = clamp01(
    accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1,
  );

  return {
    accuracy,
    switchAccuracy,
    stayAccuracy,
    congruentAccuracy,
    incongruentAccuracy,
    meanReactionMs,
    switchCostMs,
    incongruencyCostMs,
    normalizedResult,
  };
}

export function createInitialParityFlipState(): ParityFlipState {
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
    staircase: createParityFlipStaircase(PARITY_FLIP_ADAPTIVE_START_LEVEL),
    adaptiveLevel: PARITY_FLIP_ADAPTIVE_START_LEVEL,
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
  stats: ParityFlipStats,
  round: ParityFlipRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): ParityFlipStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null
      ? [...stats.reactionTimesMs, reactionMs]
      : stats.reactionTimesMs;
  const switchCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isRuleSwitch
      ? [...stats.switchCorrectReactionTimesMs, reactionMs]
      : stats.switchCorrectReactionTimesMs;
  const stayCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isStay
      ? [...stats.stayCorrectReactionTimesMs, reactionMs]
      : stats.stayCorrectReactionTimesMs;
  const congruentCorrectReactionTimesMs =
    correct && reactionMs !== null && !round.isIncongruent
      ? [...stats.congruentCorrectReactionTimesMs, reactionMs]
      : stats.congruentCorrectReactionTimesMs;
  const incongruentCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isIncongruent
      ? [...stats.incongruentCorrectReactionTimesMs, reactionMs]
      : stats.incongruentCorrectReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    switchCorrect: stats.switchCorrect + (round.isRuleSwitch && correct ? 1 : 0),
    switchTotal: stats.switchTotal + (round.isRuleSwitch ? 1 : 0),
    stayCorrect: stats.stayCorrect + (round.isStay && correct ? 1 : 0),
    stayTotal: stats.stayTotal + (round.isStay ? 1 : 0),
    congruentCorrect:
      stats.congruentCorrect + (!round.isIncongruent && correct ? 1 : 0),
    congruentTotal: stats.congruentTotal + (!round.isIncongruent ? 1 : 0),
    incongruentCorrect:
      stats.incongruentCorrect + (round.isIncongruent && correct ? 1 : 0),
    incongruentTotal: stats.incongruentTotal + (round.isIncongruent ? 1 : 0),
    magnitudeCorrect:
      stats.magnitudeCorrect + (round.rule === 'magnitude' && correct ? 1 : 0),
    magnitudeTotal:
      stats.magnitudeTotal + (round.rule === 'magnitude' ? 1 : 0),
    parityCorrect:
      stats.parityCorrect + (round.rule === 'parity' && correct ? 1 : 0),
    parityTotal: stats.parityTotal + (round.rule === 'parity' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    switchCorrectReactionTimesMs,
    stayCorrectReactionTimesMs,
    congruentCorrectReactionTimesMs,
    incongruentCorrectReactionTimesMs,
  };
}

function adaptiveConfigForStep(
  base: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getParityFlipAdaptiveLevel(level);
  return {
    ...base,
    roundTimeMs: stepCfg.roundTimeMs,
    switchRate: stepCfg.switchRate,
    incongruentRate: stepCfg.incongruentRate,
    challengeRating: computeParityFlipAdaptiveChallengeRating(
      level,
      levelsHistory,
    ),
  };
}

export function parityFlipReducer(
  state: ParityFlipState,
  action: ParityFlipAction,
): ParityFlipState {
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
      const freshStaircase = createParityFlipStaircase(
        PARITY_FLIP_ADAPTIVE_START_LEVEL,
      );
      let config: DifficultyConfig;
      let rounds: readonly ParityFlipRound[];

      if (isAdaptive) {
        const startStep = getParityFlipAdaptiveLevel(
          PARITY_FLIP_ADAPTIVE_START_LEVEL,
        );
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          switchRate: startStep.switchRate,
          incongruentRate: startStep.incongruentRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveParityFlipRound(
            action.seed,
            0,
            PARITY_FLIP_ADAPTIVE_START_LEVEL,
            [],
          ),
        ];
      } else {
        const generated = generateParityFlipSession(
          action.seed,
          state.difficulty,
        );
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
      const reactionMs = Math.max(
        60,
        Math.round(action.nowMs - state.roundStartedAtMs),
      );
      const isCorrect = action.side === round.expectedSide;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepParityFlipAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStep(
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
        adaptiveLevel: nextStaircase.level,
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
          ? stepParityFlipAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigForStep(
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
        adaptiveLevel: nextStaircase.level,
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
        const nextAdaptiveRound = generateAdaptiveParityFlipRound(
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
      if (
        (state.phase !== 'playing' && state.phase !== 'feedback') ||
        state.paused
      ) {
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
        const elapsedBeforePause = Math.max(
          0,
          round.timeLimitMs - state.roundRemainingMs,
        );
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
      const switches = Math.max(4, Math.floor(total * 0.4));
      const stays = Math.max(4, total - 1 - switches);
      const incongruent = Math.floor(total / 2);
      const congruent = total - incongruent;

      const syntheticStats: ParityFlipStats = {
        ...createEmptyStats(),
        score: isWin ? total * 180 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        switchCorrect: isWin ? switches : 0,
        switchTotal: switches,
        stayCorrect: isWin ? stays : Math.min(correct, stays),
        stayTotal: stays,
        congruentCorrect: isWin ? congruent : Math.min(correct, congruent),
        congruentTotal: congruent,
        incongruentCorrect: isWin ? incongruent : 0,
        incongruentTotal: incongruent,
        magnitudeCorrect: Math.ceil(correct / 2),
        magnitudeTotal: Math.ceil(total / 2),
        parityCorrect: Math.floor(correct / 2),
        parityTotal: Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [410, 520, 480] : [1320, 1490],
        switchCorrectReactionTimesMs: isWin ? [540] : [1490],
        stayCorrectReactionTimesMs: isWin ? [410] : [1320],
        congruentCorrectReactionTimesMs: isWin ? [420] : [1320],
        incongruentCorrectReactionTimesMs: isWin ? [510] : [1490],
      };

      const forcedAdaptiveLevel = isWin
        ? PARITY_FLIP_ADAPTIVE_LEVELS.length - 1
        : 0;
      const forcedStep = getParityFlipAdaptiveLevel(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStep.roundTimeMs,
              switchRate: forcedStep.switchRate,
              incongruentRate: forcedStep.incongruentRate,
              challengeRating: forcedStep.challengeRating,
            }
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createParityFlipStaircase(forcedAdaptiveLevel)
          : state.staircase;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        adaptiveLevel:
          state.difficulty === 'adaptive'
            ? forcedAdaptiveLevel
            : state.adaptiveLevel,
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
      return assertExhaustive(action, `${GAME_ID}:parityFlipReducer`);
  }
}
