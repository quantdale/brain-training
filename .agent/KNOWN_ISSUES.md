# Known Issues

> **Status: VALIDATED (2027-01-01, post-Campaign 091 — 94 active games + 20 retired tombstones).** Campaign `091-adaptive-ui-refinement` is closed in terminal `VALIDATED` state. Full operational status and resumption procedure live in [`docs/PARKED.md`](../docs/PARKED.md).

## Open & standing operational items (2027-01-01)

- **Proposed Campaign 2 awaits explicit owner approval.** Product IA changes (3-tab IA collapse, Warm Keepsakes / Daily Stamp Archive, coin/XP/cosmetic UI purge, unified 3 AM DB calendar rollover) remain deferred until explicitly activated.
- **Unvalidated hardware & accessibility surfaces:** Native iOS (simulator and physical), physical Android ARM64, TalkBack/VoiceOver, and physical-device audio/haptics/60–120 FPS smoothness remain **NOT VALIDATED** (Campaign 1 verified Expo Web and headless Native Android AVD `change7api35` only).
- **Deferred minor UX/QA polish items (proposed Campaign 2):**
  - Unified 3 AM rollover inside DB-level daily-calendar queries (Compassionate Rhythm UI uses 3 AM; DB queries still use midnight).
  - `flexibility-color-stroop` Guided Practice tutorial does not yet mirror the live-play `● ▲ ■ ◆` CVD symbols.
  - Atlas radar pills are 32 px tall before hit slop. Language ellipsizes at 360 px; Attention and Flexibility also shorten at 320 px. Full accessible names remain available. Radar layout polish is explicitly deferred.
  - Android `uiautomator dump` still observes focused-tab ambient background sparkle animations (`~60fps`) when OS Reduce Motion is OFF.
  - World artwork JPGs (0.5–0.9 MB each) and web bundle size are not yet optimized.
- **ARTEMIS LLM journeys & Codex review blocked externally.** External `D:\Tools\artemis\.env` `openai` key returns `401` (untouched per secret-handling rules); OpenAI workspace credits for headless Codex review remain exhausted.
- **Intermittent Windows Node v24.3.0 `@resvg/resvg-js` libuv teardown race.** Running `scripts/artwork/generate-covers.mjs` on Windows under Node v24.3.0 can intermittently hit a native libuv teardown race at process exit after writing/checking assets; use Node 22 per `.nvmrc` or re-run if triggered.

## Resolved in Campaign 081 (2026-12-21)

- **Resolved (Campaign 1A–1C + closeout):** Unified true-PNG fortress branding & Android `mipmap-*` icons; fixed Web `wa-sqlite.wasm` Emscripten `sqlite3_deserialize` OOB crash, fail-closed IDB restore, sync-throw IDB promise caching (`file-transport.ts` & `expo.web.ts`), and Web Blob backup transport; fixed global Brio WCAG AA ≥ 4.5:1 contrast, Home above-fold CTA, OS Reduce Motion, silent-switch audio, 1-tap Worlds preview, and Favorites filter; fixed 6 game viewport/contrast/SVG defects; added real adaptive staircases & live `challengeRating` persistence across Studio games, Rating v2 ceiling/inactivity fixes, free V4 Workout Shuffle, real Mastery stars, Compassionate Rhythm, and Day-1 Golden Trio; pruned catalog `43 → 30` (3 merges + 10 retirements preserved via 20 tombstones, 13 orphaned cover PNGs deleted); closed P0 Speed/Memory/Blitz exploits, Stroop CVD, Card Sort, and dead Math generators; expanded verbal banks + persistent seen-items LRU hydration; added colocated Jest suites for all 8 Studio games; restored `apps/mobile/src/brio/**` ownership protection and reconciled QA contracts, docs, and Jest floors.

## Dependency gate — accepted runtime advisories

> Referenced by `scripts/certification/dependency-audit-allowlist.json` (`tracking` field).

- **`decode-uri-component` (`GHSA-vcc3-ghjq-m6fr`, `GHSA-qr28-fpjm-wq7f`):** Ships transitively through Expo Router and `query-string@7`. Accepted runtime debt expires **2027-03-31**. Exit: adopt a compatible patched decoder through the Router stack. Native raw-link limits are defense in depth only; do not qualify public web hosting without the decoder correction and an edge URL budget.
- **`glob` (`GHSA-c6wh-w8c3-cv3g`):** Accepted as `build-dev-toolchain` (`reviewBy` 2027-06-30; absent from Android production bundle; see [`.agent/DEPENDENCY_AUDIT.md`](DEPENDENCY_AUDIT.md)).

## Standing platform & CI limits

- **iOS CI SDK gap:** CI builds with Xcode 26.6 / iOS 26.5 SDK, so iOS 27 SDK-specific behaviors (such as the UIScene launch fix in ADR-0006) are not exercised there.
- **Local AVD quirk:** `braintraining-qa36` exhibited ADB-shell timeouts on this Windows host (workaround used during Android qualification: GPU-enabled headless `change7api35` with `-gpu host`).
- **Conditional backup fault model:** A filesystem substituting a *different* checksum-valid backup can evade a later sweep after the first copy check rejects it (ordinary truncation/caught-write/restart controls pass).

## Historical & resolved issues

All superseded and resolved historical findings (2026-12-15/19 stabilization, Atelier `081`–`087` reconciliation, 2026-12-07/04 and 2026-11-08/16 audits, 2026-10-19 repairs, and Campaign 078/077 known issues) are preserved verbatim in [`.agent/archive/KNOWN_ISSUES-history-2026-12.md`](archive/KNOWN_ISSUES-history-2026-12.md).
