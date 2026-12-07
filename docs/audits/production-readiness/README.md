# Production-readiness handoff

**Audited product baseline:** `main` at `b562214ea3b1cd8c21a5b37c955ed40da92d5f8e`, verified against `origin/main` on 2026-12-07. This is the continuation entry point for **completion planning**, not a product approval, campaign activation, or replacement for [governance](../../../.agent/GOVERNANCE.json). Campaign 080 remains **ACTIVE / native and release qualification open**.

## Executive verdict

This is a mature, offline-first brain-training application, not a prototype or store-ready release. It implements 42 original games across eight domains, a daily and template workout engine, SQLite-backed results/progression, rewards and cosmetics, and manual backup, Merge, Replace and deletion. Android is first; iOS builds, with older full-UI Simulator evidence and current process-alive CI, but no current physical-device qualification. Web is a useful preview, not an authorized distribution target. No backend is needed to finish the product.

**Not ready for a new data-bearing distribution or public release.** The source is a sound foundation, but there are three distinct gaps:

1. **Delivery policy:** the verified `origin` is public despite the proprietary handling policy. A normal `main` push triggers a successful-build step that publishes a downloadable Android APK in public Actions. This assignment did not authorize app distribution. **The documentation checkpoint is local; normal push is blocked until the owner resolves that side effect.** There was no branch integration to perform. See [Git and push review](BASELINE.md).
2. **Correctness and qualification trust:** a legacy integer-storage trigger conflicts with the v14 day backfill on a historically produced row shape; the current workout evidence driver has a static execution defect; build evidence does not always bind its claimed commit. The live dependency audit also failed on a new, unallowlisted Glob advisory in the observed dependency path. Check these first; do not relabel older CI green or the previous bounded native journeys. See [Findings](./FINDINGS.md).
3. **Product acceptance:** constant performance can keep moving domain rating, daily workout creation can capture unloaded personalization inputs, and some games disclose the challenge too early or do not honor difficulty as presented. Exact-build Android/ARM64, iOS bundled-UI/physical, data recovery, interaction accessibility and physical frame/time/memory evidence remain open. Source tests and historical binary observations do not fill those gaps.

**Keep** React Native/Expo, the four-tab shell, SQLite as the single local source of truth, transaction and ledger contracts, versioned deterministic game modules, generated registries/specs, platform-specific journal checks, developer-only QA hooks, and the external ARTEMIS boundary. Fix seams and qualify this implementation; do not rewrite it, reset learning history, or add cloud/auth, telemetry, AI, ads or social features to make a release checklist look complete.

## Read in this order

| Document | Use |
| --- | --- |
| [Baseline, branches and handoff reconciliation](BASELINE.md) | Remote identity, branch/PR decisions, dated claim review, publication blocker |
| [System and scope](SYSTEM.md) | Accepted versus proposed requirements, data flow, architecture and feature state |
| [Findings register](./FINDINGS.md) | Stable `PR-*` IDs, evidence, priority, remedies and release consequence |
| [Master plan](MASTER-PLAN.md) | Dependency graph, work packages `WP-*`, migration/QA/rating specifications, ownership and acceptance |
| [Qualification strategy](QUALIFICATION.md) | Readiness by dimension, device matrix and `Q-*` gates, go/no-go and owner sign-off |
| [Coverage and evidence](EVIDENCE.md) | Per-game and subsystem coverage, actual commands/results, sample boundaries and exclusions |

The [constitution](../../PROJECT_CONSTITUTION.md) and accepted [ADRs](../../adr/) govern scope. [.agent](../../../.agent/STATE.md) is the live execution record; [current campaign](../../../.agent/CURRENT_CAMPAIGN.md) and [OpenSpec 080](../../../openspec/changes/080-native-product-quality/tasks.md) govern campaign work. The older [master plan](../../MASTER_PLAN.md) is closed history (through 075). The 079/080 certification records and prior audits retain their dated evidence. Do not copy a past command block into the current run without checking its prerequisites, policy and side effects.

## What the next authorized agent should do

1. Start from checked `main` and the listed baseline, not from a draft note, cached tracking ref or screenshot. Re-run the [Git identity and freshness checks](BASELINE.md#initial-state-and-reconciliation), compare the full SHA and check app inputs if it changed. If the audit commit is not on the remote yet, recover the named local docs commit without dropping any unrelated work. Recheck upload/visibility policy **before any push**. Never use a skip-CI instruction, a PR with the same upload behavior, administrator bypass, or a force push as a workaround.
2. Get owner disposition on `WP-00` (repository and artifact audience) and the candidate tier. With fresh implementation authorization, prioritize `WP-01` (live advisory), `WP-02` (historical upgrade) and `WP-04` (safe native evidence prerequisites). They have separate write surfaces except the explicitly coordinated gate/metadata seams. A documentation approval is not implementation or test-device authority. Do not start a new campaign automatically.
3. Read the work package before editing. For any binding product or schema dispute, record an ADR or owner decision first. Keep assigned write paths and reserve one device operator. Do not operate on the owner's device/profile, import real backups, or run destructive prebuilds in a canonical checkout with valuable native output. Review commands and isolate even in development.
4. Track `Pending → In progress → Implemented → Verification pending → Verified → Completed`; record `Blocked` with a reversible unblocking action and `Deferred` with owner/scope rationale. These are **task** statuses, not new governance JSON values. Record requirement/finding IDs, full candidate commit, commands/outcomes, evidence tier, device/OS/artifact identity, contradictory controls and rerun conditions in `.agent/STATE.md`, `.agent/VALIDATION.md`, the governed tasks and an external evidence receipt. `Completed` requires acceptance and independent evidence when the package calls for it. Preserve older red or inconclusive records.
5. Mark the candidate only as qualified for the chosen channel. Technical approval is not authorization to publish. The completion endpoint is [explicit](QUALIFICATION.md#qualification-verdict-and-definition-of-done), not a new round of feature expansion.

## Verification in this checkpoint

Types and whole-package lint passed locally; 203 focused Jest tests (including two pure performance guards and 17 documentation/governance assertions) and 129 deterministic Node tests passed; 11 baseline repository checks and the 42-cover byte check passed. The four hosted runs for the exact product SHA were successful on December 4, including 8,499 passing Jest tests and five classified skips. The current registry audit **failed**; this is a time-dependent regression, not contradictory source evidence. No application build was launched or installed by this audit, no migration ran, no user data was accessed, and no workflow was dispatched. Scope and residual coverage gaps are explicit in [Evidence](EVIDENCE.md); catalog inventory and bounded source review are not line-by-line closure or current runtime coverage.
