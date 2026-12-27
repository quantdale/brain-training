import { createDiagnosticMetadata, RNG_ALGORITHM_VERSION, canonicalSeedToNumber as seedToNumber } from '@/sdk';
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  NormalizedPerformance,
} from '@/sdk';
import { getDb } from '@/db';
import type { CompleteSessionInput, CompleteSessionResult, GameSessionRecord } from '@/db';

import { bestOf, clearRatioOf, meanOf, meanSpeedOf } from './scoring';
import { GAME_ID } from './types';
import type { OrderSweepDifficultyParams, OrderSweepRawResult, OrderSweepStats } from './types';
import { versionToNumber } from './versions';

export interface SessionPersistence {
  completeSession(input: CompleteSessionInput): Promise<CompleteSessionResult>;
}

export const dbSessionPersister: SessionPersistence = {
  completeSession: (input) => getDb().sessions.completeSession(input),
};

export interface BuildRawResultInput {
  readonly gameVersion: string;
  readonly generatorVersion: string | null;
  readonly scoringVersion: string;
  readonly difficulty: DifficultyLevel;
  readonly params: OrderSweepDifficultyParams;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: OrderSweepStats;
  readonly finalWindowMs: number;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

export function buildOrderSweepRawResult(input: BuildRawResultInput): OrderSweepRawResult {
  const dealtTokens = input.stats.tokensCleared + input.stats.tokensExpired;
  const totalTokens = Math.max(input.params.count * input.params.rounds, dealtTokens);
  const generatorInfo = {
    rounds: input.params.rounds,
    count: input.params.count,
    columns: input.params.columns,
    maxValue: input.params.maxValue,
    initialWindowMs: input.params.initialWindowMs,
    minWindowMs: input.params.minWindowMs,
    windowStepMs: input.params.windowStepMs,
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

  return {
    score: input.stats.score,
    totalTokens,
    tokensCleared: input.stats.tokensCleared,
    tokensExpired: input.stats.tokensExpired,
    wrongTaps: input.stats.wrongTaps,
    clearRatio: clearRatioOf(input.stats.tokensCleared, totalTokens),
    gaps: [...input.stats.gaps],
    meanGapMs: meanOf(input.stats.gaps),
    bestGapMs: bestOf(input.stats.gaps),
    meanSpeed: meanSpeedOf(input.stats.speedFactors),
    bestStreak: input.stats.bestStreak,
    perfectRounds: input.stats.perfectRounds,
    roundsPlayed: input.stats.roundsPlayed,
    roundsCleared: input.stats.roundsCleared,
    finalWindowMs: input.finalWindowMs,
    initialWindowMs: input.params.initialWindowMs,
    count: input.params.count,
    columns: input.params.columns,
    maxValue: input.params.maxValue,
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

export { seedToNumber };

export interface BuildSessionRecordInput {
  readonly sessionId: string;
  readonly rawResult: OrderSweepRawResult;
  readonly difficulty: DifficultyProfile;
  readonly normalized: NormalizedPerformance;
  readonly xp: number;
  readonly startedAtMs: number;
  readonly completedAtMs: number;
  readonly activeDurationMs: number;
}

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

export async function persistOrderSweepSession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(`[speed-order-sweep] failed to persist completed session ${record.id}`, error);
    return { ok: false, error };
  }
}
