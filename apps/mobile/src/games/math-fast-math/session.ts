import { createDiagnosticMetadata, RNG_ALGORITHM_VERSION, canonicalSeedToNumber as seedToNumber } from '@/sdk';
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  NormalizedPerformance,
} from '@/sdk';
import { getDb } from '@/db';
import type { CompleteSessionInput, CompleteSessionResult, GameSessionRecord } from '@/db';

import { operatorMaskOf } from './difficulty';
import { accuracyOf } from './scoring';
import { GAME_ID } from './types';
import type { MathDifficultyParams, MathRawResult, MathStats } from './types';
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
  readonly params: MathDifficultyParams;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: MathStats;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

export function buildMathRawResult(input: BuildRawResultInput): MathRawResult {
  const avgCorrectMs =
    input.stats.problemsCorrect > 0
      ? input.stats.totalCorrectMs / input.stats.problemsCorrect
      : null;
  const meanSpeedFactor =
    input.stats.problemsCorrect > 0
      ? input.stats.totalSpeedFactor / input.stats.problemsCorrect
      : null;
  const generatorInfo = {
    rounds: input.params.rounds,
    timeBudgetMs: input.params.timeBudgetMs ?? 0,
    operatorMask: operatorMaskOf(input.params),
    maxLeft_add: input.params.ranges['+'].maxLeft,
    maxRight_add: input.params.ranges['+'].maxRight,
    maxLeft_sub: input.params.ranges['−'].maxLeft,
    maxRight_sub: input.params.ranges['−'].maxRight,
    maxLeft_mul: input.params.ranges['×'].maxLeft,
    maxRight_mul: input.params.ranges['×'].maxRight,
    maxLeft_div: input.params.ranges['÷'].maxLeft,
    maxRight_div: input.params.ranges['÷'].maxRight,
    twoStepChance: input.params.twoStepChance ?? 0,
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
    totalProblems: input.params.rounds,
    problemsPlayed: input.stats.problemsPlayed,
    problemsCorrect: input.stats.problemsCorrect,
    accuracy: accuracyOf(input.stats.problemsCorrect, input.stats.problemsPlayed),
    bestStreak: input.stats.bestStreak,
    fastestMs: input.stats.fastestMs,
    avgCorrectMs,
    meanSpeedFactor,
    timeBudgetMs: input.params.timeBudgetMs ?? 0,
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
  readonly rawResult: MathRawResult;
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

export async function persistMathSession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(`[math-fast-math] failed to persist completed session ${record.id}`, error);
    return { ok: false, error };
  }
}
