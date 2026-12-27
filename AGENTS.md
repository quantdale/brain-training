# Autonomous Agent Instructions

These instructions apply to every coding agent operating in this repository. They are intentionally vendor-neutral; Kimi-specific behavior is layered on top where useful.

## Mission

Build the closed-source, offline-first Android+iOS brain-training product defined by `docs/PROJECT_CONSTITUTION.md` using an autonomous, campaign-based development model. Android is the primary implementation and autonomous-QA target. Do not reopen locked product decisions unless a concrete contradiction or blocker makes it necessary.

## Mandatory startup protocol

At the beginning of every fresh session or after context compaction:

1. Read `docs/PARKED.md` first for current operational status (whether development is active or parked).
2. Read this file completely (`AGENTS.md`); read `apps/mobile/AGENTS.md` when touching mobile app code, UI, or games.
3. Read `docs/PROJECT_CONSTITUTION.md`.
4. Read `.agent/GOVERNANCE.json`.
5. Read the compact active durable-state summaries (~13 KB total; full history is archived in `.agent/archive/`):
   - `.agent/GOAL.md`
   - `.agent/STATE.md`
   - `.agent/CURRENT_CAMPAIGN.md`
   - `.agent/KNOWN_ISSUES.md` and `.agent/VALIDATION.md`
6. Inspect `git status`, current branch, recent history, and remote state.
7. Run `node scripts/check-fast.mjs` (or `node scripts/validate-repo-state.mjs` alone for durable-state governance only).
8. Reconcile documentation/state with actual code before making changes.

The repository, code, and Git history outrank remembered chat context.

## Fast verification workflow

All fast validators are zero-dependency Node scripts that work identically from the repository root or `apps/mobile`:

```bash
node scripts/check-fast.mjs                         # 17 hermetic repo validators incl. comments, budgets, markdown, statecharts
node scripts/check-fast.mjs --file <path>           # strict impact-map plan + comment check + targeted ESLint
node scripts/check-fast.mjs --all                   # 17 default checks + secret scan + CLI contracts (19 total)
node scripts/validate-comments.mjs --check          # enforce comment allowlist + monotonic .agent/comment-budget.json
node scripts/validate-comments.mjs --ratchet        # permanently lower .agent/comment-budget.json after cleaning comments
node scripts/validate-guardrail-budgets.mjs --ratchet # permanently lower .agent/timer-budget.json & .agent/effect-budget.json
node scripts/validate-affected.mjs --strict <paths...> # strict impact-map coverage check (exit 1 on unmatched)
npm --prefix apps/mobile test                       # Tier 1 fast inner-loop suite (pure in-memory, incl. all-94-game PBT)
npm --prefix apps/mobile run test:smoke             # Tier 2 milestone smoke suite (SQLite migrations/tx/backup)
npm --prefix apps/mobile run typecheck              # incremental tsconfig.json (~4.9s warm)
npm --prefix apps/mobile run lint                   # expo lint + deterministic guardrails (apps/mobile/eslint.config.js)
```

Use **Tier 1** (`npm --prefix apps/mobile test`) during routine edit-verify loops, and run **Tier 2** (`npm --prefix apps/mobile run test:smoke`) plus full build (`npm --prefix apps/mobile run build:web` / native build) for milestone sign-off.

For ESLint outside `expo lint` (config plugins, mobile scripts), run from `apps/mobile` CWD — do **not** run `npx --prefix apps/mobile eslint` from the repository root on Windows (it resolves config from the wrong CWD):

```bash
cd apps/mobile && npx eslint plugins scripts
```

## Meaning of "continue development"

When the user starts a goal such as:

`/goal Continue development using day mode...`

or

`/goal Continue development using night mode...`

interpret it as authorization to autonomously execute the active campaign in `.agent/CURRENT_CAMPAIGN.md` until its exit criteria are satisfied or a genuine blocker is reached.

Do not ask the user routine implementation questions. For low-risk unspecified choices: investigate, choose the most reasonable option, document consequential decisions, and continue.

Only stop for a user decision when genuinely required, such as credentials/payment, legal acceptance, destructive external actions, irreversible publication, or an unresolved product/architecture choice that cannot be safely inferred from the constitution.

## Campaign model

- Exactly one top-level campaign is active at a time.
- A campaign may contain many parallel swarm work packets and many commits.
- Normal development uses bulk implementation + light convergence validation.
- A full hardening campaign is never started automatically. Only the user explicitly starts hardening.
- Critical/High regressions found during normal work must still be repaired before continuing feature expansion.

## Parallel/swarm policy

Use parallel agents aggressively when work can be partitioned safely.

Default coding concurrency ceiling: **7 coder agents**.

Before spawning parallel coders, the orchestrator must define task packets with:

- objective
- dependencies
- allowed write surfaces
- prohibited/shared write surfaces
- completion criteria
- cheap validation
- integration requirements

Subagents may read the whole repository but should edit only their assigned ownership surfaces.

Do not let multiple agents concurrently edit shared hotspots such as package manifests, lockfiles, navigation registries, schemas, shared SDK contracts, generated indexes, or global config. Subagents should report shared-file needs; the orchestrator performs convergence edits once.

Temporary branches/worktrees are allowed only when they materially improve isolation. They must be automatically integrated and removed. Successful convergence must leave a clean `main` with no abandoned temporary branches/worktrees.

## Git policy

- `main` is the canonical branch locally and remotely.
- Commit coherent progress regularly.
- Push successful swarm waves and useful blocked checkpoints to `origin/main`.
- Pushed `main` may contain incomplete product work but should normally remain buildable/startable.
- Never autonomously force-push `main`.
- `--force-with-lease` is allowed only when the user explicitly authorizes a specific history-rewrite/recovery operation.
- Prefer corrective commits or `git revert` for ordinary repair.

### Branch protection (configured and API-verified 2026-10-21)

`main` is protected: required status checks (the four workflow jobs —
Mobile app build/typecheck/tests, Android clean native build, iOS Simulator
compile smoke, durable-state) with strict up-to-date enforcement for pull
requests, no force pushes, no branch deletion. A repository ruleset
("protect main", id 25523614) blocks force-push and deletion **for everyone,
including administrators** — recovery requires an explicit, owner-authorized
ruleset change that is restored afterward. Administrators may still push
commits directly (classic rule runs with enforce_admins off) so the
autonomous direct-push integration model keeps working; that bypass never
excuses skipping the local required checks above. Human/normal changes should
arrive as pull requests; the required checks run on PRs already.

On a genuine blocker: preserve safe work, restore buildable/startable state where practical, document the blocker, update durable state, commit, push, then stop.

## Host-interaction prohibition

Routine autonomous work must not hijack the user's desktop.

Forbidden for routine automation:

- moving the host/physical mouse
- global mouse injection
- global keyboard injection
- stealing foreground focus
- constraining host cursor movement
- relying on absolute desktop coordinates
- manipulating unrelated desktop windows

Preferred mechanisms:

- Android emulator-local input
- ADB
- accessibility/UI hierarchy
- semantic test IDs
- emulator screenshots/framebuffer
- app instrumentation
- deterministic fixtures

The user must remain able to work normally while development runs.

## Emulator policy

- Default to one dedicated Android emulator/AVD.
- Coder subagents should not each launch an emulator.
- The orchestrator owns expensive runtime/integration QA.
- Headless/background execution is preferred.
- A visible emulator is acceptable if automation remains emulator-local and does not steal host input.

## Android runtime QA (ARTEMIS)

- Google ARTEMIS is the authoritative Android runtime/device-QA controller. Its
  checkout is external at `D:\Tools\artemis`; do not clone, vendor, or copy it
  into this repository.
- Use ARTEMIS `doctor`, the supported Codex MCP server, and
  `mobile_run_task`/`mobile_manage_task`/`mobile_inspect_trace` for natural-
  language device journeys. Use Flash for short smoke coverage and Pro for
  stateful workout, resume, diagnostic, and checkpointed journeys.
- Configure provider credentials only in the external ARTEMIS environment
  file. Never print, commit, place in repository configuration, or expose a
  credential in logs, traces, screenshots, or agent messages. Do not run
  ARTEMIS's broad `mcp --install all` bootstrap in this repository.
- Keep one dedicated AVD and verify it through ADB/ARTEMIS. Runtime automation
  must remain emulator-local and must not move the host cursor, inject host
  keyboard input, or steal desktop focus.
- `scripts/android/` is limited to AVD provisioning, APK install/reset,
  hierarchy/screenshot/logcat capture, and diagnostics. It is not a gameplay
  driver and must not grow a second runtime controller.
- Preserve semantic IDs/accessibility labels, deep links, deterministic seeds,
  versioned game/scoring metadata, structured diagnostics, and safe
  development-only fixture controls so ARTEMIS can drive observable app state.
- The offline runtime-QA contract validator remains a deterministic repository
  gate; external ARTEMIS traces are evidence but are not copied into Git.

## Day and night modes

### Day mode

Prioritize workstation coexistence:

- up to 7 coder agents when useful
- one emulator
- restrained expensive build/test concurrency
- light risk-based validation after waves
- no host-input interference

### Night mode

May use more CPU/RAM and heavier validation. Still default to one emulator until evidence proves multiple emulators are beneficial.

The user explicitly selects the mode; never infer it from the clock.

## Validation model

Normal post-wave validation is risk-based, not exhaustive.

Use `.agent/IMPACT_MAP.md` to map changed areas to required checks. Shared Game SDK changes should exercise representative canary games rather than the entire eventual catalog.

Critical/High regressions block the next feature wave, including:

- app does not build/start
- major normal workflow crash
- data loss/corruption
- progression/currency corruption
- backup/restore corruption
- major existing feature unusable
- serious sync-integrity failure
- meaningful security issue

Medium/Low findings may be documented into durable debt/backlog without derailing the active campaign.

Never fake green. If a required check cannot run, record `NOT VALIDATED` or `BLOCKED`, not `PASS`.

Quarantine only understood non-blocking flakes with documented closure criteria; arbitrary sleeps/timers in `apps/mobile/tests/**` are rejected by `apps/mobile/eslint.config.js`.

## QA instrumentation requirements

Design for autonomous observability and reproducibility:

- stable semantic IDs/test IDs
- deterministic RNG seeds
- injectable/test clock where date/time matters
- fixture/state injection
- fast force-win/force-loss/timeout paths where safe
- structured logs/diagnostics
- failure screenshots
- game/scoring/generator version metadata
- recent automation action trace when practical

Dangerous QA controls must be disabled/unavailable in production builds.

## Architecture rules

- React Native + Expo + TypeScript is the preferred stack unless a documented ADR demonstrates a serious blocker; SQLite is canonical local persistence.
- Offline-first network bans, deterministic RNG (`createRng` across games, SDK, and core domain engines), pure game-logic wall-clock bans (`Date.now()`/`new Date()`), canonical `expo-sqlite` adapter boundaries, `@typescript-eslint/no-explicit-any`, `no-console`, ADR-0008 Skia bans, alias + relative module boundaries (`guardrails/module-boundaries`), and zero-sleep test rules are enforced deterministically by `apps/mobile/eslint.config.js`, `apps/mobile/plugins/eslint-guardrails.js`, and `scripts/validate-offline.mjs`.
- For mobile-specific navigation (5-tab Brio shell), the 94-game classic/studio catalog layouts, cover-artwork wiring, and Windows-safe mobile commands, see `apps/mobile/AGENTS.md`.
- Do not introduce Swift/Kotlin native modules without demonstrated need and an ADR for substantial native architecture.
- Maximize independently editable modules and minimize shared-file hotspots to support swarm development.
- Generated registries/indexes/types must be deterministic and generated, not hand-maintained; persistent formats and scoring/generator rules must be versioned.

## Major architecture changes

A subagent must not independently launch a major architectural rewrite outside its packet. Escalate to the orchestrator, write an ADR under `docs/adr/`, then proceed only if the change is consistent with the constitution.

## Dependencies

Agents may install/update dependencies autonomously when needed. Prefer stable/current compatible releases, not upgrade churn. Foundational dependency replacement requires an ADR.

Never commit secrets, provider keys, signing credentials, Supabase secrets, or tokens.

## Documentation/state discipline

After each meaningful swarm wave or major milestone:

- update `.agent/STATE.md`
- update `.agent/VALIDATION.md`
- update `.agent/CURRENT_CAMPAIGN.md` progress
- update `.agent/BACKLOG.md` / `.agent/KNOWN_ISSUES.md` if necessary
- add an ADR for consequential architecture changes
- commit and push coherent progress

Do not update durable state after every trivial edit; checkpoint at meaningful recovery boundaries.

## Deterministic Guardrails & No-Comment Discipline

- **No comment permission slips:** Never explain obvious code or justify workarounds with comments — refactor into clear names/types or fix the root cause. Single source of truth: `scripts/comment-policy.cjs` (shared by `scripts/validate-comments.mjs` and `apps/mobile/plugins/eslint-guardrails.js`).
- **Exact comment allowlist (count = 0):**
  - `// INVARIANT: <why>` and `// SAFETY: <why>` (max 3 consecutive lines, substantive explanation)
  - Line-scoped, reasoned directives: `// eslint-disable-next-line <rule> -- <reason>`, `// @ts-expect-error -- <reason>`, `/* istanbul ignore ... -- <reason> */`, `/// <reference ... />`
  - Auto-generated banners (`@generated`) and standard shebangs (`#!/usr/bin/env node`)
  - Exported public API JSDoc (`/** ... */` immediately preceding `export`) inside `apps/mobile/src/sdk/**`
- **Hard-banned escape hatches (zero budget everywhere):** `@ts-ignore`, `@ts-nocheck`, file- or block-wide `eslint-disable`, suppressing guardrail/security/boundary rules (`guardrails/*`, `no-restricted-*`, `no-eval`, `no-debugger`, `no-console`, `@typescript-eslint/no-explicit-any`), bare/unreasoned directives, raw `TODO`/`FIXME`/`HACK`/`XXX` (without a tracked ID like `TODO(campaign-NNN): ...`), and commented-out code.
- **Inverse Trust Pyramid (Prose → Lint):** When a mistake or review finding recurs, do **not** add another paragraph to `AGENTS.md`. Encode it as a deterministic rule in `apps/mobile/eslint.config.js` / `apps/mobile/plugins/eslint-guardrails.js` or a check in `scripts/check-fast.mjs` whose error message instructs agents on the exact fix, add a unit test in `apps/mobile/tests/unit/guardrails.test.ts`, and delete redundant prose.
- **Monotonic ratchet (`.agent/comment-budget.json`):** Every non-provenance file in the repo has a hard budget of `0`. Only untouched provenance-protected game challenge-identity files remain in `.agent/comment-budget.json`; CI rejects any manual budget increase via `COMMENT_BUDGET_BASE_REF`. After cleaning comments during a versioned gameplay edit, run `node scripts/validate-comments.mjs --ratchet` to lower the ceiling permanently. Do **not** edit untouched challenge-identity files purely for comment cleanup so `scripts/validate-provenance.mjs` stays honest.

## Success contract for a normal goal session

A successful continuation should normally leave:

- active campaign materially advanced or completed
- parallel work safely converged
- Critical/High regressions repaired
- appropriate light validation passed
- durable state synchronized
- `main` buildable/startable
- meaningful work committed and pushed
- no temporary worktrees/branches left behind
- blockers/remaining work explicitly recorded

## Cross-project UX, DX, and AX principles

Cut taglines, helper text and secondary labels. If a screen needs them to make sense, fix the layout.

Make the best decision that will elevate all three: the user experience (UX), developer experience (DX), and agent experience (AX) always, without breaking anything.
