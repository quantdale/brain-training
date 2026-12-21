/**
 * Shared adaptive staircase & cross-session warm-start helper.
 *
 * Pure, deterministic psychophysical staircases (Levitt 1971):
 * - `'2-up-1-down'` (~70.7% target accuracy) — ideal for short 5–8 round games.
 * - `'3-up-1-down'` (~79.4% target accuracy) — ideal for longer 16–30 trial games.
 *
 * Supports both continuous levels clamped to `[minLevel, maxLevel]` (default `[0, 1]`)
 * and discrete integer tier indices `[0, maxTier]`.
 *
 * Kept free of `@/db` imports so `@/sdk` stays strictly acyclic; `readLastChallengeRating`
 * accepts any compatible database/repository/adapter handle structurally.
 */
import { canonicalClamp01 } from './numeric';
import { ADAPTIVE_BASELINE } from './types/difficulty';

export type StaircaseRule = '2-up-1-down' | '3-up-1-down';

export interface StaircaseConfig {
  /**
   * Psychophysical staircase rule:
   * - `'2-up-1-down'` (~70.7% target, best for 5–8 round games)
   * - `'3-up-1-down'` (~79.4% target, best for 16–30 trial games)
   * Defaults to `'2-up-1-down'`.
   */
  readonly rule?: StaircaseRule;
  /** Inclusive lower bound for `level`. Defaults to `0`. */
  readonly minLevel?: number;
  /** Inclusive upper bound for `level`. Defaults to `maxTier` if set, else `1`. */
  readonly maxLevel?: number;
  /**
   * Convenience setting for discrete integer tier indices `[0, maxTier]`.
   * When set to a finite non-negative number, implies `minLevel = 0`,
   * `maxLevel = Math.floor(maxTier)`, `stepUp = 1`, `stepDown = 1`, and
   * `discrete = true` unless explicitly overridden.
   */
  readonly maxTier?: number;
  /** Increment applied after `upThreshold` consecutive passes. */
  readonly stepUp?: number;
  /** Decrement applied after a failure. Defaults to `stepUp`. */
  readonly stepDown?: number;
  /** Round levels to integers (discrete tier indices). */
  readonly discrete?: boolean;
}

export interface ResolvedStaircaseConfig {
  readonly rule: StaircaseRule;
  readonly upThreshold: 2 | 3;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly stepUp: number;
  readonly stepDown: number;
  readonly discrete: boolean;
}

export interface StaircaseState {
  /** Current adaptive level, always clamped to `[config.minLevel, config.maxLevel]`. */
  readonly level: number;
  /** Consecutive passing rounds/trials since the last step change or miss. */
  readonly consecutivePasses: number;
  /** Consecutive failing rounds/trials since the last pass. */
  readonly consecutiveFailures: number;
  /** Total rounds/trials stepped so far. */
  readonly trials: number;
  /** Number of direction reversals (up→down or down→up) observed. */
  readonly reversals: number;
  /** Direction of the most recent actual level movement, or `null` if unchanged. */
  readonly lastDirection: 'up' | 'down' | null;
  /** Normalized, immutable staircase configuration. */
  readonly config: ResolvedStaircaseConfig;
}

const PRECISION_SCALE = 1_000_000;

function normalizeLevelValue(
  value: number,
  minLevel: number,
  maxLevel: number,
  discrete: boolean,
): number {
  const fallback = (minLevel + maxLevel) / 2;
  const finite = Number.isFinite(value) ? value : fallback;
  const clamped = Math.min(maxLevel, Math.max(minLevel, finite));
  if (discrete) {
    return Math.min(maxLevel, Math.max(minLevel, Math.round(clamped)));
  }
  return Math.round(clamped * PRECISION_SCALE) / PRECISION_SCALE;
}

function resolveStaircaseConfig(config: StaircaseConfig = {}): ResolvedStaircaseConfig {
  const rule: StaircaseRule = config.rule === '3-up-1-down' ? '3-up-1-down' : '2-up-1-down';
  const upThreshold: 2 | 3 = rule === '3-up-1-down' ? 3 : 2;

  const hasMaxTier = typeof config.maxTier === 'number' && Number.isFinite(config.maxTier) && config.maxTier >= 0;
  const discrete = config.discrete ?? hasMaxTier;

  const rawMin =
    typeof config.minLevel === 'number' && Number.isFinite(config.minLevel)
      ? config.minLevel
      : 0;
  const rawMax =
    typeof config.maxLevel === 'number' && Number.isFinite(config.maxLevel)
      ? config.maxLevel
      : hasMaxTier
        ? Math.floor(config.maxTier!)
        : 1;

  const low = Math.min(rawMin, rawMax);
  const high = Math.max(rawMin, rawMax);
  const minLevel = discrete ? Math.round(low) : low;
  const maxLevel = discrete ? Math.round(high) : high;

  const defaultStep = discrete ? 1 : 0.1;
  const rawStepUp =
    typeof config.stepUp === 'number' && Number.isFinite(config.stepUp) && config.stepUp > 0
      ? config.stepUp
      : defaultStep;
  const rawStepDown =
    typeof config.stepDown === 'number' && Number.isFinite(config.stepDown) && config.stepDown > 0
      ? config.stepDown
      : rawStepUp;

  const stepUp = discrete ? Math.max(1, Math.round(rawStepUp)) : rawStepUp;
  const stepDown = discrete ? Math.max(1, Math.round(rawStepDown)) : rawStepDown;

  return {
    rule,
    upThreshold,
    minLevel,
    maxLevel,
    stepUp,
    stepDown,
    discrete,
  };
}

/**
 * Create a pure, deterministic initial staircase state clamped to the configured bounds.
 */
export function createStaircaseState(
  initialLevel: number,
  config: StaircaseConfig = {},
): StaircaseState {
  const resolved = resolveStaircaseConfig(config);
  const level = normalizeLevelValue(
    initialLevel,
    resolved.minLevel,
    resolved.maxLevel,
    resolved.discrete,
  );
  return {
    level,
    consecutivePasses: 0,
    consecutiveFailures: 0,
    trials: 0,
    reversals: 0,
    lastDirection: null,
    config: resolved,
  };
}

/**
 * Advance a staircase state by one round/trial outcome (`passed`).
 *
 * - On `passed === true`: increments `consecutivePasses`; once it reaches
 *   `upThreshold` (2 for 2-up/1-down, 3 for 3-up/1-down), steps `level` up by
 *   `stepUp` (clamped to `maxLevel`) and resets `consecutivePasses` to 0.
 * - On `passed === false`: resets `consecutivePasses` to 0 and immediately
 *   steps `level` down by `stepDown` (clamped to `minLevel`).
 */
export function stepStaircase(state: StaircaseState, passed: boolean): StaircaseState {
  const { config } = state;
  const trials = state.trials + 1;

  if (passed) {
    const nextPasses = state.consecutivePasses + 1;
    if (nextPasses >= config.upThreshold) {
      const nextLevel = normalizeLevelValue(
        state.level + config.stepUp,
        config.minLevel,
        config.maxLevel,
        config.discrete,
      );
      const moved = nextLevel > state.level;
      const isReversal = moved && state.lastDirection === 'down';
      return {
        level: nextLevel,
        consecutivePasses: 0,
        consecutiveFailures: 0,
        trials,
        reversals: state.reversals + (isReversal ? 1 : 0),
        lastDirection: moved ? 'up' : state.lastDirection,
        config,
      };
    }

    return {
      level: state.level,
      consecutivePasses: nextPasses,
      consecutiveFailures: 0,
      trials,
      reversals: state.reversals,
      lastDirection: state.lastDirection,
      config,
    };
  }

  const nextLevel = normalizeLevelValue(
    state.level - config.stepDown,
    config.minLevel,
    config.maxLevel,
    config.discrete,
  );
  const moved = nextLevel < state.level;
  const isReversal = moved && state.lastDirection === 'up';
  return {
    level: nextLevel,
    consecutivePasses: 0,
    consecutiveFailures: state.consecutiveFailures + 1,
    trials,
    reversals: state.reversals + (isReversal ? 1 : 0),
    lastDirection: moved ? 'down' : state.lastDirection,
    config,
  };
}

/**
 * Normalize a settled staircase level across `[minLevel, maxLevel]` into a
 * canonical SDK `challengeRating` in `[0, 1]`.
 *
 * Non-finite inputs or degenerate bounds (`maxLevel <= minLevel`) safely fall
 * back to `ADAPTIVE_BASELINE.challengeRating` (`0.5`).
 */
export function computeAdaptiveChallengeRating(
  settledLevel: number,
  minLevel = 0,
  maxLevel = 1,
): number {
  if (
    !Number.isFinite(settledLevel) ||
    !Number.isFinite(minLevel) ||
    !Number.isFinite(maxLevel) ||
    maxLevel <= minLevel
  ) {
    return ADAPTIVE_BASELINE.challengeRating;
  }
  const normalized = (settledLevel - minLevel) / (maxLevel - minLevel);
  return canonicalClamp01(normalized);
}

/** Minimal structural session shape needed by `readLastChallengeRating`. */
interface SessionWithDifficulty {
  readonly difficulty?: unknown;
}

/** Structural reader matching `AppDatabase`, `SessionRepository`, or `SQLiteAdapter`. */
export type AdaptiveChallengeHistoryDb =
  | {
      readonly sessions?: {
        listByGame(gameId: string, limit?: number): Promise<readonly SessionWithDifficulty[]>;
      };
    }
  | {
      listByGame(gameId: string, limit?: number): Promise<readonly SessionWithDifficulty[]>;
    }
  | {
      get<T = Record<string, unknown>>(
        sql: string,
        params?: readonly unknown[],
      ): Promise<T | null | undefined>;
    }
  | null
  | undefined;

function extractValidChallengeRating(difficulty: unknown): number | null {
  let payload = difficulty;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return null;
    }
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const candidate = (payload as { challengeRating?: unknown }).challengeRating;
  if (typeof candidate !== 'number' || !Number.isFinite(candidate)) {
    return null;
  }
  if (candidate < 0 || candidate > 1) {
    return null;
  }
  return candidate;
}

const SELECT_LAST_CHALLENGE_SQL =
  'SELECT difficulty_json FROM game_sessions WHERE game_id = ? ORDER BY completed_at DESC, id DESC LIMIT 1';

/**
 * Safely read a game's most recent persisted `challengeRating` from
 * `game_sessions` for cross-session warm starts (no DB schema change required).
 *
 * Returns `null` when no prior session exists, when the stored challenge rating
 * is missing/malformed, or when the database handle is unavailable.
 */
export async function readLastChallengeRating(
  db: AdaptiveChallengeHistoryDb,
  gameId: string,
): Promise<number | null> {
  if (!db || typeof gameId !== 'string' || gameId.trim() === '') {
    return null;
  }

  try {
    if (
      'sessions' in db &&
      db.sessions &&
      typeof db.sessions.listByGame === 'function'
    ) {
      const rows = await db.sessions.listByGame(gameId, 1);
      return rows.length > 0 ? extractValidChallengeRating(rows[0]?.difficulty) : null;
    }

    if ('listByGame' in db && typeof db.listByGame === 'function') {
      const rows = await db.listByGame(gameId, 1);
      return rows.length > 0 ? extractValidChallengeRating(rows[0]?.difficulty) : null;
    }

    if ('get' in db && typeof db.get === 'function') {
      const row = await db.get<{ difficulty_json?: unknown }>(SELECT_LAST_CHALLENGE_SQL, [
        gameId,
      ]);
      return row ? extractValidChallengeRating(row.difficulty_json) : null;
    }
  } catch {
    return null;
  }

  return null;
}
