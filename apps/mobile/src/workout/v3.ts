/**
 * Workout V3 — signal-ranked ordering over the deterministic base selection
 * (Campaign 014 W4).
 *
 * V2 established the architecture this layer completes: the DAILY member set
 * stays fully deterministic (`today.ts` chain + reroll seeds), and
 * personalization only ever REORDERS that set. V2 reordered by three coarse
 * tiers (weak domain → stale domain → recency tail). The Advanced
 * Personalization V2 kernel (`src/personalization`) already computed a much
 * richer transparent signal set — undertrained domains, novelty, performance
 * trend, personal-best proximity, difficulty fit, overexposure — but was
 * never wired into production selection.
 *
 * V3 wires it in WITHOUT touching selection semantics:
 * - The base member list is unchanged (chain avoidance, reroll economics,
 *   exclude handling all keep their pinned behavior and tests).
 * - Ordering re-ranks those members by the weighted signal sum (stable sort,
 *   ties keep the V2 order), so a player sees the most evidence-relevant
 *   game first while the workout's composition stays reproducible.
 * - Every ordering decision carries its truthful reason string straight from
 *   the kernel's formatters — no invented explanations, no pseudo-AI prose.
 *
 * Pure module: callers pass repository rows + an injected clock. No db, no
 * wall-clock reads, no randomness.
 */
import { createRng } from "@/sdk";
import type { GameDefinition } from "@/sdk";
import { WEAK_DOMAIN_RATING_THRESHOLD } from "@/personalization";
import {
  buildPersonalizationContext,
  type PersonalizationContextArgs,
} from "@/personalization/context";
import { scoreGames } from "@/personalization/scoring";
import type { PersonalizationContext, SignalKey } from "@/personalization/types";
import { WORKOUT_ENGINE_VERSION, type WorkoutLength } from "./metadata";
import type { WorkoutSelectionReason } from "./personalize";
import { gameCountForLength } from "./templates";
import { dailyWorkout, pickDiverse, pickWorkoutGames, WORKOUT_SIZE } from "./today";

export type { PersonalizationContextArgs };

/** Domains with fewer completed sessions than this threshold are undertrained. */
export const UNDERTRAINED_SESSIONS_THRESHOLD = 3;

/** Rolling 7-day exposure spacing threshold (Lampit et al.: 2–3×/week optimal spacing). */
export const WEEKLY_DOMAIN_EXPOSURE_WINDOW_DAYS = 7;
export const WEEKLY_DOMAIN_EXPOSURE_THRESHOLD = 3;
export const WEEKLY_DOMAIN_EXPOSURE_DAMPER = 0.45;
export const WEEKLY_DOMAIN_EXPOSURE_MIN_DAMPER = 0.25;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Count completed sessions per cognitive domain inside the trailing 7-day window.
 * Pure — returns an empty map when the caller omitted `nowMs` (clock-dependent).
 */
function countRecentDomainExposures(
  games: readonly GameDefinition[],
  context: PersonalizationContext,
): Map<string, number> {
  const counts = new Map<string, number>();
  if (context.nowMs === null || context.recentSessions.length === 0) {
    return counts;
  }
  const domainByGameId = new Map<string, string>();
  for (const game of games) {
    domainByGameId.set(game.id, game.primaryCategory);
  }
  const windowStart = context.nowMs - WEEKLY_DOMAIN_EXPOSURE_WINDOW_DAYS * MS_PER_DAY;
  for (const session of context.recentSessions) {
    if (
      !Number.isFinite(session.completedAt) ||
      session.completedAt < windowStart ||
      session.completedAt > context.nowMs
    ) {
      continue;
    }
    const domain = domainByGameId.get(session.gameId);
    if (!domain) continue;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  return counts;
}

/**
 * Compute deterministic per-domain membership weights for Workout Engine v4
 * (ADR-0009). Weak domains (rating < WEAK_DOMAIN_RATING_THRESHOLD) receive the
 * strongest boost, followed by undertrained domains (once the player has
 * history in at least one other domain), followed by stale domains. Domains
 * played ≥3× in the past 7 days are progressively damped (honoring 2–3×/week
 * cognitive training spacing). Brand-new players with no ratings or recent
 * 7-day sessions receive uniform neutral weights (empty map).
 */
export function computeDomainMembershipWeights(
  games: readonly GameDefinition[],
  context: PersonalizationContext | null,
): ReadonlyMap<string, number> {
  const weights = new Map<string, number>();
  if (!context) {
    return weights;
  }

  const recentExposureByDomain = countRecentDomainExposures(games, context);
  const hasOverexposedDomain = [...recentExposureByDomain.values()].some(
    (count) => count >= WEEKLY_DOMAIN_EXPOSURE_THRESHOLD,
  );
  if (context.ratingByDomain.size === 0 && !hasOverexposedDomain) {
    return weights;
  }

  let hasEstablishedDomain = false;
  for (const entry of context.ratingByDomain.values()) {
    if ((entry.sessions ?? 0) >= UNDERTRAINED_SESSIONS_THRESHOLD) {
      hasEstablishedDomain = true;
      break;
    }
  }

  const domains = new Set(games.map((g) => g.primaryCategory));
  for (const domain of domains) {
    const entry = context.ratingByDomain.get(domain);
    let weight = 1;

    if (entry && Number.isFinite(entry.rating) && entry.rating < WEAK_DOMAIN_RATING_THRESHOLD) {
      // Weak domains strictly outrank neutral and undertrained domains;
      // lower ratings receive strictly higher membership weight.
      weight += 2 + (WEAK_DOMAIN_RATING_THRESHOLD - entry.rating) / 100;
    }

    if (hasEstablishedDomain) {
      const sessions = entry?.sessions ?? 0;
      if (sessions < UNDERTRAINED_SESSIONS_THRESHOLD) {
        weight += 1.5 * (1 - sessions / UNDERTRAINED_SESSIONS_THRESHOLD);
      }
    }

    if (
      context.nowMs !== null &&
      entry?.updatedAt !== undefined &&
      Number.isFinite(entry.updatedAt) &&
      context.nowMs - entry.updatedAt > context.staleDays * MS_PER_DAY
    ) {
      weight += 0.75;
    }

    // 7-day rolling domain exposure damper: domains already trained ≥3× in the
    // trailing week receive progressively reduced membership weight so under-
    // exposed domains rotate in cleanly.
    const weeklyPlays = recentExposureByDomain.get(domain) ?? 0;
    if (weeklyPlays >= WEEKLY_DOMAIN_EXPOSURE_THRESHOLD) {
      const excess = weeklyPlays - WEEKLY_DOMAIN_EXPOSURE_THRESHOLD;
      const damper = Math.max(
        WEEKLY_DOMAIN_EXPOSURE_MIN_DAMPER,
        WEEKLY_DOMAIN_EXPOSURE_DAMPER / (1 + excess * 0.25),
      );
      weight *= damper;
    }

    if (weight !== 1) {
      weights.set(domain, weight);
    }
  }

  return weights;
}

export interface SelectWeightedDailyWorkoutArgs {
  games: readonly GameDefinition[];
  date: string;
  context: PersonalizationContext | null;
  attempt?: number;
  exclude?: readonly string[];
  previousGames?: readonly GameDefinition[];
  /** Ritual length variant (`short` = 2 Quick, `standard` = 4 Classic, `extended` = 6). */
  length?: WorkoutLength;
  isExcluded?: (gameId: string) => boolean;
}

export interface WeightedDailyWorkoutResult {
  games: GameDefinition[];
  reasons: WorkoutSelectionReason[];
  engineVersion: number;
  categoryWeights: ReadonlyMap<string, number>;
}

/**
 * Workout Engine v4 (ADR-0009): deterministically selects an unpersisted daily
 * workout whose member set genuinely reflects weak/undertrained/stale domains
 * and 7-day rolling exposure spacing, while preserving soft consecutive-day
 * avoidance, Quick (2) / Classic (4) / Extended (6) length variants, and
 * transparent per-game selection reasons.
 *
 * When `previousGames` is supplied (including `[]` when yesterday had no
 * persisted workout) or `date` carries a reroll salt (`#reroll-N`), selection
 * runs in O(1) directly via `pickWorkoutGames` instead of walking the legacy
 * `2026-01-01` date chain.
 */
export function selectWeightedDailyWorkout(
  args: SelectWeightedDailyWorkoutArgs,
): WeightedDailyWorkoutResult {
  const categoryWeights = computeDomainMembershipWeights(args.games, args.context);
  const attempt = args.attempt ?? 0;
  const exclude = args.exclude ?? [];
  const targetCount = args.length ? gameCountForLength(args.length) : WORKOUT_SIZE;
  const isSaltedKey = args.date.includes("#");

  const baseMembers =
    args.previousGames !== undefined || isSaltedKey
      ? pickWorkoutGames(
          args.games,
          args.date,
          args.previousGames ?? [],
          attempt,
          exclude,
          { categoryWeights },
        )
      : dailyWorkout(args.games, args.date, attempt, exclude, {
          categoryWeights,
        });

  let members = baseMembers;
  if (targetCount > members.length && args.games.length > members.length) {
    const excludeSet = new Set(exclude);
    const taken = new Set(members.map((g) => g.id));
    const remainingPool = args.games.filter(
      (g) => !taken.has(g.id) && !excludeSet.has(g.id),
    );
    const extraRng = createRng(`workout::${args.date}::${attempt}::extra`);
    const extra = pickDiverse(
      remainingPool,
      targetCount - members.length,
      extraRng,
      categoryWeights,
    );
    members = [...members, ...extra];
  }

  const ranked = orderDailyBySignals(members, args.context);
  const ordered =
    targetCount < ranked.length ? ranked.slice(0, Math.max(0, targetCount)) : ranked;
  const reasons = explainSignalOrder(ordered, args.context, args.isExcluded);
  return {
    games: ordered,
    reasons,
    engineVersion: WORKOUT_ENGINE_VERSION,
    categoryWeights,
  };
}

/** Build the immutable evidence snapshot for one selection pass. */
export function buildWorkoutV3Context(
  args: PersonalizationContextArgs,
): PersonalizationContext {
  return buildPersonalizationContext(args);
}

/**
 * Stable descending-score order over the BASE members. Input order survives
 * as the tie-break, so equal-evidence games keep their seeded positions and
 * an empty/absent context degrades to the input order unchanged.
 */
export function orderDailyBySignals(
  base: readonly GameDefinition[],
  context: PersonalizationContext | null,
): GameDefinition[] {
  if (!context || base.length <= 1) {
    return [...base];
  }
  const scored = scoreGames(base, context);
  return scored
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) => b.entry.score - a.entry.score || a.index - b.index,
    )
    .map(({ entry }) => entry.game);
}

/**
 * Signal-key → recorded-reason kind. Kinds extend the V2 vocabulary; see
 * `metadata.ts` (WORKOUT_METADATA_VERSION 2 records the extension).
 */
const SIGNAL_REASON_KIND: Record<
  SignalKey,
  WorkoutSelectionReason["kind"]
> = {
  "weak-domain": "weak-domain",
  "undertrained-domain": "undertrained-domain",
  "stale-domain": "stale-domain",
  novelty: "novelty",
  "performance-trend": "performance-trend",
  "personal-best-proximity": "personal-best-proximity",
  "difficulty-fit": "difficulty-fit",
  overexposure: "overexposure",
  "composition-fit": "selected",
};

/**
 * Explain an ordered list in final order using the same context the ordering
 * used (so reasons can never drift from the arrangement they describe). The
 * top active component supplies both the kind and the instance-specific
 * detail; games whose evidence is silent record the honest fallback
 * ("balanced selection") rather than an invented reason.
 */
export function explainSignalOrder(
  ordered: readonly GameDefinition[],
  context: PersonalizationContext | null,
  isExcluded?: (gameId: string) => boolean,
): WorkoutSelectionReason[] {
  if (!context) {
    return ordered.map((game) => ({
      gameId: game.id,
      kind: "selected",
      detail: "balanced selection",
    }));
  }
  const scored = new Map(
    scoreGames(ordered, context).map((entry) => [entry.game.id, entry]),
  );
  return ordered.map((game) => {
    if (isExcluded?.(game.id)) {
      return {
        gameId: game.id,
        kind: "excluded",
        detail: "excluded (already played)",
      };
    }
    const top = scored.get(game.id)?.components[0];
    if (!top) {
      return {
        gameId: game.id,
        kind: "selected",
        detail: "balanced selection",
      };
    }
    return {
      gameId: game.id,
      kind: SIGNAL_REASON_KIND[top.key],
      detail: top.reason,
    };
  });
}
