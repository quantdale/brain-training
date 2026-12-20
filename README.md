# Brain Training App

Closed-source, offline-first brain-training application for Android and iOS
(React Native + Expo + TypeScript), built autonomously by coding agents.

> **PARKED (2026-12-15).** `main` is the illustrated game-world version of
> Brain Training (43 games). Verification is incomplete, and native-device
> qualification is outstanding. See [docs/PARKED.md](docs/PARKED.md) for current state and
> how to resume. The status paragraph below describes the earlier Atelier build.
>
> **Status (historical):** mature implementation. A 42-game catalog ships on a shared
> GameHost architecture, with Workout V3 (signal-ranked selection over
> short/standard/extended/domain-focus templates, truthful per-game reasons,
> reroll economics), adaptive progression, achievements, quests, rewards/cosmetics, analytics,
> and backup/data-portability. Android is the primary implementation and QA
> target. Current hosted evidence covers Android x86_64 packaging and iOS
> Debug Simulator compile/process liveness; historical Android and iOS UI
> runs are separately scoped. Current native runtime, physical performance,
> signing and store readiness are not qualified. Start with the
> [production-readiness handoff](docs/audits/production-readiness/README.md)
> for the audited baseline, release blockers and completion plan.

## Repository layout

```text
.nvmrc                Pinned Node.js major version (Node 22)
AGENTS.md             Root agent instructions, startup protocol, fast verification workflow
apps/mobile/          Expo app (43 games across 8 domains):
                      - AGENTS.md (5-tab Brio navigation map, game layouts, artwork checklist)
                      - src/brio/ (5-tab game-world UI: Quest, Blitz, Worlds, Atlas, Camp)
                      - src/games/<game>/ (35 classic + 8 studio game modules)
                      - src/components/game-host/, src/workout/, src/db/ (SQLite)
apps/mobile/plugins/  Committed Expo config plugins (backup rules, NDK pin,
                      deterministic version/build metadata)
scripts/              Fast runner (check-fast.mjs), repo validators, registry & artwork generators, perf probes
scripts/qa/           Offline QA contracts and Android evidence utilities;
                      runtime journeys run in external Google ARTEMIS
docs/                 PARKED.md (current operational status), PROJECT_CONSTITUTION.md,
                      ARCHITECTURE.md, GAME_SDK.md, ADRs, audits
.agent/               Compact active durable-state summaries (+ .agent/archive/ history)
```

## Fast start with Kimi Code CLI

Clone the repository, open Kimi Code CLI from the repository root, then start
the active campaign with one of the following commands when `.agent/STATE.md`
declares one. If `GOVERNANCE.activeCampaign` is `null`, the repository is in a
terminal validated state; do not invent a successor campaign.

```text
/goal Continue development using day mode. Complete the active campaign in .agent/CURRENT_CAMPAIGN.md according to AGENTS.md and the committed project constitution. Stop only when the campaign exit criteria are satisfied or a genuine blocker has been durably recorded and pushed.
```

or, when the machine can be used more aggressively:

```text
/goal Continue development using night mode. Complete the active campaign in .agent/CURRENT_CAMPAIGN.md according to AGENTS.md and the committed project constitution. Stop only when the campaign exit criteria are satisfied or a genuine blocker has been durably recorded and pushed.
```

Kimi also discovers the project-local `continue-development` Skill, so `/continue-development day` or `/continue-development night` can be used for a normal single-turn continuation. Use built-in `/goal` when persistent autonomous multi-turn work is desired.

## Source of truth

Authority order:

1. Actual code and repository state
2. `docs/PROJECT_CONSTITUTION.md` and accepted ADRs
3. Committed `.agent/` durable state
4. Git history
5. Active campaign/task packets
6. Chat/session memory

A fresh agent must be able to recover without prior conversation history.

## Current phase

See [durable state](.agent/STATE.md) and the [current campaign](.agent/CURRENT_CAMPAIGN.md) for execution authority. The [production-readiness handoff](docs/audits/production-readiness/README.md) is the completion-planning entry point; it does not activate or close a campaign.

## Validation

Node 22 is pinned in `.nvmrc`. Start with the fast zero-dependency verification runner (works from the repository root or `apps/mobile`):

```bash
node scripts/check-fast.mjs                         # 12 hermetic repo validators (~1.2s)
node scripts/check-fast.mjs --file <path> [--test]  # impact-map plan + targeted ESLint + optional colocated Jest
node scripts/check-fast.mjs --all                   # adds secret scan + CLI contract checks (~4.3s)
node scripts/check-fast.mjs --scripts-tests         # all Node script test suites
node scripts/validate-affected.mjs --strict <paths...>
```

App-level gates (from `apps/mobile/`, or via `npm --prefix apps/mobile run <script>` except `npx eslint`):

```bash
npm run typecheck                  # incremental tsc --noEmit
npm run test:ci                    # jest full suite (2 workers — matches CI)
npm run lint                       # expo lint — app source tree only
npx eslint jest plugins scripts    # test infra, config plugins, mobile scripts (run from apps/mobile)
npx expo-doctor                    # 20/21 acceptable — known upstream patch drift (advisory,
                                   # weekly); push-path gate is scripts/validate-expo-alignment.mjs
```

`npm run lint` is `expo lint`, which covers only the app source tree. Running `npx eslint jest plugins scripts` (or `npx eslint .`) from `apps/mobile/` additionally covers test infrastructure, config plugins, and mobile scripts. On Windows, avoid `npx --prefix apps/mobile eslint` from the repo root; use `node scripts/check-fast.mjs --file <path>` or `cd apps/mobile && npx eslint <path>`.

Individual root validators (all included in `node scripts/check-fast.mjs`):

```bash
node scripts/validate-repo-state.mjs
node scripts/generate-game-registry.mjs --check
node scripts/validate-provenance.mjs --check
node scripts/validate-task-ownership.cjs
node scripts/validate-offline.mjs --check
```

Device journeys run through the external Google ARTEMIS checkout at
`D:\Tools\artemis` using its Flash/Pro profiles and Codex MCP integration.
Repository-side `scripts/android/` helpers remain available for provisioning,
installation, and diagnostics; see [`docs/ARTEMIS_ANDROID_QA.md`](docs/ARTEMIS_ANDROID_QA.md)
and [`scripts/qa/README.md`](scripts/qa/README.md).
