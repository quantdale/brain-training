# Brain Training — Operational Status (RESUMED 2026-12-21)

> **Status: ACTIVE — Campaign `081-daily-ritual-trust-rescue` (Day Mode).**
> Resumed on **2026-12-21** by explicit owner directive following the Product
> Rediscovery & Development Roadmap review.

### Owner-Locked Product Decisions (2026-12-21)

1. **Brand & Creative Direction:** Direction B — Curated Tactile Game-World (**Brio**: keep Monument Valley gouache art & isometric fortress mark; drop RPG jargon and F2P bribe bloat).
2. **Catalog Strategy:** Staged prune **43 → 30** in Campaign 1C (10 retirements + 3 merges via `retired.ts` tombstones), then revisit a tighter ~20–22 flagship cut before Campaign 3.
3. **Navigation, Blitz & Domains:** Target 3 tabs (`Today · Games · Progress`) + Settings gear and demote Blitz to a wired sprint (IA collapse in Campaign 2); keep 8 realms in Campaign 1 while stripping `Attention` secondary-tag skew (revisit 6-Pillar Hexagon pre-v1.0).
4. **Motivation & Collectibility:** Warm Keepsakes + Daily Stamp Archive (Compassionate Rhythm & real Mastery stars in Campaign 1B; full coin/XP/cosmetic UI purge & archive in Campaign 2).
5. **Active Campaign:** Full Campaign 1 (`081-daily-ritual-trust-rescue`, Phases 1A + 1B + 1C) in **Day Mode**.

---

## Historical Parking Record (2026-12-15 — Superseded by 2026-12-21 Resumption)

This file is the single entry point for the parked state. It supersedes the
2026-12-08 Atelier freeze notes wherever they disagree.

## What `main` is

`main` contains the **Brain Training game-world implementation**: the
experimental line from `experiment/brio-reboot`, fast-forwarded into `main` on
2026-12-15. It replaces the Atelier (`081`–`087`) UI as the canonical product.

| Area | Current implementation |
| --- | --- |
| Visual identity | Illustrated "living world" (Monument Valley × Two Dots × Alto's Odyssey DNA), Daylight + Starlight (dark) worlds, animated `WorldBackdrop`, 3D `TactileButton`s |
| Navigation | Floating dock: **Quest · Blitz · Worlds · Atlas · Camp** |
| Catalog | **43 games** across 8 realms (35 prior + 8 added: Prism Sort, Brevity Trim, Deal Hunter, Echo Pulse, Fourfold Links, Current Match, Beacon Drift, Mirror Mosaic) |
| Worlds | Responsive 2/3/4-column cartridge tile grid; hover live previews; short press = play, ~1 s hold = preview modal that expands from the tile |
| Code location | New UI under `apps/mobile/src/brio/` (internal folder name only; product name is **Brain Training**); artwork in `apps/mobile/assets/world/` |
| Persistence | SQLite unchanged in principle; web build persists SQLite snapshots to IndexedDB (`expo.web.ts`) |
| Web preview | `https://brain-training-mu.vercel.app` — Vercel project `quantdales-projects/brain-training`, **Vercel Authentication (SSO) protected**, personal evaluation only |

Key commits: `e4fded37` reboot → `01dabe95`/`a47fa628`/`8b83c087` review
remediation → `743c75ae` game-world overhaul → `c668ba76` Vercel deploy →
`1aaf0e8e` 43 games → `33bbd387` Worlds tile grid → parking commit.

## 2026-12-21 Engineering Stabilization & Closeout

> **Product development remains PARKED.** No new product features, UI redesigns, or production deployments were added.

All previously blocking engineering regressions recorded at `40af8eaa`/`7113fe7d` have been resolved and verified green locally:

- **Resolved regressions:** added `versions.ts` provenance and cover artwork scenes for all 8 studio games (43/43 covers); repaired CLI contract validators, TypeScript errors, 188 ESLint errors / 7 warnings, and all 39 failing Jest suites (stale Atelier tests reconciled to the 5-tab Brio shell, 35→43 catalog count pins, and Manrope `'500'` `fontWeight` usages).
- **Local verification (green):** Jest 701 suites (697 passed / 4 allowlisted skip / 0 failed; 7,866 passed / 5 allowlisted skip / 0 failed), `generate-covers --check` 43/43, `typecheck` 0 errors, `lint` & `eslint jest plugins scripts` 0 errors / 0 warnings, `check-fast --all` 14/14, `openspec@1.9.0` 221/221, and 20/20 Node script test suites (354 pass). Hosted GitHub Actions confirmation is pending push.

## Verification status (2026-12-15 parking record — local engineering gates superseded on 2026-12-21)

| Check | Status |
| --- | --- |
| Codex headless review (`gpt-6.3-astra`, high, read-only) | **INCOMPLETE / BLOCKED** — OpenAI workspace ran out of credits mid-round 1. See [reviews/2026-12-14-codex-review](reviews/2026-12-14-codex-review/README.md) |
| Independent read-only source audits | Approve, but **only up to `8b83c087`** |
| Source audit of `743c75ae`…`33bbd387` | **NOT DONE** |
| Expo web export + live browser checks (393×852, 1100×820, light/dark) | Done on the experimental commits, browser only |
| Automated tests / lint / typecheck during the experiment | **NOT RUN** (owner directive). Jest suites written for the Atelier UI are expected to be stale or failing |
| Hosted CI (4 required workflows) at the parking SHA | **FAIL** at `40af8eaa`. The provenance validator rejects the 8 new games (8 errors across 43), which stops App CI and both native build smokes before they compile. Repository Integrity `cli-contracts` also fails, as it already did at `9bbcb53e`. Left unrepaired by owner directive (no stabilization). The push used the documented admin bypass |
| Native Android (emulator or physical) of the new UI | **NOT VALIDATED** |
| iOS (simulator or physical) | **NOT VALIDATED** |
| TalkBack / VoiceOver, 60/120 FPS hardware, real haptics/SFX | **NOT VALIDATED** |
| Production / store readiness | **NOT QUALIFIED** |

## Known limitations

1. Codex review incomplete. Do not cite it as qualification.
2. No source audit after `8b83c087`.
3. ~~Test suite, lint and typecheck have not been reconciled with the new UI. Hosted CI is **red**; the first blocker is missing provenance metadata for the 8 new games.~~ **Resolved locally (2026-12-21):** provenance, 43/43 covers, Jest (701 suites), ESLint, TypeScript, CLI contracts, and OpenSpec are green locally; hosted GitHub Actions verification is pending push.
4. Native-device qualification of the game-world UI is outstanding on both platforms.
5. World artwork JPGs are 0.5–0.9 MB each; the web entry bundle is ~4.8 MB. Not optimized.
6. External ARTEMIS LLM journeys are still blocked by the `401` provider key in `D:\Tools\artemis\.env` (outside the repo; untouched).
7. `.agent/GOVERNANCE.json` still names `080-native-product-quality` as `ACTIVE`. This is only because `validate-repo-state.mjs` accepts nothing else. It is **not** an authorization to work.
8. The repository is public while the constitution says proprietary (audit finding DD-001). The owner explicitly authorized publishing this source and artwork.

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

1. Owner explicitly says to resume. Start a fresh agent session in this repo.
2. `git checkout main && git pull --ff-only`, then `git status` (should be clean).
3. `cd apps/mobile && npm ci` (`node_modules` was left on disk at parking but will be stale; reinstall).
4. `node scripts/validate-repo-state.mjs`.
5. Read this file, then `.agent/STATE.md` (top section) and `.agent/KNOWN_ISSUES.md`.
6. Decide the first campaign with the owner. Natural candidates, in order:
   - a. *(Completed locally 2026-12-21; confirm hosted CI green after push)* Provenance for the 8 studio games, 43/43 covers, Jest/ESLint/typecheck reconciliation, and CLI contracts.
   - b. Native Android qualification of the new UI (Release build on the dedicated AVD, then physical ARM64), then iOS.
   - c. Rerun the Codex review once credits exist (owner decision; do not buy credits autonomously):
     `"<prompt>" | & "C:\Program Files\WindowsApps\OpenAI.Codex_<ver>\app\resources\codex.exe" exec --ephemeral -s read-only -m gpt-6.3-astra -c 'model_reasoning_effort="high"' -`
   - d. Asset/bundle size optimization.
7. To refresh the web preview after changes: from the repo root, `node scripts/deploy-web-preview.mjs`. It links the project, builds on Vercel, and re-points the protected alias.
