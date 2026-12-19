# Eight Games, Two Different Result Contracts (`studio-persist.ts`)

[Audit Index](README.md) · [Correctness & Reliability](CORRECTNESS_RELIABILITY_AUDIT.md) · [Persistence & DB](DB.md) · [Scoring Assumptions](Assumptions.md)

Paths start at `apps/mobile/src/`. All three findings below were independently re-verified at `cad27da3` and extended with newly discovered downstream impacts in `analytics/` and `app/workout/[key].tsx`.

---

### INT-01 | High | High | All five challenge levels collapse to the maximum rating input in eight games
*(Extended with newly verified `analytics/` flattening impact)*

- **Confirmed & VERIFIED via controlled SQLite replay and source audit.**
- **Mechanism:** `sdk/types/difficulty.ts:23-25, 42-53` defines `challengeRating` on a continuous `0..1` scale (`normal = 0.5`). `components/game-host/studio-persist.ts:48-62, 88-100` instead emits `350 | 550 | 750 | 920 | 620` (0–1000 scale) and persists that value verbatim.
- **Downstream Impact #1 — Rating Calibration (`rating/pipeline.ts:108-131, 149-161, 304-315`, `db/rating.ts:156-188`):** Clamps every value `> 1` to `1.0`, extrapolating anchor `1466.67` (above the `1400` Expert baseline) for all 5 difficulties. At rating `1000`, expected score drops from `0.50` to `0.0884`, so a mediocre `40%` Normal run **raises** Math from `1000 → 1010` instead of lowering it to `997` (and raises secondary domains too), distorting future weak-domain workout selection (`personalization/signals.ts:36`, `workout/v3.ts:74-78`).
- **Downstream Impact #2 — Analytics Flattening (NEW, `analytics/metrics-map.ts:119-122`, `analytics/projections.ts:187-189`):** `extractDifficultyRating` prefers `difficulty.challengeRating` over `difficulty.level` and clamps via `Math.min(1, Math.max(0, candidate))`. Consequently, **all 8 new games collapse to `1.0` (`100%`) difficulty across Easy, Normal, Hard, Expert, and Adaptive**, causing `buildDifficultyProgression` and `compareRecentVsLifetime` to report flat `100%` difficulty forever.
- **Backup Propagation:** `data-portability/{serialize,deserialize,apply}.ts` faithfully preserve the corrupted `350..920` `difficulty` JSON and distorted `rating_history` deltas without range recomputation.

| Game folder under `games/` | Challenge input (`screen.tsx`) | Coin consumer (`screen.tsx`) |
|---|---:|---:|
| `attention-flanker-arrows` | `949` (via `engine.ts:205-249`) | `988` |
| `flexibility-must-sort` | `822` | `853` |
| `language-brevity-trim` | `763` | `792` |
| `logic-word-connections` | `980` | `1011` |
| `math-deal-hunter` | `561` | `586` |
| `memory-nback-pulse` | `455` | `492` |
| `spatial-mirror-mosaic` | `832` | `879` |
| `speed-symbol-match` | `716` | `745` |

### INT-02 | Medium | High | Studio results drop earned coins even when the ledger credits them
*(Extended with newly verified Workout Summary coin-total poisoning)*

- **Confirmed & VERIFIED by SQLite replay, `tsc --noEmit` (`TS2339`), and workout code tracing.**
- **Mechanism:** `db/sessions.ts:507-529, 585-598` returns `completionOutcome.currency` (`db/types.ts:128-144`). `components/game-host/studio-persist.ts:116-125` reads `completionOutcome?.currencyDelta ?? 0` (non-existent property), always returning `coins: 0`.
- **Standalone Impact:** All 8 studio screens forward `coins: 0` to `<GameResults>`, where `components/game-host/results.tsx:152-155, 434-472, 546-551` hides non-positive coin feedback — earned coins silently appear in the ledger without ever being shown on results.
- **Workout Impact (NEW):** `app/workout/[key].tsx:541-559` populates `byLeg.get(entry.position)` from the leg's reported `coins` (`0 !== undefined`), which **suppresses the `Math.floor(persistedXp / 5)` fallback**. Thus whenever any of the 8 new games appears in a Daily Quest, it contributes **`0`** to `LegCompleteBeat` and `totalSessionCoins` on the Unified Workout Completion Summary.

### INT-03 | Medium | High | Version columns disagree with the recorded semantic versions
- **Confirmed & VERIFIED in controlled SQLite replay.**
- **Mechanism:** `components/game-host/studio-persist.ts:69-72, 88-106` writes semantic strings (`"1.0.0"`) inside `rawResult`, but emits literal `1` for `game_version` / `scoring_version` and `1` or `0` for `generator_version`, instead of calling `sdk/version-pack.ts:71-100` (`packVersion("1.0.0") === 1000000`). Also omits a `contentVersion` input field (forcing Brevity Trim and Fourfold Links to stash it in `difficultyParams`). Queries grouping by version columns cannot distinguish future semantic releases written through this helper.

---

## Controlled SQLite Replay Reference (Deal Hunter Normal `0.40`)

| Input | Stored challenge | Math | Speed | Logic & Problem Solving | XP | Ledger Coins | Helper Coins | DB `game_version` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Studio Normal (`studio-persist.ts`) | `550` | `1010` | `1005` | `1005` | `26` | `5` | `0` | `1` |
| SDK Normal baseline (`0.5`) | `0.5` | `997` | `998` | `998` | `26` | `5` | `5` | `1000000` |
