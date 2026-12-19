# Repository Inventory & Coverage Matrix

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Architecture Audit](ARCHITECTURE_AUDIT.md) · [Verification & Evidence](Evidence.md)

**Audited Code Baseline:** `cad27da31b7fea66f137c30ab07a5200f45deee5` (`origin/main` at parking; code-identical to `b2e9341d` on `audit/parked-forensics-20261219`).
**Repository Size at `cad27da3`:** `5,330` tracked files (`698` Jest test files: `694` under `apps/mobile/src/` + `4` under `apps/mobile/plugins/`; `18` Node QA test files under `scripts/`).

> **Workstation State Note (2026-12-19):** Canonical `origin/main` is `cad27da3`. Local `main` on the host workstation was fast-forward merged to `b2e9341d` and contained 85 unrelated uncommitted modifications + 13 untracked files, alongside an existing detached worktree `scaling-baseline-b2e9341d`. All observations in this audit were gathered strictly read-only from an isolated worktree checked out on `audit/parked-forensics-20261219` (`b2e9341d` / `cad27da3` app code) with a clean `npm ci` install of `cad27da3`'s exact `package-lock.json`.

---

## 1. Complete Repository Coverage Matrix

**Depth Legend:**
- **D (Deep):** Line-by-line code tracing of primary logic, boundaries, and failure paths, supplemented where noted by deterministic Node probes or direct gate execution.
- **P (Partial):** Targeted inspection of key files, interfaces, call-sites, and integration boundaries (not every line read).
- **I (Inventory Only):** Tracked files enumerated and accounted for; contents not audited line-by-line (historical campaign evidence, binary art, IDE/editor config).

Notice the major upgrade from prior checkpoint `b2e9341d`: **all 18 previously `I`-only runtime subsystems under `apps/mobile/src/` have now been audited to `D` or `P`**, along with `apps/mobile/assets/`, `apps/mobile/plugins/`, `apps/mobile/src/brio/` (100% including `game-previews.tsx` and `blitz-screen.tsx`), all 43 games, and all 17 repository validators + ESLint + dependency audit + full Jest JSON taxonomy.

| Directory / Subsystem | Files | Tests | Prior (`b2e9341d`) | Current Depth | Focus & Audit Findings |
|---|---:|---:|---|---|---|
| `(root)` (`AGENTS.md`, `LICENSE`, `README.md`, `ONBOARDING.md`, configs) | 8 | 0 | P | **D** | Authority conflicts (`AGENTS.md` vs Constitution §3 Reanimated `REL-02`), proprietary `LICENSE` on public repo (`REL-05`) |
| `.github/workflows` (4 workflows) | 4 | 0 | D | **D** | All 4 red at `cad27da3` (`QA-01`), `9bbcb53e` true failure cause, unpinned `npx expo-doctor` (`SEC-04`), `ios-build-smoke` interpolation (`SEC-05`) |
| `.agent/` (`GOVERNANCE.json`, `STATE.md`, `CURRENT_CAMPAIGN.md`, `GOAL.md`, `KNOWN_ISSUES.md`, `VALIDATION.md`, `DEPENDENCY_AUDIT.md`, `IMPACT_MAP.md`) | 43 | 0 | P | **D** | Parked vs `ACTIVE` 080 (`SYS-05`), `DEPENDENCY_AUDIT.md` allowlist drift (`REL-03`), `VALIDATION.md:11` factual error (`QA-01`) |
| `.agent/{_tasks,checkpoints,history,modes,skills,specs,tasks,workflows}`, `.agents/`, `.claude/`, `.kimi-code/`, `.opencode/` | 177 | 0 | I | **I** | Historical campaign task packets & agent recipes (non-runtime) |
| `apps/mobile (root)` (`app.json`, `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.js`, `metro.config.js`, `vercel.json`) | 13 | 0 | P | **D** | Expo lock drift (`REL-01`), unused Reanimated/Worklets/GestureHandler (`REL-02`), `minSdk` default 24 (`REL-05`), Vercel headers/URL budget (`SEC-01`), `reactCompiler` + 333 ESLint errors (`QA-05`) |
| `apps/mobile/.vscode` | 2 | 0 | I | **I** | Editor settings only |
| `apps/mobile/assets` (80 files, 11.05 MB) | 80 | 0 | I | **D** | Byte-level audit: `8.71 MB` world JPGs, `app-icon.png` has JPEG `ffd8ffe0` bytes & duplicates `app-icon-game.jpg`, `540 KB` legacy Atelier PNGs (`PERF-01`) |
| `apps/mobile/jest` (`setup.js`) | 1 | 0 | I | **D** | ADR-0008 Reanimated 4 mock, `better-sqlite3` wiring, console-signal strictness |
| `apps/mobile/plugins` (3 plugins + 4 test suites) | 7 | 4 | P | **D** | Backup XML rules verified (`SP.md`), `with-deterministic-version.js` missing `ANDROID_VERSION_CODE` override (`REL-04`), NDK pin verified |
| `apps/mobile/scripts` | 1 | 0 | I | **P** | Local helper checked for presence/safety |
| `apps/mobile/src/__tests__` | 21 | 21 | P | **D** | Full Jest JSON classification: `navigation-contract.test.ts` & `safe-back-catalog.test.ts` failures (`SYS-08`, `QA-05`); 3 opt-in perf probes verified classified |
| `apps/mobile/src/achievements` | 11 | 5 | I | **D** | 100% logic read (`chains`, `definitions`, `evaluate`, `rewards`, `types`): hidden from UI until complete (`UX-08`), delayed unlock via Blitz/streak (`SYS-02`, `P2-06`) |
| `apps/mobile/src/analytics` | 35 | 12 | I | **D** | All 23 non-test files read: `INT-01` 100% clamp (`INT-01`), `Math.max(...values)` stack overflow (`PERF-02`), `windowMovement` (`OPP-01`), future-date filters & `balanceCoverage > 1` (`P2-13`) |
| `apps/mobile/src/app` (21 routes + 34 tests) | 57 | 34 | P | **D** | All routes audited: `_layout` missing cosmetics boot hydration (`UX-06`), `workout/[key]` envelope bypass (`SYS-07`), Web export crash (`DB-05`), `rewards.tsx` reentrancy (`P2-10`), `about.tsx` copy (`UX-11`), orphaned `cortex-lab` & `progress-activity` (`OPP-03`), 24 failing route test suites classified (`QA-05`) |
| `apps/mobile/src/assistant` | 4 | 1 | I | **D** | Verified clean dormant scaffold (0 runtime callers, `OPP-03`) |
| `apps/mobile/src/bootstrap` | 2 | 1 | I | **D** | Verified solid fail-fast bootstrap (`run-bootstrap.ts`); 1 stale test (`35` vs `43`) |
| `apps/mobile/src/brio` (12 files, ~10,000+ LOC) | 12 | 0 | D | **D** | 100% audited: `SYS-06` native layout collapse/clipping, `UX-06`–`UX-11`, `GAME-01`, `GAME-08`, `SYS-01`/`02`/`04`/`08`/`10`, `UX-02`/`03`/`04`/`05`, zero local unit tests |
| `apps/mobile/src/components` (99 src + 70 tests) | 170 | 70 | P | **D** | `studio-persist.ts` (`INT-01`–`03`), `use-game-session.ts` (`SYS-11`), `results.tsx` & `pause-overlay.tsx` (`SYS-06`), `app-tabs.tsx` & `toast.tsx` (`SYS-10`), `settings-provider.tsx` (`SYS-09`), `game-host.tsx` QA/a11y/lifecycle, 19 failing suites classified |
| `apps/mobile/src/constants` | 3 | 1 | I | **D** | `constants/tabs.ts` orphaned (0 runtime callers; 5-tab Brio dock supersedes 4-tab Constitution §13) |
| `apps/mobile/src/content` | 9 | 5 | I | **D** | `content/registry.ts` & `storage.ts` dormant (0 runtime callers, stale comments, `OPP-03`); `types.ts` used by 3 language games |
| `apps/mobile/src/cosmetics` | 12 | 4 | I | **D** | All 8 logic files read: 5 `avatarFrame` items dead, `accent` ignored by Brio, cold start omits `setActiveCosmetics` (`UX-06`) |
| `apps/mobile/src/data-portability` | 43 | 26 | D | **D** | All 16 non-test files verified against all 13 SQLite tables: path traversal/prototype pollution/DoS controls solid; `serialize.ts` `skippedIndices` & `prismFlowBest*` gaps (`P2-12`); Web stub breakage (`DB-05`); `SP-01` |
| `apps/mobile/src/db` | 54 | 29 | D | **D** | All 24 non-test files read: native `expo.ts` + v1–16 migrations + `transaction-scope` solid; `expo.web.ts` durability (`DB-01`–`04`) & missing `PRAGMA foreign_keys`/scope parity (`DB-06`); `json_valid` v16 index bypass (`P2-14`) |
| `apps/mobile/src/entitlements` | 5 | 1 | I | **D** | Verified clean dormant scaffold (0 runtime callers, `OPP-03`) |
| `apps/mobile/src/games` (43 games, 597 src + 381 tests) | 1,023 | 381 | D | **D** | All 8 new games (32 files) read 100% line-by-line; all 6 overhauled flagships read deeply; all 29 remaining games systematically audited (`GAME-02`–`GAME-09`, `GA`–`GD`) |
| `apps/mobile/src/global.css` | 1 | 0 | I | **P** | Web typography/reset stylesheet checked |
| `apps/mobile/src/governance` | 5 | 5 | P | **D** | `frontier-audit-proposals.test.ts` fails on Brio Home re-export (`QA-02`) |
| `apps/mobile/src/hooks` | 8 | 3 | P | **D** | `use-db-data.ts` (`SYS-01`, `P2-01` falsification, `SYS-04` mount double-fetch), `use-theme.ts` vs `useBrioTheme` split (`UX-06`), `use-color-scheme.web.ts` SSR guard bypassed by Brio (`ARCH-12`) |
| `apps/mobile/src/mastery` | 5 | 2 | I | **D** | `mastery/engine.ts`: contradicts Worlds fake stars (`UX-09`), unreachable branches at lines 127 & 133 (`P2-15`) |
| `apps/mobile/src/notifications` | 5 | 1 | I | **D** | Verified clean dormant scaffold (0 runtime callers, `OPP-03`) |
| `apps/mobile/src/personalization` | 9 | 2 | P | **D** | Signals & weights traced into `workout/v3.ts` (`W-01`, `W-03`, `W-04`) |
| `apps/mobile/src/platform` | 8 | 2 | I | **D** | `local-calendar.ts`, `layout.ts`, `keyboard.tsx`, `touch.ts`, `capabilities.ts` audited |
| `apps/mobile/src/progression` | 8 | 4 | P | **D** | `sync.ts`, `seeding.ts`, `focus-sync.ts` audited (`SYS-02` Blitz & `P2-06` streak missing focus-sync invalidation) |
| `apps/mobile/src/quests` | 18 | 9 | I | **D** | All 9 logic files read: rollover, catch-up, & claim idempotency sound; active quests invisible in UI (`UX-08`) |
| `apps/mobile/src/rating` | 11 | 6 | P | **D** | `pipeline.ts`, `composite.ts`, `levels.ts`, `xp-hook.ts`: `INT-01` 0–1 vs 350–920 collapse, `P2-04` `brainIndex` divergence, `W-04` Attention K-factor decay skew |
| `apps/mobile/src/registry` | 6 | 3 | D | **D** | 43 active manifests + 7 retired tombstones reconciled (`P2-07` broken Recent Sessions nav to retired IDs) |
| `apps/mobile/src/rewards` | 7 | 4 | I | **D** | `inbox.ts`, `history.ts`, `celebration.tsx` audited; claim atomicity sound |
| `apps/mobile/src/routing` | 6 | 2 | I | **D** | `raw-link-budget.ts`, `route-params.ts`, `finish-workout.ts`, `use-route-focus-effect.ts` solid (`SYS-07` `/workout/[key]` bypasses `parseCanonicalInstanceKey`) |
| `apps/mobile/src/sdk` | 41 | 21 | P | **D** | All 20 non-test files read 100%: RNG, monotonic clock, version-pack, audio-haptics, QA dev-gating solid; `lifecycle.ts` backwards-clock edge (`ARCH-12`); 4 failing catalog suites classified (`QA-05`) |
| `apps/mobile/src/spotlight` | 2 | 1 | I | **D** | Dormant (0 runtime callers; `today-screen.tsx` re-implements simpler hash pick, `OPP-03`) |
| `apps/mobile/src/streaks` | 13 | 6 | I | **D** | All 7 logic files read: `applyRecoveryToSettings` +1 free day & 150-coin Shield strictly dominating 200-coin Recovery (`P2-06`), `frozenDays: 0` always (`P2-15`) |
| `apps/mobile/src/sync` | 6 | 1 | I | **D** | Verified clean dormant scaffold (0 runtime callers, `OPP-03`) |
| `apps/mobile/src/test-utils` | 18 | 7 | I | **D** | `root-layout-routes.ts` missing `cortex-lab` & `workout/[key]` causing 4 suite failures (`ARCH-12`, `QA-05`); `catalog-structure.test.ts` failures classified |
| `apps/mobile/src/theme` | 7 | 3 | I | **D** | `tokens.ts`, `contrast.ts`, `registry.ts`: **70/520 WCAG 2.1 failures (`A11Y-01`)**, `DEFAULT_THEME_ID = 'light'` vs `'system'` drift (`ARCH-12`) |
| `apps/mobile/src/workout` | 41 | 21 | P | **D** | `today.ts`, `v3.ts`, `personalize.ts`, `reroll.ts`, `use-workout.ts`, `session-advance.ts`, `session-provenance.ts`, `skip.ts`, `reconcile.ts`: `W-01`, `W-02`, `W-03`, `W-04` reroll v4→v2 downgrade, `P2-01` recovery traced |
| `docs/` (incl. `adr/`, `audits/`, `release/`, `reviews/`) | 554 | 0 | P | **P** | `PARKED.md`, `PROJECT_CONSTITUTION.md`, ADRs `0001`–`0009`, `APP_STORE_READINESS.md`, `2026-12-14-codex-review/`, `production-readiness/` reconciled; historical `bugfixes/`/`certification/`/`redesign/` sampled |
| `openspec/` (`changes/`, `specs/`, `reviews/`) | 2,536 | 0 | P | **P** | Strict CLI validation `221/221 PASS`, `generate-spec-store` `149/149 OK`, `087` still `in-progress (4/6)`; prior `parked-forensics` fully audited and expanded |
| `scripts/` (validators, generators, `android/`, `artwork/`, `audio/`, `certification/`, `perf/`, `qa/`) | 202 | 18 | P | **D** | All 17 repo validators & all 18 Node QA test files executed (`330/337` pass); `validate-expo-alignment`, `validate-dependency-audit`, `validate-secrets`, `validate-offline`, `validate-workflows`, `certify-clean-checkout`, `deploy-web-preview`, `generate-covers`, `avd.sh` audited |

---

## 2. Verified 43-Game Catalog Reconciliation

**VERIFIED statically** (`node scripts/generate-game-registry.mjs --check` = PASS): **43 active games** across 8 primary realms (`apps/mobile/src/games/<id>/game.json` + `index.ts` + `registry.generated.ts:631–673`), plus **7 append-only retired tombstones** in `apps/mobile/src/registry/retired.ts` (`memory-pattern-tap-back`, `memory-sequence-memory`, `speed-color-match`, `language-word-match`, `flexibility-cue-shift`, `flexibility-rule-flip`, `spatial-transform-match`) and **1 standalone 5-in-1 Blitz arcade** (`brio/screens/blitz-screen.tsx`).

**Visual/Architectural Generation Split:**
- **8 New Studio Games (`1aaf0e8e`)** — marked `Studio` below: monolithic `engine.ts` + `screen.tsx`, **0 local test files**, missing `versions.ts` (`QA-01`), missing covers (`generate-covers` FAIL), broken persistence via `studio-persist.ts` (`INT-01`–`03`).
- **6 Overhauled Flagships (`e4fded37`–`743c75ae`)** — marked `Flagship`: Brio-themed UI inlined into `screen.tsx` (leaving 6 dead + 9 tutorial-only legacy component files, `QA-04`).
- **29 Legacy Atelier Games** — marked `Atelier`: flat `useTheme()` boards dropped inside `GameHost` (impacted by `A11Y-01` token contrast regression).

| Realm | Game | Module ID | UI Era | Local Tests | Ledger | Key Confirmed Issues |
|---|---|---|---|---:|---|---|
| Attention | Beacon Drift | `attention-flanker-arrows` | Studio | 0 | [GA](GA.md) | `QA-01`, `INT-01`–`03`, `GAME-03`, `GC-01`, `SYS-11`, `UX-03` |
| Attention | Odd One Out | `attention-odd-one-out` | Atelier | 11 | [GA](GA.md) | Shared `A11Y-01` |
| Attention | Signal Watch | `attention-sustained-vigilance` | Atelier | 8 | [GA](GA.md) | Shared `A11Y-01` |
| Attention | Symbol Tracker | `attention-symbol-tracker` | Atelier | 12 | [GA](GA.md) | `GAME-09` (`bestRecall` on failed round) |
| Attention | Target Count | `attention-target-count` | Atelier | 11 | [GA](GA.md) | `GAME-07` (wrong-answer speed boost) |
| Attention | Visual Search | `attention-visual-search` | Atelier | 12 | [GA](GA.md) | Shared `A11Y-01` |
| Flexibility | Card Sort | `flexibility-card-sort` | Atelier | 11 | [GA](GA.md) | `GAME-07` (wrong-answer speed boost) |
| Flexibility | Color Stroop | `flexibility-color-stroop` | Flagship | 11 | [GA](GA.md) | `A11Y-01`, `QA-04`, `GAME-09` (350ms feedback flash) |
| Flexibility | Prism Sort | `flexibility-must-sort` | Studio | 0 | [GA](GA.md) | `SYS-06`, `QA-01`, `INT-01`–`03`, `GC-01`, `GA-02`, `GAME-09` |
| Flexibility | Task Switch | `flexibility-task-switch` | Atelier | 12 | [GA](GA.md) | `GA-01`, `GC-01` (static Adaptive), `GAME-07` |
| Language | Brevity Trim | `language-brevity-trim` | Studio | 0 | [GB](GB.md) | `QA-01`, `INT-01`–`03`, `GB-01`, `GAME-02`, `GC-01`, `GAME-09` |
| Language | Context Fit | `language-context-fit` | Atelier | 10 | [GB](GB.md) | `GAME-07` (wrong-answer speed boost) |
| Language | Sentence Builder | `language-sentence-builder` | Atelier | 13 | [GB](GB.md) | `GAME-05` (5 Easy sentences, caps giveaway, 0.70/0.90 cap), `A11Y-01` |
| Language | Word Chain | `language-word-chain` | Atelier | 9 | [GB](GB.md) | `GAME-07` (wrong-answer speed boost) |
| Language | Word Scramble | `language-word-scramble` | Atelier | 12 | [GB](GB.md) | `GB-02` (draw-dependent ceiling; only 3 ten-letter words) |
| Logic | Code Cracker | `logic-code-cracker` | Flagship | 11 | [GB](GB.md) | `A11Y-01` (2.43:1 yellow peg!), `QA-04`, `GAME-09` |
| Logic | Deduction Table | `logic-deduction-table` | Atelier | 13 | [GB](GB.md) | `GAME-07` (wrong-answer speed boost) |
| Logic | Next in Sequence | `logic-next-sequence` | Atelier | 10 | [GB](GB.md) | `GAME-07` (wrong-answer speed + `fastestMs` bug) |
| Logic | Order Path | `logic-order-path` | Atelier | 12 | [GB](GB.md) | `GAME-07` (wrong-answer speed boost) |
| Logic | Rule Grid | `logic-rule-grid` | Atelier | 12 | [GB](GB.md) | `GAME-07` (wrong-answer speed), `GAME-09` (Adaptive 0.50 floor) |
| Logic | Fourfold Links | `logic-word-connections` | Studio | 0 | [GB](GB.md) | `QA-01`, `INT-01`–`03`, `GC-01` (=Normal), `GAME-09` (dead Pause) |
| Math | Deal Hunter | `math-deal-hunter` | Studio | 0 | [GC](GC.md) | `QA-01`, `INT-01`–`03`, `QA-03`, `GAME-09` (5.6% trivial pairs) |
| Math | Equation Builder | `math-equation-builder` | Atelier | 14 | [GC](GC.md) | `GAME-09` (procedural generator dead code; 14 Easy puzzles) |
| Math | Fast Math | `math-fast-math` | Flagship | 13 | [GC](GC.md) | `A11Y-01`, `QA-04`, `GAME-09` (`equationRow` a11y swallow) |
| Math | Missing Operator | `math-missing-operator` | Atelier | 15 | [GC](GC.md) | Shared `A11Y-01` |
| Math | Number Line | `math-number-line-estimation` | Atelier | 10 | [GC](GC.md) | Shared `A11Y-01` |
| Math | Value Order | `math-value-ordering` | Atelier | 9 | [GC](GC.md) | Shared `A11Y-01` |
| Memory | Memory | `memory` | Atelier | 12 | [GC](GC.md) | `GAME-05` (Hard 0.727 < Easy 0.750; 1.0 unreachable) |
| Memory | Grid Recall | `memory-grid-recall` | Flagship | 9 | [GC](GC.md) | `GAME-04` (6×6 universal overflow), `QA-04`, `GAME-09`, `P2-15` |
| Memory | Echo Pulse | `memory-nback-pulse` | Studio | 0 | [GC](GC.md) | `QA-01`, `INT-01`–`03`, `GAME-02`, `GAME-03`, `GC-01`–`03`, `UX-03` |
| Memory | Pair Recall | `memory-pair-recall` | Atelier | 9 | [GC](GC.md) | Shared `A11Y-01` |
| Memory | Cue Keeper | `memory-prospective-cue` | Atelier | 11 | [GC](GC.md) | Shared `A11Y-01` |
| Memory | Running Order | `memory-running-order` | Atelier | 13 | [GC](GC.md) | Shared `A11Y-01` |
| Spatial | Coordinate Turn | `spatial-coordinate-turn` | Atelier | 11 | [GD](GD.md) | `GAME-07` (wrong-answer speed boost), `OPP-02` |
| Spatial | Fold Match | `spatial-fold-match` | Atelier | 8 | [GD](GD.md) | `GAME-07` (wrong-answer speed boost), `OPP-02` |
| Spatial | Grid Navigator | `spatial-grid-nav` | Atelier | 12 | [GD](GD.md) | `GAME-07` (wrong-answer speed boost) |
| Spatial | Mental Rotation | `spatial-mental-rotation` | Flagship | 8 | [GD](GD.md) | `GAME-07` (wrong-answer remaining-time boost) |
| Spatial | Mirror Mosaic | `spatial-mirror-mosaic` | Studio | 0 | [GD](GD.md) | `QA-01`, `INT-01`–`03`, `GAME-02`, `GAME-03`, `GD-01`, `UX-03` |
| Speed | Order Sweep | `speed-order-sweep` | Atelier | 6 | [GD](GD.md) | `GAME-03` (blind mash 0.90+, 1-tap exploit), `OPP-02` |
| Speed | Quick Compare | `speed-quick-compare` | Atelier | 10 | [GD](GD.md) | Shared `A11Y-01` |
| Speed | Reaction Time | `speed-reaction-time` | Flagship | 10 | [GD](GD.md) | `GAME-03` (0/10 → 0.50!), `QA-04`, `A11Y-01` |
| Speed | Current Match | `speed-symbol-match` | Studio | 0 | [GD](GD.md) | `SYS-06`, `QA-01`, `INT-01`–`03`, `GD-02`, `GD-03`, `GC-01`, `SYS-11` |
| Speed | Tap Rush | `speed-tap-rush` | Atelier | 11 | [GD](GD.md) | `GAME-03` (1-hit exploit), `GD-04` (broken mock) |

---

## 3. Verified Asset Inventory (`apps/mobile/assets/`)

Measured directly on clean checkout (`80` files, **`11.05 MB`** / `11,585,898` bytes):

| Folder | Files | Size | Active Consumer / Audit Observation |
|---|---:|---:|---|
| `assets/world/` | 15 | **8.71 MB** (`9,136,390 B`) | Statically required by `brio/artwork.ts:13–33` (0.47–0.90 MB per JPG; unoptimized 1024×1024 / 756×1344) (`PERF-01`) |
| `assets/fonts/` | 8 | **0.94 MB** (`982,830 B`) | 7 TTFs (Manrope 400/600/700, Inter, JetBrains Mono) + license (`app/_layout.tsx:124–130`) |
| `assets/branding/` | 5 | **0.75 MB** (`782,012 B`) | `app-icon.png` (`492,290 B`) has **JPEG magic bytes `ffd8ffe0`** and is byte-identical to `assets/world/app-icon-game.jpg` (`PERF-01`) |
| `assets/game-covers/` | 36 | **0.41 MB** (`435,154 B`) | 35 legacy Atelier PNGs + `inventory.json` (missing 8 new games, crashes `generate-covers --check`; unused by Brio Worlds) (`QA-01`, `PERF-01`) |
| `assets/artwork/` | 9 | **0.12 MB** (`125,288 B`) | Legacy Atelier domain emblems used only by unmigrated `progress-*` routes (`UX-11`, `PERF-01`) |
| `assets/sfx/` | 7 | **0.12 MB** (`124,224 B`) | 7 active marimba WAVs (`audio-haptics-provider.tsx:28–34`; `generate-sfx --check` PASS) |

---

## 4. Route Dependency Closure & Dormant Subsystems

TypeScript AST closure over all `940` non-test `.ts`/`.tsx` files under `apps/mobile/src/` starting from the `21` Expo Router route modules confirms **`881` files reachable** and **`59` files outside route closure**:
- **Intentionally deferred offline scaffolds (0 production callers):** `assistant/` (3), `entitlements/` (4), `notifications/` (4), `sync/` (5), `content/{registry,storage}.ts` (2), `spotlight/` (1).
- **Orphaned routes registered in `_layout.tsx` (0 inbound navigation links):** `app/cortex-lab.tsx` (duplicate `blitz-screen` export) and `app/progress-activity.tsx` (336 LOC).
- **Orphaned Atelier/Brio UI modules (0 runtime importers):** `constants/tabs.ts`, `brio/components.tsx:PipCompanion`, `components/sensory/sensory-settings-card.tsx`, `components/discovery/{game-poster-tile,suggested-next,discovery-data}.ts(x)`, `components/mastery/{mastery-card,mastery-insights}.tsx`, `components/spotlight/spotlight-card.tsx`, `components/workout/{template-picker,template-details,focus-explanation,history-row}.tsx`, plus **6 dead flagship component files** (`1,049 LOC`, `QA-04`).
