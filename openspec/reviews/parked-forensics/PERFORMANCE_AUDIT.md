# Performance & Scalability Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Architecture Audit](ARCHITECTURE_AUDIT.md) · [Repository Inventory](Inventory.md)

**Audited Baseline:** `cad27da3`. Measurements combine direct file/bundle inspection, clean `expo export --platform web` build profiling, controlled Node SQLite benchmarks, and algorithmic complexity analysis. **Physical mobile FPS, GPU memory, battery draw, and native Hermes heap profiles are NOT VERIFIED** (no native build/device run exists for `743c75ae`–`33bbd387`).

---

## 1. Asset Footprint, Bundle Bloat & Corrupt Media Format

### PERF-01 | High | High | JPEG bytes in `app-icon.png` and 8.71 MB unoptimized world assets
- **Verified directly on `cad27da3` (`apps/mobile/assets/` = `11.05 MB` / `80` files; `expo export --platform web` = `17.7 MB` / `18,555,391 B`):**
  1. **Corrupt extension + byte-for-byte duplicate (`492,290 B × 2`):**
     - `apps/mobile/assets/branding/app-icon.png` (`492,290 B`) begins with **JPEG magic bytes `ffd8ffe0`** despite its `.png` extension and is **byte-for-byte identical** (`Buffer.equals === true`) to `apps/mobile/assets/world/app-icon-game.jpg`.
     - Risk: App Store / Play Console / Gradle PNG icon validators reject JPEG-encoded `.png` files, and the app ships the same 480.8 KB image twice.
  2. **Unoptimized `assets/world/` (`8.71 MB` across 15 JPEGs — `78.8%` of all app assets):**
     - `realm-speed.jpg`: `903.7 KB` (`0.88 MB`), `realm-math.jpg`: `0.66 MB`, `realm-logic.jpg`: `0.64 MB`, `realm-spatial.jpg`: `0.59 MB`, `realm-language.jpg`: `0.59 MB`, `realm-attention.jpg`: `0.58 MB`, `env-sanctuary-day.jpg`: `0.57 MB`, `relic-vault-chest.jpg`: `0.57 MB`, `env-arcade-arena.jpg`: `0.56 MB`, `realm-memory.jpg`: `0.56 MB`, `realm-flexibility.jpg`: `0.55 MB`, `env-observatory-dark.jpg`: `0.54 MB`, `env-daylight-world.jpg`: `0.50 MB`.
     - Every `1024×1024` JPEG decodes to **~4 MiB uncompressed RGBA** in GPU/RAM even when rendered as a `36×36` icon or `102dp` tile background (`brio/artwork.ts:13-33` statically requires all 15 JPEGs).
  3. **Web export payload (`npx expo export --platform web`, verified clean exit 0):**
     - Total exported output: **`17.7 MB`** (`18,555,391 B`).
     - Main synchronous JS entry bundle (`_expo/static/js/web/entry-*.js`): **`4.57 MB`** (uncompressed) before first interactive paint, plus `0.59 MB` `wa-sqlite.wasm` and 43+ lazy game chunks (`30–69 KB` each).
  4. **Legacy Atelier assets (~`540 KB`):** `assets/game-covers/` (`35` PNGs + `inventory.json`, `435 KB`) are unused by Brio Worlds (`GamePreviewStage` replaced them); `assets/artwork/` (`9` PNGs, `125 KB`) are only loaded on unmigrated Atelier `progress-*` routes (`workout-assembly.png` has zero Brio callers).

---

## 2. Database Query Storms, Rendering & Scaling Hazards

### SYS-04 | Medium | High | Duplicate mount SQLite storms, unshared journal reads, and non-virtualized Worlds grid
*(Extended from `b2e9341d` with newly discovered mount double-fetch cascade across 7 routes)*

- **Unshared `useBrioJournal()` across all 5 tabs (`brio/data.ts:74-160`):**
  - Every dock destination (`today`, `games`, `stats`, `you`, `blitz`) independently mounts `useBrioJournal()` with local component state and no shared cache. Every tab focus triggers **10 parallel SQLite queries** (including unbounded `getCount`, `getGameIdCounts`, `getTotalXp`, `getDistinctActivityDates`, 91-day `getDailySessionCounts`, `listRecent(60)`) + `collectClaimableRewards(db)` + `refreshProgression(db)` — even on Blitz (which needs 3 profile keys) and Worlds (which doesn't need daily counts, streaks, or rewards inbox).
- **2× Duplicate Initial-Mount Fetch Cascade across 7 Active Routes (`ARCH-05`):**
  - `brio/data.ts:149-160`, `app/game-detail/[id].tsx:129-140`, `app/results.tsx:160-174`, and all four `app/progress-{detail,activity,domain,game}.tsx` screens combine `useDbData(..., [refreshKey])` with an unguarded `useFocusEffect(() => setRefreshKey(k => k + 1))` (unlike `app/data-management.tsx:196-202`, which uses `hasFocusedRef`).
  - On initial mount, `useDbData` executes batch #1 (`refreshKey = 0`), then `useFocusEffect` bumps `refreshKey = 1` in the same commit, immediately launching an identical batch #2. JS `cancelled` ignores batch #1's result but **cannot abort SQLite execution** — firing **20+ SQLite queries** on every fresh tab mount.
- **Measured history-scaling baseline (in-memory Node SQLite, 6 of 10 `brio/data.ts` reads only):**
  - `1,000` sessions (42 distinct dates): median `2.15 ms` (`2.05–3.80 ms`)
  - `5,000` sessions (209 distinct dates): median `7.07 ms` (`6.13–10.82 ms`)
  - `20,000` sessions (834 distinct dates): median `21.08 ms` (`20.42–22.41 ms`)
  - Linear growth with lifetime history despite fixed 60-row `listRecent` limit (excludes the other 4 queries, progression sync, inbox scan, disk I/O, and native RN bridge serialization).
- **Non-virtualized 43-tile Worlds `ScrollView` (`brio/screens/games-screen.tsx:250, 884-907`):**
  - Eagerly mounts all **43 `GameCartridgeTile`s + 43 `GamePreviewStage` SVG/View subtrees + 57 high-res `<Image>` elements** in one `ScrollView` rather than `FlatList`/`FlashList`.
  - *Verified mitigation:* `GamePreviewStage` (`brio/game-previews.tsx:9-10, 3056`) runs **0 timers/animations** while `active === false` (hover or long-press gates animation), so idle CPU timer overhead is zero — the cost is initial mount tree + bitmap decode memory.
- **Continuous idle animations:** `WorldBackdrop` (`brio/components.tsx:108-133`) runs an infinite 7.6s `Animated.loop` over 8 SVG motes on every Brio screen (note: `AMBIENT_MOTES[].delay` lines `78-87` is unused), alongside `FloatingBob` and `TodayPulseRing`, ignoring OS Reduce Motion (`UX-02`).

### PERF-02 | Medium | High | Unbounded spread in analytics overflows JS call stack on large histories
- **Files:** `analytics/difficulty-progression.ts:83` (`peak: Math.max(...values)`); `analytics/trend-summary.ts:97-98` (`minimum: Math.min(...values)`, `maximum: Math.max(...values)`); `analytics/queries.ts:32` (`ALL_SESSIONS_LIMIT = 1_000_000`).
- **Mechanism:** Passing an unbounded session-derived `values` array as variadic arguments to `Math.max`/`Math.min` exceeds JS engine argument-stack limits (~32k–65k in Hermes, ~125k in V8), throwing `RangeError: Maximum call stack size exceeded` well below the `1_000_000` contract (unlike `game-insights.ts:119` and `rolling-windows.ts:94`, which iterate safely in loops).

### SYS-11 | Medium | High | Unmemoized `useGameSession` object causes 20Hz web `keydown` listener churn
*(Adversarially refined from High → Medium: Echo Pulse 32ms timer-thrash claim falsified because its 32ms interval only mutates `Animated.Value` with zero `setState`; 20Hz web `keydown` churn confirmed)*
- **Files:** `components/game-host/use-game-session.ts:264-332`; `games/attention-flanker-arrows/screen.tsx:107, 878-895, 1057-1077`; `games/speed-symbol-match/screen.tsx:78, 623-632, 654-687`.
- **Mechanism:** `useGameSession()` returns a fresh object literal every render despite its methods being `useCallback`-memoized. In **Beacon Drift** and **Current Match**, a 50ms `useGameInterval` dispatches state ticks at 20Hz, regenerating `session` → `handleDirection`/`handleAnswer` → detaching and re-attaching `window.addEventListener('keydown', ...)` **20 times per second** on web. In **Echo Pulse**, incidental re-renders (viewport resize, theme change) tear down and recreate beat timers unnecessarily.

### Cross-Referenced Algorithmic & Storage Scaling Risks
- **`W-02` (Medium):** Daily workout generation iterates day-by-day from `2026-01-01` (`353` RNG creations in Dec 2026 → `4,006` in Dec 2036), affecting new installs, returning players after gaps, AND rated players on Shuffle/reroll ([Assumptions.md](Assumptions.md#w-02--medium--high--daily-plan-generation-cost-grows-with-calendar-age)).
- **`P2-14` (Low):** `sessionsForInstances` and `findSessionOwningWorkoutProvenance` omit `json_valid(raw_result_json)`, bypassing the Schema v16 expression index ([DB.md](DB.md#p2-14--low--high--workout-provenance-queries-bypass-schema-v16-expression-index)).
- **Web full-image snapshot writes (`DB.md` / `Systems.md`):** `db/adapters/expo.web.ts` serializes the entire SQLite binary blob to IndexedDB on every write (including no-op `INSERT OR IGNORE` in `ensureProfile`), scaling write cost with total database size.
- **Unused native C++ build overhead (`REL-02`):** `react-native-reanimated@4.5.1`, `react-native-worklets@0.10.1`, and `react-native-gesture-handler@2.32.0` are compiled into native Android/iOS binaries despite zero imports in `apps/mobile/src/`.
