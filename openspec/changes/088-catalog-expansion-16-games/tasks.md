# Tasks — Campaign 088: 16-Game Catalog Expansion

## Wave 1 — Memory, Attention & Speed (6 games)
- [x] `memory-digit-span` (Vault Digits): engine, screen, tutorial, QA, unit + screen tests (12/12)
- [x] `memory-card-flip` (Lantern Pairs): engine, screen, tutorial, QA, unit + screen tests (14/14)
- [x] `attention-dual-signal` (Twin Beacons): engine, screen, tutorial, QA, unit + screen tests (15/15)
- [x] `attention-trail-connect` (Starlight Trail): engine, screen, tutorial, QA, unit + screen tests (14/14)
- [x] `speed-parity-dash` (Parity Dash): engine, screen, tutorial, QA, unit + screen tests (14/14)
- [x] `speed-arrow-reflex` (Current Compass): engine, screen, tutorial, QA, unit + screen tests (12/12)

## Wave 2 — Math, Language & Logic (6 games)
- [x] `math-fraction-compare` (Ratio Scales): engine, screen, tutorial, QA, unit + screen tests (13/13)
- [x] `math-make-sum` (Sum Forge): engine, screen, tutorial, QA, unit + screen tests (12/12)
- [x] `language-synonym-snap` (Word Kin): curated 120-item bank, seen-items LRU, engine, screen, tests (18/18)
- [x] `language-analogy-bridge` (Analogy Arch): curated 108-item bank, seen-items LRU, engine, screen, tests (13/13)
- [x] `logic-balance-scale` (Brass Scales): algebraic solver engine, screen, tutorial, QA, tests (11/11)
- [x] `logic-truth-knights` (Oracle Gate): verified unique-solution Knights & Knaves engine, screen, tests (12/12)

## Wave 3 — Flexibility & Spatial (4 games)
- [x] `flexibility-number-letter` (Glyph Shift): Rogers-Monsell 2×2 switch engine, screen, tests (13/13)
- [x] `flexibility-simon-arrow` (Echo Shift): spatial Simon interference + rule-flip engine, screen, tests (15/15)
- [x] `spatial-cube-net` (Origami Box): exact 3D cube-net folding engine (11 nets), screen, tests (12/12)
- [x] `spatial-block-count` (Isometric Stacks): gravity-valid isometric voxel SVG tower engine, screen, tests (11/11)

## Convergence & Verification
- [x] Wire all 16 entries in `game-identity.tsx`, `game-previews.tsx`, and `scripts/artwork/*.mjs`
- [x] Regenerate `registry.generated.ts`, 46 cover PNGs (543 KB), `inventory.json`, and `game-cover-artwork.generated.ts`
- [x] Update catalog-size test pins (`30 → 46`) and `jest-skip-allowlist.json` suite/test floors (`605 / 6,550`)
- [x] Pass `check-fast.mjs --all --scripts-tests`, `typecheck`, `lint`, `eslint jest plugins scripts`, full `test:ci` (606/610 suites, 6,580/6,585 tests), `validate-jest-signal`, coverage floors (97/98), `openspec validate --all --strict` (225/225), and `expo export --platform web`
- [x] Verify live runtime on Expo Web via headless Playwright across all 16/16 new games (`390×844` & `360×640`)
- [x] Finalize durable state, transition campaign to `VALIDATED`, commit, and push to `origin/main`
