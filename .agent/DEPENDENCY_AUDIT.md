# Dependency Audit Triage

## Current production audit — 2026-12-07: FAIL / unwaived Glob advisory

The fresh reviewed gate at `b562214e` exits 1 on `glob`
[GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g), moderate,
via `@jest/core`. The installed `--omit=dev` graph includes `glob@7.2.3` on
Jest paths through Expo Router, despite the separate patched `glob@14.0.7`.
The graph alone does not establish mobile-bundle reachability. Publication on
December 4 followed the exact-SHA green hosted check. No dependency or waiver
changed here; classifier self-test 52/52. See [PR-02 and WP-01](../docs/audits/production-readiness/FINDINGS.md).
The two existing decoder acceptances remain separate and time-limited.

## Previous production audit — 2026-12-04

The SDK 57 lockfile refresh adopts Expo `57.0.34` (`@expo/cli` `57.0.35`),
Metro `0.84.5`, and a narrowly scoped `@expo/fingerprint@0.20` override for
`minimatch@11.0.10`. React and React Native are unchanged. The clean candidate
install and local alignment check passed. No forced audit fix or new waiver.

The five newly unallowlisted moderate+ advisories at the start of the audit no
longer appear: `cross-spawn` GHSA-ghv9-86vm-4v8m, `ws` GHSA-37g9-w4hg-h9qr,
`terser` GHSA-6jpm-p5cq-9q44, `glob` GHSA-qxr8-q827-836c, and `minimatch`
GHSA-c859-jr93-m5j4. Six obsolete build-tool waivers were removed: two for
`image-size`, and one each for `uuid`, `zod`, `glob`, and `minimatch`. These
absences were checked against fresh registry output; they are not re-acceptances.

The gate counts **2 unique accepted runtime advisories**, both through Expo
Router → `query-string@7` → `decode-uri-component`: GHSA-vcc3-ghjq-m6fr and
GHSA-qr28-fpjm-wq7f. Raw npm exit 1 is expected; the reviewed gate is separate.
Both existing acceptances expire 2027-03-31. Native link budgets are defense in
depth, not a decoder fix. Public web hosting is outside this qualification and
should not proceed without a compatible decoder fix and an edge URL budget.
The dated entries below are historical.

## Owner-delegated disposition — 2026-11-09: PASS with 4 new waivers

Waived 2026-11-09 under the owner's delegation. `zod`, `glob` and `minimatch` are
build-tool only: none of their modules appear in the shipped iOS bundle.
`decode-uri-component` `GHSA-qr28-fpjm-wq7f` ships through `query-string@7` and
is accepted runtime debt until 2027-03-31. Exit: the next Expo SDK upgrade.

Evidence: `npx expo export --platform ios --source-maps` listed 2,333 sources,
with 0 modules from zod, glob or minimatch and 1 from decode-uri-component.

## Maintenance remediation — 2026-11-08: FAIL / 4 unwaived, forge cleared

In-range lockfile update only: `node-forge` 1.4.0 → 1.4.3. Parent ranges are
`@expo/cli@57.0.26` and `@expo/code-signing-certificates@0.0.6` both
`node-forge ^1.3.3`, so no override and no Expo major was required. Registry
integrity matches `node-forge@1.4.3`. Fresh `npm audit --omit=dev` no longer
lists `node-forge`, including the previously allowlisted
`GHSA-86w9-cpqp-85rv` and the eight forge GHSAs that were failing the gate
on 2026-11-02 (`GHSA-6wvx-3r32-xmcg`, `GHSA-525v-9gp9-w22h`,
`GHSA-7wch-p9px-956x`, `GHSA-5cwg-6vw7-rj6p`, `GHSA-jc66-7q78-782g`,
`GHSA-8hrf-8g6f-7xwp`, `GHSA-hqq3-7jhf-c5jx`, `GHSA-5x38-2vff-x55p`).

The same audit no longer reports `braces / GHSA-vfj7-8cjw-p6xm` or
`sprintf-js / GHSA-hp3w-g68c-fv3c`. Those packages were not upgraded. Their
stale allowlist entries were removed so a later reappearance fails closed.
Historical rationales below are retained and are not current acceptances.

`node scripts/validate-dependency-audit.mjs` still exits 1. No new waiver:

| Package | GHSA | Severity | Why not remediated here |
| --- | --- | --- | --- |
| zod | GHSA-mrhx-c7xc-m3w5 | high | Fix is 4.6.6; `@expo/cli@57` requires Zod 3. Owner waiver still required. |
| decode-uri-component | GHSA-qr28-fpjm-wq7f | high | Fix is 0.5.1 (ESM-only). `query-string@7` pins `^0.2.2` and expo-router loads it from CommonJS. The older `GHSA-vcc3-ghjq-m6fr` entry does not cover this id. |
| glob | GHSA-3g3m-2fjr-6pw4 | moderate | Installed 13.0.6; Expo/Metro pin `^13`; patched line is `>=14.0.2`. |
| minimatch | GHSA-g3hv-75wg-m249 | moderate | Installed 10.2.6; `glob@13` pins `^10.2.2`; patched line is `>=11.0.1`. |

Accepted register is now 4 entries (2 image-size, uuid, and the expiring
decode-uri-component `GHSA-vcc3-ghjq-m6fr`). This is not a green gate.

## Historical Campaign080 gate — 2026-10-24: FAIL / OWNER DECISION REQUIRED

Fresh `node scripts/validate-dependency-audit.mjs` exits1 for an **unallowlisted
High: zod / GHSA-mrhx-c7xc-m3w5** via ExpoCLI. The earlier7-advisory accepted
baseline below is historical, not the current green result. No waiver, package
major override or assertion relaxation has been applied.

Independent GPT-6 Luna/max review accepts only its narrow build-dev-toolchain
classification, contingent on an explicit per-GHSA owner waiver; full report:
`docs/certification/080-native-product-quality/zod-advisory-disposition.md`.
Installed3.25.76 and newest compatible CLI57.0.32 require Zod3; no patched3.x
release was found. Fixed4.6.6 lies outside the CLI contract. Inspected Android
source map/web export show no Zod parser; this is bounded bundle evidence,
not a harmlessness guarantee or final artifact reconciliation. Hostile local
plugin metadata/output can cause developer/CI Node memory exhaustion, including
registered development/MCP extension routes under their stated preconditions.

Owner decision: approve one explicit toolchain-only per-GHSA waiver with
rationale/review/exit fields, or keep the gate failing until a compatible fix
is adopted. Reassess on any runtime Zod/untrusted-input introduction. The
blocked checkpoint preserves the failing gate rather than claiming green CI.


**Date:** 2026-10-07 (Campaign 076 repository-integrity remediation; the
2026-09-19 Campaign 054 refresh below remains the count/severity baseline and
supersedes the 2026-08-31 Campaign 020 refresh, the 2026-08-24 Campaign 013
audit, and the 2026-08-18 006R audit)
**Scope:** `apps/mobile` (`npm audit`, auditReportVersion 2; the
`--omit=dev` production view produces the identical report — no dev-only
dependency adds findings)
**Context:** 42-game catalog, Expo SDK 57 / React Native 0.86.3 toolchain,
offline-first product
**Result:** **19 vulnerabilities (15 moderate, 4 high)** — reduced from 20
(15 moderate, 5 high) by the Campaign 054 in-range `js-yaml` remediation.

**Security refresh (2026-10-21, stabilization program 079).** The current
authoritative count is **7 unique GHSA advisories — all accepted with
per-advisory reachability rationale (6 build/dev-toolchain, 1 runtime-accepted
debt: `decode-uri-component`)**. Three genuine remediations landed in this
refresh and are NOT waivers:

1. **brace-expansion GHSA-q2hr-2g5m-vwhr / GHSA-qhr7-859c-m2p7 /
   GHSA-6j4f-fj2g-mc7p (3 GHSAs, 6 npm advisory ids) — remediated in-lockfile.**
   Fixed lines 1.1.21 / 5.0.12 are inside the parents' semver ranges
   (`minimatch@3.1.5` → `brace-expansion ^1.1.7`; `minimatch@10.2.6` →
   `brace-expansion ^5.0.8`), so a plain `npm update brace-expansion` moved the
   tree 1.1.18→1.1.21 and 5.0.9→5.0.12 (lockfile-only diff: 10 version lines).
   The three allowlist entries were removed, not re-waived. Re-audit:
   13 → 7 unique npm advisory ids; `node scripts/validate-dependency-audit.mjs`
   → PASS, 7 accepted, 0 unallowlisted; self-test 41/41.
2. The remaining 7 advisories were each re-verified on 2026-10-21 against the
   live registry before re-acceptance: `braces` latest is still 3.0.3
   (vulnerable range `<=3.0.3`, no fix published); `node-forge` latest is still
   1.4.0 (no fix published); `sprintf-js` latest is still 1.1.3 (advisory range
   `<=1.1.3`, no fix published); `image-size` fixes only in 2.0.3+ while `metro`
   pins `^1.0.2` (out of range); `uuid` fixes at 11.1.1 while `xcode` pins
   `^7` (out of range); `decode-uri-component` fixes at 0.5.0 (ESM-only) while
   `expo-router@57.0.28` (latest SDK 57 line, checked 2026-10-21) still pins
   `query-string ^7.1.3` → `decode-uri-component ^0.2.2` — the Campaign 053
   analysis holds and the entry keeps its expiry (2027-03-31) and tracking.
3. Every remaining acceptance now additionally carries `owner`, `reviewBy`,
   `exitCondition`, and `remediationDependency` fields per the F4 register
   contract (previously rationale + tracking only).

**Counting-model refresh (2026-10-19, superseded in count only).** The headline above is the 2026-09-19
baseline and is stale as a *number to compare against npm* (explore finding
F-8): npm's summary counts dependency-PATH entries, so it inflates over time
as new advisory ids are published for the same advisories. The
then-authoritative count (2026-10-19; superseded by the 2026-10-21 refresh
above) was **10 unique GHSA advisories — all accepted with
per-advisory reachability rationale (9 build/dev-toolchain, 1 runtime-accepted
debt: `decode-uri-component`)**. The 2026-10-19 `npm audit --omit=dev` view
reports 66 package entries (49 high, 17 moderate) which map to 13 npm advisory
ids and exactly the 10 unique GHSAs allowlisted at that time in
`scripts/certification/dependency-audit-allowlist.json`. Gate result was
unchanged and correct at that date: `node scripts/validate-dependency-audit.mjs` → PASS,
10 accepted, 0 unallowlisted moderate+ production findings. When comparing this
doc to npm output, always reduce npm's numbers to unique GHSAs first.

## Campaign 076 — Repository Integrity red-gate remediation (2026-10-07)

GitHub Actions `Repository Integrity` was red on `main` with four
unallowlisted production advisories. Dispositions:

1. **shell-quote GHSA-pqg4-j6r4-53mv (CRITICAL) — remediated, not
   allowlisted.** Chain: react-native@0.86.3 → react-devtools-core@6.1.5 →
   shell-quote@1.10.0 (advisory range `>=1.8.4 <1.11.0`). The parent spec
   (`^1.6.1`) accepts the fixed line, so a plain lockfile update to
   **shell-quote@1.12.0** (`npm update shell-quote`) removed the advisory
   without an override or 1st-party change. Zero first-party imports of
   shell-quote in `apps/mobile/src`; the runtime-bundle non-exclusion is
   additionally checked in the Campaign 076 final-gate pass on a fresh
   `expo export --platform web` artifact. Re-running the audit confirms the
   finding is gone.
2. **source-map-js GHSA-68fv-2mgg-jv7q (HIGH) — remediated, not
   allowlisted.** Chain: expo@57.0.24 → `@expo/metro-config` → postcss@8.5.28 →
   source-map-js@1.2.1 (advisory range `<1.2.2`). Parent spec `^1.2.1`
   accepts the fix; lockfile update to **source-map-js@1.2.2**
   (`npm update source-map-js`) removed the advisory. Zero first-party
   imports.
3. **braces GHSA-vfj7-8cjw-p6xm (HIGH) — accepted, build-dev-toolchain.**
   Advisory range `<=3.0.3` equals the latest published braces release — no
   fixed version exists and the only npm-offered fix is a jest@30
   semver-major upgrade. Reproduced reachability (`npm ls braces --omit=dev`):
   expo@57.0.24 → `@expo/cli` → `@expo/metro-file-map` →
   micromatch@4.0.8 → braces@3.0.3 (build-machine Metro pattern expansion)
   plus the Jest 29 test harness (`@jest/core` → micromatch). Zero
   first-party imports of braces/micromatch; never bundled/shipped.
   Exit: upstream braces fix or the next Expo/Metro upgrade.
4. **sprintf-js GHSA-hp3w-g68c-fv3c (MODERATE) — accepted,
   build-dev-toolchain.** Advisory range `<=1.1.3` again equals the latest
   release. Reproduced reachability (`npm ls sprintf-js --omit=dev`):
   react-native@0.86.3 → `@react-native/jest-preset` → babel-jest →
   babel-plugin-istanbul → `@istanbuljs/load-nyc-config` → js-yaml@3.15.2 →
   argparse@1.0.10 → sprintf-js@1.0.3 — coverage-config loading in the test
   toolchain only (istanbul is exercised only when Jest coverage is enabled
   on the developer/CI machine). Zero first-party imports.
   Exit: upstream release or the next Expo/Jest toolchain upgrade.

Machine-readable dispositions added to
`scripts/certification/dependency-audit-allowlist.json` (10 entries,
`reviewedAt: 2026-10-07`). Gate result: **PASS — 10 accepted, 0
unallowlisted moderate+ findings; self-test 41/41.** The CRITICAL finding
was genuinely fixed in-lockfile, not suppressed.

## Campaign 054 remediation applied

`js-yaml` GHSA-2883-xcg3-v3hh (high, "maxTotalMergeKeys does not limit CPU use
for empty merge sources") had a safe in-range patch fix available
(`3.15.2` / `4.3.2`). Applied with `npm update js-yaml` (lockfile diff: 6
lines, two entries). The `js-yaml` waiver was removed from
`scripts/certification/dependency-audit-allowlist.json`. See
`docs/redesign/evidence/campaign054/DEPENDENCY_SECURITY_CLOSURE.md`.

## Current classification

| Root cause | Findings | Direct? | Production/runtime reachable? |
| --- | --- | --- | --- |
| `image-size` (GHSA-w3rx-r6r6-pgpr ICNS loop, GHSA-5p2g-fcmc-qvqq JXL/HEIF loops) → `metro` → `metro-config`, `metro-transform-worker` | 2 high (effect chain: 4 rows) | No | **No** — Metro parses images on the build/dev machine only; fixed releases are `>=2.0.3` (major) while `metro@0.84.4` pins `^1.0.2` |
| `uuid@<11.1.1` (GHSA-w5hq-g745-h8pq v3/v5/v6 buffer bounds) → `xcode` → `@expo/config-plugins` → Expo CLI/prebuild/config toolchain | 1 moderate (effect chain: 12 rows) | No | **No** — Expo CLI/prebuild/config toolchain only; vulnerable call pattern not exercised |
| `decode-uri-component@<=0.4.2` (GHSA-vcc3-ghjq-m6fr ReDoS) → `expo-router@57 → query-string@7.1.3` | 1 moderate (effect chain: 3 rows) | No (transitive) | **Yes (runtime)** — crafted deep-link query string can hang the JS thread; no compatible fix exists in the SDK 57 envelope |
| `brace-expansion` (GHSA-q2hr-2g5m-vwhr quadratic expansion; GHSA-qhr7-859c-m2p7 + GHSA-6j4f-fj2g-mc7p uncontrolled recursion / stack exhaustion) → `jest → glob@7.2.3 → minimatch@3.1.5` and `@expo/fingerprint → minimatch@10.2.6` | 1 moderate + 2 high (added after the 2026-09-19 review; `reviewedAt` moved to 2026-09-30) | No | **No** — test-harness and Expo CLI glob expansion only; verified 2026-09-30 with `npm ls brace-expansion --omit=dev` (see below) |

### Campaign 069 — `brace-expansion` toolchain review (2026-09-30)

Three `brace-expansion` advisories appeared after the previous review
(`reviewedAt: 2026-09-13`). They were unallowlisted, so
`node scripts/validate-dependency-audit.mjs` exited 1 while the durable state
recorded the gate as clean.

**Reachability evidence (reproduced 2026-09-30).** Every production-tree path
to `brace-expansion` runs through build/test tooling:

```
expo-router@57.0.22 → @testing-library/react-native@14.0.1 → jest@29.7.0
  → @jest/core@29.7.0 → glob@7.2.3 → minimatch@3.1.5 → brace-expansion@1.1.18
  (also @jest/reporters, jest-config, jest-runtime)
expo@57.0.24 → @expo/fingerprint@0.20.13 → minimatch@10.2.6 → brace-expansion@5.0.9
react-native@0.86.3 → @react-native/jest-preset → babel-jest → babel-plugin-istanbul
  → test-exclude@6.0.0 → minimatch@3.1.5 → brace-expansion@1.1.18
```

No first-party source under `apps/mobile/src` imports `glob`, `minimatch`, or
`brace-expansion`; the vulnerable brace parser is not reachable from the app
bundle and never ships on a device.

**Classification:** `build-dev-toolchain` for all three, consistent with the
existing `image-size` and `uuid` dispositions. Per-advisory scoping was
re-verified end-to-end on 2026-09-30: removing a single advisory id from the
allowlist turns the real gate red (exit 1), and an injected non-reported
advisory id on the same package does not launder the reported ones.

**Exit condition that retires all three entries:** a toolchain upgrade that
drops `glob@7` / `minimatch@3` from the Jest 29 tree and removes
`brace-expansion@1.1.18` from the fingerprint path — concretely, a Jest major
upgrade (or dropping `@testing-library/react-native` from the production
`--omit=dev` tree) and/or an `@expo/fingerprint` release that no longer depends
on `minimatch@10`. Until then the vulnerable code is never executed by
first-party code and never shipped. Review again at the next Expo SDK upgrade.

Bucket summary per campaign rubric:

1. **Production/runtime reachable:** one accepted, time-bounded
   (`decode-uri-component`).
2. **Build/dev toolchain only:** all other findings.
3. **Unreachable/false-positive context:** the `uuid` advisory requires
   calling `uuid.v3/v5/v6` with an explicit `buf` argument; neither first-party
   code nor the affected toolchain paths exercise that pattern.
4. **Needs planned ecosystem upgrade:** yes — `image-size` and `uuid` resolve
   as a side effect of the next planned Expo SDK/React Native upgrade; the
   `decode-uri-component` entry drops when expo-router advances to a
   query-string major carrying the fix.

## Decision: no blind forced upgrade (unchanged policy)

`image-size` has no in-range fixed release for the installed Metro line;
`uuid >= 11.1.1` and `image-size >= 2.0.3` are semver-major changes that
belong to a planned Expo SDK/RN migration, not to a hardening cleanup. No
`npm audit fix --force` was run.

## Accepted debt (as of 2026-10-07 — superseded by the 2026-10-21 refresh above)

Current dispositions are the 7 entries in
`scripts/certification/dependency-audit-allowlist.json` (`reviewedAt:
2026-10-21`): `node-forge`, `image-size` ×2, `uuid`, `braces`, `sprintf-js`
(build-dev-toolchain) and `decode-uri-component` (runtime-accepted-debt). The
historical detail below records the 2026-10-07 review; its `brace-expansion`
entries were REMEDIATED on 2026-10-21 (see the top of this file), not carried
forward as accepted debt.

The historical machine-readable dispositions as of that review were in
`scripts/certification/dependency-audit-allowlist.json` (then 7 entries,
`reviewedAt: 2026-09-30`, later extended to 10):

- `decode-uri-component` GHSA-vcc3-ghjq-m6fr — `runtime-accepted-debt`,
  expires **2027-03-31**, with the re-evaluation condition tied to the next
  Expo SDK upgrade; the app-owned route envelope is defense in depth only.
  **Renewal owner:** release-engineering orchestrator; renew before
  2027-03-31 or at the next Expo SDK upgrade review, whichever comes first,
  and re-run this re-evaluation before renewing. The same expiry is stated
  in `.agent/KNOWN_ISSUES.md` (reconciled in Campaign 064).
- `image-size` GHSA-w3rx-r6r6-pgpr and GHSA-5p2g-fcmc-qvqq —
  `build-dev-toolchain` (never bundled).
- `uuid` GHSA-w5hq-g745-h8pq — `build-dev-toolchain`.
- `brace-expansion` GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, and
  GHSA-6j4f-fj2g-mc7p — `build-dev-toolchain` (Campaign 069 review above; the
  exit condition that retires them is stated there).

`node scripts/validate-dependency-audit.mjs` reported PASS at that review with these 10
accepted advisories (the original 7 plus the 2026-10-07 braces and
sprintf-js reviews; shell-quote and source-map-js were removed entirely by
the Campaign 076 lockfile updates) and no unallowlisted moderate+
production findings; its self-test passed 41/41. The current result is the
one at the top of this file.

**Note on the 2026-09-19 count above:** 19 vulnerabilities (15 moderate,
4 high) was the pre-069 `npm audit` count. The three `brace-expansion`
advisories were already in the tree when Campaign 054's audit ran; they were
simply unallowlisted, so they are counted in the 19 but were not dispositioned
until 2026-09-30. Re-run `npm audit --json --omit=dev` to refresh the raw
count; the authoritative current status is the gate verdict above, not the
historical count.

## Historical note

The 2026-08-31 refresh recorded 16 vulnerabilities (12 moderate, 4 high) and
the 2026-08-18 audit recorded 23. Counts shifted with lockfile and ecosystem
changes; the then-authoritative numbers were the 2026-09-19 figures above
(since superseded by the 2026-10-21 refresh at the top of this file).
