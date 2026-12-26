# Validation Ledger

> **Status: VALIDATED (2026-12-27, post-Campaign 088).** Campaign `088-catalog-expansion-16-games` is closed in terminal `VALIDATED` state (`GOVERNANCE.activeCampaign = null`).

## Campaign 088 Verification (16-Game Catalog Expansion, 30 → 46 Active Games) — 2026-12-27

| Check | Result |
| --- | --- |
| Full Jest suite (`npm --prefix apps/mobile run test:ci -- --json`) | **PASS** (exit 0) — **606 passed / 4 allowlisted skip / 0 failed (610 total suites)**; **6,580 passed / 5 allowlisted skip / 0 failed (6,585 total tests)**; **5/5 snapshots pass** |
| Jest signal integrity (`node scripts/certification/validate-jest-signal.mjs --summary ...`) | **PASS** (exit 0) — `pass: true`, 5/5 skips classified, 0 unclassified / 0 ambiguous / 0 count mismatches; raised floors `605 suites / 6,550 tests` met (`610 / 6,585`) |
| Coverage-floor gate (`npm --prefix apps/mobile run test:coverage -- src/db src/data-portability src/workout src/rating src/quests src/rewards/__tests__/engagement-v2.test.ts src/components/game-host/__tests__/game-host.test.tsx src/__tests__/tutorial-persistence.test.ts --maxWorkers=2`) | **PASS** (exit 0) — **97 passed / 1 allowlisted skip / 0 failed (98 total suites)**; **1,158 passed / 1 allowlisted skip / 0 failed (1,159 total tests)**; all 6 configured coverage floors met |
| `node scripts/check-fast.mjs --all --scripts-tests` | **PASS** (exit 0) — **15/15 checks** (repo-state terminal `VALIDATED`, provenance 0 drift, registry 46 games, 46 covers / 543 KB, spec-store 151 specs, task-ownership, secrets, CLI contracts, and **19/19 Node script test files**) |
| `npm --prefix apps/mobile run typecheck` | **PASS** (exit 0) — 0 errors |
| `npm --prefix apps/mobile run lint` & `cd apps/mobile && npx eslint jest plugins scripts` | **PASS** (exit 0) — 0 errors / 0 warnings |
| Allowlist checks (`validate-provenance.mjs --check-allowlist` & `validate-jest-signal.mjs --check-allowlist`) | **PASS** (exit 0) — provenance `0 entries`; jest-skip `5 entries`, floors `605 suites / 6,550 tests`, earliest expiry `2027-03-31` |
| OpenSpec strict validation (`npx --yes @fission-ai/openspec@1.9.0 validate --all --strict`) | **PASS** (exit 0) — **225 passed, 0 failed (225 items)** |
| Web production bundle smoke (`cd apps/mobile && npx expo export --platform web`) | **PASS** (exit 0) — 3,662 modules, 103 assets (46 game covers), 50 web bundles |
| Live Expo Web verification (`390×844` & `360×640`, headless Playwright) | **PASS** — `worldsHas46: true`, `brokenImages: 0`, **16/16 new games** passed `tutorial → intro → start → pause → resume`, **0 console errors / 0 page errors**, `0` horizontal overflow at `360×640` across 4 sampled new games, full interactive `spatial-block-count` play-to-Results + IndexedDB reload persistence (`tutorialStayedPersisted: true`, `persistErrorVisible: false`, `atlasHasSessions: true`) |
| Dependency audit (`node scripts/validate-dependency-audit.mjs`, network-dependent) | **FAIL (upstream advisory drift, no deps touched)** — 6 newly published upstream npm advisories on pre-existing transitive `domutils` via `css-select` (`package.json` and lockfiles were untouched in Campaign 088) |
| Native Android AVD / iOS runtime / TalkBack / VoiceOver / physical device | **NOT VALIDATED** in Campaign 088 (no Android emulator/device attached via `adb devices`; Campaign 081 verified baseline on `change7api35`) |
| Hosted GitHub Actions (`App CI`, `Android clean native build`, `iOS Simulator compile smoke`, `Repository Integrity`) | **PENDING PUSH** |

## Historical validation logs

Prior Campaign 081 closeout (`bd4bdfbd`, 30 games, 578 Jest suites, 6,182 tests, 223/223 OpenSpec) and earlier validation records live in [`.agent/archive/VALIDATION-history-2026-12.md`](archive/VALIDATION-history-2026-12.md) and [`docs/PARKED.md`](../docs/PARKED.md).
