import { createDiagnosticMetadata, RNG_ALGORITHM_VERSION, canonicalSeedToNumber as seedToNumber } from '@/sdk';
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  NormalizedPerformance,
} from '@/sdk';
import { getDb } from '@/db';
import type { CompleteSessionInput, CompleteSessionResult, GameSessionRecord } from '@/db';

import { accuracyOf } from './scoring';
import { GAME_ID } from './types';
import type {
  CodeCrackerDifficultyParams,
  CodeCrackerRawResult,
  CodeCrackerStats,
  GuessEntry,
} from './types';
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
  readonly params: CodeCrackerDifficultyParams;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: CodeCrackerStats;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
  readonly guessHistory: readonly (readonly GuessEntry[])[];
}

export function buildCodeCrackerRawResult(input: BuildRawResultInput): CodeCrackerRawResult {
  const initialCodeLength = input.params.initialCodeLength ?? input.params.codeLength;
  const generatorInfo = {
    codeLength: initialCodeLength,
    finalCodeLength: input.params.codeLength,
    colorCount: input.params.colorCount,
    guessBudget: input.params.guessBudget,
    rounds: input.params.rounds,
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
    totalRounds: input.params.rounds,
    roundsPlayed: input.stats.roundsPlayed,
    roundsSolved: input.stats.roundsSolved,
    accuracy: accuracyOf(input.stats.roundsSolved, input.stats.roundsPlayed),
    totalGuessesUsed: input.stats.totalGuessesUsed,
    totalGuessesBudget: input.stats.totalGuessesBudget,
    bestStreak: input.stats.bestStreak,
    bestSolveGuesses: Number.isFinite(input.stats.bestSolveGuesses)
      ? input.stats.bestSolveGuesses
      : null,
    codeLength: initialCodeLength,
    colorCount: input.params.colorCount,
    guessBudget: input.params.guessBudget,
    challengeRating: input.challengeRating,
    difficulty: input.difficulty,
    seed: input.seed,
    gameVersion: input.gameVersion,
    generatorVersion: input.generatorVersion,
    scoringVersion: input.scoringVersion,
    forced: input.forced,
    guessHistory: input.guessHistory,
    generatorInfo,
    diagnosticMetadata,
  };
}

export { seedToNumber };

export interface BuildSessionRecordInput {
  readonly sessionId: string;
  readonly rawResult: CodeCrackerRawResult;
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

export async function persistCodeCrackerSession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(`[logic-code-cracker] failed to persist completed session ${record.id}`, error);
    return { ok: false, error };
  }
}
