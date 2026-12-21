/**
 * Session result building + persistence for the Color Stroop game.
 *
 * A completed session flows through the SDK scoring pipeline (raw → normalized
 * → XP hook) and is then persisted atomically via the db layer's
 * `completeSession`. Persistence failures are logged and surfaced in the UI;
 * they never crash the game.
 */
import { createDiagnosticMetadata, RNG_ALGORITHM_VERSION, canonicalSeedToNumber as seedToNumber } from '@/sdk';
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  NormalizedPerformance,
} from '@/sdk';
import { getDb } from '@/db';
import type { CompleteSessionInput, CompleteSessionResult, GameSessionRecord } from '@/db';

import { accuracyOf, stroopInterferenceMs } from './scoring';
import { GAME_ID } from './types';
import type {
  ColorStroopDifficultyParams,
  ColorStroopRawResult,
  ColorStroopStats,
} from './types';
import { versionToNumber } from './versions';

/** Persistence seam so tests can substitute the db layer. */
export interface SessionPersistence {
  completeSession(input: CompleteSessionInput): Promise<CompleteSessionResult>;
}

/** Default persister backed by the app database. */
export const dbSessionPersister: SessionPersistence = {
  completeSession: (input) => getDb().sessions.completeSession(input),
};

export interface BuildRawResultInput {
  readonly gameVersion: string;
  readonly generatorVersion: string | null;
  readonly scoringVersion: string;
  readonly difficulty: DifficultyLevel;
  readonly params: ColorStroopDifficultyParams;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: ColorStroopStats;
  /** Number of rule-flip trials in the generated sequence (normalization denominator). */
  readonly totalFlips: number;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

/**
 * Build the persisted raw result with full reproducibility envelope.
 */
export function buildColorStroopRawResult(input: BuildRawResultInput): ColorStroopRawResult {
  const generatorInfo = {
    trials: input.params.trials,
    incongruentRatio: input.params.incongruentRatio,
    timeBudgetMs: input.params.timeBudgetMs,
    flipFrequency: input.params.flipFrequency,
    stimulusMs: input.params.stimulusMs,
    rngAlgorithm: RNG_ALGORITHM_VERSION,
  };
  const diagnosticMetadata: DiagnosticMetadata = createDiagnosticMetadata({
    gameId: GAME_ID,
    gameVersion: input.gameVersion,
    generatorVersion: input.generatorVersion,
    seed: input.seed,
    difficulty: input.difficulty,
    startedAtMs: input.startedAtMs,
    activeDurationMs: input.activeDurationMs,
    pausedDurationMs: input.pausedDurationMs,
    generatorInfo,
  });

  const avgResponseTimeMs =
    input.stats.correctResponseSamples > 0
      ? input.stats.totalResponseTimeMs / input.stats.correctResponseSamples
      : null;
  const meanTrialSpeedBonus =
    input.stats.correctResponseSamples > 0
      ? input.stats.totalTrialSpeedBonus / input.stats.correctResponseSamples
      : null;
  const interferenceMs = stroopInterferenceMs(
    input.stats.congruentTotalResponseMs,
    input.stats.congruentResponseSamples,
    input.stats.incongruentTotalResponseMs,
    input.stats.incongruentResponseSamples,
  );

  return {
    score: input.stats.score,
    totalTrials: input.params.trials,
    trialsPlayed: input.stats.trialsPlayed,
    correctTrials: input.stats.correctTrials,
    accuracy: accuracyOf(input.stats.correctTrials, input.stats.trialsPlayed),
    bestStreak: input.stats.bestStreak,
    postFlipCorrect: input.stats.postFlipCorrect,
    totalFlips: input.totalFlips,
    correctResponseSamples: input.stats.correctResponseSamples,
    avgResponseTimeMs,
    // The internal stats sentinel is `Infinity`; persist a real `null` so the
    // stored JSON and analytics never treat "no sample" as a 0 ms best
    // (frontier audit `null-absent-performance-metrics`).
    fastestResponseMs: Number.isFinite(input.stats.fastestResponseMs)
      ? input.stats.fastestResponseMs
      : null,
    meanTrialSpeedBonus,
    stroopInterferenceMs: interferenceMs,
    challengeRating: input.challengeRating,
    difficulty: input.difficulty,
    seed: input.seed,
    gameVersion: input.gameVersion,
    generatorVersion: input.generatorVersion,
    scoringVersion: input.scoringVersion,
    forced: input.forced,
    generatorInfo,
    diagnosticMetadata,
  };
}

/**
 * Deterministic mapping of a canonical seed string to the db's integer seed column.
 */
// Re-exported from the shared SDK (single source: canonicalSeedToNumber).
export { seedToNumber };

export interface BuildSessionRecordInput {
  readonly sessionId: string;
  readonly rawResult: ColorStroopRawResult;
  readonly difficulty: DifficultyProfile;
  readonly normalized: NormalizedPerformance;
  readonly xp: number;
  readonly startedAtMs: number;
  readonly completedAtMs: number;
  readonly activeDurationMs: number;
}

/** Map the session outcome onto the persistence layer's record shape. */
export function buildSessionRecord(input: BuildSessionRecordInput): GameSessionRecord {
  const raw = input.rawResult;
  return {
    id: input.sessionId,
    gameId: GAME_ID,
    gameVersion: versionToNumber(raw.gameVersion),
    generatorVersion: versionToNumber(raw.generatorVersion),
    scoringVersion: versionToNumber(raw.scoringVersion),
    seed: seedToNumber(raw.seed),
    difficulty: {
      level: input.difficulty.level,
      challengeRating: input.difficulty.challengeRating,
      parameters: { ...input.difficulty.parameters },
    },
    rawResult: raw,
    normalizedResult: input.normalized.value,
    xp: input.xp,
    startedAt: input.startedAtMs,
    completedAt: input.completedAtMs,
    durationMs: input.activeDurationMs,
  };
}

export type PersistOutcome =
  | { ok: true; result: CompleteSessionResult }
  | { ok: false; error: unknown };

/**
 * Persist a completed session through `completeSession`.
 * A failure is logged and reported; it must never crash the game.
 */
export async function persistColorStroopSession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(`[flexibility-color-stroop] failed to persist completed session ${record.id}`, error);
    return { ok: false, error };
  }
}