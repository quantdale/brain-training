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
- **In progress:** Phase 1C (43→30 staged prune + 3 merges, P0 scoring exploits / Stroop CVD / Card Sort / dead Math generators, verbal content expansion + LRU, and colocated Studio Jest suites).

## Historical ledger

All superseded pre-resumption entries (2026-12-15 parking record, 2026-12-08 Atelier `081`–`087` closeout, WP-00..04, Campaign 080/079/078) are preserved in [`.agent/archive/STATE-history-2026-12.md`](archive/STATE-history-2026-12.md) and [`docs/PARKED.md`](../docs/PARKED.md).
