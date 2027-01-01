# Durable Project State

> **Status: VALIDATED (2027-01-01, post-Campaign 091).** The UI refinement is complete for local checks and Expo Web. Native runtime qualification remains outstanding.

## Authoritative campaign state

**Active campaign:** none
**Last campaign:** `091-adaptive-ui-refinement`
**Last campaign status:** VALIDATED

## Campaign 091 — Adaptive UI refinement (2027-01-01)

The five tabs, 94 games, artwork, scoring, progression, routes, schema and backup format remain in place. Worlds now filters random selection and shows game-specific cover art when a matching animation is unavailable. Compact controls, practice feedback, paused and exit states, history labels and local backup messages were verified in Chromium. See [validation](VALIDATION.md) and the [audit map](../openspec/changes/091-adaptive-ui-refinement/audit-map.md). Proposed Campaign 2 remains deferred.

## Verified Engineering-Harness & Verification Upgrade (2026-12-27)

- **Static Guardrails & Architectural DAG:** Expanded `apps/mobile/plugins/eslint-guardrails.js` and `apps/mobile/eslint.config.js` with full-`src/` `guardrails/module-boundaries` (pure domain engine isolation + Brio shell isolation), `guardrails/no-raw-timers` (monotonic `.agent/timer-budget.json`), and `guardrails/no-raw-use-effect` (monotonic `.agent/effect-budget.json`), backed by `scripts/validate-guardrail-budgets.mjs` (`--check`, `--ratchet`, `--self-test`, CI monotonic base-ref enforcement).
- **Studio Game Runner Primitives:** Added `apps/mobile/src/components/game-host/studio-runner.ts` (`useStudioReducer`, `useStudioTutorialAutoOpen`, `useStudioFeedbackMotion`, `useStudioSessionFinalize`, `useWebKeydown`) and migrated `math-ratio-mix` and `speed-vowel-sprint` to `0` raw `useEffect`s (`-193` net boilerplate lines).
- **100% Catalog Property-Based Testing:** Added `apps/mobile/tests/unit/all-games-property.test.ts` (determinism, pause-invariance, NaN-freedom, and `[0, 1]` scoring bounds across all **94/94 active games** + 200-trial adaptive staircase PBT) and `apps/mobile/tests/unit/domain-invariants-pbt.test.ts` (`SessionLifecycle`, `packVersion/unpackVersion`, `seen-items` LRU).
- **Runtime Verification, Statecharts, Scoped TLA+, & Resource Budgets:** Added `scripts/qa/feature-map.json` + `scripts/qa/verify-app.mjs` (validated inside `validate-runtime-qa-contract.mjs`), `scripts/qa/export-statecharts.mjs` generating `docs/STATECHARTS.md`, scoped TLA+ specifications under `docs/formal/` (`session-lifecycle.tla`, `backup-sync.tla`, `daily-rhythm.tla`), `scripts/validate-markdown.mjs`, and `scripts/validate-budgets.mjs` (`.agent/resource-budgets.json`, checked in `check-fast.mjs` and `app-ci.yml`). Reconciled stale docs (`GOAL.md`, `KNOWN_ISSUES.md`, `GAME_SDK.md`, `VALIDATION.md`) and replaced stale `JEST_WORKER_ID` suppression in `src/sdk/perf.ts`.

## Verified Campaign 090 Expansion (94 Active Games + 20 Retired Tombstones)

- **16 new Studio games added (2 per cognitive realm across all 8 realms, zero tombstone ID collisions; active catalog expanded 78 → 94):**
  - **Memory (+2 → 13):** `memory-spatial-order` (Lantern Order), `memory-story-facts` (Chronicle Recall)
  - **Attention (+2 → 12):** `attention-change-flicker` (Flicker Watch), `attention-number-hunt` (Twin Digits)
  - **Speed (+2 → 10):** `speed-color-match-fast` (Chroma Flash), `speed-vowel-sprint` (Letter Surge)
  - **Math (+2 → 13):** `math-ratio-mix` (Potion Ratio), `math-median-mean` (Balance Point)
  - **Language (+2 → 10):** `language-compound-forge` (Word Forge), `language-prefix-sense` (Affix Shift)
  - **Logic & Problem Solving (+2 → 13):** `logic-set-trio` (Prism Trio), `logic-rank-order` (Order Clues)
  - **Flexibility (+2 → 11):** `flexibility-odd-even-rule` (Parity Flip), `flexibility-go-reverse` (Reverse Trail)
  - **Spatial (+2 → 12):** `spatial-compass-turn` (Bearing Drift), `spatial-slice-view` (Cross Section)
- **Full convergence & quality bar:** Real dynamic adaptive staircases (`@/sdk/adaptive`), live `challengeRating` persistence via `persistStudioGameSession`, interactive `<TutorialFrame>` tutorials, dev-only `<QaPanelShell>`, 32 new colocated engine/screen Jest suites (223 new module tests; +415 total assertions across full suite), 16 new `GAME_IDENTITIES` entries, 16 new Brio taglines/previews, 16 unique deterministic 512×320 SVG cover PNGs (94 covers, 1,030.8 KB total / 11.0 KB avg), regenerated `registry.generated.ts`, raised Jest signal floors (`700 suites / 7,800 tests`), and live headless Playwright verification of all 16/16 new games (`94 games`, `0` broken covers, `0` console/page errors, `0` horizontal overflow at `360×640` across 8 sampled realms, full `math-ratio-mix` play-to-Results + IndexedDB reload persistence verified).

## Verified Campaign 089 Expansion (78 Active Games + 20 Retired Tombstones)

- **32 new Studio games added (4 per cognitive realm across all 8 realms, zero tombstone ID collisions; active catalog expanded 46 → 78):**
  - **Memory (+4 → 11):** `memory-word-list` (Scroll Recall), `memory-missing-item` (Vanished Relic), `memory-color-chord` (Chime Sequence), `memory-path-trace` (Lantern Maze)
  - **Attention (+4 → 10):** `attention-letter-cancel` (Glyph Sweep), `attention-rapid-count` (Flash Census), `attention-spot-diff` (Twin Murals), `attention-focus-filter` (Noise Gate)
  - **Speed (+4 → 8):** `speed-pair-snap` (Snap Pairs), `speed-high-low` (Tide Surge), `speed-mirror-tap` (Dual Key), `speed-category-dash` (Word Rush)
  - **Math (+4 → 11):** `math-percent-tip` (Split & Tip), `math-clock-delta` (Chrono Dial), `math-factor-craft` (Prime Split), `math-unit-convert` (Measure Craft)
  - **Language (+4 → 8):** `language-odd-word` (Intruder Word), `language-root-craft` (Root Weaver), `language-grammar-polish` (Syntax Craft), `language-idiom-sense` (Proverb Lantern)
  - **Logic & Problem Solving (+4 → 11):** `logic-venn-probe` (Set Rings), `logic-syllogism-check` (Logic Gate), `logic-matrix-pattern` (Raven Tiles), `logic-circuit-switch` (Relay Forge)
  - **Flexibility (+4 → 9):** `flexibility-size-value` (Size Clash), `flexibility-sign-swap` (Operator Flip), `flexibility-mirror-keys` (Polarity Swap), `flexibility-category-shift` (Facet Shift)
  - **Spatial (+4 → 10):** `spatial-tangram-fit` (Silhouette Fit), `spatial-shadow-cast` (Shadow Cast), `spatial-angle-match` (Compass Wedge), `spatial-path-mirror` (Symmetry Trace)
- **Full convergence & quality bar:** Real dynamic adaptive staircases (`@/sdk/adaptive`), live `challengeRating` persistence via `persistStudioGameSession`, interactive `<TutorialFrame>` tutorials, dev-only `<QaPanelShell>`, 64 new colocated engine/screen Jest suites (448 new module tests; +832 total assertions across full suite), 32 new `GAME_IDENTITIES` entries, 32 new Brio taglines/previews, 32 unique deterministic 512×320 SVG cover PNGs (78 covers, 875.8 KB total), regenerated `registry.generated.ts`, raised Jest signal floors (`668 suites / 7,380 tests`), and live headless Playwright verification of all 32/32 new games (`78 games`, `0` broken covers, `0` console/page errors, `0` horizontal overflow at `360×640` across 8 sampled realms, full `spatial-angle-match` play-to-Results + IndexedDB reload persistence verified).

## Verified Campaign 088 Expansion (46 Active Games + 20 Retired Tombstones)

- **16 new Studio games added (2 per cognitive realm across all 8 realms, zero tombstone ID collisions):**
  - **Memory (+2 → 7):** `memory-digit-span` (Vault Digits), `memory-card-flip` (Lantern Pairs)
  - **Attention (+2 → 6):** `attention-dual-signal` (Twin Beacons), `attention-trail-connect` (Starlight Trail)
  - **Speed (+2 → 4):** `speed-parity-dash` (Parity Dash), `speed-arrow-reflex` (Current Compass)
  - **Math (+2 → 7):** `math-fraction-compare` (Ratio Scales), `math-make-sum` (Sum Forge)
  - **Language (+2 → 4):** `language-synonym-snap` (Word Kin, 120 curated items + seen-items LRU), `language-analogy-bridge` (Analogy Arch, 108 curated items + seen-items LRU)
  - **Logic & Problem Solving (+2 → 7):** `logic-balance-scale` (Brass Scales, Cramer's-rule unique solver), `logic-truth-knights` (Oracle Gate, exhaustive 2^N truth-table verifier)
  - **Flexibility (+2 → 5):** `flexibility-number-letter` (Glyph Shift, Rogers-Monsell switch-cost telemetry), `flexibility-simon-arrow` (Echo Shift, Simon interference ms)
  - **Spatial (+2 → 6):** `spatial-cube-net` (Origami Box, all 11 valid 3D cube nets), `spatial-block-count` (Isometric Stacks, gravity/visibility-verified isometric towers)
- **Full convergence & quality bar:** Real dynamic adaptive staircases (`@/sdk/adaptive`), live `challengeRating` persistence via `persistStudioGameSession`, interactive `<TutorialFrame>` tutorials, dev-only `<QaPanelShell>`, 32 new colocated engine/screen Jest suites (211 new tests), 16 new `GAME_IDENTITIES` entries, 16 new Brio taglines/previews, 16 unique deterministic 512×320 SVG cover PNGs (46 covers, 543 KB total), regenerated `registry.generated.ts`, raised Jest signal floors (`605 suites / 6,550 tests`), and live Playwright verification of all 16/16 new games (`0` console/page errors, `0` broken covers, `0` horizontal overflow at `360×640`, IndexedDB persistence verified).

## Verified Campaign 081 Baseline (30 Active Games + 20 Retired Tombstones)

- **Owner-locked product direction (2026-12-21):**
  - Direction B — Curated Tactile Game-World (**Brio**: keep Monument Valley gouache warmth & isometric fortress mark; drop RPG jargon and F2P bribe bloat).
  - Staged catalog prune **43 → 30** shipped in Phase 1C (22 classic + 8 studio active games; 20 total retired/merged tombstones in `apps/mobile/src/registry/retired.ts`).
  - Current UI remains the 5-tab Brio shell (`Quest · Blitz · Worlds · Atlas · Camp`) across 8 realms (with `Attention` secondary-tag skew removed). Target 3-tab IA collapse (`Today · Games · Progress`) + coin/XP/cosmetic UI purge remain deferred to proposed Campaign 2.
- **Phase 1A — COMPLETE & VERIFIED (2026-12-21):**
  - `1A-1`: Re-encoded `app-icon.png` as true 1024×1024 RGB PNG and unified `adaptive-foreground.png`, `adaptive-monochrome.png`, `splash-mark.png`, `favicon.png` under the fortress mark (`app.json` Android adaptive bg `#14234A`).
  - `1A-2`: Fixed upstream 6-vs-8-arg Emscripten `sqlite3_deserialize` ABI bug in `expo.web.ts` (`wa-sqlite.wasm`), added fail-closed IDB restore/recovery, FK enforcement, `TransactionScopeRegistry` parity, real Web Blob/file-picker backup transport, and cleaned stale `"Profile"` / dev-CLI copy.
  - `1A-3`: Achieved WCAG AA ≥ 4.5:1 across all Brio primary/semantic/realm/disabled CTAs & floating dock (`contrast.ts` guarded), pulled Home CTA above floating dock on `390×844` & `360×640`, unified OS Reduce Motion (`useReducedMotionSetting()`), set `playsInSilentMode: false` + `mixWithOthers`, added 1-tap `44×44` Worlds preview button + `accessibilityActions` + 450ms hold, and wired `db.favorites` filter.
  - `1A-4`: Fixed all 6 P0/P1 live viewport/truncation/contrast/SVG-DOM defects (`logic-deduction-table`, `spatial-mental-rotation`, `memory-grid-recall`, `math-value-ordering`, `flexibility-must-sort`, `attention-visual-search`).
  - `1A-5`: Verified green on Expo Web (`390×844` & `360×640`, 0 console errors, full 4-leg workout + IndexedDB reload PASS) and Native Android AVD (`change7api35` release APK, 0 crashes/fatal exceptions).
- **Phase 1B — COMPLETE & VERIFIED (2026-12-21):**
  - `1B-1`: Added shared `src/sdk/adaptive.ts` (`2-up/1-down`, `3-up/1-down`, cross-session warm start), enabled live `challengeRating` persistence in `studio-persist.ts`, fixed Rating v2 in-place (`DIFFICULTY_RATING_CEILING` capping Normal at 1150 + >14d inactivity K-widening wired into `src/db/rating.ts`), and unified Mind Atlas to canonical **`Skill Rating`** with responsive radar and `"How Practice & Ratings Work"` explainer.
  - `1B-2`: Replaced all 6 fake-adaptive Studio games with real dynamic staircases, wired live `challengeRating` persistence across all 8 Studio games, switched key timed Studio buttons to `onPressIn`, surfaced `flankerEffectMs`/`decoyCorrectCount`/`tag.breakdown`, removed `Mirror Mosaic` `progressionFloor` & 6×6 hitSlop overlap, bumped provenance & regenerated `registry.generated.ts`.
  - `1B-3`: Fixed Workout Shuffle V4→V1/V2 downgrade (free unlimited V4 shuffle + 7-day domain exposure damper), exposed Quick (2) / Classic (4) toggle, defaulted launches to `adaptive`, wired real `computeMastery()` stars, wired multi-leg Quest Packs, and resolved all 4 Native Android baseline follow-ups (Fabric `iconCapsule` borderWidth, 20 Android `mipmap-*` launcher WebPs synced to fortress mark, legacy primary terracotta `Button` contrast ≥4.94:1, `useSafeIsFocused()` pausing inactive-tab `Animated.loop`s).
  - `1B-4`: Unified Peak-End `<GameResults>` (single reward card, `Retry Save`, honest Score vs Accuracy, warm off-day copy, `"In the Challenge Zone"` badge), gated `<LegCompleteBeat>` confetti to ≥0.65, passed live `streakDays` on workout completion (removed clashing Atelier toast), added Compassionate Rhythm (3 AM rollover + automatic earned Grace Day + permanent `Lantern Keeper`), multi-leg Quest Pack runner, and zero-survey **Day-1 Golden Trio**.
- **Phase 1C & Closeout Hardening — COMPLETE & VERIFIED (2026-12-21):**
  - `1C-1`: Executed all 3 merges (`attention-odd-one-out` → `attention-visual-search`, `spatial-coordinate-turn` → `spatial-grid-nav`, `flexibility-task-switch` → `flexibility-must-sort`), retired 13 merged/cut games via `RETIRED_GAME_METADATA` tombstones (`43 → 30`), stripped gratuitous `Attention` secondary tags across 16 non-Attention games, and regenerated `registry.generated.ts` and `30` game covers (removing 13 orphaned retired PNGs).
  - `1C-2`: Closed P0 scoring exploits (`speed-order-sweep`, `speed-symbol-match`, `memory-grid-recall`, `memory`, `blitz-screen`), fixed `flexibility-color-stroop` Red/Green CVD (`● ▲ ■ ◆` symbols + `onPressIn` + per-trial RT + Interference ms), fixed `flexibility-card-sort` (`1800ms` discovery hold + `switchEvery >= 3` + Perseverative Errors), and fixed dead procedural generators in `math-fast-math` & `math-equation-builder`.
  - `1C-3`: Added shared deterministic `src/sdk/seen-items.ts` LRU deck (exported from `@/sdk` and hydrated at bootstrap via `src/bootstrap/seen-items-storage.ts`), expanded `language-brevity-trim` (`48 → 210` sentences) and `logic-word-connections` (`48 → 168` categories).
  - `1C-4` & Closeout: Closed the 0-test Studio gap (8/8 Studio games carry colocated Jest suites), fixed `math-deal-hunter` reveal-timer `resetKey`, fixed `setRitualLength` async SQLite race, hardened retired-game route/workout/history preservation, repaired Web IDB sync-throw caching in `file-transport.ts` & `expo.web.ts`, expanded Web IDB & `expo.web.ts` branch coverage, updated QA coverage contracts for the 30-game catalog, calibrated `jest-skip-allowlist.json` floors honestly, and restored `apps/mobile/src/brio/**` protection in `.agent/task-ownership.json`.

## Proposed Future Work (NOT Active — Awaiting Explicit Owner Approval)

- **Proposed Campaign 2 (IA Consolidation, Warm Retention & Inclusivity):** 3-tab IA collapse (`Today · Games · Progress`), Settings gear + demoted Blitz, Warm Keepsakes & Daily Stamp Archive (removing coin/XP/cosmetic UI), unified 3 AM DB daily calendar rollover, Color Stroop Guided Practice CVD symbols, `360×640` Atlas `Language` pill polish, and native iOS / TalkBack / VoiceOver / physical device qualification. **Not authorized to execute until the owner explicitly approves Campaign 2.**

## Historical ledger

All superseded pre-resumption entries (2026-12-15 parking record, 2026-12-08 Atelier `081`–`087` closeout, WP-00..04, Campaign 080/079/078) are preserved in [`.agent/archive/STATE-history-2026-12.md`](archive/STATE-history-2026-12.md) and [`docs/PARKED.md`](../docs/PARKED.md).
