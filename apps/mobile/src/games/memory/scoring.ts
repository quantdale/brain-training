/**
 * Scoring + normalization for the Memory game.
 *
 * Raw scoring is game-owned; `normalizeMemoryResult` converts it to the SDK's
 * canonical `NormalizedPerformance` (scale 0..1) before any shared rating/XP
 * logic runs.
 *
 * Normalization rule (documented, deterministic):
 *
 *   accuracy       = roundsPassed / roundsPlayed            (0..1)
 *   maxReachable   = min(gridSize, initialSequenceLength + max(0, totalRounds - 1))
 *   lengthProgress = (longestSequence - initialSequenceLength)
 *                    / max(1, maxReachable - initialSequenceLength)  (clamped 0..1)
 *   value          = accuracy * (0.5 + 0.5 * lengthProgress)
 *
 * The blend is multiplicative: accuracy is the base, and escalation (how far
 * past the starting length the player got relative to the session's reachable
 * maximum length) contributes up to half the value. A perfect escalated run on
 * any difficulty (Easy/Normal/Hard/Expert) reaches 1.0. Difficulty itself is
 * deliberately NOT folded into the value — it is recorded on the raw result /
 * diagnostic metadata so the Phase-2 rating pipeline can weight it.
 */
import { canonicalClamp01 as clamp01 } from '@/sdk';
import type { NormalizeContext, NormalizedPerformance, PerformanceNormalizer } from '@/sdk';

import { GAME_ID } from './types';
import type { MemoryDifficultyParams, MemoryRawResult } from './types';

/** Points for a passed round: 100 base + 25 per extra tile past the start. */
export function roundScore(length: number, initialSequenceLength: number): number {
  return 100 + 25 * Math.max(0, length - initialSequenceLength);
}

/** Score of a hypothetically perfect session (all rounds passed, escalated). */
export function perfectSessionScore(params: MemoryDifficultyParams): number {
  let total = 0;
  for (let round = 0; round < params.rounds; round += 1) {
    const length = Math.min(params.initialSequenceLength + round, params.gridSize);
    total += roundScore(length, params.initialSequenceLength);
  }
  return total;
}

/** Share of rounds passed; 0 when nothing was played (division guard). */
export function accuracyOf(roundsPassed: number, roundsPlayed: number): number {
  return roundsPlayed > 0 ? roundsPassed / roundsPlayed : 0;
}

/** Clamp to [0, 1]; non-finite DATA collapses to 0 (057 — matches the
 * rating pipeline's safe failure mode). Programmer-error validation
 * (bad params, unknown modes) still throws RangeError at its own site. */
// Re-exported from the shared SDK (single source: canonicalClamp01).
export { clamp01 };

/** Largest sequence length reachable within a session's round count and grid size. */
export function maxReachableSequenceLength(
  initialSequenceLength: number,
  totalRounds: number,
  gridSize: number,
  maxSequenceLength?: number,
): number {
  const rounds = Math.max(1, Math.floor(totalRounds));
  const cap = maxSequenceLength !== undefined ? Math.min(gridSize, maxSequenceLength) : gridSize;
  return Math.min(cap, initialSequenceLength + (rounds - 1));
}

/** Escalation progress relative to the session's reachable maximum length, clamped to [0, 1]. */
export function lengthProgress(
  longestSequence: number,
  initialSequenceLength: number,
  maxReachableLength: number,
): number {
  const span = maxReachableLength - initialSequenceLength;
  if (span <= 0) {
    return longestSequence >= maxReachableLength ? 1 : 0;
  }
  return clamp01((longestSequence - initialSequenceLength) / Math.max(1, span));
}

/** Raw → normalized (see module docs for the formula). */
export function normalizeMemoryResult(
  raw: MemoryRawResult,
  _context: NormalizeContext,
): NormalizedPerformance {
  const accuracy = accuracyOf(raw.roundsPassed, raw.roundsPlayed);
  const maxReachable = maxReachableSequenceLength(
    raw.initialSequenceLength,
    raw.totalRounds,
    raw.gridSize,
    raw.difficulty === 'adaptive' ? 8 : undefined,
  );
  const progress = lengthProgress(
    raw.longestSequence,
    raw.initialSequenceLength,
    maxReachable,
  );
  const value = clamp01(accuracy * (0.5 + 0.5 * progress));
  return { value, scale: '0..1', raw: { ...raw } };
}

/** SDK-conformant normalizer instance for the Memory game. */
export const memoryPerformanceNormalizer: PerformanceNormalizer<MemoryRawResult> = {
  gameId: GAME_ID,
  normalize: normalizeMemoryResult,
};
