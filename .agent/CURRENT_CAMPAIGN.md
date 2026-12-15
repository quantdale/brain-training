# Campaign080 — native product-quality, gameplay acceptance, performance & release convergence

**Campaign id:** `080-native-product-quality`
**Status:** ACTIVE
**Mode:** day
**Owner Operational State (2026-12-15, supersedes below):** **PARKED INDEFINITELY.** `main` now carries the game-world implementation, not the Atelier version this campaign file describes. Campaign 080's native-quality goals are untouched and unmet for the new UI. `Status: ACTIVE` remains only to satisfy `validate-repo-state.mjs`. It is not authorization to work. See [`docs/PARKED.md`](../docs/PARKED.md).

**Previous Owner Operational State:** **DEVELOPMENT FROZEN — PERSONAL-USE CANDIDATE — REMAINING HARDWARE QUALIFICATION DEFERRED** *(2026-12-08: owner temporarily shelving repository to focus on StudyMaker; `Status: ACTIVE` is preserved solely to satisfy `validate-repo-state.mjs` schema without falsifying terminal `VALIDATED` status. Do not auto-activate successor campaigns.)*

**2026-12-08 Final Closeout & Maintenance Freeze (`fix/087-qualification-remediation`, code SHA `91f1d5e3`):**
- **Workout async race condition resolved (`91f1d5e3`):** Eliminated rapid `Skip next` → `Continue →`, duplicate `Skip next`, exit-during-skip, and rejected-skip races in `apps/mobile/src/app/workout/[key].tsx` and `leg-complete-beat.tsx` via synchronous `skippingRef`/`completingLegRef` mutexes, `mountedRef`/`opEpochRef` lifecycle invalidation, `pendingBeatRef`, and `busy` button disabling (`11/11` tests in `continuous-workout.test.tsx`).
- **Fresh controlled Release x86_64 APK verified offline (`91f1d5e3`):** `apps/mobile/android/app/build/outputs/apk/release/app-release.apk` (`52,270,235` B, `SHA-256: da5ef27c5547e651793ef04a99a695b545a8da020af2f4a79c5c3044b46fc7d0`) passed 8-point offline smoke on GPU-enabled headless `change7api35` (`1471 ms` cold start, `1095 ms` cold restart, `159.1 MB` PSS, 0 fatals in `logcat`, all 8 checks confirmed).
- **Explicitly deferred during maintenance freeze:** Physical Android (ARM64) and physical iOS hardware acceptance, TalkBack/VoiceOver audits, hardware 60/120 FPS verification, and external ARTEMIS LLM journeys (`openai` `401` in untouched `D:\Tools\artemis\.env`).

**2026-12-08 Final Product Qualification & Bounded Remediation (`fix/087-qualification-remediation` over merged PR #3 `6b35abf2`):**
- **PR #3 & test-count reconciliation (PASS):** Verified `origin/main` `6b35abf2` (PR #3 merged with 0 Codex findings and 4/4 post-merge CI workflows green). Reconciled `760 → 694` test suites: 80 deleted suites = 79 exclusively belonging to the 7 Gate-A-retired games + 1 dead `spark.test.tsx`; 14 new shared/regression suites added; all shared-SDK regression classes remain actively covered across the 35 active games.
- **3 confirmed product defects repaired:**
  1. Inter-game workout double-tap friction (`apps/mobile/src/app/workout/[key].tsx`, `leg-complete-beat.tsx`): tapping `Continue →` on `LegCompleteBeat` now enters Legs 2..N directly into gameplay via `GameLaunchParamsProvider` (`skipIntro: true`, `initialDifficulty: undefined`), preserving first-play tutorials and safe `Begin Leg N` on initial entry/resume, plus optional `Skip next` on `LegCompleteBeat`.
  2. Progress 12-week Activity heatmap layout bug (`progress.tsx`, `progress-domain.tsx`, `progress-activity.tsx`): fixed default `30d` 5-column stretched-gap layout so Progress overview always renders the full compact 12-week × 7-day emerald grid matching `mockups/08-progress-and-profile-light-dark.jpg`.
  3. Profile sensory card helper subtitles (`sensory-settings-card.tsx`): removed visible helper captions under `Sound effects`, `Haptics`, and `Reduce animations` while preserving full `accessibilityLabel` semantics.
- **Standalone Release x86_64 native Android qualification (PASS on emulator; external ARTEMIS & physical devices OPEN):** Built and verified standalone offline Release x86_64 APK (`SHA-256: 2520caeea81cd7258dd4f68516cf5dc86ed3bc301aca06bf3e6d7560a79d2619`) on GPU-enabled headless `change7api35` (`emulator-5554`, zero host input, Wi-Fi/data disabled): cold start `1676 ms` (`1102 ms` post-restart), `TOTAL PSS: 160.3 MB`, Release `gfxinfo` `p50 30ms / p90 53ms / p95 65ms / p99 105ms` (`24.82%` emulator jank); **35/35** active games & first-play tutorials rendered with 0 fatals; 8-domain live gameplay, Light/Dark contact sheet (7 screens × 2 themes), live offline backup export, and offline cold-restart persistence verified. External ARTEMIS remains **BLOCKED** by `401 Incorrect API key provided` on `openai` in untouched `D:\Tools\artemis\.env`. Physical Android/ARM64, physical iOS, local iOS Simulator, TalkBack/VoiceOver, and physical 60 FPS checks remain **NOT VALIDATED** locally; Campaign 080 stays honestly **ACTIVE** until physical-device acceptance is completed.

**2026-12-08 Atelier Redesign (`081`–`087`) reconciliation (Gate A owner-approved):**
Owner approved transitioning Campaign 080 into the Atelier Redesign OpenSpec roadmap (`081`–`087`), `ADR-0008` (first-party Reanimated 4 / Gesture Handler / SVG), `ADR-0009` (Calibrated Rating Engine v2, Workout Engine v4 membership weighting, append-only tombstones), and the `42 → 35` active catalog rationalization with 7 append-only tombstones, delivered via Codex-reviewed GitHub PR targeting `main` with repository visibility (`PUBLIC` + proprietary `LICENSE`) unchanged.
- **Source & hermetic qualification (PASS):** Full Jest **693/693 suites, 7,728/7,728 tests, 5/5 snapshots, 0 failed**, `validate-jest-signal.mjs` `pass: true` (5 classified skips, 0 unclassified), `tsc --noEmit` 0 errors, `eslint . --max-warnings=0` 0 warnings, Expo web export smoke (21 static routes, 40 bundles), all 17 hermetic repository gates, all Repository Integrity validator self-tests, all Node QA suites (`75/75` + `149/149`), and `openspec validate --all --strict` (`221/221`) PASS.
- **Native Android qualification (PARTIAL — CLEAN BUILD/BOOT/INSTALL PASS; ARTEMIS LLM JOURNEY BLOCKED EXTERNALLY):** Clean `expo prebuild --platform android --clean --no-install` + Gradle debug APK build (`BUILD SUCCESSFUL`), SHA-256-verified install (`cc3508a6494254fe01f19cc211bc8570a1c242e00fc1deacbfff3fb1a4c4d5e8`) on headless `atd35` (`emulator-5554`, API 35 / Android 15), cold launch with Fabric + `libreanimated.so` + `libexpo-sqlite.so` (`bootstrap-db-init` 401.7 ms, `bootstrap-progression` 557.3 ms, 0 app crashes across 6 deep-linked routes: Home, Games, Progress, Profile, Rewards, Data Management), and ARTEMIS `mobile_diagnose` `ready` (5/5 checks, 34 UI elements). Automated ARTEMIS Flash/Pro natural-language gameplay journeys are **BLOCKED** externally by `401 Invalid credential` in the external ARTEMIS environment (not touched per secret-handling rules). `braintraining-qa36` reproduced the 2026-12-04 ADB-shell timeout. Local iOS Simulator, physical Android/ARM64, and physical iOS runtime remain **NOT VALIDATED** on this Windows host (iOS compile/launch smoke runs in hosted GitHub Actions `iOS Build Smoke`).
- Campaign 080 remains **ACTIVE** until hosted PR CI (all 4 required workflows), `@codex review`, and remaining external native-runtime acceptance are closed.

**Continuation checkpoint:** See [STATE.md](STATE.md) for current backup,
artifact policy and hosted CI evidence. WP-03 and WP-04 still have open
acceptance criteria; Campaign 080 is not production-qualified.

**2026-12-07 continuation reference (audit only):** The [production-readiness
handoff](../docs/audits/production-readiness/README.md) is the latest planning
entry point. It corrects old source and platform claims, lists current
findings and candidate gates, and does not change this campaign's authority,
tasks, or closure status. Native exact-build acceptance is still open. A
new unallowlisted Glob advisory and public Actions APK artifact policy need
disposition; do not infer either from the prior green workflows.

**2026-12-04 repository audit checkpoint:** Repairs and regression evidence
are in [the audit register](../docs/audits/2026-12-04-repository-audit.md).
Chromium preview now starts and retained writes survive reload. Native device
qualification remains blocked by the unresponsive disposable guest, not
satisfied by browser, SQLite, or build evidence. Campaign 080 stays ACTIVE;
this audit schedules no successor and makes no release-acceptance claim.

**2026-11-16 hardening overlay (historical checkpoint):** owner explicitly requested an
exhaustive repository-wide audit and remediation, then resumed interrupted
retained reviewer/worker sessions. Unrelated feature development is frozen.
The six repair packets and progression/settings follow-ups are integrated.
Source qualified:755 suites/8,467 tests,329 Node checks, types/full-package lint,
strict OpenSpec207/207,23-route web export and hermetic/security gates PASS.
Schema14 fixes completion-day attribution; schema15 indexes chronological rewards.
Independent follow-ups accept mixed-key/nested-settings/civil-date/normal-write
bounds, hydration recovery and evidence/retry corrections within named scopes.
All five opt-in probes ran; measured per-evaluation cache reduces repeated work.
Native remains BLOCKED: guest unresponsive; local Gradle timed out before tasks.
All six integrated worktrees/junctions are removed. Published `f0ae74b0` passed
Android/iOS build lanes and push integrity, but App CI and scheduled coverage
exposed preference-test timer coordination. The two test-only corrections retain
Router's clock and explicitly await the writer queue; independent review accepts
them, cold Node22 tests7/7 pass, and full Node22 coverage755/8,467 passes at15s.
No assertion/timeout/dependency/product behavior changed. Exact ending-SHA hosted
results must be observed after push; no campaign/release or native-runtime
completion is claimed. Live register:
`docs/audits/2026-11-16-repository-audit.md`. No new top-level campaign or
historical certification relabeling; Campaign080 remains ACTIVE.

**Dependency gate (2026-11-09, historical):** the owner delegated the decision. All four
advisories are waived with evidence; see `.agent/DEPENDENCY_AUDIT.md`.

**2026-11-08:** owner-directed macOS/iOS readiness work merged to `main` as
PR #1 (`7b13b7e4`, 2026-11-09) after Codex review. It changes application
source, so the Android native evidence below (gathered before it) describes an
older build. See `.agent/STATE.md`.

**Current checkpoint (2026-10-24):** Independent executable **ACCEPT** at
`481bf8aa` for the seven repaired engine findings (171/171 checks; no new P1/P2
within that scope). See `independent-round3-closeout.md`. No native catalog or
release acceptance is inferred. Full source713 suites/8034 tests, typecheck/lint
PASS after a further retained-route data-count/preview-consent correction;
rebuilt-native proof pending. Installed internal APK34bbf3de…ed81/source22ae2f7c
has native session-token parity and light/dark48dp Switch after-proof. Controlled
performance/PSS follow-up recorded, with poor emulator jank retained. ARM64
local build/clean clone blocked by Ninja/disk; safe hosted ABI dispatch prepared.
Fresh strict catalog, closing evidence review and final-SHA CI remain OPEN.

**Production-convergence wave (2026-10-23, superseded checkpoint):** Product Import/Replace/
Merge action gap closed by actual native actions, row-level reconciliation,
invalid rejection and restart; wipe reached zero sessions/balance and real
product recovery restored all49 sessions/815XP/158coins. Failed wipe-message
assertion is preserved. Native responsive matrix42/42 captured with actual theme
witness; confirmed sensory switch target correction requires rebuilt-native
proof. Independent EXECUTABLE round3 review at ef1c5245 returned REJECT with
seven reproduced paths/four P1s; three isolated repair lanes active. No campaign
closure, final CI, fresh catalog or release-candidate PASS is claimed. Current
evidence: `import-convergence.md`, `responsive-convergence.md` under080 docs.
**Starting SHA:** `f8ae95dd`
**Ending SHA:** _(pending final integration; engine reviewed at `481bf8aa`)_
**Change:** `openspec/changes/080-native-product-quality`

**Progress (2026-10-21 checkpoint — SUPERSEDED, retained as history):**
MATERIALLY ADVANCED, NOT COMPLETE. The flagship workstream (fresh native runtime
coverage of all 42 games) was delivered via a new deterministic sweep harness.
NOTE: that checkpoint's coverage figures and the ledgers behind them FAIL
independent artifact verification (see the 2026-10-22 block below — the sweep's
fixed artifact root overwrote earlier evidence). They are historical observations,
not certification. Core critical journeys verified (Pause/Resume/Quit, correct/incorrect
scoring, offline airplane mode). Performance evidence gathered with emulator
overhead separated (no false optimization claimed). Governance SHA
reconciliation + administrator-bypass review + security re-check done. Full
local gates GREEN (typecheck/lint/jest 711/8018/10 repo gates/OpenSpec 207/207).
Application source unchanged. Remaining achievable work (Workout V3 native,
backup/restore round-trip, a11y profiles/TalkBack, deeper L3) is why the
campaign remains ACTIVE for continuation — see
`docs/certification/080-native-product-quality/handoff.md`.

**Progress (2026-10-23, FINAL-ENGINEERING continuation):** WORKOUT V3 **FULLY
VERIFIED NATIVELY** (4/4 legs real play to results, interrupt→terminate→resume→
finish, reward reconciliation from the authoritative DB: +40 XP / +8 coins,
idempotent ledger rows, zero duplicates, UI≡DB, persistence stable, abandoned-
workout scenario with zero phantom rewards). SECOND INDEPENDENT ADVERSARIAL
REVIEW **EXECUTED** (Codex, disposable checkout): verdict **REJECT** with 12
dispositioned findings + 8 new ones; both open P1s (failed-command causality;
certification without artifact attestation) **REPAIRED with regression tests
(136/136 QA green)** but NOT yet independently RE-REVIEWED. Data-management
(Phase D): export/wipe/recovery/failure-fixture behavior VERIFIED; the product's
import ACTION remains AUTOMATION-LIMITED (preview verified; action never
observed to execute under automation after harness-side root causes were fixed;
not claimed either way). Residual-L0 sweep, a11y matrix, performance
qualification, review packet 2 and the final certification sweep remain.
Campaign 080 stays ACTIVE — the closure policy forbids closing while the
repaired P1s lack independent re-review.

**Progress (2026-10-22, latest checkpoint `77972354`):** BOTH newly identified
artifact-verifier defects are FIXED and tested (F-080-NEW-001 fail-open exit;
F-080-NEW-002 mixed-build single-build pass), with the verdict/exit contract
unified into one pure module and 40 real process-exit CLI tests. The
guided-tutorial solver system is delivered (12 deterministic families, 3 honest
solve tiers) and unlocked a materially larger certified footprint. A CRITICAL
evidence-integrity defect was found by the campaign's own verifier: the sweep's
fixed artifact root overwrote earlier evidence (482 of 1100 paths carried
conflicting digests), so every pre-fix ledger is retained but FAILS independent
verification and its numbers are NOT cited. Under per-run artifact isolation the
authoritative verified ledger is `native-coverage-ledger-v8.json` —
**verdict=PASS, 1119 artifacts, zero tolerance counters, single build** — giving
**7 L3 / 13 L2 / 8 L1 / 14 L0** (previous certified baseline 4/6/8/24). Residual
L0 are stimulus-observation-rate limits, recorded honestly as automation gaps,
not app defects. Remaining: Workout V3 native lifecycle, native backup/restore
round-trip, accessibility profile matrix, and the SECOND INDEPENDENT ADVERSARIAL
REVIEW — which is BLOCKED_EXTERNAL: all three reviewer routes failed for
environmental reasons (Claude OAuth expired; Codex sandbox read-only; built-in
reviewer quota exhausted until 2026-10-27). No self-review is substituted and
labelled independent.

Owner-authorized (2026-10-21) bounded successor to Campaign 079 (CONDITIONAL
GO). Objective: eliminate the achievable product-quality, native-validation,
performance, accessibility, and release-certification gaps left by Campaign
079. The mandate spans nine workstreams: (A) native gameplay coverage toward
all 42 games, (B) critical end-to-end journeys (correct/incorrect scoring,
Pause/Resume/Quit, Workout V3, results/progression, offline), (C) evidence-based
performance optimization, (D) visual/UX/gameplay corrections, (E) accessibility
and responsive convergence, (F) data integrity/persistence/offline/recovery,
(G) iOS and physical-device qualification gap reduction, (H) release governance
and certification-evidence correction (final-SHA reconciliation, administrator-
bypass review), and (I) independent regression testing and final integration.

Success is defined by real behavior, not documentation. Unqualified GO is not
claimed unless all mandatory release criteria, including external ones, are
genuinely satisfied. The campaign closes as `VALIDATED_WITH_LIMITATIONS` (or the
repository's established equivalent) only when actionable in-scope P0/P1/P2
defects are resolved or genuinely blocked, the game catalog has a fresh explicit
native coverage matrix, native testing is expanded as far as the environment
allows, reachable critical journeys are exercised or have reproduced blockers,
confirmed performance bottlenecks are corrected with comparison evidence,
visual/accessibility checks are executed, persistence/offline testing is
expanded, platform status is honest, CI is green at the final integrated SHA,
and an independent reviewer has evaluated the closing evidence.

Deliverables under `docs/certification/080-native-product-quality/`. Progress is
recorded in `.agent/STATE.md` and the 080 OpenSpec tasks as workstreams close.

## Historical note — Campaign079 (closed, status VALIDATED)

Campaign079 stabilization/acceptance/certification is terminally VALIDATED with
verdict **CAMPAIGN_079_CONDITIONAL_GO_PENDING_OWNER_ACCEPTANCE** (started
`64c1df4d`, closed `9c4dd138`; authoritative reports under
`docs/certification/079-release-certification/`). Its engineering foundation is
the stable baseline this campaign builds on. It is not reopened.

## Historical note — Campaign078 (closed, status VALIDATED)

Campaign078 game-cover visual identities remains terminally VALIDATED with
verdict CAMPAIGN_078_EMULATOR_REVIEW_READY_WITH_LIMITATIONS; its frozen
production source 359a80be and full evidence under
`openspec/changes/078-game-cover-visual-identities/evidence/` are immutable
history and were not reopened by Campaign079/080. Earlier bounded repairs
recorded in .agent/STATE.md (2026-10-19 explore-findings convergence,
ui-scaling repair, tutorial/Start repair; 2026-10-21 fresh-machine setup +
red-gate repair) are likewise historical.
