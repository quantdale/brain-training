# Campaign 080 — native product-quality, gameplay acceptance, performance & release convergence

**Campaign id:** `080-native-product-quality`
**Status:** ACTIVE
**Mode:** day
**Starting SHA:** `f8ae95dd`
**Change:** `openspec/changes/080-native-product-quality`

> **PARKED INDEFINITELY (2026-12-15) — owner directive.**
> `Status: ACTIVE` is retained **solely to satisfy `scripts/validate-repo-state.mjs`** (which only permits an `ACTIVE` campaign or a hardware-`VALIDATED` terminal campaign). It is **not** authorization to execute work.
> Canonical status and resumption procedure: [`docs/PARKED.md`](../docs/PARKED.md).

## Current state vs. Campaign 080 scope

- `main` now carries the **Brain Training game-world implementation** (`apps/mobile/src/brio/`, 43 games), replacing the Atelier (`081`–`087`) UI that Campaign 080's later checkpoints described.
- Campaign 080's native product-quality, gameplay acceptance, performance, accessibility, and release-certification goals remain **unmet and unvalidated** for the game-world UI on `main`.
- Hosted CI is currently **FAIL** at parking SHA `40af8eaa` (missing provenance metadata for the 8 new games; stale Atelier-era Jest suites; Repository Integrity `cli-contracts` failure), left unrepaired per owner parking directive.
- Deliverables and historical certification evidence live under `docs/certification/080-native-product-quality/`.

## Historical checkpoints

All pre-parking Campaign 080 checkpoints (2026-12-08 Atelier `081`–`087` closeout & maintenance freeze, 2026-12-07/04 audits, 2026-11-16 hardening overlay, 2026-10-21..24 native sweep / Workout V3 / adversarial review records, original mandate, and Campaign 079/078 historical notes) are preserved verbatim in [`.agent/archive/CURRENT_CAMPAIGN-history-2026-12.md`](archive/CURRENT_CAMPAIGN-history-2026-12.md).
