import { createDiagnosticMetadata, RNG_ALGORITHM_VERSION, canonicalSeedToNumber as seedToNumber } from '@/sdk';
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  NormalizedPerformance,
} from '@/sdk';
import { getDb } from '@/db';
import type { CompleteSessionInput, CompleteSessionResult, GameSessionRecord } from '@/db';

import { accuracyOf, discoveryAccuracyOf, speedScoreOf, switchAccuracyOf } from './scoring';
import { GAME_ID } from './types';
import type { FlexibilityDifficultyParams, FlexibilityRawResult, FlexibilityStats } from './types';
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
  readonly params: FlexibilityDifficultyParams;
  readonly finalSwitchEvery: number;
  readonly challengeRating: number;
  readonly seed: string;
  readonly stats: FlexibilityStats;
  readonly forced: boolean;
  readonly startedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

export function buildFlexibilityRawResult(input: BuildRawResultInput): FlexibilityRawResult {
  const generatorInfo = {
    numShapes: input.params.numShapes,
    numColors: input.params.numColors,
    rounds: input.params.rounds,
    switchEvery: input.params.switchEvery,
    discoveryRate: input.params.discoveryRate,
    noticeMs: input.params.noticeMs,
    speedTargetMs: input.params.speedTargetMs,
    finalSwitchEvery: input.finalSwitchEvery,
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
    correctPicks: input.stats.correctPicks,
    mistakes: input.stats.mistakes,
    accuracy: accuracyOf(input.stats.correctPicks, input.stats.roundsPlayed),
    bestStreak: input.stats.bestStreak,
    totalResponseMs: input.stats.totalResponseMs,
    scoredPicks: input.stats.scoredPicks,
    speedScore: speedScoreOf(
      input.stats.totalResponseMs,
      input.stats.scoredPicks,
      input.params.speedTargetMs,
    ),
    postSwitchPlayed: input.stats.postSwitchPlayed,
    postSwitchCorrect: input.stats.postSwitchCorrect,
    switchAccuracy: switchAccuracyOf(input.stats.postSwitchCorrect, input.stats.postSwitchPlayed),
    discoveryPlayed: input.stats.discoveryPlayed,
    discoveryCorrect: input.stats.discoveryCorrect,
    discoveryAccuracy: discoveryAccuracyOf(input.stats.discoveryCorrect, input.stats.discoveryPlayed),
    perseverativeErrors: input.stats.perseverativeErrors,
    numShapes: input.params.numShapes,
    numColors: input.params.numColors,
    discoveryRate: input.params.discoveryRate,
    switchEvery: input.finalSwitchEvery,
    noticeMs: input.params.noticeMs,
    speedTargetMs: input.params.speedTargetMs,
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
  readonly rawResult: FlexibilityRawResult;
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

export async function persistFlexibilitySession(
  record: GameSessionRecord,
  persister: SessionPersistence = dbSessionPersister,
): Promise<PersistOutcome> {
  try {
    const result = await persister.completeSession({ session: record });
    return { ok: true, result };
  } catch (error) {
    console.error(`[flexibility-card-sort] failed to persist completed session ${record.id}`, error);
    return { ok: false, error };
  }
}
