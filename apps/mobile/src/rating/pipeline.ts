/**
 * Rating pipeline — the real XP/rating/currency engine (constitution §15:
 * raw result → normalized performance → expected-difficulty comparison →
 * domain update → overall composite; §17: XP/level + currency; ADR-0009:
 * Rating Engine v2 calibrated lifetime+recency estimator).
 *
 * Games keep their own raw scoring and normalization; this pipeline converts
 * the persisted `NormalizedPerformance` (0..1) into:
 *
 * - XP:   engagement reward. Poor attempts still earn XP; better play earns
 *         more, scaled by difficulty multiplier.
 * - Rating deltas per cognitive domain (v2):
 *         `expected = sigmoid((currentRating - difficultyAnchor) / RATING_SCALE)`
 *         `delta = round(confidenceK(sessionsPlayed) * (normalized - expected) * weight)`
 *         capped per session so ratings move gradually and converge smoothly
 *         to a calibrated skill equilibrium instead of drifting forever.
 *         The primary domain moves at full weight; secondary domains at half.
 *         Manual Easy never produces a positive delta (constitution §9).
 * - Currency: 1 coin per XP_CURRENCY_RATE XP (append-only ledger entry).
 *
 * Ratings never decay on inactivity — consumers mark stale via
 * `isRatingStale` (db layer). All functions are pure and deterministic; the
 * db layer applies the outcome atomically with the session row.
 *
 * Types are imported from the `@/db/types` leaf (not the `@/db` barrel) to keep
 * this module out of the db ↔ workout ↔ personalization ↔ rating type-only
 * cycle: `rating → db/types → workout/session-provenance` touches no barrel.
 */
import type {
  GameSessionRecord,
  RatingDelta,
  RatingOutcome,
  RatingService,
} from "@/db/types";

/** Authoritative rating-engine version (ADR-0009: v2 calibrated logistic model). */
export const RATING_ENGINE_VERSION = 2;

/** Default prior rating when a caller does not supply a domain's current rating. */
export const RATING_INITIAL_ANCHOR = 1000;

/** Logistic scale parameter for Rating Engine v2 expected performance. */
export const RATING_SCALE = 200;

/**
 * Monotonic difficulty rating anchors (ADR-0009). At `currentRating === anchor`,
 * `sigmoid(0) = 0.50` expected performance. Harder difficulties carry higher
 * anchors, lowering expected performance and rewarding strong play more.
 */
export const DIFFICULTY_RATING_ANCHOR: Readonly<Record<string, number>> = {
 easy: 800,
 normal: 1000,
 hard: 1200,
 expert: 1400,
 adaptive: 1100,
};

/**
 * Fixed-difficulty upside ceilings so farming Easy, Normal, or Hard cannot
 * inflate domain ratings past their calibrated tier. `expert` and `adaptive`
 * remain uncapped (adaptive earns higher anchors dynamically via its staircase).
 */
export const DIFFICULTY_RATING_CEILING: Readonly<Record<string, number>> = {
 easy: 950,
 normal: 1150,
 hard: 1400,
};

/** Early-session sensitivity (higher recency responsiveness when evidence is sparse). */
export const RATING_K_INITIAL = 32;

/** Long-run sensitivity floor (lifetime stability as domain sessions accumulate). */
export const RATING_K_FLOOR = 16;

/** Sessions at which confidence-weighted K reaches the midpoint between initial and floor. */
export const RATING_K_HALF_LIFE_SESSIONS = 10;

/** Inactive days before K-factor starts widening smoothly for faster recalibration. */
export const RATING_INACTIVITY_GRACE_DAYS = 14;

/** Excess inactive days beyond the grace window at which K recovers halfway back to `RATING_K_INITIAL`. */
export const RATING_INACTIVITY_HALF_LIFE_DAYS = 30;

/** XP multiplier per difficulty level (Adaptive sits between Normal and Hard). */
export const DIFFICULTY_XP_MULTIPLIER: Readonly<Record<string, number>> = {
 easy: 0.8,
 normal: 1,
 hard: 1.2,
 expert: 1.4,
 adaptive: 1.1,
};

/**
 * Legacy v1 expected normalized performance per difficulty level.
 * Retained for backwards compatibility with existing exports/tests.
 */
export const DIFFICULTY_EXPECTED_PERFORMANCE: Readonly<Record<string, number>> =
 {
  easy: 0.8,
  normal: 0.6,
  hard: 0.45,
  expert: 0.3,
  adaptive: 0.5,
 };

/** Numerically stable logistic sigmoid `1 / (1 + exp(-x))`. */
export function sigmoid(x: number): number {
 if (!Number.isFinite(x)) {
  return 0.5;
 }
 if (x >= 0) {
  const z = Math.exp(-x);
  return 1 / (1 + z);
 }
 const z = Math.exp(x);
 return z / (1 + z);
}

/**
 * Map a continuous challenge rating (0..1) monotonically to a Rating Engine v2
 * difficulty anchor. Matches the fixed-level anchors at the canonical points
 * (easy 0.2→800, normal 0.5→1000, hard 0.8→1200, expert 0.95→1400).
 * Non-finite inputs fall back to the Normal anchor (1000).
 */
export function difficultyAnchorFromChallenge(challengeRating: number): number {
 if (!Number.isFinite(challengeRating)) {
  return DIFFICULTY_RATING_ANCHOR.normal;
 }
 const cr = Math.min(1, Math.max(0, challengeRating));
 const anchors = [
  { cr: 0.2, anchor: DIFFICULTY_RATING_ANCHOR.easy },
  { cr: 0.5, anchor: DIFFICULTY_RATING_ANCHOR.normal },
  { cr: 0.8, anchor: DIFFICULTY_RATING_ANCHOR.hard },
  { cr: 0.95, anchor: DIFFICULTY_RATING_ANCHOR.expert },
 ];
 if (cr <= anchors[0].cr) {
  const slope =
   (anchors[1].anchor - anchors[0].anchor) / (anchors[1].cr - anchors[0].cr);
  return anchors[0].anchor + slope * (cr - anchors[0].cr);
 }
 if (cr >= anchors[anchors.length - 1].cr) {
  const slope =
   (anchors[anchors.length - 1].anchor - anchors[anchors.length - 2].anchor) /
   (anchors[anchors.length - 1].cr - anchors[anchors.length - 2].cr);
  return (
   anchors[anchors.length - 1].anchor +
   slope * (cr - anchors[anchors.length - 1].cr)
  );
 }
 for (let i = 0; i < anchors.length - 1; i++) {
  if (cr >= anchors[i].cr && cr <= anchors[i + 1].cr) {
   const slope =
    (anchors[i + 1].anchor - anchors[i].anchor) /
    (anchors[i + 1].cr - anchors[i].cr);
   return anchors[i].anchor + slope * (cr - anchors[i].cr);
  }
 }
 return DIFFICULTY_RATING_ANCHOR.normal;
}

/**
 * Rating Engine v2 expected normalized performance from current domain rating
 * relative to the played difficulty's monotonic anchor:
 * `sigmoid((currentRating - difficultyAnchor) / RATING_SCALE)`.
 */
export function computeExpectedPerformance(
 currentRating: number,
 difficultyLevel: string,
 challengeRating?: number,
): number {
 const rating = Number.isFinite(currentRating)
  ? Math.max(0, currentRating)
  : RATING_INITIAL_ANCHOR;
 const anchor =
  typeof challengeRating === "number" && Number.isFinite(challengeRating)
   ? difficultyAnchorFromChallenge(challengeRating)
   : (DIFFICULTY_RATING_ANCHOR[difficultyLevel] ??
     DIFFICULTY_RATING_ANCHOR.normal);
 return sigmoid((rating - anchor) / RATING_SCALE);
}

/**
 * Compute elapsed inactive days between a domain's last `updatedAt` timestamp
 * and the current session timestamp. Non-finite or reversed timestamps return 0.
 */
export function computeInactiveDays(
 lastUpdatedAtMs?: number,
 nowMs?: number,
): number {
 if (
  typeof lastUpdatedAtMs !== "number" ||
  !Number.isFinite(lastUpdatedAtMs) ||
  typeof nowMs !== "number" ||
  !Number.isFinite(nowMs) ||
  nowMs <= lastUpdatedAtMs
 ) {
  return 0;
 }
 return (nowMs - lastUpdatedAtMs) / 86_400_000;
}

/**
 * Bounded confidence-weighted K-factor (ADR-0009): higher sensitivity for
 * early sessions, decaying smoothly toward {@link RATING_K_FLOOR} as lifetime
 * domain sessions accumulate. After {@link RATING_INACTIVITY_GRACE_DAYS}
 * inactive days, K widens smoothly back toward {@link RATING_K_INITIAL} so
 * returning players recalibrate faster without needing separate uncertainty tables.
 */
export function computeConfidenceK(
 sessionsPlayed = 0,
 inactiveDays = 0,
): number {
 const sessions = Number.isFinite(sessionsPlayed)
  ? Math.max(0, sessionsPlayed)
  : 0;
 const baseK =
  RATING_K_FLOOR +
  (RATING_K_INITIAL - RATING_K_FLOOR) /
   (1 + sessions / RATING_K_HALF_LIFE_SESSIONS);
 const days =
  typeof inactiveDays === "number" && Number.isFinite(inactiveDays)
   ? Math.max(0, inactiveDays)
   : 0;
 if (days <= RATING_INACTIVITY_GRACE_DAYS) {
  return baseK;
 }
 const excessDays = days - RATING_INACTIVITY_GRACE_DAYS;
 const recencyRecovery =
  excessDays / (excessDays + RATING_INACTIVITY_HALF_LIFE_DAYS);
 return baseK + (RATING_K_INITIAL - baseK) * recencyRecovery;
}

/**
 * Map a continuous challenge rating (0..1) to expected normalized performance.
 * Derived from the fixed-level baseline points (easy 0.2→0.8, normal 0.5→0.6,
 * hard 0.8→0.45, expert 0.95→0.3) via linear interpolation. Adaptive sessions
 * use their final challenge rating directly.
 *
 * Constitution §9: easy has a high baseline so easy play cannot inflate ratings.
 *
 * Non-finite inputs (NaN/±Infinity from corrupt session metadata) fall back to
 * the Normal baseline (0.6) instead of propagating NaN into the rating delta;
 * a garbage challenge rating must not silently become the easiest or harshest
 * expectation.
 */
export function expectedPerformanceFromChallenge(
 challengeRating: number,
): number {
 if (!Number.isFinite(challengeRating)) {
  return DIFFICULTY_EXPECTED_PERFORMANCE.normal;
 }
 // Clamp to [0, 1]
 const cr = Math.min(1, Math.max(0, challengeRating));
 // Piecewise linear interpolation between the four anchor points.
 const anchors = [
  { cr: 0.2, ep: 0.8 },
  { cr: 0.5, ep: 0.6 },
  { cr: 0.8, ep: 0.45 },
  { cr: 0.95, ep: 0.3 },
 ];
 // If cr is below the first anchor, extrapolate from first two points.
 if (cr <= anchors[0].cr) {
  const slope =
   (anchors[1].ep - anchors[0].ep) / (anchors[1].cr - anchors[0].cr);
  return anchors[0].ep + slope * (cr - anchors[0].cr);
 }
 // If cr is above the last anchor, extrapolate from last two points.
 if (cr >= anchors[anchors.length - 1].cr) {
  const slope =
   (anchors[anchors.length - 1].ep - anchors[anchors.length - 2].ep) /
   (anchors[anchors.length - 1].cr - anchors[anchors.length - 2].cr);
  return (
   anchors[anchors.length - 1].ep +
   slope * (cr - anchors[anchors.length - 1].cr)
  );
 }
 // Find the segment containing cr.
 for (let i = 0; i < anchors.length - 1; i++) {
  if (cr >= anchors[i].cr && cr <= anchors[i + 1].cr) {
   const slope =
    (anchors[i + 1].ep - anchors[i].ep) / (anchors[i + 1].cr - anchors[i].cr);
   return anchors[i].ep + slope * (cr - anchors[i].cr);
  }
 }
 // Fallback (should not reach).
 return 0.6;
}

/** Rating sensitivity factor (points of movement per unit of performance edge). */
export const RATING_K = 24;

/** Hard per-session cap on one domain's movement (gradual, no swings). */
export const MAX_RATING_DELTA_PER_SESSION = 15;

/** Secondary (non-primary) domains move at half weight. */
export const SECONDARY_DOMAIN_WEIGHT = 0.5;

/** Currency rate: 1 coin per this many XP (floor). */
export const XP_CURRENCY_RATE = 5;

/** Clamp to [0, 1] — the canonical normalized scale.
 *
 * Non-finite inputs (NaN, Infinity from a corrupt/garbage normalized result)
 * collapse to 0 rather than propagating NaN/Infinity into XP and rating deltas,
 * which would otherwise permanently corrupt a domain rating (Queue C). Treating a
 * malformed result as worst-case (0 performance) still grants participation XP
 * while costing rating, which is the safe failure mode.
 */
export function clamp01(value: number): number {
 if (!Number.isFinite(value)) {
  return 0;
 }
 return Math.min(1, Math.max(0, value));
}

/** XP awarded for a session: participation floor + performance bonus, difficulty-scaled. */
export function computeXp(normalized: number, difficultyLevel: string): number {
 const multiplier = DIFFICULTY_XP_MULTIPLIER[difficultyLevel] ?? 1;
 return Math.round((10 + 40 * clamp01(normalized)) * multiplier);
}

/**
 * Optional domain calibration state passed into Rating Engine v2. Callers
 * that omit this context fall back to `currentRating = RATING_INITIAL_ANCHOR`
 * (1000) and `sessionsPlayed = 0` for backwards compatibility.
 */
export interface RatingCalibrationContext {
 currentRating?: number;
 sessionsPlayed?: number;
 /** Unix epoch ms of the domain's previous session (`domain_ratings.updated_at`). */
 lastUpdatedAtMs?: number;
 /** Unix epoch ms of the session being scored (`session.completedAt`). */
 nowMs?: number;
 /** Optional explicit inactive days; takes precedence over timestamp diff when finite. */
 inactiveDays?: number;
}

/**
 * Rating delta for one domain (Rating Engine v2, ADR-0009):
 * `confidenceK(sessionsPlayed, inactiveDays) * (normalized - expected) * weight`,
 * where `expected = sigmoid((currentRating - difficultyAnchor) / RATING_SCALE)`,
 * rounded and capped at ±MAX_RATING_DELTA_PER_SESSION. Manual Easy never
 * produces a positive delta, and fixed difficulties cap upside at
 * {@link DIFFICULTY_RATING_CEILING}.
 */
export function computeRatingDelta(
 normalized: number,
 difficultyLevel: string,
 weight = 1,
 challengeRating?: number,
 context?: RatingCalibrationContext,
): number {
 const currentRating =
  typeof context?.currentRating === "number" &&
  Number.isFinite(context.currentRating)
   ? context.currentRating
   : RATING_INITIAL_ANCHOR;
 const sessionsPlayed =
  typeof context?.sessionsPlayed === "number" &&
  Number.isFinite(context.sessionsPlayed)
   ? context.sessionsPlayed
   : 0;
 const inactiveDays =
  typeof context?.inactiveDays === "number" &&
  Number.isFinite(context.inactiveDays)
   ? Math.max(0, context.inactiveDays)
   : computeInactiveDays(context?.lastUpdatedAtMs, context?.nowMs);
 const expected = computeExpectedPerformance(
  currentRating,
  difficultyLevel,
  challengeRating,
 );
 const k = computeConfidenceK(sessionsPlayed, inactiveDays);
 const raw = k * (clamp01(normalized) - expected) * weight;
 const rounded = Math.round(raw);
 // Constitution §9: manual Easy may earn XP but must not inflate a rating.
 // Fixed-difficulty ceilings also stop farming Easy/Normal/Hard past their
 // calibrated tier (`expert` and `adaptive` remain uncapped).
 const difficultyCeiling = DIFFICULTY_RATING_CEILING[difficultyLevel];
 const maxGainToCeiling =
  typeof difficultyCeiling === "number"
   ? Math.max(0, Math.floor(difficultyCeiling - currentRating))
   : MAX_RATING_DELTA_PER_SESSION;
 const ceiling =
  difficultyLevel === "easy"
   ? 0
   : Math.min(MAX_RATING_DELTA_PER_SESSION, maxGainToCeiling);
 return Math.max(-MAX_RATING_DELTA_PER_SESSION, Math.min(ceiling, rounded));
}

/** Currency coins for a session's XP (floor at the configured rate). */
export function computeCurrency(xp: number): number {
 // Non-finite XP (corrupt aggregate) awards nothing rather than NaN coins.
 if (!Number.isFinite(xp)) {
  return 0;
 }
 return Math.floor(Math.max(0, xp) / XP_CURRENCY_RATE);
}

/** Difficulty level recorded on the persisted session, defaulting to Normal. */
function difficultyLevelOf(session: GameSessionRecord): string {
 const difficulty = session.difficulty as { level?: string } | null | undefined;
 return difficulty?.level ?? "normal";
}

function challengeRatingOf(session: GameSessionRecord): number | undefined {
 const difficulty = session.difficulty as
  | { challengeRating?: number }
  | null
  | undefined;
 if (
  typeof difficulty?.challengeRating === "number" &&
  Number.isFinite(difficulty.challengeRating)
 ) {
  return difficulty.challengeRating;
 }
 return undefined;
}

/**
 * Full outcome for one completed session. `getDomains` maps the game id to
 * its domain list (primary first, then secondary) so the pipeline stays free
 * of registry/UI dependencies and is trivially testable.
 *
 * The domain list is de-duplicated preserving order (first occurrence wins):
 * a game that accidentally repeats its primary category in `secondaryDomains`
 * must not move the same domain twice in one session.
 */
export function computeRatingOutcome(
 session: GameSessionRecord,
 getDomains: (gameId: string) => readonly string[],
 getDomainContext?: (domain: string) => RatingCalibrationContext | undefined,
): RatingOutcome {
 const level = difficultyLevelOf(session);
 const challengeRating = challengeRatingOf(session);
 const normalized = clamp01(session.normalizedResult);

 const xp = computeXp(normalized, level);
 const seen = new Set<string>();
 const deltas: readonly RatingDelta[] = getDomains(session.gameId)
  .filter((domain) => {
   if (seen.has(domain)) {
    return false;
   }
   seen.add(domain);
   return true;
  })
  .map((domain, index) => {
   const domainContext = getDomainContext?.(domain);
   const resolvedContext =
    domainContext &&
    domainContext.nowMs === undefined &&
    domainContext.lastUpdatedAtMs !== undefined
     ? { ...domainContext, nowMs: session.completedAt }
     : domainContext;
   return {
    domain,
    delta: computeRatingDelta(
     normalized,
     level,
     index === 0 ? 1 : SECONDARY_DOMAIN_WEIGHT,
     challengeRating,
     resolvedContext,
    ),
   };
  });

 return { xp, currency: computeCurrency(xp), deltas };
}

/**
 * In-flight session calibration metadata handed from `createRatingPipeline`
 * to `RatingRepository.applyDeltas` inside the same `completeSession`
 * transaction so v2 deltas are calibrated against the authoritative stored
 * `(rating, sessions)` row without altering `RatingService` or `sessions.ts`.
 */
export interface PendingSessionCalibration {
 normalized: number;
 difficultyLevel: string;
 challengeRating?: number;
 weightsByDomain: ReadonlyMap<string, number>;
 defaultDeltasByDomain: ReadonlyMap<string, number>;
}

const MAX_PENDING_CALIBRATIONS = 64;
const pendingCalibrations = new Map<string, PendingSessionCalibration>();

function recordPendingCalibration(
 sessionId: string,
 calibration: PendingSessionCalibration,
): void {
 if (pendingCalibrations.has(sessionId)) {
  pendingCalibrations.delete(sessionId);
 }
 pendingCalibrations.set(sessionId, calibration);
 while (pendingCalibrations.size > MAX_PENDING_CALIBRATIONS) {
  const oldestKey = pendingCalibrations.keys().next().value;
  if (oldestKey === undefined) break;
  pendingCalibrations.delete(oldestKey);
 }
}

/** Consume once inside `RatingRepository.applyDeltas` to apply v2 calibration. */
export function consumePendingSessionCalibration(
 sessionId: string,
): PendingSessionCalibration | undefined {
 const entry = pendingCalibrations.get(sessionId);
 if (entry) {
  pendingCalibrations.delete(sessionId);
 }
 return entry;
}

export interface RatingPipelineOptions {
 /** Domain list per game id: primary category first, then secondary domains. */
 getDomains(gameId: string): readonly string[];
 /** Optional calibration context lookup for pure callers outside the db layer. */
 getDomainContext?(domain: string): RatingCalibrationContext | undefined;
}

/**
 * Build the `RatingService` consumed by `SessionRepository.completeSession`.
 * Pure computation; the db layer applies the outcome atomically and passes the
 * stored domain rating/session count into Rating Engine v2 calibration.
 */
export function createRatingPipeline(
 options: RatingPipelineOptions,
): RatingService {
 return {
  async compute(input: { session: GameSessionRecord }): Promise<RatingOutcome> {
   const outcome = computeRatingOutcome(
    input.session,
    options.getDomains,
    options.getDomainContext,
   );
   if (!options.getDomainContext && outcome.deltas.length > 0) {
    const weightsByDomain = new Map<string, number>();
    const defaultDeltasByDomain = new Map<string, number>();
    outcome.deltas.forEach((entry, index) => {
     weightsByDomain.set(
      entry.domain,
      index === 0 ? 1 : SECONDARY_DOMAIN_WEIGHT,
     );
     defaultDeltasByDomain.set(entry.domain, entry.delta);
    });
    recordPendingCalibration(input.session.id, {
     normalized: clamp01(input.session.normalizedResult),
     difficultyLevel: difficultyLevelOf(input.session),
     challengeRating: challengeRatingOf(input.session),
     weightsByDomain,
     defaultDeltasByDomain,
    });
   }
   return outcome;
  },
 };
}
