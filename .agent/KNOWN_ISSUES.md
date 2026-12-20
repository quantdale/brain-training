# Known Issues

> **PARKED INDEFINITELY (2026-12-15) — owner directive.** Full parking limitations and resumption order live in [`docs/PARKED.md`](../docs/PARKED.md) § Known limitations.

## Open & standing operational items (2026-12-21)

- **Product development parked indefinitely.** No active feature work or deployment; parked product-qualification items (incomplete Codex review, no source audit after `8b83c087`, unoptimized world artwork/web bundle, unvalidated native Android/iOS runtime of the game-world UI) remain deferred per [`docs/PARKED.md`](../docs/PARKED.md).
- **ARTEMIS LLM journeys blocked externally.** External `D:\Tools\artemis\.env` `openai` key returns `401` (untouched per secret-handling rules).
- **Intermittent Windows Node v24.3.0 `@resvg/resvg-js` libuv teardown race.** Running `scripts/artwork/generate-covers.mjs` on Windows under Node v24.3.0 can intermittently hit a native libuv teardown race at process exit after writing/checking assets; use Node 22 per `.nvmrc` or re-run if triggered.

## Resolved in 2026-12-21 engineering stabilization closeout

- **Resolved (2026-12-15/19 blockers):** Added `versions.ts` provenance and cover artwork scenes for all 8 studio games (43/43 covers), fixed CLI contracts, cleared TypeScript errors and 188 ESLint errors / 7 warnings, reconciled all 39 failing Jest suites (stale Atelier tests, 35→43 catalog count pins, Manrope `'500'` `fontWeight` usages), and verified local gates green (hosted CI confirmation pending push).

## Dependency gate — accepted runtime advisories

> Referenced by `scripts/certification/dependency-audit-allowlist.json` (`tracking` field).

- **`decode-uri-component` (`GHSA-vcc3-ghjq-m6fr`, `GHSA-qr28-fpjm-wq7f`):** Ships transitively through Expo Router and `query-string@7`. Accepted runtime debt expires **2027-03-31**. Exit: adopt a compatible patched decoder through the Router stack. Native raw-link limits are defense in depth only; do not qualify public web hosting without the decoder correction and an edge URL budget.
- **`glob` (`GHSA-c6wh-w8c3-cv3g`):** Accepted as `build-dev-toolchain` (`reviewBy` 2027-06-30; absent from Android production bundle; see [`.agent/DEPENDENCY_AUDIT.md`](DEPENDENCY_AUDIT.md)).

## Standing platform & CI limits

- **iOS CI SDK gap:** CI builds with Xcode 26.6 / iOS 26.5 SDK, so iOS 27 SDK-specific behaviors (such as the UIScene launch fix in ADR-0006) are not exercised there.
- **Local AVD quirk:** `braintraining-qa36` exhibited ADB-shell timeouts on this Windows host (workaround used during Atelier qualification: GPU-enabled headless `change7api35` with `-gpu host`).
- **Unvalidated hardware surfaces:** Physical Android/ARM64, physical iOS, TalkBack/VoiceOver, and hardware 60/120 FPS smoothness remain **NOT VALIDATED**.
- **Conditional backup fault model:** A filesystem substituting a *different* checksum-valid backup can evade a later sweep after the first copy check rejects it (ordinary truncation/caught-write/restart controls pass).

## Historical & resolved issues

All superseded and resolved historical findings (Atelier `081`–`087` reconciliation, 2026-12-07/04 and 2026-11-08/16 audits, 2026-10-19 repairs, and Campaign 078/077 known issues) are preserved verbatim in [`.agent/archive/KNOWN_ISSUES-history-2026-12.md`](archive/KNOWN_ISSUES-history-2026-12.md).
