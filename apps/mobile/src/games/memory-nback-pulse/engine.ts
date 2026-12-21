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
export const GAME_VERSION = '1.1.0';
export const GENERATOR_VERSION = '1.1.0';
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

export interface EchoPulseAdaptiveLevelConfig {
  readonly level: number;
  readonly nBack: 1 | 2 | 3;
  readonly beatWindowMs: number;
  readonly lureRate: number;
  readonly challengeRating: number;
}

/** Number of scored beats per dynamic adaptive evaluation block. */
export const ECHO_PULSE_ADAPTIVE_BLOCK_SIZE = 4;
/** Starting level in the 0..5 adaptive staircase (2-Back midpoint). */
export const ECHO_PULSE_ADAPTIVE_START_LEVEL = 2;

/**
 * 6-step dynamic N-Back adaptive staircase spanning 1-Back ↔ 2-Back ↔ 3-Back,
 * pacing window, and near-lag lure density (`challengeRating` in [0.15, 1.0]).
 */
export const ECHO_PULSE_ADAPTIVE_LEVELS: readonly EchoPulseAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, nBack: 1, beatWindowMs: 2900, lureRate: 0.0, challengeRating: 0.15 },
  { level: 1, nBack: 1, beatWindowMs: 2500, lureRate: 0.12, challengeRating: 0.30 },
  { level: 2, nBack: 2, beatWindowMs: 2650, lureRate: 0.16, challengeRating: 0.50 },
  { level: 3, nBack: 2, beatWindowMs: 2250, lureRate: 0.32, challengeRating: 0.68 },
  { level: 4, nBack: 3, beatWindowMs: 2550, lureRate: 0.22, challengeRating: 0.85 },
  { level: 5, nBack: 3, beatWindowMs: 2150, lureRate: 0.36, challengeRating: 1.0 },
]);

export function getEchoPulseAdaptiveLevel(level: number): EchoPulseAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(ECHO_PULSE_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return ECHO_PULSE_ADAPTIVE_LEVELS[clamped];
}

/**
 * Step the adaptive N-Back level after a 4-beat block targeting ~75–85% accuracy:
 *  - block accuracy > 85% (4/4) -> step up (+1)
 *  - block accuracy in [75%, 85%] (3/4) -> hold steady
 *  - block accuracy < 75% (<=2/4) -> step down (-1)
 */
export function nextEchoPulseAdaptiveLevel(
  currentLevel: number,
  blockOutcomes: readonly EchoPulseBeatOutcome[],
): number {
  const clamped = Math.max(0, Math.min(ECHO_PULSE_ADAPTIVE_LEVELS.length - 1, Math.round(currentLevel)));
  if (blockOutcomes.length === 0) return clamped;
  const correct = blockOutcomes.filter((o) => o.correct).length;
  const accuracy = correct / blockOutcomes.length;
  if (accuracy > 0.85) {
    return Math.min(ECHO_PULSE_ADAPTIVE_LEVELS.length - 1, clamped + 1);
  }
  if (accuracy < 0.75) {
    return Math.max(0, clamped - 1);
  }
  return clamped;
}

/** Settled adaptive challengeRating in [0.15, 1.0] from block history and final level. */
export function computeEchoPulseAdaptiveChallengeRating(
  settledLevel: number,
  blockLevels: readonly number[] = [],
): number {
  const settledRating = getEchoPulseAdaptiveLevel(settledLevel).challengeRating;
  if (blockLevels.length === 0) {
    return clamp01(Math.max(0.15, settledRating));
  }
  const avgBlockRating =
    blockLevels.reduce((sum, lvl) => sum + getEchoPulseAdaptiveLevel(lvl).challengeRating, 0) /
    blockLevels.length;
  const blended = settledRating * 0.65 + avgBlockRating * 0.35;
  return clamp01(Math.max(0.15, Math.round(blended * 1000) / 1000));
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
  /** Live N-back lag active on this beat (dynamic in adaptive mode). */
  readonly nBack: number;
  /** Response window active on this beat in milliseconds. */
  readonly beatWindowMs: number;
  /** Near-lag lure probability active on this beat. */
  readonly lureRate: number;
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

function appendScoredBeats(params: {
  readonly rng: ReturnType<typeof createRng>;
  readonly cells: number[];
  readonly beats: EchoPulseBeat[];
  readonly count: number;
  readonly startScoredIndex: number;
  readonly nBack: number;
  readonly beatWindowMs: number;
  readonly lureRate: number;
}): void {
  const { rng, cells, beats, count, startScoredIndex, nBack, beatWindowMs, lureRate } = params;
  // Target ~40% true N-back matches (e.g. 2/4 per block, 6/14, 6/16, 8/20) for balanced play.
  const targetMatches = Math.max(1, Math.round(count * 0.4));
  const rawFlags: boolean[] = Array.from({ length: count }, (_, idx) => idx < targetMatches);
  const matchFlags = smoothMatchFlags(rng.shuffle(rawFlags));

  for (let offset = 0; offset < count; offset += 1) {
    const index = cells.length;
    const effectiveLag = Math.min(nBack, index);
    const referenceCell = cells[index - effectiveLag];
    const wantsMatch = matchFlags[offset];

    let cell: number;
    let isLure = false;

    if (wantsMatch) {
      cell = referenceCell;
    } else {
      const lureCandidates: number[] = [];
      if (lureRate > 0) {
        const nearLags = [effectiveLag - 1, effectiveLag + 1];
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
          (c) => c !== referenceCell && (effectiveLag < 2 || c !== prevCell),
        );
        const fallback = ALL_CELLS.filter((c) => c !== referenceCell);
        cell = rng.pick(preferred.length > 0 ? preferred : fallback);
        // Track whether a random draw happened to land on a near-lag lure.
        if (
          effectiveLag >= 2 &&
          (cell === cells[index - (effectiveLag - 1)] ||
            (index - (effectiveLag + 1) >= 0 && cell === cells[index - (effectiveLag + 1)]))
        ) {
          isLure = true;
        }
      }
    }

    cells.push(cell);
    beats.push({
      index,
      scoredIndex: startScoredIndex + offset,
      cell,
      isWarmup: false,
      isMatch: cell === referenceCell,
      isLure: cell !== referenceCell && isLure,
      referenceCell,
      nBack: effectiveLag,
      beatWindowMs,
      lureRate,
    });
  }
}

/**
 * Generate the opening adaptive Echo Pulse sequence: initial 2-Back warmup
 * beats plus the first 4-beat adaptive block at `startLevel`.
 */
export function generateEchoPulseInitialAdaptiveSequence(
  seed: string | number,
  startLevel: number = ECHO_PULSE_ADAPTIVE_START_LEVEL,
): readonly EchoPulseBeat[] {
  const levelCfg = getEchoPulseAdaptiveLevel(startLevel);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::adaptive::${String(seed)}`);
  const beats: EchoPulseBeat[] = [];
  const cells: number[] = [];

  const warmupPool = rng.shuffle(ALL_CELLS);
  for (let i = 0; i < levelCfg.nBack; i += 1) {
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
      nBack: levelCfg.nBack,
      beatWindowMs: levelCfg.beatWindowMs,
      lureRate: levelCfg.lureRate,
    });
  }

  appendScoredBeats({
    rng: rng.fork('block-0'),
    cells,
    beats,
    count: ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
    startScoredIndex: 0,
    nBack: levelCfg.nBack,
    beatWindowMs: levelCfg.beatWindowMs,
    lureRate: levelCfg.lureRate,
  });

  return beats;
}

/**
 * Append the next deterministic 4-beat adaptive block to `existingBeats` using
 * the updated adaptive level's `nBack`, `beatWindowMs`, and `lureRate`.
 */
export function generateEchoPulseAdaptiveBlock(
  seed: string | number,
  blockIndex: number,
  existingBeats: readonly EchoPulseBeat[],
  level: number,
  count: number = ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
): readonly EchoPulseBeat[] {
  const levelCfg = getEchoPulseAdaptiveLevel(level);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${String(seed)}::block-${blockIndex}-lvl-${levelCfg.level}`,
  );
  const cells = existingBeats.map((b) => b.cell);
  const beats = existingBeats.slice();
  const scoredSoFar = existingBeats.filter((b) => !b.isWarmup).length;

  appendScoredBeats({
    rng,
    cells,
    beats,
    count,
    startScoredIndex: scoredSoFar,
    nBack: levelCfg.nBack,
    beatWindowMs: levelCfg.beatWindowMs,
    lureRate: levelCfg.lureRate,
  });

  return beats;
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
  const { nBack, scoredBeats, beatWindowMs, lureRate } = config;
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${difficulty}::${String(seed)}`);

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
      nBack,
      beatWindowMs,
      lureRate,
    });
  }

  // 2. Scored beats: honor exact match schedule and inject near-lag lure traps.
  appendScoredBeats({
    rng,
    cells,
    beats,
    count: scoredBeats,
    startScoredIndex: 0,
    nBack,
    beatWindowMs,
    lureRate,
  });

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

  const scoredBeats = Math.max(config.scoredBeats, scoredBeatList.length);
  const correctCount = hits + correctRejections;
  const accuracy = scoredBeats > 0 ? clamp01(correctCount / scoredBeats) : 0;
  const avgReactionMs = rtCount > 0 ? Math.round(rtSum / rtCount) : null;
  const effectiveWindowMs =
    scoredBeatList.length > 0
      ? Math.round(
          scoredBeatList.reduce((sum, b) => sum + b.beatWindowMs, 0) / scoredBeatList.length,
        )
      : config.beatWindowMs;
  const settledNBack =
    scoredBeatList.length > 0
      ? scoredBeatList[scoredBeatList.length - 1].nBack
      : config.nBack;

  // Honest normalized score: 85% accuracy core + up to 15% speed/composure
  // scaled by accuracy so fast guessing is never rewarded.
  const speedFactor =
    avgReactionMs !== null
      ? clamp01(1 - (avgReactionMs - 450) / Math.max(800, effectiveWindowMs - 450))
      : 0;
  const streakFactor = clamp01(bestStreak / Math.max(4, Math.ceil(scoredBeats * 0.6)));
  const normalizedResult =
    correctCount === 0
      ? 0
      : clamp01(accuracy * 0.85 + accuracy * (speedFactor * 0.1 + streakFactor * 0.05));

  return {
    nBack: settledNBack,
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
      beat.beatWindowMs || config.beatWindowMs,
    );
    streak = outcome.streakAfter;
    outcomes.push(outcome);
  }
  return outcomes;
}
