# Design — 081-core-integrity-and-data-foundations

## Current Architecture & Root Causes
1. `db/adapters/expo.ts:146-157` allows root `get`/`all` calls during an open transaction (exposing uncommitted `previewImport` mutations); `db/transaction-scope.ts:190-195` swallows rollback errors and releases scope unconditionally; concurrent external writers throw `SQLiteReentrantTransactionError`.
2. `db/workout.ts:364-397` scans `game_sessions` via unindexed `json_extract(raw_result_json, '$.workoutProvenance.instanceKey')` with `LIMIT 500`, risking dropped settlements on deep histories.
3. `rating/pipeline.ts:149-167` computes additive deltas without current rating equilibrium (`db/rating.ts:157-158`), causing constant performance to drift forever.
4. `progression/sync.ts:74,110,225,241`, `progress*.tsx`, and `results.tsx` query only the active generated registry; retiring a game would map historical sessions to `"Unknown"` or drop them from domain analytics.
5. `cosmetics/registry.ts` sells `accent` and `celebration` items with zero visual consumers; `streaks/actions.ts:148` writes XP source `'milestone:<id>'` unmatched by `rewards/history.ts:40`.

## Target Architecture
- **Command-Serialized Transaction Scope:** Separate genuine nested re-entry (still throws `SQLiteReentrantTransactionError`) from independent external commands (FIFO queue). `previewImport` runs against an isolated dry-run/verified-rollback boundary with read fencing; uncertain rollback marks the adapter dirty and forces safe reopen.
- **Schema Migration (v16):** Add expression/relational index for `(workout_instance_key, leg_index, game_id)` (or generated column/index compatible with both `expo-sqlite` and `better-sqlite3`), removing `LIMIT 500` completely. Keep migration atomic and preserve all v11/v14 guards.
- **Rating Engine v2 & Workout Engine v4 (ADR-0009):** Compute `expected = sigmoid((currentRating - difficultyAnchor) / scale)` with bounded confidence-weighted K; preserve existing `domain_ratings` as priors and never alter historical `rating_history` rows. Weight unpersisted daily workout membership deterministically toward weaker/undertrained domains.
- **Tombstone Registry (`src/registry/retired.ts`):** Export `RETIRED_GAME_METADATA` and `resolveGameMetadata(gameId)` returning active or retired metadata; update `progression/sync.ts`, `progress*.tsx`, `results.tsx`, and `SpotlightCard` (`eligibleGames()`).
- **QA & Provenance Tooling:** Update `scripts/qa/artifact-integrity.mjs` to read committed tree blobs via `git show <sha>:<path>`, update `scripts/android/install.sh` to verify installed APK SHA-256, and strengthen `scripts/validate-provenance.mjs` with behavior/helper golden checks.

## Risks & Mitigations
- **Schema compatibility:** Test direct fresh-open, v13-legacy→v16 upgrade, rollback-on-fault, and backup round-trip across both Node `better-sqlite3` and native Android SQLite.
- **Rating discontinuity:** Preserve all historical rows and document the v2 transition transparently in Progress; verify constant-skill convergence and Easy non-increase via property tests.
