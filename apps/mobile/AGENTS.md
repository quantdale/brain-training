# Mobile App Agent Guide (`apps/mobile`)

Local engineering map for the Expo / React Native mobile app. Read root `AGENTS.md` and `docs/PARKED.md` first for repository governance and operational status.

## 5-Tab Brio UI & Navigation Map

`src/app/(tabs)/_layout.tsx` mounts `AppTabs` from `src/components/app-tabs.tsx`, which renders the floating `GameFloatingDock` above the Daylight/Starlight world backdrop (`src/brio/`). Each tab route file is a 1-line re-export into `src/brio/screens/`:

| Route wrapper | Implementation file | Exported component | Visible tab label | `testID` |
| --- | --- | --- | --- | --- |
| `src/app/(tabs)/index.tsx` | `src/brio/screens/today-screen.tsx` | `BrioTodayScreen` | **Quest** | `tab-home` |
| `src/app/(tabs)/flow.tsx` | `src/brio/screens/blitz-screen.tsx` | `BrioBlitzScreen` | **Blitz** | `tab-flow` |
| `src/app/(tabs)/games.tsx` | `src/brio/screens/games-screen.tsx` | `BrioGamesScreen` | **Worlds** | `tab-games` |
| `src/app/(tabs)/progress.tsx` | `src/brio/screens/stats-screen.tsx` | `BrioStatsScreen` | **Atlas** | `tab-progress` |
| `src/app/(tabs)/profile.tsx` | `src/brio/screens/you-screen.tsx` | `BrioYouScreen` | **Camp** | `tab-profile` |

Non-tab stack routes live directly under `src/app/` (e.g. `game/[id].tsx`, `game-detail/[id].tsx`, `rewards.tsx`, `data-management.tsx`).

**Key Brio shell modules (`src/brio/`):**
- `theme.ts` — Daylight/Starlight world palette & typography (`useBrioTheme`, `BrioFonts`)
- `components.tsx` — shared illustrated world backdrop & tactile controls (`WorldBackdrop`, `TactileButton`)
- `data.ts` & `journal-read-state.tsx` — progression refresh (`useBrioJournal`) & retryable error UI (`BrioJournalReadState`)
- `game-cartridge-tile.tsx`, `game-preview-modal.tsx`, `game-previews.tsx`, `artwork.ts` — Worlds tile grid, hold-to-preview modal, live previews, and realm artwork

## 94-Game Catalog & Dual Module Layouts

All 94 active games under `src/games/<id>/` conform to the shared Game SDK (`docs/GAME_SDK.md`) using one of two module layouts (20 retired/merged games are preserved as append-only tombstones in `src/registry/retired.ts`):

- **22 classic games:** `difficulty.ts`, `generator.ts`, `reducer.ts`, `scoring.ts`, `session.ts`, `types.ts`, `versions.ts`, `game.json`, `index.ts`, `screen.tsx` (plus optional `content/` and `components/`).
- **72 studio games:** `engine.ts`, `game.json`, `index.ts`, `screen.tsx`, `versions.ts`, persisting completed runs via `src/components/game-host/studio-persist.ts` (8 original studio games + 16 Campaign 088 games + 32 Campaign 089 games + 16 Campaign 090 games across all 8 cognitive realms).

**Versioning & provenance enforcement (all 94 active games):**
- `game.json` defines `gameVersion`, `generatorVersion`, and `contentVersion`.
- `versions.ts` exports `SCORING_VERSION` and `versionToNumber` (delegating to `packVersion` in `@/sdk`).
- `node scripts/validate-provenance.mjs --check` verifies packed SQLite version integers catalog-wide and enforces version bumps whenever challenge-identity files change (classic `generator.ts`, `difficulty.ts`, `scoring.ts`, `content/*`, `content-validation.ts`; studio `engine.ts`; plus any local transitive imports inside the game directory).

## Mini-Game Metadata & Cover Artwork Wiring Checklist

Follow this exact order when adding or updating a mini-game's metadata or cover art:

1. **Game module sources:** update `src/games/<id>/{game.json,versions.ts,index.ts}` (and gameplay code).
2. **Discovery identity:** add/update the game entry in `src/components/discovery/game-identity.tsx`.
3. **Brio Worlds preview:** add/update the live preview in `src/brio/game-previews.tsx` (and `src/brio/artwork.ts` if custom world/realm artwork mapping is needed).
4. **Cover scene definition:** add/update the scene in the matching domain script:
   - `scripts/artwork/memory-attention-speed.mjs`
   - `scripts/artwork/math-language-logic.mjs`
   - `scripts/artwork/spatial-flexibility.mjs`
5. **Run generators (from repo root):**
   - `node scripts/generate-game-registry.mjs` → emits `src/registry/registry.generated.ts`.
   - `node scripts/artwork/generate-covers.mjs` → emits:
     - `assets/game-covers/<id>.png`
     - `assets/game-covers/inventory.json`
     - `src/components/discovery/game-cover-artwork.generated.ts`
     - `openspec/changes/078-game-cover-visual-identities/evidence/{contact-sheet-light.png,contact-sheet-dark.png,cover-key.json,MECHANIC_MATRIX.json}`
6. **Verify:**
   ```bash
   node scripts/generate-game-registry.mjs --check
   node scripts/artwork/generate-covers.mjs --check
   node scripts/validate-provenance.mjs --check
   ```

## Deterministic ESLint Guardrails & Monotonic Ratchets

`apps/mobile/eslint.config.js` and `apps/mobile/plugins/eslint-guardrails.js` (sharing `scripts/comment-policy.cjs` with `scripts/validate-comments.mjs`) deterministically enforce the comment allowlist, escape-hatch and guardrail-suppression bans, `@typescript-eslint/no-explicit-any`, `no-console`, offline-first network bans, deterministic RNG (`createRng` across games, SDK, and core domain engines), pure game-logic wall-clock bans (`Date.now()`/`new Date()`), canonical `expo-sqlite` adapter boundaries, ADR-0008 Skia bans, full-`src/` `guardrails/module-boundaries` DAG, `guardrails/no-raw-timers` (`.agent/timer-budget.json`), `guardrails/no-raw-use-effect` (`.agent/effect-budget.json` — use `useStudioReducer`/`useStudioSessionFinalize`/`useStudioFeedbackMotion`/`useStudioTutorialAutoOpen`/`useWebKeydown` from `@/components/game-host`), and zero-sleep test rules — regression-tested in `apps/mobile/tests/unit/guardrails.test.ts`. Run `node scripts/validate-comments.mjs --ratchet` or `node scripts/validate-guardrail-budgets.mjs --ratchet` after burning down legacy debt.

## Fast Local Commands & Windows Notes

Run from the repository root unless noted (Node 22 per `.nvmrc`):

```bash
node scripts/check-fast.mjs                                # 17 hermetic repo validators (19 with --all)
node scripts/check-fast.mjs --file <path>                  # impact plan + comment check + targeted ESLint
node scripts/validate-comments.mjs --ratchet               # permanently lower .agent/comment-budget.json after cleanup
node scripts/validate-guardrail-budgets.mjs --ratchet      # permanently lower .agent/timer-budget.json & .agent/effect-budget.json
npm --prefix apps/mobile test                              # Tier 1 fast inner-loop suite (incl. all-94-game PBT)
npm --prefix apps/mobile run test:smoke                    # Tier 2 milestone smoke suite (SQLite/backup)
npm --prefix apps/mobile run typecheck                     # incremental tsc --noEmit (~4.9s warm)
npm --prefix apps/mobile run lint                          # expo lint + local ESLint guardrails
```

Use **Tier 1** (`npm --prefix apps/mobile test`) for iterative development loops and **Tier 2** (`npm --prefix apps/mobile run test:smoke`) plus production build (`npm --prefix apps/mobile run build:web`) for milestone sign-off.

- **Windows ESLint warning:** Never run `npx --prefix apps/mobile eslint <path>` from the repository root — ESLint resolves its flat config against the root CWD and fails. Always use `node scripts/check-fast.mjs --file <path>` or run ESLint from inside `apps/mobile/`:
  ```bash
  cd apps/mobile && npx eslint <path>
  cd apps/mobile && npx eslint plugins scripts
  ```

---

Expo SDK 57 reference: https://docs.expo.dev/versions/v57.0.0/
