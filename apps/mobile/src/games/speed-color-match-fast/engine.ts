/**
 * Chroma Flash — deterministic Speed + Attention perceptual-verbal color-match engine.
 *
 * Distinct from Color Stroop: the word label is ALWAYS rendered in neutral
 * high-contrast ink (zero ink-vs-word Stroop conflict). Players verify at
 * sprint speed whether a glowing Reef color swatch matches the color name
 * below it. Every Reef hue pairs with a consistent geometric emblem
 * (`● ▲ ■ ◆ ★ ⬡`) so color-vision-deficient players can sprint at full accuracy.
 *
 * Uses the SDK's seeded RNG (`createRng`), drives a real 7-level 3-up/1-down
 * adaptive staircase (`@/sdk/adaptive`), balances ~50% MATCH / ~50% MISMATCH
 * without exceeding 3 consecutive identical answers, scales active palette size
 * (4 -> 6), per-trial deadlines (2600ms -> 1050ms), and close-hue lure rate
 * (0.25 -> 0.80), and computes normalized [0, 1] accuracy & performance scores.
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

export const GAME_ID = 'speed-color-match-fast';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type ReefColorId =
  | 'coral'
  | 'ocean'
  | 'amber'
  | 'emerald'
  | 'violet'
  | 'slate';

export type ReefEmblemShape =
  | 'circle'
  | 'triangle'
  | 'square'
  | 'diamond'
  | 'star'
  | 'hexagon';

export type MatchChoice = 'mismatch' | 'match';
export type LureKind = 'match' | 'close' | 'far';
export type TrialFeedbackKind = 'correct' | 'wrong' | 'timeout';
export type ChromaFlashPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

/** Points deducted on an active wrong classification (floor 0) to deter mashing. */
export const WRONG_ANSWER_SCORE_PENALTY = 35;

/** Accuracy threshold below which `normalizedResult` is capped at `accuracy`. */
export const ANTI_MASH_ACCURACY_CAP_THRESHOLD = 0.65;

/** Maximum consecutive identical expected answers allowed in a generated stream. */
export const MAX_CONSECUTIVE_IDENTICAL_ANSWERS = 3;

export interface ReefColorSpec {
  readonly id: ReefColorId;
  readonly label: string;
  readonly emblem: ReefEmblemShape;
  readonly symbol: string;
  readonly swatchHex: string;
  readonly glowHex: string;
  readonly rimHex: string;
  readonly closeLures: readonly ReefColorId[];
}

/**
 * 6-hue Coral Reef palette paired with consistent CVD-safe geometric emblems.
 * Ordering defines active palette subsets:
 * - Size 4: CORAL, OCEAN, AMBER, EMERALD
 * - Size 5: + VIOLET
 * - Size 6: + SLATE
 */
export const REEF_COLORS: readonly ReefColorSpec[] = Object.freeze([
  {
    id: 'coral',
    label: 'CORAL',
    emblem: 'circle',
    symbol: '●',
    swatchHex: '#EE564B',
    glowHex: '#FF9A92',
    rimHex: '#B33229',
    closeLures: ['amber', 'violet'],
  },
  {
    id: 'ocean',
    label: 'OCEAN',
    emblem: 'triangle',
    symbol: '▲',
    swatchHex: '#0E92B8',
    glowHex: '#7CE4FA',
    rimHex: '#09637E',
    closeLures: ['emerald', 'slate', 'violet'],
  },
  {
    id: 'amber',
    label: 'AMBER',
    emblem: 'square',
    symbol: '■',
    swatchHex: '#E59A14',
    glowHex: '#FFDF82',
    rimHex: '#A66B08',
    closeLures: ['coral', 'emerald'],
  },
  {
    id: 'emerald',
    label: 'EMERALD',
    emblem: 'diamond',
    symbol: '◆',
    swatchHex: '#1EA269',
    glowHex: '#82F0BE',
    rimHex: '#127047',
    closeLures: ['ocean', 'amber'],
  },
  {
    id: 'violet',
    label: 'VIOLET',
    emblem: 'star',
    symbol: '★',
    swatchHex: '#8656E8',
    glowHex: '#C9AEFF',
    rimHex: '#5933AD',
    closeLures: ['coral', 'ocean', 'slate'],
  },
  {
    id: 'slate',
    label: 'SLATE',
    emblem: 'hexagon',
    symbol: '⬡',
    swatchHex: '#5B6F84',
    glowHex: '#AFC2D6',
    rimHex: '#3B4B5C',
    closeLures: ['ocean', 'violet'],
  },
]);

export const REEF_COLOR_BY_ID: Readonly<Record<ReefColorId, ReefColorSpec>> =
  Object.freeze(
    REEF_COLORS.reduce<Record<ReefColorId, ReefColorSpec>>(
      (acc, color) => {
        acc[color.id] = color;
        return acc;
      },
      {} as Record<ReefColorId, ReefColorSpec>,
    ),
  );

export function getReefColor(id: ReefColorId): ReefColorSpec {
  return REEF_COLOR_BY_ID[id];
}

export function activePaletteForSize(paletteSize: 4 | 5 | 6): readonly ReefColorSpec[] {
  return REEF_COLORS.slice(0, paletteSize);
}

export interface ChromaFlashTrial {
  readonly index: number;
  readonly swatchColorId: ReefColorId;
  readonly labelColorId: ReefColorId;
  readonly expectedChoice: MatchChoice;
  readonly lureKind: LureKind;
  readonly paletteSize: 4 | 5 | 6;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
}

export interface ChromaFlashAdaptiveLevelConfig {
  readonly level: number;
  readonly paletteSize: 4 | 5 | 6;
  readonly roundTimeMs: number;
  readonly closeLureProbability: number;
  readonly challengeRating: number;
}

export const CHROMA_FLASH_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level 3-up / 1-down dynamic adaptive staircase for Chroma Flash.
 * Scales active Reef palette size (4..6), per-trial sprint deadline
 * (2600ms -> 1050ms), close-hue lure probability (0.25 -> 0.80), and live
 * `challengeRating` (0.20 -> 0.94).
 */
export const CHROMA_FLASH_ADAPTIVE_LEVELS: readonly ChromaFlashAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      paletteSize: 4,
      roundTimeMs: 2600,
      closeLureProbability: 0.25,
      challengeRating: 0.2,
    },
    {
      level: 1,
      paletteSize: 4,
      roundTimeMs: 2300,
      closeLureProbability: 0.35,
      challengeRating: 0.32,
    },
    {
      level: 2,
      paletteSize: 5,
      roundTimeMs: 2000,
      closeLureProbability: 0.45,
      challengeRating: 0.46,
    },
    {
      level: 3,
      paletteSize: 5,
      roundTimeMs: 1750,
      closeLureProbability: 0.55,
      challengeRating: 0.6,
    },
    {
      level: 4,
      paletteSize: 6,
      roundTimeMs: 1500,
      closeLureProbability: 0.65,
      challengeRating: 0.73,
    },
    {
      level: 5,
      paletteSize: 6,
      roundTimeMs: 1250,
      closeLureProbability: 0.72,
      challengeRating: 0.84,
    },
    {
      level: 6,
      paletteSize: 6,
      roundTimeMs: 1050,
      closeLureProbability: 0.8,
      challengeRating: 0.94,
    },
  ]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly trials: number;
  readonly paletteSize: 4 | 5 | 6;
  readonly roundTimeMs: number;
  readonly closeLureProbability: number;
  readonly challengeRating: number;
}

export interface LastTrialFeedback {
  readonly kind: TrialFeedbackKind;
  readonly chosenChoice: MatchChoice | null;
  readonly expectedChoice: MatchChoice;
  readonly swatchColorId: ReefColorId;
  readonly labelColorId: ReefColorId;
  readonly lureKind: LureKind;
  readonly pointsDelta: number;
  readonly reactionMs: number | null;
}

export interface ChromaFlashSessionStats {
  readonly score: number;
  readonly trialsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly matchCorrect: number;
  readonly matchTotal: number;
  readonly mismatchCorrect: number;
  readonly mismatchTotal: number;
  readonly closeLureCorrect: number;
  readonly closeLureTotal: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly correctReactionTimesMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
  readonly fastestRtMs: number | null;
}

export interface ChromaFlashSessionSummary {
  readonly accuracy: number;
  readonly matchAccuracy: number | null;
  readonly mismatchAccuracy: number | null;
  readonly closeLureAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly meanCorrectRtMs: number | null;
  readonly fastestRtMs: number | null;
  readonly maxStreak: number;
  readonly normalizedResult: number;
}

export interface ChromaFlashState {
  readonly phase: ChromaFlashPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly trials: readonly ChromaFlashTrial[];
  readonly trialIndex: number;
  readonly trialStartedAtMs: number;
  readonly trialDeadlineMs: number;
  readonly trialRemainingMs: number;
  readonly lastFeedback: LastTrialFeedback | null;
  readonly stats: ChromaFlashSessionStats;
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

export type ChromaFlashAction =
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
  | { readonly type: 'answer'; readonly choice: MatchChoice; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'trial-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-trial'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function oppositeChoice(choice: MatchChoice): MatchChoice {
  return choice === 'match' ? 'mismatch' : 'match';
}

export function choiceLabel(choice: MatchChoice): string {
  return choice === 'match' ? 'Match' : 'Mismatch';
}

export function getChromaFlashAdaptiveLevel(
  level: number,
): ChromaFlashAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(CHROMA_FLASH_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return CHROMA_FLASH_ADAPTIVE_LEVELS[clamped];
}

export function createChromaFlashStaircase(
  startLevel: number = CHROMA_FLASH_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '3-up-1-down',
    maxTier: CHROMA_FLASH_ADAPTIVE_LEVELS.length - 1,
  });
}

/** 3-up / 1-down staircase transition on each resolved adaptive trial. */
export function stepChromaFlashAdaptiveStaircase(
  currentLevel: number,
  currentCorrectRun: number,
  isCorrect: boolean,
): { readonly nextLevel: number; readonly nextCorrectRun: number } {
  const base = createChromaFlashStaircase(currentLevel);
  const hydrated: StaircaseState = {
    ...base,
    consecutivePasses: Math.max(0, Math.min(2, Math.floor(currentCorrectRun))),
  };
  const next = stepStaircase(hydrated, isCorrect);
  return {
    nextLevel: next.level,
    nextCorrectRun: next.consecutivePasses,
  };
}

export function computeChromaFlashAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getChromaFlashAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getChromaFlashAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        trials: 18,
        paletteSize: 4,
        roundTimeMs: 2600,
        closeLureProbability: 0.25,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        trials: 22,
        paletteSize: 5,
        roundTimeMs: 2000,
        closeLureProbability: 0.45,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        trials: 26,
        paletteSize: 6,
        roundTimeMs: 1500,
        closeLureProbability: 0.65,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        trials: 30,
        paletteSize: 6,
        roundTimeMs: 1050,
        closeLureProbability: 0.8,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const start = getChromaFlashAdaptiveLevel(CHROMA_FLASH_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        trials: 24,
        paletteSize: start.paletteSize,
        roundTimeMs: start.roundTimeMs,
        closeLureProbability: start.closeLureProbability,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

function chooseTargetAnswer(
  rng: ReturnType<typeof createRng>,
  previousTrials: readonly ChromaFlashTrial[],
): MatchChoice {
  const n = previousTrials.length;
  // Strictly prevent >3 consecutive identical answers (max consecutive run is 3).
  if (n >= MAX_CONSECUTIVE_IDENTICAL_ANSWERS) {
    const last = previousTrials[n - 1].expectedChoice;
    let allSame = true;
    for (let k = 2; k <= MAX_CONSECUTIVE_IDENTICAL_ANSWERS; k += 1) {
      if (previousTrials[n - k].expectedChoice !== last) {
        allSame = false;
        break;
      }
    }
    if (allSame) {
      return oppositeChoice(last);
    }
  }

  // Soft balance around ~50/50 without becoming predictable.
  let matchCount = 0;
  let mismatchCount = 0;
  for (let i = 0; i < n; i += 1) {
    if (previousTrials[i].expectedChoice === 'match') matchCount += 1;
    else mismatchCount += 1;
  }
  const imbalance = matchCount - mismatchCount;
  let matchProbability = 0.5;
  if (imbalance >= 3) matchProbability = 0.25;
  else if (imbalance >= 2) matchProbability = 0.35;
  else if (imbalance <= -3) matchProbability = 0.75;
  else if (imbalance <= -2) matchProbability = 0.65;

  return rng.next() < matchProbability ? 'match' : 'mismatch';
}

function pickMismatchLabelColor(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly swatch: ReefColorSpec;
  readonly activePalette: readonly ReefColorSpec[];
  readonly closeLureProbability: number;
}): { readonly labelColorId: ReefColorId; readonly lureKind: Exclude<LureKind, 'match'> } {
  const { rng, swatch, activePalette, closeLureProbability } = params;
  const activeIds = new Set<ReefColorId>(activePalette.map((c) => c.id));
  const closePool = swatch.closeLures.filter(
    (id) => id !== swatch.id && activeIds.has(id),
  );
  const closeSet = new Set<ReefColorId>(closePool);
  const farPool = activePalette
    .map((c) => c.id)
    .filter((id) => id !== swatch.id && !closeSet.has(id));

  const wantClose = rng.next() < closeLureProbability;
  if (wantClose && closePool.length > 0) {
    return {
      labelColorId: rng.pick(closePool),
      lureKind: 'close',
    };
  }
  if (farPool.length > 0) {
    return {
      labelColorId: rng.pick(farPool),
      lureKind: 'far',
    };
  }
  if (closePool.length > 0) {
    return {
      labelColorId: rng.pick(closePool),
      lureKind: 'close',
    };
  }
  const fallback = activePalette.find((c) => c.id !== swatch.id) ?? REEF_COLORS[0];
  return {
    labelColorId: fallback.id,
    lureKind: 'far',
  };
}

function buildTrialFromSpec(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly index: number;
  readonly paletteSize: 4 | 5 | 6;
  readonly closeLureProbability: number;
  readonly timeLimitMs: number;
  readonly tierLevel: number;
  readonly previousTrials: readonly ChromaFlashTrial[];
}): ChromaFlashTrial {
  const {
    rng,
    index,
    paletteSize,
    closeLureProbability,
    timeLimitMs,
    tierLevel,
    previousTrials,
  } = params;

  const activePalette = activePaletteForSize(paletteSize);
  const expectedChoice = chooseTargetAnswer(rng, previousTrials);
  const prev = previousTrials[previousTrials.length - 1] ?? null;

  let swatchColorId: ReefColorId = activePalette[0].id;
  let labelColorId: ReefColorId = activePalette[0].id;
  let lureKind: LureKind = 'match';

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const swatch = rng.pick(activePalette);
    swatchColorId = swatch.id;

    if (expectedChoice === 'match') {
      labelColorId = swatch.id;
      lureKind = 'match';
    } else {
      const picked = pickMismatchLabelColor({
        rng,
        swatch,
        activePalette,
        closeLureProbability,
      });
      labelColorId = picked.labelColorId;
      lureKind = picked.lureKind;
    }

    const repeatsExactPair =
      prev !== null &&
      prev.swatchColorId === swatchColorId &&
      prev.labelColorId === labelColorId;
    if (!repeatsExactPair) {
      break;
    }
  }

  return {
    index,
    swatchColorId,
    labelColorId,
    expectedChoice,
    lureKind,
    paletteSize,
    timeLimitMs,
    tierLevel,
  };
}

/**
 * Generate a single deterministic adaptive trial at the live staircase level.
 */
export function generateAdaptiveChromaFlashTrial(
  seed: string,
  trialIndex: number,
  adaptiveLevel: number,
  previousTrials: readonly ChromaFlashTrial[],
): ChromaFlashTrial {
  const stepCfg = getChromaFlashAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::t${trialIndex}-lvl${stepCfg.level}`,
  );
  return buildTrialFromSpec({
    rng,
    index: trialIndex,
    paletteSize: stepCfg.paletteSize,
    closeLureProbability: stepCfg.closeLureProbability,
    timeLimitMs: stepCfg.roundTimeMs,
    tierLevel: stepCfg.level,
    previousTrials,
  });
}

function fixedTierLevelFor(level: DifficultyLevel): number {
  switch (level) {
    case 'easy':
      return 0;
    case 'normal':
      return 2;
    case 'hard':
      return 4;
    case 'expert':
      return 6;
    case 'adaptive':
      return CHROMA_FLASH_ADAPTIVE_START_LEVEL;
  }
}

/**
 * Deterministic seeded generator for a full session of Chroma Flash trials.
 */
export function generateChromaFlashSession(
  seed: string,
  level: DifficultyLevel,
): {
  readonly config: DifficultyConfig;
  readonly trials: readonly ChromaFlashTrial[];
} {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const trials: ChromaFlashTrial[] = [];
  const tierLevel = fixedTierLevelFor(level);

  for (let i = 0; i < config.trials; i += 1) {
    const trial = buildTrialFromSpec({
      rng,
      index: i,
      paletteSize: config.paletteSize,
      closeLureProbability: config.closeLureProbability,
      timeLimitMs: config.roundTimeMs,
      tierLevel,
      previousTrials: trials,
    });
    trials.push(trial);
  }

  return { config, trials };
}

export function createEmptyStats(): ChromaFlashSessionStats {
  return {
    score: 0,
    trialsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    matchCorrect: 0,
    matchTotal: 0,
    mismatchCorrect: 0,
    mismatchTotal: 0,
    closeLureCorrect: 0,
    closeLureTotal: 0,
    streak: 0,
    maxStreak: 0,
    reactionTimesMs: [],
    correctReactionTimesMs: [],
    meanCorrectRtMs: null,
    fastestRtMs: null,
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

export function minOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let best = values[0];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] < best) best = values[i];
  }
  return Math.round(best);
}

export function computePointsForCorrectTrial(
  trial: ChromaFlashTrial,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, trial.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 65);
  const streakBonus = Math.min(nextStreak, 10) * 12;
  const closeLureBonus = trial.lureKind === 'close' ? 20 : 0;
  return base + speedBonus + streakBonus + closeLureBonus;
}

/**
 * Compute session metrics and anti-exploit normalized score in [0, 1].
 *
 * Weights: accuracy 0.68 + speed 0.22 + streak 0.10.
 * Anti-exploit cap: when accuracy < 0.65, `normalizedResult <= accuracy` so
 * 50% blind button-mashing cannot achieve an inflated score.
 */
export function computeSessionSummary(
  stats: ChromaFlashSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): ChromaFlashSessionSummary {
  const accuracy =
    stats.trialsPlayed > 0 ? clamp01(stats.correctCount / stats.trialsPlayed) : 0;
  const matchAccuracy =
    stats.matchTotal > 0 ? clamp01(stats.matchCorrect / stats.matchTotal) : null;
  const mismatchAccuracy =
    stats.mismatchTotal > 0
      ? clamp01(stats.mismatchCorrect / stats.mismatchTotal)
      : null;
  const closeLureAccuracy =
    stats.closeLureTotal > 0
      ? clamp01(stats.closeLureCorrect / stats.closeLureTotal)
      : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const meanCorrectRtMs =
    stats.meanCorrectRtMs ?? meanOf(stats.correctReactionTimesMs);
  const fastestRtMs = stats.fastestRtMs ?? minOf(stats.correctReactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      matchAccuracy,
      mismatchAccuracy,
      closeLureAccuracy,
      meanReactionMs,
      meanCorrectRtMs,
      fastestRtMs,
      maxStreak: stats.maxStreak,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (stats.correctCount === 0 || stats.trialsPlayed === 0) {
    return {
      accuracy,
      matchAccuracy,
      mismatchAccuracy,
      closeLureAccuracy,
      meanReactionMs,
      meanCorrectRtMs,
      fastestRtMs,
      maxStreak: stats.maxStreak,
      normalizedResult: 0,
    };
  }

  // Speed credit derives exclusively from correct reaction times.
  const speedScore =
    meanCorrectRtMs === null
      ? 0
      : clamp01(
          1 - (meanCorrectRtMs - 340) / Math.max(550, config.roundTimeMs - 340),
        );
  const streakScore =
    config.trials > 0 ? clamp01(stats.maxStreak / Math.min(12, config.trials)) : 0;

  const weighted = clamp01(accuracy * 0.68 + speedScore * 0.22 + streakScore * 0.1);
  const normalizedResult =
    accuracy < ANTI_MASH_ACCURACY_CAP_THRESHOLD
      ? clamp01(Math.min(weighted, accuracy))
      : weighted;

  return {
    accuracy,
    matchAccuracy,
    mismatchAccuracy,
    closeLureAccuracy,
    meanReactionMs,
    meanCorrectRtMs,
    fastestRtMs,
    maxStreak: stats.maxStreak,
    normalizedResult,
  };
}

export function createInitialChromaFlashState(): ChromaFlashState {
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
    trials: [],
    trialIndex: 0,
    trialStartedAtMs: 0,
    trialDeadlineMs: 0,
    trialRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createChromaFlashStaircase(CHROMA_FLASH_ADAPTIVE_START_LEVEL),
    adaptiveLevel: CHROMA_FLASH_ADAPTIVE_START_LEVEL,
    adaptiveCorrectRun: 0,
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
  stats: ChromaFlashSessionStats,
  trial: ChromaFlashTrial,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsDelta: number,
): ChromaFlashSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  const isMatch = trial.expectedChoice === 'match';
  const isCloseLure = trial.lureKind === 'close';

  return {
    score: Math.max(0, stats.score + pointsDelta),
    trialsPlayed: stats.trialsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    matchCorrect: stats.matchCorrect + (isMatch && correct ? 1 : 0),
    matchTotal: stats.matchTotal + (isMatch ? 1 : 0),
    mismatchCorrect: stats.mismatchCorrect + (!isMatch && correct ? 1 : 0),
    mismatchTotal: stats.mismatchTotal + (!isMatch ? 1 : 0),
    closeLureCorrect: stats.closeLureCorrect + (isCloseLure && correct ? 1 : 0),
    closeLureTotal: stats.closeLureTotal + (isCloseLure ? 1 : 0),
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    reactionTimesMs,
    correctReactionTimesMs,
    meanCorrectRtMs: meanOf(correctReactionTimesMs),
    fastestRtMs: minOf(correctReactionTimesMs),
  };
}

function applyAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextLevel: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getChromaFlashAdaptiveLevel(nextLevel);
  return {
    ...baseConfig,
    paletteSize: stepCfg.paletteSize,
    roundTimeMs: stepCfg.roundTimeMs,
    closeLureProbability: stepCfg.closeLureProbability,
    challengeRating: computeChromaFlashAdaptiveChallengeRating(
      nextLevel,
      levelsHistory,
    ),
  };
}

export function chromaFlashReducer(
  state: ChromaFlashState,
  action: ChromaFlashAction,
): ChromaFlashState {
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
      const staircase = createChromaFlashStaircase(CHROMA_FLASH_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let trials: readonly ChromaFlashTrial[];

      if (isAdaptive) {
        const startStep = getChromaFlashAdaptiveLevel(CHROMA_FLASH_ADAPTIVE_START_LEVEL);
        config = {
          ...baseConfig,
          paletteSize: startStep.paletteSize,
          roundTimeMs: startStep.roundTimeMs,
          closeLureProbability: startStep.closeLureProbability,
          challengeRating: startStep.challengeRating,
        };
        trials = [
          generateAdaptiveChromaFlashTrial(
            action.seed,
            0,
            CHROMA_FLASH_ADAPTIVE_START_LEVEL,
            [],
          ),
        ];
      } else {
        const generated = generateChromaFlashSession(action.seed, state.difficulty);
        config = generated.config;
        trials = generated.trials;
      }

      const firstTrial = trials[0];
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
        trials,
        trialIndex: 0,
        trialStartedAtMs: action.nowMs,
        trialDeadlineMs: action.nowMs + firstLimit,
        trialRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase,
        adaptiveLevel: staircase.level,
        adaptiveCorrectRun: staircase.consecutivePasses,
        adaptiveLevelsHistory: isAdaptive ? [CHROMA_FLASH_ADAPTIVE_START_LEVEL] : [],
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
      const remaining = Math.max(0, state.trialDeadlineMs - action.nowMs);
      if (remaining === state.trialRemainingMs) return state;
      return {
        ...state,
        trialRemainingMs: remaining,
      };
    }

    case 'answer': {
      if (state.phase !== 'playing' || state.paused) return state;
      const trial = state.trials[state.trialIndex];
      if (!trial) return state;
      if (action.nowMs >= state.trialDeadlineMs) {
        return state;
      }

      const reactionMs = Math.max(50, Math.round(action.nowMs - state.trialStartedAtMs));
      const isCorrect = action.choice === trial.expectedChoice;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsDelta = isCorrect
        ? computePointsForCorrectTrial(trial, reactionMs, nextStreak)
        : -WRONG_ANSWER_SCORE_PENALTY;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(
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
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        trialRemainingMs: Math.max(0, state.trialDeadlineMs - action.nowMs),
        stats: recordTrialOutcome(
          state.stats,
          trial,
          isCorrect,
          false,
          reactionMs,
          pointsDelta,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenChoice: action.choice,
          expectedChoice: trial.expectedChoice,
          swatchColorId: trial.swatchColorId,
          labelColorId: trial.labelColorId,
          lureKind: trial.lureKind,
          pointsDelta,
          reactionMs,
        },
      };
    }

    case 'trial-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const trial = state.trials[state.trialIndex];
      if (!trial) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(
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
        adaptiveCorrectRun: nextStaircase.consecutivePasses,
        trialRemainingMs: 0,
        stats: recordTrialOutcome(state.stats, trial, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenChoice: null,
          expectedChoice: trial.expectedChoice,
          swatchColorId: trial.swatchColorId,
          labelColorId: trial.labelColorId,
          lureKind: trial.lureKind,
          pointsDelta: 0,
          reactionMs: null,
        },
      };
    }

    case 'advance-trial': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.trialIndex + 1;
      const totalPlanned = state.config.trials;
      if (nextIndex >= totalPlanned) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }

      let nextTrials = state.trials;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.trials.length) {
        const nextAdaptiveTrial = generateAdaptiveChromaFlashTrial(
          state.seed,
          nextIndex,
          state.adaptiveLevel,
          state.trials,
        );
        nextTrials = [...state.trials, nextAdaptiveTrial];
        nextHistory = [...state.adaptiveLevelsHistory, state.adaptiveLevel];
      }

      const nextTrial = nextTrials[nextIndex];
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
        trials: nextTrials,
        adaptiveLevelsHistory: nextHistory,
        trialIndex: nextIndex,
        trialStartedAtMs: action.nowMs,
        trialDeadlineMs: action.nowMs + nextTrial.timeLimitMs,
        trialRemainingMs: nextTrial.timeLimitMs,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'playing'
          ? Math.max(0, state.trialDeadlineMs - action.nowMs)
          : state.trialRemainingMs;
      return {
        ...state,
        paused: true,
        trialRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const trial = state.trials[state.trialIndex];
      if (state.phase === 'playing' && trial) {
        const elapsedBeforePause = Math.max(0, trial.timeLimitMs - state.trialRemainingMs);
        return {
          ...state,
          paused: false,
          trialStartedAtMs: action.nowMs - elapsedBeforePause,
          trialDeadlineMs: action.nowMs + state.trialRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const total = state.config.trials;
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const matchTotal = Math.floor(total / 2);
      const mismatchTotal = total - matchTotal;
      const matchCorrect = isWin ? matchTotal : Math.floor(correct / 2);
      const mismatchCorrect = isWin ? mismatchTotal : correct - matchCorrect;
      const closeLureTotal = Math.max(1, Math.floor(mismatchTotal / 2));
      const closeLureCorrect = isWin
        ? closeLureTotal
        : Math.min(closeLureTotal, Math.floor(mismatchCorrect / 2));
      const correctReactionTimesMs = isWin ? [380, 420, 460] : [1180];
      const syntheticStats: ChromaFlashSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 175 : Math.max(0, correct * 90 - (total - correct) * 20),
        trialsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        matchCorrect,
        matchTotal,
        mismatchCorrect,
        mismatchTotal,
        closeLureCorrect,
        closeLureTotal,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [380, 420, 460] : [1180, 1410],
        correctReactionTimesMs,
        meanCorrectRtMs: meanOf(correctReactionTimesMs),
        fastestRtMs: minOf(correctReactionTimesMs),
      };

      const forcedAdaptiveLevel = isWin ? CHROMA_FLASH_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createChromaFlashStaircase(forcedAdaptiveLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? applyAdaptiveConfig(state.config, forcedAdaptiveLevel, [])
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: state.difficulty === 'adaptive' ? forcedStaircase : state.staircase,
        adaptiveLevel:
          state.difficulty === 'adaptive' ? forcedAdaptiveLevel : state.adaptiveLevel,
        adaptiveCorrectRun: 0,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.18,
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
      return assertExhaustive(action, `${GAME_ID}:chromaFlashReducer`);
  }
}
