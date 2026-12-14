# Brain Training — Agent Instructions

Canonical, vendor-neutral guide for coding agents working on `quantdale/brain-training` (offline-first React Native + Expo + TypeScript brain-training app for Android and iOS).

## Development Philosophy: Product First, Engineering Second

1. **Vision over prescription** — Deeply understand the desired player experience (fun, tactile, replayable, clear, and engaging) and exercise independent judgment rather than mechanically following exhaustive specs or checklists.
2. **Creative autonomy** — Think ambitiously, explore unconventional game mechanics and visual directions, and make bold creative and implementation decisions without waiting for routine approval.
3. **Exceptional design** — Reject generic, cookie-cutter, vibe-coded mobile UI. Research outstanding real-world references, establish a cohesive, distinctive visual identity for the app and individual games, and generate original assets wherever they elevate the experience. Cut taglines, helper text, and secondary labels—if a screen needs them to make sense, fix the layout.
4. **Experience over metrics** — Judge success by how genuinely fun, responsive, and polished the app feels to play, not by commit, test, game, component, or doc counts.
5. **Radical transformation** — Nothing in the existing implementation is sacred. Freely rewrite, replace, simplify, or remove inadequate games, screens, navigation, or SDK layers. Preserve valuable player outcomes and data safety, not legacy code.
6. **Product discovery before engineering hardening** — Build, play, critique, and refine the actual product rapidly. During isolated creative exploration, skip exhaustive planning docs, premature ADRs, OpenSpec ceremony, and full regression campaigns. Once an exceptional product direction is established, harden and qualify it without compromising its identity.
7. **Deep independent thinking** — Be relentlessly self-critical. Challenge your own design and gameplay decisions; never settle for technically passing but aesthetically or experientially mediocre results.
8. **Efficient autonomy** — Use available tools, reference libraries, image generators, skills, and parallel subagents opportunistically. Keep durable context lightweight to avoid context rot.
9. **Quality over quota conservation** — Do not compromise meaningful product quality to conserve available subscription usage.

*Scope judgment:* Apply bold transformation when designing or reimagining games and screens; keep routine bug fixes focused and proportionate. Elevate UX, DX, and AX together without breaking user data.

## Exploration vs. Production Hardening

- **Product discovery (isolated branches/worktrees):** Prototype, redesign, and iterate directly on gameplay, art direction, motion, and architecture. No mandatory 10-step startup ceremony, OpenSpec proposal, or ADR is required to explore or radically improve the product. Keep lightweight notes only where useful to prevent context rot.
- **Production integration & hardening (`main` / release):** Before integrating into `main` or running a user-requested hardening pass, reconcile durable state (`.agent/STATE.md`, `.agent/VALIDATION.md`), run `node scripts/validate-repo-state.mjs` and risk-based checks (`.agent/IMPACT_MAP.md`), repair any Critical/High regressions, and verify on-device/emulator behavior with ARTEMIS where relevant.

Only pause for user approval when genuinely required: credentials/payment, legal/store publication, destructive external actions, or an unresolved product/privacy trade-off.

## Essential Safeguards

- **Offline-first & data integrity:** Core gameplay, workouts, scoring, XP, ratings, currency (append-only ledger), and progress must work offline with SQLite as canonical local persistence. Version persistent formats and scoring/generator rules; do not silently corrupt existing user data or backups.
- **No unsupported medical claims:** Never claim to increase IQ, prevent dementia, or treat medical/cognitive conditions.
- **Host-interaction prohibition:** Routine automation must never hijack the user's desktop—no host mouse movement, global keyboard/mouse injection, foreground focus stealing, or desktop-coordinate clicking. Use ADB, emulator-local input, accessibility hierarchy, semantic IDs, and emulator screenshots.
- **Emulator & ARTEMIS QA:** Default to one dedicated Android emulator/AVD. Google ARTEMIS (external at `D:\Tools\artemis` — never clone/vendor into this repo) is the authoritative Android runtime QA controller; keep `scripts/android/` for provisioning and diagnostics only. Disable/strip dangerous QA fixture controls in production builds.
- **Truthful validation:** Never fake green. Record unavailable checks as `NOT VALIDATED` or `BLOCKED`, never `PASS`. Do not hide flaky tests with blind retries, arbitrary sleeps, or disabling.
- **Secrets hygiene:** Never commit secrets, provider keys, signing credentials, Supabase keys, or tokens, and never print them in logs, traces, or messages.
- **Git & branch protection:** `main` is protected (required CI checks, no force-push, no deletion). Do not autonomously force-push `main`; clean up temporary worktrees/branches when done.

## Architecture & Tooling Reference

- **Stack:** React Native + Expo + TypeScript (`apps/mobile/AGENTS.md` links exact Expo v57 docs), SQLite local persistence, Skia where richer 2D rendering helps. Each game is a self-contained module plugging into the shared Game SDK.
- **Parallel work:** Partition write ownership cleanly across subagents (up to 7 concurrent coders); converge shared hotspots (package manifests, registries, schemas, global config) in one place.
- **Key validation commands:**
  - `node scripts/validate-repo-state.mjs`
  - `cd apps/mobile && npm run typecheck && npm run test:ci && npm run lint`
  - `node scripts/generate-game-registry.mjs --check`
- **Living docs:** `ONBOARDING.md` (machine/iOS/Android setup), `docs/PROJECT_CONSTITUTION.md` (product baseline & safeguards), `docs/ARCHITECTURE.md`, `docs/GAME_SDK.md`, and `.agent/` (for active campaign/hardening state when applicable). Code and Git history always outrank chat memory.
