# Repository audit follow-up — 2026-12-02 to 2026-12-04

Baseline: clean `main` and `origin/main` at `acd0ac23`. This work continues the
owner-authorized [November audit](2026-11-16-repository-audit.md), without changing
the 42-game catalog or starting a new campaign. All four hosted push workflows
passed at the baseline; those runs do not certify this patch.

## Defects reproduced and repaired

| Surface | Failure and correction | Evidence |
| --- | --- | --- |
| Replace import, preview, wipe | Dropping append-only guards outside the write transaction left a crash/concurrency window. Drop and restore only the three DELETE guards inside the SQLite transaction; INSERT and UPDATE guards stay in force. A recreation failure rolls back both rows and DDL. | `atomic-trigger-boundary.test.ts`: four red-before tests, including successful dry run, wipe and failure during restoration of a guard. |
| Saved backups | Interleaved writes and inventory cleanup could remove a live writer's temp. Opening inventory could also delete a distinct, valid backup saved by an older writer under a rotation-shaped filename. Serialize all saved-file operations, keep rotation copies in the separate `backups-rotation-v1` directory, preserve ambiguous legacy files, and allow those files to enter the normal import-preview flow. A read error is not permission to overwrite a live file. | `file-transport.test.ts`, `replacement-{integrity,crash-safety}.test.ts`, `data-management.test.tsx`: concurrent and faulted operations, owned restart recovery, distinct legacy bytes, load without consuming or applying, and unreadable-live control. |
| Picker and share | Picker metadata can understate the copied file size. Sharing a saved name before read/list could miss a valid recovery copy. Check both size hints before JS materializes the text; run recovery before sharing. | Real transport callers against Expo module doubles; native provider copy/permission behavior not exercised. |
| Workout backup round trip | Clock rollback could produce an inverted workout timestamp that made an app-generated export unimportable; export sorted by wall time and could switch the settled session after Merge → Replace. Keep workout revision clocks monotonic, repair legacy inversions without changing session instants, and preserve SQLite insertion order in the session array. | `workout-roundtrip-audit.test.ts`: three red-before tests using real SQLite, including two independent completions of one leg. Engine provenance is now 4; schema and envelope format are unchanged. Older backups remain readable, but cannot recover order already lost when written. |
| Workout history and Progress | Completed workouts containing only retired games could disappear on reconciliation. Invalid day keys contaminated consecutive-day counts. A same-session focus after a backward clock step or local midnight could reuse stale data. Preserve terminal history and instance totals; count only valid civil dates in runs; make both focus gates clock/day-aware. | Reconcile/repair CAS, workout analytics, and both focus throttle suites. |
| Progression | A matching profile fingerprint hid missing rows in a nonempty restored quest/achievement catalog. Reward XP could earn another quest without exposing it on the same Rewards screen. Check all canonical definition IDs, invalidate the focus snapshot after committed XP awards or restores, and do not let an older in-flight result recache after invalidation. | Real SQLite partial-catalog repair, queued-snapshot controls, and a rendered First Steps claim that makes XP Legend claimable without refocus or waiting out the throttle. |
| Color Match Adaptive | Replanning after a shown stimulus could change that stimulus and break the three-incongruent maximum across plan boundaries. Keep shown cues and carry the trailing streak into the new plan. | Two red-before regressions, with the streak test covering 128 seeds. Game version `1.1.2`, generator `1.1.0`, scoring unchanged at `1.2.0`. |
| Browser preview startup | A synchronous Expo SQLite cold open timed out, then a warm retry rejected the OPFS engine's journal mode. Open asynchronously in the browser and verify its own durable rollback journal; retain native WAL. | [ADR 0007](../adr/0007-expo-web-sqlite-journal.md); Chromium Home, normal workout skip and full reload preserving that skip, the 42-title Games inventory, Color Match detail, and favorite persistence across reload. This is not Android/iOS runtime or public web acceptance. |
| Tooling | An interrupted audit subprocess could look green; a native backup QA check accepted checksum shape instead of checking the digest. Fail closed on process errors and verify the actual canonical SHA-256 digest. | Dependency gate self-test (52 cases) and the QA script tests with Unicode, numeric-key and stale digest controls. No native journey inferred. |

## Performance and security

`countLocalData` combines counts/profile existence into one SQLite query:
13 reads → 1, or 15 → 3 with page counts. In 1,200 paired checks against the
same in-memory Node/SQLite fixture with 20,000 sessions, every result matched.
With page metrics the median was **0.108 → 0.047 ms** and p95
**0.179 → 0.102 ms**. No device/bridge latency or frame-rate extrapolation.
The five opt-in host performance probes also passed, including 20k-session
backup data/checksum parity; that is not an on-device export/restore benchmark.

Within Expo SDK 57, the dependency update cleared five new unallowlisted
moderate+ advisories and allowed six stale waivers to be removed. The fresh
reviewed dependency gate passed with two existing decoder advisories still
accepted, no new waiver. Raw npm audit still exits 1. See
[dependency triage](../../.agent/DEPENDENCY_AUDIT.md).

## Verification limits

- One independent read-only data/progression reviewer returned four findings.
  The parent reproduced them and ran the regressions; the reviewer did not
  execute tests. The initial six-lane review dispatch hit the provider quota
  before returning findings. There is no all-subsystem independent sign-off.
- Disposable AVD `braintraining-audit-atd` logged a boot completion and was
  listed by ADB, but shell, exec-out, logcat and console did not respond.
  ARTEMIS doctor blocked on `android_adb`. No APK was installed; no owner
  device, profile or data was modified. Native gameplay, native backup round
  trips and physical-device performance remain **NOT VALIDATED**. Hosted
  native workflows are build smoke only.
- Backup staging and recovery model logical ordering, not fsync/power loss.
  An abnormal filesystem substituting a *different checksum-valid backup*
  can still fool a subsequent sweep even after the first readback rejects it.
  There is no evidence of that occurring natively. Covering it would require
  durable expected-content metadata, not just another checksum validation.
- Browser testing used a disposable local origin with isolation headers and
  one Chromium tab. Cross-browser, multi-tab, native document picker/share,
  and public web request budgeting are not qualified.

See [validation](../../.agent/VALIDATION.md) for the final gate record. Raw logs,
benchmark, and browser snapshots are outside Git in the
`20261202-pi-repository-audit` session evidence directory.
