# Brain Training App

Closed-source, offline-first brain-training application for Android and iOS
(React Native + Expo + TypeScript), built autonomously by coding agents.

> **FORMALLY PARKED (2026-12-21, post-Campaign 1).** `main` is the verified
> Campaign 1 illustrated game-world version of Brain Training (**30 active games**
> across 8 realms — 22 classic + 8 studio — plus **20 retired tombstones**).
> Campaign `081-daily-ritual-trust-rescue` is closed in terminal `VALIDATED`
> state (`GOVERNANCE.activeCampaign = null`). Local gates, Expo Web, and Native
> Android AVD (`change7api35`) passed; native iOS, TalkBack/VoiceOver, and
> physical-device qualification remain outstanding. Proposed Campaign 2 awaits
> explicit owner approval. See [docs/PARKED.md](docs/PARKED.md) for current
> state and how to resume.

## Repository layout

```text
.nvmrc                Pinned Node.js major version (Node 22)
AGENTS.md             Root agent instructions, startup protocol, fast verification workflow
apps/mobile/          Expo app (30 active games across 8 domains + 20 retired tombstones):
                      - AGENTS.md (5-tab Brio navigation map, game layouts, artwork checklist)
                      - src/brio/ (5-tab game-world UI: Quest, Blitz, Worlds, Atlas, Camp)
                      - src/games/<game>/ (22 classic + 8 studio game modules)
                      - src/components/game-host/, src/workout/, src/db/ (SQLite)
apps/mobile/plugins/  Committed Expo config plugins (backup rules, NDK pin,
                      deterministic version/build metadata)
scripts/              Fast runner (check-fast.mjs), repo validators, registry & artwork generators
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
node scripts/check-fast.mjs --file <path>           # impact-map plan + targeted ESLint
node scripts/check-fast.mjs --all                   # adds secret scan + CLI contract checks (~4.3s)
node scripts/validate-affected.mjs --strict <paths...>
```

App-level gates (from `apps/mobile/`, or via `npm --prefix apps/mobile run <script>` except `npx eslint`):

```bash
npm test                           # Tier 1 fast inner-loop unit suite (<1s warm, pure in-memory)
npm run test:smoke                 # Tier 2 milestone smoke suite (SQLite migrations/tx/backup)
npm run typecheck                  # incremental tsc --noEmit
npm run lint                       # expo lint — app source tree only
npx eslint plugins scripts         # config plugins and mobile scripts (run from apps/mobile)
npx expo-doctor                    # 20/21 acceptable — known upstream patch drift (advisory,
                                   # weekly); push-path gate is scripts/validate-expo-alignment.mjs
```

Run Tier 1 (`npm test`) during iterative edit-verify loops, and Tier 2 (`npm run test:smoke`) plus full build (`npm run build:web`) for milestone sign-off.

`npm run lint` is `expo lint`, which covers only the app source tree. Running `npx eslint plugins scripts` (or `npx eslint .`) from `apps/mobile/` additionally covers config plugins and mobile scripts. On Windows, avoid `npx --prefix apps/mobile eslint` from the repo root; use `node scripts/check-fast.mjs --file <path>` or `cd apps/mobile && npx eslint <path>`.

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
