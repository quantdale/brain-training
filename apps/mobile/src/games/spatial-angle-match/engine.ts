/**
 * Compass Wedge (`spatial-angle-match`) — deterministic Angular Perception &
 * Mental Orientation Invariance engine.
 *
 * Generates rotated Escher astrolabe angle wedges across two complementary modes:
 *  - `'measure'`: judge the exact degree span of a rotated wedge from 4 degree choices.
 *  - `'match-wedge'`: pick the congruent rotated twin among 4 differently-oriented wedges.
 *
 * Includes pure SVG polar geometry helpers, guaranteed visual distractor separation
 * (`minGapDeg`), a 7-level 2-up/1-down adaptive staircase backed by `@/sdk/adaptive`,
 * and a pure session reducer.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'spatial-angle-match';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const MIN_ANGLE_DEG = 20;
export const MAX_ANGLE_DEG = 165;

export type AngleRoundMode = 'measure' | 'match-wedge';
export type ChoiceIndex = 0 | 1 | 2 | 3;
export const CHOICE_INDICES: readonly ChoiceIndex[] = [0, 1, 2, 3] as const;

export const CARDINAL_ANGLES: readonly number[] = Object.freeze([
  30, 45, 60, 90, 120, 135, 150,
]);

export const STEP_15_ANGLES: readonly number[] = Object.freeze([
  30, 45, 60, 75, 90, 105, 120, 135, 150, 165,
]);

export const STEP_10_ANGLES: readonly number[] = Object.freeze([
  20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160,
]);

export const STEP_4_ANGLES: readonly number[] = Object.freeze([
  20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100,
  104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 148, 152, 156, 160, 164,
]);

export interface PolarPoint {
  readonly x: number;
  readonly y: number;
}

export interface WedgeGeometry {
  readonly startPoint: PolarPoint;
  readonly endPoint: PolarPoint;
  readonly arcStart: PolarPoint;
  readonly arcEnd: PolarPoint;
  readonly bisectorPoint: PolarPoint;
  readonly sectorPath: string;
  readonly arcPath: string;
  readonly midDeg: number;
}

/** Normalize any angle in degrees into `[0, 360)`. */
export function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/** Shortest unsigned angular separation between two orientations in `[0, 180]`. */
export function circularDistanceDeg(a: number, b: number): number {
  const diff = Math.abs(normalizeDeg(a) - normalizeDeg(b));
  return Math.min(diff, 360 - diff);
}

/** Convert standard math degrees (CCW from +X East) to SVG screen coordinates. */
export function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleDeg: number,
): PolarPoint {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Math.round((cx + radius * Math.cos(rad)) * 100) / 100,
    y: Math.round((cy - radius * Math.sin(rad)) * 100) / 100,
  };
}

/**
 * Compute crisp SVG path data for an astrolabe angle wedge starting at `startDeg`
 * and sweeping counter-clockwise by `angleDeg` degrees.
 */
export function computeWedgeGeometry(options: {
  readonly cx: number;
  readonly cy: number;
  readonly rayRadius: number;
  readonly arcRadius: number;
  readonly labelRadius: number;
  readonly startDeg: number;
  readonly angleDeg: number;
}): WedgeGeometry {
  const { cx, cy, rayRadius, arcRadius, labelRadius, startDeg, angleDeg } = options;
  const endDeg = startDeg + angleDeg;
  const midDeg = startDeg + angleDeg / 2;

  const startPoint = polarToCartesian(cx, cy, rayRadius, startDeg);
  const endPoint = polarToCartesian(cx, cy, rayRadius, endDeg);
  const arcStart = polarToCartesian(cx, cy, arcRadius, startDeg);
  const arcEnd = polarToCartesian(cx, cy, arcRadius, endDeg);
  const bisectorPoint = polarToCartesian(cx, cy, labelRadius, midDeg);

  // SVG sweepFlag = 0 traces counter-clockwise on screen (matching CCW math angles).
  const largeArc = angleDeg > 180 ? 1 : 0;
  const sectorPath = `M ${cx} ${cy} L ${startPoint.x} ${startPoint.y} A ${rayRadius} ${rayRadius} 0 ${largeArc} 0 ${endPoint.x} ${endPoint.y} Z`;
  const arcPath = `M ${arcStart.x} ${arcStart.y} A ${arcRadius} ${arcRadius} 0 ${largeArc} 0 ${arcEnd.x} ${arcEnd.y}`;

  return {
    startPoint,
    endPoint,
    arcStart,
    arcEnd,
    bisectorPoint,
    sectorPath,
    arcPath,
    midDeg,
  };
}

export interface AngleChoiceOption {
  readonly index: ChoiceIndex;
  readonly angleDeg: number;
  readonly startDeg: number;
  readonly isCorrect: boolean;
}

export interface AngleMatchRound {
  readonly index: number;
  readonly mode: AngleRoundMode;
  readonly targetAngleDeg: number;
  readonly targetStartDeg: number;
  readonly minGapDeg: number;
  readonly options: readonly AngleChoiceOption[];
  readonly correctIndex: ChoiceIndex;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly minGapDeg: number;
  readonly anglePool: readonly number[];
  readonly rotateTarget: boolean;
  readonly matchWedgeRatio: number;
  readonly challengeRating: number;
}

export interface AngleMatchAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly minGapDeg: number;
  readonly anglePool: readonly number[];
  readonly rotateTarget: boolean;
  readonly matchWedgeRatio: number;
  readonly preferCardinalDistractors: boolean;
  readonly challengeRating: number;
}

export const ANGLE_MATCH_ADAPTIVE_START_LEVEL = 2;

/**
 * 7 discrete adaptive levels (0..6) stepped via 2-up/1-down (`@/sdk/adaptive`).
 */
export const ANGLE_MATCH_ADAPTIVE_LEVELS: readonly AngleMatchAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      roundTimeMs: 11000,
      minGapDeg: 30,
      anglePool: CARDINAL_ANGLES,
      rotateTarget: false,
      matchWedgeRatio: 0,
      preferCardinalDistractors: true,
      challengeRating: 0.16,
    },
    {
      level: 1,
      roundTimeMs: 10500,
      minGapDeg: 25,
      anglePool: CARDINAL_ANGLES,
      rotateTarget: true,
      matchWedgeRatio: 0,
      preferCardinalDistractors: true,
      challengeRating: 0.30,
    },
    {
      level: 2,
      roundTimeMs: 10500,
      minGapDeg: 25,
      anglePool: STEP_15_ANGLES,
      rotateTarget: true,
      matchWedgeRatio: 0.45,
      preferCardinalDistractors: false,
      challengeRating: 0.46,
    },
    {
      level: 3,
      roundTimeMs: 10000,
      minGapDeg: 20,
      anglePool: STEP_15_ANGLES,
      rotateTarget: true,
      matchWedgeRatio: 0.50,
      preferCardinalDistractors: false,
      challengeRating: 0.62,
    },
    {
      level: 4,
      roundTimeMs: 9500,
      minGapDeg: 18,
      anglePool: STEP_10_ANGLES,
      rotateTarget: true,
      matchWedgeRatio: 0.55,
      preferCardinalDistractors: false,
      challengeRating: 0.76,
    },
    {
      level: 5,
      roundTimeMs: 9000,
      minGapDeg: 15,
      anglePool: STEP_10_ANGLES,
      rotateTarget: true,
      matchWedgeRatio: 0.75,
      preferCardinalDistractors: false,
      challengeRating: 0.88,
    },
    {
      level: 6,
      roundTimeMs: 8200,
      minGapDeg: 12,
      anglePool: STEP_4_ANGLES,
      rotateTarget: true,
      matchWedgeRatio: 0.55,
      preferCardinalDistractors: false,
      challengeRating: 1.00,
    },
  ]);

export function createAngleMatchStaircase(
  startLevel = ANGLE_MATCH_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: ANGLE_MATCH_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getAngleMatchAdaptiveLevel(level: number): AngleMatchAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(ANGLE_MATCH_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return ANGLE_MATCH_ADAPTIVE_LEVELS[clamped];
}

export function stepAngleMatchAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeAngleMatchAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getAngleMatchAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getAngleMatchAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: 11000,
        minGapDeg: 30,
        anglePool: CARDINAL_ANGLES,
        rotateTarget: false,
        matchWedgeRatio: 0.25,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: 10500,
        minGapDeg: 25,
        anglePool: STEP_15_ANGLES,
        rotateTarget: true,
        matchWedgeRatio: 0.45,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: 9500,
        minGapDeg: 18,
        anglePool: STEP_10_ANGLES,
        rotateTarget: true,
        matchWedgeRatio: 0.55,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: 8200,
        minGapDeg: 12,
        anglePool: STEP_4_ANGLES,
        rotateTarget: true,
        matchWedgeRatio: 0.60,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getAngleMatchAdaptiveLevel(ANGLE_MATCH_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: start.roundTimeMs,
        minGapDeg: start.minGapDeg,
        anglePool: start.anglePool,
        rotateTarget: start.rotateTarget,
        matchWedgeRatio: start.matchWedgeRatio,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Select 3 distractor angles in `[MIN_ANGLE_DEG, MAX_ANGLE_DEG]` such that
 * every pair among all 4 options (`[targetAngleDeg, ...distractors]`) differs
 * by at least `minGapDeg`.
 */
function pickDistractorAngles(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly targetAngleDeg: number;
  readonly minGapDeg: number;
  readonly preferCardinal: boolean;
  readonly mode: AngleRoundMode;
  readonly anglePoolStep: number;
}): readonly number[] {
  const { rng, targetAngleDeg, minGapDeg, preferCardinal, mode, anglePoolStep } = options;

  // On cardinal levels, try selecting 3 clean cardinal distractors first.
  if (preferCardinal) {
    const validCardinals = CARDINAL_ANGLES.filter(
      (deg) => Math.abs(deg - targetAngleDeg) >= minGapDeg,
    );
    const shuffled = rng.shuffle(validCardinals);
    const picked: number[] = [];
    for (const candidate of shuffled) {
      if (picked.every((existing) => Math.abs(existing - candidate) >= minGapDeg)) {
        picked.push(candidate);
        if (picked.length === 3) {
          return picked;
        }
      }
    }
  }

  // Ladder strategy: place target at a valid rank 0..3 with step `>= minGapDeg`.
  // In 'measure' mode, align step to a multiple of the pool granularity so numeric
  // choices never leak the answer via divisibility tells.
  const ladderStep =
    mode === 'measure' && anglePoolStep > 1
      ? Math.ceil(minGapDeg / anglePoolStep) * anglePoolStep
      : minGapDeg;

  const validLadders: number[][] = [];
  for (let rank = 0; rank <= 3; rank += 1) {
    const values: number[] = [];
    let valid = true;
    for (let slot = 0; slot < 4; slot += 1) {
      const val = targetAngleDeg + (slot - rank) * ladderStep;
      if (val < MIN_ANGLE_DEG || val > MAX_ANGLE_DEG) {
        valid = false;
        break;
      }
      values.push(val);
    }
    if (valid) {
      validLadders.push(values.filter((v) => v !== targetAngleDeg));
    }
  }

  if (validLadders.length > 0) {
    return rng.pick(validLadders);
  }

  // Fallback sweep across `[MIN_ANGLE_DEG, MAX_ANGLE_DEG]` guaranteed to find 3 valid angles.
  const picked: number[] = [];
  for (let deg = MIN_ANGLE_DEG; deg <= MAX_ANGLE_DEG; deg += 1) {
    if (
      Math.abs(deg - targetAngleDeg) >= minGapDeg &&
      picked.every((existing) => Math.abs(existing - deg) >= minGapDeg)
    ) {
      picked.push(deg);
      if (picked.length === 3) break;
    }
  }

  if (picked.length !== 3) {
    throw new Error(
      `Unable to generate 3 distractors for target=${targetAngleDeg} with minGap=${minGapDeg}`,
    );
  }
  return picked;
}

/**
 * Generate 4 option baseline orientations in `[0, 355]` that are each rotated
 * well away (`>= 45°`) from `targetStartDeg` and from one another.
 */
function pickDistinctOrientations(
  rng: ReturnType<typeof createRng>,
  targetStartDeg: number,
): readonly number[] {
  // 4 sector centers offset around the circle relative to targetStartDeg:
  // ~72°, ~144°, ~216°, ~288°, each jittered by ±12° (5°-aligned).
  const baseOffsets = [70, 145, 215, 290];
  const rotated = baseOffsets.map((offset) => {
    const jitter = rng.nextIntRange(-2, 3) * 5;
    return normalizeDeg(targetStartDeg + offset + jitter);
  });
  return rng.shuffle(rotated);
}

/**
 * Build an explicit, mathematically verified Compass Wedge round.
 * Used by both procedural generation and the interactive 2-step tutorial.
 */
export function buildAngleMatchRound(options: {
  readonly index: number;
  readonly mode: AngleRoundMode;
  readonly targetAngleDeg: number;
  readonly targetStartDeg: number;
  readonly optionAngles: readonly [number, number, number, number];
  readonly optionStartDegs?: readonly [number, number, number, number];
  readonly minGapDeg: number;
  readonly timeLimitMs: number;
}): AngleMatchRound {
  const {
    index,
    mode,
    targetAngleDeg,
    targetStartDeg,
    optionAngles,
    optionStartDegs,
    minGapDeg,
    timeLimitMs,
  } = options;

  let correctIndex: ChoiceIndex | null = null;
  for (let i = 0; i < 4; i += 1) {
    if (optionAngles[i] === targetAngleDeg) {
      if (correctIndex !== null) {
        throw new Error(`Duplicate correct angle ${targetAngleDeg} in options`);
      }
      correctIndex = i as ChoiceIndex;
    }
  }
  if (correctIndex === null) {
    throw new Error(`Target angle ${targetAngleDeg} missing from options`);
  }

  // Assert pairwise angular separation across all 4 options.
  for (let i = 0; i < 4; i += 1) {
    for (let j = i + 1; j < 4; j += 1) {
      const gap = Math.abs(optionAngles[i] - optionAngles[j]);
      if (gap < minGapDeg) {
        throw new Error(
          `Options ${optionAngles[i]}° and ${optionAngles[j]}° violate minGapDeg=${minGapDeg}`,
        );
      }
    }
  }

  const normalizedTargetStart = normalizeDeg(targetStartDeg);
  const resolvedStarts: readonly number[] =
    optionStartDegs ??
    [
      normalizeDeg(normalizedTargetStart + 70),
      normalizeDeg(normalizedTargetStart + 145),
      normalizeDeg(normalizedTargetStart + 215),
      normalizeDeg(normalizedTargetStart + 290),
    ];

  const builtOptions: AngleChoiceOption[] = CHOICE_INDICES.map((slot) => ({
    index: slot,
    angleDeg: optionAngles[slot],
    startDeg: normalizeDeg(resolvedStarts[slot]),
    isCorrect: slot === correctIndex,
  }));

  return {
    index,
    mode,
    targetAngleDeg,
    targetStartDeg: normalizedTargetStart,
    minGapDeg,
    options: builtOptions,
    correctIndex,
    timeLimitMs,
  };
}

function generateRoundFromPool(options: {
  readonly rng: ReturnType<typeof createRng>;
  readonly roundIndex: number;
  readonly anglePool: readonly number[];
  readonly minGapDeg: number;
  readonly rotateTarget: boolean;
  readonly matchWedgeRatio: number;
  readonly preferCardinalDistractors: boolean;
  readonly timeLimitMs: number;
  readonly previousRounds: readonly AngleMatchRound[];
}): AngleMatchRound {
  const {
    rng,
    roundIndex,
    anglePool,
    minGapDeg,
    rotateTarget,
    matchWedgeRatio,
    preferCardinalDistractors,
    timeLimitMs,
    previousRounds,
  } = options;

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;

  // Choose mode according to ratio while keeping mixed levels lively.
  let mode: AngleRoundMode;
  if (matchWedgeRatio <= 0) {
    mode = 'measure';
  } else if (matchWedgeRatio >= 1) {
    mode = 'match-wedge';
  } else if (roundIndex === 0 && matchWedgeRatio <= 0.5) {
    mode = 'measure';
  } else {
    mode = rng.next() < matchWedgeRatio ? 'match-wedge' : 'measure';
  }

  // Avoid repeating the exact same target angle back-to-back.
  const freshPool =
    prev !== null && anglePool.length > 1
      ? anglePool.filter((deg) => deg !== prev.targetAngleDeg)
      : anglePool;
  const targetAngleDeg = rng.pick(freshPool);

  // Rotate baseline arbitrarily (5°-step in `0..350`) when enabled.
  const targetStartDeg = rotateTarget ? rng.nextInt(71) * 5 : 0;

  const anglePoolStep =
    anglePool === STEP_15_ANGLES
      ? 15
      : anglePool === STEP_10_ANGLES
        ? 10
        : anglePool === STEP_4_ANGLES
          ? 4
          : 5;

  const distractors = pickDistractorAngles({
    rng,
    targetAngleDeg,
    minGapDeg,
    preferCardinal: preferCardinalDistractors && mode === 'measure',
    mode,
    anglePoolStep,
  });

  // For 'measure' mode, sort degree options ascending (natural reading order on numeric buttons).
  // For 'match-wedge' mode, shuffle options so the congruent wedge lands in any slot.
  let orderedAngles: number[];
  if (mode === 'measure') {
    orderedAngles = [targetAngleDeg, ...distractors].sort((a, b) => a - b);
  } else {
    orderedAngles = rng.shuffle([targetAngleDeg, ...distractors]);
    const avoidPrevSlot =
      prev !== null && prev2 !== null && prev.correctIndex === prev2.correctIndex;
    if (avoidPrevSlot) {
      const currSlot = orderedAngles.indexOf(targetAngleDeg);
      if (currSlot === prev.correctIndex) {
        const swapWith = (currSlot + 1) % 4;
        const tmp = orderedAngles[currSlot];
        orderedAngles[currSlot] = orderedAngles[swapWith];
        orderedAngles[swapWith] = tmp;
      }
    }
  }

  const starts = pickDistinctOrientations(rng, targetStartDeg);

  return buildAngleMatchRound({
    index: roundIndex,
    mode,
    targetAngleDeg,
    targetStartDeg,
    optionAngles: [
      orderedAngles[0],
      orderedAngles[1],
      orderedAngles[2],
      orderedAngles[3],
    ],
    optionStartDegs: [starts[0], starts[1], starts[2], starts[3]],
    minGapDeg,
    timeLimitMs,
  });
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveAngleMatchRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly AngleMatchRound[],
): AngleMatchRound {
  const stepCfg = getAngleMatchAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  return generateRoundFromPool({
    rng,
    roundIndex,
    anglePool: stepCfg.anglePool,
    minGapDeg: stepCfg.minGapDeg,
    rotateTarget: stepCfg.rotateTarget,
    matchWedgeRatio: stepCfg.matchWedgeRatio,
    preferCardinalDistractors: stepCfg.preferCardinalDistractors,
    timeLimitMs: stepCfg.roundTimeMs,
    previousRounds,
  });
}

/**
 * Deterministic seeded generator for a full fixed-difficulty session.
 */
export function generateAngleMatchSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly AngleMatchRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: AngleMatchRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(6800, Math.round(config.roundTimeMs * paceScale));
    // On Easy, introduce gentle arbitrary rotation after the opening 3 horizontal baseline rounds.
    const rotateTarget = config.rotateTarget || (level === 'easy' && i >= 3);

    const round = generateRoundFromPool({
      rng,
      roundIndex: i,
      anglePool: config.anglePool,
      minGapDeg: config.minGapDeg,
      rotateTarget,
      matchWedgeRatio: config.matchWedgeRatio,
      preferCardinalDistractors: level === 'easy',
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
  readonly chosenIndex: ChoiceIndex | null;
  readonly correctIndex: ChoiceIndex;
  readonly targetAngleDeg: number;
  readonly chosenAngleDeg: number | null;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface CompassWedgeStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly measureCorrect: number;
  readonly measureTotal: number;
  readonly matchWedgeCorrect: number;
  readonly matchWedgeTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly absErrorsDeg: readonly number[];
}

export type CompassWedgePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface CompassWedgeState {
  readonly phase: CompassWedgePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly AngleMatchRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: CompassWedgeStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type CompassWedgeAction =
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
  | { readonly type: 'answer'; readonly choiceIndex: ChoiceIndex; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): CompassWedgeStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    measureCorrect: 0,
    measureTotal: 0,
    matchWedgeCorrect: 0,
    matchWedgeTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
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
  round: AngleMatchRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 110;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 8) * 14;
  const precisionBonus = round.minGapDeg <= 15 ? 40 : round.minGapDeg <= 20 ? 22 : 0;
  const modeBonus = round.mode === 'match-wedge' ? 18 : 0;
  const rotationBonus = round.targetStartDeg !== 0 ? 10 : 0;
  return base + speedBonus + streakBonus + precisionBonus + modeBonus + rotationBonus;
}

export interface CompassWedgeSummary {
  readonly accuracy: number;
  readonly meanReactionMs: number | null;
  readonly matchWedgeAccuracy: number | null;
  readonly meanAbsErrorDeg: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: CompassWedgeStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): CompassWedgeSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const matchWedgeAccuracy =
    stats.matchWedgeTotal > 0 ? stats.matchWedgeCorrect / stats.matchWedgeTotal : null;
  const meanAbsErrorDeg = meanOf(stats.absErrorsDeg);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanReactionMs,
      matchWedgeAccuracy,
      meanAbsErrorDeg,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 1100) / Math.max(1800, config.roundTimeMs - 1100));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.76 + speedScore * 0.14 + streakScore * 0.10);

  return {
    accuracy,
    meanReactionMs,
    matchWedgeAccuracy,
    meanAbsErrorDeg,
    normalizedResult,
  };
}

export function createInitialCompassWedgeState(): CompassWedgeState {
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
    staircase: createAngleMatchStaircase(),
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
  stats: CompassWedgeStats,
  round: AngleMatchRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  absErrorDeg: number | null,
  pointsEarned: number,
): CompassWedgeStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const absErrorsDeg =
    absErrorDeg !== null ? [...stats.absErrorsDeg, absErrorDeg] : stats.absErrorsDeg;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    measureCorrect: stats.measureCorrect + (round.mode === 'measure' && correct ? 1 : 0),
    measureTotal: stats.measureTotal + (round.mode === 'measure' ? 1 : 0),
    matchWedgeCorrect:
      stats.matchWedgeCorrect + (round.mode === 'match-wedge' && correct ? 1 : 0),
    matchWedgeTotal: stats.matchWedgeTotal + (round.mode === 'match-wedge' ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    absErrorsDeg,
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getAngleMatchAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    minGapDeg: stepCfg.minGapDeg,
    anglePool: stepCfg.anglePool,
    rotateTarget: stepCfg.rotateTarget,
    matchWedgeRatio: stepCfg.matchWedgeRatio,
    challengeRating: computeAngleMatchAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function compassWedgeReducer(
  state: CompassWedgeState,
  action: CompassWedgeAction,
): CompassWedgeState {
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
      const initialStaircase = createAngleMatchStaircase();
      let config: DifficultyConfig;
      let rounds: readonly AngleMatchRound[];

      if (isAdaptive) {
        const startStep = getAngleMatchAdaptiveLevel(initialStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          minGapDeg: startStep.minGapDeg,
          anglePool: startStep.anglePool,
          rotateTarget: startStep.rotateTarget,
          matchWedgeRatio: startStep.matchWedgeRatio,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveAngleMatchRound(action.seed, 0, initialStaircase.level, []),
        ];
      } else {
        const generated = generateAngleMatchSession(action.seed, state.difficulty);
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

      const chosen = round.options[action.choiceIndex];
      if (!chosen) return state;

      const reactionMs = Math.max(120, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choiceIndex === round.correctIndex;
      const absErrorDeg = Math.abs(chosen.angleDeg - round.targetAngleDeg);
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepAngleMatchAdaptiveStaircase(state.staircase, isCorrect)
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
          round,
          isCorrect,
          false,
          reactionMs,
          absErrorDeg,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenIndex: action.choiceIndex,
          correctIndex: round.correctIndex,
          targetAngleDeg: round.targetAngleDeg,
          chosenAngleDeg: chosen.angleDeg,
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
          ? stepAngleMatchAdaptiveStaircase(state.staircase, false)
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
        stats: recordRoundOutcome(state.stats, round, false, true, null, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenIndex: null,
          correctIndex: round.correctIndex,
          targetAngleDeg: round.targetAngleDeg,
          chosenAngleDeg: null,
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
        const nextAdaptiveRound = generateAdaptiveAngleMatchRound(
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
      const syntheticStats: CompassWedgeStats = {
        ...createEmptyStats(),
        score: isWin ? total * 180 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        measureCorrect: Math.floor(correct / 2),
        measureTotal: Math.floor(total / 2),
        matchWedgeCorrect: correct - Math.floor(correct / 2),
        matchWedgeTotal: total - Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [1850, 2100, 2250] : [6400, 7100],
        absErrorsDeg: isWin ? [0, 0, 0] : [30, 45],
      };

      const forcedLevel = isWin ? ANGLE_MATCH_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createAngleMatchStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getAngleMatchAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                minGapDeg: stepCfg.minGapDeg,
                anglePool: stepCfg.anglePool,
                rotateTarget: stepCfg.rotateTarget,
                matchWedgeRatio: stepCfg.matchWedgeRatio,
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
      return assertExhaustive(action, `${GAME_ID}:compassWedgeReducer`);
  }
}
