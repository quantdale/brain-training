/**
 * Noise Gate (`attention-focus-filter`) — deterministic Navon Global/Local
 * Selective-Attention engine.
 *
 * Renders a hierarchical Navon figure where 12–16 miniature `localShape` icons
 * trace the perimeter outline of a large `globalShape`. Each trial instructs
 * the player to identify either the BIG SHAPE (global silhouette) or the TINY
 * SHAPES (local pieces), tracking incongruent vs congruent Navon interference
 * (`globalVsLocalEffectMs`) and scaling continuously via a 7-step 3-up/1-down
 * adaptive staircase.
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

export const GAME_ID = 'attention-focus-filter';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type NavonShape = 'circle' | 'square' | 'triangle' | 'diamond';

export const NAVON_SHAPES: readonly NavonShape[] = [
  'circle',
  'square',
  'triangle',
  'diamond',
] as const;

export type NavonScaleRule = 'global' | 'local';

export const NAVON_RULES: readonly NavonScaleRule[] = ['global', 'local'] as const;

export function shapeLabel(shape: NavonShape): string {
  switch (shape) {
    case 'circle':
      return 'Circle';
    case 'square':
      return 'Square';
    case 'triangle':
      return 'Triangle';
    case 'diamond':
      return 'Diamond';
  }
}

export function ruleTitle(rule: NavonScaleRule): string {
  return rule === 'global' ? 'BIG SHAPE' : 'TINY SHAPES';
}

export function ruleSubtitle(rule: NavonScaleRule): string {
  return rule === 'global' ? 'OUTER SILHOUETTE' : 'INNER PIECES';
}

export interface NavonPoint {
  readonly x: number;
  readonly y: number;
}

export const NAVON_VIEWBOX_WIDTH = 260;
export const NAVON_VIEWBOX_HEIGHT = 188;

function samplePolygonPerimeter(
  vertices: readonly NavonPoint[],
  segmentsPerEdge: number,
): readonly NavonPoint[] {
  const pts: NavonPoint[] = [];
  for (let edge = 0; edge < vertices.length; edge += 1) {
    const a = vertices[edge];
    const b = vertices[(edge + 1) % vertices.length];
    for (let step = 0; step < segmentsPerEdge; step += 1) {
      const ratio = step / segmentsPerEdge;
      pts.push({
        x: Math.round((a.x + (b.x - a.x) * ratio) * 10) / 10,
        y: Math.round((a.y + (b.y - a.y) * ratio) * 10) / 10,
      });
    }
  }
  return Object.freeze(pts);
}

const CIRCLE_PERIMETER_POINTS: readonly NavonPoint[] = Object.freeze(
  Array.from({ length: 14 }, (_, idx) => {
    const angle = -Math.PI / 2 + (idx * Math.PI * 2) / 14;
    return {
      x: Math.round((130 + Math.cos(angle) * 64) * 10) / 10,
      y: Math.round((94 + Math.sin(angle) * 64) * 10) / 10,
    };
  }),
);

const SQUARE_PERIMETER_POINTS: readonly NavonPoint[] = samplePolygonPerimeter(
  [
    { x: 72, y: 36 },
    { x: 188, y: 36 },
    { x: 188, y: 152 },
    { x: 72, y: 152 },
  ],
  4,
);

const TRIANGLE_PERIMETER_POINTS: readonly NavonPoint[] = samplePolygonPerimeter(
  [
    { x: 130, y: 26 },
    { x: 198, y: 152 },
    { x: 62, y: 152 },
  ],
  4,
);

const DIAMOND_PERIMETER_POINTS: readonly NavonPoint[] = samplePolygonPerimeter(
  [
    { x: 130, y: 24 },
    { x: 198, y: 94 },
    { x: 130, y: 164 },
    { x: 62, y: 94 },
  ],
  3,
);

/**
 * Deterministic 12–16 icon perimeter coordinates inside the 260×188 Navon viewBox
 * so each global silhouette emerges unmistakably from its local pieces.
 */
export function getNavonPerimeterPoints(
  globalShape: NavonShape,
): readonly NavonPoint[] {
  switch (globalShape) {
    case 'circle':
      return CIRCLE_PERIMETER_POINTS;
    case 'square':
      return SQUARE_PERIMETER_POINTS;
    case 'triangle':
      return TRIANGLE_PERIMETER_POINTS;
    case 'diamond':
      return DIAMOND_PERIMETER_POINTS;
  }
}

export interface NoiseGateTrial {
  readonly index: number;
  readonly rule: NavonScaleRule;
  readonly globalShape: NavonShape;
  readonly localShape: NavonShape;
  readonly isCongruent: boolean;
  readonly isRuleSwitch: boolean;
  readonly expectedShape: NavonShape;
  readonly distractorShape: NavonShape;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly incongruentRate: number;
  readonly ruleSwitchRate: number;
  readonly challengeRating: number;
}

export interface NoiseGateAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly incongruentRate: number;
  readonly ruleSwitchRate: number;
  readonly challengeRating: number;
}

export const NOISE_GATE_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down adaptive staircase for Noise Gate.
 * Tightens response window while increasing incongruent Navon interference
 * and global/local rule-switching frequency.
 */
export const NOISE_GATE_ADAPTIVE_LEVELS: readonly NoiseGateAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      roundTimeMs: 3200,
      incongruentRate: 0.5,
      ruleSwitchRate: 0.15,
      challengeRating: 0.16,
    },
    {
      level: 1,
      roundTimeMs: 2800,
      incongruentRate: 0.6,
      ruleSwitchRate: 0.25,
      challengeRating: 0.3,
    },
    {
      level: 2,
      roundTimeMs: 2450,
      incongruentRate: 0.7,
      ruleSwitchRate: 0.35,
      challengeRating: 0.46,
    },
    {
      level: 3,
      roundTimeMs: 2150,
      incongruentRate: 0.76,
      ruleSwitchRate: 0.45,
      challengeRating: 0.62,
    },
    {
      level: 4,
      roundTimeMs: 1900,
      incongruentRate: 0.82,
      ruleSwitchRate: 0.55,
      challengeRating: 0.76,
    },
    {
      level: 5,
      roundTimeMs: 1680,
      incongruentRate: 0.88,
      ruleSwitchRate: 0.65,
      challengeRating: 0.88,
    },
    {
      level: 6,
      roundTimeMs: 1480,
      incongruentRate: 0.92,
      ruleSwitchRate: 0.72,
      challengeRating: 1.0,
    },
  ]);

export function getNoiseGateAdaptiveLevel(
  level: number,
): NoiseGateAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(NOISE_GATE_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return NOISE_GATE_ADAPTIVE_LEVELS[clamped];
}

export function createNoiseGateStaircase(
  startLevel: number = NOISE_GATE_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: NOISE_GATE_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepNoiseGateAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeNoiseGateAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getNoiseGateAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getNoiseGateAdaptiveLevel(lvl).challengeRating,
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
        roundTimeMs: 3200,
        incongruentRate: 0.5,
        ruleSwitchRate: 0.15,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 18,
        roundTimeMs: 2500,
        incongruentRate: 0.68,
        ruleSwitchRate: 0.35,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 20,
        roundTimeMs: 2050,
        incongruentRate: 0.8,
        ruleSwitchRate: 0.5,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 24,
        roundTimeMs: 1650,
        incongruentRate: 0.9,
        ruleSwitchRate: 0.68,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startStep = getNoiseGateAdaptiveLevel(NOISE_GATE_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 20,
        roundTimeMs: startStep.roundTimeMs,
        incongruentRate: startStep.incongruentRate,
        ruleSwitchRate: startStep.ruleSwitchRate,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastTrialFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenShape: NavonShape | null;
  readonly expectedShape: NavonShape;
  readonly wasInterferenceError: boolean;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface NoiseGateSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly congruentCorrect: number;
  readonly congruentTotal: number;
  readonly incongruentCorrect: number;
  readonly incongruentTotal: number;
  readonly interferenceErrorCount: number;
  readonly globalCorrect: number;
  readonly globalTotal: number;
  readonly localCorrect: number;
  readonly localTotal: number;
  readonly ruleSwitchCorrect: number;
  readonly ruleSwitchTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly congruentReactionTimesMs: readonly number[];
  readonly incongruentReactionTimesMs: readonly number[];
  readonly globalReactionTimesMs: readonly number[];
  readonly localReactionTimesMs: readonly number[];
}

export type NoiseGatePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface NoiseGateState {
  readonly phase: NoiseGatePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly NoiseGateTrial[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: NoiseGateSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type NoiseGateAction =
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
  | { readonly type: 'answer'; readonly shape: NavonShape; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

function pickNextRule(
  rng: ReturnType<typeof createRng>,
  ruleSwitchRate: number,
  previousRounds: readonly NoiseGateTrial[],
): { readonly rule: NavonScaleRule; readonly isRuleSwitch: boolean } {
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  if (prev === null) {
    return { rule: rng.pick(NAVON_RULES), isRuleSwitch: false };
  }

  let sameRuleRun = 1;
  for (let i = previousRounds.length - 2; i >= 0; i -= 1) {
    if (previousRounds[i].rule === prev.rule) {
      sameRuleRun += 1;
    } else {
      break;
    }
  }

  // Prevent overly stale single-rule streaks when switching is active.
  const maxRun = ruleSwitchRate <= 0.2 ? 6 : 4;
  const shouldSwitch = sameRuleRun >= maxRun || rng.next() < ruleSwitchRate;
  const nextRule: NavonScaleRule = shouldSwitch
    ? prev.rule === 'global'
      ? 'local'
      : 'global'
    : prev.rule;
  return { rule: nextRule, isRuleSwitch: nextRule !== prev.rule };
}

function buildTrialFromSpec(params: {
  readonly index: number;
  readonly rule: NavonScaleRule;
  readonly isRuleSwitch: boolean;
  readonly incongruentRate: number;
  readonly baseTimeLimitMs: number;
  readonly rng: ReturnType<typeof createRng>;
  readonly previousRounds: readonly NoiseGateTrial[];
}): NoiseGateTrial {
  const {
    index,
    rule,
    isRuleSwitch,
    incongruentRate,
    baseTimeLimitMs,
    rng,
    previousRounds,
  } = params;
  const prev1 = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;

  // Ensure every session samples at least one congruent baseline trial early when none occurred yet.
  const hasCongruentYet = previousRounds.some((r) => r.isCongruent);
  const forceCongruent = !hasCongruentYet && index === 3;
  const isCongruent = forceCongruent ? true : rng.next() >= incongruentRate;

  // Prevent 3 consecutive identical expected answers.
  const forbiddenExpected =
    prev1 !== null && prev2 !== null && prev1.expectedShape === prev2.expectedShape
      ? prev1.expectedShape
      : null;

  const expectedCandidates = NAVON_SHAPES.filter((s) => s !== forbiddenExpected);

  let globalShape: NavonShape;
  let localShape: NavonShape;

  if (isCongruent) {
    // Avoid exact stimulus repetition back-to-back.
    const distinct =
      prev1 !== null && prev1.isCongruent
        ? expectedCandidates.filter((s) => s !== prev1.globalShape)
        : expectedCandidates;
    const chosen = rng.pick(distinct.length > 0 ? distinct : expectedCandidates);
    globalShape = chosen;
    localShape = chosen;
  } else {
    const pairs: { readonly globalShape: NavonShape; readonly localShape: NavonShape }[] =
      [];
    for (const g of NAVON_SHAPES) {
      for (const l of NAVON_SHAPES) {
        if (g === l) continue;
        const expected = rule === 'global' ? g : l;
        if (expected === forbiddenExpected) continue;
        if (
          prev1 !== null &&
          prev1.globalShape === g &&
          prev1.localShape === l
        ) {
          continue;
        }
        pairs.push({ globalShape: g, localShape: l });
      }
    }
    const chosenPair = rng.pick(pairs);
    globalShape = chosenPair.globalShape;
    localShape = chosenPair.localShape;
  }

  const expectedShape = rule === 'global' ? globalShape : localShape;
  const distractorShape = rule === 'global' ? localShape : globalShape;
  // Rule switches grant a brief +200ms margin to register the new banner scale.
  const timeLimitMs = Math.max(1350, baseTimeLimitMs + (isRuleSwitch ? 200 : 0));

  return {
    index,
    rule,
    globalShape,
    localShape,
    isCongruent: globalShape === localShape,
    isRuleSwitch,
    expectedShape,
    distractorShape,
    timeLimitMs,
  };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 */
export function generateAdaptiveNoiseGateTrial(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly NoiseGateTrial[],
): NoiseGateTrial {
  const stepCfg = getNoiseGateAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const { rule, isRuleSwitch } = pickNextRule(
    rng,
    stepCfg.ruleSwitchRate,
    previousRounds,
  );
  return buildTrialFromSpec({
    index: roundIndex,
    rule,
    isRuleSwitch,
    incongruentRate: stepCfg.incongruentRate,
    baseTimeLimitMs: stepCfg.roundTimeMs,
    rng,
    previousRounds,
  });
}

/**
 * Deterministic seeded generator for a full Noise Gate session.
 */
export function generateNoiseGateSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly NoiseGateTrial[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: NoiseGateTrial[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const { rule, isRuleSwitch } = pickNextRule(rng, config.ruleSwitchRate, rounds);
    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const baseTimeLimitMs = Math.round(config.roundTimeMs * paceScale);

    rounds.push(
      buildTrialFromSpec({
        index: i,
        rule,
        isRuleSwitch,
        incongruentRate: config.incongruentRate,
        baseTimeLimitMs,
        rng,
        previousRounds: rounds,
      }),
    );
  }

  return { config, rounds };
}

export function createEmptyStats(): NoiseGateSessionStats {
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
    interferenceErrorCount: 0,
    globalCorrect: 0,
    globalTotal: 0,
    localCorrect: 0,
    localTotal: 0,
    ruleSwitchCorrect: 0,
    ruleSwitchTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    congruentReactionTimesMs: [],
    incongruentReactionTimesMs: [],
    globalReactionTimesMs: [],
    localReactionTimesMs: [],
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

export function computePointsForCorrectTrial(
  trial: NoiseGateTrial,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, trial.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const incongruentBonus = !trial.isCongruent ? 25 : 0;
  const switchBonus = trial.isRuleSwitch ? 35 : 0;
  return base + speedBonus + streakBonus + incongruentBonus + switchBonus;
}

export interface NoiseGateSessionSummary {
  readonly accuracy: number;
  readonly congruentAccuracy: number | null;
  readonly incongruentAccuracy: number | null;
  readonly interferenceErrorCount: number;
  readonly meanReactionMs: number | null;
  readonly congruentMeanRtMs: number | null;
  readonly incongruentMeanRtMs: number | null;
  /**
   * Navon interference latency cost in milliseconds:
   * `mean(incongruent correct RT) - mean(congruent correct RT)`.
   */
  readonly globalVsLocalEffectMs: number | null;
  readonly globalMeanRtMs: number | null;
  readonly localMeanRtMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: NoiseGateSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): NoiseGateSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const congruentAccuracy =
    stats.congruentTotal > 0 ? stats.congruentCorrect / stats.congruentTotal : null;
  const incongruentAccuracy =
    stats.incongruentTotal > 0
      ? stats.incongruentCorrect / stats.incongruentTotal
      : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const congruentMeanRtMs = meanOf(stats.congruentReactionTimesMs);
  const incongruentMeanRtMs = meanOf(stats.incongruentReactionTimesMs);
  const globalVsLocalEffectMs =
    incongruentMeanRtMs !== null && congruentMeanRtMs !== null
      ? incongruentMeanRtMs - congruentMeanRtMs
      : null;
  const globalMeanRtMs = meanOf(stats.globalReactionTimesMs);
  const localMeanRtMs = meanOf(stats.localReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      congruentAccuracy,
      incongruentAccuracy,
      interferenceErrorCount: stats.interferenceErrorCount,
      meanReactionMs,
      congruentMeanRtMs,
      incongruentMeanRtMs,
      globalVsLocalEffectMs,
      globalMeanRtMs,
      localMeanRtMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 400) / Math.max(700, config.roundTimeMs - 400));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(
    accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1,
  );

  return {
    accuracy,
    congruentAccuracy,
    incongruentAccuracy,
    interferenceErrorCount: stats.interferenceErrorCount,
    meanReactionMs,
    congruentMeanRtMs,
    incongruentMeanRtMs,
    globalVsLocalEffectMs,
    globalMeanRtMs,
    localMeanRtMs,
    normalizedResult,
  };
}

export function createInitialNoiseGateState(): NoiseGateState {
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
    staircase: createNoiseGateStaircase(NOISE_GATE_ADAPTIVE_START_LEVEL),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function recordTrialOutcome(
  stats: NoiseGateSessionStats,
  trial: NoiseGateTrial,
  chosenShape: NavonShape | null,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): NoiseGateSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const isCongruent = trial.isCongruent;
  const isGlobal = trial.rule === 'global';
  const wasInterferenceError =
    !isCongruent && !correct && !timedOut && chosenShape === trial.distractorShape;

  const congruentReactionTimesMs =
    correct && reactionMs !== null && isCongruent
      ? [...stats.congruentReactionTimesMs, reactionMs]
      : stats.congruentReactionTimesMs;
  const incongruentReactionTimesMs =
    correct && reactionMs !== null && !isCongruent
      ? [...stats.incongruentReactionTimesMs, reactionMs]
      : stats.incongruentReactionTimesMs;
  const globalReactionTimesMs =
    correct && reactionMs !== null && isGlobal
      ? [...stats.globalReactionTimesMs, reactionMs]
      : stats.globalReactionTimesMs;
  const localReactionTimesMs =
    correct && reactionMs !== null && !isGlobal
      ? [...stats.localReactionTimesMs, reactionMs]
      : stats.localReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    congruentCorrect: stats.congruentCorrect + (isCongruent && correct ? 1 : 0),
    congruentTotal: stats.congruentTotal + (isCongruent ? 1 : 0),
    incongruentCorrect: stats.incongruentCorrect + (!isCongruent && correct ? 1 : 0),
    incongruentTotal: stats.incongruentTotal + (!isCongruent ? 1 : 0),
    interferenceErrorCount:
      stats.interferenceErrorCount + (wasInterferenceError ? 1 : 0),
    globalCorrect: stats.globalCorrect + (isGlobal && correct ? 1 : 0),
    globalTotal: stats.globalTotal + (isGlobal ? 1 : 0),
    localCorrect: stats.localCorrect + (!isGlobal && correct ? 1 : 0),
    localTotal: stats.localTotal + (!isGlobal ? 1 : 0),
    ruleSwitchCorrect:
      stats.ruleSwitchCorrect + (trial.isRuleSwitch && correct ? 1 : 0),
    ruleSwitchTotal: stats.ruleSwitchTotal + (trial.isRuleSwitch ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    congruentReactionTimesMs,
    incongruentReactionTimesMs,
    globalReactionTimesMs,
    localReactionTimesMs,
  };
}

function buildAdaptiveConfigForLevel(
  baseConfig: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getNoiseGateAdaptiveLevel(level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    incongruentRate: stepCfg.incongruentRate,
    ruleSwitchRate: stepCfg.ruleSwitchRate,
    challengeRating: computeNoiseGateAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function noiseGateReducer(
  state: NoiseGateState,
  action: NoiseGateAction,
): NoiseGateState {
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
      const startStaircase = createNoiseGateStaircase(NOISE_GATE_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly NoiseGateTrial[];

      if (isAdaptive) {
        const startStep = getNoiseGateAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          incongruentRate: startStep.incongruentRate,
          ruleSwitchRate: startStep.ruleSwitchRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveNoiseGateTrial(action.seed, 0, startStaircase.level, []),
        ];
      } else {
        const generated = generateNoiseGateSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstTrial = rounds[0];
      const firstLimit = firstTrial?.timeLimitMs ?? config.roundTimeMs;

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
      const trial = state.rounds[state.roundIndex];
      if (!trial) return state;
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }

      const reactionMs = Math.max(60, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.shape === trial.expectedShape;
      const wasInterferenceError =
        !trial.isCongruent && !isCorrect && action.shape === trial.distractorShape;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectTrial(trial, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepNoiseGateAdaptiveStaircase(state.staircase, isCorrect)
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
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordTrialOutcome(
          state.stats,
          trial,
          action.shape,
          isCorrect,
          false,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenShape: action.shape,
          expectedShape: trial.expectedShape,
          wasInterferenceError,
          pointsEarned,
          reactionMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const trial = state.rounds[state.roundIndex];
      if (!trial) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepNoiseGateAdaptiveStaircase(state.staircase, false)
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
        roundRemainingMs: 0,
        stats: recordTrialOutcome(state.stats, trial, null, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenShape: null,
          expectedShape: trial.expectedShape,
          wasInterferenceError: false,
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
        const nextAdaptiveTrial = generateAdaptiveNoiseGateTrial(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.rounds,
        );
        nextRounds = [...state.rounds, nextAdaptiveTrial];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextTrial = nextRounds[nextIndex];
      if (!nextTrial) {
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
        roundDeadlineMs: action.nowMs + nextTrial.timeLimitMs,
        roundRemainingMs: nextTrial.timeLimitMs,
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
      const trial = state.rounds[state.roundIndex];
      if (state.phase === 'playing' && trial) {
        const elapsedBeforePause = Math.max(0, trial.timeLimitMs - state.roundRemainingMs);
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
      const incongruentTotal = Math.round(total * state.config.incongruentRate);
      const congruentTotal = Math.max(0, total - incongruentTotal);
      const incongruentCorrect = isWin
        ? incongruentTotal
        : Math.max(0, Math.floor(incongruentTotal * 0.15));
      const congruentCorrect = isWin
        ? congruentTotal
        : Math.max(0, Math.min(congruentTotal, correct - incongruentCorrect));
      const globalTotal = Math.floor(total / 2);
      const localTotal = total - globalTotal;

      const syntheticStats: NoiseGateSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        congruentCorrect,
        congruentTotal,
        incongruentCorrect,
        incongruentTotal,
        interferenceErrorCount: isWin
          ? 0
          : Math.max(1, incongruentTotal - incongruentCorrect),
        globalCorrect: isWin ? globalTotal : Math.floor(correct / 2),
        globalTotal,
        localCorrect: isWin ? localTotal : correct - Math.floor(correct / 2),
        localTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [510, 560, 590] : [1320, 1490],
        congruentReactionTimesMs: isWin ? [480, 510] : [1180],
        incongruentReactionTimesMs: isWin ? [560, 590] : [1490],
        globalReactionTimesMs: isWin ? [500, 540] : [1260],
        localReactionTimesMs: isWin ? [540, 580] : [1420],
      };

      const forcedLevel = isWin ? NOISE_GATE_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createNoiseGateStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getNoiseGateAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                incongruentRate: stepCfg.incongruentRate,
                ruleSwitchRate: stepCfg.ruleSwitchRate,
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
      return assertExhaustive(action, `${GAME_ID}:noiseGateReducer`);
  }
}
