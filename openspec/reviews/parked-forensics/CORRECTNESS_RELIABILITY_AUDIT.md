# Correctness & Reliability Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Integration Replay](Integration.md) · [Persistence & DB](DB.md) · [Gameplay Audit](GAMEPLAY_AUDIT.md)

**Scope:** Runtime correctness, native vs web behavioral parity, concurrency, state transitions, error handling, recovery behavior, and cross-subsystem races at `cad27da3`. Paths below start at `apps/mobile/src/` unless rooted at repository root.

---

## 1. Critical Native Runtime Correctness Failure

### SYS-06 | Critical | High | Removed `StyleSheet.absoluteFillObject` breaks native layout and Blitz pause anti-peek
*(Escalated from `b2e9341d` Medium → **Critical** after full JSX/Yoga verification and independent adversarial review)*

- **Verified runtime source:**
  - `apps/mobile/node_modules/react-native/Libraries/StyleSheet/StyleSheetExports.js:21-29, 110` (React Native `0.86.3`, matching `package-lock.json`) exports `absoluteFill` only — **`absoluteFillObject` is completely absent (`undefined` at runtime)**. `tsc --noEmit` independently flags all **31 occurrences** with `TS2551`.
  - `apps/mobile/node_modules/react-native-web/dist/exports/StyleSheet/index.js:172-173` (`0.21.2`) **still exports `absoluteFillObject`**, which is why the Expo web preview masked this Critical native breakage.
- **Exact native Yoga consequences across all 14 affected files (adversarially verified — overclaims eliminated):**
  1. **Blitz Pause Overlay breaks Constitution §11 anti-peek contract (`brio/screens/blitz-screen.tsx:2872-2952, 3331-3337`):** `pauseOverlay` relies solely on `...StyleSheet.absoluteFillObject` with no explicit `position: 'absolute'` or `top/right/bottom/left`. On native Android/iOS it renders in **normal column flow below `stageBody`** instead of overlaying it — leaving the active Blitz puzzle (Pattern Grid, Mental Math, Ink Match, Visual Oddity) **completely visible while the 60s Sprint timer is frozen**, and crushing the pause controls below `stageBody` (`flex: 1`). (`stageBody` also lacks `accessibilityElementsHidden={paused}`.)
  2. **Today Daily Quest map pushes all 4 workout island nodes off the trail (`brio/screens/today-screen.tsx:720-835, 1609-1616`):** Inside `trailCanvas` (`height: trailHeight`), Child 1 (`style={[StyleSheet.absoluteFillObject, ...]}`) wraps `<Svg width={mapWidth} height={trailHeight}>` (explicit numeric height!) before `styles.trailRows` (no `position: 'absolute'`). In Yoga column flow, the SVG occupies `trailHeight` px and pushes every Daily Quest stop `trailHeight` px down below the trail, colliding with the Rewards section.
  3. **Worlds Realm Portals clip all 8 realm headers (`brio/screens/games-screen.tsx:1033-1044, 1163`):** `realmPortalCard` has definite `height: REALM_CARD_HEIGHT` + `overflow: 'hidden'`; `realmFullBleedImg` (`height: '100%'`) consumes 100% of card height in normal flow, pushing realm titles and badges out of view.
  4. **GameCartridgeTile clips all 43 mini gameplay previews (`brio/game-cartridge-tile.tsx:336-372, 553-574`):** Inside definite `stageWrap` (`height: 102, overflow: 'hidden'`), `stageRealmWash` (`height: '100%'`) takes all 102px in flow and clips `stageCanvas` out of view.
  5. **GamePreviewModal breaks dismissal and clips preview (`brio/game-preview-modal.tsx:427-536, 868-912`):** Backdrop `<Pressable style={undefined}>` collapses to `0px` (no dimming scrim, tap-outside dismiss broken), `centerHost` loses `position: 'absolute'` (pins card to top), and inside definite `stageContainer` (`height: 196, overflow: 'hidden'`), `stageArtwork` (`height: '100%'`) clips `stageCanvas`.
  6. **`<GameResults>` clips realm badge (`components/game-host/results.tsx:339-375, 706-727`):** Inside `realmHeaderBanner` (`height: 92, overflow: 'hidden'`), `realmHeaderImg` (`height: '100%'`) pushes `realmHeaderBadgeRow` out of view.
  7. **In-flow visual corruption in 2 new games + other surfaces:** `flexibility-must-sort/screen.tsx:1640` (`feedbackOverlay` jumps the relic card layout for 240ms on every tap), `speed-symbol-match/screen.tsx:1336` (`rimFlash` renders as a permanent in-flow `8×8` box above the medallion dish), `app/rewards.tsx:1429,1434`, `components/discovery/game-stage.tsx:201`, `components/workout/completion-summary-card.tsx:780,785`.
  8. **Clarified non-push collapses (adversarial correction):**
     - `BrioScreen` / `WorldBackdrop` (`brio/components.tsx:164-248, 923-934`): Because `Image.android.js:222-226` / `Image.ios.js:136-139` apply `props.style` (`height: '100%'`) over intrinsic dimensions inside an auto-height parent `<View>`, Yoga resolves `height: '100%'` against an indefinite parent to **`0px`**. `<SafeAreaView>` is **not** pushed off-screen, but every world backdrop & atmosphere veil disappears completely across all Brio routes.
     - Standard `PauseOverlay` (`components/game-ui/pause-overlay.tsx:58-84, 186-202`): Its root `styles.overlay` explicitly sets `position: 'absolute', top/left/right/bottom: 0` + opaque `bt.canvas`. Standard 43-game pausing **still obscures the challenge**; only the inner realm-haze background collapses to `0px`.

---

## 2. State Management, Error Handling & Concurrency Findings

### SYS-01 | Medium | High | Failed reads look like a new or unchanged player across all four Brio tabs
*(Extended from `b2e9341d` to include `games-screen.tsx` and `you-screen.tsx`)*

- **Files:** `brio/data.ts:50-109, 149-159`; `hooks/use-db-data.ts:146-174, 196-198`; `brio/screens/{today,games,stats,you}-screen.tsx` (`180`, `80`, `177`, `162`).
- **Mechanism:** `useBrioJournal()` runs a 10-way `Promise.all`. If any single query rejects (e.g., balance lookup), the entire batch rejects. None of the four Brio tab consumers inspect `journal.error`, `journal.failed`, or `journal.status`:
  - **Atlas (`stats-screen.tsx:177,628,1324-1351`):** Renders `0` sessions and `"No expeditions yet"`.
  - **Camp (`you-screen.tsx:162`):** Renders Level 1, `0` coins, `0` streak, and `0/6` relics.
  - **Worlds (`games-screen.tsx:80`):** Renders all 43 games unplayed with `0` mastery stars.
  - **Today (`today-screen.tsx:180-190`):** Treats settled error as `evidenceReady`, allowing a new workout plan with neutral evidence, and a failed inbox scan collapses claimable rewards to `0` (`brio/data.ts:109`).
- **On refresh after prior success:** `keepPreviousData: true` silently displays stale values with no error notice or retry affordance.

### SYS-02 | Medium | High | Blitz retains stale or wiped records and can lower or resurrect saved bests
*(Extended & adversarially refined from `b2e9341d`, resolving `Systems.md:45`)*

- **Files:** `brio/screens/blitz-screen.tsx:681-722, 967-1046, 1131-1158`; `app/data-management.tsx:594-620`; `progression/focus-sync.ts:46-50, 95-98`.
- **Three confirmed failure modes:**
  1. **Degraded-read downgrade (original `SYS-02`):** On a fresh mount where an unrelated journal query fails (`blitzBest = 0`), completing a 300-point Sprint overwrites a stored `900` in SQLite `profile.settings` (`db/profile.ts:76-97` replaces matching keys). Endless best-streak hydration (`blitz-screen.tsx:687-707`) has the same vulnerability if its async `profile.get()` fails or races.
  2. **Post-wipe retention, silent drop, and SQLite resurrection:** Because Expo Router `<Tabs>` keeps `BrioBlitzScreen` mounted across `/data-management`, Wipe or Replace Restore never resets `localSprintBestScore`/`Streak` or `localEndlessBestScore`/`Streak` (monotonic `Math.max` never decreases). Returning to Blitz still displays pre-wipe scores; then completing a post-wipe run either:
     - **Silently fails to save** a legitimate new post-wipe personal best (if both `score <= oldScore` and `streak <= oldStreak`), OR
     - **Resurrects the wiped value into freshly wiped SQLite** via the OR guard at lines `1003` & `1015` (e.g., beating `oldStreak` with a lower `score` writes `Math.max(newScore, oldScore)` back into `brioBlitzBestScore`!).
  3. **Delayed XP achievement/quest unlocks:** `persistRunRewards` (`974-997`) writes `xp_awards` + `currency_ledger` without creating a `game_sessions` row and omits `invalidateProgressionFocusSync()`, so `brio/data.ts:105-108` sees an unchanged `game_sessions` fingerprint and skips `refreshProgression` inside the 5s throttle window.

### SYS-09 | Medium | High | Web `localStorage` resurrects wiped theme after Data Wipe or Replace
- **Files:** `components/settings/settings-provider.tsx:29-50, 135-138, 172-193`; `app/data-management.tsx:123`.
- **Mechanism:** `setThemeId` writes `brain-training.themeId` to `window.localStorage` (`line 175`). However, `hydratePreferences` (`lines 179-193`, invoked after Wipe or Replace Restore) only updates React state and never clears or overwrites `localStorage`. On the next web reload, wiped/default SQLite yields `initialThemeId === DEFAULT_THEME_ID`, causing lines `135-138` to prefer `readWebStoredThemeId()` over SQLite — resurrecting `'dark'` or `'system'` after a full wipe or `'light'` restore.

### P2-01 | Low | High | Today recovery after Wipe relies on accidental `useDbData` `loaded` toggle
*(Adversarially downgraded from initial High claim to Low fragility — see [Evidence.md](Evidence.md#2-adversarial-review--falsification-log))*

- **Files:** `app/data-management.tsx:546, 598`; `workout/use-workout.ts:185-365, 590`; `hooks/use-db-data.ts:129-141, 173`; `brio/screens/today-screen.tsx:185-190, 678-718`.
- **Verified behavior:** `emitWorkoutChanged()` calls `useWorkout`'s `refresh()`, setting `{ status: "absent", instance: null }` without invoking `getOrCreate`. Today currently **does recover** when navigated back to from `/data-management` — but only by accident because `useBrioJournal`'s `useFocusEffect` increments `revision`, and `useDbData` synchronously toggles `loaded: true → false → true` during render even when `keepPreviousData: true`, re-firing `useWorkout`'s creation effect (`evidenceReady`). If `emitWorkoutChanged()` ever fires while Today is focused, or if `useDbData` stops resetting `loaded` for `keepPreviousData`, `today-screen.tsx:687` permanently renders 4 skeleton rows with no retry button.

### P2-10 | Low | High | Rewards independent ref guards allow native transaction reentrancy toasts
*(Adversarially refined from Medium to Low — native-only UX race, zero data corruption)*

- **Files:** `app/rewards.tsx:321-568`; `db/transaction-scope.ts:33-41, 262-264`; `db/adapters/expo.ts:126-128`.
- **Mechanism:** `app/rewards.tsx` uses three separate ref guards (`busyRef` for cosmetics/claims, `streakBuyInFlightRef` per kind, `streakApplyInFlightRef` per kind) with no shared lock or global button disable. Rapidly tapping two buttons across buckets (e.g., Buy Freeze + Buy Shield, or Buy + Claim) launches overlapping top-level `db.transaction()` calls. On native SQLite (`expo.ts`), `TransactionScopeRegistry` rejects the second call with `SQLiteReentrantTransactionError`, surfacing a spurious failure toast (caught safely; `streakBuyIntentRef` preserves `operationId`, so zero coin/ledger corruption occurs). On Web (`expo.web.ts:280-297`), `AsyncQueue` serializes transactions cleanly.

---

## 3. Cross-References to Gameplay & Integration Correctness

- **Session result contract failures (8 new games):** See [Integration.md](Integration.md) for `INT-01` (challenge rating `350..920` vs `0..1`, verified in SQLite replay + propagating to `analytics/`), `INT-02` (`currencyDelta` vs `currency` dropping coins in standalone results AND poisoning `app/workout/[key].tsx:541-559` `totalSessionCoins`), and `INT-03` (hardcoded `1` version integers).
- **Double-tap & multi-touch races:** See [GAMEPLAY_AUDIT.md](GAMEPLAY_AUDIT.md#game-02--high--high--double-tap-and-multi-touch-exploits-in-echo-pulse-brevity-trim-and-mirror-mosaic) for `GAME-02` (Echo Pulse, Brevity Trim, Mirror Mosaic).
- **Timer & expiry races:** See `GC-02` (Echo Pulse late tap), `GD-01` (Mirror Mosaic late final stone), `SYS-03` (Blitz Sprint 100ms tick window), and `GAME-08` (Blitz Pattern Grid pause-peek reset & Reaction false-start immunity).
- **Workout result ownership (verified clean):** `app/results.tsx:187` (`use-workout-result-advance.ts:85-151`) checks session ownership against stored instance before recovery; `db/sessions.ts:394-417, 507-576` advances valid legs atomically inside `completeSession`. No double-advance defect found in source (device process-kill between persist and navigation remains unverified).
