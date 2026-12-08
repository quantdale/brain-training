# Tasks — 081-core-integrity-and-data-foundations

- [x] 1.1 Promote Proposed ADR-0009 to `docs/adr/0009-calibrated-ratings-workout-membership-and-tombstones.md` upon Gate A approval and align constitution notes.
- [x] 1.2 Implement serialized command-queue boundary, `previewImport` read isolation, fail-closed rollback handling, and in-transaction workout/streak evidence checks (`PR-05`).
- [x] 1.3 Add schema v16 indexed workout provenance lookup removing `LIMIT 500`, fix equal-timestamp rating chart tie-breaking (`domain-insights.ts:103-105`), and add migration/deep-history tests (`PR-09`, `PR-12`).
- [x] 1.4 Update Merge preview to report per-kind streak-inventory conflict behavior truthfully (`PR-11`), surface forward-compat unknown-field notices, and clean up app-owned `pickBackupFile` cache copies (`PR-24`).
- [x] 1.5 Implement `RETIRED_GAME_METADATA` + `resolveGameMetadata(gameId)` vs `getPlayableGames()` and update `progression/sync.ts`, `progress*.tsx`, `results.tsx`, and `SpotlightCard` (`AT-14`).
- [x] 1.6 Implement calibrated Rating Engine v2 (`ratingEngineVersion = 2`) with convergence/monotonicity/Easy-cap property tests and real weighted daily workout membership (`workoutEngineVersion = 4`) (`PR-13`, `PR-08`).
- [x] 1.7 Wire visible effects for equipped `accent` & `celebration` cosmetics, fix `SpotlightCard` difficulty/eligibility, and fix `'milestone:<id>'` reward-history label mapping (`PR-21`).
- [x] 1.8 Bind `scripts/qa/artifact-integrity.mjs` to resolved Git commit trees, add post-install APK digest verification + fake-ADB negative tests to `scripts/android/install.sh`, and add behavior-level provenance checks (`PR-14`, `PR-22`, `PR-23`).
- [x] 1.9 Run `node scripts/generate-spec-store.mjs` atomically with the first approved Phase B commit introducing `081`–`087` so `spec-store-generated-check` stays green in CI, then run targeted & full source gates (`typecheck`, `eslint`, Jest DB/portability/rating/workout/progression suites, Node QA suites, `validate-repo-state`, `generate-spec-store --check`).
