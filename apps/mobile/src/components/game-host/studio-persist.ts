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
  resolveDifficulty,
  type DifficultyLevel,
} from '@/sdk';
import { getDb, type CompleteSessionInput, type CompleteSessionResult, type GameSessionRecord } from '@/db';
import { computeXp } from '@/rating/pipeline';
import { packVersion } from '@/sdk/version-pack';

export interface StudioSessionCommitInput {
  readonly sessionId: string;
  readonly gameId: string;
  readonly gameVersion?: string;
  readonly generatorVersion?: string | null;
  readonly scoringVersion?: string;
  readonly difficulty: DifficultyLevel;
  /**
   * Optional live adaptive/session challenge estimate in `[0, 1]`.
   * When omitted, falls back to `challengeRatingForDifficulty(difficulty)`.
   */
  readonly challengeRating?: number;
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

/** Injectable completion boundary shared with the existing catalog test seams. */
export interface StudioSessionPersistence {
  completeSession(input: CompleteSessionInput): Promise<CompleteSessionResult>;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function challengeRatingForDifficulty(level: DifficultyLevel): number {
  // The rating pipeline consumes the SDK's 0..1 challenge estimate, not an
  // Elo-style score. Keep all new-game callers on the canonical mapping.
  return resolveDifficulty(level).challengeRating;
}

export async function persistStudioGameSession(
  input: StudioSessionCommitInput,
  persister?: StudioSessionPersistence,
): Promise<StudioSessionCommitOutcome> {
  const normalized = clamp01(input.normalizedResult);
  const optimisticXp = computeXp(normalized, input.difficulty);
  // Refuse unit mistakes before any progress write. Valid adaptive estimates
  // remain unchanged; clamping an incompatible value would silently award
  // maximum-challenge ratings again. When omitted, fall back to the canonical
  // difficulty mapping for backward compatibility.
  if (
    input.challengeRating !== undefined &&
    (!Number.isFinite(input.challengeRating) ||
      input.challengeRating < 0 ||
      input.challengeRating > 1)
  ) {
    return {
      ok: false,
      xp: optimisticXp,
      coins: 0,
      error: 'challengeRating must be a finite SDK estimate between 0 and 1',
    };
  }
  try {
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
      gameVersion: packVersion(gameVersion),
      generatorVersion: packVersion(generatorVersion),
      scoringVersion: packVersion(scoringVersion),
      seed: canonicalSeedToNumber(input.seed),
      difficulty: {
        level: input.difficulty,
        challengeRating: input.challengeRating ?? challengeRatingForDifficulty(input.difficulty),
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

    const result = await (persister ?? getDb().sessions).completeSession({ session: record });
    const authoritativeXp = result.completionOutcome?.xp ?? result.session.xp ?? optimisticXp;
    const coins = result.completionOutcome?.currency ?? 0;
    return {
      ok: true,
      xp: authoritativeXp,
      coins,
      result,
    };
  } catch (error) {
    console.error(`[${input.gameId}] failed to persist completed session ${input.sessionId}`, error);
    return {
      ok: false,
      xp: optimisticXp,
      coins: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
