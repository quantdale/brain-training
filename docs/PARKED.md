# Brain Training — Operational Status (VALIDATED — 2027-01-01, post-Campaign 091)

> **Status: VALIDATED (2027-01-01, post-Campaign 091).**
> Campaign `091-adaptive-ui-refinement` is complete (`GOVERNANCE.activeCampaign = null`). [Verification](../.agent/VALIDATION.md) covers local checks, responsive Expo Web journeys and native bundle exports, not native runtime qualification.
> Proposed Campaign 2 (IA Consolidation, Warm Retention & Inclusivity) remains deferred awaiting explicit owner authorization.

This file is the single entry point for current operational status. It supersedes earlier 2026-12-15 parking and 2026-12-08 Atelier freeze notes wherever they disagree.

## Owner-Locked Product Decisions (2026-12-21)

1. **Brand & Creative Direction:** Direction B — Curated Tactile Game-World (**Brio**: keep Monument Valley gouache art & isometric fortress mark; drop RPG jargon and F2P bribe bloat).
2. **Catalog Strategy:** Staged prune **43 → 30** shipped in Campaign 1C (3 merges + 10 retirements preserved via `apps/mobile/src/registry/retired.ts`), with a tighter ~20–22 flagship review deferred until before Campaign 3.
3. **Navigation, Blitz & Domains:** Current shipped baseline keeps the 5-tab Brio shell (`Quest · Blitz · Worlds · Atlas · Camp`) across 8 realms (with gratuitous `Attention` secondary tags removed). Target 3-tab IA collapse (`Today · Games · Progress`), Settings gear, and demoted Blitz are deferred to **proposed Campaign 2**.
4. **Motivation & Collectibility:** Real Adaptive staircases, Mastery stars, Peak-End results, Compassionate Rhythm (3 AM UI rollover + earned Grace Day), and Day-1 Golden Trio shipped in Campaign 1B. Full Warm Keepsakes + Daily Stamp Archive and coin/XP/cosmetic UI removal remain deferred to **proposed Campaign 2**.

## What `main` is (Verified Campaign 1 Baseline)

| Area | Current verified implementation |
| --- | --- |
| Visual identity | Illustrated "living world" (Monument Valley × Two Dots × Alto's Odyssey DNA), Daylight + Starlight (dark) worlds, unified fortress PNG/adaptive/mipmap/splash icon set, WCAG AA ≥ 4.5:1 CTAs & dock, OS Reduce Motion support |
| Navigation | 5-tab floating dock: **Quest · Blitz · Worlds · Atlas · Camp** (RN Fabric rounded active pill fix, inactive-tab animation pause) |
| Catalog | **94 active games** across 8 realms (**22 classic + 72 studio**, expanded +16 in Campaign 088, +32 in Campaign 089, and +16 in Campaign 090) + **20 append-only retired tombstones** in `src/registry/retired.ts` (7 historical + 13 Campaign 081 merges/retirements) |
| Gameplay & progression | Shared `sdk/adaptive.ts` staircases across all Studio & adaptive games, live `challengeRating` persistence, Rating v2 ceiling/inactivity fixes, canonical `Skill Rating` on Atlas, free V4 Workout Shuffle, Quick (2) / Classic (4) toggle, real `computeMastery()` stars, multi-leg Quest Packs, Day-1 Golden Trio, persistent seen-items LRU (`sdk/seen-items.ts` + bootstrap storage), CVD symbols on Color Stroop |
| Worlds | Responsive 2/3/4-column cartridge tile grid; 94 generated covers (1,030.8 KB); short press = play; 1-tap `44×44` info button + `accessibilityActions` + 450ms hold preview modal; wired Favorites filter |
| Code location | Game-world UI under `apps/mobile/src/brio/` (internal folder name; product name **Brain Training**); artwork in `apps/mobile/assets/world/` and `apps/mobile/assets/game-covers/` |
| Persistence | Canonical SQLite (Schema v16); Web persists snapshots to IndexedDB via `expo.web.ts` (Emscripten `sqlite3_deserialize` ABI fixed, fail-closed restore, FK parity, sync-throw cache fix) + browser Blob/file-picker backup transport |
| Web preview | `https://brain-training-mu.vercel.app` — Vercel project `quantdales-projects/brain-training`, **Vercel Authentication (SSO) protected**, personal evaluation only (not re-deployed during parking closeout) |

Key Campaign 1 commits: `aeb3869f` Phase 1A → `f49b8036` Phase 1B → `e0ac60bc` Phase 1C → Campaign 1 closeout & parking commit.

## Verification status (2026-12-21 Campaign 1 Closeout)

See [`.agent/VALIDATION.md`](../.agent/VALIDATION.md) for the exact command outputs and suite/test counts from the final closeout run.

| Check | Status |
| --- | --- |
| Local static & repo gates (`check-fast.mjs --all --scripts-tests`, `typecheck`, `lint`, `eslint jest plugins scripts`, `openspec validate --all --strict`, `validate-provenance`, `validate-jest-signal`, `validate-dependency-audit`) | **PASS** (local; hosted GitHub Actions verification follows push) |
| Full Jest suite + 6 coverage floors (`db`, `data-portability`, `workout`, `rating`, `quests`, plus host/engagement/tutorial suites) | **PASS** (all active suites green; `jest-skip-allowlist.json` calibrated honestly for the 30-game catalog) |
| Expo Web export (`npx expo export --platform web`) + live Playwright browser checks (`390×844` & `360×640`) | **PASS** — 0 console/WASM errors, full workout + IndexedDB reload verified |
| Native Android AVD (`change7api35`, API 35 x86_64 headless, `app-release.apk`) | **PASS** — cold launch `3571ms`, 0 crashes / 0 `FATAL EXCEPTION`s across all 5 tabs + gameplay |
| Native iOS (simulator or physical) | **NOT VALIDATED** |
| TalkBack / VoiceOver, physical ARM64/iOS 60/120 FPS, real physical audio & haptics | **NOT VALIDATED** |
| External ARTEMIS LLM journeys | **BLOCKED** — external `D:\Tools\artemis\.env` `openai` key returns `401` (outside repo; untouched) |
| Codex headless review (`gpt-6.3-astra`, high, read-only) | **INCOMPLETE / BLOCKED** — OpenAI workspace credits exhausted mid-round 1 (see [reviews/2026-12-14-codex-review](reviews/2026-12-14-codex-review/README.md)) |
| Production / store readiness | **NOT QUALIFIED** |

## Outstanding limitations & deferred items

1. **Native iOS, TalkBack/VoiceOver, and physical-device audio/haptics are NOT VALIDATED.** Campaign 1 established Expo Web and Native Android AVD (`change7api35`) ground truth only.
2. **Unified 3 AM DB daily-calendar rollover is deferred.** Compassionate Rhythm uses a 3 AM rollover in the rhythm layer, while underlying DB daily-calendar queries still use calendar midnight until proposed Campaign 2.
3. **Proposed Campaign 2 scope is NOT started.** 3-tab IA collapse (`Today · Games · Progress`), Settings gear + demoted Blitz, Warm Keepsakes + Daily Stamp Archive (coin/XP/cosmetic UI purge), Color Stroop Guided Practice CVD symbols, `360×640` Atlas `Language` pill polish, and ambient animation `uiautomator` idle behavior remain explicitly proposed-only awaiting owner approval.
4. **External ARTEMIS LLM journeys & Codex review remain externally BLOCKED.** Do not cite the partial 2026-12-14 Codex review as qualification.
5. **Asset/bundle size is not yet optimized.** World artwork JPGs remain 0.5–0.9 MB each; web bundle optimization is deferred.
6. **Public repo vs proprietary constitution (audit finding DD-001):** The owner explicitly authorized keeping this repository public.

## Archived branches (tags on `origin`)

On 2026-12-15 every non-`main` branch was deleted locally and remotely, after
its tip was preserved as an annotated tag:

| Tag | Former branch | Notes |
| --- | --- | --- |
| `archive/brio-reboot` | `experiment/brio-reboot` | Fully merged into `main` (fast-forward) |
| `archive/cortex-prism-reboot` | `experiment/cortex-radical-reboot` | Ancestor of `main`; PRISM/CORTEX history |
| `archive/sparkmind-wonderland` | `reboot/sparkmind-wonderland` | Abandoned alternative reboot; **not** merged |
| `archive/product-first-philosophy` | `docs/product-first-philosophy` | Unmerged AGENTS.md/CLAUDE.md/ONBOARDING rewrite; **not** merged. Review it when resuming |
| `archive/fix-save-new-backups` | `fix/save-new-backups` | Already merged into `main` |

To restore one: `git checkout -b <name> archive/<tag>`.

## Preserved but not in Git (local machine only)

- `docs/audits/2026-12-07-due-diligence/` — untracked due-diligence audit drafts
- `docs/redesign/2026-12-08-atelier-plan/mockups/*.jpg` — Atelier mockups (checksums in `ASSET_MANIFEST.md`)
- `qa-artifacts/brio-codex-review/` — raw Codex event stream and review screenshots
- `local-archive/qa-user-data-and-review-records-2026-12-15.zip` — every SQLite snapshot and backup JSON pulled from emulators during QA campaigns, plus the raw Codex records. These were extracted before the disposable QA runs were deleted
- `apps/mobile/android/app/debug.keystore` — the generated native project skeleton is kept so emulator installs keep the same signature and on-device app data survives

These paths are listed in `.git/info/exclude` so the working tree reads clean.

## Resumption procedure

1. Owner explicitly authorizes resuming development (e.g. approving **proposed Campaign 2**). Start a fresh agent session in this repo.
2. `git checkout main && git pull --ff-only`, then `git status` (should be clean).
3. `cd apps/mobile && npm ci` (if `node_modules` is absent or stale; Node 22 per `.nvmrc`).
4. `node scripts/check-fast.mjs` (verifies terminal governance state and all 12 hermetic repo gates).
5. Read this file, `.agent/STATE.md`, `.agent/VALIDATION.md`, and `.agent/KNOWN_ISSUES.md`.
6. Open a new OpenSpec change and update `.agent/GOVERNANCE.json` + `.agent/task-ownership.json` only after explicit owner approval of the next campaign scope:
   - a. **Proposed Campaign 2 (IA Consolidation, Warm Retention & Inclusivity):** 3-tab collapse, Warm Keepsakes & Daily Stamp Archive, unified 3 AM DB calendar, Color Stroop Guided Practice CVD symbols, Atlas small-screen polish.
   - b. **Native qualification:** Physical Android ARM64, iOS simulator/device, TalkBack/VoiceOver, real hardware audio/haptics.
   - c. **Asset/bundle optimization & optional ARTEMIS/Codex reruns** once external provider credentials/credits are restored by the owner.
7. To refresh the web preview after owner-approved changes: from the repo root, `node scripts/deploy-web-preview.mjs`.
