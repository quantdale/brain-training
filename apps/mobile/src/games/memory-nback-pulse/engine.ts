/**
 * Echo Pulse — deterministic N-Back working memory engine.
 *
 * Generates a reproducible sequence of Blossom Lantern illuminations across a
 * 3×3 stone garden grid using the shared SDK seeded RNG (`createRng`), with
 * balanced ~38–42% true N-back match rates, difficulty-scaled lure traps, and
 * signal-detection-aware scoring.
 */
import { createRng, type DifficultyLevel } from '@/sdk';
import { clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'memory-nback-pulse';
export const GAME_VERSION = '1.0.1';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const GRID_SIZE = 3;
export const CELL_COUNT = GRID_SIZE * GRID_SIZE;

/** Brief visual confirmation pulse after an answer or timeout before advancing. */
export const FEEDBACK_PULSE_MS = 320;

export interface EchoPulseDifficultyConfig {
  readonly difficulty: DifficultyLevel;
  readonly nBack: number;
  readonly scoredBeats: number;
  readonly beatWindowMs: number;
  readonly warmupBeatMs: number;
  /** Probability of placing a near-lag (N±1) lure trap on a non-match beat. */
  readonly lureRate: number;
  readonly rewardHint: string;
}

export const ECHO_PULSE_CONFIGS: Readonly<Record<DifficultyLevel, EchoPulseDifficultyConfig>> =
  Object.freeze({
    easy: {
      difficulty: 'easy',
      nBack: 1,
      scoredBeats: 14,
      beatWindowMs: 2800,
      warmupBeatMs: 1700,
      lureRate: 0,
      rewardHint: 'up to 30 XP',
    },
    normal: {
      difficulty: 'normal',
      nBack: 2,
      scoredBeats: 16,
      beatWindowMs: 2600,
      warmupBeatMs: 1600,
      lureRate: 0.15,
      rewardHint: 'up to 45 XP',
    },
    hard: {
      difficulty: 'hard',
      nBack: 2,
      scoredBeats: 20,
      beatWindowMs: 2100,
      warmupBeatMs: 1450,
      lureRate: 0.38,
      rewardHint: 'up to 65 XP',
    },
    expert: {
      difficulty: 'expert',
      nBack: 3,
      scoredBeats: 20,
      beatWindowMs: 2400,
      warmupBeatMs: 1550,
      lureRate: 0.30,
      rewardHint: 'up to 85 XP',
    },
    adaptive: {
      difficulty: 'adaptive',
      nBack: 2,
      scoredBeats: 16,
      beatWindowMs: 2500,
      warmupBeatMs: 1550,
      lureRate: 0.24,
      rewardHint: 'up to 55 XP',
    },
  });

export function getEchoPulseConfig(difficulty: DifficultyLevel): EchoPulseDifficultyConfig {
  switch (difficulty) {
    case 'easy':
      return ECHO_PULSE_CONFIGS.easy;
    case 'normal':
      return ECHO_PULSE_CONFIGS.normal;
    case 'hard':
      return ECHO_PULSE_CONFIGS.hard;
    case 'expert':
      return ECHO_PULSE_CONFIGS.expert;
    case 'adaptive':
    default:
      return ECHO_PULSE_CONFIGS.adaptive;
  }
}

export interface EchoPulseBeat {
  /** Zero-based index across the full stream (warmup + scored). */
  readonly index: number;
  /** Zero-based scored beat index, or `null` during initial N warmup beats. */
  readonly scoredIndex: number | null;
  /** Illuminated lantern cell on the 3×3 grid (0..8). */
  readonly cell: number;
  /** True for the opening N memorization beats before decisions begin. */
  readonly isWarmup: boolean;
  /** True iff this beat's lantern matches the lantern from N steps earlier. */
  readonly isMatch: boolean;
  /** True iff this non-match intentionally echoed an adjacent (N-1 or N+1) lag. */
  readonly isLure: boolean;
  /** Cell index from N steps ago (`null` during warmup). */
  readonly referenceCell: number | null;
}

export type EchoPulseChoice = 'match' | 'different';
export type EchoPulseResponse = EchoPulseChoice | 'timeout';

export interface EchoPulseBeatOutcome {
  readonly beatIndex: number;
  readonly scoredIndex: number;
  readonly isMatch: boolean;
  readonly isLure: boolean;
  readonly response: EchoPulseResponse;
  readonly correct: boolean;
  readonly pointsEarned: number;
  readonly streakAfter: number;
  readonly reactionMs: number | null;
}

export interface EchoPulseSessionSummary {
  readonly nBack: number;
  readonly scoredBeats: number;
  readonly totalMatches: number;
  readonly hits: number;
  readonly correctRejections: number;
  readonly falseAlarms: number;
  readonly misses: number;
  readonly timeouts: number;
  readonly correctCount: number;
  readonly accuracy: number;
  readonly score: number;
  readonly bestStreak: number;
  readonly avgReactionMs: number | null;
  readonly lureTrapsTotal: number;
  readonly lureTrapsAvoided: number;
  readonly normalizedResult: number;
}

const ALL_CELLS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/**
 * Smooth out excessive clusters of 3+ identical match/non-match flags in a
 * deterministic pass so sessions maintain rhythmic variety while preserving
 * the exact target match count.
 */
function smoothMatchFlags(flags: boolean[]): boolean[] {
  const result = flags.slice();
  for (let i = 2; i < result.length; i += 1) {
    if (result[i] === result[i - 1] && result[i] === result[i - 2]) {
      const target = !result[i];
      for (let j = i + 1; j < result.length; j += 1) {
        if (result[j] === target) {
          result[i] = target;
          result[j] = !target;
          break;
        }
      }
    }
  }
  return result;
}

/**
 * Deterministically generate the full Echo Pulse sequence (N warmup beats +
 * `scoredBeats` decision beats) from a canonical seed and difficulty.
 */
export function generateEchoPulseSequence(
  seed: string | number,
  difficulty: DifficultyLevel,
): readonly EchoPulseBeat[] {
  const config = getEchoPulseConfig(difficulty);
  const { nBack, scoredBeats, lureRate } = config;
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${difficulty}::${String(seed)}`);

  // Target ~40% true N-back matches (6/14, 6/16, 8/20) for balanced play.
  const targetMatches = Math.round(scoredBeats * 0.4);
  const rawFlags: boolean[] = Array.from({ length: scoredBeats }, (_, idx) => idx < targetMatches);
  const matchFlags = smoothMatchFlags(rng.shuffle(rawFlags));

  const beats: EchoPulseBeat[] = [];
  const cells: number[] = [];

  // 1. Warmup beats: prefer distinct lanterns so the opening buffer is crisp.
  const warmupPool = rng.shuffle(ALL_CELLS);
  for (let i = 0; i < nBack; i += 1) {
    const cell = warmupPool[i % warmupPool.length];
    cells.push(cell);
    beats.push({
      index: i,
      scoredIndex: null,
      cell,
      isWarmup: true,
      isMatch: false,
      isLure: false,
      referenceCell: null,
    });
  }

  // 2. Scored beats: honor exact match schedule and inject near-lag lure traps.
  for (let s = 0; s < scoredBeats; s += 1) {
    const index = nBack + s;
    const referenceCell = cells[index - nBack];
    const wantsMatch = matchFlags[s];

    let cell: number;
    let isLure = false;

    if (wantsMatch) {
      cell = referenceCell;
    } else {
      const lureCandidates: number[] = [];
      if (lureRate > 0) {
        const nearLags = [nBack - 1, nBack + 1];
        for (const lag of nearLags) {
          if (lag >= 1 && index - lag >= 0) {
            const candidate = cells[index - lag];
            if (candidate !== referenceCell && !lureCandidates.includes(candidate)) {
              lureCandidates.push(candidate);
            }
          }
        }
      }

      if (lureCandidates.length > 0 && rng.next() < lureRate) {
        cell = rng.pick(lureCandidates);
        isLure = true;
      } else {
        const prevCell = index > 0 ? cells[index - 1] : -1;
        const preferred = ALL_CELLS.filter(
          (c) => c !== referenceCell && (nBack < 2 || c !== prevCell),
        );
        const fallback = ALL_CELLS.filter((c) => c !== referenceCell);
        cell = rng.pick(preferred.length > 0 ? preferred : fallback);
        // Track whether a random draw happened to land on a near-lag lure.
        if (nBack >= 2 && (cell === cells[index - (nBack - 1)] || (index - (nBack + 1) >= 0 && cell === cells[index - (nBack + 1)]))) {
          isLure = true;
        }
      }
    }

    cells.push(cell);
    beats.push({
      index,
      scoredIndex: s,
      cell,
      isWarmup: false,
      isMatch: cell === referenceCell,
      isLure: cell !== referenceCell && isLure,
      referenceCell,
    });
  }

  return beats;
}

/**
 * Evaluate a single scored beat response and calculate points & streak.
 */
export function evaluateEchoPulseBeat(
  beat: EchoPulseBeat,
  response: EchoPulseResponse,
  reactionMs: number | null,
  currentStreak: number,
  beatWindowMs: number,
): EchoPulseBeatOutcome {
  const correct =
    response !== 'timeout' &&
    ((beat.isMatch && response === 'match') || (!beat.isMatch && response === 'different'));

  const streakAfter = correct ? currentStreak + 1 : 0;

  let pointsEarned = 0;
  if (correct) {
    const basePoints = 100;
    const streakBonus = Math.min(60, Math.max(0, streakAfter - 1) * 15);
    const clampedRt = reactionMs !== null ? Math.max(0, Math.min(beatWindowMs, reactionMs)) : beatWindowMs;
    const speedRatio = clamp01(1 - clampedRt / Math.max(1, beatWindowMs));
    const speedBonus = Math.round(speedRatio * 40);
    const lureBonus = beat.isLure ? 20 : 0;
    pointsEarned = basePoints + streakBonus + speedBonus + lureBonus;
  }

  return {
    beatIndex: beat.index,
    scoredIndex: beat.scoredIndex ?? 0,
    isMatch: beat.isMatch,
    isLure: beat.isLure,
    response,
    correct,
    pointsEarned,
    streakAfter,
    reactionMs: response === 'timeout' ? null : reactionMs,
  };
}

/**
 * Aggregate session metrics and compute honest normalized performance [0, 1].
 */
export function summarizeEchoPulseSession(
  beats: readonly EchoPulseBeat[],
  outcomes: readonly EchoPulseBeatOutcome[],
  config: EchoPulseDifficultyConfig,
): EchoPulseSessionSummary {
  const scoredBeatList = beats.filter((b) => !b.isWarmup);
  const totalMatches = scoredBeatList.filter((b) => b.isMatch).length;
  const lureTrapsTotal = scoredBeatList.filter((b) => b.isLure).length;

  let hits = 0;
  let correctRejections = 0;
  let falseAlarms = 0;
  let misses = 0;
  let timeouts = 0;
  let score = 0;
  let bestStreak = 0;
  let lureTrapsAvoided = 0;
  let rtSum = 0;
  let rtCount = 0;

  for (const outcome of outcomes) {
    score += outcome.pointsEarned;
    if (outcome.streakAfter > bestStreak) {
      bestStreak = outcome.streakAfter;
    }
    if (outcome.reactionMs !== null) {
      rtSum += outcome.reactionMs;
      rtCount += 1;
    }
    if (outcome.response === 'timeout') {
      timeouts += 1;
      if (outcome.isMatch) {
        misses += 1;
      }
      continue;
    }
    if (outcome.isMatch) {
      if (outcome.correct) {
        hits += 1;
      } else {
        misses += 1;
      }
    } else if (outcome.correct) {
      correctRejections += 1;
      if (outcome.isLure) {
        lureTrapsAvoided += 1;
      }
    } else {
      falseAlarms += 1;
    }
  }

  const scoredBeats = config.scoredBeats;
  const correctCount = hits + correctRejections;
  const accuracy = scoredBeats > 0 ? clamp01(correctCount / scoredBeats) : 0;
  const avgReactionMs = rtCount > 0 ? Math.round(rtSum / rtCount) : null;

  // Honest normalized score: 85% accuracy core + up to 15% speed/composure
  // scaled by accuracy so fast guessing is never rewarded.
  const speedFactor =
    avgReactionMs !== null
      ? clamp01(1 - (avgReactionMs - 450) / Math.max(800, config.beatWindowMs - 450))
      : 0;
  const streakFactor = clamp01(bestStreak / Math.max(4, Math.ceil(scoredBeats * 0.6)));
  const normalizedResult =
    correctCount === 0
      ? 0
      : clamp01(accuracy * 0.85 + accuracy * (speedFactor * 0.1 + streakFactor * 0.05));

  return {
    nBack: config.nBack,
    scoredBeats,
    totalMatches,
    hits,
    correctRejections,
    falseAlarms,
    misses,
    timeouts,
    correctCount,
    accuracy,
    score: Math.round(score),
    bestStreak,
    avgReactionMs,
    lureTrapsTotal,
    lureTrapsAvoided,
    normalizedResult,
  };
}

/** Build deterministic QA forced-outcome records so dev hooks stay realistic. */
export function buildForcedEchoPulseOutcomes(
  beats: readonly EchoPulseBeat[],
  config: EchoPulseDifficultyConfig,
  kind: 'win' | 'lose',
): EchoPulseBeatOutcome[] {
  const outcomes: EchoPulseBeatOutcome[] = [];
  let streak = 0;
  for (const beat of beats) {
    if (beat.isWarmup) continue;
    const response: EchoPulseResponse =
      kind === 'win'
        ? beat.isMatch
          ? 'match'
          : 'different'
        : beat.isMatch
          ? 'different'
          : 'match';
    const outcome = evaluateEchoPulseBeat(
      beat,
      response,
      kind === 'win' ? 680 : 1950,
      streak,
      config.beatWindowMs,
    );
    streak = outcome.streakAfter;
    outcomes.push(outcome);
  }
  return outcomes;
}
