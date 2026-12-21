# Design: Campaign 081 — Daily Ritual, Trust & First-Impression Rescue

## Architectural Boundaries

1. **No schema-breaking DB migrations in Campaign 1:** Preserve SQLite Schema v16 and manual backup/restore compatibility. Keep retired game tombstones in `apps/mobile/src/registry/retired.ts` so historical sessions remain readable. Seen-item LRU history for verbal pools uses lightweight preferences/SQLite key-value state without breaking backup format.
2. **80/20 Scientific Upgrades (No Over-Engineering):**
   - Fix Rating v2 in-place (`src/rating/pipeline.ts`, `src/rating/composite.ts`) rather than introducing Schema v17 Glicko-2 tables.
   - Provide a single shared `src/sdk/adaptive.ts` staircase helper (`2-up/1-down` for 5–8 round games, `3-up/1-down` for 16–30 trial games) seeded from the game's most recent `challengeRating` in `game_sessions`.
3. **Preserve 5-Tab Shell Routes in Campaign 1:** Campaign 1 repairs contrast, fold, accessibility, Favorites, 1-tap preview, and daily ritual honesty inside existing routes; the 5→3 tab collapse executes cleanly in Campaign 2.
4. **Provenance & Generator Hygiene:** Whenever challenge-identity files change (`generator.ts`, `difficulty.ts`, `scoring.ts`, `content/*`, studio `engine.ts`), bump the corresponding version fields in `game.json` / `versions.ts` and validate with `node scripts/validate-provenance.mjs --check`. When retiring/merging games in Phase 1C, regenerate `registry.generated.ts` and covers via `scripts/generate-game-registry.mjs` and `scripts/artwork/generate-covers.mjs`.
5. **Runtime Verification:** Verify both Expo Web (4-leg workout completing with 0 WASM errors) and Native Android AVD (debug APK boot, screenshots, logcat, zero host-input interference).
