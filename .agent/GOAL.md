# Ultimate Goal and Goal-Mode Entry

## Current status — read this first

> **PARKED INDEFINITELY (2026-12-15) — owner directive.** The owner has parked Brain Training until they explicitly decide to resume. `main` is the game-world implementation (formerly `experiment/brio-reboot`). Do **not** start any campaign, feature, redesign, or stabilization work. Read [`docs/PARKED.md`](../docs/PARKED.md) for current state, known limitations, and the resumption procedure.

**Active campaign:** `080-native-product-quality` *(preserved as `ACTIVE` in `.agent/GOVERNANCE.json` only because `scripts/validate-repo-state.mjs` requires either `ACTIVE` or hardware-`VALIDATED`; active execution is **PARKED** by owner directive)*. Live execution state lives in `.agent/GOVERNANCE.json`, `.agent/CURRENT_CAMPAIGN.md`, and `.agent/STATE.md`.

## Ultimate product goal

Build the original, closed-source, offline-first Android+iOS brain-training product defined by `docs/PROJECT_CONSTITUTION.md`, with a large modular catalog, adaptive scoring/progression, strong local ownership, and optional future cloud/AI/monetization layers.

The repository must remain continuously recoverable and autonomously developable by fresh Kimi/Codex/other capable agent sessions.

## Normal Kimi goal command — Day mode

```text
/goal Continue development using day mode. Complete the active campaign in .agent/CURRENT_CAMPAIGN.md according to AGENTS.md and the committed project constitution. Continue autonomously across turns until the campaign exit criteria are satisfied or a genuine blocker has been durably recorded and pushed. Use safe parallel swarm work where ownership can be partitioned. Do not launch a full hardening campaign.
```

## Normal Kimi goal command — Night mode

```text
/goal Continue development using night mode. Complete the active campaign in .agent/CURRENT_CAMPAIGN.md according to AGENTS.md and the committed project constitution. Continue autonomously across turns until the campaign exit criteria are satisfied or a genuine blocker has been durably recorded and pushed. Use safe parallel swarm work where ownership can be partitioned. Do not launch a full hardening campaign.
```

## Hardening

Full hardening is user-invoked only. When requested, first clarify scope from the user's explicit command if it is not already specified: affected subsystem, current milestone, entire app, or production hardening.

## Historical owner directives

Superseded owner directives (2026-12-08 Atelier freeze and closed Campaigns 078, 077, 027, 028, 029, 031, 032, and 033–040) are preserved verbatim in [`.agent/archive/GOAL-history-2026-12.md`](archive/GOAL-history-2026-12.md). They do not authorize work or reopen closed campaigns.
