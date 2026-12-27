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
  NumberLineDifficultyParams,
  NumberLineRawResult,
  NumberLineStats,
} from './types';
import { versionToNumber } from './versions';
import { meanClosenessOf } from './scoring';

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
  readonly params: NumberLineDifficultyParams;
  readonly finalTolerancePct: number;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: NumberLineStats;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

export function buildNumberLineRawResult(input: BuildRawResultInput): NumberLineRawResult {
  const generatorInfo: Record<string, string | number | boolean> = {
    rounds: input.params.rounds,
    budgetMs: input.params.budgetMs,
    lineMin: input.params.lineMin,
    lineMax: input.params.lineMax,
    tolerancePct: input.params.tolerancePct,
    rngAlgorithm: RNG_ALGORITHM_VERSION,
  };
  if (versionToNumber(input.gameVersion) >= versionToNumber('2.0.0')) {
    generatorInfo.taskMode = 'numeric-target-hidden-position-v2';
  }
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

  const errorSamples = input.stats.roundsPlayed - input.stats.timeouts;
  return {
    score: input.stats.score,
    roundsTotal: input.params.rounds,
    roundsPlayed: input.stats.roundsPlayed,
    roundsHit: input.stats.roundsHit,
    meanCloseness: meanClosenessOf(input.stats.totalCloseness, input.stats.roundsPlayed),
    avgAbsoluteError:
      errorSamples > 0
        ? input.stats.totalAbsoluteError / errorSamples
        : null,
    finalTolerancePct: input.finalTolerancePct,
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
  readonly rawResult: NumberLineRawResult;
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

export async function persistNumberLineSession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(
      `[math-number-line-estimation] failed to persist completed session ${record.id}`,
      error,
    );
    return { ok: false, error };
  }
}
