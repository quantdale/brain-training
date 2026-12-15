# Durable Project State

> **PARKED INDEFINITELY (2026-12-15) — owner directive.** Canonical entry point: [`docs/PARKED.md`](../docs/PARKED.md).
> No active development, no successor campaign, no automatic resumption.

## Parking closeout — 2026-12-15

- **Canonical implementation changed:** `experiment/brio-reboot` was fast-forwarded into `main`, with explicit owner authorization to merge and push. `main` is now the Brain Training game-world implementation, replacing the Atelier `081`–`087` UI:
  - 43 games
  - Quest/Blitz/Worlds/Atlas/Camp dock
  - Worlds cartridge grid with tile previews
  - New UI in `apps/mobile/src/brio/`, artwork in `apps/mobile/assets/world/`
- **Verification is incomplete; do not misread it:**
  - Codex `gpt-6.3-astra` review: BLOCKED (OpenAI credits exhausted).
  - Independent source audits: cover only up to `8b83c087`.
  - `743c75ae`…`33bbd387`: checked in the Expo web build only.
  - Tests/lint/typecheck: not run during the experiment.
  - Native Android and iOS: NOT VALIDATED.
  - Review records: [`docs/reviews/2026-12-14-codex-review/`](../docs/reviews/2026-12-14-codex-review/README.md).
- **Web preview:** `https://brain-training-mu.vercel.app`. Vercel project `quantdales-projects/brain-training`, Vercel Authentication protected. Redeploy with `node scripts/deploy-web-preview.mjs`.
- **Branches:**
  - Experimental and abandoned branches were deleted locally and on `origin` after being archived as `archive/*` tags (see `docs/PARKED.md`).
  - `docs/product-first-philosophy` (an unmerged AGENTS.md rewrite) was archived as a tag, not merged.
- **Workspace cleanup:**
  - Deleted about 14 GB of disposable QA runs, caches and native build outputs.
  - All QA SQLite snapshots, backup JSON files and raw Codex records were archived first to `local-archive/` (local only).
  - Mistakenly deleted one manifest-listed local file: the Atelier `contact-sheet-light-dark.png`. It can be regenerated from `9bbcb53e`.
- **Resumption:** follow `docs/PARKED.md` § Resumption procedure.
- The 2026-12-08 freeze notes below are historical. They describe the Atelier version, which is no longer canonical.

> **DEVELOPMENT FROZEN — PERSONAL-USE CANDIDATE — REMAINING HARDWARE QUALIFICATION DEFERRED (2026-12-08)**
> Owner temporarily shelving `quantdale/brain-training` to focus on other repositories (particularly StudyMaker). Governance keeps `activeCampaign: "080-native-product-quality"` (`ACTIVE`) solely because `scripts/validate-repo-state.mjs` only supports `ACTIVE` or terminal `VALIDATED` and physical-device qualification is explicitly deferred. Do **not** auto-start successor campaigns.

## Final Closeout & Maintenance Freeze — 2026-12-08 (`fix/087-qualification-remediation`, PR #4)

- **Workout async race resolved (`91f1d5e3`):** Coordinated `handleSkipLeg`, `handleContinueNextLeg`, `handleLegComplete`, and `handleDirectExit` in `apps/mobile/src/app/workout/[key].tsx` + `busy` disabling in `leg-complete-beat.tsx` with `mountedRef`, `opEpochRef`, `skippingRef`, `completingLegRef`, and `pendingBeatRef` (`11/11` tests in `continuous-workout.test.tsx`, covering rapid Skip→Continue, duplicate Skip, Exit-during-Skip, and rejection recovery).
- **Fresh Release x86_64 APK bound to `91f1d5e3` (`PASS` on headless `change7api35`):** `apps/mobile/android/app/build/outputs/apk/release/app-release.apk` (`52,270,235` B, `SHA-256: da5ef27c5547e651793ef04a99a695b545a8da020af2f4a79c5c3044b46fc7d0`) passed the 8-point offline smoke test (`1471 ms` cold start, `1095 ms` cold restart, `159.1 MB` PSS, Home/Games/Progress 12w/Profile/Workout Leg 1 + tutorial + safe exit modal/Dark mode/JSON backup export/cold-restart persistence, 0 fatals).
- **Preserved local-only visual artifacts (not committed to public Git):** 8 approved Atelier mockups (`docs/redesign/2026-12-08-atelier-plan/mockups/01..08*.jpg`) and composite Light/Dark contact sheet (`qa-artifacts/087-qualification/contact-sheet-light-dark.png`) inventoried with SHA-256 checksums in `docs/redesign/2026-12-08-atelier-plan/ASSET_MANIFEST.md`.
- **Short Resumption Procedure (when returning to this repo):**
  1. Start a fresh agent session and run `git status`, `git pull --ff-only`, and `node scripts/validate-repo-state.mjs`.
  2. Check PR #4 status (`gh pr view 4`) if not yet merged, then install a controlled Release build on physical Android ARM64 (`./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`) and/or iOS (`npx expo run:ios --configuration Release --device`).
  3. Complete the deferred physical-device checklist (full 4-leg Daily Workout on hardware, real haptics/marimba SFX, TalkBack/VoiceOver, 60/120 FPS smoothness, backup/restore with retired-game history) and optionally refresh external `D:\Tools\artemis\.env` before closing OpenSpec `087` and Campaign `080`.

## Atelier Final Product Qualification & Bounded Remediation — 2026-12-08 (`fix/087-qualification-remediation`)

Post-merge qualification over PR #3 (`6b35abf2`, 4/4 CI workflows green, 0 Codex findings) reconciled the `760 → 694` test-suite delta (79 deleted suites from the 7 retired games + 1 dead `spark.test.tsx`; 14 new shared/regression suites added; shared-SDK coverage intact) and identified and fixed 3 concrete UX/visual defects:
- **Seamless inter-game workout transitions (`workout/[key].tsx`, `leg-complete-beat.tsx`):** `Continue →` on `LegCompleteBeat` now enters Legs 2..N directly into gameplay via `GameLaunchParamsProvider` (`skipIntro: true`, `initialDifficulty: undefined`), deferring automatically for first-play tutorials and preserving safe `Begin Leg N` on initial entry/resume + optional `Skip next`.
- **Progress 12-week Activity heatmap (`progress.tsx`, `progress-domain.tsx`, `progress-activity.tsx`):** Overview Activity card now always displays the compact 12-column × 7-row emerald heatmap grid without 5-column stretched gaps, and detail heatmaps left-align compactly for short windows.
- **Profile sensory card (`sensory-settings-card.tsx`):** Removed visible helper captions while keeping full screen-reader `accessibilityLabel` text intact.
- **Standalone Release x86_64 native Android qualification (`change7api35`, GPU-enabled headless, Wi-Fi/data off, zero host input):** Verified fresh Release APK (`SHA-256: 2520caeea81cd7258dd4f68516cf5dc86ed3bc301aca06bf3e6d7560a79d2619`, 52.27 MB): cold start `1676 ms` (`1102 ms` post-restart), `TOTAL PSS: 160.3 MB`, Release `gfxinfo` `p50 30ms / p90 53ms / p95 65ms / p99 105ms` (`24.82%` emulator jank); **35/35** active games + tutorials rendered (0 fatals), 8-domain live gameplay, Light/Dark contact sheet (7 screens × 2 themes), Home → Workout Leg 1 stepper + tutorial launch, offline backup export (`brain-training-backup_2026-12-08_10-16-57.json`), and cold-restart persistence (`sfx=false`, `haptics=false`, `reduceAnimations=true`, Dark theme) PASSED. Full 4-leg `LegCompleteBeat` → single-tap `Continue →` → Unified Summary transitions and retired-game tombstone backup restore are verified by Jest integration/unit suites (not full live emulator playthroughs). Full Jest CI **694/694 suites (7,732 tests)**, `tsc --noEmit`, `eslint --max-warnings=0`, 16 repo gates, strict OpenSpec, 224/224 Node QA tests, and independent `mobile-reviewer` audit (**APPROVE**) PASS. External ARTEMIS remains **BLOCKED** (`openai` `401` in untouched `D:\Tools\artemis\.env`); physical Android/iOS devices and local iOS Simulator remain **NOT VALIDATED** locally. Campaign 080 remains **ACTIVE**.
- **Verified Continuation Handoff (for fresh-session rotation):**
  - **Base & branch:** PR `fix/087-qualification-remediation` over merged PR #3 (`6b35abf2`). Zero temporary worktrees; untouched local mockups (`docs/redesign/2026-12-08-atelier-plan/mockups/*.jpg`) and `docs/audits/2026-12-07-due-diligence/` preserved.
  - **Next authorized actions in a fresh session:** (1) Owner physical Android (ARM64) and physical iOS personal-use installation & acceptance (60 FPS smoothness, real haptics/audio, TalkBack/VoiceOver, full 4-leg workout & tombstone backup restore on device); (2) Optional external ARTEMIS re-run once owner refreshes `openai` credentials in external `D:\Tools\artemis\.env`; (3) Final Campaign 080 / OpenSpec 087 closure once physical-device acceptance passes.

## Atelier Redesign & Core Integrity (`081`–`087`) — 2026-12-08 (`feat/atelier-redesign-081-087`)

Owner Gate A approved OpenSpec `081`–`087`, `ADR-0008` (first-party Reanimated 4 / Gesture Handler / SVG), `ADR-0009` (Calibrated Rating Engine v2, Workout Engine v4 membership weighting, append-only tombstones), and `42 → 35` catalog rationalization with 7 append-only tombstones (`memory-pattern-tap-back`, `memory-sequence-memory`, `speed-color-match`, `language-word-match`, `flexibility-cue-shift`, `flexibility-rule-flip`, `spatial-transform-match`), integrated via Codex-reviewed PR targeting `main` (visibility unchanged).

- **081 (`9f2efa8a`):** Schema v16 indexed workout provenance, fail-closed rollback poisoning + read-fenced transactions, honest Merge streak-inventory disclosure + picker-cache cleanup, `RETIRED_GAME_METADATA` tombstones, Rating Engine v2, Workout Engine v4, visible accent/celebration cosmetics, commit-tree-bound `artifact-integrity.mjs`, behavior-level `validate-provenance.mjs`, post-install APK SHA-256 verification in `scripts/android/install.sh`.
- **082 (`45cd3f4d`):** Atelier Light (`#FAFBF9`/`#FFFFFF`) & Dark (`#0E1117`/`#161B22`) token system + 4-tier WCAG AA contrast guard, Reanimated 4 motion helpers + persisted `reduceAnimations` sensory toggle, flat-2D domain emblems (-88.5% / -959.5 KB) & flat-2D covers, warm rosewood marimba SFX (121.3 KB), `+not-found`, root `ErrorBoundary`, `SplashScreen` hold/hide, single root `<RewardCelebrationHost />`, removal of `prototype.tsx`/`ArcadePanel`/`expo-symbols`.
- **083 (`17318e5f`):** Atomic single-tx `completeSession` + `advanceForSessionInTx`, unified `/workout/[key]` continuous 4-leg runner (`WorkoutStepper`, `LegCompleteBeat`, `WorkoutCompletionCard`), Atelier Home, shared `SessionResultSummary`, single-step game launch + difficulty selector.
- **084–086 (`8edc5c72`, `e9e07f53`, `63477c60`):** Epoch-safe timers, interactive `TutorialFrame` feedback drawer, full 8-domain catalog overhaul across all 35 active games + 7 append-only tombstones + 35 unified flat-2D covers (410,371 B).
- **087 (this commit):** Atelier Games Library (direct `Play` CTA, 35 flat-2D covers, 5-dot mastery, zero helper copy), Atelier Progress (12-week emerald heatmap, flat-2D emblems, consolidated `/progress-detail`, zero textbook disclaimers), Atelier Profile/Rewards/Data Management (`SegmentedControl` Appearance, `Reduce Animations`, unified Rewards + Streak Protection shop, `BackLink` + `useSafeBack`, collapsed `"Advanced: JSON text"` disclosure), `MIN_TOUCH_TARGET` fixes in `clue-table.tsx`/`logic-rule-grid`/`tutorial-frame.tsx`, nested route classification for `/rewards` & `/data-management`.
- **Verification:** Full Jest **693/693 suites, 7,728/7,728 tests, 5/5 snapshots, 0 failed**, `validate-jest-signal.mjs` `pass: true`; `tsc --noEmit` & `eslint . --max-warnings=0` PASS; web export smoke PASS (21 routes, 40 bundles); all 17 repo gates, validator self-tests, Node QA suites, and OpenSpec strict `221/221` PASS. Native Android clean prebuild + Gradle debug APK + SHA-256 install (`cc3508a6...c4d5e8`) + Fabric/Reanimated/SQLite cold boot + 6-route deep-link launch (0 app crashes) + ARTEMIS `mobile_diagnose` `ready` (34 elements) PASS on headless `atd35`; ARTEMIS Flash journey **BLOCKED** externally by `401 Invalid credential` in external ARTEMIS env. Controlled local release installs: `cd apps/mobile && npx expo run:android --variant release` (Android) / `npx expo run:ios --configuration Release` (macOS/iOS). No public APK/web-bundle artifacts uploaded.

## Save New and CI artifact containment follow-up

Campaign 080 remains **ACTIVE**. The preceding `d74201c1` push passed App CI
`47854464873`, Android Build Smoke `47854464928`, iOS Build Smoke `47854464862`
and Repository Integrity `47854464838`; the cancelled earlier iOS attempts are
historical, not evidence of a compile defect.

WP-03: product exports always save a new copy. The transport reserves names
inside the serialized operation, including unresolved recovery siblings; the
screen reports and shares the actual saved name. This replaces the previous
name-only overwrite offer rather than pretending it proved file identity.
Picker hints/stat, parser and file writer enforce the same 64 MiB UTF-8 limit.
Existing recovery rotation and explicit saved-file deletion remain available.
Picker-cache ownership, Merge inventory/preview and native crash/recovery proof
remain open. Do not label WP-03 or production qualification complete.

WP-00: GitHub Actions no longer uploads an Android APK on any event or a web
bundle on failure. Native build, permission/ABI and web export gates still run.
Use a controlled build for device installation; repository visibility and
historical artifacts were not changed. Next: finish WP-03 preview/cache and
WP-04 evidence identity, then committed-read and workout intent work (WP-06/07).

## WP-03 backup-overwrite repair — 2026-12-07 (PUSHED `70d37e87`)

`fix(backup): refuse to silently overwrite an existing backup name`. Pushed to
`origin/main` at `70d37e877ae6056cb92245ac103272e3e11b31cb` (fast-forward, no
force). Campaign 080 remains **ACTIVE**; native and release acceptance are
still unverified.

**PR-04 — a typed export name no longer destroys an earlier backup.** Only the
GENERATED name was collision-checked (`defaultBackupName` skips names in the
inventory), so a user-typed name that already existed was replaced with no
warning: `replaceWithRotation` rotates the old bytes to a private `.prev`,
renames the new content into place, and deletes `.prev` once the new content
verifies. The earlier backup was gone and nothing reported a collision, which
robustness spec P4 forbids. Reproduced before the fix: a second export under
the same name left one listing entry holding only the new bytes.

`writeBackup` now refuses an existing name unless the caller passes
`{ overwrite: true }`, and decides that INSIDE its own serialized operation by
reading the directory — so a stale UI inventory, a same-second concurrent save,
or a backup written by an earlier session cannot authorize the destruction. The
rotation-leftover sweep runs first, so an interrupted rotation is repaired
before the collision is judged. Rotation, verification and crash-recovery
guarantees are unchanged. The screen turns the refusal into a second,
deliberate `Replace <name>` action bound to that exact file, cleared when the
name field is edited so it cannot be redirected.

`BackupNameCollisionError` exposes the filename as `backupName`, not `name`:
`name` on an `Error` is the error type by convention, and shadowing it with
data would make the error misreport itself in logs and break generic `err.name`
handling. A test pins both — this was caught by the test suite and corrected
rather than accommodated.

Five existing file-transport tests and one data-management assertion exercised
deliberate overwrite or same-name rotation and now state that intent
explicitly. No rotation or recovery behaviour was weakened.

**Verification.** Full Jest **760 suites / 8,519 tests, 0 failed**, 5 classified
skips (previous 759 / 8,510 — delta is this change's 9 new tests). Typecheck,
whole-package zero-warning ESLint, OpenSpec strict 207/207, Node QA 149/149,
and all 13 repository gates (provenance, registry, spec-store, offline, secrets,
workflows, task-ownership, repo-state, affected-sync, expo-alignment, cover
bytes, runtime-QA contract, dependency audit) exit 0. Hosted Repository
Integrity **SUCCESS** at the exact SHA.

## Production-readiness Wave A implementation — 2026-12-07 (PUSHED `31c4e722`)

Owner-authorized implementation of the existing production-readiness plan. Wave A
(WP-00, WP-01, WP-02 and the P0 half of WP-04) is implemented, verified and
pushed to `origin/main` at `31c4e72242ced035a8b1ecbdf21dfd98fc3f7c4f`
(fast-forward, no force). Four independent changes; no product behaviour,
scoring, generator or dependency version changed. Campaign 080 remains
**ACTIVE** — native and release acceptance are still unverified.

**WP-02 / PR-03 — legacy upgrade no longer strands data.** The v11
integer-storage trigger validates NEW rows only, so the REAL `duration_ms` rows
written before `e8afabfe` survived it. v14's unconditional
`completed_local_date` backfill then trips the BEFORE UPDATE trigger, aborts and
rolls the step back, leaving a readable database permanently stuck at v13; a
repair appended at v16 could never reach it. `normalizeLegacyIntegerStorage()`
therefore runs immediately before the first backfilling migration. It rewrites
each INTEGER-declared column in the same statement that satisfies the guard, so
**no trigger is dropped**, and `FLOOR(x + 0.5)` reproduces the write boundary's
`Math.round` — preserving the exact logical value, instants, keys and totals. A
non-numeric value fails explicitly instead of being cast to 0. Reproduced
red-before (migration threw, version stayed 13) / green-after (reaches 15);
11 new tests cover v1–v13 starts, half-way rounding, clean no-op, guard
retention, interrupted retry and the corruption refusal.

**WP-01 / PR-02 — dependency gate restored to exit 0.** `glob`
GHSA-c6wh-w8c3-cv3g is accepted as `build-dev-toolchain` on reproduced
evidence: the Android production bundle carries 2,474 modules and **zero**
glob/minimatch/brace-expansion/micromatch/jest/test-exclude sources; no
glob@7.2.3 consumer can build the absolute `ignore` pattern the advisory
requires (three call `glob.sync()` with no `ignore` option at all, and
test-exclude passes only relative istanbul defaults); and the bypass was
reproduced against 7.2.3 while 14.0.7 did not leak. No in-range fix exists —
every consumer pins `^7.1.x` and the patch is 14.0.6. Entry is time-boxed
(`reviewBy` 2027-06-30) with an explicit exit condition. Raw `npm audit` still
reports the Jest tree because expo-router's optional
`@testing-library/react-native` peer and react-native's `@react-native/jest-preset`
peer place it in the `--omit=dev` graph; that is tree membership, not bundle
reachability.

**WP-00 / PR-01 — no installable binary published on routine events.** This
repository is public while `LICENSE` is proprietary, so uploading the release
APK on every push/PR made a fresh installable build downloadable by any
signed-in user. The publish step is now restricted to `workflow_dispatch`; the
build, ABI, permission and packaging gates are unchanged and still run on push
and pull_request. **Verified in production:** the `31c4e722` push produced only
`jest-summary-47817735000` and no new `android-release-apk-*` artifact — the
only APK is the pre-existing 2026-12-04 one from `b562214e`. Repository
visibility remains an owner decision and is NOT changed by this work.

**WP-04 (P0 half) / PR-22, PR-23.** `workout-journey.mjs` referenced an
undeclared `planObs` in strict-mode ESM — an unconditional `ReferenceError`
that made the driver unrunnable past line 524; removed. `install.sh` no longer
lets `expo run:android` both build and choose an install target: it builds with
`--no-install`, then installs against the resolved serial and records the APK
digest. ARTEMIS remains the runtime authority; `planObs` and the lenient exit
must not qualify a candidate.

**Verification.** Local: full Jest **759 suites / 8,510 tests, 0 failed**, 5
classified skips (baseline 758 / 8,499 — delta is this change's 11 tests);
typecheck; whole-package zero-warning ESLint; OpenSpec strict 207/207; Node QA
149/149; provenance, registry, spec-store, offline, secrets, workflows,
task-ownership, repo-state, affected-sync, expo-alignment and 42-cover byte
checks all pass; dependency audit exit 0 with self-test 52/52. Hosted at the
exact SHA: App CI `47817735000`, Android Build Smoke `47817735041` and
Repository Integrity `47817735020` all **SUCCESS**; hosted Jest independently
reports 759 / 8,510, matching local.

**iOS Build Smoke `47817735056` — CANCELLED by the 45-minute job cap, not a
failure.** Every gate this change touches passed on iOS: repository state,
registry and provenance, typecheck, clean prebuild, CocoaPods, and the full
`Build iOS Simulator target` (12:16:20→12:44:40, success). The job was then cut
at 45m39s during `Launch iOS Simulator app`, which had already run 14 minutes —
its own logic is a 20-second liveness poll, so the excess was Simulator
boot/install contention on the shared macOS runner. The iOS workflow is
**byte-identical** to `b562214e` (`git diff` empty) and no iOS or native file
was touched, so this is host timing, not a product or workflow regression.
Re-dispatched as `47825893511` at the same SHA to confirm it is transient.
iOS launch evidence remains **NOT VALIDATED** either way: the workflow's own
contract is Debug process-liveness without Metro, not a bundled Release
Home paint or a physical-device run (Q-02/Q-03).

Still open and NOT claimed: WP-03, WP-05–WP-16, the artifact-integrity
commit-binding half of PR-22, and all native/physical qualification (Q-02–Q-10).
Native runtime evidence remains unavailable in this environment.

## Documentation-only production-readiness audit — 2026-12-07

The [handoff and completion plan](../docs/audits/production-readiness/README.md)
reconcile the audited `b562214e` product, all advertised branches, exact-SHA
hosted CI, and independent source reviews. No app source, spec status, test,
config or campaign binding changed. Campaign 080 remains **ACTIVE**; native and
release acceptance are unverified. First actions after authorization: resolve
public Actions APK distribution, triage the fresh Glob advisory, qualify legacy
upgrade safety, and establish trustworthy disposable device evidence.

Normal push is **blocked** by the public APK upload on push/PR and this
assignment's no-distribution constraint. The docs are a local checkpoint, not
an integration, deployment, or green-source claim. Prior untracked drafts were
preserved; their status and evidence are not inferred. See [baseline and push
review](../docs/audits/production-readiness/BASELINE.md).

## Repository audit follow-up — 2026-12-04

Continued the authorized audit from clean `acd0ac23`; no new campaign or feature
scope. The [audit register](../docs/audits/2026-12-04-repository-audit.md) names
reproductions, regression tests, timings, and evidence limits. The four
independent data/progression findings were replayed and repaired: inverted
workout revision clocks, rotation-shaped legacy backup loss, workout leg
settlement drift across Merge → Replace, and stale XP-earned reward eligibility.
Also repaired transactional DELETE-guard windows, file-operation races, partial
catalog bootstrap, calendar focus, retired workout history, Color Match adaptive
cue/streak continuity, and two misleading QA/security validator signals.

Expo SDK 57 remains aligned; five newly unallowlisted moderate+ advisories were
cleared, six obsolete waivers removed, and two existing decoder acceptances
remain. Chromium preview startup was repaired without changing native WAL.
The browser kept a normal workout skip and a favorite across full reloads.
The disposable Android guest remained inaccessible to ADB/ARTEMIS, so native
runtime/backup/performance and Campaign 080 acceptance are **NOT VALIDATED**.
No owner-device state was touched. Exact pushed-SHA hosted workflow observations
are a separate delivery record, not inferred from source or browser checks.

## Repository-wide hardening — 2026-11-16 (SOURCE QUALIFIED; NATIVE BLOCKED)

Owner explicitly authorized exhaustive audit/remediation and resumed interrupted
reviewers/workers. Goal mode is inactive; ordinary task authorization continues.
Baseline clean main/origin `c4a40bb5`, fetched before changes; baseline full Jest
731 suites/8,238 tests, types/whole-package lint PASS. Six read-only subsystem
reviews recovered their retained sessions after provider quota interruptions;
implementation used six assigned detached Windows-Git worktrees. All six were
subsequently verified clean/patch-equivalent, their dependency junctions unlinked,
and removed with Git; only the canonical worktree remains.

Initial canonical repairs: original-writer numeric-key backup checksums, import
multiset preservation/idempotency, upgraded/legacy gameplay reward bridging,
structural tuple identities, exact post-import economy bounds/negative-merge
refusal, and monotonic malformed streak settings. Schema 14 persists completion
local dates, closing timezone rebucketing of streaks and recurring quest rewards;
legacy timezone is irretrievable, so migration infers once in the upgrade zone
without changing original instants. Backup import/export carries that date;
new invalid-calendar timestamps are rejected, corrupt old samples cannot brick
quest catch-up. Lifetime-XP quests now include reward XP.

All six initial implementation packets and progression/settings follow-ups are
integrated. Independent DATA replay accepts mixed-key occurrence allocation,
nested monthly-use preservation, skipped foreign civil dates and year0100
bootstrap. Normal-write cumulative economy overflow was then reproduced and
repaired with statement-atomic SQL bounds (no nested transaction or clamping);
independent unchanged9/9 and related/edge117/117 replays ACCEPT it. Schema15
adds event-time reward indexes. Stroop analytics prefer its persisted mean on
both JS/SQL paths. The final pre-epoch subsecond boundary was reproduced in UTC
and repaired with SQLite real division (`5150e90e`), retaining fixed attribution.

Final source at `5150e90e` (then shell-format-only `83f13907`): full Jest755
suites/8,467 tests PASS, five classified opt-in skips; all329 deterministic Node
checks PASS; types/full-package zero-warning ESLint,13 hermetic gates, validator
self-tests/allowlist freshness, strict OpenSpec207/207, web23 routes PASS. All
five opt-in probes ran (22 tests), including20k-session backup verification.
Evaluation-local calendar caching removes repeated per-quest work: measured
5k evaluation48.45→8.11ms, not a native performance claim; independent27 tests
in each actual UTC/Apia process accept semantic parity/cross-call freshness.
Independent DATA/GAME/APP/TOOLING follow-ups accept their bounded corrections;
reviewers without execution inspected independently designed parent-run probes,
not falsely claimed reviewer-local execution. Fresh dependency gate PASS with
eight accepted advisories; no zero-risk/dependency-upgrade claim.

Android generation succeeded, including actual SQLite backup exclusions. Local
Gradle release timed out1100s after daemon startup, no tasks/APK receipt: BLOCKED,
not compile PASS. Existing dedicated AVD guest shell/boot remained unresponsive;
TCG diagnostic exited0xC0000005. Only session-owned processes were stopped; no
wipe, snapshot reset, host input or other AVD manipulation. ARTEMIS doctor
credential/tooling checks pass, Android warns for no ready device. Thus native
launch/gameplay/physical performance and release/campaign acceptance remain
NOT VALIDATED. This is a documented source-qualified recovery checkpoint under
the native-unavailable governance exception. Published `f0ae74b0` passed hosted
Android build, iOS compile/process-alive smoke and push Repository Integrity, but
App CI failed nine tests; scheduled coverage also failed seven preference cases.
Node22 reproduction isolated test-clock/async-polling coordination: the two new
route suites now retain Router's fake clock and explicitly drain the preference
writer before exact SQLite assertions. No product behavior, dependency, assertion
or timeout was weakened. Independent source review accepts the bounded correction;
parent-executed Node22 cold-cache7/7 and Node24 affected21/21 pass. Full Node22
coverage at the unchanged15s timeout passes755 suites/8,467 tests, all coverage
floors and five classified skips (`ci-node22-coverage-final.*`). Exact ending-SHA
hosted confirmation is a post-push delivery gate, not inferred from those older
runs; its receipt belongs in the external session handoff. Audit register:
`docs/audits/2026-11-16-repository-audit.md`. Campaign 080 remains ACTIVE, no
release acceptance/physical-device/60-FPS claim.

## Repository cleanup — 2026-11-10 (maintenance only)

Freshness gate: `git fetch --all --prune` moved `origin/main` from `a3dbb468`
to `7b13b7e4` (42 commits, the macOS/iOS PR merge); the checkout was
fast-forwarded to it before any edit. No branch or worktree other than `main`
exists, `git log --branches --not --remotes` is empty, and no stash was present.
A stale, EMPTY directory at
`_AgentWorktrees/brain-training/maintenance-repository-cleanup` (left by the
2026-11-08 session) was removed; it held no git metadata and no files.

Work done, all of it non-product and evidence-backed:

- Nine provably-dead exports deleted. (The commit `d4d550aa` subject says
  "six"; it removed eight of the nine plus two redundant re-export lines, and
  `44a5f674` removed `useTopLevelNav`. History is not rewritten — the count
  above and this note are the correction.) Emptiness was measured with a repo-wide
  word index over every tracked text file and then confirmed against the
  TypeScript AST, so a declaration could be distinguished from a usage:
  `hasDomainArtwork`, `identityFamilyLabel`, `collectiblePlateColor`,
  `useTopLevelNav`, `useStageNav`, `useMemoryTileSize`, `PrototypeComponent`,
  `WorkoutCasValues`, `WorkoutCasExecutor`. `useTopLevelNav` also duplicated the
  top-level-navigation rule that `isTopLevelHref` plus the change-072 guard
  already own.
- `speed-quick-compare` was created as a copy of `speed-tap-rush`, and three
  headers still said "Tap Rush": `game-definition.ts`, `versions.ts`,
  `components/qa-panel.tsx`. They now use the module's own `game.json` name.
- `npx eslint .` is clean. It was NOT clean before: `jest/setup.js` used
  `afterEach` with only the `jest` global declared, and one plugin test put its
  `no-require-imports` directive on the wrong line. `npm run lint` never saw
  either because `expo lint` only covers src/app/components.
- The `node_modules` tree was repaired with `npm ci` after it was found 10 Expo
  patch versions ahead of the lockfile (typecheck/lint/tests were unaffected).
  `package.json` and `package-lock.json` were not modified by this session.
- `docs/audits/2026-repo-audit/FINDINGS.md`: a prose paragraph had been spliced
  INTO the severity table (2026-10-21), leaving F-35..F-41 as seven ragged rows
  with no header or delimiter above them — structurally not a table at all —
  and F-01..F-34 in the real table. The paragraph now sits after the table and
  all 46 rows form one table again. (The commit that fixed it says GitHub
  rendered "a second, unrelated table"; the accurate statement is that those
  seven rows could not render as a table, because a GFM table requires the
  delimiter row they did not have.)

An earlier draft of this note claimed that editing
`apps/mobile/expo-env.d.ts` is invisible in `git status`. That claim was WRONG
and is retracted: Git always reports modifications to tracked files, ignore
rules notwithstanding, and a probe (append a line, observe `M`, revert to a
byte-identical blob) confirmed it. The real, narrower fact is that the file is
simultaneously tracked and matched by `apps/mobile/.gitignore` — the expo-cli
generated block adds `expo-env.d.ts` right below a comment saying the file is
intentionally committed — so `git ls-files -i -c --exclude-standard` reports it
and the ignore rule contradicts the stated intent. Harmless today because
tracking wins, and left alone because ADR 0004 owns that ritual.

Not touched: certification evidence, coverage ledgers, campaigns 001-080 status,
`.expo/types` handling, dependency versions, and the `expo-env.d.ts` ignore
overlap described above.
Verified: typecheck PASS, full Jest 731/735 suites (8238 passed, 5 classified
skips), `npx eslint .` 0 problems, `npx expo export --platform web` PASS, and
repo-state, registry, spec-store, provenance, task-ownership, offline, secrets,
workflow-hygiene, affected-sync, expo-alignment, CLI-contract, runtime-QA
contract, clean-checkout self-test and strict OpenSpec 207/207 all PASS. Full
report, including the verdict and the deferred candidates:
`docs/audits/2026-11-10-cleanup-campaign-report.md`. This note does not close or
advance Campaign 080.

## macOS and iOS production readiness — 2026-11-08 (MERGED 2026-11-09)

Owner-directed work landed on `main` as PR #1 (`7b13b7e4`, merged 2026-11-09)
after Codex review; it was based on `a3dbb468`. Both `main` and `origin/main`
point at that merge and no other branch or worktree exists. Campaign 080 stays
ACTIVE.

First iOS runtime on this Mac (Xcode 27.2, iOS 27.2 Simulator, Apple M5): the
Release app crashed at launch with SIGTRAP because the iOS 27 SDK requires the
UIScene life cycle. ADR-0006 enables Expo's scene support. The rebuilt Release
app renders Home and stays alive. iOS floor is now 17.0 (constitution §2), with
an explicit privacy manifest and `ITSAppUsesNonExemptEncryption=false`. No
encryption is used; backups only carry a SHA-256 integrity checksum.

Repairs in that PR: iOS swipe-back and keyboard handling; manual Easy no
longer raises ratings (owner may overrule the §9 reading); merge import keeps
streak claims; session clock-skew, quest rollover, workout-summary and calendar
fixes; Missing Operator repeats; Equation Builder Adaptive crash; scoring and
content repairs in six games, with versions bumped; About & privacy screen;
in-session repeat fixes in five games; local-date analytics; visible countdowns
in ten games; dark-mode meter contrast.
Status and owner actions: `docs/release/APP_STORE_READINESS.md`. The
installed Campaign 080 Android APK predates these changes, so its native
evidence does not describe the merged source. The four open advisories were waived
under owner delegation on 2026-11-09. The owner paused this repository after
the merge. Next when resumed: App Store owner actions in the release guide,
physical iPhone testing, then KNOWN_ISSUES.

## Repository maintenance — 2026-11-08

Maintenance only. Lockfile update `node-forge` 1.4.0→1.4.3 inside the existing
`^1.3.3` range used by Expo CLI. That clears the forge advisories that were
failing Repository Integrity, including the old allowlisted
`GHSA-86w9-cpqp-85rv`. Stale `braces` and `sprintf-js` waivers were removed
because a fresh production audit no longer reports them; they were not
upgraded. Four advisories remain unwaived (zod, decode-uri-component
GHSA-qr28, glob, minimatch) with no compatible in-range fix and no new
waiver. Campaign 080 stays ACTIVE and non-green. `GOAL.md` now points at the
active campaign so closed-campaign directives are not read as current.

## Repository cleanup — 2026-11-02

Maintenance only. Removed the unused Expo starter asset trees
(`apps/mobile/assets/images`, `apps/mobile/assets/expo.icon`), the Expo
`reset-project` script (it deletes `src/`), and 17 unimported per-game
`components/button.tsx` re-exports. The drifted unused
`src/governance/task-ownership.ts` duplicate was removed; CI still uses
`scripts/validate-task-ownership.cjs`. Constitution §3 now matches ADR 0001:
motion is React Native `Animated`; Reanimated stays only as an `expo-router`
peer. A pre-existing typed-route error in the retained-route test
(`router.push('/other')`) was cast to `Href`; the route remains test-only.
Certification evidence, coverage ledgers, historical audits, and Campaign
080 status were not rewritten. This note does not close or advance 080.

## Campaign 080 engine acceptance and native-candidate checkpoint — 2026-10-24 (ACTIVE)

**Blocking decision:** fresh dependency audit FAILS (exit1) on unwaived High
`zod / GHSA-mrhx-c7xc-m3w5`. Independent review supports only a narrow
build-dev-toolchain classification, contingent on an explicit owner waiver;
there is no compatible patched Zod3/CLI57 resolution. No waiver/major override
has been applied. See `zod-advisory-disposition.md` and DEPENDENCY_AUDIT.md.
This is an explicitly non-green blocker/recovery push under GOVERNANCE's
blocked-checkpoint exception: source/tests pass, dependency gate intentionally
remains failing, hosted Repository Integrity is expected red until resolved.
No branch-protection change, forced push or green-main/release claim.

Independent GPT-6 Luna/max executable re-review **ACCEPTS the seven repaired
round-3 evidence-engine findings** at `481bf8aa`: 171/171 combined contract,
adversarial, sweep, verifier CLI and merger checks; prior reviewer probes and
real strict empty-merge rejection also executed. No new P1/P2 in that bounded
scope. Full report: `independent-round3-closeout.md` under080 certification.
This supersedes the earlier engine REJECT **only for those repairs**; it is
not native catalog, product, campaign or release acceptance. Historical ledgers
are not promoted to current certification under the repaired contract.

A further retained Backups & data route defect was reproduced: after native
gameplay, its cached header reported51 sessions while stopped SQLite contained
52 (integrity ok,845 sessionXP,164coins; the3 new sessions are legitimate QA
canaries, not restore duplication). A real retained-Stack navigation regression
reproduced stale preview consent. The correction refreshes on return, revokes
preview consent and typed wipe confirmation on blur, and preserves import text.
First mount retains its single error-reporting read, not an automatic retry.
Regression red-before/green-after; native-after proof/rebuilt APK still pending.

Current full source gates:713 suites/8034 tests pass,0failed,5 classified skips,
5 unchanged snapshots; global typecheck/lint pass. Engine171/171 pass. The
installed internal x86_64 APK remains `34bbf3de…ed81`, app source `22ae2f7c`:
actual playing/results core-token parity and both-theme native48dp Switch audits
pass. Complete source-input manifest1885 tracked app files supersedes the
incomplete1865-input file without rewriting it. The pending focus correction
changes app inputs, so that APK MUST NOT be relabelled as the newer source.

Controlled performance/navigation/PSS follow-up and five source probes recorded
in `performance-convergence.md`; emulator jank remains poor, no60fps/leak-free
or speculative optimization claim. ARM64 local Ninja build and short-path clean
clone failed (disk exhaustion); manual ABI-selectable hosted Android build is
prepared, not yet a successful ARM64 artifact. ARTEMIS credentials, TalkBack,
physical Android/ARM64 and iOS runtime remain external qualification limits.
After the owner's security disposition: rebuilt/native focus proof, strict
canary, fresh42-game dispositions, closing independent evidence reconciliation,
final-SHA four-workflow convergence. Do not rerun already accepted source-only
review as a substitute for these native gates.


## Campaign 080 production-convergence wave — 2026-10-23 (ACTIVE)

Current integrated certification repair commits: `292f60f1` (safe import driver),
`530a9e81` (state contract), `ef1c5245` (artifact verifier/policy/merger).
Product Import action gap is now **CLOSED BY NATIVE EXECUTION**: export → real
Replace → real Merge twice → four visible invalid-backup rejections → restart,
10/10 observed steps, all 14 measured relations' logical rows/counts/aggregates
match (49 sessions, 815 session XP, 158 ledger/balance). A subsequent wipe
executed (SQLite integrity ok, zero sessions/balance), while its UI-message
assertion failed after layout contraction; the failure remains retained. An
explicit real-product Replace recovery then restored all logical rows and
survived restart (`product-wipe-recovery-12.json`, verified=true). No raw DB
restore was used. See `import-convergence.md` for source/APK/evidence/limits.

Accessibility/responsive: 42/42 actual bracketed captures across compact 320dp,
font 2 and reduced motion × actual light/dark × seven surfaces; themes bound
to installed APK and preserved SQLite settings. A native 46×27dp sensory-switch
focus frame is confirmed; 48dp source correction passes red-before/green-after
regression/typecheck/scoped lint, rebuilt-native proof pending. TalkBack absent;
ARTEMIS provider credential missing remains BLOCKED_EXTERNAL. System UI ANR
and prior incomplete/UNKNOWN-theme captures are retained, not app-crash claims.

**Independent executable round-3 review: REJECT at `ef1c5245`.** Actual historical
and current probes plus 82 contract/51 artifact/17 merger/6 sweep tests ran.
Seven uncovered paths (four P1): identityless L2; unbound tutorial applicability/
prior completion; same-attempt stale capture replay; equal-score stale results;
uncontracted passive L2; empty strict merge exit 0; permissive ISO timestamps.
Three isolated GPT-6 Luna/max lanes are repairing these plus actual core
session-id observability; no finding is closed merely by implementation.
Campaign stays ACTIVE. Fresh catalog sweep, performance/memory, final native
build/acceptance, full final gates/CI and accepting re-review are still OPEN.


## Campaign 080 final-engineering continuation — 2026-10-23 (WORKOUT V3 VERIFIED, ADVERSARIAL REVIEW REJECT→P1 REPAIRED, DATA-MANAGEMENT QUALIFIED WITH GAPS)

Continuation checkpoint after the owner's final-engineering directive. Work
lands on application source UNCHANGED since tested build `ba15ae58` (installed
APK `15fe8db3…`, versionCode 1000 — identity verified on device this session).

**SECOND INDEPENDENT ADVERSARIAL REVIEW — EXECUTED (Codex CLI, disposable
read-only checkout `../brain-training-review` @ d528ed1a).** The previously
blocked review route RECOVERED (Codex sandbox now executes). Verdict: **REJECT**
— a real adversarial result, not a rubber stamp. 12 named findings dispositioned
(6 FIX_VERIFIED, 6 FIX_INCOMPLETE) + 8 NEW findings (NF-080-001..008) with
exact reproductions and negative controls. Open P1s at verdict time: P1-1/NF-001
(failed commands could certify action-caused milestones) and P1-3 (merge-
coverage certified without artifact verification). **Both P1s are now REPAIRED
with regression tests pinned to the reviewer's own fixtures** (coverage-contract
`+97`, merge-coverage `+158` lines; per-run artifact attestation; execution-
gated causality; autonomous events separated from accepted input). QA suite
**136/136 pass** incl. the new pins; verify-artifacts CLI 40/40; tsc clean.
Remaining from the review (next packet): P2-B3/B4/B6 + NF-080-002..008. Full
report: `qa-artifacts/080/review/codex-review-final.md` (immutable);
dispositions: `qa-artifacts/080/contract-repair-p1-report.md`.

**WORKOUT V3 — FULLY VERIFIED NATIVELY (the campaign's top product-acceptance
item).** Driver `scripts/qa/workout-journey.mjs` (rebuilt: tutorial-solver
integration, shared family action policy, WAL-consistent DB snapshots, reward
reconciliation). Journey on the real installed build: plan verified (UI window
== DB plan head) → start → **4/4 legs played to results through REAL input** →
controlled interrupt after leg 2 → process terminate → relaunch → resume
(`2/4`, "Continue today's workout with Quick Compare") → remaining legs →
workout-complete ("4 of 4 games played") → **reward reconciliation from the
authoritative DB**: 4 sessions carrying exact workout provenance
(instanceKey/legIndex/gameId), +40 session XP, +8 coins in 4 gameplay ledger
rows with idempotent `operation_id`s, ledger/balance consistent (+8/+8),
**zero duplicate operation-ids and zero duplicate session credits**, quest
progress advanced (row-level delta captured), achievements honestly unchanged
(thresholds not reached), UI and DB agree exactly (775→815 XP, 150→158 coins).
Persistence across a further restart: sessions/ledger/balance/workout rows
byte-stable. Abandoned/quit scenario: template workout started (real intro with
workout context), walked away at zero play via the product's quit ladder,
**noPhantomRewards=true** (0 sessions/ledger/xp rows), instance left durable and
resumable; the daily skip control's boundary recorded honestly ("Skip
unavailable" once the daily completes; skip is daily-only by source contract).
Evidence: `qa-artifacts/080/workout-v3-journey.json` + run-stamped artifacts.

**Harness defects found & fixed this session (each had silently capped
coverage):** the shared action policy missed ENTRY affordances
(`briefing-start`/`start`/`go`) — `memory-prospective-cue` idled 80 passive
iterations on its briefing; informational `briefing-chip.N` decorations matched
the answer-selector regex and were tapped as fake answers; the workout driver's
regex loop could spin forever on `continue` (infinite loop found & fixed);
round-tracking reset missing; `gameplay-actions.mjs` extracted as THE shared
policy (sweep + workout + future drivers) with 11 unit tests incl. negative
controls (`restart` never an entry; `-lip` never tapped).

**DATA MANAGEMENT (Phase D) — qualified with explicit gaps.** Export via the
product UI VERIFIED (envelope `brain-training-backup`, schemaVersion 13,
engineVersion 3, sha256 checksum present; manifest totalRecords == content;
8/8 section↔DB count agreements). Backups demonstrably survive wipe (product
documents this on both the Saved Backups and wipe cards; verified on device).
Wipe VERIFIED (user data 49→0 transactionally; app reseeds catalog/quests/
profile by design; type-to-confirm DELETE boundary observed). Recovery VERIFIED:
a full app-data anchor restore (tar + chown + SELinux `chcon` app_data_file
contexts) returned the 49-session profile intact twice — an ops-grade rollback
path. Failure fixtures (malformed/truncated/schema999/invalid-values) never
changed state across every run. **NOT closed:** the product's import ACTION
(Replace/Merge Import buttons) could not be driven to completion by automation:
preview phase verified repeatedly with exact copy ("Preview (replace): Valid —
Would add 49 sessions…"), but the final action never applied. Root-caused
harness interference: aggressive swipe flings corrupt this app's RN a11y bounds
(`boundsInScreen … -5792`, logcat-captured), detaching taps from controls; one
garbage-bounds tap hit the system nav bar and backgrounded the app (looked like
a crash — crash buffer and dropbox EMPTY, so NOT reported as an app defect).
Safe-tap guards (on-screen bounds, nav-bar exclusion) + gentle scrolling +
search/pick alignment were implemented; the action still did not execute under
automation, so the native import execution is **AUTOMATION-LIMITED, honestly
undetermined** — the portability engine's own suites (apply/replacement/
checksum/forward-compat) pass in CI. Migration: not re-driven this session
(migration-matrix/robustness suites remain the fixture-verified route).

**Emulator state:** the QA profile was left HEALTHY and fully restored (49
sessions verified via the product's own storage summary) after the destructive
tests; the backups directory retains the full 49-session backup. One dedicated
AVD throughout; no host input; no owner data lost (all destructive tests ran on
this QA profile behind verified anchors).

**Remaining inventory (Campaign 080 stays ACTIVE):** (1) review packet 2:
P2-B3/B4/B6 + NF-080-002..008 repairs + independent re-review of the repaired
engine; (2) Phase E residual-L0 sweep re-run with the ENTRY-family fix (likely
coverage upgrades) + per-game taxonomy; (3) Phase F accessibility/responsive
matrix + TalkBack probe; (4) Phase G performance/memory qualification; (5)
native import-action closure (fix the automation or confirm a product defect);
(6) Phase I fresh certification sweep + final-SHA CI. NO task is being closed
by relabelling: the independent P1s are repaired but NOT yet independently
RE-REVIEWED, so the campaign must stay ACTIVE per the closure policy.

## Campaign 080 activation — native product-quality & release convergence (ACTIVE)

Owner-authorized bounded successor campaign `080-native-product-quality`
activated 2026-10-21 at baseline `f8ae95dd` (= origin/main; all four hosted
workflows green: App CI 39553587740, Android Build Smoke 39553587657, iOS
Build Smoke 39553587616, Repository Integrity 39553587804). This campaign
eliminates the achievable product-quality, native-validation, performance,
accessibility, and release-certification gaps left by Campaign 079 (CONDITIONAL
GO): expand native gameplay coverage toward the full 42-game registry, exercise
critical end-to-end journeys (correct/incorrect scoring, Pause/Resume/Quit,
Workout V3, results/progression, offline airplane mode), deliver evidence-based
performance optimization, correct confirmed visual/UX and accessibility
defects, expand persistence/recovery testing, and keep platform/certification
status honest with a final-SHA reconciliation. Live infrastructure verified at
activation: dedicated AVD `braintraining-qa36` (emulator-5554, x86_64,
1080x1920/420dpi), app `com.braintraining.app` installed and runnable, ARTEMIS
external checkout present at `D:/Tools/artemis`. Full plan: the 080 OpenSpec
tasks; deliverables under `docs/certification/080-native-product-quality/`.

### Campaign 080 progress — 2026-10-22 (VERIFIER DEFECTS, TUTORIAL SOLVERS, EVIDENCE-INTEGRITY REPAIR)

Checkpoint `77972354`. Application source changed ONCE this wave (the P2-B5
testID split) and the APK was rebuilt and identity-verified afterwards.

**Both newly reported verifier defects FIXED.** They were architectural, so the
repair is architectural: verdict derivation, build-scope policy and the process
exit code now live in ONE pure module (`scripts/qa/artifact-integrity.mjs`) and
the CLI is reduced to args + I/O + `process.exit(deriveVerificationExitCode(...))`.
The historical defect existed precisely because a SECOND exit expression lived in
the CLI. Only a genuine PASS exits 0; BLOCKED / NOT_VERIFIABLE / NO_EVIDENCE /
unknown all exit 1; usage + malformed input exit 2. Mixed-build evidence can no
longer pass single-build certification (`--build-scope single|archive`, with
per-partition verification and an explicit "does not describe the current
revision" statement). 40 real process-exit CLI tests, including a pinned
regression asserting the old expression said "do not fail" for
BLOCKED-with-mandatoryProblems>0. Adjacent hardening: path-escape refusal,
cross-attempt reuse, duplicate attempt ids, byte-length checks, content sniffing
(a file NAMED .png is not a screenshot), capability-artifact sufficiency.

**Critical evidence-integrity defect FOUND BY THIS VERIFIER.** The sweep's
artifact root was a fixed path, so each new sweep overwrote the previous sweep's
screenshots/hierarchies while older ledgers still recorded the original digests:
482 of 1100 artifact paths were claimed with more than one sha256. Every pre-fix
ledger (v2/v4/v5/v6) is RETAINED but FAILS independent verification and its
coverage numbers are NOT cited as certification. No digest was regenerated and no
ledger rewritten to look green. Fixed with per-run artifact isolation
(`qa-artifacts/080/sweeps/<stamp>/`).

**Authoritative verified coverage** (`native-coverage-ledger-v8.json`):
`verify-artifacts --mode local --strict` → PASS, 1119 artifacts, 0 mismatch/
missing/unreadable/wrong-attempt/wrong-build/unbound/unsafe-path/reused/
duplicate-attempt/bad-content/capability-unbound/mixed-build, single build
(git ba15ae58, apk 15fe8db3…, versionCode 1000). Distribution **7 L3 / 13 L2 /
8 L1 / 14 L0** vs the previous certified 4/6/8/24.

**Guided-tutorial solver system delivered** (`scripts/qa/tutorial-solver.mjs`,
30 tests): 12 deterministic families, provider-free, three HONEST solve tiers —
DERIVED (an answer computed: 6 games), REVEAL_GUIDED (app revealed it: 11),
NAVIGATION (nothing solved: 5). `isDerivedTier()` is true only for DERIVED, so
reveal-guided or navigation clears can never be presented as knowledge-derived
play. Derived claims were hand-audited (e.g. the spatial rotation case verified
by independently rotating the grid 0/90/180/270°).

**Real harness defects found and fixed while validating natively** (each one had
been silently capping games): the advance-control list missed `next-problem` /
`next-trial` / `submit-estimate` (this alone took math-fast-math L0→L3); a
"satisfied demo" could never be acknowledged because the active-demo gate tested
for containers rendered for the whole demo; `tutorial-demo-done` was absent from
navigation; verdict markers appear as both `-verdict.N` and a `.verdict` suffix;
retry is spelled two ways; "Clear and retry" clears selections but does NOT
re-reveal targets, so the solver must LEARN the pattern first and carry it ACROSS
the reset (memory-grid-recall L0→L1); a timed stimulus with a remaining count is
repeatable; and launch now retries, because a deep link delivered while the
previous activity was tearing down produced a FALSE `L0 FAILED` on two games that
verified healthy on re-run.

**Residual L0 (14) — stated honestly.** Dominated by
stimulus-observation-rate limits, NOT app defects and NOT solver defects:
`memory`, `memory-pattern-tap-back`, `memory-sequence-memory`,
`memory-running-order` flash a sequence one tile at a time and require ordered
replay; a ~900 ms polling loop cannot sample every flash, so the harness never
learns what it must replay (the app correctly rejects a wrong tap). Closing these
needs a faster observation channel, not a weaker certification rule. They were
deliberately not converted into passes by tapping arbitrary controls.

**P2-B5 CLOSED (app-side).** `speed-color-match` emitted one testID
(`trial-wrong`) for two different outcomes; it now emits `trial-correct` /
`trial-wrong` / `trial-missed`. Scoring unchanged. `trial-wrong` stays ambiguous
in the contract on purpose so ARCHIVED evidence from builds that conflated them
is never retroactively over-credited.

**SECOND INDEPENDENT ADVERSARIAL REVIEW — BLOCKED_EXTERNAL.** All three reviewer
routes failed for environmental reasons: Claude Code OAuth session expired;
Codex CLI sandbox rejected all process execution and repository writes; built-in
`reviewer` agent hit an exhausted coding-plan quota (reset 2026-10-27). A static
self-review is NOT substituted and will NOT be labelled independent. The
certification engine therefore remains without second-party verification, which
is why the campaign stays ACTIVE.

Gates at `77972354`: typecheck clean, jest 713 suites / 8024 passed (5 classified
skips, 0 failed), 205 QA contract tests, repo-state / registry / spec-store /
cli-contracts (16 scripts) / workflows / offline / provenance / task-ownership /
secrets / runtime-QA-contract all PASS.

### Campaign 080 progress — 2026-10-22 (P1/P2 CERTIFICATION-REPAIR WAVE)

The independent adversarial review returned **ACCEPT WITH FINDINGS** (4 × P1,
6 × P2). All four P1s and every actionable P2 are now IMPLEMENTED and TESTED.
Findings are preserved verbatim in `independent-review.md`; dispositions live in
the separate register `review-finding-resolution.md`.

**P1-A causal attribution.** `classifyInputCausality()` separates
INPUT_ACCEPTED / AUTONOMOUS_TIMEOUT / AUTONOMOUS_PROGRESSION /
AMBIGUOUS_CAUSALITY / NO_RESPONSE. Acceptance now requires an attributable
signal (target-control identity, score transition, or explicit answer
acknowledgment) — a fingerprint difference alone never certifies input. The
confirmed `language-word-chain` false positive is a pinned regression fixture.
Timeouts are credited through the autonomous-gameplay capability instead of
being fabricated as tap acceptance.

**P1-B safe exit.** `deriveScreenKind()` proves destinations from hierarchy
status + control inventory + foreground identity + process liveness. The old
`zero parsed controls -> non-game-app-screen -> EXITED -> safeExit VERIFIED`
mechanism is demonstrably rejected. `actionExecuted` is now reported truthfully
(it was emitted as `true` unconditionally while `adb` ran tolerant).

**P1-C artifact integrity.** `requireArtifact` is genuinely set by policy;
artifacts carry file + SHA-256 + attempt binding; new
`scripts/qa/verify-artifacts.mjs` recomputes digests from real bytes instead of
comparing two self-asserted values. Three evidence modes (local / portable /
source) are distinct. The verifier independently CONFIRMED P1-C and found more:
908 artifacts verify, but **10 recorded hashes do not match the files on disk**
(all in `math-fast-math`, identical computed digests recurring) and **76
observations carry no artifact binding**, including pivotal safe-exit proofs.

**P1-D narratives.** `attention-odd-one-out` L3 reclassified from "answer-driven
rounds" to **passive timed completion** (the L3 terminal state stands); the
unevidenced `speed-color-match` demo-clearing claim retracted; the
"every proof bound to artifact hashes" claim retracted; `coverage-audit.md` run
count contradiction fixed.

**Wave B (P2).** B1 registry validation, B2 certified-vs-historical axis
separation, B3 content-bound results currency (with lower-is-better exemption
and the `firstState()` limitation fixed), B4 schema hardening + duplicate-attempt
detection + structured corrupt-entry diagnostics, B6 authoritative tutorial
status (returning players never forced to repeat a tutorial). B5 closed on the
contract side (`trial-wrong` is ambiguous and cannot alone certify); the
app-side testID vocabulary split remains open.

**Wave C.** 73 tests across `coverage-contract.test.mjs`,
`coverage-contract.adversarial.test.mjs` and `merge-coverage.test.mjs`, incl. 5
mutation controls proving the protections have teeth.

**Wave I.** Owner-authorized reversible Odd One Out cover correction integrated
through the CANONICAL art pipeline (`memory-attention-speed.mjs#oddOneOut` +
`generate-covers.mjs`), not a hand-edited asset. Aesthetic acceptance PENDING
OWNER.

Gates at `70bf33da`: full jest 8024/8029 green (0 failed), typecheck clean,
lint clean, repo-state/registry/provenance/task-ownership/secrets green, QA
contract PASS. Application source unchanged in this wave (cover art + QA
harness + docs only).

**In flight:** fresh 42-game sweep under the hardened contract
(`native-coverage-ledger-v2.json`) — first game already certifies **L3
VERIFIED**. Remaining: sweep completion + strict merge (Wave E), Workout V3
lifecycle (Wave F), backup/restore/migration (Wave G), accessibility profiles
(Wave H), performance follow-up (Wave J), and the second independent review.

### Campaign 080 progress — 2026-10-21 (MATERIALLY ADVANCED, NOT COMPLETE)

Flagship workstream A DELIVERED: fresh native runtime coverage of the whole
42-game registry via a new deterministic emulator-local sweep harness
(`scripts/qa/native-game-sweep.mjs` — deep-link + stable `gameId.control`
semantic ids + nested-control matching + out-of-band screenshots; fixes the 079
slow-dump-vs-timer bottleneck). Result: **all 42 games at ≥L1 native smoke, 38
at L2 native interaction, 1 at L3 full lifecycle** (vs 079's single journeyed
game). Merged machine-readable ledger (`native-coverage-merged.json`) + human
matrix delivered. Critical journeys: Pause/Resume/Quit VERIFIED (timer freeze
across 6s, resume, quit-discard; Odd One Out); correct/incorrect scoring
VERIFIED (live incorrect input + answer reveal + deterministic scoring.test.ts);
offline airplane journey VERIFIED (cold-start→play→restart→persist→restore);
results/progression verified. Performance: controlled source probes + device
gfxinfo with emulator/software-rendering overhead separated (GPU percentiles,
legacy/modern jank split); NO app-controlled frame bottleneck cleared the bar
for a safe correction, so no optimization is falsely claimed (performance.md C4).
Governance: final-SHA reconciliation (app source UNCHANGED 9c4dd138→f8ae95dd, so
079 runtime evidence carries forward) + administrator-bypass posture reviewed
with non-bypass as an owner decision (governance.md). Security: dependency gate
PASS, 7 accepted GHSAs, no regression. In-campaign defect fixed: a governance-
consistency format drift caught by the `frontier-audit` terminal-durable-state
gate and corrected (17/17 green). Full local gate suite GREEN at checkpoint:
typecheck, lint, jest 711/8018/5-skip, 10 hermetic repo gates, strict OpenSpec
207/207, dependency audit. **Application source unchanged this campaign** (only
QA scripts + docs + OpenSpec/governance).

REMAINING ACHIEVABLE IN-REPO WORK (why the campaign is NOT closed): Workout V3
full native lifecycle (B4) not re-driven; backup/restore on-device round-trip +
upgrade/migration not re-driven (source-covered); a11y profile matrix
(large-font/compact/dark/reduced-motion/landscape) + TalkBack runtime not
re-executed; deeper L3 session-completion + 4 timed/keypad games at L1; visual
P3 corrections deferred. External (not claimed): ARM64/physical Android, iOS
simulator/physical runtime, owner acceptance. Per AGENTS.md success contract the
campaign is "materially advanced", not completed; it remains ACTIVE for
continuation. See `docs/certification/080-native-product-quality/handoff.md`.

### Campaign 080 final integration status (post-integration record)

The Campaign 080 substantive checkpoint commit `2fa79efb` has **all four hosted
workflows green** (externally observed after integration, 2026-10-21): App CI
#602 (run 39574757778), Android Build Smoke #449 (39574757422), iOS Build Smoke
#450 (39574757606), Repository Integrity #610 (39574758253) — all SUCCESS. This
doc is committed after `2fa79efb`, so it records that commit's observed status
rather than its own (see `docs/certification/080-native-product-quality/
governance.md` H1 on the self-reference model). `2fa79efb` is the substantive
deliverable revision (QA harness + coverage matrix + certification suite +
governance); the tip that follows is a metadata-only status record. Campaign 080
remains ACTIVE for continuation of the remaining achievable work enumerated
above.

## Final stabilization, acceptance, and release certification — 2026-10-21 (Campaign 079, VALIDATED with explicit limitations)

Owner-authorized repository-wide stabilization and acceptance program
`079-stabilization-acceptance-certification` executed and closed at ending
SHA `9c4dd138` (started `64c1df4d`). The owner's starting intelligence was
re-verified first: the reported `--self-test` parser regression was already
repaired at 2f18738f and all four workflows were green at baseline, so the
program advanced instead of replaying the repair. Full evidence under
docs/certification/079-release-certification/ (release-matrix.md is the
authoritative gate record; executive-report.md the summary; handoff.md the
next-operator brief).

Delivered: validator CLI-contract gate (15 scripts in contract, 8 permissive
parsers hardened); security register 10 to 7 accepted GHSAs with three
genuine in-range brace-expansion remediations (all remaining acceptances
re-verified against the live registry with owner/review/exit fields);
branch protection plus no-bypass ruleset 25523614 API-verified (force-push
and deletion blocked for everyone); evidence audit findings (9: 2 P1, 6 P2)
corrected with dated annotations; native acceptance journeys on the
dedicated AVD (discovery, detail, tutorial, interactive demo, difficulty,
round play, timeout feedback, advancement) with local screenshot/hierarchy
evidence; perf probes and emulator measurements recorded. All four workflows
SUCCESS at 9c4dd138 (App CI 39547028408, Android 39547028543, iOS
39547028492, Repository Integrity 39547028373).

Explicitly NOT VALIDATED/PENDING (external): physical Android/ARM64/iOS
runtime, screen-reader acceptance, fresh native re-execution of 41/42 games,
correct-tap scoring feedback and pause/quit re-validation, offline airplane
journey, and owner subjective acceptance. Overall release verdict:
CONDITIONAL GO.

## Fresh-machine development environment setup + red-gate repair — 2026-10-21 (qualified)

Owner goal "set up everything needed for this repos development"; no campaign
activation. Fresh Windows host bootstrapped per ONBOARDING.md: Node 22.23.2/
npm 10.9.8, JDK 17, Android SDK (build-tools 35+36, platforms 35/36/37,
NDK 27.0.12077973, platform-tools, emulator, dedicated AVD braintraining-qa36),
`npm ci` (1,114 packages from lockfile, no upgrades). All ONBOARDING §6
gates PASS: typecheck, full Jest 711 suites/8,018 tests (+5 classified
skips), lint, hermetic expo-alignment; network `expo-doctor` 20/21 patch
drift classified advisory upstream drift per GOVERNANCE (push-path
equivalent PASS). Full Repository Integrity job mirrored locally 18/18.
Local Android build smoke green (gradle :app:assembleRelease 9m17s; APK
52,735,180B; aapt2 permissions exact vs expected-apk-permissions.txt).
App install + emulator-local smoke 5/5 PASS (install/foreground/screenshot/
hierarchy/logcat; Home renders with workout state). ARTEMIS external
checkout installed at D:\Tools\artemis (google/artemis 351ca84) + `uv sync`;
doctor: python/config/host/adb/toolchain PASS after installing FFmpeg+
scrcpy. This machine has no D: volume, so D: is provided by a persistent
per-user `subst D: C:\VirtualD` (HKCU Run `SubstDArtemis`); nothing else
deviates from the documented paths. Muse Spark route override written to
D:\Tools\artemis-local-muse-spark.jsonc (openai / muse-spark-1.3-contributor
only, no alternate fallback; upstream schema caps reasoning_effort at
"high" so documented xhigh stays endpoint-side — drift noted in file).
USER-OWNED REMAINING: OpenCode Go provider credential into
D:\Tools\artemis\.env via `scripts/qa/set-artemis-key.mjs` (BT_NEW_KEY);
ARTEMIS doctor reports gemini_api_key fail until the owner supplies it.

Red-gate repair during setup: Repository Integrity was red on main at
d26cd536 (run 39479920967, exit 2) because the F-6 unknown-flag fix never
allowlisted the documented `--self-test` flag of validate-affected.mjs.
Repaired at 2f18738f (parse loop recognizes --self-test; F-6 exit-2 and
F-5 root-independence contracts re-verified; local job mirror 18/18).
All four workflows SUCCESS at 2f18738f (Repository Integrity 39530950259,
App CI 39530950190, Android Build Smoke 39530950268, iOS Build Smoke
39530950355). Note: the 2f18738f commit body was mangled by shell
substitution of backticks (claims intact, embedded usage text); history
was not rewritten per the no-force-push policy.

## Explore-findings convergence — 2026-10-19 (qualified)

Owner-directed bounded repair of every finding in
docs/audits/openspec-explore-2026-10-19.md; no campaign activation. F-1:
generated main spec store (scripts/generate-spec-store.mjs, 140 capabilities/
601 requirements replayed) + declared `spec-store-generated-check` CI gate;
openspec strict now 203/203. F-2: all nine zombie in-progress changes closed as
terminally dispositioned with honest BLOCKED/NOT VALIDATED text preserved
(006r 12.11 closed with real public-CI evidence at `69af63a6`); `openspec list`
0/63 non-complete. F-3: audit TRACEABILITY.md with corrected finding→change
mapping. F-4: tracked UTF-16 `campaign-log.txt` dump removed; root-hygiene
detector hardened (reserved device names, stat fail-closed, tracked-dump ban,
16-case self-test) with negative proof before removal. F-5/6/7: gate scripts
root-independent + strict argv usage (exit 2). F-8: dependency-audit counting
model documented (10 unique GHSAs). F-9/F-10: grammar copy fix and the three
live product P3s repaired (dead Pause in 5 games, Bronze Ring hint clipping,
NumberLine gray lip root cause: taller-stadium lip wrapper → face-sized shifted
lip bar). F-11 limits remain NOT VALIDATED/unclaimed. Gates: full Jest matrix,
tsc, lint, web export, strict OpenSpec 203/203, all repo/security/tooling
validators PASS.

## Focused scale/responsive repair — 2026-10-19 (qualified)

Clean origin/main2c0a990e baseline. Oversized handoff primarily came from the
retained840x1400/420dpi/font2 QA profile; arrival still had size override but
font1. AVD physical1080x2400/420dpi established and normal-scale shell inspected.
Two confirmed shared defects repaired: intrinsic wrapping metadata in GameStage
restores missing Place kicker at compact2x; GameHost removes obsolete bottom-sheet
alignment from in-flow tutorial. No type/button token or scaling-cap change.
Four regressions fail before; full source710suites8002tests/five unchanged
snapshots/five classified skips/types/finaltypes/lint/strict63/declared gates/web
PASS. Android576tasks6m8s/APK10e7a10e…bab9dde,1162 inputs/942 mapped code exact,
expected8permissions,install-r/allSQLite files/all13 tables exact/18sessions PASS.
Seven actual native profiles/default1,1.5,2/compact1,2/light,dark PASS; Start56dp
throughout, difficulty48–54.48dp. Short normal tutorial y1573→199px; Start absent
while open, Gotit→Start→actualRound1/5 PASS. Grid/Transform compact2dark normal
nested-scroll completion/returnedStart PASS. Current settled normal Home/Games/
detail/Results/Progress/Profile reviewed; no further sizing defect. Post-runtime
integrityok/18sessions/all12non-tutorialtables exact; only tutorial metadata
changed. Original external ARTEMIS config restored byte-for-byte after temporary
same-provider fallback; no credentials changed. Visible/unminimized5570 on
OrderPath intro/fullStart,1080x2400/420dpi/nooverride/font1/day/Systemtheme/all
motion1. Source d11964ed all4CI SUCCESS; exact ending-SHA CI and fresh live
handoff are recorded post-commit in local FINAL_DELIVERY.json/final response.
Bounded report: docs/bugfixes/ui-scaling/REPORT.md. No new campaign.

## Focused tutorial/Start repair — 2026-10-19

Owner-authorized bounded repair, starting clean origin/main41b0777f; no new
campaign. Two shared production files replace absolute tutorial/intro overlap
with in-flow ownership and remove the intrinsic percent height cap. All42 games
inherit the fix;077 nested-scroll flags remain. Native Deduction before clipped
Retry/coveredStart at320dp/font2; after fullRetry, normal completion, enabled
Start and actual active gameplay personally inspected. OrderPath eight native
viewport/font/theme combinations and Grid nested demo/normalcompletion PASS;
normal/reducedmotion covered. Source full Jest709suites7998tests/five snapshots/
classified skips/types/lint/strict63/gates/web/audit PASS. Shared game-ui added
to synchronized56-pattern impact map/self-test16/strict two-file coverage PASS.
APK319a89f7…221a4b installed-r; exact SQLite files/all13tables preserved at
installation. Runtime retains18sessions/economy/settings/ratings/all prior
workout/quest rows; only normal tutorial metadata/newOct19 plan/zero-progress
quest rows added. Report/evidence: docs/bugfixes/tutorial-start/REPORT.md.
This is the qualified delivery candidate. Exact ending-SHA four-workflow success
and final visible Deduction Start refresh are checked after commit, recorded in
local qa-artifacts/tutorial-start-fix/FINAL_DELIVERY.json and the final response
(machine-local evidence on the prior host, not in Git and not retrievable on a
fresh machine; the durable proof is the CI run IDs recorded alongside);
do not infer their success from this pre-commit record. Historical078 stays closed.

**Active campaign:** `080-native-product-quality`
**Last campaign:** `079-stabilization-acceptance-certification`
**Last campaign status:** VALIDATED

### Campaign 078 terminal record (2026-10-20, historical)

The fields below describe Campaign 078 **at close**; they are not current
state. The currently active campaign is declared above and in
CURRENT_CAMPAIGN.md.

**Status at 078 close:** VALIDATED
**Canonical branch:** main
**Verdict at 078 close:** CAMPAIGN_078_EMULATOR_REVIEW_READY_WITH_LIMITATIONS

Campaign078 implementation and qualified native inspection are complete. This is the terminal delivery candidate: final handoff is conditional on all four workflows succeeding at this exact ending commit. The post-commit local FINAL_DELIVERY.json records the actual ending SHA/runIDs and fresh live witness; do not infer CI success solely from this file. No successor campaign was authorized at 078 close (Campaign 079 was separately owner-authorized on 2026-10-21).

All42 game mechanics audited;42 unique, accurate, locally packaged covers integrated across library/detail/introduction using existing Play Lab layout/tokens. Independent title-hidden pilot/full review and informed revisions complete. One actual ImageGen-derived signal object plus41 deterministic vector-authored scenes. Runtime PNGs569,529B; hypothetical all-decoded26.25MiB. No game/SDK/persistence/route/scoring/economy implementation changes. Campaign076/077 historical evidence remains unchanged.

Frozen production source359a80be81f6b6730622067294a3f24f607fdbd6. Accepted APK fc2c99f7f4ffb668ed6ea9d79a5f91714e33178834b7bee6868360db045c605d /52,733,728B. NativeA intrinsic-image clipping rejected; explicit image bounds repaired, rebuilt and inspected. Bundle/source-map989 own sources and all42 packaged decoded images verified. Same signing/eight permissions; both install-r updates preserve exact SQLite files. Final runtime: integrityok,15 owner sessions/all14 tables exactly unchanged.

Whole-source Jest708 suites/7979 tests/five unchanged snapshots, five classified opt-in skips PASS before final sizing repair; final focused17tests/typecheck/lint PASS. All declared relevant source/security/repository checks, web22routes, strict63 OpenSpec items PASS. Final AppCI reruns complete current source. Ten accepted production advisories remained at 078 close (seven accepted after the 2026-10-21 brace-expansion remediation); no zero-vulnerability claim.

Root personally inspected all42 native covers in default light/dark. Representative font2/compact/compact-dark-font2/larger profiles, actual device-local full walkthrough, bounded fast scroll, ARTEMIS Memory card/detail/introduction/return and offline COLD/traversal qualify changed surfaces. Profile coverage is sampled beyond default light/dark, not full cross-product. Earlier partial ARTEMIS claims/unexecuted benchmark are rejected. Raw device/ARTEMIS artifacts retained locally/external, selected originals/proof hashes in078 evidence.

Matched16-swipe sample: jank40.92→38.12%, p95113→101ms; legacy jank92.77→94.32%. PSS endpoint182247→208391KiB (+25.53MiB/+14.35%); image texture cache grows to40.41MB. Memory cost is explicit; emulator jank remains poor. No60fps/causal improvement/continuous peak/leak-free or physical latency claim.

Visible/unminimized braintraining-ui35/emulator5570/qemu108764 remains running accepted APK on Games. Original1080×2400/420dpi/font1/light/network1,1,0 restored. Actual PNG/XML/foreground/APK proof personally inspected; final post-CI live refresh required before final message. No host input/focus; other device untouched. Owner progress/history/settings preserved.

Full report and matrix: openspec/changes/078-game-cover-visual-identities/evidence/FINAL_REPORT.md. PhysicalAndroid/ARM64/iOS runtime, comprehensive screen reader and human taste/recognition study remain unvalidated. Related visual P3 limits and memory tradeoff are in KNOWN_ISSUES/BACKLOG. Existing077 unrelated debt remains historical and is not reopened.

## Campaign 080 continuation — certification-system repair + catalog revalidation (2026-10-21)

Owner directive: repair the evidence system FIRST, then complete remaining
achievable Campaign 080 work. Delivered:

**Priority Zero — certification contract repaired (F-080-001..005 all fixed):**
new pure evidence contract `scripts/qa/coverage-contract.mjs` (2.0) separating
actions/states/capabilities; levels derived only from proven transitions;
structured evidence events with before/after observations, artifact hashes,
single-attempt binding, build/APK/device provenance; safe exit proven by
observed destination (Back→pause→quit ladder); results-currency check. Adversarial
suites: `coverage-contract.test.mjs` 28/28 (20 mandatory negative cases incl.
faithful v1 false-positive fixtures + positive controls) and
`merge-coverage.test.mjs` 12/12 (cross-run fabrication impossible, or3 union,
conflict preservation, invalid-run exclusion, v1-schema rejection). One real
contract bug (reference-compare fingerprints always "changed") found BY the
adversarial suite and fixed — recorded in native-qa-correction.md.
Provenance-aware merger (`merge-coverage.mjs` 2.0): single-run certification,
union-of-observations labelled separately, cross-run-union-not-a-journey
diagnostics, 3-valued or3, no silent discard.

**Historical evidence preserved + reclassified:** originals backed up
byte-for-byte (`scripts/qa/historical/080/`, sha256 recorded);
`reclassify-historical.mjs` replays all 52 v1 runs through contract 2.0:
52/52 downgraded (all fail provenance per F-080-005; demonstrable false
positives: language-word-chain tutorial-only L2, memory-pair-recall started-only
L2, attention-sustained-vigilance L3 with intro→results and no gameplay).

**Fresh 42-game revalidation (corrected harness, APK sha256 231559b9…48ca,
git b7a1eaf2, emulator-5554): certified 5 L3 / 9 L2 / 4 L1 / 24 L0.** L3:
odd-one-out, visual-search, number-line-estimation, transform-match,
quick-compare. Two formerly-L1-only games (speed-color-match, speed-reaction-time)
now L2 verified. Dominant remaining blocker class documented with exact
evidence: 22 games' guided TUTORIAL DEMOS require answer-driven completion
("Solve 2 more problems." etc.) not yet driven by per-family demo solvers —
prompts captured in ledger for offline resolver validation. In-repair harness
fixes: guided-demo interaction, per-game demo contracts (grid-recall [3,5]
computed from its seed; color-match label→button), cached-hierarchy driver
(dump-per-action timing vs round timers), pause→quit exit ladder.

**Visual corrections (verified):** Odd One Out in-game option affordance
(borderStrong interactive boundary) + provenance correction that the confirmed
defect is the game-detail COVER illustration (shared binary asset, composition
fix specified, owner-taste gated); ReactionTime bounded elevation polish
(owner-acceptance candidate); rule-switch/echo-size dispositioned NOT
APPLICABLE on evidence. tsc clean; focused jest 21 suites/241 tests; full jest
713 suites/8024 tests GREEN.

**Status of remaining campaign obligations:** Workout V3 native journey —
driver `scripts/qa/workout-journey.mjs` ready, journey NOT YET EXECUTED (device
time consumed by sweep); backup/restore + migration — NOT EXECUTED, isolated-
fixture protocol prepared, owner data never at risk; a11y/responsive matrix —
NOT EXECUTED, ADB profile protocol prepared; TalkBack acceptance inherently
needs human review. Build of a fresh APK with the two visual fixes is locally
BLOCKED (ninja "manifest still dirty" ×3 after cache clean — suspected
synced-folder file locking; the installed APK remains green and evidence binds
its exact hash). Campaign 080 remains ACTIVE.
