/**
 * Vault Digits — deterministic Forward & Reverse Digit Span engine.
 *
 * Flashes digit sequences inside an Art Deco vault dial using the SDK's
 * deterministic seeded RNG (`createRng`), enforces non-repeating and
 * non-monotonic digit generation, drives a real 7-tier 2-up/1-down adaptive
 * staircase (`createStaircaseState` / `stepStaircase`), and computes
 * normalized working-memory performance in `[0, 1]`.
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

export const GAME_ID = 'memory-digit-span';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const VAULT_VIEWBOX_WIDTH = 300;
export const VAULT_VIEWBOX_HEIGHT = 176;

/** Brief dark beat between consecutive flashed digits so each pulse pops clearly. */
export const INTER_DIGIT_GAP_MS = 160;

export type RecallDirection = 'forward' | 'reverse';
export type DigitSpanPhase = 'intro' | 'show' | 'input' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';
export type RoundFeedbackKind = 'correct' | 'wrong';

export interface DigitSpanRound {
  readonly index: number;
  readonly span: number;
  readonly flashMs: number;
  readonly direction: RecallDirection;
  /** Digits flashed by the vault dial in display order. */
  readonly digits: readonly number[];
  /** Exact digit sequence the player must enter (identical for forward, reversed for reverse). */
  readonly expectedDigits: readonly number[];
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly startSpan: number;
  readonly maxSpan: number;
  readonly flashMs: number;
  readonly reverseRate: number;
  readonly challengeRating: number;
}

export interface DigitSpanAdaptiveLevelConfig {
  readonly level: number;
  readonly span: number;
  readonly flashMs: number;
  readonly reverseRate: number;
  readonly challengeRating: number;
}

export const DIGIT_SPAN_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-tier 2-up / 1-down dynamic adaptive staircase for Vault Digits.
 * Steps digit span length (3 -> 8), flash pace (850ms -> 520ms),
 * and reverse-recall frequency (0% -> 75%).
 */
export const DIGIT_SPAN_ADAPTIVE_LEVELS: readonly DigitSpanAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    span: 3,
    flashMs: 850,
    reverseRate: 0,
    challengeRating: 0.16,
  },
  {
    level: 1,
    span: 4,
    flashMs: 800,
    reverseRate: 0,
    challengeRating: 0.3,
  },
  {
    level: 2,
    span: 5,
    flashMs: 740,
    reverseRate: 0.25,
    challengeRating: 0.46,
  },
  {
    level: 3,
    span: 5,
    flashMs: 680,
    reverseRate: 0.45,
    challengeRating: 0.6,
  },
  {
    level: 4,
    span: 6,
    flashMs: 640,
    reverseRate: 0.55,
    challengeRating: 0.74,
  },
  {
    level: 5,
    span: 7,
    flashMs: 580,
    reverseRate: 0.65,
    challengeRating: 0.88,
  },
  {
    level: 6,
    span: 8,
    flashMs: 520,
    reverseRate: 0.75,
    challengeRating: 1.0,
  },
]);

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly enteredDigits: readonly number[];
  readonly expectedDigits: readonly number[];
  readonly direction: RecallDirection;
  readonly span: number;
  readonly pointsEarned: number;
  readonly recallMs: number;
}

export interface DigitSpanSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly maxSpanCleared: number;
  readonly reverseCorrect: number;
  readonly reverseTotal: number;
  readonly forwardCorrect: number;
  readonly forwardTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly recallTimesMs: readonly number[];
}

export interface DigitSpanState {
  readonly phase: DigitSpanPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly DigitSpanRound[];
  readonly roundIndex: number;
  /** Index of the digit currently flashing inside `phase === 'show'`. */
  readonly showIndex: number;
  /** True while the active digit is illuminated; false during the brief inter-digit beat. */
  readonly showVisible: boolean;
  /** Digits keyed in so far during `phase === 'input'`. */
  readonly enteredDigits: readonly number[];
  /** Monotonic timestamp when input phase opened (adjusted across pauses). */
  readonly inputStartedAtMs: number;
  /** Elapsed active ms inside input before pausing so resume preserves recall timing. */
  readonly inputElapsedBeforePauseMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: DigitSpanSessionStats;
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

export type DigitSpanAction =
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
  | { readonly type: 'flash-step'; readonly nowMs: number }
  | { readonly type: 'enter-digit'; readonly digit: number; readonly nowMs: number }
  | { readonly type: 'backspace' }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

const ALL_DIGITS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function getDigitSpanAdaptiveLevel(level: number): DigitSpanAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(DIGIT_SPAN_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return DIGIT_SPAN_ADAPTIVE_LEVELS[clamped];
}

export function createDigitSpanStaircase(
  initialLevel = DIGIT_SPAN_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: DIGIT_SPAN_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 2-up / 1-down staircase transition on each resolved adaptive round. */
export function stepDigitSpanStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeDigitSpanAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getDigitSpanAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getDigitSpanAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 6,
        startSpan: 3,
        maxSpan: 4,
        flashMs: 850,
        reverseRate: 0,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 6,
        startSpan: 4,
        maxSpan: 5,
        flashMs: 760,
        reverseRate: 0.25,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 7,
        startSpan: 5,
        maxSpan: 6,
        flashMs: 660,
        reverseRate: 0.5,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 8,
        startSpan: 6,
        maxSpan: 7,
        flashMs: 560,
        reverseRate: 0.7,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 7,
        startSpan: 5,
        maxSpan: 8,
        flashMs: 740,
        reverseRate: 0.25,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

/**
 * Deterministically generate a digit sequence of length `span`:
 *  - No immediate consecutive identical digits (`d[i] !== d[i - 1]`).
 *  - No 3+ consecutive ±1 monotonic runs (e.g. `1,2,3`, `1,2,3,4`, `6,5,4`).
 */
export function generateDigitSequence(rng: Rng, span: number): readonly number[] {
  const length = Math.max(1, Math.floor(span));
  const digits: number[] = [];

  for (let i = 0; i < length; i += 1) {
    const prev = i >= 1 ? digits[i - 1] : null;
    const prev2 = i >= 2 ? digits[i - 2] : null;

    let forbiddenRunDigit: number | null = null;
    if (prev !== null && prev2 !== null) {
      const diff = prev - prev2;
      if (diff === 1) {
        forbiddenRunDigit = prev + 1;
      } else if (diff === -1) {
        forbiddenRunDigit = prev - 1;
      }
    }

    const candidates = ALL_DIGITS.filter(
      (d) => d !== prev && (forbiddenRunDigit === null || d !== forbiddenRunDigit),
    );
    digits.push(rng.pick(candidates));
  }

  return digits;
}

export function expectedSequenceFor(
  digits: readonly number[],
  direction: RecallDirection,
): readonly number[] {
  return direction === 'reverse' ? [...digits].reverse() : [...digits];
}

export function sequencesMatch(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveDigitSpanRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): DigitSpanRound {
  const stepCfg = getDigitSpanAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  // Keep round 0 forward so the player establishes vault cadence cleanly.
  const isReverse = roundIndex >= 1 && stepCfg.reverseRate > 0 && rng.next() < stepCfg.reverseRate;
  const direction: RecallDirection = isReverse ? 'reverse' : 'forward';
  const digits = generateDigitSequence(rng, stepCfg.span);

  return {
    index: roundIndex,
    span: stepCfg.span,
    flashMs: stepCfg.flashMs,
    direction,
    digits,
    expectedDigits: expectedSequenceFor(digits, direction),
  };
}

/**
 * Deterministic seeded generator for fixed-difficulty Vault Digits sessions.
 * Spans progress smoothly from `startSpan` to `maxSpan` across rounds.
 */
export function generateDigitSpanSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly DigitSpanRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: DigitSpanRound[] = [];
  let reverseGenerated = 0;

  for (let i = 0; i < config.rounds; i += 1) {
    // First half plays `startSpan`; second half steps up to `maxSpan`.
    const stepPoint = Math.ceil(config.rounds / 2);
    const span = i < stepPoint ? config.startSpan : config.maxSpan;

    let direction: RecallDirection = 'forward';
    if (config.reverseRate > 0 && i >= 1) {
      const mustEnsureReverse = reverseGenerated === 0 && i === config.rounds - 1;
      if (mustEnsureReverse || rng.next() < config.reverseRate) {
        direction = 'reverse';
        reverseGenerated += 1;
      }
    }

    const digits = generateDigitSequence(rng, span);
    rounds.push({
      index: i,
      span,
      flashMs: config.flashMs,
      direction,
      digits,
      expectedDigits: expectedSequenceFor(digits, direction),
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): DigitSpanSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    maxSpanCleared: 0,
    reverseCorrect: 0,
    reverseTotal: 0,
    forwardCorrect: 0,
    forwardTotal: 0,
    streak: 0,
    bestStreak: 0,
    recallTimesMs: [],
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
  round: DigitSpanRound,
  nextStreak: number,
): number {
  const spanPoints = 80 + round.span * 25;
  const reverseBonus = round.direction === 'reverse' ? 45 : 0;
  const streakBonus = Math.min(nextStreak, 7) * 15;
  return spanPoints + reverseBonus + streakBonus;
}

export interface DigitSpanSessionSummary {
  readonly accuracy: number;
  readonly reverseAccuracy: number | null;
  readonly maxSpanCleared: number;
  readonly meanRecallMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: DigitSpanSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): DigitSpanSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const reverseAccuracy =
    stats.reverseTotal > 0 ? stats.reverseCorrect / stats.reverseTotal : null;
  const meanRecallMs = meanOf(stats.recallTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      reverseAccuracy,
      maxSpanCleared: stats.maxSpanCleared,
      meanRecallMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.roundsPlayed === 0 || stats.correctCount === 0) {
    return {
      accuracy,
      reverseAccuracy,
      maxSpanCleared: stats.maxSpanCleared,
      meanRecallMs,
      normalizedResult: 0,
    };
  }

  // Span ceiling reflects the target upper span achievable in the active difficulty.
  const targetSpanCeiling = config.level === 'adaptive' ? 7 : config.maxSpan;
  const spanScore = clamp01(stats.maxSpanCleared / Math.max(1, targetSpanCeiling));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(6, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.72 + spanScore * 0.18 + streakScore * 0.1);

  return {
    accuracy,
    reverseAccuracy,
    maxSpanCleared: stats.maxSpanCleared,
    meanRecallMs,
    normalizedResult,
  };
}

export function createInitialDigitSpanState(): DigitSpanState {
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
    showIndex: 0,
    showVisible: true,
    enteredDigits: [],
    inputStartedAtMs: 0,
    inputElapsedBeforePauseMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createDigitSpanStaircase(DIGIT_SPAN_ADAPTIVE_START_LEVEL),
    adaptiveLevel: DIGIT_SPAN_ADAPTIVE_START_LEVEL,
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
  stats: DigitSpanSessionStats,
  round: DigitSpanRound,
  isCorrect: boolean,
  recallMs: number,
  pointsEarned: number,
): DigitSpanSessionStats {
  const nextStreak = isCorrect ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const isReverse = round.direction === 'reverse';

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (isCorrect ? 1 : 0),
    wrongCount: stats.wrongCount + (isCorrect ? 0 : 1),
    maxSpanCleared: isCorrect ? Math.max(stats.maxSpanCleared, round.span) : stats.maxSpanCleared,
    reverseCorrect: stats.reverseCorrect + (isReverse && isCorrect ? 1 : 0),
    reverseTotal: stats.reverseTotal + (isReverse ? 1 : 0),
    forwardCorrect: stats.forwardCorrect + (!isReverse && isCorrect ? 1 : 0),
    forwardTotal: stats.forwardTotal + (!isReverse ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    recallTimesMs: [...stats.recallTimesMs, recallMs],
  };
}

export function digitSpanReducer(
  state: DigitSpanState,
  action: DigitSpanAction,
): DigitSpanState {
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
      const startStaircase = createDigitSpanStaircase(DIGIT_SPAN_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly DigitSpanRound[];

      if (isAdaptive) {
        const startStep = getDigitSpanAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          startSpan: startStep.span,
          flashMs: startStep.flashMs,
          reverseRate: startStep.reverseRate,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveDigitSpanRound(action.seed, 0, startStaircase.level)];
      } else {
        const generated = generateDigitSpanSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      return {
        ...state,
        phase: 'show',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        showIndex: 0,
        showVisible: true,
        enteredDigits: [],
        inputStartedAtMs: action.nowMs,
        inputElapsedBeforePauseMs: 0,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: startStaircase,
        adaptiveLevel: startStaircase.level,
        adaptiveLevelsHistory: isAdaptive ? [startStaircase.level] : [],
        forced: false,
        forcedNormalized: null,
        persistState: 'idle',
        persistedXp: 0,
        persistedCoins: 0,
        lastError: null,
      };
    }

    case 'flash-step': {
      if (state.phase !== 'show' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      if (state.showVisible) {
        // Finished showing the last digit -> open keypad input immediately.
        if (state.showIndex >= round.digits.length - 1) {
          return {
            ...state,
            phase: 'input',
            showVisible: false,
            enteredDigits: [],
            inputStartedAtMs: action.nowMs,
            inputElapsedBeforePauseMs: 0,
          };
        }
        // Enter brief inter-digit dark beat before the next digit flashes.
        return {
          ...state,
          showVisible: false,
        };
      }

      // Inter-digit beat completed -> illuminate the next digit.
      return {
        ...state,
        showIndex: state.showIndex + 1,
        showVisible: true,
      };
    }

    case 'enter-digit': {
      if (state.phase !== 'input' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (!Number.isInteger(action.digit) || action.digit < 0 || action.digit > 9) {
        return state;
      }
      if (state.enteredDigits.length >= round.expectedDigits.length) {
        return state;
      }

      const nextEntered = [...state.enteredDigits, action.digit];
      if (nextEntered.length < round.expectedDigits.length) {
        return {
          ...state,
          enteredDigits: nextEntered,
        };
      }

      // Final digit entered -> auto-submit and score the round.
      const isCorrect = sequencesMatch(nextEntered, round.expectedDigits);
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect ? computePointsForCorrectRound(round, nextStreak) : 0;
      const recallMs = Math.max(80, Math.round(action.nowMs - state.inputStartedAtMs));

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepDigitSpanStaircase(state.staircase, isCorrect)
          : state.staircase;

      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getDigitSpanAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                startSpan: stepCfg.span,
                flashMs: stepCfg.flashMs,
                reverseRate: stepCfg.reverseRate,
                challengeRating: computeDigitSpanAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        enteredDigits: nextEntered,
        config: nextConfig,
        staircase: nextStaircase,
        adaptiveLevel: nextStaircase.level,
        stats: recordRoundOutcome(state.stats, round, isCorrect, recallMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          enteredDigits: nextEntered,
          expectedDigits: round.expectedDigits,
          direction: round.direction,
          span: round.span,
          pointsEarned,
          recallMs,
        },
      };
    }

    case 'backspace': {
      if (state.phase !== 'input' || state.paused) return state;
      if (state.enteredDigits.length === 0) return state;
      return {
        ...state,
        enteredDigits: state.enteredDigits.slice(0, -1),
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= state.config.rounds) {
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
        const nextRound = generateAdaptiveDigitSpanRound(
          state.seed,
          nextIndex,
          state.adaptiveLevel,
        );
        nextRounds = [...state.rounds, nextRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
      }

      if (!nextRounds[nextIndex]) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      return {
        ...state,
        phase: 'show',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        showIndex: 0,
        showVisible: true,
        enteredDigits: [],
        inputStartedAtMs: action.nowMs,
        inputElapsedBeforePauseMs: 0,
        lastFeedback: null,
      };
    }

    case 'pause': {
      const inSession =
        state.phase === 'show' || state.phase === 'input' || state.phase === 'feedback';
      if (!inSession || state.paused) return state;
      const elapsed =
        state.phase === 'input'
          ? Math.max(0, action.nowMs - state.inputStartedAtMs)
          : state.inputElapsedBeforePauseMs;
      return {
        ...state,
        paused: true,
        inputElapsedBeforePauseMs: elapsed,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      if (state.phase === 'input') {
        return {
          ...state,
          paused: false,
          inputStartedAtMs: action.nowMs - state.inputElapsedBeforePauseMs,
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
      const correct = isWin ? total : Math.max(0, Math.floor(total * 0.15));
      const reverseTotal = state.config.reverseRate > 0 ? Math.max(1, Math.floor(total / 2)) : 0;
      const reverseCorrect = isWin ? reverseTotal : 0;
      const forwardTotal = total - reverseTotal;
      const forwardCorrect = Math.min(forwardTotal, Math.max(0, correct - reverseCorrect));
      const syntheticStats: DigitSpanSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 225 : correct * 155,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        maxSpanCleared: isWin ? state.config.maxSpan : correct > 0 ? state.config.startSpan : 0,
        reverseCorrect,
        reverseTotal,
        forwardCorrect,
        forwardTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : correct > 0 ? 1 : 0,
        recallTimesMs: isWin ? [1850, 2100, 2240] : [3600, 4100],
      };

      const forcedAdaptiveLevel = isWin ? DIGIT_SPAN_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getDigitSpanAdaptiveLevel(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              startSpan: forcedStep.span,
              flashMs: forcedStep.flashMs,
              reverseRate: forcedStep.reverseRate,
              challengeRating: forcedStep.challengeRating,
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
        forcedNormalized: isWin ? 0.96 : 0.14,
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
      return assertExhaustive(action, `${GAME_ID}:digitSpanReducer`);
  }
}
