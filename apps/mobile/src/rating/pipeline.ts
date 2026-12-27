// INVARIANT: Import types from @/db/types (never the @/db barrel) to keep rating out of the db/workout barrel cycle.
import type {
  GameSessionRecord,
  RatingDelta,
  RatingOutcome,
  RatingService,
} from "@/db/types";

export const RATING_ENGINE_VERSION = 2;

export const RATING_INITIAL_ANCHOR = 1000;

export const RATING_SCALE = 200;

export const DIFFICULTY_RATING_ANCHOR: Readonly<Record<string, number>> = {
 easy: 800,
 normal: 1000,
 hard: 1200,
 expert: 1400,
 adaptive: 1100,
};

export const DIFFICULTY_RATING_CEILING: Readonly<Record<string, number>> = {
 easy: 950,
 normal: 1150,
 hard: 1400,
};

export const RATING_K_INITIAL = 32;

export const RATING_K_FLOOR = 16;

export const RATING_K_HALF_LIFE_SESSIONS = 10;

export const RATING_INACTIVITY_GRACE_DAYS = 14;

export const RATING_INACTIVITY_HALF_LIFE_DAYS = 30;

export const DIFFICULTY_XP_MULTIPLIER: Readonly<Record<string, number>> = {
 easy: 0.8,
 normal: 1,
 hard: 1.2,
 expert: 1.4,
 adaptive: 1.1,
};

export const DIFFICULTY_EXPECTED_PERFORMANCE: Readonly<Record<string, number>> =
 {
  easy: 0.8,
  normal: 0.6,
  hard: 0.45,
  expert: 0.3,
  adaptive: 0.5,
 };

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

export function expectedPerformanceFromChallenge(
 challengeRating: number,
): number {
 if (!Number.isFinite(challengeRating)) {
  return DIFFICULTY_EXPECTED_PERFORMANCE.normal;
 }
 const cr = Math.min(1, Math.max(0, challengeRating));
 const anchors = [
  { cr: 0.2, ep: 0.8 },
  { cr: 0.5, ep: 0.6 },
  { cr: 0.8, ep: 0.45 },
  { cr: 0.95, ep: 0.3 },
 ];
 if (cr <= anchors[0].cr) {
  const slope =
   (anchors[1].ep - anchors[0].ep) / (anchors[1].cr - anchors[0].cr);
  return anchors[0].ep + slope * (cr - anchors[0].cr);
 }
 if (cr >= anchors[anchors.length - 1].cr) {
  const slope =
   (anchors[anchors.length - 1].ep - anchors[anchors.length - 2].ep) /
   (anchors[anchors.length - 1].cr - anchors[anchors.length - 2].cr);
  return (
   anchors[anchors.length - 1].ep +
   slope * (cr - anchors[anchors.length - 1].cr)
  );
 }
 for (let i = 0; i < anchors.length - 1; i++) {
  if (cr >= anchors[i].cr && cr <= anchors[i + 1].cr) {
   const slope =
    (anchors[i + 1].ep - anchors[i].ep) / (anchors[i + 1].cr - anchors[i].cr);
   return anchors[i].ep + slope * (cr - anchors[i].cr);
  }
 }
 return 0.6;
}

export const RATING_K = 24;

export const MAX_RATING_DELTA_PER_SESSION = 15;

export const SECONDARY_DOMAIN_WEIGHT = 0.5;

export const XP_CURRENCY_RATE = 5;

export function clamp01(value: number): number {
 if (!Number.isFinite(value)) {
  return 0;
 }
 return Math.min(1, Math.max(0, value));
}

export function computeXp(normalized: number, difficultyLevel: string): number {
 const multiplier = DIFFICULTY_XP_MULTIPLIER[difficultyLevel] ?? 1;
 return Math.round((10 + 40 * clamp01(normalized)) * multiplier);
}

export interface RatingCalibrationContext {
 currentRating?: number;
 sessionsPlayed?: number;
 lastUpdatedAtMs?: number;
 nowMs?: number;
 inactiveDays?: number;
}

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

export function computeCurrency(xp: number): number {
 if (!Number.isFinite(xp)) {
  return 0;
 }
 return Math.floor(Math.max(0, xp) / XP_CURRENCY_RATE);
}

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
 getDomains(gameId: string): readonly string[];
 getDomainContext?(domain: string): RatingCalibrationContext | undefined;
}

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
