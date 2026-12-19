# Brain Training — Comprehensive Forensic Repository Audit

**Review-Only OpenSpec Initiative · Resumed & Expanded Audit · 19 December 2026**
**Audited Code Baseline:** [`cad27da31b7fea66f137c30ab07a5200f45deee5`](https://github.com/quantdale/brain-training/commit/cad27da31b7fea66f137c30ab07a5200f45deee5) (canonical parked `origin/main`)
**Audit Branch:** `audit/parked-forensics-20261219` (resumed from prior checkpoint `b2e9341d`, zero application/implementation modifications)

> **STRICT NON-IMPLEMENTATION BOUNDARY:** This directory is a strictly review-only OpenSpec investigation. The repository remains **parked indefinitely** per [`docs/PARKED.md`](../../../docs/PARKED.md). No application code, tests, schemas, dependencies, CI workflows, assets, active campaigns, or normative OpenSpec deltas were modified.

---

## Audit Verdict Snapshot

**Not release-ready on any target platform (Android, iOS, or public Web); native Android/iOS builds have a Critical systemic layout/anti-peek blocker (`SYS-06`), all four hosted CI lanes are red (`QA-01`), and the game-world expansion (`743c75ae`–`33bbd387`) introduced severe scoring, accessibility, cosmetics, and verification regressions that were invisible in the Expo web preview.**

- **Total Deduplicated Findings (Post-Adversarial Review):** **86** (`1 Critical · 14 High · 46 Medium · 20 Low · 5 Opportunity`)
  - *Retained & re-verified from prior `b2e9341d` checkpoint:* 37 findings (1 escalated Medium→Critical [`SYS-06`], several extended with newly proven downstream impacts).
  - *Newly discovered & adversarially upheld in this resumed audit:* 49 additional findings across all 18 previously unexamined subsystems, full 43-game + Blitz 5-in-1 line-by-line forensics, full Jest JSON taxonomy, ESLint, dependency audit, asset/WCAG probes, and platform/release verification.
  - *Adversarially falsified / downgraded (kept out of inflated severities):* `P2-01` (Today permanent skeleton after wipe — disproved via `useDbData` `loaded` toggle, downgraded to Low fragility), `S4-05` Echo Pulse 32ms timer-thrash overclaim (falsified; 20Hz web `keydown` churn upheld as Medium), `P2-05` (`windowMovement` endpoint formula — intentionally test-pinned, reclassified to `OPP-01`), `F2` dead-file count corrected from 14 to 6 dead + 9 tutorial-only, and `SYS-06` Yoga math sharpened (`WorldBackdrop` collapses to `0px` while `TodayScreen` SVG & `GamesScreen` Realm Portals break definite-height layouts).

---

## Navigation Index (All 16 Logical Deliverables + Per-Realm Game Ledgers)

| # | Deliverable | Document | Core Scope |
|---|---|---|---|
| 1 | **Executive Summary** | [EXECUTIVE_SUMMARY.md](EXECUTIVE_SUMMARY.md) | Overall verdict, top risks, severity breakdown, key conclusions |
| 2 | **Repository Inventory** | [Inventory.md](Inventory.md) | Complete 5,330-file map, 100% subsystem coverage matrix, 43-game catalog index, asset footprint, route closure |
| 3 | **Architecture Audit** | [ARCHITECTURE_AUDIT.md](ARCHITECTURE_AUDIT.md) | System boundaries, 3-era design split, ADR-0008/Reanimated contradiction, navigation contracts, dead/dormant modules |
| 4 | **Correctness & Reliability Audit** | [CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md) | Native `absoluteFillObject` Yoga failures, Blitz post-wipe resurrection, double-tap/multi-touch races, `studio-persist` contract bugs, lifecycle/reentrancy |
| 5 | **Persistence & Data Integrity Audit** | [DB.md](DB.md) | SQLite v1–16, native vs `expo.web.ts` IndexedDB risks, Web backup export failure, 13-table portability audit, streaks/economy/quests/achievements/tombstones |
| 6 | **Security & Privacy Audit** | [SP.md](SP.md) | QA-hook audit across all 43 games, backup security controls, Vercel web hosting gaps, 4 unallowlisted production advisories, secret/offline/CI hygiene |
| 7 | **Performance Audit** | [PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md) | 11.05 MB asset footprint, JPEG-in-PNG duplicate, 17.7 MB web export / 4.57 MB entry bundle, duplicate mount SQLite fetch storms, `ScrollView` 43-tile mount, analytics stack-overflow, workout `O(days)` loop |
| 8 | **Gameplay Audit** | [GAMEPLAY_AUDIT.md](GAMEPLAY_AUDIT.md) | Master 43-game + Blitz 5-in-1 + Shared Game SDK audit, scoring exploits, fake Adaptive modes, 3-tier fragmentation, catalog redundancy |
| 8a | *Attention & Flexibility Ledger* | [GA.md](GA.md) | Per-game forensic records for 6 Attention + 4 Flexibility games |
| 8b | *Language & Logic Ledger* | [GB.md](GB.md) | Per-game forensic records for 5 Language + 6 Logic games |
| 8c | *Math & Memory Ledger* | [GC.md](GC.md) | Per-game forensic records for 6 Math + 6 Memory games |
| 8d | *Speed & Spatial Ledger* | [GD.md](GD.md) | Per-game forensic records for 5 Speed + 5 Spatial games |
| 9 | **Product & UX Audit** | [UX.md](UX.md) | 70/520 WCAG 2.1 contrast failures, dead cosmetics, invisible active quests/achievements, misleading "3 GAMES" packs, fake Mastery, write-only Favorites, a11y lockouts, verified defects vs product hypotheses |
| 10 | **Testing & QA Audit** | [TESTING_QA_AUDIT.md](TESTING_QA_AUDIT.md) | Complete taxonomy of all 64/65 failing Jest suites & 254/258 failing tests, 333 ESLint errors, 38 `tsc` errors, 17 repo gates, 330/337 Node QA tests, hollow/crashing flagship tests, CI forensics |
| 11 | **Platform & Release Audit** | [PLATFORM_RELEASE_AUDIT.md](PLATFORM_RELEASE_AUDIT.md) | Android/iOS build & signing readiness, 7 locked Expo packages behind `expo@57.0.34`, `minSdk` 24 vs API 31, `with-deterministic-version`, `certify-clean-checkout`, Vercel web deploy |
| 12 | **Research & Product Assumptions** | [Assumptions.md](Assumptions.md) | Cognitive transfer literature, Attention 24-secondary-domain skew, `brainIndex` vs `computeComposite`, Workout v4 reroll downgrade, 9 overlapping gamification loops |
| 13 | **Consolidated Findings Register** | [Register.md](Register.md) | Complete deduplicated, severity-ranked master register of all 86 findings |
| 14 | **Verification & Coverage Matrix** | [Evidence.md](Evidence.md) | Exact command receipts, `VERIFIED`/`PARTIALLY VERIFIED`/`NOT VERIFIED`/`BLOCKED` matrix, and full adversarial falsification log |
| 15 | **Open Questions** | [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md) | Unresolved engineering, native-runtime, data-history, hosting, and product uncertainties |
| 16 | **Final Audit Synthesis** | [FINAL_SYNTHESIS.md](FINAL_SYNTHESIS.md) | Cross-system failure patterns, foundational root causes vs symptoms, platform readiness verdict, strategic options |

*Retained companion deep-dives from `b2e9341d` (updated with cross-references):* [Systems.md](Systems.md) · [Integration.md](Integration.md) · [QA.md](QA.md)

---

## OpenSpec Review Charter & Baseline Provenance

- **Isolation from normative OpenSpec store:** `openspec/reviews/parked-forensics/` is a non-normative sibling of `openspec/changes/` and `openspec/specs/`. It adds no behavioral deltas, no implementation checklists, no active change activation, and no completion claims. Both `npx @fission-ai/openspec@1.9.0 validate --all --strict --no-interactive` (`221/221 PASS`) and `node scripts/generate-spec-store.mjs --check` (`149 specs OK`) remain clean and untouched.
- **How this audit resumed `b2e9341d` safely:** At resumption on 2026-12-19, canonical `origin/main` was `cad27da3`, `audit/parked-forensics-20261219` (local & remote) was `b2e9341d` (identical to `cad27da3` in all code/config/test files, adding only the initial 878-line review in `openspec/reviews/parked-forensics/`), while the local workstation checkout of `main` had unrelated uncommitted modifications (85 modified + 13 untracked files) plus an existing detached worktree `scaling-baseline-b2e9341d`. To guarantee zero contamination and strict preservation of unrelated working-tree changes, all inspection, clean `npm ci`, static gates, Jest JSON runs, Expo web export, and read-only Node probes executed inside a dedicated isolated worktree on `audit/parked-forensics-20261219` (`cad27da3` code tree).
