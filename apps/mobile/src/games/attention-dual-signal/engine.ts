/**
 * Twin Beacons (`attention-dual-signal`) — deterministic Divided-Attention engine.
 *
 * Simultaneously pairs a Left Canyon Beacon (geometric emblem + colorblind-safe
 * tone label) with a Right Astrolabe Beacon (numeral 1–9). On every trial, the
 * player verifies whether BOTH beacons satisfy their active rules while resisting
 * single-match lures and adapting cleanly to periodic rule shifts.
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

export const GAME_ID = 'attention-dual-signal';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type BeaconShape =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'hexagon';

export type BeaconTone = 'coral' | 'amber' | 'teal' | 'indigo';

export const BEACON_SHAPES: readonly BeaconShape[] = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'star',
  'hexagon',
] as const;

export const BEACON_TONES: readonly BeaconTone[] = [
  'coral',
  'amber',
  'teal',
  'indigo',
] as const;

export const BEACON_NUMBERS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export type LeftRuleId =
  | 'star-or-diamond'
  | 'warm-tone'
  | 'rounded-shape'
  | 'cool-tone'
  | 'angled-shape'
  | 'circle-or-hexagon';

export type RightRuleId = 'even' | 'odd' | 'gt-5' | 'lt-5';

export interface LeftRuleSpec {
  readonly id: LeftRuleId;
  readonly label: string;
  readonly kind: 'shape' | 'tone';
  readonly matches: (shape: BeaconShape, tone: BeaconTone) => boolean;
}

export interface RightRuleSpec {
  readonly id: RightRuleId;
  readonly label: string;
  readonly matches: (value: number) => boolean;
}

export const LEFT_RULES: readonly LeftRuleSpec[] = Object.freeze([
  {
    id: 'star-or-diamond',
    label: 'STAR or DIAMOND',
    kind: 'shape',
    matches: (shape) => shape === 'star' || shape === 'diamond',
  },
  {
    id: 'warm-tone',
    label: 'WARM (Coral/Amber)',
    kind: 'tone',
    matches: (_shape, tone) => tone === 'coral' || tone === 'amber',
  },
  {
    id: 'rounded-shape',
    label: 'ROUNDED (Circle/Star)',
    kind: 'shape',
    matches: (shape) => shape === 'circle' || shape === 'star',
  },
  {
    id: 'cool-tone',
    label: 'COOL (Teal/Indigo)',
    kind: 'tone',
    matches: (_shape, tone) => tone === 'teal' || tone === 'indigo',
  },
  {
    id: 'angled-shape',
    label: 'ANGLED (Square/Triangle)',
    kind: 'shape',
    matches: (shape) => shape === 'square' || shape === 'triangle',
  },
  {
    id: 'circle-or-hexagon',
    label: 'CIRCLE or HEXAGON',
    kind: 'shape',
    matches: (shape) => shape === 'circle' || shape === 'hexagon',
  },
]);

export const RIGHT_RULES: readonly RightRuleSpec[] = Object.freeze([
  {
    id: 'even',
    label: 'EVEN',
    matches: (value) => value % 2 === 0,
  },
  {
    id: 'odd',
    label: 'ODD',
    matches: (value) => value % 2 !== 0,
  },
  {
    id: 'gt-5',
    label: 'GREATER THAN 5',
    matches: (value) => value > 5,
  },
  {
    id: 'lt-5',
    label: 'LESS THAN 5',
    matches: (value) => value < 5,
  },
]);

export function getLeftRule(id: LeftRuleId): LeftRuleSpec {
  const found = LEFT_RULES.find((rule) => rule.id === id);
  return found ?? LEFT_RULES[0];
}

export function getRightRule(id: RightRuleId): RightRuleSpec {
  const found = RIGHT_RULES.find((rule) => rule.id === id);
  return found ?? RIGHT_RULES[0];
}

export function shapeLabel(shape: BeaconShape): string {
  switch (shape) {
    case 'circle':
      return 'Circle';
    case 'square':
      return 'Square';
    case 'triangle':
      return 'Triangle';
    case 'diamond':
      return 'Diamond';
    case 'star':
      return 'Star';
    case 'hexagon':
      return 'Hexagon';
  }
}

export function toneLabel(tone: BeaconTone): string {
  switch (tone) {
    case 'coral':
      return 'Coral';
    case 'amber':
      return 'Amber';
    case 'teal':
      return 'Teal';
    case 'indigo':
      return 'Indigo';
  }
}

export type TrialCondition = 'both' | 'left-only' | 'right-only' | 'neither';
export type BeaconChoice = 'both' | 'not-both';

export interface DualSignalTrial {
  readonly index: number;
  readonly leftRuleId: LeftRuleId;
  readonly rightRuleId: RightRuleId;
  readonly leftShape: BeaconShape;
  readonly leftTone: BeaconTone;
  readonly rightNumber: number;
  readonly leftMatches: boolean;
  readonly rightMatches: boolean;
  readonly condition: TrialCondition;
  readonly isLure: boolean;
  readonly isRuleSwitch: boolean;
  readonly ruleBlockAge: number;
  readonly expectedChoice: BeaconChoice;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly ruleSwitchEvery: number;
  readonly lureRate: number;
  readonly challengeRating: number;
}

export interface DualSignalAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly ruleSwitchEvery: number;
  readonly lureRate: number;
  readonly challengeRating: number;
}

export const DUAL_SIGNAL_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-step 3-up / 1-down adaptive staircase for Twin Beacons.
 * Scales response window, rule-switch cadence, and single-match lure density.
 */
export const DUAL_SIGNAL_ADAPTIVE_LEVELS: readonly DualSignalAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      roundTimeMs: 3600,
      ruleSwitchEvery: 20,
      lureRate: 0.45,
      challengeRating: 0.16,
    },
    {
      level: 1,
      roundTimeMs: 3150,
      ruleSwitchEvery: 10,
      lureRate: 0.50,
      challengeRating: 0.32,
    },
    {
      level: 2,
      roundTimeMs: 2750,
      ruleSwitchEvery: 7,
      lureRate: 0.55,
      challengeRating: 0.48,
    },
    {
      level: 3,
      roundTimeMs: 2400,
      ruleSwitchEvery: 6,
      lureRate: 0.58,
      challengeRating: 0.62,
    },
    {
      level: 4,
      roundTimeMs: 2100,
      ruleSwitchEvery: 5,
      lureRate: 0.62,
      challengeRating: 0.76,
    },
    {
      level: 5,
      roundTimeMs: 1850,
      ruleSwitchEvery: 4,
      lureRate: 0.65,
      challengeRating: 0.88,
    },
    {
      level: 6,
      roundTimeMs: 1620,
      ruleSwitchEvery: 4,
      lureRate: 0.68,
      challengeRating: 1.0,
    },
  ]);

export function getDualSignalAdaptiveLevel(level: number): DualSignalAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(DUAL_SIGNAL_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return DUAL_SIGNAL_ADAPTIVE_LEVELS[clamped];
}

export function createDualSignalStaircase(
  startLevel: number = DUAL_SIGNAL_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: DUAL_SIGNAL_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepDualSignalAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeDualSignalAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getDualSignalAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getDualSignalAdaptiveLevel(lvl).challengeRating,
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
        roundTimeMs: 3600,
        ruleSwitchEvery: 20,
        lureRate: 0.45,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 18,
        roundTimeMs: 2800,
        ruleSwitchEvery: 6,
        lureRate: 0.55,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 20,
        roundTimeMs: 2250,
        ruleSwitchEvery: 5,
        lureRate: 0.62,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 24,
        roundTimeMs: 1800,
        ruleSwitchEvery: 4,
        lureRate: 0.68,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startStep = getDualSignalAdaptiveLevel(DUAL_SIGNAL_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 20,
        roundTimeMs: startStep.roundTimeMs,
        ruleSwitchEvery: startStep.ruleSwitchEvery,
        lureRate: startStep.lureRate,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastTrialFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenChoice: BeaconChoice | null;
  readonly expectedChoice: BeaconChoice;
  readonly wasLureTrap: boolean;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface DualSignalSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly bothCorrect: number;
  readonly bothTotal: number;
  readonly lureCorrect: number;
  readonly lureTotal: number;
  readonly lureTrapCount: number;
  readonly neitherCorrect: number;
  readonly neitherTotal: number;
  readonly ruleSwitchCorrect: number;
  readonly ruleSwitchTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type TwinBeaconsPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface TwinBeaconsState {
  readonly phase: TwinBeaconsPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly DualSignalTrial[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: DualSignalSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type TwinBeaconsAction =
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
  | { readonly type: 'answer'; readonly choice: BeaconChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

interface LeftStimulus {
  readonly shape: BeaconShape;
  readonly tone: BeaconTone;
}

const ALL_LEFT_STIMULI: readonly LeftStimulus[] = BEACON_SHAPES.flatMap((shape) =>
  BEACON_TONES.map((tone) => ({ shape, tone })),
);

function pickLeftStimulus(
  rng: ReturnType<typeof createRng>,
  rule: LeftRuleSpec,
  wantMatch: boolean,
  prev: DualSignalTrial | null,
): LeftStimulus {
  const candidates = ALL_LEFT_STIMULI.filter(
    (item) => rule.matches(item.shape, item.tone) === wantMatch,
  );
  // Avoid repeating the exact same left emblem back-to-back when alternatives exist.
  const distinct =
    prev !== null
      ? candidates.filter(
          (item) => item.shape !== prev.leftShape || item.tone !== prev.leftTone,
        )
      : candidates;
  return rng.pick(distinct.length > 0 ? distinct : candidates);
}

function pickRightNumber(
  rng: ReturnType<typeof createRng>,
  rule: RightRuleSpec,
  wantMatch: boolean,
  prev: DualSignalTrial | null,
): number {
  const candidates = BEACON_NUMBERS.filter((num) => rule.matches(num) === wantMatch);
  const distinct =
    prev !== null ? candidates.filter((num) => num !== prev.rightNumber) : candidates;
  return rng.pick(distinct.length > 0 ? distinct : candidates);
}

/**
 * Sample a trial condition targeting ~45% BOTH, ~22% left-only lure,
 * ~22% right-only lure, and ~11% neither, scaled smoothly by `lureRate`
 * while preventing 3+ consecutive identical answers.
 */
function pickCondition(
  rng: ReturnType<typeof createRng>,
  lureRate: number,
  previousRounds: readonly DualSignalTrial[],
): TrialCondition {
  const prev1 = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;
  const forceNotBoth =
    prev1?.expectedChoice === 'both' && prev2?.expectedChoice === 'both';
  const forceBoth =
    prev1?.expectedChoice === 'not-both' && prev2?.expectedChoice === 'not-both';

  if (forceBoth) {
    return 'both';
  }

  const bothProb = 0.45;
  const roll = rng.next();
  if (!forceNotBoth && roll < bothProb) {
    return 'both';
  }

  // Among 'not-both' trials (55% baseline), scale single-match lure density with lureRate.
  // At lureRate=0.55: singleLureShare ≈ 0.80 -> ~22% left-only, ~22% right-only, ~11% neither.
  const singleLureShare = Math.min(0.92, Math.max(0.62, 0.36 + lureRate * 0.8));
  const subRoll = rng.next();
  if (subRoll < singleLureShare) {
    // Balance left-only and right-only lures, nudging away from repeating the same lure side.
    if (prev1?.condition === 'left-only' && rng.next() < 0.65) {
      return 'right-only';
    }
    if (prev1?.condition === 'right-only' && rng.next() < 0.65) {
      return 'left-only';
    }
    return rng.next() < 0.5 ? 'left-only' : 'right-only';
  }
  return 'neither';
}

function buildTrialFromSpec(params: {
  readonly index: number;
  readonly leftRuleId: LeftRuleId;
  readonly rightRuleId: RightRuleId;
  readonly condition: TrialCondition;
  readonly isRuleSwitch: boolean;
  readonly ruleBlockAge: number;
  readonly baseTimeLimitMs: number;
  readonly rng: ReturnType<typeof createRng>;
  readonly prev: DualSignalTrial | null;
}): DualSignalTrial {
  const {
    index,
    leftRuleId,
    rightRuleId,
    condition,
    isRuleSwitch,
    ruleBlockAge,
    baseTimeLimitMs,
    rng,
    prev,
  } = params;
  const leftRule = getLeftRule(leftRuleId);
  const rightRule = getRightRule(rightRuleId);

  const wantLeft = condition === 'both' || condition === 'left-only';
  const wantRight = condition === 'both' || condition === 'right-only';

  const leftStimulus = pickLeftStimulus(rng, leftRule, wantLeft, prev);
  const rightNumber = pickRightNumber(rng, rightRule, wantRight, prev);

  const leftMatches = leftRule.matches(leftStimulus.shape, leftStimulus.tone);
  const rightMatches = rightRule.matches(rightNumber);
  const expectedChoice: BeaconChoice = leftMatches && rightMatches ? 'both' : 'not-both';
  const isLure = leftMatches !== rightMatches;
  // Rule-switch trials grant a brief +250ms read margin so new rules feel fair.
  const timeLimitMs = Math.max(1350, baseTimeLimitMs + (isRuleSwitch ? 250 : 0));

  return {
    index,
    leftRuleId,
    rightRuleId,
    leftShape: leftStimulus.shape,
    leftTone: leftStimulus.tone,
    rightNumber,
    leftMatches,
    rightMatches,
    condition,
    isLure,
    isRuleSwitch,
    ruleBlockAge,
    expectedChoice,
    timeLimitMs,
  };
}

function pickInitialRulePair(rng: ReturnType<typeof createRng>): {
  readonly leftRuleId: LeftRuleId;
  readonly rightRuleId: RightRuleId;
} {
  return {
    leftRuleId: rng.pick(LEFT_RULES).id,
    rightRuleId: rng.pick(RIGHT_RULES).id,
  };
}

function pickSwitchedRulePair(
  rng: ReturnType<typeof createRng>,
  prevLeft: LeftRuleId,
  prevRight: RightRuleId,
): {
  readonly leftRuleId: LeftRuleId;
  readonly rightRuleId: RightRuleId;
} {
  const otherLeft = LEFT_RULES.filter((rule) => rule.id !== prevLeft);
  const otherRight = RIGHT_RULES.filter((rule) => rule.id !== prevRight);
  return {
    leftRuleId: rng.pick(otherLeft).id,
    rightRuleId: rng.pick(otherRight).id,
  };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 * Respects rule-switch cadence based on the live staircase tier and honors
 * recent answer/stimulus history.
 */
export function generateAdaptiveDualSignalTrial(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly DualSignalTrial[],
): DualSignalTrial {
  const stepCfg = getDualSignalAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prev = previousRounds[previousRounds.length - 1] ?? null;

  let leftRuleId: LeftRuleId;
  let rightRuleId: RightRuleId;
  let isRuleSwitch = false;
  let ruleBlockAge = 1;

  if (prev === null) {
    const initial = pickInitialRulePair(rng);
    leftRuleId = initial.leftRuleId;
    rightRuleId = initial.rightRuleId;
  } else if (prev.ruleBlockAge >= stepCfg.ruleSwitchEvery) {
    const switched = pickSwitchedRulePair(rng, prev.leftRuleId, prev.rightRuleId);
    leftRuleId = switched.leftRuleId;
    rightRuleId = switched.rightRuleId;
    isRuleSwitch = true;
    ruleBlockAge = 1;
  } else {
    leftRuleId = prev.leftRuleId;
    rightRuleId = prev.rightRuleId;
    ruleBlockAge = prev.ruleBlockAge + 1;
  }

  const condition = pickCondition(rng, stepCfg.lureRate, previousRounds);

  return buildTrialFromSpec({
    index: roundIndex,
    leftRuleId,
    rightRuleId,
    condition,
    isRuleSwitch,
    ruleBlockAge,
    baseTimeLimitMs: stepCfg.roundTimeMs,
    rng,
    prev,
  });
}

/**
 * Deterministic seeded generator for a full Twin Beacons session.
 */
export function generateDualSignalSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly DualSignalTrial[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: DualSignalTrial[] = [];

  let { leftRuleId, rightRuleId } = pickInitialRulePair(rng);
  let ruleBlockAge = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    const prev = rounds[i - 1] ?? null;
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;

    let isRuleSwitch = false;
    if (i > 0 && ruleBlockAge >= config.ruleSwitchEvery) {
      const switched = pickSwitchedRulePair(rng, leftRuleId, rightRuleId);
      leftRuleId = switched.leftRuleId;
      rightRuleId = switched.rightRuleId;
      isRuleSwitch = true;
      ruleBlockAge = 1;
    } else {
      ruleBlockAge += 1;
    }

    const paceScale =
      level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const baseTimeLimitMs = Math.round(config.roundTimeMs * paceScale);
    const condition = pickCondition(rng, config.lureRate, rounds);

    rounds.push(
      buildTrialFromSpec({
        index: i,
        leftRuleId,
        rightRuleId,
        condition,
        isRuleSwitch,
        ruleBlockAge,
        baseTimeLimitMs,
        rng,
        prev,
      }),
    );
  }

  return { config, rounds };
}

export function createEmptyStats(): DualSignalSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    bothCorrect: 0,
    bothTotal: 0,
    lureCorrect: 0,
    lureTotal: 0,
    lureTrapCount: 0,
    neitherCorrect: 0,
    neitherTotal: 0,
    ruleSwitchCorrect: 0,
    ruleSwitchTotal: 0,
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

export function computePointsForCorrectTrial(
  trial: DualSignalTrial,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, trial.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const lureBonus = trial.isLure ? 25 : 0;
  const switchBonus = trial.isRuleSwitch ? 35 : 0;
  return base + speedBonus + streakBonus + lureBonus + switchBonus;
}

export interface DualSignalSessionSummary {
  readonly accuracy: number;
  readonly bothAccuracy: number | null;
  readonly lureAccuracy: number | null;
  readonly lureTrapCount: number;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: DualSignalSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): DualSignalSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const bothAccuracy =
    stats.bothTotal > 0 ? stats.bothCorrect / stats.bothTotal : null;
  const lureAccuracy =
    stats.lureTotal > 0 ? stats.lureCorrect / stats.lureTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      bothAccuracy,
      lureAccuracy,
      lureTrapCount: stats.lureTrapCount,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 450) / Math.max(700, config.roundTimeMs - 450));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(10, config.rounds)) : 0;

  const normalizedResult = clamp01(
    accuracy * 0.72 + speedScore * 0.18 + streakScore * 0.1,
  );

  return {
    accuracy,
    bothAccuracy,
    lureAccuracy,
    lureTrapCount: stats.lureTrapCount,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialTwinBeaconsState(): TwinBeaconsState {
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
    staircase: createDualSignalStaircase(DUAL_SIGNAL_ADAPTIVE_START_LEVEL),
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
  stats: DualSignalSessionStats,
  trial: DualSignalTrial,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): DualSignalSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const isBoth = trial.condition === 'both';
  const isLure = trial.isLure;
  const isNeither = trial.condition === 'neither';

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    bothCorrect: stats.bothCorrect + (isBoth && correct ? 1 : 0),
    bothTotal: stats.bothTotal + (isBoth ? 1 : 0),
    lureCorrect: stats.lureCorrect + (isLure && correct ? 1 : 0),
    lureTotal: stats.lureTotal + (isLure ? 1 : 0),
    lureTrapCount: stats.lureTrapCount + (isLure && !correct ? 1 : 0),
    neitherCorrect: stats.neitherCorrect + (isNeither && correct ? 1 : 0),
    neitherTotal: stats.neitherTotal + (isNeither ? 1 : 0),
    ruleSwitchCorrect:
      stats.ruleSwitchCorrect + (trial.isRuleSwitch && correct ? 1 : 0),
    ruleSwitchTotal: stats.ruleSwitchTotal + (trial.isRuleSwitch ? 1 : 0),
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
  const stepCfg = getDualSignalAdaptiveLevel(level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    ruleSwitchEvery: stepCfg.ruleSwitchEvery,
    lureRate: stepCfg.lureRate,
    challengeRating: computeDualSignalAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function twinBeaconsReducer(
  state: TwinBeaconsState,
  action: TwinBeaconsAction,
): TwinBeaconsState {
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
      const startStaircase = createDualSignalStaircase(DUAL_SIGNAL_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly DualSignalTrial[];

      if (isAdaptive) {
        const startStep = getDualSignalAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          ruleSwitchEvery: startStep.ruleSwitchEvery,
          lureRate: startStep.lureRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveDualSignalTrial(action.seed, 0, startStaircase.level, []),
        ];
      } else {
        const generated = generateDualSignalSession(action.seed, state.difficulty);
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
      const isCorrect = action.choice === trial.expectedChoice;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectTrial(trial, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepDualSignalAdaptiveStaircase(state.staircase, isCorrect)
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
          isCorrect,
          false,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenChoice: action.choice,
          expectedChoice: trial.expectedChoice,
          wasLureTrap: trial.isLure && !isCorrect,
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
          ? stepDualSignalAdaptiveStaircase(state.staircase, false)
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
        stats: recordTrialOutcome(state.stats, trial, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenChoice: null,
          expectedChoice: trial.expectedChoice,
          wasLureTrap: trial.isLure,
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
        const nextAdaptiveTrial = generateAdaptiveDualSignalTrial(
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
      const bothTotal = Math.round(total * 0.45);
      const lureTotal = Math.round(total * 0.44);
      const neitherTotal = Math.max(0, total - bothTotal - lureTotal);
      const lureCorrect = isWin ? lureTotal : Math.max(0, Math.floor(lureTotal * 0.2));
      const bothCorrect = isWin
        ? bothTotal
        : Math.max(0, Math.min(bothTotal, correct - lureCorrect));
      const syntheticStats: DualSignalSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 170 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        bothCorrect,
        bothTotal,
        lureCorrect,
        lureTotal,
        lureTrapCount: lureTotal - lureCorrect,
        neitherCorrect: isWin ? neitherTotal : 0,
        neitherTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [540, 590, 620] : [1480, 1620],
      };

      const forcedLevel = isWin ? DUAL_SIGNAL_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createDualSignalStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getDualSignalAdaptiveLevel(forcedLevel);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                ruleSwitchEvery: stepCfg.ruleSwitchEvery,
                lureRate: stepCfg.lureRate,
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
      return assertExhaustive(action, `${GAME_ID}:twinBeaconsReducer`);
  }
}
