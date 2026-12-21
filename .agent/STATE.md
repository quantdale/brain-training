# Durable Project State

> **Status: ACTIVE (Resumed 2026-12-21 — Day Mode).** Canonical operational record: [`docs/PARKED.md`](../docs/PARKED.md).

## Authoritative campaign state

**Active campaign:** `081-daily-ritual-trust-rescue`
**Last campaign:** `080-native-product-quality`
**Last campaign status:** SUPERSEDED

## Campaign 081 — Daily Ritual, Trust & First-Impression Rescue (Active, Day Mode)

- **Owner-locked product direction (2026-12-21):**
  - Direction B — Curated Tactile Game-World (**Brio**: keep gouache warmth & fortress mark; drop RPG jargon and F2P bribe bloat).
  - Staged catalog prune **43 → 30** in Phase 1C (10 retirements + 3 merges), revisiting ~20–22 before Campaign 3.
  - Target 3 tabs (`Today · Games · Progress`) + Settings gear & demoted wired Blitz (IA collapse in Campaign 2); keep 8 realms in Campaign 1 (fix `Attention` secondary-tag skew).
  - Warm Keepsakes + Daily Stamp Archive motivation model (Compassionate Rhythm + real Mastery in Phase 1B; coin/XP/cosmetic UI removal in Campaign 2).
- **Phase 1A — COMPLETE & VERIFIED (2026-12-21):**
  - `1A-1`: Re-encoded `app-icon.png` as true 1024×1024 RGB PNG and unified `adaptive-foreground.png`, `adaptive-monochrome.png`, `splash-mark.png`, `favicon.png` under the Monument Valley fortress mark (`app.json` Android adaptive bg `#14234A`).
  - `1A-2`: Root-caused and fixed upstream 6-vs-8-arg Emscripten `sqlite3_deserialize` ABI bug in `expo.web.ts` (`wa-sqlite.wasm`), added fail-closed IDB restore/recovery, FK enforcement, `TransactionScopeRegistry` parity, real Web Blob/file-picker backup transport, and cleaned stale `"Profile"` / dev-CLI copy.
  - `1A-3`: Achieved WCAG AA ≥ 4.5:1 across all Brio primary/semantic/realm/disabled CTAs & floating dock (`contrast.ts` guarded), pulled Home CTA above floating dock on `390×844` & `360×640`, unified OS Reduce Motion (`useReducedMotionSetting()`), set `playsInSilentMode: false` + `mixWithOthers`, added 1-tap `44×44` Worlds preview button + `accessibilityActions` + 450ms hold, and wired `db.favorites` filter.
  - `1A-4`: Fixed all 6 P0/P1 live viewport/truncation/contrast/SVG-DOM defects (`logic-deduction-table`, `spatial-mental-rotation`, `memory-grid-recall`, `math-value-ordering`, `flexibility-must-sort`, `attention-visual-search`).
  - `1A-5`: Verified green on Expo Web (`390×844` & `360×640`, 0 console errors, full 4-leg workout + IndexedDB reload PASS) AND **first-ever Native Android AVD baseline** (`change7api35`, release APK, 0 crashes/fatal exceptions across all tabs + Grid Recall). Captured 4 native-only follow-ups (RN Fabric `iconCapsule` `borderWidth`, Android `mipmap-*` sync, legacy `Button` terracotta contrast, inactive-tab `Animated.loop`) folded into Phase 1B.
- **Phase 1B — COMPLETE & VERIFIED (2026-12-21):**
  - `1B-1`: Added shared `src/sdk/adaptive.ts` (`2-up/1-down`, `3-up/1-down`, cross-session warm start), enabled live `challengeRating` persistence in `studio-persist.ts`, fixed Rating v2 in-place (`DIFFICULTY_RATING_CEILING` capping Normal at 1150 + >14d inactivity K-widening wired into `src/db/rating.ts`), and unified Mind Atlas to canonical **`Skill Rating`** with responsive radar and `"How Practice & Ratings Work"` explainer.
  - `1B-2`: Replaced all 6 fake-adaptive Studio games with real dynamic staircases, wired live `challengeRating` persistence across all 8 Studio games, switched key timed Studio buttons to `onPressIn`, surfaced `flankerEffectMs`/`decoyCorrectCount`/`tag.breakdown`, removed `Mirror Mosaic` `progressionFloor` & 6×6 hitSlop overlap, bumped provenance & regenerated `registry.generated.ts`.
  - `1B-3`: Fixed Workout Shuffle V4→V1/V2 downgrade (free unlimited V4 shuffle + 7-day domain exposure damper), exposed Quick (2) / Classic (4) toggle, defaulted launches to `adaptive`, wired real `computeMastery()` stars, wired multi-leg Quest Packs, and resolved all **4 Native Android baseline follow-ups** (Fabric `iconCapsule` borderWidth, 20 Android `mipmap-*` launcher WebPs synced to fortress mark, legacy primary terracotta `Button` contrast ≥4.94:1, `useSafeIsFocused()` pausing inactive-tab `Animated.loop`s).
  - `1B-4`: Unified Peak-End `<GameResults>` (single reward card, `Retry Save`, honest Score vs Accuracy, warm off-day copy, `"In the Challenge Zone"` badge), gated `<LegCompleteBeat>` confetti to ≥0.65, passed live `streakDays` on workout completion (removed clashing Atelier toast), added Compassionate Rhythm (3 AM rollover + automatic earned Grace Day + permanent `Lantern Keeper`), multi-leg Quest Pack runner, and zero-survey **Day-1 Golden Trio**.
- **Phase 1C — COMPLETE & VERIFIED (2026-12-21):**
  - `1C-1`: Executed all 3 merges (`attention-odd-one-out` 64-SVG anomalies → `attention-visual-search`, `spatial-coordinate-turn` 8-way/multi-step + `>=44dp` + spatial SFX → `spatial-grid-nav`, `flexibility-task-switch` `switchCostMs` → `flexibility-must-sort`) and retired 13 merged/cut games via `RETIRED_GAME_METADATA` tombstones (`43 → 30`), stripped gratuitous `Attention` secondary tags across 16 non-Attention games, and regenerated `registry.generated.ts` and `30` game covers cleanly.
  - `1C-2`: Closed P0 scoring exploits (`speed-order-sweep` precision gating, `speed-symbol-match` `NO`-mash precision gating + `onPressIn`, `memory-grid-recall` `bestRecall` & reachable `1.0`, `memory` `lengthProgress` denominator fix, `blitz-screen` Zen/Pause `>=3` solved gate + `onPressIn`), fixed `flexibility-color-stroop` Red/Green CVD (`● ▲ ■ ◆` symbols) + `onPressIn` + per-trial RT + Interference ms, fixed `flexibility-card-sort` `1800ms` discovery hold + `switchEvery >= 3` + Perseverative Errors, and fixed dead procedural generators in `math-fast-math` & `math-equation-builder`.
  - `1C-3`: Added shared deterministic `src/sdk/seen-items.ts` LRU deck (exported from `@/sdk`), expanded `language-brevity-trim` (`48 → 210` sentences, 70/tier + alternate trims) and `logic-word-connections` (`48 → 168` categories, 42/tier + misfiled tier fixes).
  - `1C-4`: Closed the 0-test Studio gap (8/8 Studio games now carry colocated Jest suites, +50 new tests in `1C-4` alone), fixed `math-deal-hunter` reveal-timer `resetKey`, and fixed the live `setRitualLength` async SQLite transaction race (`await db.profile.update` before `applyReroll`).
  - **Campaign 081 Milestone:** All 3 phases (1A + 1B + 1C) are complete and verified green on local CI gates (567/567 active Jest suites, 6,117/6,117 tests, 0 TS/ESLint errors, `check-fast --all` 14/14, `openspec` 223/223), Expo Web (`390×844` & `360×640`, 0 console/WASM errors), and Native Android AVD (`change7api35` release APK, 0 crashes/fatal exceptions). Ready for owner review & Campaign 2 (IA Consolidation, Warm Retention & Inclusivity).

## Historical ledger

All superseded pre-resumption entries (2026-12-15 parking record, 2026-12-08 Atelier `081`–`087` closeout, WP-00..04, Campaign 080/079/078) are preserved in [`.agent/archive/STATE-history-2026-12.md`](archive/STATE-history-2026-12.md) and [`docs/PARKED.md`](../docs/PARKED.md).
