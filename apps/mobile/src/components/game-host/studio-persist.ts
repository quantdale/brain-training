/**
 * Shared persistence + XP/rating helper for studio games built on `<GameHost>`.
 *
 * Keeps session record creation, canonical seed hashing, normalized scoring,
 * and atomic `getDb().sessions.completeSession(...)` persistence uniform across
 * newly added games while preserving all native & web SQLite invariants.
 */
import {
  RNG_ALGORITHM_VERSION,
  canonicalSeedToNumber,
  createDiagnosticMetadata,
  type DifficultyLevel,
} from '@/sdk';
import { getDb, type CompleteSessionResult, type GameSessionRecord } from '@/db';
import { computeXp } from '@/rating/pipeline';

export interface StudioSessionCommitInput {
  readonly sessionId: string;
  readonly gameId: string;
  readonly gameVersion?: string;
  readonly generatorVersion?: string | null;
  readonly scoringVersion?: string;
  readonly difficulty: DifficultyLevel;
  readonly challengeRating: number;
  readonly difficultyParams: Record<string, number | string | boolean>;
  readonly seed: string;
  readonly normalizedResult: number;
  readonly rawMetrics: Record<string, unknown>;
  readonly startedAtMs: number;
  readonly completedAtMs: number;
  readonly activeDurationMs: number;
  readonly pausedDurationMs: number;
}

export interface StudioSessionCommitOutcome {
  readonly ok: boolean;
  readonly xp: number;
  readonly coins: number;
  readonly result?: CompleteSessionResult;
  readonly error?: string;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function challengeRatingForDifficulty(level: DifficultyLevel): number {
  switch (level) {
    case 'easy':
      return 350;
    case 'normal':
      return 550;
    case 'hard':
      return 750;
    case 'expert':
      return 920;
    case 'adaptive':
    default:
      return 620;
  }
}

export async function persistStudioGameSession(
  input: StudioSessionCommitInput,
): Promise<StudioSessionCommitOutcome> {
  const normalized = clamp01(input.normalizedResult);
  const optimisticXp = computeXp(normalized, input.difficulty);
  const gameVersion = input.gameVersion ?? '1.0.0';
  const generatorVersion = input.generatorVersion === undefined ? '1.0.0' : input.generatorVersion;
  const scoringVersion = input.scoringVersion ?? '1.0.0';

  const diagnosticMetadata = createDiagnosticMetadata({
    gameId: input.gameId,
    gameVersion,
    generatorVersion,
    seed: input.seed,
    difficulty: input.difficulty,
    startedAtMs: input.startedAtMs,
    activeDurationMs: input.activeDurationMs,
    pausedDurationMs: input.pausedDurationMs,
    generatorInfo: {
      ...input.difficultyParams,
      rngAlgorithm: RNG_ALGORITHM_VERSION,
    },
  });

  const record: GameSessionRecord = {
    id: input.sessionId,
    gameId: input.gameId,
    gameVersion: 1,
    generatorVersion: generatorVersion ? 1 : 0,
    scoringVersion: 1,
    seed: canonicalSeedToNumber(input.seed),
    difficulty: {
      level: input.difficulty,
      challengeRating: input.challengeRating,
      parameters: { ...input.difficultyParams },
    },
    rawResult: {
      ...input.rawMetrics,
      difficulty: input.difficulty,
      seed: input.seed,
      gameVersion,
      generatorVersion,
      scoringVersion,
      diagnosticMetadata,
    },
    normalizedResult: normalized,
    xp: optimisticXp,
    startedAt: Math.min(input.startedAtMs, input.completedAtMs),
    completedAt: input.completedAtMs,
    durationMs: Math.max(0, Math.round(input.activeDurationMs)),
  };

  try {
    const result = await getDb().sessions.completeSession({ session: record });
    const authoritativeXp = result.completionOutcome?.xp ?? result.session.xp ?? optimisticXp;
    const coins = result.completionOutcome?.currencyDelta ?? 0;
    return {
      ok: true,
      xp: authoritativeXp,
      coins,
      result,
    };
  } catch (error) {
    console.error(`[${input.gameId}] failed to persist session ${input.sessionId}`, error);
    return {
      ok: false,
      xp: optimisticXp,
      coins: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
