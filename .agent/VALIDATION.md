# Validation Ledger

> **Status: VALIDATED (2027-01-01, post-Campaign 091).** No active campaign. This is not native device or store qualification.

## Campaign 091 — Adaptive UI refinement (2027-01-01)

| Check | Result |
| --- | --- |
| Local verification | Typecheck, Expo lint, 60 unit/property tests (including all 94 games), six SQLite smoke tests, strict impact mapping, 19 fast checks and OpenSpec strict validation (231 items) passed. |
| Production exports | Expo Web (10,320,497 bytes JS, 598 bytes CSS) and Android/iOS Hermes bundles exported to isolated session directories. The original web output directory was locked on Windows. No deployment. |
| Chromium walkthrough | Inspected before/after screens, both themes, 320×568, 360×640, 390×844 and 768×1024. Tested the five tabs, Quest selection and exit, pack cancellation, Blitz, discovery and favorites, practice, pause/resume, saved results/history, settings, recovery and backup feedback. See the [audit map](../openspec/changes/091-adaptive-ui-refinement/audit-map.md). |
| Accessibility | axe-core 4.12.1 WCAG 2 A/AA scans found zero violations on the five tabs, game detail, Symbol Tracker demo and data management. Incomplete contrast and bypass checks remain; not a conformance claim. Narrow Atlas radar labels remain deferred. |
| Boundaries | Android gameplay smoke NOT VALIDATED: no attached ADB target or ARTEMIS controller available in session. No native app build/run, TalkBack, VoiceOver, hardware feedback, frame-rate or hosted CI claims. Previewed merge/replace and malformed input in disposable browser state; did not apply a destructive restore or wipe. |

## Agent-Native Harness & Verification Upgrade — 2026-12-27

| Check | Result |
| --- | --- |
| `node scripts/check-fast.mjs --all` | **PASS** (exit 0) — **19/19 hermetic checks** (`validate-provenance` 0 drift, `validate-comments`, `validate-guardrail-budgets` timers=45 / effects=537, `validate-markdown`, `validate-budgets`, `validate-offline`, `generate-spec-store`, `generate-emblems`, `validate-repo-state`, `generate-sfx`, `generate-game-registry`, `validate-runtime-qa-contract` incl. `feature-map.json`, `export-statecharts`, `validate-workflows`, `validate-task-ownership`, `validate-affected --check-sync`, `validate-expo-alignment`, `validate-secrets`, `validate-cli-contracts`) |
| Tier 1 unit + property-based suite (`npm --prefix apps/mobile test`) | **PASS** (exit 0) — **60 tests (12 files) in 6.29s** — includes **100% all-94-game deterministic property-based harness** (`66` standard Studio + `6` legacy Studio + `22` Classic + `200`-trial adaptive staircase PBT), `550`-trial SDK/domain PBT (`SessionLifecycle`, `packVersion/unpackVersion`, `seen-items` LRU), and expanded ESLint guardrail regression tests |
| Tier 2 SQLite smoke suite (`npm --prefix apps/mobile run test:smoke`) | **PASS** (exit 0) — **6 tests (4 files) in 0.49s** |
| Typecheck (`npm --prefix apps/mobile run typecheck`) | **PASS** (exit 0) — 0 errors |
| Lint (`npm --prefix apps/mobile run lint` & `cd apps/mobile && npx eslint plugins scripts`) | **PASS** (exit 0) — 0 errors, 0 warnings across all source, plugin, and script files (enforcing `guardrails/no-slop-comments`, full-`src/` `guardrails/module-boundaries`, `guardrails/no-raw-timers`, and `guardrails/no-raw-use-effect`) |
| Web production bundle smoke (`npm --prefix apps/mobile run build:web`) + dist budgets (`node scripts/validate-budgets.mjs --check --check-dist`) | **PASS** (exit 0) — 3,961 modules exported; JS `10,323,539 B` (`<= 14 MB`), CSS `598 B`, 94 game covers `1,030,820 B`, world artwork `9,136,390 B` |
| OpenSpec strict validation (`npx --yes @fission-ai/openspec@1.9.0 validate --all --strict`) | **PASS** (exit 0) — **229 passed, 0 failed (229 items)** |
| Native Android AVD / iOS runtime / TalkBack / VoiceOver / physical device | **NOT VALIDATED** in this harness pass |

## Campaign 090 Verification (16-Game Catalog Expansion Wave 2, 78 → 94 Active Games) — 2026-12-27

| Check | Result |
| --- | --- |
| Full Jest suite (`npm --prefix apps/mobile run test:ci -- --json`) | **PASS** (exit 0) — **702 passed / 4 allowlisted skip / 0 failed (706 total suites)**; **7,827 passed / 5 allowlisted skip / 0 failed (7,832 total tests)**; **5/5 snapshots pass** |
| Jest signal integrity (`node scripts/certification/validate-jest-signal.mjs --summary ...`) | **PASS** (exit 0) — `pass: true`, 5/5 skips classified, 0 unclassified / 0 ambiguous / 0 count mismatches; raised floors `700 suites / 7,800 tests` met (`706 / 7,832`) |
| Coverage-floor gate (`npm --prefix apps/mobile run test:coverage -- src/db src/data-portability src/workout src/rating src/quests src/rewards/__tests__/engagement-v2.test.ts src/components/game-host/__tests__/game-host.test.tsx src/__tests__/tutorial-persistence.test.ts --maxWorkers=2`) | **PASS** (exit 0) — **97 passed / 1 allowlisted skip / 0 failed (98 total suites)**; **1,158 passed / 1 allowlisted skip / 0 failed (1,159 total tests)**; all 6 configured coverage floors met |
| `node scripts/check-fast.mjs --all --scripts-tests` | **PASS** (exit 0) — **15/15 checks** (repo-state terminal `VALIDATED`, provenance 0 drift, registry 94 games, 94 covers / 1,030.8 KB, spec-store 153 specs, task-ownership, secrets, CLI contracts, and **19/19 Node script test files**) |
| `npm --prefix apps/mobile run typecheck` | **PASS** (exit 0) — 0 errors |
| `npm --prefix apps/mobile run lint` & `cd apps/mobile && npx eslint jest plugins scripts` | **PASS** (exit 0) — 0 errors / 0 warnings |
| Allowlist checks (`validate-provenance.mjs --check-allowlist` & `validate-jest-signal.mjs --check-allowlist`) | **PASS** (exit 0) — provenance `0 entries`; jest-skip `5 entries`, floors `700 suites / 7,800 tests`, earliest expiry `2027-03-31` |
| OpenSpec strict validation (`npx --yes @fission-ai/openspec@1.9.0 validate --all --strict`) | **PASS** (exit 0) — **229 passed, 0 failed (229 items)** (`090-catalog-expansion-16-games-wave2` + `catalog-expansion-16-games-wave2` included) |
| Web production bundle smoke (`cd apps/mobile && npx expo export --platform web`) | **PASS** (exit 0) — clean static web bundle exported with all 94 game modules and 94 cover assets |
| Live Expo Web verification (`390×844` & `360×640`, headless Playwright) | **PASS** — Worlds displays `94 games`, `brokenImages: 0`, **16/16 new games** passed `tutorial → intro → start → pause → resume`, **0 console errors / 0 page errors**, `0` horizontal overflow at `360×640` across 8 sampled realms (`scrollWidth === 360 === clientWidth`), full interactive `math-ratio-mix` play-to-Results (`356`) + IndexedDB reload persistence verified on `/progress` (`Mind Atlas`) |
| Dependency audit (`node scripts/validate-dependency-audit.mjs`, network-dependent) | **FAIL (upstream advisory drift, no deps touched)** — pre-existing upstream npm advisories on transitive `domutils` via `css-select` (`package.json` and lockfiles were untouched in Campaign 090) |
| Native Android AVD / iOS runtime / TalkBack / VoiceOver / physical device | **NOT VALIDATED** in Campaign 090 (no Android emulator/device attached via `adb devices`; Campaign 081 verified baseline on `change7api35`) |
| Hosted GitHub Actions (`App CI`, `Android clean native build`, `iOS Simulator compile smoke`, `Repository Integrity`) | **PENDING PUSH** |

## Prior Expansions

- **Campaign 089 (`4b8d7891`, 46 → 78 games):** 670/674 Jest suites (`7,412/7,417` tests), 6 coverage floors, 78 covers (875.8 KB), 227/227 OpenSpec, Playwright 32/32 new games PASS.
- **Campaign 088 (`39ddad1e`, 30 → 46 games):** 606/610 Jest suites (`6,580/6,585` tests), 6 coverage floors, 46 covers (543 KB), 225/225 OpenSpec, Playwright 16/16 new games PASS.

## Historical validation logs

Prior Campaign 081 closeout (`bd4bdfbd`, 30 games, 578 Jest suites, 6,182 tests, 223/223 OpenSpec) and earlier validation records live in [`.agent/archive/VALIDATION-history-2026-12.md`](archive/VALIDATION-history-2026-12.md) and [`docs/PARKED.md`](../docs/PARKED.md).
