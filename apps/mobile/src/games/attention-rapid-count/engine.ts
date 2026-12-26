/**
 * Flash Census (`attention-rapid-count`) — deterministic Brief-Flash Subitizing
 * & Selective Enumeration engine.
 *
 * Each round briefly flashes a non-overlapping constellation of target emblems
 * (and distractor shapes on higher tiers) across the Sunburst Canyon sky
 * (`300×196` viewBox) before clearing the canvas so the player selects the
 * exact target count from 4 close positive integer options.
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

export const GAME_ID = 'attention-rapid-count';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const SKY_VIEWBOX_WIDTH = 300;
export const SKY_VIEWBOX_HEIGHT = 196;
/** Strict minimum center-to-center distance between any two emblems in SVG units. */
export const MIN_EMBLEM_DISTANCE = 30;

const PLACEMENT_MIN_X = 24;
const PLACEMENT_MAX_X = 276;
const PLACEMENT_MIN_Y = 22;
const PLACEMENT_MAX_Y = 150;
const ORGANIC_MIN_DISTANCE = 31.5;
const LATTICE_COLS = 7;
const LATTICE_ROWS = 4;
const LATTICE_STEP_X = 42;
const LATTICE_STEP_Y = 42;
const LATTICE_JITTER = 5;

export type EmblemKind =
  | 'gold-star'
  | 'blue-circle'
  | 'coral-diamond'
  | 'teal-triangle';

export type EmblemShape = 'star' | 'circle' | 'diamond' | 'triangle';

export interface EmblemSpec {
  readonly kind: EmblemKind;
  readonly shape: EmblemShape;
  readonly singularLabel: string;
  readonly pluralLabel: string;
  readonly cueUpper: string;
  readonly symbol: string;
}

export const EMBLEM_SPECS: Readonly<Record<EmblemKind, EmblemSpec>> = Object.freeze({
  'gold-star': {
    kind: 'gold-star',
    shape: 'star',
    singularLabel: 'Golden Star',
    pluralLabel: 'Golden Stars',
    cueUpper: 'GOLDEN STARS ★',
    symbol: '★',
  },
  'blue-circle': {
    kind: 'blue-circle',
    shape: 'circle',
    singularLabel: 'Blue Circle',
    pluralLabel: 'Blue Circles',
    cueUpper: 'BLUE CIRCLES ●',
    symbol: '●',
  },
  'coral-diamond': {
    kind: 'coral-diamond',
    shape: 'diamond',
    singularLabel: 'Coral Diamond',
    pluralLabel: 'Coral Diamonds',
    cueUpper: 'CORAL DIAMONDS ◆',
    symbol: '◆',
  },
  'teal-triangle': {
    kind: 'teal-triangle',
    shape: 'triangle',
    singularLabel: 'Teal Triangle',
    pluralLabel: 'Teal Triangles',
    cueUpper: 'TEAL TRIANGLES ▲',
    symbol: '▲',
  },
});

/** High-contrast warm/cool target-distractor pairs with distinct shapes AND colors. */
export const EMBLEM_PAIRS: readonly {
  readonly target: EmblemKind;
  readonly distractor: EmblemKind;
}[] = Object.freeze([
  { target: 'gold-star', distractor: 'blue-circle' },
  { target: 'coral-diamond', distractor: 'teal-triangle' },
  { target: 'teal-triangle', distractor: 'gold-star' },
  { target: 'blue-circle', distractor: 'coral-diamond' },
]);

export function getEmblemSpec(kind: EmblemKind): EmblemSpec {
  return EMBLEM_SPECS[kind];
}

export interface SkyEmblem {
  readonly id: string;
  readonly kind: EmblemKind;
  readonly isTarget: boolean;
  readonly x: number;
  readonly y: number;
  readonly rotationDeg: number;
}

export interface RapidCountRound {
  readonly index: number;
  readonly targetKind: EmblemKind;
  readonly distractorKind: EmblemKind;
  readonly targetCount: number;
  readonly distractorCount: number;
  readonly emblems: readonly SkyEmblem[];
  readonly options: readonly number[];
  readonly flashMs: number;
  readonly responseWindowMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly minTargets: number;
  readonly maxTargets: number;
  readonly minDistractors: number;
  readonly maxDistractors: number;
  readonly flashMs: number;
  readonly responseWindowMs: number;
  readonly challengeRating: number;
}

export interface RapidCountAdaptiveLevelConfig {
  readonly level: number;
  readonly minTargets: number;
  readonly maxTargets: number;
  readonly minDistractors: number;
  readonly maxDistractors: number;
  readonly flashMs: number;
  readonly responseWindowMs: number;
  readonly challengeRating: number;
}

export const RAPID_COUNT_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 2-up / 1-down adaptive staircase for Flash Census.
 * Scales target count, distractor density, flash exposure, and response window.
 */
export const RAPID_COUNT_ADAPTIVE_LEVELS: readonly RapidCountAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      minTargets: 4,
      maxTargets: 6,
      minDistractors: 0,
      maxDistractors: 0,
      flashMs: 1500,
      responseWindowMs: 5200,
      challengeRating: 0.16,
    },
    {
      level: 1,
      minTargets: 5,
      maxTargets: 8,
      minDistractors: 0,
      maxDistractors: 0,
      flashMs: 1350,
      responseWindowMs: 4800,
      challengeRating: 0.30,
    },
    {
      level: 2,
      minTargets: 5,
      maxTargets: 8,
      minDistractors: 2,
      maxDistractors: 3,
      flashMs: 1250,
      responseWindowMs: 4500,
      challengeRating: 0.46,
    },
    {
      level: 3,
      minTargets: 6,
      maxTargets: 9,
      minDistractors: 3,
      maxDistractors: 4,
      flashMs: 1100,
      responseWindowMs: 4100,
      challengeRating: 0.62,
    },
    {
      level: 4,
      minTargets: 7,
      maxTargets: 10,
      minDistractors: 4,
      maxDistractors: 5,
      flashMs: 980,
      responseWindowMs: 3800,
      challengeRating: 0.76,
    },
    {
      level: 5,
      minTargets: 8,
      maxTargets: 12,
      minDistractors: 5,
      maxDistractors: 6,
      flashMs: 860,
      responseWindowMs: 3500,
      challengeRating: 0.88,
    },
    {
      level: 6,
      minTargets: 9,
      maxTargets: 13,
      minDistractors: 6,
      maxDistractors: 7,
      flashMs: 760,
      responseWindowMs: 3200,
      challengeRating: 1.0,
    },
  ]);

export function getRapidCountAdaptiveLevel(level: number): RapidCountAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(RAPID_COUNT_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return RAPID_COUNT_ADAPTIVE_LEVELS[clamped];
}

export function createRapidCountStaircase(
  startLevel: number = RAPID_COUNT_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: RAPID_COUNT_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 2-up / 1-down staircase transition on each resolved adaptive round. */
export function stepRapidCountAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeRapidCountAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getRapidCountAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getRapidCountAdaptiveLevel(lvl).challengeRating,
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
        minTargets: 4,
        maxTargets: 7,
        minDistractors: 0,
        maxDistractors: 0,
        flashMs: 1450,
        responseWindowMs: 5200,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        minTargets: 5,
        maxTargets: 9,
        minDistractors: 2,
        maxDistractors: 4,
        flashMs: 1200,
        responseWindowMs: 4500,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        minTargets: 7,
        maxTargets: 11,
        minDistractors: 4,
        maxDistractors: 6,
        flashMs: 950,
        responseWindowMs: 3800,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        minTargets: 9,
        maxTargets: 13,
        minDistractors: 5,
        maxDistractors: 7,
        flashMs: 760,
        responseWindowMs: 3200,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startStep = getRapidCountAdaptiveLevel(RAPID_COUNT_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 12,
        minTargets: startStep.minTargets,
        maxTargets: startStep.maxTargets,
        minDistractors: startStep.minDistractors,
        maxDistractors: startStep.maxDistractors,
        flashMs: startStep.flashMs,
        responseWindowMs: startStep.responseWindowMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

export function distanceBetween(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Place `total` non-overlapping emblem centers inside the sky region.
 * Uses organic rejection sampling first (`>= 31.5` SVG units), falling back to
 * a shuffled jittered 7×4 lattice whose worst-case neighbor separation is
 * `42 - 2*5 = 32 >= 30` SVG units.
 */
function placeEmblemCenters(
  rng: ReturnType<typeof createRng>,
  total: number,
): readonly { readonly x: number; readonly y: number }[] {
  const organic: { x: number; y: number }[] = [];
  let organicFailed = false;

  for (let i = 0; i < total; i += 1) {
    let placed = false;
    for (let attempt = 0; attempt < 90; attempt += 1) {
      const x = roundToTenth(
        PLACEMENT_MIN_X + rng.next() * (PLACEMENT_MAX_X - PLACEMENT_MIN_X),
      );
      const y = roundToTenth(
        PLACEMENT_MIN_Y + rng.next() * (PLACEMENT_MAX_Y - PLACEMENT_MIN_Y),
      );
      let tooClose = false;
      for (let j = 0; j < organic.length; j += 1) {
        if (distanceBetween({ x, y }, organic[j]) < ORGANIC_MIN_DISTANCE) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        organic.push({ x, y });
        placed = true;
        break;
      }
    }
    if (!placed) {
      organicFailed = true;
      break;
    }
  }

  if (!organicFailed && organic.length === total) {
    return organic;
  }

  // Deterministic jittered 7x4 lattice fallback (28 slots, >= 32 SVG units apart).
  const slots: { x: number; y: number }[] = [];
  for (let row = 0; row < LATTICE_ROWS; row += 1) {
    for (let col = 0; col < LATTICE_COLS; col += 1) {
      const jx = (rng.next() * 2 - 1) * LATTICE_JITTER;
      const jy = (rng.next() * 2 - 1) * LATTICE_JITTER;
      slots.push({
        x: roundToTenth(PLACEMENT_MIN_X + col * LATTICE_STEP_X + jx),
        y: roundToTenth(PLACEMENT_MIN_Y + row * LATTICE_STEP_Y + jy),
      });
    }
  }
  const shuffled = rng.shuffle(slots);
  return shuffled.slice(0, total);
}

/**
 * Build 4 strictly distinct, ascending positive integer options tightly clustered
 * around `targetCount` so every slot position (0..3) is fairly represented.
 */
export function buildCountOptions(
  rng: ReturnType<typeof createRng>,
  targetCount: number,
): readonly number[] {
  const safeTarget = Math.max(1, Math.round(targetCount));
  const candidateWindows: readonly (readonly number[])[] = [
    [-2, -1, 0, 1],
    [-1, 0, 1, 2],
    [-2, -1, 0, 2],
    [-2, 0, 1, 2],
    [-3, -2, -1, 0],
    [0, 1, 2, 3],
  ];

  const valid = candidateWindows
    .map((offsets) => offsets.map((d) => safeTarget + d))
    .filter((opts) => opts.every((v) => v >= 1));

  const chosen = rng.pick(valid.length > 0 ? valid : [[safeTarget, safeTarget + 1, safeTarget + 2, safeTarget + 3]]);
  return [...chosen].sort((a, b) => a - b);
}

function randomIntInclusive(
  rng: ReturnType<typeof createRng>,
  minInclusive: number,
  maxInclusive: number,
): number {
  const low = Math.round(Math.min(minInclusive, maxInclusive));
  const high = Math.round(Math.max(minInclusive, maxInclusive));
  if (low === high) return low;
  return rng.nextIntRange(low, high + 1);
}

function buildRoundFromBounds(params: {
  readonly index: number;
  readonly minTargets: number;
  readonly maxTargets: number;
  readonly minDistractors: number;
  readonly maxDistractors: number;
  readonly flashMs: number;
  readonly responseWindowMs: number;
  readonly rng: ReturnType<typeof createRng>;
  readonly prev: RapidCountRound | null;
}): RapidCountRound {
  const {
    index,
    minTargets,
    maxTargets,
    minDistractors,
    maxDistractors,
    flashMs,
    responseWindowMs,
    rng,
    prev,
  } = params;

  // Pick a high-contrast emblem pair, avoiding back-to-back repeats when possible.
  const pairCandidates =
    prev !== null
      ? EMBLEM_PAIRS.filter((pair) => pair.target !== prev.targetKind)
      : EMBLEM_PAIRS;
  const pair = rng.pick(pairCandidates.length > 0 ? pairCandidates : EMBLEM_PAIRS);

  // Pick target count inside [minTargets, maxTargets], nudging away from repeating prev.
  let targetCount = randomIntInclusive(rng, minTargets, maxTargets);
  if (prev !== null && targetCount === prev.targetCount && maxTargets > minTargets) {
    targetCount = randomIntInclusive(rng, minTargets, maxTargets);
  }

  const distractorCount =
    maxDistractors > 0 ? randomIntInclusive(rng, minDistractors, maxDistractors) : 0;

  const totalEmblems = targetCount + distractorCount;
  const centers = placeEmblemCenters(rng, totalEmblems);
  const shuffledCenters = rng.shuffle(centers);

  const emblems: SkyEmblem[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const pos = shuffledCenters[i];
    emblems.push({
      id: `r${index}-t${i}`,
      kind: pair.target,
      isTarget: true,
      x: pos.x,
      y: pos.y,
      rotationDeg: randomIntInclusive(rng, -14, 14),
    });
  }
  for (let i = 0; i < distractorCount; i += 1) {
    const pos = shuffledCenters[targetCount + i];
    emblems.push({
      id: `r${index}-d${i}`,
      kind: pair.distractor,
      isTarget: false,
      x: pos.x,
      y: pos.y,
      rotationDeg: randomIntInclusive(rng, -14, 14),
    });
  }

  // Shuffle render order so targets and distractors interleave visually.
  const orderedEmblems = rng.shuffle(emblems);
  const options = buildCountOptions(rng, targetCount);

  return {
    index,
    targetKind: pair.target,
    distractorKind: pair.distractor,
    targetCount,
    distractorCount,
    emblems: orderedEmblems,
    options,
    flashMs,
    responseWindowMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase tier.
 */
export function generateAdaptiveRapidCountRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly RapidCountRound[],
): RapidCountRound {
  const stepCfg = getRapidCountAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prev = previousRounds[previousRounds.length - 1] ?? null;

  return buildRoundFromBounds({
    index: roundIndex,
    minTargets: stepCfg.minTargets,
    maxTargets: stepCfg.maxTargets,
    minDistractors: stepCfg.minDistractors,
    maxDistractors: stepCfg.maxDistractors,
    flashMs: stepCfg.flashMs,
    responseWindowMs: stepCfg.responseWindowMs,
    rng,
    prev,
  });
}

/**
 * Deterministic seeded generator for a full Flash Census session.
 */
export function generateRapidCountSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly RapidCountRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: RapidCountRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const prev = rounds[i - 1] ?? null;
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const flashScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.06 : 1;
    const flashMs = Math.max(750, Math.round(config.flashMs * flashScale));

    rounds.push(
      buildRoundFromBounds({
        index: i,
        minTargets: config.minTargets,
        maxTargets: config.maxTargets,
        minDistractors: config.minDistractors,
        maxDistractors: config.maxDistractors,
        flashMs,
        responseWindowMs: config.responseWindowMs,
        rng,
        prev,
      }),
    );
  }

  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenCount: number | null;
  readonly exactCount: number;
  readonly delta: number | null;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface RapidCountSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly nearMissCount: number;
  readonly answeredCount: number;
  readonly totalAbsError: number;
  readonly distractorRoundsCorrect: number;
  readonly distractorRoundsTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type FlashCensusPhase = 'intro' | 'flash' | 'answer' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface FlashCensusState {
  readonly phase: FlashCensusPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly RapidCountRound[];
  readonly roundIndex: number;
  readonly phaseStartedAtMs: number;
  readonly phaseDeadlineMs: number;
  readonly phaseRemainingMs: number;
  readonly phaseTotalMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: RapidCountSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type FlashCensusAction =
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
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'flash-complete'; readonly nowMs: number }
  | { readonly type: 'answer'; readonly count: number; readonly nowMs: number }
  | { readonly type: 'answer-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): RapidCountSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    nearMissCount: 0,
    answeredCount: 0,
    totalAbsError: 0,
    distractorRoundsCorrect: 0,
    distractorRoundsTotal: 0,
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
  round: RapidCountRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.responseWindowMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 50);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const countBonus = round.targetCount * 5 + round.distractorCount * 8;
  return base + speedBonus + streakBonus + countBonus;
}

export interface RapidCountSessionSummary {
  readonly accuracy: number;
  readonly filterAccuracy: number | null;
  readonly meanAbsError: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: RapidCountSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): RapidCountSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const filterAccuracy =
    stats.distractorRoundsTotal > 0
      ? stats.distractorRoundsCorrect / stats.distractorRoundsTotal
      : null;
  const meanAbsError =
    stats.answeredCount > 0
      ? Math.round((stats.totalAbsError / stats.answeredCount) * 100) / 100
      : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      filterAccuracy,
      meanAbsError,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(
          1 - (meanReactionMs - 550) / Math.max(900, config.responseWindowMs - 550),
        );
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(
    accuracy * 0.74 + speedScore * 0.14 + streakScore * 0.12,
  );

  return {
    accuracy,
    filterAccuracy,
    meanAbsError,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialFlashCensusState(): FlashCensusState {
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
    phaseStartedAtMs: 0,
    phaseDeadlineMs: 0,
    phaseRemainingMs: 0,
    phaseTotalMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createRapidCountStaircase(RAPID_COUNT_ADAPTIVE_START_LEVEL),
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
  stats: RapidCountSessionStats,
  round: RapidCountRound,
  chosenCount: number | null,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): RapidCountSessionStats {
  const correct = !timedOut && chosenCount === round.targetCount;
  const absError =
    !timedOut && chosenCount !== null ? Math.abs(chosenCount - round.targetCount) : 0;
  const nearMiss = !correct && !timedOut && absError === 1;
  const hasDistractors = round.distractorCount > 0;
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    nearMissCount: stats.nearMissCount + (nearMiss ? 1 : 0),
    answeredCount: stats.answeredCount + (!timedOut ? 1 : 0),
    totalAbsError: stats.totalAbsError + absError,
    distractorRoundsCorrect:
      stats.distractorRoundsCorrect + (hasDistractors && correct ? 1 : 0),
    distractorRoundsTotal: stats.distractorRoundsTotal + (hasDistractors ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

function buildAdaptiveConfigForLevel(
  baseConfig: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getRapidCountAdaptiveLevel(level);
  return {
    ...baseConfig,
    minTargets: stepCfg.minTargets,
    maxTargets: stepCfg.maxTargets,
    minDistractors: stepCfg.minDistractors,
    maxDistractors: stepCfg.maxDistractors,
    flashMs: stepCfg.flashMs,
    responseWindowMs: stepCfg.responseWindowMs,
    challengeRating: computeRapidCountAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function flashCensusReducer(
  state: FlashCensusState,
  action: FlashCensusAction,
): FlashCensusState {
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
      const startStaircase = createRapidCountStaircase(RAPID_COUNT_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly RapidCountRound[];

      if (isAdaptive) {
        const startStep = getRapidCountAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          minTargets: startStep.minTargets,
          maxTargets: startStep.maxTargets,
          minDistractors: startStep.minDistractors,
          maxDistractors: startStep.maxDistractors,
          flashMs: startStep.flashMs,
          responseWindowMs: startStep.responseWindowMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveRapidCountRound(action.seed, 0, startStaircase.level, []),
        ];
      } else {
        const generated = generateRapidCountSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstRound = rounds[0];
      const firstFlashMs = firstRound?.flashMs ?? config.flashMs;

      return {
        ...state,
        phase: 'flash',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        phaseStartedAtMs: action.nowMs,
        phaseDeadlineMs: action.nowMs + firstFlashMs,
        phaseRemainingMs: firstFlashMs,
        phaseTotalMs: firstFlashMs,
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
      if ((state.phase !== 'flash' && state.phase !== 'answer') || state.paused) {
        return state;
      }
      const remaining = Math.max(0, state.phaseDeadlineMs - action.nowMs);
      if (remaining === state.phaseRemainingMs) return state;
      return {
        ...state,
        phaseRemainingMs: remaining,
      };
    }

    case 'flash-complete': {
      if (state.phase !== 'flash' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      return {
        ...state,
        phase: 'answer',
        phaseStartedAtMs: action.nowMs,
        phaseDeadlineMs: action.nowMs + round.responseWindowMs,
        phaseRemainingMs: round.responseWindowMs,
        phaseTotalMs: round.responseWindowMs,
      };
    }

    case 'answer': {
      if (state.phase !== 'answer' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.phaseDeadlineMs) return state;

      const reactionMs = Math.max(60, Math.round(action.nowMs - state.phaseStartedAtMs));
      const isCorrect = action.count === round.targetCount;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepRapidCountAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? buildAdaptiveConfigForLevel(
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
        phaseRemainingMs: Math.max(0, state.phaseDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          action.count,
          false,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenCount: action.count,
          exactCount: round.targetCount,
          delta: action.count - round.targetCount,
          pointsEarned,
          reactionMs,
        },
      };
    }

    case 'answer-timeout': {
      if (state.phase !== 'answer' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepRapidCountAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? buildAdaptiveConfigForLevel(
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
        phaseRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, null, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenCount: null,
          exactCount: round.targetCount,
          delta: null,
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
        const nextAdaptiveRound = generateAdaptiveRapidCountRound(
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
        phase: 'flash',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        phaseStartedAtMs: action.nowMs,
        phaseDeadlineMs: action.nowMs + nextRound.flashMs,
        phaseRemainingMs: nextRound.flashMs,
        phaseTotalMs: nextRound.flashMs,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if (
        (state.phase !== 'flash' &&
          state.phase !== 'answer' &&
          state.phase !== 'feedback') ||
        state.paused
      ) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'flash' || state.phase === 'answer'
          ? Math.max(0, state.phaseDeadlineMs - action.nowMs)
          : state.phaseRemainingMs;
      return {
        ...state,
        paused: true,
        phaseRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      if (state.phase === 'flash' || state.phase === 'answer') {
        const elapsedBeforePause = Math.max(
          0,
          state.phaseTotalMs - state.phaseRemainingMs,
        );
        return {
          ...state,
          paused: false,
          phaseStartedAtMs: action.nowMs - elapsedBeforePause,
          phaseDeadlineMs: action.nowMs + state.phaseRemainingMs,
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.18));
      const distractorTotal = state.config.maxDistractors > 0 ? total : 0;
      const syntheticStats: RapidCountSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 185 : correct * 115,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        nearMissCount: isWin ? 0 : Math.min(2, total - correct),
        answeredCount: total,
        totalAbsError: isWin ? 0 : (total - correct) * 2,
        distractorRoundsCorrect: isWin ? distractorTotal : Math.min(correct, distractorTotal),
        distractorRoundsTotal: distractorTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [780, 840, 910] : [2200, 2500],
      };

      const forcedLevel = isWin ? RAPID_COUNT_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createRapidCountStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getRapidCountAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                minTargets: stepCfg.minTargets,
                maxTargets: stepCfg.maxTargets,
                minDistractors: stepCfg.minDistractors,
                maxDistractors: stepCfg.maxDistractors,
                flashMs: stepCfg.flashMs,
                responseWindowMs: stepCfg.responseWindowMs,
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
      return assertExhaustive(action, `${GAME_ID}:flashCensusReducer`);
  }
}
