# Proposal — 081-core-integrity-and-data-foundations

## Why

At verified baseline `7ae92739`, Wave A (`31c4e722`) and PR #2 (`57ba8361`) closed public CI APK/web uploads (`PR-01`), dependency-gate failure (`PR-02`), legacy v13→v14 upgrade stranding (`PR-03` source), silent backup overwrite (`PR-04`), and UTF-8 byte-budget mismatch (`PR-10` partial). However, critical correctness, data-integrity, progression, and tooling-evidence seams remain open (`PR-05`, `PR-09`, `PR-11`, `PR-12`, `PR-13`, `PR-14`, `PR-21`, `PR-22/23` remaining halves, `PR-24`). Additionally, safely consolidating the catalog from 42 to 35 zero-overlap games (`AT-14`) requires an append-only retired-game tombstone registry before any game is merged or retired so historical sessions, ratings, quests, achievements, and backups remain 100% intact.

## What Changes

- **Transaction Isolation & Evidence-in-Tx (`PR-05`):** Serialize independent write commands at an explicit boundary, isolate `previewImport` reads from uncommitted rows, fail closed on uncertain rollback, and move decisive workout-ownership and streak-milestone checks inside the committing transaction.
- **Indexed Workout Provenance (`PR-09`, `PR-12`):** Replace the unindexed `json_extract(... ) LIMIT 500` workout-evidence scan with an indexed lookup; fix equal-timestamp rating history tie-breaking (`domain-insights.ts:103-105`) and measure long-history query plans.
- **Backup & Merge Honesty (`PR-11`, `PR-24`):** Surface explicit per-kind streak-inventory loss in Merge preview instead of claiming lossless preservation; clean up app-owned picker cache copies (`copyToCacheDirectory`) on success/cancel/error; surface forward-compat unknown-field loss clearly.
- **Calibrated Rating Model & Real Workout Membership (`PR-13`, `PR-08` membership, Proposed ADR-0009):** Replace unbounded additive rating drift with a versioned (`ratingEngineVersion = 2`) lifetime+recency calibrated estimator preserving immutable historical rows and manual Easy non-increase; enable real weak/undertrained domain membership weighting (`workoutEngineVersion = 4`).
- **Retired-Game Tombstone Registry (`AT-14`, Proposed ADR-0009):** Introduce `RETIRED_GAME_METADATA` and split `getPlayableGames()` vs `resolveGameMetadata(gameId)` across `progression/sync.ts`, analytics/progress, results, and `SpotlightCard`.
- **Economy & QA Evidence Truth (`PR-14`, `PR-21`, `PR-22`, `PR-23`, `PR-25`):** Wire visible effects for paid `accent` & `celebration` cosmetics, fix `SpotlightCard` difficulty/eligibility, fix `'milestone:<id>'` XP history label mismatch, bind `artifact-integrity.mjs` to resolved Git commit trees, verify installed APK digest in `install.sh`, add behavior-level provenance guards, and expand CI Node fixture suite inclusion.

## Capabilities

### New Capabilities

- `core-integrity-and-tombstones`: Transactionally isolated persistence and preview reads, indexed workout provenance, honest merge/cache cleanup, calibrated lifetime+recency ratings, retired-game tombstone metadata preservation, wired cosmetics/spotlight truth, and commit-tree-bound QA evidence.
