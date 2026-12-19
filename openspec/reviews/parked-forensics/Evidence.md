# Verification & Coverage Matrix + Adversarial Review Log

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Consolidated Findings Register](Register.md) · [Open Questions](OPEN_QUESTIONS.md)

**Audited Code Baseline:** `cad27da31b7fea66f137c30ab07a5200f45deee5` (clean isolated worktree on `audit/parked-forensics-20261219` with exact `npm ci` install of `cad27da3` `package-lock.json`; zero modifications to tracked production, test, config, or workflow files).

---

## 1. Verification Status Matrix

**Classification Key:** `VERIFIED` = directly checked/executed on `cad27da3` for the stated property; `PARTIALLY VERIFIED` = source/probes verified, live device/browser/real-data boundary missing; `NOT VERIFIED` = no live observation; `BLOCKED` = upstream gate or external dependency prevented check; `NOT APPLICABLE` = outside non-implementation audit charter.

| Dimension / Boundary | Verdict | Exact Observed Evidence & Boundaries |
|---|---|---|
| Git baseline, branch state & parked status | **VERIFIED** | `git status`, `git show-ref`, `git log`, `git ls-remote origin`, `gh run list`, `gh api .../jobs`. Canonical `origin/main` is `cad27da3`; `audit/parked-forensics-20261219` is `b2e9341d`; local `main` had 85 unrelated uncommitted edits (preserved untouched via isolated worktree). |
| Hermetic repository validators (17 scripts) | **VERIFIED** | 13/17 PASS; **4/17 FAIL**: `validate-provenance --check` (8 errors/43 games), `validate-provenance --self-test` (FAIL), `validate-cli-contracts` (FAIL via provenance self-test), `generate-covers --check` (throws on 43 vs 35). |
| OpenSpec strict validation & spec store | **VERIFIED** | `npx --yes @fission-ai/openspec@1.9.0 validate --all --strict --no-interactive`: **221/221 PASS**; `generate-spec-store --check`: **149 specs OK**; `openspec list --json`: `087` remains `in-progress (4/6)`. |
| TypeScript (`tsc --noEmit`) | **VERIFIED** (FAIL) | Exit `2`, **38 diagnostics** (`31` `TS2551`, `2` `TS2614`, `2` `TS2307`, `2` `TS2322`, `1` `TS2339`). |
| Whole-package ESLint (`eslint .`) | **VERIFIED** (FAIL) | Exit `1` across `1,652` files: **333 errors (25 files) + 5 warnings (2 files)** (`317` `react-hooks/refs`, `12` `set-state-in-effect`, `4` `purity`, `3` `import/first`, `2` unused disable directives). |
| Production dependency audit | **VERIFIED** (FAIL) | `node scripts/validate-dependency-audit.mjs` exited `1`: **4 unallowlisted moderate+ advisories** (`css-what` ×3, `semver` ×1). `devDependencies` not audited by script. |
| Full Jest suite + signal integrity | **VERIFIED** (FAIL) | Parallel `--maxWorkers=3 --json`: **64 failed / 630 passed / 4 skipped (698 suites); 254 failed / 7,574 passed / 5 classified skips (7,833 tests); 4/4 snapshots failed** (`validate-jest-signal.mjs`: exit `0`, 0 unclassified skips). Isolated `--runInBand` on worker-crashing `session-header.layout.test.tsx`: **3 failed / 1 passed / 4 total** (reconciling `b2e9341d`'s 65 failed suites / 7,837 tests). All 64/65 failing suites classified. |
| Node QA suites (`18` `*.test.mjs` files) | **VERIFIED** (FAIL) | **330 passed / 7 failed (337 tests)**: 2 genuine regressions (`native-game-sweep.test.mjs:182` stale fake SHA; `verify-game-evidence.test.mjs:31` hardcoded 42 games), 5 environmental Windows WSL `/bin/bash` failures in `avd-launch.test.mjs`. |
| Hosted CI (4 workflows on `cad27da3` & `9bbcb53e`) | **BLOCKED / VERIFIED** | All 4 workflows on `cad27da3` (`49444285673`, `49444285577`, `49444285568`, `49444285547`) FAILED at provenance/cli-contracts before compile/test. Also verified `9bbcb53e` run `49412452218` failed on dependency audit + coverage floors (refuting `docs/PARKED.md:39`). |
| Expo web export & asset byte audit | **VERIFIED** | `npx expo export --platform web` exited `0` (`17.7 MB`, `4.57 MB` entry JS). Asset audit confirmed `11.05 MB` across `80` files (`8.71 MB` `assets/world/`), `app-icon.png` JPEG magic `ffd8ffe0` = byte-identical to `app-icon-game.jpg`. |
| Dependency & runtime API probes | **VERIFIED** | Direct inspection of `react-native@0.86.3` (`StyleSheetExports.js`: `absoluteFillObject = false`), `react-native-web@0.21.2` (`true`), `expo@57.0.34` `bundledNativeModules.json` vs `package-lock.json` (**7 locked packages behind**), 43 `game.json` secondary-domain skew, and `theme/contrast.ts` `auditPalette()` (**70/520 WCAG failures**: 35 Light + 35 Dark; yellow `PegSymbol` = `2.43:1`). |
| Core SQLite & portability suites | **PARTIALLY VERIFIED** | 46/46 targeted tests PASS (`migration-matrix`, `import-integrity-audit`, `atomic-trigger-boundary`, `workout-roundtrip-audit`); Node SQLite replay verified `INT-01`–`03` and `DB-01`/`DB-04`; full 13-table static check clean. No physical-device crash, power-loss, real file picker, or live browser multi-tab test. |
| Gameplay (all 43 games + Blitz 5-in-1 + SDK) | **PARTIALLY VERIFIED** | All 8 new games (32 files), Blitz (3,687 LOC), SDK (20 files), 6 Flagships, and 29 Atelier games audited in source + Node scoring/generator probes. Zero device playtesting, human feel testing, or ARTEMIS runs on `cad27da3`. |
| Product UX, accessibility & performance | **PARTIALLY VERIFIED** | Full route/component/contrast/geometry/asset audit + 6-read SQLite scaling benchmark. Zero live screenshots, TalkBack/VoiceOver speech, 60/120 FPS `gfxinfo`, Hermes heap, or longitudinal user studies on `cad27da3`. |
| Native Android & iOS compilation / runtime | **NOT VERIFIED / BLOCKED** | Blocked in CI by `QA-01`; no clean Gradle/Xcode build, physical ARM64/iOS install, or ARTEMIS journey (`openai` 401 externally) executed for `743c75ae`–`cad27da3`. |
| Code modification / remediation | **NOT APPLICABLE** | Strictly prohibited by non-implementation audit mandate. |

---

## 2. Adversarial Review & Falsification Log

After completing 6 specialist investigations (`Architecture`, `Persistence/Progression`, `Security/Release`, `New Games/Blitz/SDK`, `35 Pre-Existing Games`, `UX/Performance/Research`), **two independent read-only adversarial reviewers** attempted to falsify every major claim before finalizing the register. Below is the complete record of claims refined, downgraded, or invalidated:

| Initial Specialist Claim | Adversarial Verdict | Exact Evidence & Final Disposition |
|---|---|---|
| **`P2-01` (High):** Wipe/Replace leaves Today permanently stuck in skeleton loading until app restart | **INVALIDATED as High → Downgraded to Low fragility** | Reviewer A traced returning from `/data-management` → `useBrioJournal` `useFocusEffect` → `useDbData` synchronously resets `loaded: false` during render (`use-db-data.ts:129-141`) then `true` in `finally` (`173`), toggling `evidenceReady` and re-triggering `useWorkout`'s `getOrCreate`. Retained only as Low architectural fragility (`P2-01`). |
| **`ARCH-01` (`SYS-06`):** Claimed `WorldBackdrop` pushes `<SafeAreaView>` off-screen and `PauseOverlay` pushes Resume/Quit off-screen | **UPHELD as Critical WITH Yoga Corrections + 2 Worse Native Breakages Found** | Reviewer A proved `Image.{android,ios}.js` overrides intrinsic height with `height: '100%'`, which collapses to **`0px`** inside an auto-height parent (so `WorldBackdrop` vanishes rather than pushing `<SafeAreaView>`, and standard `PauseOverlay` keeps games obscured via explicit root `position: 'absolute'`). Simultaneously proved **two worse definite-height breakages**: `TodayScreen` workout SVG pushes all 4 island nodes down by `trailHeight`, and `GamesScreen` full-bleed images clip all 8 Realm Portal titles/badges — alongside Blitz's broken anti-peek pause overlay, `GameCartridgeTile`, `GamePreviewModal`, and `GameResults`. |
| **`S4-05` (`SYS-11`, High):** Claimed unmemoized `useGameSession` tears down Echo Pulse's 32ms beat timer every 32ms | **Echo Pulse 32ms thrash FALSIFIED → Downgraded to Medium** | Reviewer B proved Echo Pulse's 32ms interval (`memory-nback-pulse/screen.tsx:700-711`) only mutates `countdownAnim.setValue(ratio)` (zero `setState`). Upheld the **20Hz web `keydown` listener churn** in Beacon Drift & Current Match (`SYS-11`, Medium). |
| **`F2` (`QA-04`, High):** Claimed 14 orphaned component files (`3,037 LOC`) are dead in production | **Refined count (14 → 6 dead + 9 tutorial-only) — UPHELD High** | Reviewer B proved 9 of those component files are still mounted by `components/tutorial.tsx`, leaving **6 truly dead files (`1,049 LOC`)** and exposing **tutorial-vs-live UI divergence** plus **2 crashing regression suites** (`input-ownership`, `lifecycle-regressions` — independently confirmed in Jest JSON!). |
| **`F3` (`GAME-04`, High):** Claimed `stoneTray` inner width = `313dp` and 5×5 Hard overflows `360dp` Android | **Refined exact math (`310dp`) — UPHELD High** | Reviewer B verified `stoneTray` inner width is **`310dp`** (6×6 Expert overflows universally on EVERY device including desktop: `336dp` Android / `312dp` iOS-Web-Desktop), while 5×5 Hard fits standard `360dp` Android (overflows `< 354dp` Android / `< 334dp` iOS-Web). |
| **`F4` (`GAME-07`, High):** 13 pre-existing games accumulate wrong-answer time into speed | **UPHELD factually → Downgraded High → Medium** | Reviewer B spot-checked 6/6 and confirmed, but noted `accuracy` multiplies the formula (`0%` = `0.0`), making this a non-monotonic equal-accuracy scoring flaw rather than a pure-mashing farm. |
| **`P2-05` (Medium):** `domain-insights.ts` `windowMovement` drops first in-window delta | **Downgraded to Opportunity (`OPP-01`)** | Reviewer A found `analytics/__tests__/analytics.test.ts:186` explicitly pins `last - first = 0` for 1-session windows — a documented product-semantics choice, not an implementation bug. |
| **`S4-03` (`GAME-02`, High):** Mirror Mosaic double-clear claim | **Refined (completion protected; non-final taps vulnerable)** | Reviewer B verified `roundResolvedRef` prevents double-clearing the round, while non-final tile taps still double-count and multi-touch clobbers `matchedKeys`. Echo Pulse & Brevity Trim upheld as High. |
| **`P2-10` (Medium):** Rewards concurrent `db.transaction()` | **Refined to Low (native-only UX toast)** | Reviewer A verified `AsyncQueue` serializes Web cleanly; native throws `SQLiteReentrantTransactionError` caught safely with zero ledger corruption. |
| **`SEC-01` (High):** Vercel web hosting security | **Refined to Medium** | Reviewer A noted impact is bounded today by personal-preview static offline SPA with no backend auth/cookies/secrets (would escalate to High if opened publicly). |
| **`DB-05` (High on Web):** Web backup export failure | **Rated Medium overall (High on Web)** | Consistent with `DB-01`–`DB-03` severity calibration under personal-preview scope. |
| **`ARCH-02`/`P2-03` (`SYS-02`, High):** Blitz wipe resurrection | **Refined to Medium (exact OR-guard conditions)** | Reviewer A pinned the exact condition: post-wipe runs either silently drop new legitimate bests (when neither metric beats pre-wipe max) OR resurrect wiped values into SQLite (when one metric beats pre-wipe max). |

---

## 3. Residual Unexamined Boundaries

- Binary artwork visual review on native displays, historical campaign evidence trees (`docs/redesign/evidence/`, `docs/certification/`, `docs/bugfixes/`), historical `.agent/_tasks` / `checkpoints`, and IDE config files were inventoried only.
- Live Vercel HTTP response headers / SSO behavior, live native Android/iOS compilation and runtime execution, physical-device frame pacing/battery/thermal profiles, and TalkBack/VoiceOver assistive walkthroughs remain outside this read-only audit boundary.
