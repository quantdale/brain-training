# Parking state — game-world implementation on `main` (2026-12-15)

Open issues. Full list in [`docs/PARKED.md`](../docs/PARKED.md) § Known limitations.

- **Codex review incomplete.** `gpt-6.3-astra` round 1 stopped when the OpenAI workspace ran out of credits. No complete Codex review exists for any commit.
- **No source audit after `8b83c087`.** The game-world overhaul, Vercel web deploy, 8 new games and Worlds tile grid were checked in the Expo web build only.
- **Test, lint and typecheck have not been reconciled** with the new UI. Atelier-era Jest suites are expected to be stale. Hosted CI at the parking SHA may be red.
- **Native qualification outstanding.** Android emulator, physical ARM64, iOS Simulator, physical iOS, TalkBack/VoiceOver and frame-rate checks were not run for the new UI.
- **Assets not optimized.** World JPGs are 0.5–0.9 MB each; the web entry bundle is about 4.8 MB.
- **ARTEMIS LLM journeys** are still blocked by the external `401` provider key (untouched).

# Atelier Redesign (`081`–`087`) reconciliation — 2026-12-08 (historical; Atelier no longer canonical)

- **Resolved in `081`–`087` + `fix/087-qualification-remediation` (`91f1d5e3`):** 3D domain emblem/cover visual clash (replaced with flat-2D Atelier emblems -88.5% and 35 unified flat-2D covers); dark answer border contrast & 4-tier WCAG AA surface contrast; unindexed workout provenance `LIMIT 500` & equal-timestamp rating tie-breaking; non-atomic session+workout writes; uncleaned backup picker cache & undisclosed Merge streak-inventory conflict; raw touch-target literals & `<44dp` pencil-grid controls; timer epoch leaks & tutorial interaction gaps; catalog redundancy (`42 → 35` active games with 7 append-only tombstones preserving history); inter-game workout double-tap friction (`Continue →` now launches Legs 2..N directly into gameplay while deferring for first-play tutorials); async race between `handleSkipLeg`, `handleContinueNextLeg`, `handleLegComplete`, and `handleDirectExit` (`91f1d5e3`); Progress 12-week Activity heatmap 5-column stretched layout bug; Profile sensory card visible helper subtitles.
- **Explicitly deferred under owner Maintenance Freeze (2026-12-08):**
  - External ARTEMIS `openai` provider key returned `401 Incorrect API key provided` (`google` key valid) in external `D:\Tools\artemis\.env` (left untouched per rules), blocking automated ARTEMIS LLM journeys until refreshed externally.
  - `braintraining-qa36` still exhibits the 2026-12-04 ADB-shell timeout on this Windows host (workaround: GPU-enabled headless `change7api35` with `-gpu host` quickboot renders full-color screenshots and real `gfxinfo` cleanly).
  - Physical Android/ARM64, physical iOS, local iOS Simulator, TalkBack/VoiceOver, and physical 60/120 FPS hardware smoothness remain **NOT VALIDATED / DEFERRED** locally.

# Production-readiness audit — 2026-12-07

See the [current findings register](../docs/audits/production-readiness/FINDINGS.md)
for new delivery, legacy upgrade, portability, progression, gameplay and proof
gaps. Entries distinguish source reasoning, historical outcomes, and newly
observed results. The related plan does not reopen the prior bounded fixes or
qualify the current build on native devices.

# Repository audit follow-up — 2026-12-04

See the [audit register](../docs/audits/2026-12-04-repository-audit.md) for repaired
findings. Device validation remains blocked: the disposable AVD logged a boot
but did not answer ADB shell, exec-out, or console requests. Requalify native
workout/gameplay, file picker/share, backup round trips, and physical
performance on a responsive dedicated target. Browser Home and reload
persistence do not satisfy a device gate. Browser backup file transport,
cross-browser behavior and multi-tab coordination were not qualified.

Legacy files hidden in the saved-backup folder are no longer automatically
consumed; load them from the hidden-files section for a normal import preview.
Backups written before engine 4 may already have lost the original session
insertion order; the app cannot infer it retroactively.

# Open audit findings (2026-11-08)

Item repeats within a session: resolved for mental rotation, sequence memory,
fast math, equation builder and quick compare. Sequence memory can still repeat
once its 12 two-length sequences are exhausted. Prospective Cue's lone Easy glyph
carries over deliberately; its streams do not repeat.

2026-11-16 reconciliation: timezone rebucketing, negative diverged-ledger merge
and wrong-tap Stroop timing are repaired with regressions; final source755 suites/
8,467 tests PASS, native qualification remains blocked. Follow-up normal-write
total overflow and failed preference hydration replay have fixes and accepting
bounded independent re-review. UTC subsecond attribution is repaired as well.
Published `f0ae74b0` App CI/scheduled coverage found timer/async-act coordination
in two new preference test suites, not a reproduced product recursion defect.
Test-only clock/queue correction passes independent review and full Node22
coverage755/8,467 at unchanged15s; fresh hosted confirmation remains a delivery
gate. Android/iOS hosted build smoke passed; that is not gameplay acceptance. Details:
`docs/audits/2026-11-16-repository-audit.md`.

Still open: Vigilance's documented false-alarm asymmetry is not a proven defect
and was not speculatively rebalanced. The in-game score appears in both header
and count-up strip in19 games. Dark answer borders measure1.64:1; symbols carry
contrast. A conditional backup-recovery limitation remains: a filesystem writing
a DIFFERENT checksum-valid backup can fool a later sweep after the first copy
check rejects it. Ordinary truncation/caught-write/restart controls pass; no
native occurrence is established. Persistent expected-content journaling would
be needed to cover that stronger fault model. Emulator boot/runtime and physical
platform/performance qualification remain unresolved, not source-test PASS.

# iOS CI does not exercise the iOS 27 SDK (2026-11-08)

CI builds with Xcode 26.6 and the iOS 26.5 SDK, so the iOS 27 launch crash
(fixed by ADR-0006) could not appear there. A launch step now catches other
startup crashes, but CI still does not exercise the iOS 27 SDK.

# Dependency gate — accepted runtime advisories

`decode-uri-component` GHSA-vcc3-ghjq-m6fr and GHSA-qr28-fpjm-wq7f still ship
through Expo Router and `query-string@7`. Existing acceptances expire on
2027-03-31. Exit: adopt a compatible patched decoder through the Router stack.
Native raw-link limits are only defense in depth. Do not qualify public web
hosting without the decoder correction and an edge URL budget. The previous
build-tool waivers, including `zod`, were removed after the fresh Expo SDK 57
audit no longer reported them; see [Dependency Audit](DEPENDENCY_AUDIT.md).

# Explore-findings convergence — 2026-10-19 (resolved)

Resolved by the bounded F-1..F-10 wave (docs/audits/openspec-explore-2026-10-19.md
§5): dead Pause on expired-round feedback (5 games, pause stays available
between rounds), "0/1 days ago" copy (now today/yesterday/N days ago), the
clipped Bronze Ring unlock hint (collectible-tile wrap-not-clip), and the
native14 gray Submit backing (root cause: the physical-key lip wrapper leaked
gray wedges past the face corners; now a face-sized shifted lip bar). The
singular-day P3 under Campaign077 and the OrderPath Pause P3 under "Still-open
durable items" are therefore historical. Standing limits below are UNCHANGED:
physical Android/ARM64/iOS runtime, comprehensive screen readers, 60 FPS and
human taste review remain NOT VALIDATED and unclaimed.

# Focused scale/responsive repair — 2026-10-19

Resolved: retained compact840x1400/font2 handoff was misleading as default;
normal1080x2400/420/font1 restored. Confirmed compact2 kicker disappearance and
short normal tutorial bottom alignment fixed in two shared files. Seven native
profiles/current normal leaves/Grid+Transform canaries qualify bounded layout;
no unresolved sizing blocker observed. Physical/screen-reader/fullcrossproduct
limits remain. P3 observed on OrderPath expired-round feedback: Pause taps do
not open pause; Next round→Pause→Quit works. Not changed by this tutorial-only
layout correction; no saved-progress loss. See ui-scaling/REPORT.md.

# Focused tutorial/Start repair — 2026-10-19

Resolved: DeductionTable compact320dp/font2 wrong-answer tutorial clipped Retry
and covered Start. Shared in-flow ownership/no percent cap qualified by actual
fullRetry/completion/Start/activeplay, eight OrderPath native profiles and Grid
nested-scroll completion. No remaining tutorial/Start blocker observed in those
profiles; all42 inherit shared source. Owner18sessions/prior data retained.
The P3 cramped2x category/kicker finding is resolved by the later scale repair.
Brief shell captures qualify navigation/route headings (Home/Profile still
loading in those frames), not their complete data presentation. This does not
reopen unrelated077/078 work. See docs/bugfixes/tutorial-start/REPORT.md.

# Known Issues — Campaign078

No unresolved required cover correction after independent and actual native review. Remaining P3 limits: OddOneOut triangle may suggest play, rule-switch timing/watchlist disappearance need instructions, GridRecall echo small, ReactionTime richer depth. Large/compact/font2 coverage is sampled; physicalAndroid/ARM64/iOS runtime and comprehensive screen readers/human recognizability remain unvalidated.

Memory cost:42 covers569529B packaged/26.25MiB hypothetical RGBA. Matched endpointPSS+25.53MiB/+14.35%, texture cache110.02KB→40.41MB. Main frame counters slightly lower; legacyjank94.32% remains poor. No60FPS/causal improvement/leak-free claim. Larger cold blank reserved slots settle correctly; instant every-frame availability not claimed. NativeA imagebounds repaired/rebuilt in359a80be.

Final exactSHA four-workflow delivery condition is recorded in local FINAL_DELIVERY.json after observation. Owner history15sessions/all14tables exact. Campaign077 repeated-cover debt is resolved by078; other historical findings below retain their dated evidence.

# Known Issues — Campaign077

Application source at 077 qualification: 9e5b2a1b/native15 (dated 077 record;
the current tree is tracked in .agent/STATE.md). Historical per-preview failures remain
immutable in the077 evidence directory and Git history; this file describes
current debt and qualification limits, rather than issuing stale live-task steps.

## Current findings and remaining validation

- No confirmed unresolved Critical/High source defect in current42-game
  reconciliation. Final native profiles/canary/practical assessment/live Home are qualified within named limits; exact ending-CI is checked before canonical integration.
- P3 actual enabled Number Line Submit has gray backing at rounded corners/
  bottom for>=650ms. Painted face/input/Next qualify; cause unproven. Existing
  source setter paths do not establish an omitted-radius bug; no speculative
  collapsable/style patch. BUTTON_NATIVE14 records actual encoded frames.
- P3 current static critique: singular 'trained1daysago' grammar; secondary
  Bronze Ring unlock caption clipped at expanded width; rating freshness vs
  primary-category balance wording can appear inconsistent; repeated covers,
  sparse one-point analytics, thin tutorial seam/competing background Start
  composition. Primary actions remain readable. Final per-image reviews retain
  exact profile/frame bounds and static/below-fold limits.
- Historical slow cold draws/no-focused-window ANRs/framework watchdogs and
  host-confounded jank remain unexplained, not erased by current firstCOLD1797ms.
  Current RUNTIME_FINAL15 measures91/106janky frames/host38-74%,PSS364148/346553KiB/post321603; functional canary works, smoothness remains limited. Physical60fps,
  physical tap latency and leak-free behavior are NOT VALIDATED.
- Optional ARTEMIS Outputter400 occurred after successful UI and can cause
  finalizer CANCELLED. Provider access works; omitted optional outputdescription
  avoids that path on native15 Grid, not an external tool repair. Native15 Grid
  terminalCOMPLETED/checkerOFF; zero-image web recording is not video proof.
- Old Profile blank identity cause remains unknown; essential identity now
  renders immediately and later actual frames show it. Caller refresh guards
  protect unread data; settled PNGs do not validate every asynchronous frame.
- Old Jest worker forced-exit warning remains unexplained; absent from the
  full independent 708/7981 run (later full runs, 711/8018, were also clean).
  npm/Expo/Gradle/CSS/Node warnings retained. Ten accepted production
  advisories remained at 077 qualification; seven accepted after the
  2026-10-21 brace-expansion remediation — see DEPENDENCY_AUDIT; no zero-risk
  claim.

## Repaired or recovered findings — retain the originals

- Grid Demo native14 fails four swipes at320dp/font2; shared nested scrolling
  plus native15 same-profile normal red/green qualifies repair. Transform Match
  normal tutorial is a sibling control. TUTORIAL_SCROLL_RECOVERY15.
- Native13 huge vertical Next/disabled-enabled geometry repaired in shared
  Button and qualified by actual native14 labeled Next/original-center Submit.
  BUTTON_HEIGHT_RECOVERY13/BUTTON_NATIVE14 retain source Yoga and native limits.
- Real guest98% disk saturation/SQLite I/O failure recovered by verified archive,
  six narrowly attributed folder removals and normalRetry; all13 table rows
  exact. RUNTIME_ENV_RECOVERY13. No broad raw-frame loops in future tasks.
- Native14 original install received5,912,007 bytes short; upstream cause unknown.
  Framework watchdog/incomplete boot followed. Full stopped-AVD backup and
  same-AVD -no-snapshot cold process plus complete device-hashed transfer/install
  recovered without wipe/restore. CE98-byte error is INVALID_NOT_BACKUP.
  Native15 subsequent install/devicehash/exact SQLite succeeds. NATIVE_PREVIEW14/15.
- Restores/text-edit consent, confirmation origin/width, scrolled Profile/Progress,
  Home unread/empty states and identified mechanics have qualified repairs;
  see RUNTIME_DATA07/RUNTIME_CONFIRMATION09/SCROLLED_RECOVERY11/DEFECTS.

## Preserved limits and artifacts

- PHYSICAL_ANDROID/ARM64/IOS_RUNTIME NOT VALIDATED. iOS CI is compilation only.
  Debug-signed x86_64 release is not store signing/readiness. Comprehensive
  TalkBack/VoiceOver, all42 native enlarged/interruption states and system-picker
  manual consent are not claimed. Owner taste review remains required.
- Real full-workout history/settings/economy are retained. Contaminated/missed/
  guessed stimuli, seven INCONCLUSIVE assertions, optionalfinalizer400 and first
  restart ANR remain in RUNTIME_WORKOUT12/13; no clean-solve/reliable-startup claim.
- Parent076 blocked verdict/14.3 remains history; no076 screenshot is relabeled077.
- Automatic approval review rejected three removals as **"blocked by policy"**:
  empty `apps/mobile/qa-artifacts/campaign077`, completed cert clone
  `D:/bt077-cert-d164420d`, and content-baseline scratch
  `C:/Users/palac/AppData/Local/Temp/brain-content-before-eed9fcca91b04883ba2f6d7cf34f8b19`.
  They remain retained; no alternate deletion attempted. Other independent
  certification clones and D:/bt077 also remain verification/build evidence,
  separate from Git worktrees. The six successful sampler-folder removals are
  a different operation and must not be reported rejected.

- Final device-local canary recordings contain text distortion including system status bar; attribution unproven. Actual settled PNGs remain clean. Sparse/VFR recordings and FFmpeg metadata/DTS warnings are retained, not a clean-motion or precise-latency claim. RUNTIME_FINAL15.
