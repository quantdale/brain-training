# Testing & Quality Assurance Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Platform & Release](PLATFORM_RELEASE_AUDIT.md) · [Verification & Evidence](Evidence.md)

**Audited Baseline:** `cad27da3` (clean isolated worktree with exact `npm ci` of `cad27da3` `package-lock.json`).
This report closes the largest verification blind spot left by `b2e9341d`: every static validator, `tsc`, whole-package ESLint, production dependency audit, all 18 Node QA suites, strict OpenSpec validation, and the **complete JSON failure taxonomy of all 698 Jest suites** were executed and analyzed directly.

---

## 1. Master Gate Execution Matrix (Observed on `cad27da3`)

| Gate / Tool | Result | Exact Observed Outcome |
|---|---|---|
| Hosted GitHub Actions (`cad27da3`: 4 workflows) | **FAIL (4/4)** | App CI (`49444285673`), Android (`49444285568`), iOS (`49444285547`), Repository Integrity (`49444285577`) all fail before compile/test (`QA-01`) |
| `node scripts/validate-provenance.mjs --check` | **FAIL (exit 1)** | 8 errors across 43 games (all 8 `1aaf0e8e` games lack `versions.ts`) |
| `node scripts/certification/validate-cli-contracts.mjs` | **FAIL (exit 1)** | Fails solely on `validate-provenance.mjs --self-test` hitting the live 43-game catalog |
| `node scripts/artwork/generate-covers.mjs --check` | **FAIL (exit 1)** | Throws `Exact 1:1 cover mappings required for all 43 registered games` (8 new games unmapped) |
| `node scripts/validate-dependency-audit.mjs` | **FAIL (exit 1)** | **4 unallowlisted moderate+ production advisories** (`css-what` ×3, `semver` ×1) |
| `tsc --noEmit --incremental false` | **FAIL (exit 2)** | **38 TypeScript diagnostics** across 14+ files (31 `TS2551`, 2 `TS2614`, 2 `TS2307`, 2 `TS2322`, 1 `TS2339`) |
| `eslint . --no-cache` (1,652 files) | **FAIL (exit 1)** | **333 errors (25 files) + 5 warnings (2 files)** — 317 `react-hooks/refs`, 12 `set-state-in-effect`, 4 `purity`, 3 `import/first`, 2 unused disable directives |
| Full Jest (`--ci --maxWorkers=3 --json`) | **FAIL (exit 1)** | **64 failed / 630 passed / 4 skipped (698 suites)**; **254 failed / 7,574 passed / 5 classified skips (7,833 tests)**; **4/4 snapshots failed** *(plus `session-header.layout.test.tsx` crashed parallel worker; ran cleanly `--runInBand`: 3 failed / 1 passed / 4 total → reconciled total **65 failed suites / 257–258 failed tests / 7,837 tests**)* |
| `validate-jest-signal.mjs` on full Jest JSON | **PASS (exit 0)** | 5 classified opt-in skips, 0 unclassified skips, suite/test floors met (signal integrity only; does not waive test failures) |
| Node QA suites (`18` `*.test.mjs` files) | **FAIL (exit 1)** | **330 passed / 7 failed (337 tests)**: 2 real test regressions (`native-game-sweep.test.mjs:182` stale fake SHA; `verify-game-evidence.test.mjs:31` hardcoded `42 games`), plus 5 environmental Windows WSL `/bin/bash` failures in `avd-launch.test.mjs` |
| `npx expo export --platform web` | **PASS (exit 0)** | 17.7 MB output, 4.57 MB main entry JS bundle, 43+ lazy chunks |
| Remaining 13 hermetic repo validators | **PASS (13/13)** | `validate-repo-state`, `generate-game-registry`, `generate-spec-store` (149 specs), `validate-task-ownership`, `validate-offline` (940 files), `validate-runtime-qa-contract`, `validate-secrets` (4,078 files), `validate-workflows` (4 files), `validate-affected --check-sync` (21 areas/57 patterns), `validate-expo-alignment` (masks `REL-01`!), `certify-clean-checkout --self-test` (14 checks), `generate-emblems` (9 emblems), `generate-sfx` (7 WAVs) |
| `openspec validate --all --strict` | **PASS (exit 0)** | 221/221 passed (`087` still `in-progress: 4/6`) |

---

## 2. Core Testing & QA Findings

### QA-01 | High | High | Eight games fail provenance and cover gates, blocking all four CI workflows
*(Extended from `b2e9341d` with cover-gate crash and hosted `9bbcb53e` factual correction)*

- **Provenance failure:** All 8 games added in `1aaf0e8e` (`attention-flanker-arrows`, `flexibility-must-sort`, `language-brevity-trim`, `logic-word-connections`, `math-deal-hunter`, `memory-nback-pulse`, `spatial-mirror-mosaic`, `speed-symbol-match`) omit `versions.ts`. `scripts/validate-provenance.mjs` fails with 8 errors, stopping App CI, Android Build Smoke, and iOS Build Smoke before compilation/testing, and failing `validate-cli-contracts.mjs` in Repository Integrity (`validate-provenance.mjs:937-943` self-test checks the live catalog).
- **Cover generator crash (NEW):** `scripts/artwork/generate-covers.mjs:33` throws unconditionally because the 8 new games have no entries in `scenes` or `apps/mobile/assets/game-covers/`, also breaking `game-cover-artwork.test.tsx`.
- **Factual discrepancy in `docs/PARKED.md:39` & `.agent/VALIDATION.md:11` (NEW):** Both parking records claim *"Repository Integrity `cli-contracts` also fails, as it already did at `9bbcb53e`."* Direct GitHub Actions API inspection of `9bbcb53e` run [`49412452218`](https://github.com/quantdale/brain-training/actions/runs/49412452218) proves `cli-contracts` **did not fail at `9bbcb53e`** — `9bbcb53e` failed on `durable-state` step 12 (`Validate production dependency audit`) and `coverage-floors` step 5 (`Coverage floors`). `cli-contracts` only began failing after `1aaf0e8e` broke `validate-provenance.mjs --self-test`.

### QA-04 | High | High | Flagship overhauls split tutorial vs live UI and broke six regression suites
*(Adversarially refined: corrected "14 dead files" → 6 truly dead files [1,049 LOC] + 9 tutorial-only legacy components)*

- **Files:** `flexibility-color-stroop`, `logic-code-cracker`, `math-fast-math`, `memory-grid-recall`, `speed-reaction-time`.
- **Mechanism:** Commit `743c75ae` pasted new inline Monument-Valley UI directly into `screen.tsx` without migrating `components/tutorial.tsx` or deleting superseded modules:
  - **6 truly dead production files (`1,049 LOC`):** `flexibility-color-stroop/components/{feedback-display,flip-cue-banner}.tsx` (345 LOC), `logic-code-cracker/components/{guess-history,secret-reveal}.tsx` (409 LOC), `math-fast-math/components/{feedback,button}.tsx` (295 LOC).
  - **9 tutorial-only legacy files:** `answer-buttons.tsx`, `stimulus-display.tsx`, `current-guess.tsx`, `feedback-pegs.tsx`, `number-pad.tsx`, `problem.tsx`, `board.tsx`, `cell.tsx`, `trigger.tsx` (+ `button.tsx`) still render inside each game's tutorial while live play renders completely different inline UI in `screen.tsx` (**tutorial-vs-live divergence**).
  - **4 hollow passing regression suites:** `status-vectors-C.test.tsx` (tests dead `FeedbackDisplay` — failing on style drift), `pegs-layout.test.tsx` (tests dead `SecretReveal` + tutorial-only `CurrentGuess`), `feedback-pegs.test.tsx` (tutorial-only `FeedbackPegs`), `stimulus-depth.test.tsx` (tutorial-only `TriggerButton`) — creating false confidence while the live `screen.tsx` boards lack equivalent coverage.
  - **2 crashing regression suites (confirmed in full Jest JSON):** `memory-grid-recall/__tests__/input-ownership.test.tsx` (4/14 fail: `TypeError: tap is not a function` because `screen.tsx` never mounts mocked `../components/board`) and `speed-reaction-time/__tests__/lifecycle-regressions.test.tsx` (4/9 fail: `TypeError: waitTrigger is not a function` because `screen.tsx` never mounts mocked `../components/trigger`).

### QA-05 | High | High | 333 ESLint errors, 4 unallowlisted advisories, and 64 failing Jest suites hidden behind `QA-01`
1. **ESLint (`333 errors / 25 files, 5 warnings / 2 files`):** Every single error comes from the post-Atelier game-world / 8-new-games commits violating React 19 `eslint-plugin-react-hooks` strict rules (`react-hooks/refs`: 317 across `brio/*`, 8 new games, `logic-code-cracker`, `math-fast-math`; `react-hooks/set-state-in-effect`: 12; `react-hooks/purity`: 4 — `Date.now()` in render in `today-screen.tsx:181`, `you-screen.tsx:170`, `stats-screen.tsx:184`, `game-preview-modal.tsx:139`), plus 3 `import/first` warnings in `settings-provider.tsx:52-54` and 2 unused eslint-disable warnings in `expo.web.ts:24,30`.
2. **Production Dependency Audit (`4` unallowlisted advisories):** See [SP.md](SP.md#2-live-production-dependency-vulnerability-gate-qa-05-security-dimension).
3. **Complete Taxonomy of All 64 Failing Jest Suites (`254` failed tests + `session-header.layout.test.tsx` worker crash [3/4 failed in-band]):**

| Failure Bucket | Suites | Representative Suites & What They Prove |
|---|---:|---|
| **A. Genuine Product, A11y & Contract Regressions** | **13** | `theme/__tests__/contrast.test.ts` (70 WCAG failures + `'500'` weights); `catalog-persistence-matrix.test.tsx` (33/178 fail: `<44dp` targets on 4 new games + `memory-grid-recall`, `math-deal-hunter` `completeSession` 0 calls, 3 missing `FORCE_WIN` entries); `catalog-adaptive-rating.test.ts` (2/2); `catalog-session-guards.test.ts` (2/2); `game-cover-artwork.test.tsx` (2/4); `button-disabled-state.test.tsx` (1/7 contrast regression); `navigation-contract.test.ts` (2/7 nav-depth + 35→43); `theme/__tests__/registry.test.ts` (3/3 `'light'` vs `'system'`); `hooks/__tests__/{hooks,theme-resolution}.test.ts(x)`; `app/__tests__/about.test.tsx` (1/2 missing version text); `components/game-ui/__tests__/session-header.layout.test.tsx` (worker crash in parallel; 3/4 fail in-band) |
| **B. 8-New-Game Structural & Registry Count Drift (35→43)** | **9** | `registry-membership.test.ts` (25/175), `catalog-uniqueness.test.ts` (16/91 missing `types.ts`), `catalog-contracts.test.ts` (6/18), `catalog-structure.test.ts` (8/87), `module-surface.test.ts` (1/19), `game-lifecycle-contract.test.ts` (1/8), `run-bootstrap.test.ts` (1/8), `game-identity.test.tsx` (1/4), `safe-back-catalog.test.ts` (1/1) |
| **C. Stale Atelier UI / TestID / Snapshot / Root-Route Fixture Drift** | **37** | 18 `app/__tests__/` suites expecting Atelier testIDs (`home-title`, `games-title`, `progress-title`, `profile-title`, `shouldScheduleFocusReload`, missing `SafeAreaProvider` in `profile-layout`/`profile-read-refresh`); 4 suites failing on `[Layout children]: No route named "cortex-lab"` (`bootstrap-recovery`, `root-shell-hygiene`, `settings-persist-concurrency`, `settings-persist-toast`); `visual-baselines.test.tsx` (4 unmatched snapshots + 1 fail); `progress-screens.test.tsx`, `frontier-audit-proposals.test.ts` (`QA-02`), `shell-a11y.test.tsx`, `app-tabs.a11y.test.ts`, `design-system-doc.test.ts`, `continuous-workout.test.tsx`, `game-detail.test.tsx`, `workout-ui.test.tsx`, `results-reward.test.tsx`, `game-host.test.tsx`, `card-stage.test.tsx`, `tutorial-frame.layout.test.tsx`, `game-stage.layout.test.tsx`, `kit-contract-single-definition.test.tsx`, `kit-inputs.test.tsx`, `confetti.test.tsx`, `reference-lock.test.ts` |
| **D. Flagship Overhaul & Stale Component Mock Crashes** | **5** | `flexibility-color-stroop/__tests__/{input-timing,status-vectors-C}.test.tsx`, `memory-grid-recall/__tests__/input-ownership.test.tsx` (`QA-04`), `speed-reaction-time/__tests__/lifecycle-regressions.test.tsx` (`QA-04`), `speed-tap-rush/__tests__/callback-ownership.test.tsx` (`GD-04`) |

### QA-02 | Medium | High | Governance and shell assertions inspect obsolete Atelier surfaces instead of Brio
Confirmed: `src/governance/__tests__/frontier-audit-proposals.test.ts:99-109` greps `src/app/(tabs)/index.tsx` (now a 1-line re-export of `today-screen.tsx`) for `refreshProgression` and `workout reroll failed`. Zero unit/integration test files exist under `apps/mobile/src/brio/` (`10,000+` LOC) or in any of the 8 new game directories (`1aaf0e8e`).

### QA-03 | Medium | High | Mobile TypeScript gate fails independently with 38 diagnostics
Confirmed cleanly on `cad27da3`:
- `31` `TS2551` (`Property 'absoluteFillObject' does not exist on type 'typeof StyleSheet'`) → root cause of Critical `SYS-06`.
- `2` `TS2614` (missing test exports `shouldScheduleFocusReload` in `progress-focus-throttle.test.ts:8` and `TabButton` in `shell-a11y.test.tsx:17`).
- `2` `TS2307` (`db/adapters/expo.web.ts:11-12` missing `wa-sqlite` type declarations).
- `2` `TS2322` (`components/app-tabs.tsx:146` `canPreventDefault: boolean` vs `true`; `games/math-deal-hunter/engine.ts:770` `badgeTone: string` vs `BadgeTone`).
- `1` `TS2339` (`components/game-host/studio-persist.ts:119` `currencyDelta` missing on `CompletionOutcome` → root cause of `INT-02`).

### Test Quality & False-Confidence Critique
- **Coverage floors exclude the entire UI and all 43 games:** `apps/mobile/package.json:81-90` enforces `91/83/90/91` coverage floors only over `db/`, `data-portability/`, `workout/`, `rating/`, and `quests/` — providing **0% floor** over `src/brio/`, `src/games/`, `src/components/`, `src/analytics/`, `src/streaks/`, `src/cosmetics/`, or `src/app/`.
- **Passing tests that mask real defects:** `streaks/__tests__/actions.test.ts:117` pins the `+1` free `today` coverage bug (`P2-06`); `sdk/__tests__/catalog/registry-membership.test.ts` checks CommonJS specifiers without invoking real async imports or exercises; `scripts/qa/validate-runtime-qa-contract.mjs` checks file existence and substrings without running a device journey; and `brio/` + the 8 new games have **0 local tests**.
- **Unverified native/device boundary:** No Android emulator, physical ARM64, iOS Simulator, physical iOS, TalkBack/VoiceOver, or ARTEMIS LLM journey (`openai` 401 in external `D:\Tools\artemis\.env`) has ever been executed against `743c75ae`–`cad27da3`.
