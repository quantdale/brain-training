# Product, UX, Accessibility & Visual Cohesion Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Gameplay Audit](GAMEPLAY_AUDIT.md) · [Research & Assumptions](Assumptions.md)

**Audited Baseline:** `cad27da3`. Paths below start at `apps/mobile/src/` unless rooted at repository root. Observations directly supported by code/math are separated strictly from product hypotheses requiring user testing.

---

## 1. High-Severity Product, UX & Accessibility Findings

### A11Y-01 | High | High | 70 of 520 WCAG 2.1 palette contrast checks and flagship CVD cues fail
- **Files:** `theme/tokens.ts:76-125, 196-253`; `brio/theme.ts`; `theme/contrast.ts:103-135`; `games/logic-code-cracker/screen.tsx:74` + `components/peg-symbol.tsx:31`; `games/math-fast-math/screen.tsx:1132-1205, 1546-1553`; `games/flexibility-color-stroop/screen.tsx:581-665, 1057`; `games/speed-reaction-time/screen.tsx:502-504, 1357-1369`.
- **Verified via exact WCAG 2.1 execution (`theme/contrast.ts` `auditPalette()`, also failing `theme/__tests__/contrast.test.ts`):**
  - **`35/260` Light checks FAIL + `35/260` Dark checks FAIL = `70/520` total palette failures.**
  - **Headline CTA & UI failures:**
    - `borderStrong` on `surface`: Light **`1.92:1`** (`#CDB69E` on `#FFFDF9`), Dark **`2.35:1`** (`#425694` on `#141D3D`) — fails WCAG 1.4.11 (`3.0:1`).
    - `currency` (`on/base`): Dark **`2.65:1`** (`#FFF` on `#D4921D`), Light **`2.97:1`** (`#FFF` on `#C98916`) — fails even `3.0:1`.
    - `streak` / `attention` (`on/base`): Dark **`2.91:1`**, Light **`3.13:1`**.
    - Primary hero buttons (`primary`/`ctaPrimary`, normal `15.5pt`/`13pt` text): Light **`3.86:1`** (`#FFF` on `#DE543E`), Dark **`3.47:1`** (`#FFF` on `#E65E47`) — fails WCAG AA (`4.5:1`) on every primary CTA in the app.
    - `inkMuted`/`textMuted` (Light `#7F7794`): **`3.55–4.16:1`** across surfaces (`< 4.5:1`); Light active tab label **`4.19:1`** (`< 4.5:1`).
    - `mint`/`language` (`3.39–3.91:1`), `sky`/`speed` (`3.14–3.49:1`), `amber`/`warning` (`3.08–3.09:1`), `memory` (`3.56–4.07:1`), `coral`/`danger` (`4.25–4.40:1`).
  - **Flagship hardcoded CVD failure:** In `logic-code-cracker`, `FOUNDRY_JEWEL_FACE[3]` (Yellow `#D99B1E`) draws `<PegSymbol>` with hardcoded `#FFFFFF` (`peg-symbol.tsx:31`) = **`2.43:1`**, failing even WCAG 1.4.11 (`3.0:1`) on the exact shape cue designed for colorblind users! Also hits `math-fast-math` timeout feedback (`3.08:1`/`3.09:1`), `flexibility-color-stroop` (`3.01:1` flip cue, `3.34–3.51:1` green), and `speed-reaction-time` `goEyebrow` (`~2.6:1`).

### UX-06 | High | High | Paid cosmetics are invisible in Brio and never hydrated on cold start
- **Files:** `cosmetics/registry.ts:15-120`; `cosmetics/active.ts:18, 38-77`; `hooks/use-theme.ts:27, 38`; `brio/theme.ts:344-350`; `brio/screens/you-screen.tsx:350-378`; `app/rewards.tsx:141-145, 254, 438-505`; `app/_layout.tsx:241-292, 395`; `components/settings/settings-provider.tsx:179-193`.
- **Three compounding defects:**
  1. **`avatarFrame` rendered nowhere:** Zero UI components in `apps/mobile/src/` read `activeCosmetics.avatarFrame`. Players spend up to 150 coins (`Azure Ring`) or unlock milestone rings that never appear on Camp or anywhere else.
  2. **`accent` ignored across Brio + Rewards:** `applyAccentCosmetic` runs only in legacy `useTheme()`. All 5 Brio tabs, `brio/components.tsx`, and `app/rewards.tsx` itself use `useBrioTheme()`, which ignores `useActiveCosmetics()` — buying/equipping `Emerald` (200 coins) causes zero visual change on any primary screen.
  3. **Cold start never hydrates `activeCosmetics`:** `app/_layout.tsx:241-292` only reads `themeId`, `sfx`, `haptics`, and `reduceAnimations`. Even the working `celebration` cosmetic (`RewardCelebrationHost`) resets to `Classic` on every cold launch until the user visits `/rewards` (and `settings-provider.tsx:191` skips `resolveEquipped` ownership checks).

### UX-07 | High | High | Curated Quest Packs promise "3 GAMES" but launch only one standalone game
- **Files:** `brio/screens/games-screen.tsx:186-196, 639-794`.
- **Mechanism:** Six prominent travel-poster cards in Worlds advertise `{collection.gameIds.length} GAMES` (`3 GAMES`, line `705`), `3–5 min` duration gems (`729`), and `"Starts with <Game>"` (`653`). Tapping runs `handleLaunchCollection()` (`186-196`), which opens only `/game/${target.id}?difficulty=normal&skipIntro=1` — a single standalone session with zero playlist or multi-game queue.

### UX-08 | High | High | Active Quests and Achievements are invisible while Camp trophies revoke on streak break
- **Files:** `app/rewards.tsx:912`; `quests/definitions.ts`; `achievements/definitions.ts`; `brio/screens/you-screen.tsx:187-204`; `brio/artwork.ts:300-385`.
- **Mechanism:**
  1. No screen anywhere in the Brio UI renders active/in-progress Daily Quests, Weekly Quests, or the 20+ SQLite Achievements — players only see them in `/rewards` *after* accidentally completing them (even though the empty `/rewards` inbox tells users *"Play, complete quests and keep your streak alive"*).
  2. Instead, Camp renders 6 unpersisted, render-time `BRIO_TROPHIES` (`artwork.ts:300-385`) that grant zero XP/coins and check `j.data.streak.current` (`you-screen.tsx:190`) instead of `longest` — **revoking and re-locking `"Lantern Keeper"` whenever a streak breaks**.

---

## 2. Medium & Low Product / Accessibility Findings

### UX-02 | Medium | High | Brio ignores OS-inherited reduced motion across all 11 motion sites
*(Extended from `b2e9341d` across every Brio file)*
- **Files:** `brio/components.tsx:107, 357, 504, 563, 656, 760, 839`; `brio/game-cartridge-tile.tsx:96`; `brio/game-preview-modal.tsx:126`; `brio/game-previews.tsx:3056`; `brio/screens/today-screen.tsx:129`; `brio/screens/you-screen.tsx:110, 166, 949-953`; `brio/screens/blitz-screen.tsx:672`.
- **Mechanism:** All 11 checks coerce `Boolean(ctx?.reduceAnimationsOverride)` (`undefined → false`), ignoring OS `AccessibilityInfo.isReduceMotionEnabled()` resolved by `useReducedMotionSetting()` (`components/sensory/reduced-motion-setting.ts:31-42`). Camp's "Reduce Motion" switch displays OFF even when OS Reduce Motion is ON, and `TactileButton`/`TactileCard`/`BrioPressable` never check reduced motion at all.

### UX-03 | Medium | High | Assistive-tech lockouts, long-press barriers, sub-44dp targets, and 320dp overflow
*(Extended from `b2e9341d`)*
1. **950ms long-press preview & difficulty lockout (`brio/game-cartridge-tile.tsx:46-48, 155-178, 301-311`, `games-screen.tsx:830-837`):** `GameCartridgeTile` defines no `accessibilityActions` and no alternate info/preview button. Screen-reader, switch-control, and web keyboard users (`Enter`/`Space` launches play immediately) cannot open `GamePreviewModal` or reach `/game-detail/[id]` (and therefore **cannot select Hard/Expert difficulty**). The lone visual hint (`"Tap to play · Hold 1s to preview"`) clips off narrow headers with `numberOfLines={1}`, and the 12px drag-cancel listener (`155-178`) is web-only.
2. **Blitz & new-game screen-reader/CVD gaps:** All 5 Blitz mini-games lack `accessibilityRole="button"`; `tile-flash` (`2538-2564`) and `odd-shape` (`2823-2843`) have zero tile labels; `color-clash` (`268-280`) is color-only (unplayable for CVD/screen-reader users); `hyper-tap` lacks a live region; `attention-flanker-arrows` `CanyonSkyStage` (`screen.tsx:226-393`) has zero `accessibilityLabel`; `memory-nback-pulse` `btn-different` (`screen.tsx:1190`) reads literal `"N steps ago"`; `spatial-mirror-mosaic` 6×6 tiles shrink to `36–43px`.
3. **Sub-44dp touch targets across Quest, Worlds & Atlas:** `stats-screen.tsx:1830` heatmap cells (`≤20×20dp` + `3dp` hitSlop = `≤26dp`, overlapping neighbors), `seeAllBtn` (`~26dp`), `radarPerimeterBtn` (`76×36dp`), `detailsTactileBtn` (`36dp`); `today-screen.tsx:1487` HUD pills (`36dp`); `games-screen.tsx:988, 1009` `clearSearchBtn` (`40dp`) & `allRealmsPill` (`~28–30dp`); `brio/components.tsx:962` compact `TactileButton` (`40dp`).
4. **320dp narrow-screen overflows:** `stats-screen.tsx:76` hardcodes `RADAR_SIZE = 296` inside `18dp` card padding + `16dp` scroll padding = **`364dp > 320dp`**! `today-screen.tsx:368-467` non-wrapping HUD header crushes `"Brain Training"` on 320dp / 2× font scale; `games-screen.tsx:94-100` forces 2 columns at 320dp (`134dp` tile width), clipping taglines & realm pills at 2× font scale.

### UX-09 | Medium | High | Contradictory Mastery systems and buried Hard/Expert difficulty
- **Files:** `brio/game-cartridge-tile.tsx:49, 103`; `brio/game-preview-modal.tsx:47, 368`; `app/game-detail/[id].tsx:242-253`; `mastery/engine.ts:77-103`.
- **Mechanism:** Worlds tiles and Preview Modal render `Math.min(5, playedSessions)` stars labeled `"MASTERY"` (5 failed 0%-score Easy sessions show 5/5 stars!), directly contradicting `/game-detail/[id]`'s performance-based `computeMastery()` (which requires Hard/Expert clears to reach Proficient/Advanced/Mastered) — while every primary launch path hardcodes `?difficulty=normal&skipIntro=1`, burying Hard/Expert behind the inaccessible 950ms hold.

### UX-10 | Medium | High | Favorites are a write-only dead end in Brio
- **Files:** `app/game-detail/[id].tsx:184, 321-350`; `app/data-management.tsx:721, 756`; `brio/screens/{games,today}-screen.tsx`.
- **Mechanism:** Users can toggle favorite hearts on `/game-detail/[id]` and see a favorite count in `/data-management`, but **zero screens in `brio/` read, filter, or display `db.favorites`**.

### UX-11 | Medium | High | Three-era visual and copy collision, broken Blitz theme pill, and phantom font weights
- **Files:** `brio/screens/blitz-screen.tsx:66, 94-145, 228-236, 1926`; `brio/screens/today-screen.tsx:1012-1026`; `brio/screens/stats-screen.tsx:587-601`; `app/about.tsx:44, 96, 112`; `brio/` (`16` sites) + flagship/shared files (`5` sites) using `fontWeight: '500'`.
- **Confirmed defects:**
  1. **Broken Blitz Theme Switch:** `blitz-screen.tsx:1926` renders `<ThemeSwitchPill />` over a hardcoded dark `ARCADE` palette (never calls `useBrioTheme()`), so tapping Daylight mode flips the pill and dock while Blitz stays dark. Also `hyper-tap` (Speed) displays `BRIO_ART.worlds.logic` artwork (`234`).
  2. **Three competing eras:** Pure Brio (5 tabs + `/about`), Brio/Atelier hybrids (`/results`, `/rewards`, `/game-detail`, `/game`, `/workout`), and pure Legacy Atelier (`/data-management`, `/progress-*`) alongside 14 Brio games vs 29 flat Atelier boards.
  3. **Copy & interaction mismatches:** `about.tsx` back button and text say `"Profile"` instead of `"Camp"`; Atlas labels the single-level XP bar `"Next Rank"` (`stats-screen.tsx:587-601`) even though Ranks only change at Levels 3/6/10/15/25; Today's 4 winding map nodes (`1012-1026`) all run the identical `handleLaunchWorkout()` handler (tapping Stage 1 or 3 cannot inspect or replay that stop).
  4. **Phantom `fontWeight: '500'` & `'800'`:** `app/_layout.tsx:124-130` only loads Manrope 400/600/700, yet `brio/` uses `'500'` in 16 places (plus `'500'` in 5 flagship/shared files and unbundled `'800'` in 5 places), causing silent Roboto fallback on Android.

### UX-04 | Low | High | A single Blitz answer dispatches two tactile requests
Confirmed (`brio/screens/blitz-screen.tsx:1173-1174, 1323-1330, 1355-1356, 1419-1420, 1480-1481, 1528-1529`): every Blitz action calls both `liveAudioHaptics.feedback(...)` (which already triggers native Expo haptics via `sdk/audio-haptics-real.ts:144-170`) AND `triggerHaptic(...)` directly.

### UX-05 | Opportunity | High | Atlas realm exploration repeatedly selects from two games
Confirmed (`brio/screens/stats-screen.tsx:284-296, 405-413`): `"Explore Realm"` selects the first game ID unequal to the latest played game in fixed registry order, strictly ping-ponging between indices `0` and `1` and never surfacing game `3..6`.

---

## 3. Observations vs Product Hypotheses (Requiring User Testing)

- **Directly Verified in Code (Objective Defects):** All items above (`A11Y-01`, `UX-02`–`UX-04`, `UX-06`–`UX-11`, plus `SYS-01`/`SYS-06` and zero onboarding flow at `_layout.tsx:377-390`).
- **Product Hypotheses (NOT VERIFIED without live user research):**
  1. Whether zero first-run onboarding hurts Day-1 comprehension of the 4-stage Daily Quest, Blitz, coins, and long-press preview.
  2. Whether thematic tab names (*Quest / Blitz / Worlds / Atlas / Camp*) impair locating Settings/Backups and History vs plainer labels (*Home / Games / Progress / Profile*).
  3. Whether exposing active Daily/Weekly Quests on Quest or Camp increases retention vs adding dashboard clutter.
  4. Whether Blitz-only daily visits should count toward the Daily Quest streak or remain separate.
  5. Whether Atlas `"Explore Realm"` should rotate through all realm games or open a filtered Worlds view (`UX-05`).
- **Verification boundary:** Visual layout on physical phones, TalkBack/VoiceOver speech, font scaling 2×, perceived haptic intensity, audio playback, and user retention are **NOT VERIFIED**.
