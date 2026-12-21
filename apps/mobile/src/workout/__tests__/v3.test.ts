import { describe, expect, it } from "@jest/globals";

import type { GameDefinition } from "@/sdk";

import {
  buildWorkoutV3Context,
  computeDomainMembershipWeights,
  explainSignalOrder,
  orderDailyBySignals,
  selectWeightedDailyWorkout,
  WEEKLY_DOMAIN_EXPOSURE_THRESHOLD,
} from "../v3";
import { WORKOUT_ENGINE_VERSION } from "../metadata";
import { dailyWorkout, MAX_OVERLAP_WITH_YESTERDAY, previousDate, WORKOUT_SIZE } from "../today";
import type { WorkoutSelectionReason } from "../personalize";

function game(id: string, primaryCategory: string): GameDefinition {
  return {
    id,
    name: id,
    primaryCategory,
    description: "",
    version: "1.0.0",
    generatorVersion: null,
    contentVersion: null,
  } as unknown as GameDefinition;
}

const GAMES = [
  game("alpha", "Memory"),
  game("beta", "Speed"),
  game("gamma", "Logic & Problem Solving"),
];

describe("orderDailyBySignals", () => {
  it("keeps the input order unchanged without a context", () => {
    const out = orderDailyBySignals(GAMES, null);
    expect(out.map((g) => g.id)).toEqual(["alpha", "beta", "gamma"]);
  });

  it("is deterministic and stable on equal scores", () => {
    const ctx = buildWorkoutV3Context({ nowMs: 1_700_000_000_000 });
    const a = orderDailyBySignals(GAMES, ctx).map((g) => g.id);
    const b = orderDailyBySignals(GAMES, ctx).map((g) => g.id);
    expect(a).toEqual(b);
  });

  it("surfaces a weak domain ahead of a healthy one", () => {
    // Memory declined below the never-played starting rating; Speed is fresh.
    const ctx = buildWorkoutV3Context({
      nowMs: 1_700_000_000_000,
      ratings: [
        { domain: "Memory", rating: 940, sessions: 12, updatedAt: 1_690_000_000_000 },
        { domain: "Speed", rating: 1060, sessions: 10, updatedAt: 1_700_000_000_000 },
      ],
      aggregates: [
        { gameId: "alpha", count: 12, avgNormalized: 0.5, bestNormalized: 0.6, lastCompletedAt: 1_699_000_000_000 },
        { gameId: "beta", count: 10, avgNormalized: 0.7, bestNormalized: 0.8, lastCompletedAt: 1_700_000_000_000 },
      ],
      recentSessions: [],
    });
    const ordered = orderDailyBySignals(GAMES, ctx).map((g) => g.id);
    // The weak-domain member must lead; relative order of the rest follows
    // their scores with input-order ties.
    expect(ordered.indexOf("alpha")).toBeLessThan(ordered.indexOf("beta"));
  });
});

describe("explainSignalOrder", () => {
  it("records truthful top-signal reasons aligned to the ordering", () => {
    const ctx = buildWorkoutV3Context({
      nowMs: 1_700_000_000_000,
      ratings: [
        { domain: "Memory", rating: 940, sessions: 12, updatedAt: 1_690_000_000_000 },
      ],
    });
    const ordered = orderDailyBySignals(GAMES, ctx);
    const reasons = explainSignalOrder(ordered, ctx);
    expect(reasons).toHaveLength(ordered.length);
    for (const reason of reasons as WorkoutSelectionReason[]) {
      expect(typeof reason.gameId).toBe("string");
      expect(typeof reason.detail).toBe("string");
      expect(reason.detail.length).toBeGreaterThan(0);
    }
    // The weak-domain leader names its evidence.
    const leader = reasons.find((r) => r.gameId === ordered[0].id)!;
    expect(leader.kind).toBe("weak-domain");
    expect(leader.detail).toContain("Memory");
  });

  it("never invents reasons: no context ⇒ honest 'balanced selection'", () => {
    const reasons = explainSignalOrder(GAMES, null);
    expect(reasons.every((r) => r.kind === "selected" && r.detail === "balanced selection")).toBe(true);
  });

  it("only emits known signal kinds with instance-specific details", () => {
    // Rich evidence: whichever signals fire, every reason must name a real
    // kind from the V3 vocabulary and carry a non-generic detail string.
    const ctx = buildWorkoutV3Context({
      nowMs: 1_700_000_000_000,
      ratings: [
        { domain: "Memory", rating: 940, sessions: 40, updatedAt: 1_690_000_000_000 },
        { domain: "Speed", rating: 1075, sessions: 38, updatedAt: 1_700_000_000_000 },
        { domain: "Logic & Problem Solving", rating: 1070, sessions: 36, updatedAt: 1_700_000_000_000 },
      ],
      aggregates: GAMES.map((g, i) => ({
        gameId: g.id,
        count: 20 + i,
        avgNormalized: 0.72,
        bestNormalized: 0.8,
        lastCompletedAt: 1_699_900_000_000,
      })),
      recentSessions: GAMES.flatMap((g) => [
        { gameId: g.id, normalizedResult: 0.7, completedAt: 1_699_800_000_000 },
        { gameId: g.id, normalizedResult: 0.74, completedAt: 1_699_500_000_000 },
      ]),
    });
    const KNOWN = new Set([
      "weak-domain",
      "stale-domain",
      "recency-avoided",
      "selected",
      "excluded",
      "undertrained-domain",
      "novelty",
      "performance-trend",
      "personal-best-proximity",
      "difficulty-fit",
      "overexposure",
    ]);
    for (const r of explainSignalOrder(orderDailyBySignals(GAMES, ctx), ctx)) {
      expect(KNOWN.has(r.kind)).toBe(true);
      expect(r.detail.length).toBeGreaterThan(0);
      // The generic fallback is only allowed when NO component was active.
      if (!(r.kind === "selected" && r.detail === "balanced selection")) {
        expect(r.detail).not.toContain("undefined");
      }
    }
  });

  it("marks excluded members", () => {
    const ctx = buildWorkoutV3Context({});
    const reasons = explainSignalOrder(GAMES, ctx, (id) => id === "beta");
    expect(reasons.find((r) => r.gameId === "beta")?.kind).toBe("excluded");
  });
});

describe("Workout Engine v4 weighted daily membership (ADR-0009)", () => {
  const EIGHT_DOMAIN_CATALOG: GameDefinition[] = [
    game("mem-1", "Memory"),
    game("mem-2", "Memory"),
    game("att-1", "Attention"),
    game("att-2", "Attention"),
    game("spd-1", "Speed"),
    game("spd-2", "Speed"),
    game("mth-1", "Math"),
    game("mth-2", "Math"),
    game("lng-1", "Language"),
    game("lng-2", "Language"),
    game("log-1", "Logic & Problem Solving"),
    game("log-2", "Logic & Problem Solving"),
    game("flx-1", "Flexibility"),
    game("flx-2", "Flexibility"),
    game("spa-1", "Spatial"),
    game("spa-2", "Spatial"),
  ];

  const ALL_DOMAINS: readonly GameDefinition["primaryCategory"][] = [
    "Memory",
    "Attention",
    "Speed",
    "Math",
    "Language",
    "Logic & Problem Solving",
    "Flexibility",
    "Spatial",
  ];

  it("genuinely changes the member set so weak domains enter deterministically", () => {
    const date = "2026-08-20";
    // Baseline unweighted daily workout covers 4 of the 8 domains.
    const unweighted = dailyWorkout(EIGHT_DOMAIN_CATALOG, date);
    const unweightedDomains = new Set(unweighted.map((g) => g.primaryCategory));
    const missingDomains = ALL_DOMAINS.filter((d) => !unweightedDomains.has(d));
    // Pick two domains that were NOT in the unweighted seeded workout.
    const [weakDomainA, weakDomainB] = missingDomains;
    expect(weakDomainA).toBeDefined();
    expect(weakDomainB).toBeDefined();

    const ctx = buildWorkoutV3Context({
      nowMs: 1_700_000_000_000,
      ratings: [
        { domain: weakDomainA, rating: 820, sessions: 8, updatedAt: 1_700_000_000_000 },
        { domain: weakDomainB, rating: 890, sessions: 8, updatedAt: 1_700_000_000_000 },
        ...([...unweightedDomains].map((domain) => ({
          domain,
          rating: 1120,
          sessions: 10,
          updatedAt: 1_700_000_000_000,
        }))),
      ],
    });

    const first = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date,
      context: ctx,
    });
    const second = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date,
      context: ctx,
    });

    expect(first.engineVersion).toBe(WORKOUT_ENGINE_VERSION);
    expect(first.games).toHaveLength(WORKOUT_SIZE);
    expect(first.reasons).toHaveLength(WORKOUT_SIZE);
    // Deterministic across repeated calls.
    expect(first.games.map((g) => g.id)).toEqual(second.games.map((g) => g.id));
    // Both weak domains genuinely entered the 4-game member set!
    const selectedDomains = new Set(first.games.map((g) => g.primaryCategory));
    expect(selectedDomains.has(weakDomainA)).toBe(true);
    expect(selectedDomains.has(weakDomainB)).toBe(true);
    // Distinct domain diversity preserved.
    expect(selectedDomains.size).toBe(WORKOUT_SIZE);
  });

  it("pulls undertrained domains into the member set once the player has established history", () => {
    const date = "2026-08-21";
    const unweighted = dailyWorkout(EIGHT_DOMAIN_CATALOG, date);
    const unweightedDomains = new Set(unweighted.map((g) => g.primaryCategory));
    const targetUndertrained = ALL_DOMAINS.find((d) => !unweightedDomains.has(d))!;

    const ctx = buildWorkoutV3Context({
      nowMs: 1_700_000_000_000,
      ratings: ALL_DOMAINS
        .filter((d) => d !== targetUndertrained)
        .map((domain) => ({
          domain,
          rating: 1080,
          sessions: 12,
          updatedAt: 1_700_000_000_000,
        })),
    });

    const weights = computeDomainMembershipWeights(EIGHT_DOMAIN_CATALOG, ctx);
    expect(weights.get(targetUndertrained)).toBeGreaterThan(1);

    const result = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date,
      context: ctx,
    });
    expect(result.games).toHaveLength(WORKOUT_SIZE);
    expect(result.games.some((g) => g.primaryCategory === targetUndertrained)).toBe(true);
  });

  it("preserves soft consecutive-day avoidance even with weighted membership", () => {
    const date = "2026-08-22";
    const yesterday = dailyWorkout(EIGHT_DOMAIN_CATALOG, previousDate(date));
    const yesterdayIds = new Set(yesterday.map((g) => g.id));
    const ctx = buildWorkoutV3Context({
      nowMs: 1_700_000_000_000,
      ratings: [
        { domain: "Memory", rating: 810, sessions: 10, updatedAt: 1_700_000_000_000 },
        { domain: "Spatial", rating: 840, sessions: 10, updatedAt: 1_700_000_000_000 },
      ],
    });
    const result = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date,
      context: ctx,
      previousGames: yesterday,
    });
    const overlap = result.games.filter((g) => yesterdayIds.has(g.id)).length;
    expect(overlap).toBeLessThanOrEqual(MAX_OVERLAP_WITH_YESTERDAY);
  });

  it("stays neutral for a brand-new player with no ratings", () => {
    const ctx = buildWorkoutV3Context({ nowMs: 1_700_000_000_000 });
    expect(computeDomainMembershipWeights(EIGHT_DOMAIN_CATALOG, ctx).size).toBe(0);
  });

  it("damps domains played ≥3× in the trailing 7 days (2–3×/week spacing)", () => {
    const nowMs = 1_700_000_000_000;
    const dayMs = 24 * 60 * 60 * 1000;
    const ctx = buildWorkoutV3Context({
      nowMs,
      ratings: ALL_DOMAINS.map((domain) => ({
        domain,
        rating: 1050,
        sessions: 6,
        updatedAt: nowMs - dayMs,
      })),
      recentSessions: [
        // Memory played 4× in the past 7 days → damped below neutral (< 1)
        { gameId: "mem-1", normalizedResult: 0.75, completedAt: nowMs - 1 * dayMs },
        { gameId: "mem-2", normalizedResult: 0.78, completedAt: nowMs - 2 * dayMs },
        { gameId: "mem-1", normalizedResult: 0.8, completedAt: nowMs - 4 * dayMs },
        { gameId: "mem-2", normalizedResult: 0.72, completedAt: nowMs - 6 * dayMs },
        // Speed played 3× MORE than 7 days ago → outside rolling window, NOT damped
        { gameId: "spd-1", normalizedResult: 0.75, completedAt: nowMs - 9 * dayMs },
        { gameId: "spd-2", normalizedResult: 0.75, completedAt: nowMs - 10 * dayMs },
        { gameId: "spd-1", normalizedResult: 0.75, completedAt: nowMs - 11 * dayMs },
        // Attention played 2× in the past 7 days → below threshold (3), NOT damped
        { gameId: "att-1", normalizedResult: 0.75, completedAt: nowMs - 1 * dayMs },
        { gameId: "att-2", normalizedResult: 0.75, completedAt: nowMs - 3 * dayMs },
      ],
    });

    expect(WEEKLY_DOMAIN_EXPOSURE_THRESHOLD).toBe(3);
    const weights = computeDomainMembershipWeights(EIGHT_DOMAIN_CATALOG, ctx);
    expect(weights.get("Memory")).toBeDefined();
    expect(weights.get("Memory")!).toBeGreaterThan(0);
    expect(weights.get("Memory")!).toBeLessThan(1);
    expect(weights.has("Speed")).toBe(false);
    expect(weights.has("Attention")).toBe(false);

    // Overexposed Memory yields to under-exposed domains across dates.
    const result = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date: "2026-08-23",
      context: ctx,
      previousGames: [],
    });
    expect(result.games).toHaveLength(WORKOUT_SIZE);
    expect(result.games.some((g) => g.primaryCategory === "Memory")).toBe(false);
  });

  it("supports Quick (2 games), Classic (4 games), and Extended (6 games) ritual lengths", () => {
    const ctx = buildWorkoutV3Context({
      nowMs: 1_700_000_000_000,
      ratings: [
        { domain: "Memory", rating: 820, sessions: 8, updatedAt: 1_700_000_000_000 },
        { domain: "Spatial", rating: 850, sessions: 8, updatedAt: 1_700_000_000_000 },
      ],
    });
    const quick = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date: "2026-08-24",
      context: ctx,
      previousGames: [],
      length: "short",
    });
    expect(quick.games).toHaveLength(2);
    expect(quick.reasons).toHaveLength(2);
    expect(new Set(quick.games.map((g) => g.primaryCategory)).size).toBe(2);
    expect(quick.reasons.map((r) => r.gameId)).toEqual(quick.games.map((g) => g.id));

    const classic = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date: "2026-08-24",
      context: ctx,
      previousGames: [],
      length: "standard",
    });
    expect(classic.games).toHaveLength(4);
    expect(classic.reasons).toHaveLength(4);

    const extended = selectWeightedDailyWorkout({
      games: EIGHT_DOMAIN_CATALOG,
      date: "2026-08-24",
      context: ctx,
      previousGames: [],
      length: "extended",
    });
    expect(extended.games).toHaveLength(6);
    expect(extended.reasons).toHaveLength(6);
    expect(new Set(extended.games.map((g) => g.id)).size).toBe(6);
  });
});
