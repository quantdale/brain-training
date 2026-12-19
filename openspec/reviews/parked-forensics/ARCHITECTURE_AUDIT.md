# Architecture Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Correctness & Reliability](CORRECTNESS_RELIABILITY_AUDIT.md) · [Platform & Release](PLATFORM_RELEASE_AUDIT.md)

**Scope:** System architecture, module boundaries, dual design systems, routing/navigation contracts, dependency coupling, ADR alignment, dead/dormant code, and maintainability across `apps/mobile/src/` at `cad27da3`. Paths below start at `apps/mobile/src/` unless rooted at repository root.

---

## 1. Architectural Strengths (Verified Clean Foundations)

Before cataloging architectural debt, it is important to record what is genuinely well-engineered and worth preserving:
1. **Bootstrap & Failure Isolation (`bootstrap/run-bootstrap.ts`, `app/_layout.tsx`, `components/recovery/*`):** Clean separation of foundational startup stages (`database`, `catalog-registry`, `progression`) from ancillary stages (`preferences`), fail-fast routing to `StorageUnavailable` / `BootstrapRecovery`, idempotent retry, splash hold until settled, and a dependency-free root `ErrorBoundary`.
2. **Pre-Parser Deep-Link Bounding (`app/+native-intent.tsx`, `routing/raw-link-budget.ts`, `routing/route-params.ts`):** Native links are length-, control-character-, and query-entry-bounded before Expo Router's query parser, and canonical route parsers (`parseCanonicalGameId`, `parseCanonicalInstanceKey`, `parseBoundedLegIndex`, `parseCanonicalDomain`, `parseCanonicalSessionId`) enforce explicit input envelopes.
3. **Deterministic Registry & Tombstones (`registry/registry.generated.ts`, `registry/retired.ts`):** Code-generated manifest + lazy loader separation with append-only retired-game tombstones keeps historical sessions readable across catalog changes.
4. **Shared Game Lifecycle & Monotonic Timing (`sdk/rng.ts`, `sdk/timing.ts`, `sdk/version-pack.ts`, `components/game-host/timers.ts`):** Deterministic `xmur3`+`mulberry32` RNG, rollback-safe monotonic clock, order-preserving semver integer packing, epoch-bound deadline timers, and clean back-stack escape (`components/ui/back-link.tsx`, `routing/finish-workout.ts`).

---

## 2. Structural Architecture Findings

### SYS-07 | Medium | High | `/workout/[key]` bypasses the canonical route input envelope
- **Files:** `app/workout/[key].tsx:121-132, 173-174, 261` vs `routing/route-params.ts:41, 109-130`.
- **Evidence:** Every other dynamic route (`app/game/[id].tsx:113`, `app/game-detail/[id].tsx:123`, `app/results.tsx:155`, `app/progress-domain.tsx:110`, `app/progress-game.tsx:75`) validates route parameters through `@/routing/route-params`. `workout/[key].tsx` instead defines a local `decodeWorkoutKey()` that runs `decodeURIComponent(trimmed).trim()` with zero length cap and zero format check, then queries `getDb().workouts.getByDate(instanceKey)` directly.
- **Impact:** Violates the Campaign 053 route-input-envelope contract (`MAX_ROUTE_PARAM_LENGTH = 128` and `<YYYY-MM-DD>` or `<date>::<templateId>::<length>`). SQL injection is ruled out (queries are parameterized in `db/workout.ts:673-676`), but unbounded arbitrary keys reach storage queries on Web (where `+native-intent.tsx` does not run) and up to 8 KiB on native.

### SYS-08 | Medium | High | Navigation-depth contract violations in Brio tab transitions
- **Files:** `brio/screens/today-screen.tsx:412, 476, 1236`; `brio/screens/stats-screen.tsx:413, 1349`; `components/navigation-depth.ts:38-49`; `__tests__/navigation-contract.test.ts:69-70, 109`.
- **Evidence:**
  - `today-screen.tsx` invokes `router.push('/(tabs)/progress' as Href)` (lines 412, 476) and `router.push('/(tabs)/flow' as Href)` (line 1236).
  - `stats-screen.tsx` invokes `router.push('/games')` (lines 413, 1349).
  - `TOP_LEVEL_HREFS` (`components/navigation-depth.ts:38-49`) omits `/flow` and `/(tabs)/flow`.
- **Impact:** Switching tabs via in-screen CTAs pushes top-level tab routes onto the stack instead of navigating/replacing, allowing unbounded back-stack depth (violating Change 072 §4) and causing `__tests__/navigation-contract.test.ts` to fail. Worse, `LITERAL_TOP_LEVEL_PUSH` regex misses `as Href` casts.

### SYS-10 | Medium | High | Custom floating dock ignores keyboard hide and collides with `ToastHost`
- **Files:** `components/app-tabs.tsx:43-164`; `components/ui/toast.tsx:108-112`; `brio/screens/games-screen.tsx:303`.
- **Evidence:**
  1. `AppTabs` sets `tabBarHideOnKeyboard: true` (`app-tabs.tsx:149`), but supplies a custom `tabBar` (`GameFloatingDock`, `position: 'absolute', bottom: 0`) that never listens to `Keyboard` show/hide events. Focusing `games-search-input` leaves the floating dock obscuring content or riding up with Android `adjustResize`.
  2. `ToastHost` anchors toasts at `bottom: (insets?.bottom ?? 0) + Spacing.three` (12dp above bottom inset), directly overlapping the ~76dp floating dock whenever a toast fires on a tab screen (e.g., paid Shuffle error, theme persistence failure).

### Dual Design System Split & Three-Way Architecture Drift
Cross-references [REL-02](PLATFORM_RELEASE_AUDIT.md#rel-02--medium--high--three-way-reanimated-and-gesture-handler-contradiction-ships-unused-native-modules), [UX-06](UX.md#ux-06--high--high--paid-cosmetics-are-invisible-in-brio-and-never-hydrated-on-cold-start), and [UX-11](UX.md#ux-11--medium--high--three-era-visual-and-copy-collision-broken-blitz-theme-pill-and-phantom-font-weights):
- **Two parallel theme engines:** `theme/tokens.ts` + `hooks/use-theme.ts` (applies `applyAccentCosmetic`, serves legacy Atelier screens and 29 games) vs `brio/theme.ts` + `useBrioTheme()` (static `BRIO_LIGHT` / `BRIO_DARK`, ignores cosmetics, serves 5 Brio tabs + 14 games). Three routes (`progress-detail.tsx`, `progress-domain.tsx`, `progress-game.tsx`) mix both hooks in the same screen.
- **Two parallel game persistence paths:** The 35 pre-existing games construct full SDK session records with packed semver versions and `0..1` challenge ratings; the 8 new studio games bypass that via `components/game-host/studio-persist.ts` (`INT-01`–`INT-03`) and monolithic 1,400–1,766 LOC `screen.tsx` + `engine.ts` files instead of modular `generator.ts`/`reducer.ts`/`scoring.ts`/`session.ts`/`versions.ts`.
- **5-tab dock vs 4-tab Constitution §13:** `app-tabs.tsx:17-23` and `app-tabs.web.tsx:21-27` each duplicate a hardcoded 5-tab `DESTINATIONS` array (`Quest`, `Blitz`, `Worlds`, `Atlas`, `Camp`), leaving `constants/tabs.ts` (`TAB_DEFINITIONS`) orphaned with zero runtime importers.
- **Three-way Reanimated / Gesture Handler contradiction:** `AGENTS.md:219-222` disclaims first-party Reanimated, `docs/PROJECT_CONSTITUTION.md:33` + `ADR-0008` authorize first-party Reanimated 4 + Gesture Handler 2, `package.json:39-45` ships both plus `react-native-worklets`, yet `apps/mobile/src/` has **0 imports** of any of the three (and `_layout.tsx` does not mount `<GestureHandlerRootView>`).

### ARCH-12 | Low | High | Lifecycle, hydration, default-theme, and contract hygiene defects
Consolidated verified low-severity structural hygiene findings:
1. **Missing unmount guards on async animations/measurements:** `brio/components.tsx:780-792` (`ConfettiBurst` lacks effect cleanup `.stop()` and unmount guard before `setVisible(false)`), `brio/game-preview-modal.tsx:179-189` (`runCloseAnimation` lacks unmount guard), `brio/game-cartridge-tile.tsx:215-225` (`triggerLongPress` lacks unmount guard across `await measureTileRect()`).
2. **`gestureEnabled` left disabled after mid-session crash:** `components/game-host/game-host.tsx:416-418` calls `navigation?.setOptions({ gestureEnabled: !interceptBack })` with no cleanup effect restoring `gestureEnabled: true` if an `ErrorBoundary` catches a mid-session crash inside `/workout/[key]`.
3. **Web SSR color-scheme bypass:** `brio/theme.ts:14, 345` imports `useColorScheme` directly from `react-native` instead of `@/hooks/use-color-scheme`, bypassing `hooks/use-color-scheme.web.ts`'s hydration guard.
4. **`DEFAULT_THEME_ID` drift (`'light'` vs `'system'`):** `theme/registry.ts:16` hardcodes `DEFAULT_THEME_ID = 'light'`, contradicting `app.json:9` (`"userInterfaceStyle": "automatic"`), `_layout.tsx:12`, `hooks/use-theme.ts:16`, and breaking `theme/__tests__/registry.test.ts` (3/3) and `hooks/__tests__/theme-resolution.test.tsx`.
5. **Epoch-0 initial render in 4 `progress-*` screens:** `progress-detail.tsx:67`, `progress-activity.tsx:74`, `progress-domain.tsx:113`, `progress-game.tsx:78` initialize `useState(0)` for `nowMs`, evaluating first-render `useMemo` analytics against `1970-01-01` before `useFocusEffect` sets `Date.now()`.
6. **Root stack & test fixture route drift:** `app/_layout.tsx:377-390` declares 12 `<Stack.Screen>`s (omitting `about`), while `test-utils/root-layout-routes.ts:16-28` declares only 10 (omitting `cortex-lab` and `workout/[key]`), causing 4 route test suites (`bootstrap-recovery`, `root-shell-hygiene`, `settings-persist-concurrency`, `settings-persist-toast`) to fail with unexpected `[Layout children]: No route named "cortex-lab"` warnings.
7. **SDK & game contract micro-gaps:** `sdk/lifecycle.ts:99-105` clamps backwards test-clock elapsed to `0` instead of `activeAccumMs`; 4 new reducers (`flexibility-must-sort/engine.ts:541`, `logic-word-connections/screen.tsx:239`, `math-deal-hunter/screen.tsx:253`, `speed-symbol-match/engine.ts:487`) omit `assertExhaustive`; 6 of 8 new games pass `onSkip` unconditionally to `TutorialFrame` (rendering a production tutorial Skip pill inconsistent with the other 37 games); `brio/` raw `<Text>` omits `ThemedText`'s `maxFontSizeMultiplier` caps and Android 14+ SP descender guard (`components/themed-text.tsx:96-123`).

### OPP-03 | Opportunity | High | Dormant scaffolds and orphaned Atelier surfaces
Verified zero-runtime-caller modules accumulating maintenance surface:
- **Dormant deferred scaffolds:** `assistant/` (3 files), `entitlements/` (4), `notifications/` (4), `sync/` (5), `spotlight/` (1), `content/{registry,storage}.ts` (2; comment at `content/registry.ts:6` references retired `language-word-match`).
- **Orphaned registered routes:** `app/cortex-lab.tsx` (unlinked duplicate of `blitz-screen` with no back button if deep-linked) and `app/progress-activity.tsx` (336 LOC, zero inbound links).
- **Orphaned UI components:** `constants/tabs.ts`, `brio/components.tsx:PipCompanion`, `components/sensory/sensory-settings-card.tsx`, `components/discovery/{game-poster-tile,suggested-next,discovery-data}.ts(x)`, `components/mastery/{mastery-card,mastery-insights}.tsx`, `components/spotlight/spotlight-card.tsx`, `components/workout/{template-picker,template-details,focus-explanation,history-row}.tsx`, `components/app-tabs.tsx:nativeTabLabelFontSize`, plus 6 truly dead flagship component files (`1,049 LOC`, [QA-04](TESTING_QA_AUDIT.md#qa-04--high--high--flagship-overhauls-split-tutorial-vs-live-ui-and-broke-six-regression-suites)).
