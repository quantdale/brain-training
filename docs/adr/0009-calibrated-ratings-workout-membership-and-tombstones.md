# ADR-0009: Calibrated Lifetime+Recency Domain Ratings, Real Daily Workout Membership Weighting, and Retired-Game Tombstone Contract

- **Status:** Accepted (approved at Gate A, 2026-12-08)
- **Date:** 2026-12-08
- **Amends / Clarifies:** `docs/PROJECT_CONSTITUTION.md` §11, §14, §15, §21

## Context

Three confirmed structural defects blocked truthful progression and safe catalog rationalization:

1. **Unbounded Additive Rating Drift (`PR-13`):** `apps/mobile/src/rating/pipeline.ts` computed `RATING_K * (normalized - expected) * weight` independent of the player's current domain rating, and `apps/mobile/src/db/rating.ts` added it linearly. Constant 80% Normal play drifted domain ratings upward forever instead of converging toward an honest skill estimate.
2. **Reorder-Only Daily Workout (`PR-08`):** `apps/mobile/src/workout/v3.ts` only reordered the fixed seeded `dailyWorkout` list rather than letting weaker or undertrained domains influence which games are selected, and cold Home mount could create today's plan before ratings/history finished loading.
3. **Hard-Delete Registry Landmines (`AT-14`):** Consolidating the catalog from 42 to 35 zero-overlap games (5 merges, 2 retirements) would cause `progression/sync.ts`, `progress*.tsx`, `results.tsx`, and `SpotlightCard` to drop historical domain sessions, break achievements, or render dead `"Unknown"` entries.

## Decision

1. **Calibrated Rating Engine v2 (`ratingEngineVersion = 2`):**
   - Compute expected performance from the player's current domain rating relative to the played difficulty's monotonic anchor: `expected = sigmoid((currentRating - difficultyAnchor) / scale)`, combining lifetime stability with recency sensitivity via a bounded confidence-weighted K-factor.
   - Ratings never decay on inactivity, manual Easy never increases a domain rating (`ceiling = 0`), existing `domain_ratings` are preserved as starting priors, and historical `game_sessions` / `rating_history` rows are never retroactively mutated.
2. **Real Daily Workout Membership Weighting (`workoutEngineVersion = 4`):**
   - Wait for authoritative `domainRatings` and `recentGameIds` (or an explicit degraded fallback on read error) before creating a new unpersisted daily workout plan.
   - Deterministically weight unpersisted daily workout member selection toward weaker and undertrained domains while preserving soft consecutive-day avoidance, 4-game default length, transparent per-game selection reasons, and untouched persisted plans.
3. **Append-Only `RETIRED_GAME_METADATA` Tombstone Registry:**
   - Separate `getPlayableGames()` (active playable catalog) from `resolveGameMetadata(gameId)` (active games union append-only `RETIRED_GAME_METADATA` tombstones carrying `id`, `name`, `primaryCategory`, `secondaryDomains`, `retiredAtVersion`, and optional `supersededByGameId`).
   - All progression, quest, achievement, analytics, results, and backup-display paths resolve historical `game_id`s through `resolveGameMetadata(gameId)` while keeping historical database rows immutable.

## Consequences

- Constant performance converges smoothly to a calibrated equilibrium; improving play rises without runaway drift; weaker domains genuinely appear in Today's Workout.
- Retiring or merging games preserves 100% of historical player sessions, domain attribution, achievements, quests, and backup round-trips without dead routes.
