# Brain Training — Atelier Product Redesign, Gameplay Refinement & Personal-Use Qualification Master Plan

**Status:** GATE A APPROVED · `081`–`087` DELIVERED (PR #3 MERGED `6b35abf2`; PR #4 CLOSEOUT `fix/087-qualification-remediation`) · **DEVELOPMENT FROZEN — PERSONAL-USE CANDIDATE — REMAINING HARDWARE QUALIFICATION DEFERRED**  
**Date:** 2026-12-08  
**Baseline SHA (Phase A start):** `7ae92739ff26979e94c901d0d15d12aecb244006` (`Merge pull request #2 from quantdale/fix/save-new-backups`)  
**Delivered Integration:** PR #3 merged at `6b35abf27ae14370d857bbfc1212c4f0a39b50b8` (4/4 post-merge CI green, 0 Codex findings); PR #4 (`fix/087-qualification-remediation`) adds seamless inter-game workout transitions + async skip/continue/exit race coordination, 12-week Progress heatmap layout fix, clean Profile sensory rows, fresh Release x86_64 smoke verification, and maintenance-freeze closeout.  
**Repository:** `quantdale/brain-training` · Remote `origin` (`https://github.com/quantdale/brain-training.git`) · Branch `main`  
**Active Governance Campaign (preserved valid per `validate-repo-state.mjs` schema; owner-frozen for maintenance):** `080-native-product-quality` (`ACTIVE` — owner temporarily shelving project to focus on StudyMaker; no automatic successor campaign authorized).

---

## 1. Executive Summary

This document is the single canonical Phase A master plan reconciling Campaign `080-native-product-quality`, the December 7 production-readiness audit (`docs/audits/production-readiness/`), and the exhaustive December 8 product, visual, gameplay, architecture, and simplification audit of `quantdale/brain-training`.

The repository already has a strong offline-first React Native + Expo SDK 57 + TypeScript + SQLite foundation with 42 modular games, 8 domains, Workout V3, append-only economy/rating ledgers, backup/restore portability, and green hosted CI at `7ae92739`. However, direct inspection of all 20 routes, 66 bundled assets, all 42 games, and real native baseline screenshots revealed three systemic gaps preventing the app from feeling like a cohesive, joyful, Brilliant.org-caliber daily cognitive gym:

1. **Fragmented Workout & Cluttered Chrome:** Daily Workout currently pushes 8+ stack routes (`Home → Game1 Intro → Play → Results1 → Game2 Intro → ...`) with no unified workout summary; Home stacks 10+ sections including redundant Quick Actions and 4 duplicate subtitles; standalone game entry forces a double-intro wall (`Games → Game Detail → GameHost Intro → Passive Text Tutorial`); Progress stacks 17 blocks of textbook disclaimers; and light-mode gameplay embeds white cards inside a hardcoded dark navy stage (`theme.stage = '#172132'`).
2. **Uneven Gameplay Quality & Catalog Redundancy:** Zero of the 42 games use `react-native-svg`, `react-native-reanimated`, or `react-native-gesture-handler` (even though all three are already installed in `apps/mobile/package.json`). Several games have newly confirmed fatal gameplay/fairness defects (Number Line prints exact `Your position: XX.X%` live; Word Chain prints the required first letter and only 1 option starts with it; Target Count always places the answer in the 3rd/median button; Color Match prints the graded swatch name; Visual Search is an O(1) orange square on blank tiles; Signal Watch's 250ms ticker causes +50% timing drift on Expert; Flexibility has 3 near-identical 2×2 card-matching games; Memory has 3 tile-flash sequence clones).
3. **Open Integrity, Data & Asset Seams:** While Wave A (`31c4e722`) and PR #2 (`57ba8361` / `7ae92739`) closed `PR-01` (CI APK/web uploads), `PR-02` (dependency gate), `PR-03` (legacy upgrade source), `PR-04` (backup collision), and the `PR-10` byte budget, critical data/economy/evidence seams remain open (`PR-05`..`PR-28`), alongside 923 KB of unused statically bundled 3D domain PNGs (36% of app media), a 41-vs-1 cover style clash (`speed-reaction-time.png`), 3× mounted `RewardCelebrationHost`, production-bundled `/prototype` (~75 KB), and 17+ base-token contrast violations.

**Target End State:** A cohesive, offline-first, phone-first personal-use cognitive gym with an original **Atelier Light & Dark** design system, unified flat-2D geometric art across all 8 non-colliding domains, **35 zero-overlap purpose-designed games** (42 → 35 via 5 evidence-backed merges and 2 retirements with full historical-data tombstone protection), **ONE continuous Daily Workout session** with atomic single-transaction leg commits, interactive play-to-learn tutorials, calibrated domain ratings, clean simplified secondary surfaces, and verified personal-use qualification — delivered through **7 finite, dependency-ordered OpenSpec changes (`081`–`087`)** and Codex-reviewed GitHub PRs.

---

## 2. Companion Planning Deliverables

| Document | Purpose |
| --- | --- |
| [REFERO_AND_DESIGN_SYSTEM.md](./REFERO_AND_DESIGN_SYSTEM.md) | Mandatory Refero MCP research log (Brilliant #166, Duolingo #5, Atoms #99, Imprint #188, BoldVoice #112) + complete Atelier Light & Dark token, domain, typography, motion, haptic, audio, and accessibility contract |
| [GAME_AND_SCREEN_DISPOSITION_MATRIX.md](./GAME_AND_SCREEN_DISPOSITION_MATRIX.md) | Complete 42-game inventory & disposition (`22 KEEP+POLISH`, `13 REDESIGN`, `5 MERGE`, `2 RETIRE` → `35` active), historical-data tombstone compatibility contract, and complete 20-route + 5-overlay screen disposition matrix |
| [ASSET_MANIFEST.md](./ASSET_MANIFEST.md) | Complete 66-file baseline asset audit, durable manifest for all 8 Phase A design mockups/contact sheet (with honest quota/503/provider accounting), and bounded Phase B asset production plan |
| [PROPOSED_ADRS.md](./PROPOSED_ADRS.md) | Draft **ADR-0008** (First-Party Adoption of Installed Reanimated 4 + Gesture Handler 2 + SVG) and **ADR-0009** (Calibrated Lifetime+Recency Rating, Daily Workout Membership Weighting & Retired-Game Tombstones) — awaiting Gate A approval |
| [mockups/README.md](./mockups/README.md) | Visual contact sheet linking all 8 verified Light & Dark high-fidelity mockup sheets side-by-side with baseline Android screenshots |

---

## 3. Repository Ground Truth, Freshness & Baseline Verification

### 3.1 Git & Remote Forensics (`CURRENT`)
- **Checkout:** `D:/Documents/tryPython/brain-training` (single canonical worktree, no stashes, no submodules).
- **Remote:** `origin` → `https://github.com/quantdale/brain-training.git` (`PUBLIC`, proprietary `LICENSE`).
- **Heads:** `HEAD == main == origin/main == 7ae92739ff26979e94c901d0d15d12aecb244006`.
- **Branches:** Local/remote `fix/save-new-backups` (`57ba8361`) is already merged into `main` via PR #2 (`7ae92739`); safe to prune only after Phase B/C authorization.
- **Preserved Pre-Existing Local State (untouched in Phase A):**
  - `scripts/android/install.sh` (unstaged local formatting-only diff in `case` block)
  - `docs/audits/2026-12-07-due-diligence/` (pre-existing untracked audit drafts)
- **Hosted CI at Exact SHA `7ae92739`:**
  - App CI `47944766569` — `SUCCESS`
  - Android Build Smoke `47944766543` — `SUCCESS`
  - iOS Build Smoke `47944766614` — `SUCCESS`
  - Repository Integrity `47944766400` — `SUCCESS`

### 3.2 Local Baseline Checks Executed at `7ae92739`
| Check | Result | Notes |
| --- | --- | --- |
| `node scripts/validate-repo-state.mjs` | **PASS** | Active campaign `080-native-product-quality` |
| `node scripts/generate-game-registry.mjs --check` | **PASS** | 42-game registry current |
| `node scripts/generate-spec-store.mjs --check` | **PASS (baseline)** | 142 canonical specs matched at `7ae92739`; intentionally NOT regenerated during Phase A for new unapplied proposals `081`–`087` — `081` runs `generate-spec-store.mjs` atomically on the first approved Phase B commit so CI stays green |
| `node scripts/validate-task-ownership.cjs` | **PASS** | Ownership graph valid |
| `node scripts/validate-offline.mjs --check` | **PASS** | 997 production files clean |
| `node scripts/validate-secrets.mjs --check` | **PASS** | 4,123 tracked text files clean |
| `node scripts/validate-workflows.mjs` | **PASS** | 4 workflow files valid |
| `node scripts/validate-affected.mjs --check-sync` | **PASS** | 21 areas, 57 patterns synced |
| `node scripts/validate-expo-alignment.mjs` | **PASS** | 24 Expo-family pins aligned (`reanimated@4.5.1`, `gesture-handler@~2.32.0`, `svg@15.15.4` aligned) |
| `node scripts/qa/validate-runtime-qa-contract.mjs` | **PASS** | Contract valid |
| `node scripts/artwork/generate-covers.mjs --check` | **PASS** | 42 covers, 564,235 B |
| `openspec validate --all --strict` (v1.9.0) | **PASS** | 207 passed, 0 failed (before Phase A proposals) |
| `apps/mobile` `npm run typecheck` (`tsc --noEmit`) | **PASS** | Exit 0 |
| `node scripts/validate-dependency-audit.mjs` | **PASS** | Exit 0 (3 accepted advisories, 0 unallowlisted) |
| `D:\Tools\artemis` `uv run artemis doctor --json` | **PARTIAL / READY** | Python, config, host, Gemini key, FFmpeg+scrcpy PASS; `android_adb` WARN (no emulator currently booted; 5 AVDs installed incl. `braintraining-qa36`) |
| Native runtime play / physical Android & iOS | **NOT VALIDATED** | Intentionally not booted/mutated in Phase A; scheduled in `087` personal-use qualification |

### 3.3 Audit Coverage Map & Exclusions
- **Deep source audit (100% coverage):** All 20 routes under `apps/mobile/src/app/`, `src/theme/`, `src/components/{ui,game-ui,game-host,discovery,sensory,spotlight}/`, `src/workout/`, `src/db/`, `src/data-portability/`, `src/rating/`, `src/progression/`, `src/rewards/`, `src/cosmetics/`, `src/streaks/`, `src/sdk/`, all **42/42 games** (`game.json`, `versions.ts`, `generator.ts`, `reducer.ts`, `screen.tsx`, `tutorial`, `scoring.ts`), all 66 assets under `apps/mobile/assets/`, dormant subsystems (`prototypes`, `assistant`, `sync`, `entitlements`, `notifications`, `governance`), and core scripts (`validate-repo-state`, `generate-spec-store`, `validate-task-ownership`, `artifact-integrity`, `install.sh`).
- **Visual baseline inspection:** 9 real native Android baseline screenshots (`docs/bugfixes/ui-scaling/screenshots/default-font1-*.png`), all 9 domain/workout PNGs, `app-icon.png`, and representative game cover PNGs.
- **Explicit exclusions in Phase A:** No full Jest/coverage execution (hosted App CI `47944766569` verified at exact SHA `7ae92739`; full local Jest runs in Phase B/C), no live emulator boot or APK install, no iOS Simulator/physical run (Windows host), no `node_modules` deep audit.

---

## 4. Prioritized Findings Register & Campaign 080 / WP Reconciliation

### 4.1 Closed or Mitigated Since Dec 7 Audit (`31c4e722` .. `7ae92739`)
- **PR-01 (WP-00, CI half):** CLOSED — PR #2 removed Android APK and web-dist artifact uploads from CI workflows. *(Owner repo-visibility decision vs proprietary `LICENSE` remains open.)*
- **PR-02 (WP-01):** MITIGATED — `glob` GHSA-c6wh-w8c3-cv3g accepted as time-boxed `build-dev-toolchain` waiver (`reviewBy: 2027-06-30`); dependency gate exits 0.
- **PR-03 (WP-02, source half):** CLOSED — `normalizeLegacyIntegerStorage()` runs before v14 backfill with 11 regression tests. *(Native upgrade proof Q-06 remains open in `087`.)*
- **PR-04 (WP-03, overwrite half):** CLOSED — `saveNew` sibling allocation + `BackupNameCollisionError` inside serialized transport.
- **PR-10 (WP-03, byte budget half):** CLOSED — Unified 64 MiB UTF-8 byte budget (`assertBackupTextFits`).
- **PR-22/23 (WP-04, P0 half):** PARTIALLY CLOSED — `planObs` removed from `workout-journey.mjs`; `install.sh` split into `--no-install` + serial `adb install`.

### 4.2 Open Findings Mapped to OpenSpec Changes `081`–`087`

| ID | Priority / Severity | Status | Summary & Source Evidence | Target Change |
| --- | --- | --- | --- | --- |
| **PR-05** | P0 / High | Confirmed | Transaction read visibility leaks uncommitted `previewImport` (`db/adapters/expo.ts:146-157`), swallowed rollback errors (`transaction-scope.ts:190-195`), unserialized concurrent writers, decisive workout/streak evidence checked outside tx | `081` |
| **PR-09** | P0 / High | Confirmed | `db/workout.ts:364-397` unindexed `json_extract` scan with `LIMIT 500` can drop valid leg settlements | `081` |
| **PR-11** | P1 / High | Confirmed | `data-portability/apply.ts:167-179` `Math.min` erases legitimately purchased streak items on Merge while preview claims lossless preservation | `081` |
| **PR-13** | P1 / High | Confirmed | `rating/pipeline.ts:149-167` unbounded additive rating drift on constant skill; dead Stroop Adaptive (`difficulty.ts:105`); accuracy-based Adaptive in Rule Grid / Target Count / Code Cracker / Reaction Time / Missing Operator; Pattern Tap Back 0.44 cap | `081`, `084`–`086` |
| **PR-14** | P1 / Medium | Confirmed | `validate-provenance.mjs` stem-only checks miss helper/reducer changes; outcome-dependent Adaptive cues untraced | `081` |
| **PR-21** | P1 / High | Confirmed | Paid `accent` & `celebration` cosmetics have zero visual effect; `SpotlightCard` ignores featured difficulty & can pick `word-match`; `'milestone:<id>'` XP source unmatched in `rewards/history.ts:40` | `081`, `087` |
| **PR-22/23** | P1 / High | Confirmed | `artifact-integrity.mjs:372-412` checks checkout instead of resolved commit tree; `install.sh:77-81` checks `pm path` only without installed APK digest match | `081` |
| **PR-24** | P1 / Medium | Confirmed | `file-transport.ts:333-351` `copyToCacheDirectory: true` never cleans app-owned picker cache copies; `forward-compat.ts:132-146` silent key drop | `081` |
| **PR-12** | P2 / Medium | Confirmed | Economy full-table `SUM` on writes, `today.ts` linear day walk, `domain-insights.ts:103-105` equal-timestamp chart reversal | `081` |
| **AT-01** | P0 / High | Confirmed | **Number Line `%` spoiler (`number-line.tsx:245`)**: displays exact `Your position: XX.X%` + decile ticks during live play, spoiling spatial estimation | `085` |
| **AT-02** | P0 / High | Confirmed | **Word Chain trivialization (`screen.tsx:485`, `generator.ts:96`)**: prints `${requiredFirstLetter}…` AND filters distractors so only 1 option starts with it | `086` |
| **PR-15** | P0 / High | Confirmed | **Disclosed/broken puzzles**: Target Count always median button; Color Match prints swatch color; Reaction Time wait copy leaks NO-GO; Deduction Table zero cross-attribute clues; Order Path unshuffled solution-order clues; Rule Flip `switchArmMs` leaks uncued switch; Transform Match hidden-transform ambiguity; Task Switch hidden `1–4/5–9` split; Coordinate Turn hidden `(0,0)`/axes | `084`–`086` |
| **PR-16** | P0 / High | Confirmed | `timers.ts:74-118` callbacks read latest ref without cue/epoch retirement; 7+ games lack `handleStart` double-tap guard (`DuplicateSessionStartError`); missing `paused` guard in `next-round`; Mental Rotation tutorial double-tap crash | `084`–`086` |
| **PR-18** | P0 / High | Confirmed | Equation Builder `Group`+`Undo` leaves orphan `(` and enabled Submit silently no-ops; Sentence Builder rejects valid fronted English orders & instant-fails on 1 tap; `content/registry.ts` omits 3 language banks | `085`, `086` |
| **AT-03** | P1 / High | Confirmed | **Signal Watch timing jitter (`screen.tsx:69`)**: `TIMER_TICK_MS = 250` causes +50% exposure drift on 500ms Expert trials | `084` |
| **AT-04** | P1 / High | Confirmed | **Odd One Out CVD trap (`generator.ts:47,61`)**: red-vs-green identical circles + 11-variant ceiling + missing a11y deviation labels | `084` |
| **AT-05** | P1 / High | Confirmed | **Visual Search O(1) pop-out + clock drain**: solid orange square on blank tiles, drains session clock on manual `"Next round"`, hardcoded `#FFFFFF` theme check | `084` |
| **AT-06** | P1 / High | Confirmed | **Running Order perception & paradigm bugs**: zero ISI/animation on consecutive repeated symbols; `recallLength === streamLen` drops zero items | `084` |
| **AT-07** | P1 / Medium | Confirmed | **Missed targets marked green ✓ (`'correct'`)** in both `memory-grid-recall` and `attention-symbol-tracker` | `084` |
| **AT-08** | P1 / High | Confirmed | **Wrong answers inflate speed metrics** in `speed-quick-compare` (`scoring.ts:144-152`) and `math-missing-operator` (`reducer.ts:134`) | `085` |
| **AT-09** | P1 / Medium | Confirmed | **Value Order scale separation**: Expert expressions max at 225 while plain numbers hit 1000; Easy (`0` expr) duplicates `speed-order-sweep` | `085` |
| **PR-17** | P1 / High | Confirmed | Pre-commit cue onsets (9+ games); Reaction Time `onPress` lift lag; Tap Rush 44dp edge clip & pre-layout clock burn; Fast Math Adaptive budget norm mismatch; Word Chain partial timeout double-charge; Task Switch opener counted as repeat; Grid Nav `hardPlayed === 0` caps score at 0.80; Fold Match fallback degeneracy | `084`–`086` |
| **PR-19** | P1 / High | Confirmed | Number Line Expert >200 single-step swipes in 6s; Tap Rush TalkBack blocker (`pointerEvents="none"`); Code Cracker color-only peg history; Mental Rotation color-only blocks; Grid Nav silent start cell; missing persisted `reduceAnimations` toggle | `082`, `084`–`086` |
| **PR-06/07/08/20** | P1 / High | Confirmed | Retained Home ignores `null` after Wipe/Replace; paid reroll ambiguous ack + `"workout-reroll"` ledger mismatch; cold `EMPTY_HOME` plan capture; cross-length template fallback; `/results?id=<bad>` silently loads latest session & advances workout; disconnected 8-hop Daily Workout stack | `083` |
| **AT-10** | P1 / High | Confirmed | **Design system & shell defects**: hardcoded dark `theme.stage` inside light mode; 17+ base-token contrast violations; gold→teal `currency` dark flip; `Radii.small === Radii.medium === 8`; missing `+not-found.tsx`, root `ErrorBoundary`, and `SplashScreen` hold | `082` |
| **AT-11** | P1 / High | Confirmed | **Asset waste & style clash**: 8/9 statically bundled 3D domain PNGs (923 KB = 36% of media) never rendered; 1 3D clay cover (`speed-reaction-time.png`) clashes against 41 flat covers | `082`, `087` |
| **AT-12** | P1 / Medium | Confirmed | **3× mounted `RewardCelebrationHost`** (`Home`, `Profile`, `Rewards`) fires duplicate overlays & SR announcements; dual toast+banner spam in `rewards.tsx`; hardcoded `router.replace("/(tabs)/profile")` breaks back stack | `082`, `087` |
| **AT-13** | P2 / Medium | Confirmed | **Production dead code & clutter**: `src/app/prototype.tsx` + `src/prototypes/` (~75 KB) bundled in production; unused `expo-symbols`, `ArcadePalette`, `ArcadePanel`, `Spark`; 7/22 + 3/20 passive text tutorials; duplicate Score strip in 19+ games; 10+ textbook `explainMetric` disclaimers on Progress | `082`, `084`–`087` |
| **AT-14** | P2 / Medium | Confirmed | **Catalog redundancy**: 7 overlapping games (`pattern-tap-back`, `sequence-memory`, `color-match`, `word-match`, `cue-shift`, `rule-flip`, `transform-match`) dilute daily workouts and maintenance focus | `081`, `084`–`086` |
| **PR-25..28** | P2 / Medium | Confirmed | Test signal / Node fixture CI inclusion (`PR-25`), governance doc continuity (`PR-26`), exact-SHA native Android/ARTEMIS + iOS qualification (`PR-27`, `Q-02..Q-10`), and per-game glue/dead-code cleanup (`PR-28`) | `081`, `082`, `084`, `087` |

---

## 5. Lawful Campaign 080 Reconciliation & Phased OpenSpec Roadmap (`081`–`087`)

### 5.1 Governance & Campaign Transition (Proposed for Gate A Approval)
- During Phase A, `.agent/GOVERNANCE.json` and `openspec/specs/` remain untouched (`activeCampaign: "080-native-product-quality"`). Because `scripts/generate-spec-store.mjs --check` is a required push-path CI gate scanning all `openspec/changes/*/specs/*/spec.md`, the first approved Phase B commit in `081` MUST run `node scripts/generate-spec-store.mjs` atomically alongside `openspec/changes/081..087` so CI remains green throughout Phase B.
- Upon Gate A approval, rather than maintaining two competing active campaigns or prematurely marking `080` complete without native evidence, we will execute the repository's supported multi-change program workflow (`GOVERNANCE.activeProgram` once `080` is cleanly superseded/reconciled, OR execute `081`–`087` sequentially as the authorized delivery plan closing every remaining open 080/WP item before final `087` qualification).
- **Finite stop condition:** Execution terminates once `081`–`087` are implemented, verified, qualified on the personal-use device matrix, and merged via Codex-reviewed PRs. No successor campaign is invented after `087`.

### 5.2 Change Dependency Graph & Complexity Estimate

```text
  [081 Core Integrity, Rating ADR-0009 & Tombstones]  (L · High Data Risk)
            │
            ▼
  [082 Atelier Design System, ADR-0008 Motion & Cleanup]  (M · Medium Risk)
            │
            ▼
  [083 Home Redesign & Continuous Workout Runner]  (L · High Flow Risk)
            │
            ▼
  [084 Shared GameHost/SDK + Wave 1: Memory (7→5) & Attention (5)]  (L · Medium-High Risk)
            │
      ┌─────┴─────┐
      ▼           ▼
[085 Wave 2:   [086 Wave 3: Lang (5→4), Logic (5),
 Speed (5→4)    Flexibility (5→3), Spatial (5→4)]   (L each · Parallel-Safe by Game Dir!)
 & Math (5)]
      └─────┬─────┘
            ▼
  [087 Games/Progress/Profile Redesign, Simplification & Personal-Use Qualification]  (L · Delivery Gate)
```

*(Note: `085` and `086` have disjoint `apps/mobile/src/games/<id>/` write surfaces and can execute with up to 7 parallel coder agents once `084` locks shared `GameHost`/`useGameRunner` seams. The orchestrator exclusively owns shared hotspots: `db/schema.ts`, `theme/tokens.ts`, `GameHost`, `registry/`, generated specs, `package.json`, and `.agent/` state.)*

### 5.3 Personal-Use Qualification Matrix (Phase C / Change `087`)
- **Source & Contract Gates (Mandatory PASS):** `validate-repo-state`, `generate-game-registry --check`, `generate-spec-store --check`, `validate-task-ownership`, `validate-offline --check`, `validate-secrets --check`, `validate-workflows`, `validate-affected --check-sync`, `validate-expo-alignment`, `validate-runtime-qa-contract`, `openspec validate --all --strict`, `tsc --noEmit`, whole-package `eslint . --max-warnings=0`, full Jest + coverage floors, Node QA suites, `validate-dependency-audit`.
- **Android Native Qualification (Primary Target):** Dedicated AVD (`braintraining-qa36` or clean disposable AVD, emulator-local input only, zero host mouse/keyboard interference) + external Google ARTEMIS (`D:\Tools\artemis`) driving fresh-start & returning-profile E2E journeys: Home → Continuous 4-leg Daily Workout (including tutorial, pause/background/kill-recovery, skip, paid reroll, unified summary, next-launch persistence) → all 35 active games (light & dark, compact & normal, reduced motion, muted play) → Games Library → Progress → Profile/Backup/Restore/Wipe → before/after screenshot contact sheets + gfxinfo/PSS/startup comparison vs baseline.
- **iOS & Physical Hardware Qualification:** Hosted iOS Build Smoke + local/physical Android/iOS installation where hardware is connected; any unavailable hardware tier (e.g., physical iPhone/macOS Simulator on this Windows host) is honestly classified `BLOCKED_EXTERNAL` / `NOT VALIDATED`, never faked green.
- **Delivery Policy:** Scoped feature branches → GitHub PRs → mandatory `@codex review` loop until clean → merge only when all 4 required CI workflows pass at exact head SHA; zero public APK/IPA/web-bundle artifact uploads; zero store submission or telemetry.

---

## 6. Explicit Decisions Requested at Gate A

1. **Product & Visual Direction:** Approve the **Atelier Light & Dark** visual system and the 8 high-fidelity mockup/contact-sheet deliverables (`mockups/01..08`).
2. **42 → 35 Game Catalog Rationalization:** Approve the 5 merges (`memory-pattern-tap-back` & `memory-sequence-memory` → `memory`; `flexibility-cue-shift` & `flexibility-rule-flip` → `flexibility-card-sort`; `spatial-transform-match` → `spatial-mental-rotation`), 2 retirements (`speed-color-match`, `language-word-match`), and 13 mechanic redesigns — all protected by immutable historical-data tombstones.
3. **Proposed ADR-0008:** Approve first-party use of already-installed `react-native-reanimated@4.5.1`, `react-native-gesture-handler@~2.32.0`, and `react-native-svg@15.15.4` (amending ADR-0001 / Constitution §3; zero new dependencies).
4. **Proposed ADR-0009:** Approve calibrated lifetime+recency domain ratings, real daily workout membership weighting, and the retired-game tombstone registry contract.
5. **Campaign 080 Transition & Public Repo Policy (WP-00):** Approve executing `081`–`087` sequentially to absorb and close remaining open `080`/`WP` items, and confirm whether `quantdale/brain-training` stays public (CI APK/web uploads already removed) or will be made private by the owner separately.
