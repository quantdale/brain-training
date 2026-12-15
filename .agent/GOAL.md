# Ultimate Goal and Goal-Mode Entry

## Current status — read this first

> **PARKED INDEFINITELY (2026-12-15):** The owner has parked Brain Training until they explicitly decide to resume. `main` is the game-world implementation (formerly `experiment/brio-reboot`). Do **not** start any campaign, feature, redesign or stabilization work. Read [`docs/PARKED.md`](../docs/PARKED.md) for current state, known limitations and the resumption procedure. The 2026-12-08 freeze block below is historical.

> **DEVELOPMENT FROZEN — PERSONAL-USE CANDIDATE — REMAINING HARDWARE QUALIFICATION DEFERRED (2026-12-08):** The owner has temporarily shelved active development on `quantdale/brain-training` to focus on other repositories (particularly StudyMaker). Do **not** auto-start a successor campaign, redesign, or speculative refactor. To resume, follow the short resumption procedure in `.agent/STATE.md`.

**Active campaign:** `080-native-product-quality` (preserved as `ACTIVE` in `.agent/GOVERNANCE.json` only because `validate-repo-state.mjs` requires either `ACTIVE` or hardware-`VALIDATED`; active execution is frozen by owner directive). Live execution state is `.agent/GOVERNANCE.json`, `.agent/CURRENT_CAMPAIGN.md`, and `.agent/STATE.md`.
The owner directives below are historical records for closed campaigns. They
do not close 080, and they do not authorize a successor. If this file
disagrees with governance or the current campaign file, those win.

## Campaign078 owner directive — terminal delivery candidate

Focused42-game visual identity work is implemented and natively qualified with explicit limits. Final handoff requires four workflows to succeed at the exact ending commit and a fresh visible Games witness. Post-commit FINAL_DELIVERY.json records those observations. No successor campaign is authorized. The078 FINAL_REPORT contains42 concepts, source/APK identity, native evidence, memory tradeoff and preserved data. Campaign077 statements below describe their historical terminal checkpoint.

## Campaign077 owner directive — completed

The full077 implementation, source/game/visual/selective runtime certification
and visible Android handoff are recorded in the077 FINAL_REPORT and
COMPLETION_AUDIT15. Its terminal verdict is emulator review ready with explicit
performance/platform limits; owner taste approval is not claimed. No successor
campaign is active. Historical directives below do not automatically reopen077
or authorize unrelated work from this completed task.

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

## Owner directive history — Campaign 027 (closed VALIDATED)

On 2026-09-13 the owner invoked **Campaign 027 — deep hardening**
(`027-deep-hardening`): a whole-repository engineering campaign with feature
development frozen, to be executed autonomously until its exit gate is
satisfied or a genuine blocker is durably recorded. The authorization is
explicit that hardening is user-invoked only, that the campaign must not stop
after the first success, and that verified improvement outranks speed.
Campaigns 017 through 026 are all closed (026 — visual identity rebuild —
VALIDATED). The agent must preserve honest `PASS` / `NOT VALIDATED` /
`BLOCKED` classifications.

## Successor campaign directive (2026-09-13; completed)

After 027 closed, the owner issued the **Autonomous Successor Campaign
Directive**: explicit authorization to autonomously determine, execute,
validate and continue through successor campaigns, quality-improvement passes
and production-hardening tasks until no material executable work remains. The
first successor, **Campaign 028 — production-readiness closure**
(`028-production-readiness`), built from four fresh read-only audits on
`1733458` (app surface, data portability, autobot harness, validators/CI),
closed VALIDATED. No new features; constitution-deferred systems stay
deferred.

## Owner migration directive — Campaign 029 (historical)

On 2026-09-16 the owner directed the agent to replace the custom Android
Autobot/device-driving QA with Google ARTEMIS, keep the upstream checkout only
at `D:\Tools\artemis`, use ARTEMIS as the Codex Android runtime, install only
its supported MCP integration, remove obsolete repository driver code/docs/CI,
preserve semantic observability seams, and validate Flash/Pro/device/build
paths with honest blocker reporting. This was a bounded successor campaign,
not a new product feature or automatic full-hardening campaign. Its OpenSpec
binding was `029-artemis-runtime-qa-migration`; provider qualification remains
historical/external and is not the current execution target.

## Owner implementation directive — Campaign 031 (validated)

On 2026-09-17 the owner directed the agent to safely synchronize `main` and
execute `.agent/CAMPAIGN031_GOLDEN_PATH_REDESIGN_IMPLEMENTATION_PROMPT.md`
exhaustively. Campaign 031 implemented and validated the authorized golden
path from Today/Home through workout completion, preserved the existing game,
workout, persistence, provenance, scoring, reward, and offline contracts, and
was committed/pushed without beginning Campaign 032. The terminal state and
evidence package are recorded in `.agent/STATE.md` and
`docs/redesign/evidence/campaign031/`.

## Owner implementation directive — Campaign 032 (validated)

On 2026-09-17 the owner directed the agent to safely synchronize `main` and
execute `.agent/CAMPAIGN032_GAMES_DISCOVERY_IDENTITY_REDESIGN_PROMPT.md`
exhaustively. Campaign 032 delivered and validated the authorized Games
discovery, shared game identity, card, Game Detail, and standalone-entry
redesign while preserving the 42-game catalog, generated registry, favorites,
mastery, tutorial/session, workout eligibility, offline, and game-mechanic
contracts. The evidence package is under
`docs/redesign/evidence/campaign032/`; independent human/manual platform
evidence remains explicitly pending.

## Owner overnight directive — Campaigns 033–040 (completed sequence)

On 2026-09-18 the owner directed the agent to safely synchronize `main`, read
and execute `.agent/CAMPAIGN033_040_OVERNIGHT_AUTONOMOUS_EXECUTION_PROMPT.md`
and its coupled Campaign 033 prompt/roadmap, then continue autonomously through
Campaign 040 as safely possible. Campaigns 033–039 are complete for their
recorded scopes. Campaign 040 is terminally `CONDITIONAL` at source checkpoint
`0cb7727`; its evidence is under `docs/redesign/evidence/campaign040/` and the
overnight handoff. Independent human/platform and external CI limitations were
preserved rather than relabelled.

## Historical terminal campaign state before Campaign 029

Campaign 028 was terminal for its authorized scope before the owner supplied
the ARTEMIS migration. Campaigns 029, 031, and 032 are historical terminal
records; current execution is governed by the owner’s 033–040 sequence. Do not
reopen a closed campaign or invent a different campaign binding.
