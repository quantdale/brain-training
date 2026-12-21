/**
 * Current Match (`speed-symbol-match`) — deterministic core engine.
 *
 * Classic continuous-stream 1-back speed matching set in the Coral Currents
 * realm. Pure TypeScript reducer, seeded symbol stream generator (`createRng`
 * from `@/sdk`), streak multiplier math, and normalized scoring.
 *
 * Invariants:
 *  - Every card stream is 100% deterministic for `(seed, difficulty, GENERATOR_VERSION)`.
 *  - A true match (`card.isMatch === true`) always matches both carved emblem
 *    silhouette AND visual tint to the immediately preceding card.
 *  - On `hard` / `expert` (and high-streak `adaptive`), partial-match decoys
 *    borrow the preceding card's jewel color while presenting a distinct carved
 *    emblem silhouette — keeping shape discrimination 100% canonical & CVD-safe.
 *  - All sprint timing flows from the active-only SDK monotonic elapsed clock so
 *    pausing freezes the countdown cleanly without buying or losing time.
 */
import { createRng, type DifficultyLevel } from '@/sdk';
import { clamp01 } from '@/components/game-host/studio-persist';
import type { GameResultsPersistState } from '@/components/game-host';

export const GAME_ID = 'speed-symbol-match' as const;
export const GAME_DESCRIPTION =
  'Judge at lightning speed whether each carved reef emblem matches the one shown right before it to build huge streaks.' as const;
export const GAME_VERSION = '1.2.0' as const;
export const GENERATOR_VERSION = '1.2.0' as const;
export { SCORING_VERSION } from './versions';

/** First card preview duration before auto-sliding into the live sprint (ms). */
export const PRIME_AUTO_ADVANCE_MS = 1100;

/** Base points earned per correct judgement before combo multiplier. */
export const BASE_POINTS = 50;

/** Consecutive correct hits required per multiplier tier (`×1`..`×5`). */
export const STREAK_PER_TIER = 5;
export const MAX_MULTIPLIER = 5;

/** Number of cards pre-generated per deterministic chunk. */
const STREAM_BATCH_SIZE = 160;

export type ReefEmblemId =
  | 'nautilus'
  | 'coral-star'
  | 'sunburst-diamond'
  | 'wave-crest'
  | 'twin-rings'
  | 'reef-hex';

export interface ReefEmblemSpec {
  readonly id: ReefEmblemId;
  readonly label: string;
  /** Primary jewel gouache fill (high-luminance contrast & CVD-friendly). */
  readonly color: string;
  /** Luminous specular highlight tint. */
  readonly highlight: string;
  /** Deep carved underside / shadow stroke. */
  readonly deep: string;
  /** Subtle ambient dish glow hex. */
  readonly glow: string;
  /** Preferred decoy partner when partial-match decoys are active. */
  readonly decoyPartner: ReefEmblemId;
}

/**
 * 6 crisp, unmistakable, CVD-safe geometric Coral Currents emblems.
 * Every emblem pairs a unique silhouette with a distinct jewel tone so color
 * vision is never required to play accurately.
 */
export const REEF_EMBLEMS: readonly ReefEmblemSpec[] = [
  {
    id: 'nautilus',
    label: 'Nautilus Spiral',
    color: '#0E97A8',
    highlight: '#64ECF8',
    deep: '#075F6B',
    glow: '#26C6DA',
    decoyPartner: 'wave-crest',
  },
  {
    id: 'coral-star',
    label: 'Coral Star',
    color: '#E05246',
    highlight: '#FF9D8E',
    deep: '#9E2B22',
    glow: '#FF6B5B',
    decoyPartner: 'sunburst-diamond',
  },
  {
    id: 'sunburst-diamond',
    label: 'Sunburst Diamond',
    color: '#D98614',
    highlight: '#FFE082',
    deep: '#965606',
    glow: '#F7B733',
    decoyPartner: 'coral-star',
  },
  {
    id: 'wave-crest',
    label: 'Wave Crest',
    color: '#3461DB',
    highlight: '#8BB2FF',
    deep: '#1D3C96',
    glow: '#5A87FF',
    decoyPartner: 'nautilus',
  },
  {
    id: 'twin-rings',
    label: 'Twin Rings',
    color: '#824EDB',
    highlight: '#C8A6FF',
    deep: '#532A9E',
    glow: '#A678FF',
    decoyPartner: 'reef-hex',
  },
  {
    id: 'reef-hex',
    label: 'Reef Hex',
    color: '#159B70',
    highlight: '#6DF0C2',
    deep: '#0A6648',
    glow: '#2DD49E',
    decoyPartner: 'twin-rings',
  },
] as const;

export const REEF_EMBLEM_MAP: Readonly<Record<ReefEmblemId, ReefEmblemSpec>> = Object.freeze(
  REEF_EMBLEMS.reduce(
    (acc, spec) => {
      acc[spec.id] = spec;
      return acc;
    },
    {} as Record<ReefEmblemId, ReefEmblemSpec>,
  ),
);

export interface CurrentMatchDifficultyConfig {
  readonly level: DifficultyLevel;
  readonly durationMs: number;
  readonly symbolCount: number;
  readonly matchProbability: number;
  readonly partialDecoys: boolean;
  readonly decoyProbability: number;
  /** Target correct judgements for a 100% throughput score at high accuracy. */
  readonly parCorrect: number;
  /** Target pace description (milliseconds per card). */
  readonly targetPaceMs: number;
}

export const DIFFICULTY_CONFIGS: Readonly<Record<DifficultyLevel, CurrentMatchDifficultyConfig>> =
  Object.freeze({
    easy: {
      level: 'easy',
      durationMs: 45_000,
      symbolCount: 4,
      matchProbability: 0.46,
      partialDecoys: false,
      decoyProbability: 0,
      parCorrect: 26,
      targetPaceMs: 1650,
    },
    normal: {
      level: 'normal',
      durationMs: 45_000,
      symbolCount: 5,
      matchProbability: 0.45,
      partialDecoys: false,
      decoyProbability: 0,
      parCorrect: 34,
      targetPaceMs: 1250,
    },
    hard: {
      level: 'hard',
      durationMs: 45_000,
      symbolCount: 6,
      matchProbability: 0.44,
      partialDecoys: true,
      decoyProbability: 0.44,
      parCorrect: 40,
      targetPaceMs: 1050,
    },
    expert: {
      level: 'expert',
      durationMs: 40_000,
      symbolCount: 6,
      matchProbability: 0.44,
      partialDecoys: true,
      decoyProbability: 0.56,
      parCorrect: 42,
      targetPaceMs: 880,
    },
    adaptive: {
      level: 'adaptive',
      durationMs: 45_000,
      symbolCount: 5,
      matchProbability: 0.45,
      partialDecoys: false,
      decoyProbability: 0.36,
      parCorrect: 36,
      targetPaceMs: 1180,
    },
  });

export function resolveDifficultyConfig(level: DifficultyLevel): CurrentMatchDifficultyConfig {
  switch (level) {
    case 'easy':
      return DIFFICULTY_CONFIGS.easy;
    case 'normal':
      return DIFFICULTY_CONFIGS.normal;
    case 'hard':
      return DIFFICULTY_CONFIGS.hard;
    case 'expert':
      return DIFFICULTY_CONFIGS.expert;
    case 'adaptive':
    default:
      return DIFFICULTY_CONFIGS.adaptive;
  }
}

export interface CurrentMatchAdaptiveTierConfig {
  readonly tier: number;
  readonly symbolCount: number;
  readonly matchProbability: number;
  readonly partialDecoys: boolean;
  readonly decoyProbability: number;
  readonly parCorrect: number;
  readonly targetPaceMs: number;
  readonly challengeRating: number;
}

/** Number of judged cards per rolling-accuracy adaptive evaluation window. */
export const CURRENT_MATCH_ADAPTIVE_WINDOW = 6;
/** Starting adaptive tier (5 emblems, clean shape+color before decoys unlock). */
export const CURRENT_MATCH_ADAPTIVE_START_TIER = 1;

/**
 * 5-tier rolling-accuracy adaptive curve for Current Match:
 *  - Tiers 0–1: no color decoys; 4–5 emblems.
 *  - Tiers 2–4: color decoys unlock & pace tightens only when rolling accuracy >= 80%;
 *    drops back down whenever rolling accuracy < 65%.
 */
export const CURRENT_MATCH_ADAPTIVE_TIERS: readonly CurrentMatchAdaptiveTierConfig[] = Object.freeze([
  {
    tier: 0,
    symbolCount: 4,
    matchProbability: 0.46,
    partialDecoys: false,
    decoyProbability: 0,
    parCorrect: 26,
    targetPaceMs: 1600,
    challengeRating: 0.2,
  },
  {
    tier: 1,
    symbolCount: 5,
    matchProbability: 0.45,
    partialDecoys: false,
    decoyProbability: 0,
    parCorrect: 32,
    targetPaceMs: 1300,
    challengeRating: 0.4,
  },
  {
    tier: 2,
    symbolCount: 5,
    matchProbability: 0.45,
    partialDecoys: true,
    decoyProbability: 0.3,
    parCorrect: 36,
    targetPaceMs: 1120,
    challengeRating: 0.62,
  },
  {
    tier: 3,
    symbolCount: 6,
    matchProbability: 0.44,
    partialDecoys: true,
    decoyProbability: 0.44,
    parCorrect: 40,
    targetPaceMs: 980,
    challengeRating: 0.82,
  },
  {
    tier: 4,
    symbolCount: 6,
    matchProbability: 0.44,
    partialDecoys: true,
    decoyProbability: 0.56,
    parCorrect: 44,
    targetPaceMs: 860,
    challengeRating: 1.0,
  },
]);

export function getAdaptiveTierConfig(tier: number): CurrentMatchAdaptiveTierConfig {
  const clamped = Math.max(0, Math.min(CURRENT_MATCH_ADAPTIVE_TIERS.length - 1, Math.round(tier)));
  return CURRENT_MATCH_ADAPTIVE_TIERS[clamped];
}

/**
 * Step the adaptive tier from a 6-card rolling accuracy window:
 *  - accuracy >= 80% -> step up (+1; unlocks color decoys at tier >= 2)
 *  - accuracy < 65%  -> step down (-1; relaxes pace / disables decoys below tier 2)
 *  - otherwise       -> hold steady
 */
export function nextAdaptiveTierForWindow(
  currentTier: number,
  windowCorrect: number,
  windowTotal: number,
): number {
  const clamped = Math.max(0, Math.min(CURRENT_MATCH_ADAPTIVE_TIERS.length - 1, Math.round(currentTier)));
  if (windowTotal <= 0) return clamped;
  const accuracy = windowCorrect / windowTotal;
  if (accuracy >= 0.8) {
    return Math.min(CURRENT_MATCH_ADAPTIVE_TIERS.length - 1, clamped + 1);
  }
  if (accuracy < 0.65) {
    return Math.max(0, clamped - 1);
  }
  return clamped;
}

export function computeAdaptiveChallengeRating(
  settledTier: number,
  tierHistory: readonly number[] = [],
): number {
  const settled = getAdaptiveTierConfig(settledTier).challengeRating;
  if (tierHistory.length === 0) return clamp01(settled);
  const avg =
    tierHistory.reduce((sum, t) => sum + getAdaptiveTierConfig(t).challengeRating, 0) /
    tierHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyParamsRecord(
  config: CurrentMatchDifficultyConfig,
  adaptiveTier?: number,
): Record<string, number | string | boolean> {
  if (config.level === 'adaptive' && adaptiveTier !== undefined) {
    const tierCfg = getAdaptiveTierConfig(adaptiveTier);
    return {
      durationMs: config.durationMs,
      symbolCount: tierCfg.symbolCount,
      partialDecoys: tierCfg.partialDecoys,
      parCorrect: tierCfg.parCorrect,
      targetPaceMs: tierCfg.targetPaceMs,
      adaptiveTier: tierCfg.tier,
    };
  }
  return {
    durationMs: config.durationMs,
    symbolCount: config.symbolCount,
    partialDecoys: config.partialDecoys,
    parCorrect: config.parCorrect,
    targetPaceMs: config.targetPaceMs,
  };
}

export interface EmblemCard {
  readonly index: number;
  /** Canonical carved emblem silhouette — determines match truth. */
  readonly emblemId: ReefEmblemId;
  /** Jewel palette applied to the emblem (may borrow previous card's tint on partial-match decoys). */
  readonly tintEmblemId: ReefEmblemId;
  /** True iff `index > 0` and `emblemId === prevCard.emblemId`. */
  readonly isMatch: boolean;
  /** True when this non-match deliberately mimics the previous card's jewel color. */
  readonly isDecoy: boolean;
}

/**
 * Generate a deterministic batch of cards extending `existing`.
 * Uses `createRng` from `@/sdk` salted by `(seed, difficulty, GENERATOR_VERSION, batchIndex)`.
 */
export function generateCardBatch(
  seed: string,
  difficulty: DifficultyLevel,
  existing: readonly EmblemCard[],
  count: number = STREAM_BATCH_SIZE,
): EmblemCard[] {
  const config = resolveDifficultyConfig(difficulty);
  const pool = REEF_EMBLEMS.slice(0, config.symbolCount);
  const startIndex = existing.length;
  const batchIndex = Math.floor(startIndex / STREAM_BATCH_SIZE);
  const rng = createRng(`${seed}::${difficulty}::${GENERATOR_VERSION}::batch-${batchIndex}`);

  const out: EmblemCard[] = [];
  let prev: EmblemCard | null = startIndex > 0 ? existing[startIndex - 1] : null;

  // Recover current run lengths from the tail of `existing` so batch boundaries
  // obey the exact same run caps as the interior of a stream.
  let sameRun = 0;
  let diffRun = 0;
  for (let i = existing.length - 1; i >= 1; i -= 1) {
    if (existing[i].isMatch) {
      if (diffRun > 0) break;
      sameRun += 1;
    } else {
      if (sameRun > 0) break;
      diffRun += 1;
    }
  }

  for (let offset = 0; offset < count; offset += 1) {
    const index = startIndex + offset;
    if (prev === null) {
      const first = rng.pick(pool);
      const card: EmblemCard = {
        index,
        emblemId: first.id,
        tintEmblemId: first.id,
        isMatch: false,
        isDecoy: false,
      };
      out.push(card);
      prev = card;
      continue;
    }

    let wantMatch: boolean;
    if (sameRun >= 3) {
      wantMatch = false;
    } else if (diffRun >= 4) {
      wantMatch = true;
    } else {
      wantMatch = rng.next() < config.matchProbability;
    }

    if (wantMatch) {
      // Exact visual + silhouette match to the immediately preceding card.
      const card: EmblemCard = {
        index,
        emblemId: prev.emblemId,
        tintEmblemId: prev.tintEmblemId,
        isMatch: true,
        isDecoy: false,
      };
      out.push(card);
      prev = card;
      sameRun += 1;
      diffRun = 0;
      continue;
    }

    // Non-match: always pick a strictly different emblem silhouette.
    const previous = prev;
    const candidates = pool.filter((item) => item.id !== previous.emblemId);
    const allowDecoy = config.partialDecoys;
    const makeDecoy = allowDecoy && rng.next() < config.decoyProbability;

    let chosen: ReefEmblemSpec;
    if (makeDecoy) {
      const partnerId = REEF_EMBLEM_MAP[previous.emblemId].decoyPartner;
      const partner = candidates.find((item) => item.id === partnerId);
      chosen = partner && rng.next() < 0.65 ? partner : rng.pick(candidates);
    } else {
      chosen = rng.pick(candidates);
    }

    const card: EmblemCard = {
      index,
      emblemId: chosen.id,
      tintEmblemId: makeDecoy ? previous.tintEmblemId : chosen.id,
      isMatch: false,
      isDecoy: makeDecoy,
    };
    out.push(card);
    prev = card;
    sameRun = 0;
    diffRun += 1;
  }

  return out;
}

/**
 * Deterministically generate the next card for a live `adaptive` sprint using
 * the active rolling-accuracy tier (decoy unlock & symbol pool respond
 * immediately on every evaluation window).
 */
export function generateNextAdaptiveCard(
  seed: string,
  existing: readonly EmblemCard[],
  adaptiveTier: number,
): EmblemCard {
  const tierCfg = getAdaptiveTierConfig(adaptiveTier);
  const pool = REEF_EMBLEMS.slice(0, tierCfg.symbolCount);
  const index = existing.length;
  const rng = createRng(
    `${seed}::adaptive::${GENERATOR_VERSION}::card-${index}-t${tierCfg.tier}`,
  );
  const prev = index > 0 ? existing[index - 1] : null;

  if (prev === null) {
    const first = rng.pick(pool);
    return {
      index,
      emblemId: first.id,
      tintEmblemId: first.id,
      isMatch: false,
      isDecoy: false,
    };
  }

  let sameRun = 0;
  let diffRun = 0;
  for (let i = existing.length - 1; i >= 1; i -= 1) {
    if (existing[i].isMatch) {
      if (diffRun > 0) break;
      sameRun += 1;
    } else {
      if (sameRun > 0) break;
      diffRun += 1;
    }
  }

  let wantMatch: boolean;
  if (sameRun >= 3) {
    wantMatch = false;
  } else if (diffRun >= 4) {
    wantMatch = true;
  } else {
    wantMatch = rng.next() < tierCfg.matchProbability;
  }

  if (wantMatch) {
    return {
      index,
      emblemId: prev.emblemId,
      tintEmblemId: prev.tintEmblemId,
      isMatch: true,
      isDecoy: false,
    };
  }

  const candidates = pool.filter((item) => item.id !== prev.emblemId);
  const makeDecoy = tierCfg.partialDecoys && rng.next() < tierCfg.decoyProbability;
  let chosen: ReefEmblemSpec;
  if (makeDecoy) {
    const partnerId = REEF_EMBLEM_MAP[prev.emblemId].decoyPartner;
    const partner = candidates.find((item) => item.id === partnerId);
    chosen = partner && rng.next() < 0.65 ? partner : rng.pick(candidates);
  } else {
    chosen = rng.pick(candidates);
  }

  return {
    index,
    emblemId: chosen.id,
    tintEmblemId: makeDecoy ? prev.tintEmblemId : chosen.id,
    isMatch: false,
    isDecoy: makeDecoy,
  };
}

/** Streak-driven multiplier (`×1` → `×2` → `×3` → `×4` → `×5` every 5 streak). */
export function multiplierForStreak(streak: number): number {
  if (streak <= 0) return 1;
  return Math.min(MAX_MULTIPLIER, 1 + Math.floor(streak / STREAK_PER_TIER));
}

/** Progress pips (`0..5`) within the current multiplier tier. */
export function tierProgressForStreak(streak: number): number {
  if (streak <= 0) return 0;
  if (multiplierForStreak(streak) >= MAX_MULTIPLIER) return STREAK_PER_TIER;
  return streak % STREAK_PER_TIER;
}

/** Accuracy in `[0, 1]`. Returns `0` when no cards have been judged. */
export function computeAccuracy(correctCount: number, wrongCount: number): number {
  const total = correctCount + wrongCount;
  if (total <= 0) return 0;
  return clamp01(correctCount / total);
}

/**
 * Normalize Current Match performance cleanly to `[0, 1]` from correct count,
 * accuracy, and difficulty par. Penalizes low-accuracy button mashing while
 * rewarding fast, accurate streaks.
 */
export function computeNormalizedResult(params: {
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly difficulty: DifficultyLevel;
  readonly adaptiveTier?: number;
}): number {
  const { correctCount, wrongCount, difficulty, adaptiveTier } = params;
  if (correctCount <= 0) return 0;
  const config = resolveDifficultyConfig(difficulty);
  const parCorrect =
    difficulty === 'adaptive' && adaptiveTier !== undefined
      ? getAdaptiveTierConfig(adaptiveTier).parCorrect
      : config.parCorrect;
  const accuracy = computeAccuracy(correctCount, wrongCount);
  const throughput = clamp01(correctCount / Math.max(1, parCorrect));
  // Majority class ("NO") is ~55% of cards, so blind single-key mashing
  // achieves ~0.55 accuracy with full throughput. Gate normalized score by
  // accuracy above the majority-class baseline × accuracy so blind mashing
  // scores <= 0.15 while accurate play scales smoothly up to 1.0.
  const precisionGate = accuracy >= 1 ? 1 : clamp01((accuracy - 0.55) / 0.45) * accuracy;
  const raw = (throughput * 0.65 + accuracy * 0.35) * precisionGate;
  return clamp01(raw);
}

export type CurrentMatchPhase = 'intro' | 'priming' | 'playing' | 'results';

export interface JudgementFeedback {
  readonly id: number;
  readonly correct: boolean;
  readonly points: number;
  readonly multiplier: number;
  readonly streakMilestone: boolean;
  readonly isMatch: boolean;
  readonly isDecoy: boolean;
}

export interface CurrentMatchState {
  readonly phase: CurrentMatchPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly sessionId: string | null;
  readonly seed: string;
  readonly startedAtMs: number;
  readonly durationMs: number;
  readonly remainingMs: number;
  readonly sprintStartElapsedMs: number;
  readonly lastCardShownElapsedMs: number;
  readonly cards: readonly EmblemCard[];
  readonly cardIndex: number;
  readonly score: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly decoyCorrectCount: number;
  readonly decoyTotalCount: number;
  readonly totalResponseMs: number;
  readonly fastestResponseMs: number | null;
  readonly lastJudgement: JudgementFeedback | null;
  readonly adaptiveTier: number;
  readonly adaptiveWindowCorrect: number;
  readonly adaptiveWindowCount: number;
  readonly adaptiveTierHistory: readonly number[];
  readonly forced: boolean;
  readonly persistState: GameResultsPersistState;
  readonly lastError: string | null;
  readonly reward: { readonly xp: number; readonly coins: number } | null;
}

export type CurrentMatchAction =
  | { readonly type: 'SELECT_DIFFICULTY'; readonly difficulty: DifficultyLevel }
  | {
      readonly type: 'START_SESSION';
      readonly sessionId: string;
      readonly seed: string;
      readonly startedAtMs: number;
    }
  | { readonly type: 'BEGIN_SPRINT'; readonly elapsedMs: number }
  | { readonly type: 'ANSWER'; readonly claimMatch: boolean; readonly elapsedMs: number }
  | { readonly type: 'TICK_CLOCK'; readonly elapsedMs: number }
  | { readonly type: 'FINISH_SPRINT'; readonly elapsedMs: number }
  | { readonly type: 'PAUSE' }
  | { readonly type: 'RESUME' }
  | { readonly type: 'QA_FORCE'; readonly outcome: 'win' | 'lose'; readonly elapsedMs: number }
  | { readonly type: 'PERSIST_START' }
  | {
      readonly type: 'PERSIST_SUCCESS';
      readonly sessionId: string;
      readonly xp: number;
      readonly coins: number;
    }
  | { readonly type: 'PERSIST_ERROR'; readonly sessionId: string; readonly error: string }
  | { readonly type: 'RESET_TO_INTRO' };

export function createInitialState(difficulty: DifficultyLevel = 'normal'): CurrentMatchState {
  const config = resolveDifficultyConfig(difficulty);
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    sessionId: null,
    seed: '0',
    startedAtMs: 0,
    durationMs: config.durationMs,
    remainingMs: config.durationMs,
    sprintStartElapsedMs: 0,
    lastCardShownElapsedMs: 0,
    cards: [],
    cardIndex: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    correctCount: 0,
    wrongCount: 0,
    decoyCorrectCount: 0,
    decoyTotalCount: 0,
    totalResponseMs: 0,
    fastestResponseMs: null,
    lastJudgement: null,
    adaptiveTier: CURRENT_MATCH_ADAPTIVE_START_TIER,
    adaptiveWindowCorrect: 0,
    adaptiveWindowCount: 0,
    adaptiveTierHistory: [],
    forced: false,
    persistState: 'idle',
    lastError: null,
    reward: null,
  };
}

export function currentMatchReducer(
  state: CurrentMatchState,
  action: CurrentMatchAction,
): CurrentMatchState {
  switch (action.type) {
    case 'SELECT_DIFFICULTY': {
      if (state.phase !== 'intro') return state;
      const config = resolveDifficultyConfig(action.difficulty);
      return {
        ...state,
        difficulty: action.difficulty,
        durationMs: config.durationMs,
        remainingMs: config.durationMs,
      };
    }

    case 'START_SESSION': {
      const config = resolveDifficultyConfig(state.difficulty);
      let cards: EmblemCard[];
      if (state.difficulty === 'adaptive') {
        const firstCard = generateNextAdaptiveCard(
          action.seed,
          [],
          CURRENT_MATCH_ADAPTIVE_START_TIER,
        );
        const secondCard = generateNextAdaptiveCard(
          action.seed,
          [firstCard],
          CURRENT_MATCH_ADAPTIVE_START_TIER,
        );
        cards = [firstCard, secondCard];
      } else {
        cards = generateCardBatch(action.seed, state.difficulty, [], STREAM_BATCH_SIZE);
      }
      return {
        ...createInitialState(state.difficulty),
        phase: 'priming',
        sessionId: action.sessionId,
        seed: action.seed,
        startedAtMs: action.startedAtMs,
        durationMs: config.durationMs,
        remainingMs: config.durationMs,
        cards,
        cardIndex: 0,
        adaptiveTier: CURRENT_MATCH_ADAPTIVE_START_TIER,
        adaptiveWindowCorrect: 0,
        adaptiveWindowCount: 0,
        adaptiveTierHistory:
          state.difficulty === 'adaptive' ? [CURRENT_MATCH_ADAPTIVE_START_TIER] : [],
      };
    }

    case 'BEGIN_SPRINT': {
      if (state.phase !== 'priming' || state.paused) return state;
      return {
        ...state,
        phase: 'playing',
        cardIndex: 1,
        sprintStartElapsedMs: action.elapsedMs,
        lastCardShownElapsedMs: action.elapsedMs,
        remainingMs: state.durationMs,
      };
    }

    case 'TICK_CLOCK': {
      if (state.phase !== 'playing' || state.paused) return state;
      const sprintElapsed = Math.max(0, action.elapsedMs - state.sprintStartElapsedMs);
      const remainingMs = Math.max(0, state.durationMs - sprintElapsed);
      if (remainingMs <= 0) {
        return {
          ...state,
          phase: 'results',
          remainingMs: 0,
          paused: false,
        };
      }
      if (Math.abs(remainingMs - state.remainingMs) < 16) {
        return state;
      }
      return {
        ...state,
        remainingMs,
      };
    }

    case 'FINISH_SPRINT': {
      if (state.phase !== 'playing' && state.phase !== 'priming') return state;
      return {
        ...state,
        phase: 'results',
        remainingMs: 0,
        paused: false,
      };
    }

    case 'ANSWER': {
      if (state.phase !== 'playing' || state.paused) return state;
      const sprintElapsed = Math.max(0, action.elapsedMs - state.sprintStartElapsedMs);
      const remainingMs = Math.max(0, state.durationMs - sprintElapsed);
      if (remainingMs <= 0) {
        return {
          ...state,
          phase: 'results',
          remainingMs: 0,
        };
      }

      const currentCard = state.cards[state.cardIndex];
      if (!currentCard) return state;

      const isCorrect = action.claimMatch === currentCard.isMatch;
      const responseMs = Math.max(60, Math.round(action.elapsedMs - state.lastCardShownElapsedMs));

      const prevMultiplier = multiplierForStreak(state.streak);
      const nextStreak = isCorrect ? state.streak + 1 : 0;
      const nextMultiplier = multiplierForStreak(nextStreak);
      const points = isCorrect ? BASE_POINTS * nextMultiplier : 0;
      const streakMilestone = isCorrect && nextMultiplier > prevMultiplier;

      const nextCardIndex = state.cardIndex + 1;

      let nextAdaptiveTier = state.adaptiveTier;
      let nextWindowCorrect = state.adaptiveWindowCorrect;
      let nextWindowCount = state.adaptiveWindowCount;
      let nextTierHistory = state.adaptiveTierHistory;

      if (state.difficulty === 'adaptive') {
        nextWindowCount += 1;
        if (isCorrect) nextWindowCorrect += 1;
        if (nextWindowCount >= CURRENT_MATCH_ADAPTIVE_WINDOW) {
          nextAdaptiveTier = nextAdaptiveTierForWindow(
            state.adaptiveTier,
            nextWindowCorrect,
            nextWindowCount,
          );
          nextTierHistory = [...state.adaptiveTierHistory, nextAdaptiveTier];
          nextWindowCorrect = 0;
          nextWindowCount = 0;
        }
      }

      const cards =
        state.difficulty === 'adaptive'
          ? nextCardIndex >= state.cards.length
            ? [
                ...state.cards,
                generateNextAdaptiveCard(state.seed, state.cards, nextAdaptiveTier),
              ]
            : state.cards
          : nextCardIndex + 24 >= state.cards.length
            ? [
                ...state.cards,
                ...generateCardBatch(state.seed, state.difficulty, state.cards, STREAM_BATCH_SIZE),
              ]
            : state.cards;

      const fastestResponseMs = isCorrect
        ? state.fastestResponseMs === null
          ? responseMs
          : Math.min(state.fastestResponseMs, responseMs)
        : state.fastestResponseMs;

      return {
        ...state,
        cards,
        cardIndex: nextCardIndex,
        remainingMs,
        lastCardShownElapsedMs: action.elapsedMs,
        score: state.score + points,
        streak: nextStreak,
        bestStreak: Math.max(state.bestStreak, nextStreak),
        correctCount: state.correctCount + (isCorrect ? 1 : 0),
        wrongCount: state.wrongCount + (isCorrect ? 0 : 1),
        decoyTotalCount: state.decoyTotalCount + (currentCard.isDecoy ? 1 : 0),
        decoyCorrectCount: state.decoyCorrectCount + (currentCard.isDecoy && isCorrect ? 1 : 0),
        totalResponseMs: state.totalResponseMs + responseMs,
        fastestResponseMs,
        adaptiveTier: nextAdaptiveTier,
        adaptiveWindowCorrect: nextWindowCorrect,
        adaptiveWindowCount: nextWindowCount,
        adaptiveTierHistory: nextTierHistory,
        lastJudgement: {
          id: (state.lastJudgement?.id ?? 0) + 1,
          correct: isCorrect,
          points,
          multiplier: nextMultiplier,
          streakMilestone,
          isMatch: currentCard.isMatch,
          isDecoy: currentCard.isDecoy,
        },
      };
    }

    case 'PAUSE': {
      if ((state.phase !== 'priming' && state.phase !== 'playing') || state.paused) {
        return state;
      }
      return { ...state, paused: true };
    }

    case 'RESUME': {
      if (!state.paused) return state;
      return { ...state, paused: false };
    }

    case 'QA_FORCE': {
      const config = resolveDifficultyConfig(state.difficulty);
      if (action.outcome === 'win') {
        const forcedTier = CURRENT_MATCH_ADAPTIVE_TIERS.length - 1;
        const correct =
          state.difficulty === 'adaptive'
            ? getAdaptiveTierConfig(forcedTier).parCorrect
            : config.parCorrect;
        return {
          ...state,
          phase: 'results',
          paused: false,
          remainingMs: 0,
          correctCount: correct,
          wrongCount: 0,
          streak: correct,
          bestStreak: correct,
          score: correct * BASE_POINTS * 3,
          totalResponseMs: correct * 540,
          fastestResponseMs: 390,
          adaptiveTier: state.difficulty === 'adaptive' ? forcedTier : state.adaptiveTier,
          adaptiveTierHistory: state.difficulty === 'adaptive' ? [forcedTier] : state.adaptiveTierHistory,
          forced: true,
        };
      }
      return {
        ...state,
        phase: 'results',
        paused: false,
        remainingMs: 0,
        correctCount: 3,
        wrongCount: 14,
        streak: 0,
        bestStreak: 2,
        score: 150,
        totalResponseMs: 17 * 1400,
        fastestResponseMs: 920,
        adaptiveTier: state.difficulty === 'adaptive' ? 0 : state.adaptiveTier,
        adaptiveTierHistory: state.difficulty === 'adaptive' ? [0] : state.adaptiveTierHistory,
        forced: true,
      };
    }

    case 'PERSIST_START': {
      if (state.phase !== 'results') return state;
      return {
        ...state,
        persistState: 'started',
        lastError: null,
      };
    }

    case 'PERSIST_SUCCESS': {
      if (state.sessionId !== action.sessionId) return state;
      return {
        ...state,
        persistState: 'succeeded',
        lastError: null,
        reward: { xp: action.xp, coins: action.coins },
      };
    }

    case 'PERSIST_ERROR': {
      if (state.sessionId !== action.sessionId) return state;
      return {
        ...state,
        persistState: 'failed',
        lastError: action.error,
      };
    }

    case 'RESET_TO_INTRO':
      return createInitialState(state.difficulty);

    default:
      return state;
  }
}
