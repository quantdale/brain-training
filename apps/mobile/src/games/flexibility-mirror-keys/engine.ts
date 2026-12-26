/**
 * Polarity Swap — deterministic Stimulus-Response Spatial Compatibility Flip
 * (Antisaccade / Reverse-Polarity Reflex) engine.
 *
 * Each trial illuminates an Aurora orb on either the LEFT or RIGHT pillar under
 * one of two active polarity rules:
 *  - `direct` (`SAME SIDE`): tap the SAME paddle as the glowing orb.
 *  - `inverted` (`OPPOSITE SIDE`): tap the OPPOSITE paddle from the glowing orb.
 *
 * Tracks psychophysical `inversionCostMs` (`meanInvertedCorrectRt - meanDirectCorrectRt`),
 * `invertedAccuracy`, and `ruleSwitchCount`. Adaptive mode runs a real 7-tier
 * 3-up / 1-down staircase via `@/sdk/adaptive`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'flexibility-mirror-keys';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const STAGE_VIEWBOX_WIDTH = 300;
export const STAGE_VIEWBOX_HEIGHT = 188;

export type Side = 'left' | 'right';
export type PolarityMode = 'direct' | 'inverted';

export const SIDES: readonly Side[] = ['left', 'right'] as const;

export interface PolarityRound {
  readonly index: number;
  readonly polarity: PolarityMode;
  /** True when active polarity is inverted (`OPPOSITE SIDE`). */
  readonly isInverted: boolean;
  /** True when the polarity flipped relative to the immediately preceding trial. */
  readonly isRuleSwitch: boolean;
  /** Which pillar the glowing Aurora orb illuminates (`left` or `right`). */
  readonly orbSide: Side;
  /** Canonical response: `direct` -> `orbSide`, `inverted` -> `oppositeSide(orbSide)`. */
  readonly expectedSide: Side;
  readonly timeLimitMs: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly invertRate: number;
  readonly switchRate: number;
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

export interface PolaritySessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly directCorrect: number;
  readonly directTotal: number;
  readonly invertedCorrect: number;
  readonly invertedTotal: number;
  readonly ruleSwitchCount: number;
  readonly ruleSwitchCorrect: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly directCorrectReactionTimesMs: readonly number[];
  readonly invertedCorrectReactionTimesMs: readonly number[];
}

export type PolaritySwapPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface PolarityAdaptiveLevelConfig {
  readonly level: number;
  readonly roundTimeMs: number;
  readonly invertRate: number;
  readonly switchRate: number;
  readonly challengeRating: number;
}

export const POLARITY_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-tier 3-up / 1-down dynamic adaptive staircase for Polarity Swap.
 * Steps response window, inversion rate, and polarity switch frequency.
 */
export const POLARITY_ADAPTIVE_LEVELS: readonly PolarityAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      roundTimeMs: 2500,
      invertRate: 0.25,
      switchRate: 0.18,
      challengeRating: 0.16,
    },
    {
      level: 1,
      roundTimeMs: 2200,
      invertRate: 0.35,
      switchRate: 0.28,
      challengeRating: 0.30,
    },
    {
      level: 2,
      roundTimeMs: 1950,
      invertRate: 0.45,
      switchRate: 0.38,
      challengeRating: 0.46,
    },
    {
      level: 3,
      roundTimeMs: 1750,
      invertRate: 0.52,
      switchRate: 0.48,
      challengeRating: 0.62,
    },
    {
      level: 4,
      roundTimeMs: 1550,
      invertRate: 0.58,
      switchRate: 0.58,
      challengeRating: 0.76,
    },
    {
      level: 5,
      roundTimeMs: 1380,
      invertRate: 0.64,
      switchRate: 0.66,
      challengeRating: 0.88,
    },
    {
      level: 6,
      roundTimeMs: 1220,
      invertRate: 0.70,
      switchRate: 0.74,
      challengeRating: 1.00,
    },
  ]);

export const POLARITY_STAIRCASE_CONFIG = Object.freeze({
  rule: '3-up-1-down' as const,
  maxTier: POLARITY_ADAPTIVE_LEVELS.length - 1,
});

export interface PolaritySwapState {
  readonly phase: PolaritySwapPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly PolarityRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: PolaritySessionStats;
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

export type PolaritySwapAction =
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

export function oppositeSide(side: Side): Side {
  return side === 'left' ? 'right' : 'left';
}

export function oppositePolarity(polarity: PolarityMode): PolarityMode {
  return polarity === 'direct' ? 'inverted' : 'direct';
}

export function sideLabel(side: Side): string {
  return side === 'left' ? 'Left' : 'Right';
}

export function expectedSideFor(polarity: PolarityMode, orbSide: Side): Side {
  return polarity === 'direct' ? orbSide : oppositeSide(orbSide);
}

export function getPolarityAdaptiveLevel(
  level: number,
): PolarityAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(POLARITY_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return POLARITY_ADAPTIVE_LEVELS[clamped];
}

export function createPolarityStaircase(
  initialLevel = POLARITY_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, POLARITY_STAIRCASE_CONFIG);
}

/**
 * Step the shared SDK 3-up / 1-down staircase on each resolved adaptive trial.
 */
export function stepPolarityAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computePolarityAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getPolarityAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getPolarityAdaptiveLevel(lvl).challengeRating,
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
        roundTimeMs: 2500,
        invertRate: 0.28,
        switchRate: 0.22,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 22,
        roundTimeMs: 1980,
        invertRate: 0.45,
        switchRate: 0.38,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 24,
        roundTimeMs: 1620,
        invertRate: 0.58,
        switchRate: 0.54,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 28,
        roundTimeMs: 1320,
        invertRate: 0.68,
        switchRate: 0.68,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 22,
        roundTimeMs: 1950,
        invertRate: 0.45,
        switchRate: 0.38,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

/**
 * Compute polarity transition probability so the 2-state chain matches both
 * `switchRate` (overall flip cadence) and `invertRate` (share of inverted rounds).
 */
function transitionProbability(
  prevPolarity: PolarityMode,
  invertRate: number,
  switchRate: number,
): number {
  const targetShare = prevPolarity === 'direct' ? invertRate : 1 - invertRate;
  return Math.max(0.08, Math.min(0.92, switchRate * 2 * targetShare));
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 * Prevents 3+ identical expected taps in a row and guarantees both direct and
 * inverted trials plus rule switches appear early in the run.
 */
export function generateAdaptivePolarityRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly PolarityRound[],
): PolarityRound {
  const stepCfg = getPolarityAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const prev2 = previousRounds[previousRounds.length - 2] ?? null;

  let polarity: PolarityMode;
  let isRuleSwitch: boolean;
  if (roundIndex === 0 || prev === null) {
    polarity = 'direct';
    isRuleSwitch = false;
  } else {
    const switchesSoFar = previousRounds.filter((r) => r.isRuleSwitch).length;
    const forceFirstSwitch = roundIndex === 3 && switchesSoFar === 0;
    const pSwitch = transitionProbability(
      prev.polarity,
      stepCfg.invertRate,
      stepCfg.switchRate,
    );
    isRuleSwitch = forceFirstSwitch || rng.next() < pSwitch;
    polarity = isRuleSwitch ? oppositePolarity(prev.polarity) : prev.polarity;
  }

  const prevExpected = prev?.expectedSide ?? null;
  const avoidPrevExpected =
    prevExpected !== null && prev2?.expectedSide === prevExpected;
  let expectedSide = rng.pick(SIDES);
  if (avoidPrevExpected && expectedSide === prevExpected) {
    expectedSide = oppositeSide(prevExpected);
  }

  const orbSide = expectedSideFor(polarity, expectedSide);
  // Brief +180ms read margin when polarity flips relative to the prior round.
  const timeLimitMs = Math.max(
    1050,
    stepCfg.roundTimeMs + (isRuleSwitch ? 180 : 0),
  );

  return {
    index: roundIndex,
    polarity,
    isInverted: polarity === 'inverted',
    isRuleSwitch,
    orbSide,
    expectedSide: expectedSideFor(polarity, orbSide),
    timeLimitMs,
  };
}

/**
 * Deterministic seeded generator for a full session of Polarity Swap rounds.
 */
export function generatePolaritySession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly PolarityRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: PolarityRound[] = [];

  let prevPolarity: PolarityMode = 'direct';
  let prevExpected: Side | null = null;
  let sameExpectedStreak = 0;
  let switchesGenerated = 0;
  let directGenerated = 0;
  let invertedGenerated = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;

    let polarity: PolarityMode;
    let isRuleSwitch: boolean;
    if (i === 0) {
      polarity = 'direct';
      isRuleSwitch = false;
    } else {
      const effectiveSwitchRate = Math.min(
        0.8,
        config.switchRate * (0.86 + 0.24 * progress),
      );
      const effectiveInvertRate = Math.min(
        0.78,
        config.invertRate * (0.9 + 0.18 * progress),
      );
      const currentPolarity: PolarityMode = prevPolarity;
      const mustEnsureSwitch = i === 3 && switchesGenerated === 0;
      const mustEnsureInverted: boolean =
        i === config.rounds - 1 &&
        invertedGenerated === 0 &&
        currentPolarity === 'direct';
      const mustEnsureDirect: boolean =
        i === config.rounds - 2 &&
        directGenerated === 0 &&
        currentPolarity === 'inverted';
      const pSwitch = transitionProbability(
        currentPolarity,
        effectiveInvertRate,
        effectiveSwitchRate,
      );
      isRuleSwitch =
        mustEnsureSwitch ||
        mustEnsureInverted ||
        mustEnsureDirect ||
        rng.next() < pSwitch;
      polarity = isRuleSwitch ? oppositePolarity(currentPolarity) : currentPolarity;
      if (isRuleSwitch) {
        switchesGenerated += 1;
      }
    }
    prevPolarity = polarity;
    if (polarity === 'inverted') invertedGenerated += 1;
    else directGenerated += 1;

    let expectedSide = rng.pick(SIDES);
    if (expectedSide === prevExpected && sameExpectedStreak >= 2) {
      expectedSide = oppositeSide(prevExpected);
    }

    if (expectedSide === prevExpected) {
      sameExpectedStreak += 1;
    } else {
      prevExpected = expectedSide;
      sameExpectedStreak = 1;
    }

    const orbSide = expectedSideFor(polarity, expectedSide);

    const paceScale =
      level === 'adaptive'
        ? 1 - progress * 0.14
        : level === 'hard' || level === 'expert'
          ? 1 - progress * 0.08
          : 1;
    const baseTimeMs = Math.round(config.roundTimeMs * paceScale);
    const timeLimitMs = Math.max(
      1050,
      baseTimeMs + (isRuleSwitch ? 180 : 0),
    );

    rounds.push({
      index: i,
      polarity,
      isInverted: polarity === 'inverted',
      isRuleSwitch,
      orbSide,
      expectedSide: expectedSideFor(polarity, orbSide),
      timeLimitMs,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): PolaritySessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    directCorrect: 0,
    directTotal: 0,
    invertedCorrect: 0,
    invertedTotal: 0,
    ruleSwitchCount: 0,
    ruleSwitchCorrect: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    directCorrectReactionTimesMs: [],
    invertedCorrectReactionTimesMs: [],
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
  round: PolarityRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const inversionBonus = round.isInverted ? 25 : 0;
  const switchBonus = round.isRuleSwitch ? 30 : 0;
  return base + speedBonus + streakBonus + inversionBonus + switchBonus;
}

export interface PolaritySessionSummary {
  readonly accuracy: number;
  readonly invertedAccuracy: number | null;
  readonly ruleSwitchAccuracy: number | null;
  readonly meanReactionMs: number | null;
  /** Antisaccade / inversion cost: `meanInvertedCorrectRt - meanDirectCorrectRt`. */
  readonly inversionCostMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: PolaritySessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): PolaritySessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const invertedAccuracy =
    stats.invertedTotal > 0 ? stats.invertedCorrect / stats.invertedTotal : null;
  const ruleSwitchAccuracy =
    stats.ruleSwitchCount > 0
      ? stats.ruleSwitchCorrect / stats.ruleSwitchCount
      : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const directMean = meanOf(stats.directCorrectReactionTimesMs);
  const invertedMean = meanOf(stats.invertedCorrectReactionTimesMs);
  const inversionCostMs =
    directMean !== null && invertedMean !== null
      ? invertedMean - directMean
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      invertedAccuracy,
      ruleSwitchAccuracy,
      meanReactionMs,
      inversionCostMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(
          1 - (meanReactionMs - 340) / Math.max(520, config.roundTimeMs - 340),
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
    invertedAccuracy,
    ruleSwitchAccuracy,
    meanReactionMs,
    inversionCostMs,
    normalizedResult,
  };
}

export function createInitialPolaritySwapState(): PolaritySwapState {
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
    staircase: createPolarityStaircase(POLARITY_ADAPTIVE_START_LEVEL),
    adaptiveLevel: POLARITY_ADAPTIVE_START_LEVEL,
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
  stats: PolaritySessionStats,
  round: PolarityRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): PolaritySessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null
      ? [...stats.reactionTimesMs, reactionMs]
      : stats.reactionTimesMs;
  const directCorrectReactionTimesMs =
    correct && reactionMs !== null && !round.isInverted
      ? [...stats.directCorrectReactionTimesMs, reactionMs]
      : stats.directCorrectReactionTimesMs;
  const invertedCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isInverted
      ? [...stats.invertedCorrectReactionTimesMs, reactionMs]
      : stats.invertedCorrectReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    directCorrect: stats.directCorrect + (!round.isInverted && correct ? 1 : 0),
    directTotal: stats.directTotal + (!round.isInverted ? 1 : 0),
    invertedCorrect:
      stats.invertedCorrect + (round.isInverted && correct ? 1 : 0),
    invertedTotal: stats.invertedTotal + (round.isInverted ? 1 : 0),
    ruleSwitchCount: stats.ruleSwitchCount + (round.isRuleSwitch ? 1 : 0),
    ruleSwitchCorrect:
      stats.ruleSwitchCorrect + (round.isRuleSwitch && correct ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    directCorrectReactionTimesMs,
    invertedCorrectReactionTimesMs,
  };
}

function adaptiveConfigForStep(
  base: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getPolarityAdaptiveLevel(level);
  return {
    ...base,
    roundTimeMs: stepCfg.roundTimeMs,
    invertRate: stepCfg.invertRate,
    switchRate: stepCfg.switchRate,
    challengeRating: computePolarityAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function polaritySwapReducer(
  state: PolaritySwapState,
  action: PolaritySwapAction,
): PolaritySwapState {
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
      const freshStaircase = createPolarityStaircase(POLARITY_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly PolarityRound[];

      if (isAdaptive) {
        const startStep = getPolarityAdaptiveLevel(POLARITY_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          invertRate: startStep.invertRate,
          switchRate: startStep.switchRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptivePolarityRound(
            action.seed,
            0,
            POLARITY_ADAPTIVE_START_LEVEL,
            [],
          ),
        ];
      } else {
        const generated = generatePolaritySession(action.seed, state.difficulty);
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
          ? stepPolarityAdaptiveStaircase(state.staircase, isCorrect)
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
          ? stepPolarityAdaptiveStaircase(state.staircase, false)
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
        const nextAdaptiveRound = generateAdaptivePolarityRound(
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
      const switches = Math.max(3, Math.floor(total * 0.4));
      const syntheticStats: PolaritySessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : correct * 100,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        directCorrect: Math.ceil(correct / 2),
        directTotal: Math.ceil(total / 2),
        invertedCorrect: Math.floor(correct / 2),
        invertedTotal: Math.floor(total / 2),
        ruleSwitchCount: switches,
        ruleSwitchCorrect: isWin ? switches : 0,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [380, 440, 490] : [1240, 1410],
        directCorrectReactionTimesMs: isWin ? [380] : [1240],
        invertedCorrectReactionTimesMs: isWin ? [490] : [1410],
      };
      const forcedAdaptiveLevel = isWin
        ? POLARITY_ADAPTIVE_LEVELS.length - 1
        : 0;
      const forcedStep = getPolarityAdaptiveLevel(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStep.roundTimeMs,
              invertRate: forcedStep.invertRate,
              switchRate: forcedStep.switchRate,
              challengeRating: forcedStep.challengeRating,
            }
          : state.config;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createPolarityStaircase(forcedAdaptiveLevel)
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
      return assertExhaustive(action, `${GAME_ID}:polaritySwapReducer`);
  }
}
