# Brio assurance and release evidence

Independent review of `cad27da31b7fea66f137c30ab07a5200f45deee5`, 19 December 2026. Review only. Paths are relative to the repository. Severity precedes confidence. The two counted findings distinguish a pipeline failure from a separate failure hidden behind it.

### QA-01 | High | High | Eight games fail the provenance contract and block all four required workflows

**VERIFIED** by source, local execution and GitHub Actions job steps. This affects the ability to qualify the entire product. Whether either native binary compiles remains **BLOCKED**. The parked record in `.agent/VALIDATION.md:9-14` concerns parent 40af8eaa. Independently queried the following runs for the reviewed commit via the GitHub Actions jobs API.

| Run | Failed boundary | Evidence lost |
|---|---|---|
| [App CI](https://github.com/quantdale/brain-training/actions/runs/49444285673) | Provenance/version drift check, `.github/workflows/app-ci.yml:73` | Typecheck, lint, Jest and web export at lines 120–171 |
| [Android](https://github.com/quantdale/brain-training/actions/runs/49444285568) | Validate registry and provenance, `.github/workflows/android-build-smoke.yml:93-111` | Clean prebuild and Gradle assembly |
| [iOS](https://github.com/quantdale/brain-training/actions/runs/49444285547) | Same named step, `.github/workflows/ios-build-smoke.yml:46-64` | Typecheck, prebuild and Simulator compile |
| [Repository Integrity](https://github.com/quantdale/brain-training/actions/runs/49444285577) | Validate validator CLI contracts, `.github/workflows/repository-integrity.yml:77-79` | Later ordinary integrity checks |

Run `node scripts/validate-provenance.mjs --check` from root. It reports eight errors across 43 games. Run with `--self-test` instead to see the IDs. Independently enumerating game directories without `versions.ts` yields the identical set under `apps/mobile/src/games/`.

| Game directory | Game directory |
|---|---|
| attention-flanker-arrows | flexibility-must-sort |
| language-brevity-trim | logic-word-connections |
| math-deal-hunter | memory-nback-pulse |
| spatial-mirror-mosaic | speed-symbol-match |

The distinction matters. All eight have an exported SCORING_VERSION in engine.ts. For example, `apps/mobile/src/games/attention-flanker-arrows/game.json:7-10` declares versions, `engine.ts:13-15` defines constants and `screen.tsx:945-947` supplies three version fields. This module has a generated loader in `apps/mobile/src/registry/registry.generated.ts:631` and Brio presentation in `apps/mobile/src/brio/game-previews.tsx:35,130`. It is not an orphan fixture. The validator expects the dedicated file and skips further checks for the affected entry after metadata lookup fails (`scripts/validate-provenance.mjs:266-301`). Version parity and packing therefore lack that evidence. This does **not** establish corrupt session rows or missing runtime versions.

The CLI failure looks independent. Locally `node scripts/certification/validate-cli-contracts.mjs` reported exactly one issue, the provenance self-test exiting 1. Despite its fixture description at line 13, `scripts/validate-provenance.mjs:937-943` tests the live catalog too. The hosted step name agrees with this explanation. Local reproduction establishes the nested cause locally, without attributing uninspected hosted log text to GitHub.

Likewise App CI's three additional failed steps concern Jest signal, enforcement and summary upload. Lines 140–163 use unconditional follow-up steps and explicitly reject a non-success outcome. The temporary continue-on-error does not waive Jest. A skipped run can produce this cascade without a single failed assertion.

### QA-02 | Medium | High | Governance assertions inspect the Home re-export instead of Brio behavior

**VERIFIED** independently of QA-01. From `apps/mobile`, ran `node node_modules/jest/bin/jest.js --ci --runInBand --no-cache --runTestsByPath src/governance/__tests__/frontier-audit-proposals.test.ts`. Jest reported FAIL with both missing patterns below. This suite matches `apps/mobile/package.json:74-79` and the ordinary CI script at line 16.

* `apps/mobile/src/governance/__tests__/frontier-audit-proposals.test.ts:99-104,108-109` expects refreshProgression and workout reroll failed in Home source. The entire `apps/mobile/src/app/(tabs)/index.tsx:1` is a re-export. Neither string can establish focus refresh or retry behavior there.
* Follow the actual target into `apps/mobile/src/brio/screens/today-screen.tsx:284-296,622`. Home has a reroll button and catches a rejected reroll, invokes optional refresh and requests a danger toast. This directly challenges an inference that the failing test proves absent error feedback. Whether feedback renders and retry succeeds remains open.
* A second test imports Home through the route and expects home-workout-retry, home-customize-toggle and home-workout-reroll (`apps/mobile/src/app/__tests__/home-reroll-failure.test.tsx:24,209-216`). None appeared in a literal search of src/brio. The current button uses home-reroll-button. Dynamic IDs and mocks limit this comparison. That second test was not run or counted separately.

The demonstrated consequence is a failing gate even if the underlying UX works. A text match would also accept dead code. The source assertion cannot distinguish those outcomes. This leaves a separate obstacle downstream of the provenance step.

## Verification and automation coverage

| Area | Status and interpretation |
|---|---|
| Repository and device contracts | **VERIFIED** local PASS for `node scripts/validate-repo-state.mjs` and `node scripts/qa/validate-runtime-qa-contract.mjs`. The latter includes existence and substring checks at lines 30–45. These can establish instrumentation prerequisites without executing a device journey. Campaign 080 in the state validator output does not supersede the parking directive in `.agent/GOAL.md:3-5`. |
| Jest and coverage | **PARTIALLY VERIFIED**. Git inventory found 694 tracked files under apps/mobile/src matching an __tests__ directory and test/spec TS or TSX suffix. This counts files, not discovered or passing cases. No colocated __tests__ files tracked in the eight directories above. Cross-module coverage remains possible. The scheduled job in `.github/workflows/repository-integrity.yml:231-259` runs separately. The 91/83/90/91 statement/branch/function/line floors in `apps/mobile/package.json:81-90` explicitly collect db, data-portability, workout, rating and quests. They provide no minimum per Brio screen or individual engine. |
| Visual evidence | **PARTIALLY VERIFIED**. `apps/mobile/src/app/__tests__/visual-baselines.test.tsx:76-115,118-142` snapshots serialized trees including empty and unavailable states. Useful for structural change, insufficient for clipping, contrast, hit testing or native font layout. No current screenshots reviewed. |
| Supply chain | **PARTIALLY VERIFIED**. Android workflow lines 38–58 pin checkout and setup actions by commit and line 87 uses npm ci. Repository Integrity lines 182–192 allow expo-doctor to continue into reporting. No fresh registry audit, dependency installation or transitive native dependency resolution performed. |

## Platform and release boundaries

**Android — BLOCKED for current build.** `.github/workflows/android-build-smoke.yml:32,114-142,147-167,181` defaults to x86_64, runs clean Expo prebuild and assembleRelease, checks for native libraries per requested ABI and compares packaged permissions. One shared object satisfies the ABI presence predicate. This cannot demonstrate complete native linkage or ARM device launch. APK size is recorded and the APK stays runner-local. No signer identity is asserted there. An ignored local `apps/mobile/android/app/build.gradle:100-115` referenced debug signing for release at inspection. Git tracks no files under that native directory. Its origin is unverified and clean prebuild replaces generated state, so this observation cannot identify a distributed signer.

**iOS — BLOCKED for current build.** `.github/workflows/ios-build-smoke.yml:67-73,109-118` targets Debug on a generic Simulator with signing explicitly disabled. Even a successful compile would leave device archiving, entitlements, provisioning, installation, VoiceOver and runtime behavior **NOT VERIFIED**. No signing credentials inspected.

**Web — PARTIALLY VERIFIED configuration only.** `apps/mobile/vercel.json:3-9,14-22,34-45` defines Expo export, static directory, SPA fallback, isolation headers and WASM handling. Export alone cannot establish that an authenticated deep link receives the intended HTML, workers receive correct response headers or SQLite survives reload. The historical READY and SSO redirect in `.agent/VALIDATION.md:12` leave these questions open. No deployment or browser interaction performed.

## Remaining uncertainty

The strongest conclusion concerns qualification failure. Native breakage, production signing failure and user-visible retry failure remain unproven. The full Jest suite, installed dependency parity, script self-tests beyond the named commands, ARTEMIS journeys, upgrade installs, release artifact checksums and store delivery were outside this focused inspection. Earlier Atelier results are explicitly dated in `.agent/VALIDATION.md:15-19`. They cannot answer whether Brio preserves those behaviors.

### QA-03 | Medium | High | The mobile TypeScript gate fails independently of provenance

VERIFIED in apps/mobile. Local `node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false` exited 1. Grouping diagnostics from the ordinary --noEmit invocation gave 38 errors. Installed TypeScript 6.0.3, expo-sqlite 57.0.3, react-native 0.86.3 and react-native-web 0.21.2 matched their lock entries. No clean installation was attempted.

| Count | Diagnostic and evidence relative to apps/mobile/src | Interpretation |
|---:|---|---|
| 31 | TS2551, e.g. brio/components.tsx:164 | Native/web style divergence, [SYS-06](Systems.md) |
| 2 | TS2614, app/__tests__/progress-focus-throttle.test.ts:8 and components/__tests__/shell-a11y.test.tsx:17 | Missing named exports shouldScheduleFocusReload and TabButton in tests |
| 2 | TS2307, db/adapters/expo.web.ts:11–12 | Internal SQLite web imports unresolved by tsc. Metro resolution is a separate question |
| 2 | TS2322, components/app-tabs.tsx:146 and games/math-deal-hunter/engine.ts:770 | Navigation emit flag type and tutorial badgeTone mismatch. Neither proves runtime malfunction |
| 1 | TS2339, components/game-host/studio-persist.ts:119 | Wrong outcome property, independently reproduced in [INT-02](Integration.md) |

QA-03 counts the independent gate failure including the residual seven non-style diagnostics. The native layout and coin consequences are assessed separately. A type checker cannot distinguish the two numeric challenge units in INT-01. Passing this gate alone would therefore provide weak evidence on durable scoring.

## Catalog verification and historical tests

Direct Jest 29.7.0 run from apps/mobile with --ci --runInBand --no-cache --silent --verbose --runTestsByPath src/sdk/__tests__/catalog/registry-membership.test.ts reported **25 failed and 150 passed** out of 175. All 43 named module shape cases passed. Lines 150–177 check the generated loader exists and resolve an equivalent module specifier through Jest CommonJS. The test does not invoke the real asynchronous import, drive a tutorial or exercise the writer. Its expected count is still 35 (line 48, adjacent comment says 42), and lines 136–145 expect local packing helpers. The totals alone do not attribute every failure.

The related `apps/mobile/src/registry/__tests__/module-surface.test.ts:268–313` checks entry source with expressions and assumes background preflight at startup. Compare `registry/registry.ts:106–119,207–225` and `app/_layout.tsx:220–228` under src. Registration passes loader references. There is no production call to the diagnostic preflight in the scanned source. Its own catch also distinguishes an import failure from an invalid surface. An empty rejected list before opening games proves little.

The 694 src test files plus four plugin suites account for 698. Developer scripts outside Jest are separate. `scripts/qa/a11y-audit.mjs:1–13` reasons about captured hierarchy and density. It cannot hear spoken cues or judge visual ordering. The historical performance harness (`scripts/perf/README.md:1–18`) writes dated baselines and measures older projections. It was not invoked. The isolated journal measurements in [Systems](Systems.md) target the newer consumer directly.
