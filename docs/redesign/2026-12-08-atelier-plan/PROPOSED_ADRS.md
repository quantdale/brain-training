# Proposed Architecture Decision Records (Awaiting Gate A Approval)

**Status:** PROPOSED — NOT YET ACCEPTED OR COPIED INTO `docs/adr/`  
These two ADRs document architectural changes that amend locked constitution/ADR decisions. They will be promoted to `docs/adr/0008-...` and `docs/adr/0009-...` (with `docs/PROJECT_CONSTITUTION.md` §3/§14/§15 notes updated) **only after explicit Gate A approval**.

---

## Proposed ADR-0008 — First-Party Adoption of Installed Reanimated 4, Gesture Handler 2, and SVG for Interactive Gameplay & Motion

- **Status:** PROPOSED (amends `docs/adr/0001-preferred-application-stack.md` and `docs/PROJECT_CONSTITUTION.md` §3)
- **Date:** 2026-12-08

### Context
ADR-0001 (amended 2026-09-30 / Change 071) restricted first-party motion to React Native `Animated` via `usePressFeedback`, noting that `react-native-reanimated` remained installed solely as an `expo-router` peer dependency. Meanwhile, our Phase A audit of all 42 games revealed **0 imports** of `react-native-svg`, `react-native-reanimated`, or `react-native-gesture-handler` across the entire catalog, resulting in static `View`-box boards, tap-only Number Line nudging, fake teleporting Multiple-Object Tracking, and flat Unicode-glyph puzzles.

Crucially, `apps/mobile/package.json` **already ships and aligns** with Expo SDK 57 (`validate-expo-alignment.mjs` PASS):
- `react-native-reanimated@4.5.1`
- `react-native-worklets@0.10.1`
- `react-native-gesture-handler@~2.32.0`
- `react-native-svg@15.15.4`

### Decision
1. Authorize first-party use of `react-native-reanimated`, `react-native-gesture-handler`, and `react-native-svg` across `GameHost`, continuous workout transitions, and game boards requiring direct manipulation or crisp vector geometry (Number Line ruler scrubbing, Symbol Tracker continuous MOT orbs, Fold Match 3D fold reveal, Mental Rotation spin-back, Sentence Builder/Word Scramble tile snaps, Order Path DAG, Card Sort swipe-to-pile, SVG anomaly/compass/arc rendering).
2. Add **zero new native dependencies** (do not add `@shopify/react-native-skia` unless a measured profiling bottleneck later proves SVG+Reanimated insufficient).
3. Keep simple press feedback on `usePressFeedback` where adequate.
4. Enforce two non-negotiable safety invariants:
   - **Monotonic Clock Decoupling:** Gameplay clocks, deadlines, and reaction times MUST use monotonic `Date.now()` / committed-onset stamps — never frame counts or Reanimated completion callbacks.
   - **Reduced-Motion Parity:** Every Reanimated animation MUST honor the persisted `reduceAnimations` preference (defaulting to OS Reduce Motion), collapsing to instant or `≤100ms` crossfade without altering gameplay fairness or timing.

### Consequences
- Unlocks Brilliant.org-caliber direct manipulation and 60/120fps UI-thread motion on Android, iOS, and Web preview with zero new native build complexity.
- Requires keeping `jest/setup.js` Reanimated/GestureHandler mocks deterministic and verifying Android/iOS native builds in CI.

---

## Proposed ADR-0009 — Calibrated Lifetime+Recency Domain Ratings, Real Daily Workout Membership Weighting & Retired-Game Tombstone Contract

- **Status:** PROPOSED (clarifies `docs/PROJECT_CONSTITUTION.md` §11, §14, §15, §21; resolves `PR-08`, `PR-13`, `AT-14`)
- **Date:** 2026-12-08

### Context
Three confirmed structural defects block truthful progression and safe catalog rationalization:
1. **Unbounded Additive Rating Drift (`PR-13`):** `rating/pipeline.ts:149-167` computes `RATING_K * (normalized - expected) * weight` independent of the player's current rating, and `db/rating.ts:157-158` adds it linearly. Constant 80% Normal play drifts domain ratings upward forever instead of converging to a true skill estimate.
2. **Reorder-Only Daily Workout (`PR-08`):** `workout/v3.ts:49-63` only reorders the fixed seeded `dailyWorkout` list rather than letting weaker/undertrained domains influence which games are selected, and cold Home mount creates today's plan before ratings/history finish loading.
3. **Hard-Delete Registry Landmines (`AT-14`):** Removing or merging 7 redundant games (`42 → 35`) would cause `progression/sync.ts`, `progress*.tsx`, `results.tsx`, and `SpotlightCard` to drop historical domain sessions, break achievements, or link to dead routes.

### Decision
1. **Calibrated Rating Engine v2 (`ratingEngineVersion = 2`):**
   - Compute expected performance from the player's current domain rating relative to the played difficulty's monotonic anchor (`expected = sigmoid((currentRating - difficultyAnchor) / scale)`), combining lifetime stability with higher recency weight (bounded K-factor that shrinks as confidence grows, never decaying on inactivity, preserving manual Easy non-increase).
   - Retain existing `domain_ratings` as starting priors and NEVER retroactively mutate historical `game_sessions` or `rating_history` rows.
2. **Real Daily Workout Membership Weighting (`workoutEngineVersion = 4`):**
   - Wait for authoritative `domainRatings` + `recentGameIds` (or explicit degraded fallback on read error) before creating a new unpersisted daily plan.
   - Reserve deterministic weighted slots for weaker/undertrained domains while preserving soft consecutive-day avoidance, 4-game default length, transparent per-game selection reasons, and untouched persisted plans.
3. **Append-Only `RETIRED_GAME_METADATA` Tombstone Registry:**
   - Separate `getPlayableGames()` (35 active games) from `resolveGameMetadata(gameId)` (active ∪ retired tombstones carrying `id`, `name`, `primaryCategory`, `secondaryDomains`, `retiredAtVersion`, `supersededByGameId`).
   - All progression, quest, achievement, analytics, results, and backup-display paths use `resolveGameMetadata(gameId)` while keeping historical DB rows 100% immutable.

### Consequences
- Constant skill converges stably to an honest rating; improving skill rises smoothly; weaker domains genuinely appear in Today's Workout; retiring/merging 7 games preserves 100% of historical player data and backup compatibility.
