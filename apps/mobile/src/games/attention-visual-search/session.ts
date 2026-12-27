import { RNG_ALGORITHM_VERSION, createDiagnosticMetadata, canonicalSeedToNumber as seedToNumber } from '@/sdk';
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  NormalizedPerformance,
} from '@/sdk';
import { getDb } from '@/db';
import type { CompleteSessionInput, CompleteSessionResult, GameSessionRecord } from '@/db';

import { DISTRACTOR_PENALTY_MS } from './difficulty';
import { accuracyOf, avgResponseMsOf, avgSpeedRatio } from './scoring';
import { GAME_ID } from './types';
import type {
  VisualSearchDifficultyParams,
  VisualSearchRawResult,
  VisualSearchStats,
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
  readonly params: VisualSearchDifficultyParams;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: VisualSearchStats;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

export function buildVisualSearchRawResult(input: BuildRawResultInput): VisualSearchRawResult {
  const generatorInfo = {
    initialGridSize: input.params.initialGridSize,
    maxGridSize: input.params.maxGridSize,
    initialWindowMs: input.params.initialWindowMs,
    minWindowMs: input.params.minWindowMs,
    windowStepMs: input.params.windowStepMs,
    sessionDurationMs: input.params.sessionDurationMs,
    rounds: input.params.rounds,
    distractorPenaltyMs: DISTRACTOR_PENALTY_MS,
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
    roundsPassed: input.stats.roundsPassed,
    accuracy: accuracyOf(input.stats.roundsPassed, input.stats.roundsPlayed),
    bestStreak: input.stats.bestStreak,
    avgResponseMs: avgResponseMsOf(input.stats.sumResponseMs, input.stats.roundsPassed),
    fastestResponseMs: input.stats.fastestResponseMs,
    avgSpeedRatio: avgSpeedRatio(input.stats.sumResponseRatio, input.stats.roundsPassed),
    initialGridSize: input.params.initialGridSize,
    maxGridSize: input.params.maxGridSize,
    initialWindowMs: input.params.initialWindowMs,
    minWindowMs: input.params.minWindowMs,
    sessionDurationMs: input.params.sessionDurationMs,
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
  readonly rawResult: VisualSearchRawResult;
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

export async function persistVisualSearchSession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(
      `[attention-visual-search] failed to persist completed session ${record.id}`,
      error,
    );
    return { ok: false, error };
  }
}
