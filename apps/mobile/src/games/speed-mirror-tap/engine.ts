/**
 * Dual Key (`speed-mirror-tap`) — deterministic 4-lane visual-motor reflex &
 * Double-Pearl combo sprint engine.
 *
 * Uses the SDK's deterministic seeded RNG (`createRng`) and 3-up / 1-down
 * adaptive staircase (`createStaircaseState` / `stepStaircase`) over 7 discrete
 * beat-window & Double-Pearl frequency levels, supports any-order two-tap locks
 * with `+350ms` extra tap budget on Double-Pearl beats, manages pause-safe
 * timing, and computes bounded normalized performance scores in `[0, 1]`.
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

export const GAME_ID = 'speed-mirror-tap';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const STAGE_VIEWBOX_WIDTH = 320;
export const STAGE_VIEWBOX_HEIGHT = 204;

export type LaneIndex = 0 | 1 | 2 | 3;

export const LANES: readonly LaneIndex[] = [0, 1, 2, 3] as const;

export type LaneEmblem = 'wave' | 'shell' | 'star' | 'anchor';

export interface LaneDescriptor {
  readonly index: LaneIndex;
  readonly keyNumber: string;
  readonly emblem: LaneEmblem;
  readonly label: string;
}

export const LANE_DESCRIPTORS: readonly LaneDescriptor[] = Object.freeze([
  { index: 0, keyNumber: '1', emblem: 'wave', label: 'Wave' },
  { index: 1, keyNumber: '2', emblem: 'shell', label: 'Shell' },
  { index: 2, keyNumber: '3', emblem: 'star', label: 'Star' },
  { index: 3, keyNumber: '4', emblem: 'anchor', label: 'Anchor' },
]);

/** All 6 unordered distinct lane pairs for Double-Pearl beats, sorted ascending. */
export const DOUBLE_LANE_PAIRS: readonly (readonly [LaneIndex, LaneIndex])[] = Object.freeze([
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 2],
  [1, 3],
  [2, 3],
]);

/** Extra response budget added to Double-Pearl beats so two crisp taps feel fair. */
export const DOUBLE_PEARL_BONUS_MS = 350;

export interface DualKeyBeat {
  readonly index: number;
  /** Active glowing lane indices (sorted ascending: length 1 for Single, length 2 for Double). */
  readonly targetLanes: readonly LaneIndex[];
  /** True when 2 lanes are lit and must both be tapped (in any order). */
  readonly isDouble: boolean;
  /** Total beat window in ms (includes `DOUBLE_PEARL_BONUS_MS` when `isDouble` is true). */
  readonly timeLimitMs: number;
  /** Subtle deterministic decorative current phase (0..3). */
  readonly wavePhase: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly beats: number;
  readonly beatTimeMs: number;
  readonly doubleRate: number;
  readonly challengeRating: number;
}

export type BeatFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastBeatFeedback {
  readonly kind: BeatFeedbackKind;
  readonly wrongLane: LaneIndex | null;
  readonly expectedLanes: readonly LaneIndex[];
  readonly lockedLanes: readonly LaneIndex[];
  readonly isDouble: boolean;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface DualKeySessionStats {
  readonly score: number;
  readonly beatsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly singleCorrect: number;
  readonly singleTotal: number;
  readonly doubleCorrect: number;
  readonly doubleTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly singleReactionTimesMs: readonly number[];
  readonly doubleReactionTimesMs: readonly number[];
}

export type DualKeyPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface DualKeyAdaptiveLevelConfig {
  readonly level: number;
  readonly beatTimeMs: number;
  readonly doubleRate: number;
  readonly challengeRating: number;
}

export const DUAL_KEY_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level 3-up / 1-down dynamic adaptive staircase for Dual Key.
 * Tightens the beat window and raises Double-Pearl frequency from 0% to 75%.
 */
export const DUAL_KEY_ADAPTIVE_LEVELS: readonly DualKeyAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, beatTimeMs: 2200, doubleRate: 0.0, challengeRating: 0.16 },
  { level: 1, beatTimeMs: 1950, doubleRate: 0.15, challengeRating: 0.30 },
  { level: 2, beatTimeMs: 1750, doubleRate: 0.30, challengeRating: 0.46 },
  { level: 3, beatTimeMs: 1600, doubleRate: 0.45, challengeRating: 0.62 },
  { level: 4, beatTimeMs: 1450, doubleRate: 0.55, challengeRating: 0.76 },
  { level: 5, beatTimeMs: 1320, doubleRate: 0.65, challengeRating: 0.88 },
  { level: 6, beatTimeMs: 1200, doubleRate: 0.75, challengeRating: 1.00 },
]);

export interface DualKeyState {
  readonly phase: DualKeyPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly beats: readonly DualKeyBeat[];
  readonly beatIndex: number;
  readonly beatStartedAtMs: number;
  readonly beatDeadlineMs: number;
  readonly beatRemainingMs: number;
  /** Target lanes already struck and locked emerald during the active beat. */
  readonly lockedLanes: readonly LaneIndex[];
  readonly lastFeedback: LastBeatFeedback | null;
  readonly stats: DualKeySessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevel: number;
  readonly adaptiveCorrectRun: number;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type DualKeyAction =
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
  | { readonly type: 'tap-lane'; readonly lane: LaneIndex; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'beat-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-beat'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function laneDescriptorFor(lane: LaneIndex): LaneDescriptor {
  return LANE_DESCRIPTORS[lane];
}

export function laneTargetSignature(lanes: readonly LaneIndex[]): string {
  return lanes.join(',');
}

/** Return the first unlit lane for a beat (useful for deterministic negative tests). */
export function firstUnlitLane(targetLanes: readonly LaneIndex[]): LaneIndex {
  for (const lane of LANES) {
    if (!targetLanes.includes(lane)) return lane;
  }
  return 0;
}

export function createDualKeyStaircase(
  initialLevel = DUAL_KEY_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '3-up-1-down',
    maxTier: DUAL_KEY_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getDualKeyAdaptiveLevel(level: number): DualKeyAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(DUAL_KEY_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return DUAL_KEY_ADAPTIVE_LEVELS[clamped];
}

/** 3-up / 1-down staircase transition on each resolved adaptive beat. */
export function stepDualKeyAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createDualKeyStaircase(currentLevel);
  const seeded: StaircaseState = {
    ...base,
    consecutivePasses: Math.max(0, Math.floor(currentCorrectRun)),
  };
  const next = stepStaircase(seeded, isCorrect);
  return {
    nextLevel: next.level,
    nextCorrectRun: next.consecutivePasses,
  };
}

export function computeDualKeyAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getDualKeyAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getDualKeyAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

function pickTargetLanes(
  rng: ReturnType<typeof createRng>,
  isDouble: boolean,
  avoidSignature: string | null,
): readonly LaneIndex[] {
  if (isDouble) {
    let pair = rng.pick(DOUBLE_LANE_PAIRS);
    if (avoidSignature !== null && laneTargetSignature(pair) === avoidSignature) {
      const alternatives = DOUBLE_LANE_PAIRS.filter(
        (candidate) => laneTargetSignature(candidate) !== avoidSignature,
      );
      pair = rng.pick(alternatives);
    }
    return pair;
  }

  let single = rng.pick(LANES);
  if (avoidSignature !== null && laneTargetSignature([single]) === avoidSignature) {
    const alternatives = LANES.filter(
      (candidate) => laneTargetSignature([candidate]) !== avoidSignature,
    );
    single = rng.pick(alternatives);
  }
  return [single];
}

/**
 * Generate a single deterministic adaptive beat at the live staircase level.
 * Beat 0 is always single-pearl so players lock into tempo cleanly, and the
 * exact same lane pattern never repeats 3+ times in a row.
 */
export function generateAdaptiveDualKeyBeat(
  seed: string,
  beatIndex: number,
  adaptiveLevel: number,
  previousBeats: readonly DualKeyBeat[],
): DualKeyBeat {
  const stepCfg = getDualKeyAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::b${beatIndex}-lvl${stepCfg.level}`,
  );

  // Beat 0 is always a crisp single-pearl warm-up beat.
  const isDouble = beatIndex > 0 && stepCfg.doubleRate > 0 && rng.next() < stepCfg.doubleRate;

  const prev = previousBeats[previousBeats.length - 1] ?? null;
  const prev2 = previousBeats[previousBeats.length - 2] ?? null;
  const prevSig = prev ? laneTargetSignature(prev.targetLanes) : null;
  const avoidSig =
    prevSig !== null && prev2 !== null && laneTargetSignature(prev2.targetLanes) === prevSig
      ? prevSig
      : null;

  const targetLanes = pickTargetLanes(rng, isDouble, avoidSig);
  const timeLimitMs = stepCfg.beatTimeMs + (isDouble ? DOUBLE_PEARL_BONUS_MS : 0);
  const wavePhase = rng.nextIntRange(0, 4);

  return {
    index: beatIndex,
    targetLanes,
    isDouble,
    timeLimitMs,
    wavePhase,
  };
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        beats: 20,
        beatTimeMs: 2150,
        doubleRate: 0.0,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        beats: 24,
        beatTimeMs: 1780,
        doubleRate: 0.30,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        beats: 26,
        beatTimeMs: 1480,
        doubleRate: 0.52,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        beats: 30,
        beatTimeMs: 1220,
        doubleRate: 0.70,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startStep = getDualKeyAdaptiveLevel(DUAL_KEY_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        beats: 24,
        beatTimeMs: startStep.beatTimeMs,
        doubleRate: startStep.doubleRate,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

/**
 * Deterministic seeded generator for a full fixed-difficulty Dual Key session.
 * Beat 0 is always a single-pearl beat, non-easy tiers guarantee Double-Pearl
 * coverage, and no exact lane pattern repeats 3+ times consecutively.
 */
export function generateDualKeySession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly beats: readonly DualKeyBeat[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const beats: DualKeyBeat[] = [];

  let prevSig: string | null = null;
  let sameSigStreak = 0;
  let doubleGenerated = 0;

  for (let i = 0; i < config.beats; i += 1) {
    const progress = config.beats > 1 ? i / (config.beats - 1) : 0;

    let isDouble = false;
    if (i > 0 && config.doubleRate > 0) {
      const mustEnsureDouble = doubleGenerated === 0 && i === config.beats - 2;
      isDouble = mustEnsureDouble || rng.next() < config.doubleRate;
      if (isDouble) {
        doubleGenerated += 1;
      }
    }

    const avoidSig = sameSigStreak >= 2 ? prevSig : null;
    const targetLanes = pickTargetLanes(rng, isDouble, avoidSig);
    const sig = laneTargetSignature(targetLanes);

    if (sig === prevSig) {
      sameSigStreak += 1;
    } else {
      prevSig = sig;
      sameSigStreak = 1;
    }

    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.07 : 1;
    const baseMs = Math.max(1080, Math.round(config.beatTimeMs * paceScale));
    const timeLimitMs = baseMs + (isDouble ? DOUBLE_PEARL_BONUS_MS : 0);
    const wavePhase = rng.nextIntRange(0, 4);

    beats.push({
      index: i,
      targetLanes,
      isDouble,
      timeLimitMs,
      wavePhase,
    });
  }

  return { config, beats };
}

export function createEmptyStats(): DualKeySessionStats {
  return {
    score: 0,
    beatsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    singleCorrect: 0,
    singleTotal: 0,
    doubleCorrect: 0,
    doubleTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    singleReactionTimesMs: [],
    doubleReactionTimesMs: [],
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

export function computePointsForClearedBeat(
  beat: DualKeyBeat,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, beat.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 75);
  const streakBonus = Math.min(nextStreak, 10) * 12;
  const doubleBonus = beat.isDouble ? 45 : 0;
  return base + speedBonus + streakBonus + doubleBonus;
}

export interface DualKeySessionSummary {
  readonly accuracy: number;
  readonly singleAccuracy: number | null;
  readonly doubleAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly doubleCostMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: DualKeySessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): DualKeySessionSummary {
  const accuracy = stats.beatsPlayed > 0 ? stats.correctCount / stats.beatsPlayed : 0;
  const singleAccuracy =
    stats.singleTotal > 0 ? stats.singleCorrect / stats.singleTotal : null;
  const doubleAccuracy =
    stats.doubleTotal > 0 ? stats.doubleCorrect / stats.doubleTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const singleMean = meanOf(stats.singleReactionTimesMs);
  const doubleMean = meanOf(stats.doubleReactionTimesMs);
  const doubleCostMs =
    singleMean !== null && doubleMean !== null ? doubleMean - singleMean : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      singleAccuracy,
      doubleAccuracy,
      meanReactionMs,
      doubleCostMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const effectiveCeilingMs =
    config.beatTimeMs + Math.round(DOUBLE_PEARL_BONUS_MS * config.doubleRate);
  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 320) / Math.max(500, effectiveCeilingMs - 320));
  const streakScore =
    config.beats > 0 ? clamp01(stats.bestStreak / Math.min(12, config.beats)) : 0;

  const normalizedResult = clamp01(accuracy * 0.68 + speedScore * 0.22 + streakScore * 0.1);

  return {
    accuracy,
    singleAccuracy,
    doubleAccuracy,
    meanReactionMs,
    doubleCostMs,
    normalizedResult,
  };
}

export function createInitialDualKeyState(): DualKeyState {
  const difficulty: DifficultyLevel = 'normal';
  const staircase = createDualKeyStaircase(DUAL_KEY_ADAPTIVE_START_LEVEL);
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    config: difficultyConfigFor(difficulty),
    beats: [],
    beatIndex: 0,
    beatStartedAtMs: 0,
    beatDeadlineMs: 0,
    beatRemainingMs: 0,
    lockedLanes: [],
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase,
    adaptiveLevel: staircase.level,
    adaptiveCorrectRun: staircase.consecutivePasses,
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function recordBeatOutcome(
  stats: DualKeySessionStats,
  beat: DualKeyBeat,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): DualKeySessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const singleReactionTimesMs =
    reactionMs !== null && !beat.isDouble
      ? [...stats.singleReactionTimesMs, reactionMs]
      : stats.singleReactionTimesMs;
  const doubleReactionTimesMs =
    reactionMs !== null && beat.isDouble
      ? [...stats.doubleReactionTimesMs, reactionMs]
      : stats.doubleReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    beatsPlayed: stats.beatsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    singleCorrect: stats.singleCorrect + (!beat.isDouble && correct ? 1 : 0),
    singleTotal: stats.singleTotal + (!beat.isDouble ? 1 : 0),
    doubleCorrect: stats.doubleCorrect + (beat.isDouble && correct ? 1 : 0),
    doubleTotal: stats.doubleTotal + (beat.isDouble ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    singleReactionTimesMs,
    doubleReactionTimesMs,
  };
}

function applyAdaptiveStep(
  state: DualKeyState,
  isCorrect: boolean,
): { readonly staircase: StaircaseState; readonly config: DifficultyConfig } {
  if (state.difficulty !== 'adaptive') {
    return { staircase: state.staircase, config: state.config };
  }
  const nextStaircase = stepStaircase(state.staircase, isCorrect);
  const stepCfg = getDualKeyAdaptiveLevel(nextStaircase.level);
  const nextConfig: DifficultyConfig = {
    ...state.config,
    beatTimeMs: stepCfg.beatTimeMs,
    doubleRate: stepCfg.doubleRate,
    challengeRating: computeDualKeyAdaptiveChallengeRating(
      nextStaircase.level,
      state.adaptiveLevelsHistory,
    ),
  };
  return { staircase: nextStaircase, config: nextConfig };
}

export function dualKeyReducer(state: DualKeyState, action: DualKeyAction): DualKeyState {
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
      const freshStaircase = createDualKeyStaircase(DUAL_KEY_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let beats: readonly DualKeyBeat[];

      if (isAdaptive) {
        const startStep = getDualKeyAdaptiveLevel(freshStaircase.level);
        config = {
          ...baseConfig,
          beatTimeMs: startStep.beatTimeMs,
          doubleRate: startStep.doubleRate,
          challengeRating: startStep.challengeRating,
        };
        beats = [generateAdaptiveDualKeyBeat(action.seed, 0, freshStaircase.level, [])];
      } else {
        const generated = generateDualKeySession(action.seed, state.difficulty);
        config = generated.config;
        beats = generated.beats;
      }

      const firstBeat = beats[0];
      const firstLimit = firstBeat?.timeLimitMs ?? config.beatTimeMs;

      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        beats,
        beatIndex: 0,
        beatStartedAtMs: action.nowMs,
        beatDeadlineMs: action.nowMs + firstLimit,
        beatRemainingMs: firstLimit,
        lockedLanes: [],
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: freshStaircase,
        adaptiveLevel: freshStaircase.level,
        adaptiveCorrectRun: freshStaircase.consecutivePasses,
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
      const remaining = Math.max(0, state.beatDeadlineMs - action.nowMs);
      if (remaining === state.beatRemainingMs) return state;
      return {
        ...state,
        beatRemainingMs: remaining,
      };
    }

    case 'tap-lane': {
      if (state.phase !== 'playing' || state.paused) return state;
      const beat = state.beats[state.beatIndex];
      if (!beat) return state;
      if (action.nowMs >= state.beatDeadlineMs) {
        return state;
      }

      // Ignore redundant taps on a lane that is already locked emerald for this beat.
      if (state.lockedLanes.includes(action.lane)) {
        return state;
      }

      const isTarget = beat.targetLanes.includes(action.lane);
      const reactionMs = Math.max(60, Math.round(action.nowMs - state.beatStartedAtMs));

      if (!isTarget) {
        const stepped = applyAdaptiveStep(state, false);
        return {
          ...state,
          phase: 'feedback',
          config: stepped.config,
          staircase: stepped.staircase,
          adaptiveLevel: stepped.staircase.level,
          adaptiveCorrectRun: stepped.staircase.consecutivePasses,
          beatRemainingMs: Math.max(0, state.beatDeadlineMs - action.nowMs),
          stats: recordBeatOutcome(state.stats, beat, false, false, reactionMs, 0),
          lastFeedback: {
            kind: 'wrong',
            wrongLane: action.lane,
            expectedLanes: beat.targetLanes,
            lockedLanes: state.lockedLanes,
            isDouble: beat.isDouble,
            pointsEarned: 0,
            reactionMs,
          },
        };
      }

      const nextLocked: readonly LaneIndex[] = [...state.lockedLanes, action.lane];
      const allCleared = beat.targetLanes.every((lane) => nextLocked.includes(lane));

      if (!allCleared) {
        // First pearl of a Double-Pearl beat locked emerald; wait for second active lane.
        return {
          ...state,
          lockedLanes: nextLocked,
          beatRemainingMs: Math.max(0, state.beatDeadlineMs - action.nowMs),
        };
      }

      const nextStreak = state.stats.streak + 1;
      const pointsEarned = computePointsForClearedBeat(beat, reactionMs, nextStreak);
      const stepped = applyAdaptiveStep(state, true);

      return {
        ...state,
        phase: 'feedback',
        config: stepped.config,
        staircase: stepped.staircase,
        adaptiveLevel: stepped.staircase.level,
        adaptiveCorrectRun: stepped.staircase.consecutivePasses,
        beatRemainingMs: Math.max(0, state.beatDeadlineMs - action.nowMs),
        lockedLanes: nextLocked,
        stats: recordBeatOutcome(state.stats, beat, true, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: 'correct',
          wrongLane: null,
          expectedLanes: beat.targetLanes,
          lockedLanes: nextLocked,
          isDouble: beat.isDouble,
          pointsEarned,
          reactionMs,
        },
      };
    }

    case 'beat-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const beat = state.beats[state.beatIndex];
      if (!beat) return state;

      const stepped = applyAdaptiveStep(state, false);

      return {
        ...state,
        phase: 'feedback',
        config: stepped.config,
        staircase: stepped.staircase,
        adaptiveLevel: stepped.staircase.level,
        adaptiveCorrectRun: stepped.staircase.consecutivePasses,
        beatRemainingMs: 0,
        stats: recordBeatOutcome(state.stats, beat, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          wrongLane: null,
          expectedLanes: beat.targetLanes,
          lockedLanes: state.lockedLanes,
          isDouble: beat.isDouble,
          pointsEarned: 0,
          reactionMs: null,
        },
      };
    }

    case 'advance-beat': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.beatIndex + 1;
      const totalPlanned = state.config.beats;
      if (nextIndex >= totalPlanned) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lockedLanes: [],
          lastFeedback: null,
        };
      }

      let nextBeats = state.beats;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.beats.length) {
        const nextAdaptiveBeat = generateAdaptiveDualKeyBeat(
          state.seed,
          nextIndex,
          state.adaptiveLevel,
          state.beats,
        );
        nextBeats = [...state.beats, nextAdaptiveBeat];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
      }

      const nextBeat = nextBeats[nextIndex];
      if (!nextBeat) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lockedLanes: [],
          lastFeedback: null,
        };
      }

      return {
        ...state,
        phase: 'playing',
        beats: nextBeats,
        adaptiveLevelsHistory: nextHistory,
        beatIndex: nextIndex,
        beatStartedAtMs: action.nowMs,
        beatDeadlineMs: action.nowMs + nextBeat.timeLimitMs,
        beatRemainingMs: nextBeat.timeLimitMs,
        lockedLanes: [],
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'playing'
          ? Math.max(0, state.beatDeadlineMs - action.nowMs)
          : state.beatRemainingMs;
      return {
        ...state,
        paused: true,
        beatRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const beat = state.beats[state.beatIndex];
      if (state.phase === 'playing' && beat) {
        const elapsedBeforePause = Math.max(0, beat.timeLimitMs - state.beatRemainingMs);
        return {
          ...state,
          paused: false,
          beatStartedAtMs: action.nowMs - elapsedBeforePause,
          beatDeadlineMs: action.nowMs + state.beatRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const total = state.config.beats;
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.15));
      const singleTotal = Math.ceil(total * 0.6);
      const doubleTotal = total - singleTotal;
      const singleCorrect = isWin ? singleTotal : Math.min(singleTotal, correct);
      const doubleCorrect = isWin ? doubleTotal : Math.max(0, correct - singleCorrect);

      const syntheticStats: DualKeySessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 185 : correct * 100,
        beatsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        singleCorrect,
        singleTotal,
        doubleCorrect,
        doubleTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [370, 420, 560] : [1240, 1410],
        singleReactionTimesMs: isWin ? [370, 420] : [1180],
        doubleReactionTimesMs: isWin ? [560] : [1460],
      };

      const forcedAdaptiveLevel = isWin ? DUAL_KEY_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createDualKeyStaircase(forcedAdaptiveLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getDualKeyAdaptiveLevel(forcedAdaptiveLevel);
              return {
                ...state.config,
                beatTimeMs: stepCfg.beatTimeMs,
                doubleRate: stepCfg.doubleRate,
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
        adaptiveLevel:
          state.difficulty === 'adaptive' ? forcedAdaptiveLevel : state.adaptiveLevel,
        adaptiveCorrectRun: 0,
        lockedLanes: [],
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
      return assertExhaustive(action, `${GAME_ID}:dualKeyReducer`);
  }
}
