import { createDiagnosticMetadata, RNG_ALGORITHM_VERSION, canonicalSeedToNumber as seedToNumber } from '@/sdk';
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  NormalizedPerformance,
} from '@/sdk';
import { getDb } from '@/db';
import type { CompleteSessionInput, CompleteSessionResult, GameSessionRecord } from '@/db';

import { GAME_ID } from './types';
import type {
  ValueOrderingDifficultyParams,
  ValueOrderingRawResult,
  ValueOrderingStats,
} from './types';
import { versionToNumber } from './versions';
import { meanProgressOf, meanSpeedFactorOf } from './scoring';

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
  readonly params: ValueOrderingDifficultyParams;
  readonly finalTiles: number;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: ValueOrderingStats;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

export function buildValueOrderingRawResult(input: BuildRawResultInput): ValueOrderingRawResult {
  const generatorInfo = {
    rounds: input.params.rounds,
    budgetMs: input.params.budgetMs,
    tiles: input.params.tiles,
    minValue: input.params.minValue,
    maxValue: input.params.maxValue,
    expressionTiles: input.params.expressionTiles,
    exprOperandMin: input.params.exprOperandMin,
    exprOperandMax: input.params.exprOperandMax,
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
    roundsTotal: input.params.rounds,
    roundsPlayed: input.stats.roundsPlayed,
    roundsHit: input.stats.roundsHit,
    meanSpeedFactor: meanSpeedFactorOf(input.stats.totalSpeedFactor, input.stats.roundsPlayed),
    avgProgress: meanProgressOf(input.stats.totalProgress, input.stats.roundsPlayed),
    finalTiles: input.finalTiles,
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
  readonly rawResult: ValueOrderingRawResult;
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

export async function persistValueOrderingSession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(
      `[math-value-ordering] failed to persist completed session ${record.id}`,
      error,
    );
    return { ok: false, error };
  }
}
