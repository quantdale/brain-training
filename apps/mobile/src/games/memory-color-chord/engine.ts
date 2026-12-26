/**
 * Chime Sequence — deterministic Harmonic Blossom Pad Chord Sequence engine.
 *
 * Illuminates tactile jewel pads in rhythm (explicitly allowing consecutive
 * repeats separated by a crisp dark gap beat so every repeat is visible),
 * scales from 4 pads (2x2) to 6 pads (3x2) across a real 7-tier 2-up/1-down
 * adaptive staircase (`createStaircaseState` / `stepStaircase`), and computes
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

export const GAME_ID = 'memory-color-chord';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type ChimePadId = 0 | 1 | 2 | 3 | 4 | 5;
export type ChimePadCount = 4 | 6;
export type ChimePadShape = 'circle' | 'triangle' | 'diamond' | 'star' | 'hexagon' | 'crescent';
export type ChimePhase = 'intro' | 'showing' | 'input' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';
export type RoundFeedbackKind = 'correct' | 'wrong';

export interface ChimePadSpec {
  readonly id: ChimePadId;
  readonly numeral: string;
  readonly name: string;
  readonly shortName: string;
  readonly shape: ChimePadShape;
  readonly restBg: string;
  readonly restBgDark: string;
  readonly litBg: string;
  readonly border: string;
  readonly litBorder: string;
  readonly lip: string;
  readonly ripple: string;
  readonly ink: string;
  readonly litInk: string;
  readonly badgeBg: string;
}

/**
 * Six colorblind-safe harmonic blossom jewel pads, each pairing a distinct hue,
 * unique geometric emblem, and crisp numeral badge (`1..6`).
 */
export const CHIME_PADS: readonly ChimePadSpec[] = Object.freeze([
  {
    id: 0,
    numeral: '1',
    name: 'Rose Circle',
    shortName: 'Rose',
    shape: 'circle',
    restBg: '#FCE7F3',
    restBgDark: '#3B1530',
    litBg: '#F43F5E',
    border: '#E11D48',
    litBorder: '#FFF1F2',
    lip: '#9F1239',
    ripple: '#FDA4AF',
    ink: '#9F1239',
    litInk: '#FFFFFF',
    badgeBg: '#BE123C',
  },
  {
    id: 1,
    numeral: '2',
    name: 'Amber Triangle',
    shortName: 'Amber',
    shape: 'triangle',
    restBg: '#FEF3C7',
    restBgDark: '#3B280D',
    litBg: '#F59E0B',
    border: '#D97706',
    litBorder: '#FFFBEB',
    lip: '#92400E',
    ripple: '#FDE68A',
    ink: '#92400E',
    litInk: '#FFFFFF',
    badgeBg: '#B45309',
  },
  {
    id: 2,
    numeral: '3',
    name: 'Jade Diamond',
    shortName: 'Jade',
    shape: 'diamond',
    restBg: '#D1FAE5',
    restBgDark: '#0E3328',
    litBg: '#10B981',
    border: '#059669',
    litBorder: '#ECFDF5',
    lip: '#065F46',
    ripple: '#6EE7B7',
    ink: '#065F46',
    litInk: '#FFFFFF',
    badgeBg: '#047857',
  },
  {
    id: 3,
    numeral: '4',
    name: 'Indigo Star',
    shortName: 'Indigo',
    shape: 'star',
    restBg: '#E0E7FF',
    restBgDark: '#1E1B4B',
    litBg: '#6366F1',
    border: '#4F46E5',
    litBorder: '#EEF2FF',
    lip: '#3730A3',
    ripple: '#A5B4FC',
    ink: '#3730A3',
    litInk: '#FFFFFF',
    badgeBg: '#4338CA',
  },
  {
    id: 4,
    numeral: '5',
    name: 'Plum Hexagon',
    shortName: 'Plum',
    shape: 'hexagon',
    restBg: '#F3E8FF',
    restBgDark: '#321447',
    litBg: '#A855F7',
    border: '#9333EA',
    litBorder: '#FAF5FF',
    lip: '#6B21A8',
    ripple: '#D8B4FE',
    ink: '#6B21A8',
    litInk: '#FFFFFF',
    badgeBg: '#7E22CE',
  },
  {
    id: 5,
    numeral: '6',
    name: 'Coral Crescent',
    shortName: 'Coral',
    shape: 'crescent',
    restBg: '#FFEDD5',
    restBgDark: '#431D11',
    litBg: '#FB7185',
    border: '#EA580C',
    litBorder: '#FFF7ED',
    lip: '#9A3412',
    ripple: '#FDBA74',
    ink: '#9A3412',
    litInk: '#FFFFFF',
    badgeBg: '#C2410C',
  },
]);

export interface ChimeRound {
  readonly index: number;
  readonly padCount: ChimePadCount;
  readonly sequenceLength: number;
  readonly pulseMs: number;
  readonly gapMs: number;
  readonly sequence: readonly ChimePadId[];
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly padCount: ChimePadCount;
  readonly startLength: number;
  readonly maxLength: number;
  readonly pulseMs: number;
  readonly gapMs: number;
  readonly challengeRating: number;
}

export interface ChimeAdaptiveLevelConfig {
  readonly level: number;
  readonly padCount: ChimePadCount;
  readonly sequenceLength: number;
  readonly pulseMs: number;
  readonly gapMs: number;
  readonly challengeRating: number;
}

export const CHIME_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-tier 2-up / 1-down dynamic adaptive staircase for Chime Sequence.
 * Tiers 0-2 use the 4-pad 2x2 blossom cluster; tiers 3-6 unlock the 6-pad 3x2 cluster
 * while stepping sequence length (3 -> 8) and rhythmic pace (600ms/220ms -> 360ms/140ms).
 */
export const CHIME_ADAPTIVE_LEVELS: readonly ChimeAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    padCount: 4,
    sequenceLength: 3,
    pulseMs: 600,
    gapMs: 220,
    challengeRating: 0.16,
  },
  {
    level: 1,
    padCount: 4,
    sequenceLength: 4,
    pulseMs: 540,
    gapMs: 200,
    challengeRating: 0.3,
  },
  {
    level: 2,
    padCount: 4,
    sequenceLength: 5,
    pulseMs: 480,
    gapMs: 180,
    challengeRating: 0.46,
  },
  {
    level: 3,
    padCount: 6,
    sequenceLength: 5,
    pulseMs: 460,
    gapMs: 170,
    challengeRating: 0.62,
  },
  {
    level: 4,
    padCount: 6,
    sequenceLength: 6,
    pulseMs: 420,
    gapMs: 160,
    challengeRating: 0.76,
  },
  {
    level: 5,
    padCount: 6,
    sequenceLength: 7,
    pulseMs: 390,
    gapMs: 150,
    challengeRating: 0.88,
  },
  {
    level: 6,
    padCount: 6,
    sequenceLength: 8,
    pulseMs: 360,
    gapMs: 140,
    challengeRating: 1.0,
  },
]);

export interface LastChimeFeedback {
  readonly kind: RoundFeedbackKind;
  readonly expectedSequence: readonly ChimePadId[];
  readonly enteredSequence: readonly ChimePadId[];
  readonly expectedPadId: ChimePadId | null;
  readonly wrongPadId: ChimePadId | null;
  readonly failedAtStep: number | null;
  readonly sequenceLength: number;
  readonly pointsEarned: number;
  readonly recallMs: number;
}

export interface ChimeSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly perfectRounds: number;
  readonly missedRounds: number;
  readonly maxChainCleared: number;
  readonly stepsMatched: number;
  readonly totalSteps: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly recallTimesMs: readonly number[];
}

export interface ChimeSequenceState {
  readonly phase: ChimePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly ChimeRound[];
  readonly roundIndex: number;
  /** Index of the note currently showing inside `phase === 'showing'`. */
  readonly showIndex: number;
  /** True while the active pad is illuminated; false during the inter-pulse gap beat. */
  readonly showLit: boolean;
  /** Pads pressed correctly so far during `phase === 'input'`. */
  readonly enteredSequence: readonly ChimePadId[];
  /** Monotonic timestamp when input phase opened (adjusted across pauses). */
  readonly inputStartedAtMs: number;
  /** Elapsed active ms inside input before pausing so resume preserves recall timing. */
  readonly inputElapsedBeforePauseMs: number;
  readonly lastFeedback: LastChimeFeedback | null;
  readonly stats: ChimeSessionStats;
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

export type ChimeSequenceAction =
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
  | { readonly type: 'pulse-step'; readonly nowMs: number }
  | { readonly type: 'press-pad'; readonly padId: number; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

const PAD_IDS_FOUR: readonly ChimePadId[] = [0, 1, 2, 3] as const;
const PAD_IDS_SIX: readonly ChimePadId[] = [0, 1, 2, 3, 4, 5] as const;

export function padsForCount(padCount: ChimePadCount): readonly ChimePadSpec[] {
  return CHIME_PADS.slice(0, padCount);
}

export function getChimeAdaptiveLevel(level: number): ChimeAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(CHIME_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return CHIME_ADAPTIVE_LEVELS[clamped];
}

export function createChimeStaircase(
  initialLevel = CHIME_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: CHIME_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 2-up / 1-down staircase transition on each resolved adaptive round. */
export function stepChimeStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeChimeAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getChimeAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getChimeAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 6,
        padCount: 4,
        startLength: 3,
        maxLength: 4,
        pulseMs: 600,
        gapMs: 220,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 6,
        padCount: 4,
        startLength: 4,
        maxLength: 5,
        pulseMs: 520,
        gapMs: 190,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 7,
        padCount: 6,
        startLength: 5,
        maxLength: 6,
        pulseMs: 450,
        gapMs: 170,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 8,
        padCount: 6,
        startLength: 6,
        maxLength: 8,
        pulseMs: 380,
        gapMs: 150,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 7,
        padCount: 4,
        startLength: 5,
        maxLength: 8,
        pulseMs: 480,
        gapMs: 180,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

/**
 * Deterministically generate a chime chord sequence of length `sequenceLength`
 * across `padCount` pads:
 *  - Consecutive double repeats (`seq[i] === seq[i - 1]`) are explicitly allowed
 *    so rhythm and inter-pulse gaps remain core to the memory challenge.
 *  - 3+ identical consecutive taps are prevented so sequences stay musically
 *    varied and always use at least two distinct pads when length >= 3.
 */
export function generateChimeSequence(
  rng: Rng,
  sequenceLength: number,
  padCount: ChimePadCount,
): readonly ChimePadId[] {
  const length = Math.max(1, Math.floor(sequenceLength));
  const pool = padCount === 6 ? PAD_IDS_SIX : PAD_IDS_FOUR;
  const sequence: ChimePadId[] = [];

  for (let i = 0; i < length; i += 1) {
    const prev = i >= 1 ? sequence[i - 1] : null;
    const prev2 = i >= 2 ? sequence[i - 2] : null;
    const forbiddenTriple = prev !== null && prev2 !== null && prev === prev2 ? prev : null;

    const candidates =
      forbiddenTriple === null ? pool : pool.filter((pad) => pad !== forbiddenTriple);
    sequence.push(rng.pick(candidates));
  }

  return sequence;
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveChimeRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): ChimeRound {
  const stepCfg = getChimeAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const sequence = generateChimeSequence(rng, stepCfg.sequenceLength, stepCfg.padCount);

  return {
    index: roundIndex,
    padCount: stepCfg.padCount,
    sequenceLength: stepCfg.sequenceLength,
    pulseMs: stepCfg.pulseMs,
    gapMs: stepCfg.gapMs,
    sequence,
  };
}

/**
 * Deterministic seeded generator for fixed-difficulty Chime Sequence sessions.
 * Sequence lengths step smoothly from `startLength` to `maxLength` across rounds.
 */
export function generateChimeSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly ChimeRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: ChimeRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const spanRange = config.maxLength - config.startLength;
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 1;
    const sequenceLength =
      spanRange <= 1
        ? i < Math.ceil(config.rounds / 2)
          ? config.startLength
          : config.maxLength
        : Math.round(config.startLength + spanRange * progress);

    const sequence = generateChimeSequence(rng, sequenceLength, config.padCount);
    rounds.push({
      index: i,
      padCount: config.padCount,
      sequenceLength,
      pulseMs: config.pulseMs,
      gapMs: config.gapMs,
      sequence,
    });
  }

  return { config, rounds };
}

export function createEmptyStats(): ChimeSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    perfectRounds: 0,
    missedRounds: 0,
    maxChainCleared: 0,
    stepsMatched: 0,
    totalSteps: 0,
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
  round: ChimeRound,
  nextStreak: number,
): number {
  const basePoints = 75 + round.sequenceLength * 28;
  const sixPadBonus = round.padCount === 6 ? 35 : 0;
  const streakBonus = Math.min(nextStreak, 7) * 15;
  return basePoints + sixPadBonus + streakBonus;
}

export interface ChimeSessionSummary {
  readonly accuracy: number;
  readonly stepAccuracy: number;
  readonly maxChainCleared: number;
  readonly perfectRounds: number;
  readonly meanRecallMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: ChimeSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): ChimeSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.perfectRounds / stats.roundsPlayed : 0;
  const stepAccuracy = stats.totalSteps > 0 ? stats.stepsMatched / stats.totalSteps : 0;
  const meanRecallMs = meanOf(stats.recallTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      stepAccuracy,
      maxChainCleared: stats.maxChainCleared,
      perfectRounds: stats.perfectRounds,
      meanRecallMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.roundsPlayed === 0) {
    return {
      accuracy,
      stepAccuracy,
      maxChainCleared: stats.maxChainCleared,
      perfectRounds: stats.perfectRounds,
      meanRecallMs,
      normalizedResult: 0,
    };
  }

  // Target chain ceiling reflects the upper sequence length achievable in the mode.
  const targetChainCeiling = config.level === 'adaptive' ? 7 : config.maxLength;
  const chainScore = clamp01(stats.maxChainCleared / Math.max(1, targetChainCeiling));
  const normalizedResult = clamp01(accuracy * 0.65 + chainScore * 0.2 + stepAccuracy * 0.15);

  return {
    accuracy,
    stepAccuracy,
    maxChainCleared: stats.maxChainCleared,
    perfectRounds: stats.perfectRounds,
    meanRecallMs,
    normalizedResult,
  };
}

export function createInitialChimeSequenceState(): ChimeSequenceState {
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
    showLit: true,
    enteredSequence: [],
    inputStartedAtMs: 0,
    inputElapsedBeforePauseMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createChimeStaircase(CHIME_ADAPTIVE_START_LEVEL),
    adaptiveLevel: CHIME_ADAPTIVE_START_LEVEL,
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
  stats: ChimeSessionStats,
  round: ChimeRound,
  isCorrect: boolean,
  stepsMatchedInRound: number,
  recallMs: number,
  pointsEarned: number,
): ChimeSessionStats {
  const nextStreak = isCorrect ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    perfectRounds: stats.perfectRounds + (isCorrect ? 1 : 0),
    missedRounds: stats.missedRounds + (isCorrect ? 0 : 1),
    maxChainCleared: isCorrect
      ? Math.max(stats.maxChainCleared, round.sequenceLength)
      : stats.maxChainCleared,
    stepsMatched: stats.stepsMatched + stepsMatchedInRound,
    totalSteps: stats.totalSteps + round.sequenceLength,
    streak: nextStreak,
    bestStreak: nextBestStreak,
    recallTimesMs: [...stats.recallTimesMs, recallMs],
  };
}

export function chimeSequenceReducer(
  state: ChimeSequenceState,
  action: ChimeSequenceAction,
): ChimeSequenceState {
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
      const startStaircase = createChimeStaircase(CHIME_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly ChimeRound[];

      if (isAdaptive) {
        const startStep = getChimeAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          padCount: startStep.padCount,
          startLength: startStep.sequenceLength,
          pulseMs: startStep.pulseMs,
          gapMs: startStep.gapMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveChimeRound(action.seed, 0, startStaircase.level)];
      } else {
        const generated = generateChimeSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      return {
        ...state,
        phase: 'showing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        showIndex: 0,
        showLit: true,
        enteredSequence: [],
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

    case 'pulse-step': {
      if (state.phase !== 'showing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      if (state.showLit) {
        // Finished showing the final note -> open pad replay immediately.
        if (state.showIndex >= round.sequence.length - 1) {
          return {
            ...state,
            phase: 'input',
            showLit: false,
            enteredSequence: [],
            inputStartedAtMs: action.nowMs,
            inputElapsedBeforePauseMs: 0,
          };
        }
        // Enter crisp dark gap beat so consecutive repeat taps pop unmistakably.
        return {
          ...state,
          showLit: false,
        };
      }

      // Gap beat completed -> illuminate the next chime pad.
      return {
        ...state,
        showIndex: state.showIndex + 1,
        showLit: true,
      };
    }

    case 'press-pad': {
      if (state.phase !== 'input' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (!Number.isInteger(action.padId) || action.padId < 0 || action.padId >= round.padCount) {
        return state;
      }

      const stepIndex = state.enteredSequence.length;
      if (stepIndex >= round.sequence.length) {
        return state;
      }

      const pressedPad = action.padId as ChimePadId;
      const expectedPad = round.sequence[stepIndex];
      const nextEntered = [...state.enteredSequence, pressedPad];

      // Immediate wrong-pad press finishes the round as a miss.
      if (pressedPad !== expectedPad) {
        const recallMs = Math.max(80, Math.round(action.nowMs - state.inputStartedAtMs));
        const nextStaircase =
          state.difficulty === 'adaptive'
            ? stepChimeStaircase(state.staircase, false)
            : state.staircase;
        const nextConfig =
          state.difficulty === 'adaptive'
            ? (() => {
                const stepCfg = getChimeAdaptiveLevel(nextStaircase.level);
                return {
                  ...state.config,
                  padCount: stepCfg.padCount,
                  startLength: stepCfg.sequenceLength,
                  pulseMs: stepCfg.pulseMs,
                  gapMs: stepCfg.gapMs,
                  challengeRating: computeChimeAdaptiveChallengeRating(
                    nextStaircase.level,
                    state.adaptiveLevelsHistory,
                  ),
                };
              })()
            : state.config;

        return {
          ...state,
          phase: 'feedback',
          enteredSequence: nextEntered,
          config: nextConfig,
          staircase: nextStaircase,
          adaptiveLevel: nextStaircase.level,
          stats: recordRoundOutcome(state.stats, round, false, stepIndex, recallMs, 0),
          lastFeedback: {
            kind: 'wrong',
            expectedSequence: round.sequence,
            enteredSequence: nextEntered,
            expectedPadId: expectedPad,
            wrongPadId: pressedPad,
            failedAtStep: stepIndex,
            sequenceLength: round.sequenceLength,
            pointsEarned: 0,
            recallMs,
          },
        };
      }

      // Matched step; continue waiting if more notes remain.
      if (nextEntered.length < round.sequence.length) {
        return {
          ...state,
          enteredSequence: nextEntered,
        };
      }

      // Final note matched -> complete round with emerald correct feedback.
      const nextStreak = state.stats.streak + 1;
      const pointsEarned = computePointsForCorrectRound(round, nextStreak);
      const recallMs = Math.max(80, Math.round(action.nowMs - state.inputStartedAtMs));
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepChimeStaircase(state.staircase, true)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getChimeAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                padCount: stepCfg.padCount,
                startLength: stepCfg.sequenceLength,
                pulseMs: stepCfg.pulseMs,
                gapMs: stepCfg.gapMs,
                challengeRating: computeChimeAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        enteredSequence: nextEntered,
        config: nextConfig,
        staircase: nextStaircase,
        adaptiveLevel: nextStaircase.level,
        stats: recordRoundOutcome(
          state.stats,
          round,
          true,
          round.sequenceLength,
          recallMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: 'correct',
          expectedSequence: round.sequence,
          enteredSequence: nextEntered,
          expectedPadId: null,
          wrongPadId: null,
          failedAtStep: null,
          sequenceLength: round.sequenceLength,
          pointsEarned,
          recallMs,
        },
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
        const nextRound = generateAdaptiveChimeRound(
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
        phase: 'showing',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        showIndex: 0,
        showLit: true,
        enteredSequence: [],
        inputStartedAtMs: action.nowMs,
        inputElapsedBeforePauseMs: 0,
        lastFeedback: null,
      };
    }

    case 'pause': {
      const inSession =
        state.phase === 'showing' || state.phase === 'input' || state.phase === 'feedback';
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
      const perfect = isWin ? total : Math.max(0, Math.floor(total * 0.15));
      const avgLength = Math.round((state.config.startLength + state.config.maxLength) / 2);
      const totalSteps = total * avgLength;
      const stepsMatched = isWin ? totalSteps : Math.max(0, Math.floor(totalSteps * 0.25));
      const syntheticStats: ChimeSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 240 : perfect * 160,
        roundsPlayed: total,
        perfectRounds: perfect,
        missedRounds: total - perfect,
        maxChainCleared: isWin
          ? state.config.maxLength
          : perfect > 0
            ? state.config.startLength
            : 0,
        stepsMatched,
        totalSteps,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : perfect > 0 ? 1 : 0,
        recallTimesMs: isWin ? [1650, 1920, 2140] : [3200, 3850],
      };

      const forcedAdaptiveLevel = isWin ? CHIME_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getChimeAdaptiveLevel(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              padCount: forcedStep.padCount,
              startLength: forcedStep.sequenceLength,
              pulseMs: forcedStep.pulseMs,
              gapMs: forcedStep.gapMs,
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
      return assertExhaustive(action, `${GAME_ID}:chimeSequenceReducer`);
  }
}
