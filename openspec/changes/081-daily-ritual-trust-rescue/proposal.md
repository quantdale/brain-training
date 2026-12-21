# Proposal: Campaign 081 — Daily Ritual, Trust & First-Impression Rescue

## Why

Following the 2026-12-21 Product Rediscovery & Development Roadmap audit (source forensics across all 43 games, live Expo Web walkthrough at `390×844` and `360×640`, and 3 independent Red-Team reviews), the owner explicitly unparked development in **Day Mode** and locked the following strategic decisions:

1. **Creative Direction:** Direction B — Curated Tactile Game-World (**Brio**: keep Monument Valley gouache warmth and isometric fortress mark; drop RPG jargon and F2P bribe bloat).
2. **Catalog Size:** Staged prune **43 → 30** in Campaign 1C (10 retirements + 3 merges), evaluating a tighter ~20–22 flagship cut before Campaign 3.
3. **Navigation, Blitz & Domains:** Target 3 tabs (`Today · Games · Progress`) + Settings gear and demote Blitz to a wired sprint (IA migration executes in Campaign 2); keep 8 realms in Campaign 1 while stripping `Attention` secondary-tag skew.
4. **Motivation Model:** Warm Keepsakes + Daily Stamp Archive (Compassionate Rhythm & real Mastery stars in Campaign 1B; full coin/XP/cosmetic UI removal & keepsake archive in Campaign 2).

## What Changes

### Phase 1A — Native Baseline, P0 Trust & First-Glance Rescue
- Re-encode `assets/branding/app-icon.png` as a valid PNG and unify Android adaptive/monochrome/splash assets from the isometric fortress mark.
- Fix Web SQLite (`expo.web.ts`) session-#3 `wa-sqlite.wasm` crash, fail-closed IDB recovery, FK enforcement, and Web Blob backup export/import + clean user-facing error copy.
- Fix global `TactileButton` primary coral & realm CTA WCAG AA contrast (`#FFFFFF` ink over rich fills), explicit disabled tokens, Light dock contrast & `48dp` targets, and pull Home `Begin Daily Quest` above the floating dock.
- Unify OS Reduce Motion (`useReducedMotionSetting()`) across Brio, respect iOS silent switch (`playsInSilentMode: false`), add 1-tap `44×44` preview/difficulty access + `accessibilityActions` on Worlds tiles, and wire `db.favorites` filter in Worlds.
- Fix 6 live viewport/truncation/contrast/SVG-DOM defects (`logic-deduction-table`, `spatial-mental-rotation`, `memory-grid-recall`, `math-value-ordering`, `flexibility-must-sort`, `attention-visual-search`).
- Establish a real Native Android AVD baseline (debug APK build, install, screenshots, logcat).

### Phase 1B — Real Adaptive, Mastery, Compassionate Ritual & Day-1 Golden Trio
- Add shared `sdk/adaptive.ts` (`2-up/1-down` and `3-up/1-down` staircases + cross-session warm start from `game_sessions`), default launches to Adaptive, fix all fake-adaptive games and all 8 Studio static `0.5` `challengeRating` writers.
- Fix Rating v2 in-place (cap `Normal` upside, widen `K` after >14 inactive days, unify dual Brain Index → transparent Skill Rating, strip gratuitous `Attention` secondary tags).
- Fix Workout Shuffle V4→V1/V2 downgrade + free unlimited shuffles, expose Quick (2) / Classic (4) toggle, fix Quest Packs, replace fake `min(5, sessions)` stars with real `computeMastery()`, unify Peak-End Results (`streakDays`, kill 0% confetti & duplicate XP cards, add `Retry Save`).
- Adopt Compassionate Rhythm (3–4 AM rollover, automatic Grace Day, Fresh-Start welcome-back, permanent `Lantern Keeper`) and ship the zero-survey 3-minute **Day-1 Golden Trio**.

### Phase 1C — Catalog Prune (43 → 30), Anti-Exploit, Content Expansion & Studio Tests
- Execute 3 merges (`attention-odd-one-out` → `attention-visual-search`, `spatial-coordinate-turn` → `spatial-grid-nav`, `flexibility-task-switch` → `flexibility-must-sort`) and 10 retirements via `RETIRED_GAME_METADATA` tombstones (`43 → 30`).
- Close all P0 scoring exploits (`speed-order-sweep`, `speed-symbol-match`, `memory-grid-recall`, `memory`, Blitz Zen), fix `flexibility-color-stroop` Red/Green CVD + `onPressIn`, fix `flexibility-card-sort` 350ms wipe & unsolvable `switchEvery=1`, and fix dead Math procedural generators (`math-fast-math`, `math-equation-builder`).
- Expand `language-brevity-trim` (48 → 200+) and `logic-word-connections` (48 → 160+) with a lightweight seen-item LRU deck, and add colocated Jest unit + screen tests for all 8 Studio games.

## Impact

- Zero SQLite schema breaking migrations (preserve backup compatibility).
- Every gate in `GOVERNANCE.json` (`check-fast`, `typecheck`, `lint`, `jest`, `validate-provenance`, `generate-game-registry --check`, `generate-covers --check`, `openspec validate --all --strict`) remains green at every push checkpoint, plus real Native Android AVD & Expo Web runtime verification.
