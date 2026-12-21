# Ultimate Goal and Goal-Mode Entry

## Current status — read this first

> **FORMALLY PARKED (2026-12-21, post-Campaign 1).** Campaign `081-daily-ritual-trust-rescue` (Phases 1A, 1B, 1C + closeout verification) is **COMPLETE and VALIDATED**, and `GOVERNANCE.activeCampaign` is `null`. Do **not** start Campaign 2 or any successor campaign without explicit owner authorization. Read [`docs/PARKED.md`](../docs/PARKED.md) for current state, verified baseline (30 active games + 20 retired tombstones), outstanding limitations, and the resumption procedure.

**Active campaign:** none *(last campaign: `081-daily-ritual-trust-rescue`, status: `VALIDATED`)*. Live execution state lives in `.agent/GOVERNANCE.json`, `.agent/CURRENT_CAMPAIGN.md`, and `.agent/STATE.md`.

## Ultimate product goal

Build the original, closed-source, offline-first Android+iOS brain-training product defined by `docs/PROJECT_CONSTITUTION.md`, with a curated modular catalog, real adaptive scoring/progression, strong local ownership, and optional future cloud/AI/monetization layers.

The repository must remain continuously recoverable and autonomously developable by fresh Kimi/Codex/other capable agent sessions.

## Normal Kimi goal command — Day mode

*(Use only after the owner explicitly activates a successor campaign in `.agent/GOVERNANCE.json`.)*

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

Superseded owner directives (2026-12-15 parking record, 2026-12-08 Atelier freeze, and closed Campaigns 080, 078, 077, 027, 028, 029, 031, 032, and 033–040) are preserved verbatim in [`.agent/archive/GOAL-history-2026-12.md`](archive/GOAL-history-2026-12.md). They do not authorize work or reopen closed campaigns.
