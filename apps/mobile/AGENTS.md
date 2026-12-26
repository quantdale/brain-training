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

**Test surface note (`src/app/__tests__/` vs `src/brio/__tests__/`):**
- Active Brio tests live in both `src/brio/__tests__/` (`journal-read-state.test.tsx`, `responsive-controls.test.tsx`) and `src/app/__tests__/`, where all suites (including `app-shell.test.tsx` and `home-*`) are reconciled with the 5-tab Brio shell and pass locally.

## 46-Game Catalog & Dual Module Layouts

All 46 active games under `src/games/<id>/` conform to the shared Game SDK (`docs/GAME_SDK.md`) using one of two module layouts (20 retired/merged games are preserved as append-only tombstones in `src/registry/retired.ts`):

- **22 classic games:** `difficulty.ts`, `generator.ts`, `reducer.ts`, `scoring.ts`, `session.ts`, `types.ts`, `versions.ts`, `game.json`, `index.ts`, `screen.tsx` (plus optional `content/` and `components/`).
- **24 studio games:** `engine.ts`, `game.json`, `index.ts`, `screen.tsx`, `versions.ts`, persisting completed runs via `src/components/game-host/studio-persist.ts` (8 original studio games + 16 Campaign 088 games: `memory-digit-span`, `memory-card-flip`, `attention-dual-signal`, `attention-trail-connect`, `speed-parity-dash`, `speed-arrow-reflex`, `math-fraction-compare`, `math-make-sum`, `language-synonym-snap`, `language-analogy-bridge`, `logic-balance-scale`, `logic-truth-knights`, `flexibility-number-letter`, `flexibility-simon-arrow`, `spatial-cube-net`, `spatial-block-count`).

**Versioning & provenance enforcement (all 46 active games):**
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
   npm --prefix apps/mobile run test:ci -- src/sdk/__tests__/catalog-contracts.test.ts src/sdk/__tests__/catalog/registry-membership.test.ts src/test-utils/__tests__/catalog-structure.test.ts src/components/game-host/__tests__/catalog-persistence-matrix.test.tsx --no-coverage
   npm --prefix apps/mobile run test:ci -- src/components/discovery/__tests__/game-cover-artwork.test.tsx src/components/discovery/__tests__/game-identity.test.tsx --no-coverage
   ```

   - **Hardcoded catalog-size pins (update only when adding/removing a game):** `src/sdk/__tests__/catalog/registry-membership.test.ts`, `src/components/discovery/__tests__/game-identity.test.tsx`, `src/components/discovery/__tests__/game-cover-artwork.test.tsx`.
   - **Catalog validation suites:** `src/sdk/__tests__/catalog-contracts.test.ts`, `src/sdk/__tests__/catalog/registry-membership.test.ts`, `src/test-utils/__tests__/catalog-structure.test.ts`, `src/components/game-host/__tests__/catalog-persistence-matrix.test.tsx`, `src/components/discovery/__tests__/game-cover-artwork.test.tsx`, `src/components/discovery/__tests__/game-identity.test.tsx`.
   - **Current baseline note (2026-12-27, post-Campaign 088):** All 46 active game covers (`generate-covers.mjs --check`, 543 KB total) and all 6 catalog/discovery Jest suites (`catalog-contracts`, `registry-membership`, `catalog-structure`, `catalog-persistence-matrix`, `game-cover-artwork`, `game-identity`) are green locally.

## Fast Local Commands & Windows Notes

Run from the repository root unless noted (Node 22 per `.nvmrc`):

```bash
node scripts/check-fast.mjs                                # 12 hermetic repo validators (~1.2s)
node scripts/check-fast.mjs --file <path> --test           # impact plan + ESLint + colocated Jest
npm --prefix apps/mobile run typecheck                     # incremental tsc --noEmit (~4.9s warm)
npm --prefix apps/mobile run test:ci -- <testPath> --no-coverage
npm --prefix apps/mobile run lint                          # expo lint (app source tree)
```

- **Windows ESLint warning:** Never run `npx --prefix apps/mobile eslint <path>` from the repository root — ESLint resolves its flat config against the root CWD and fails. Always use `node scripts/check-fast.mjs --file <path>` or run ESLint from inside `apps/mobile/`:
  ```bash
  cd apps/mobile && npx eslint <path>
  cd apps/mobile && npx eslint jest plugins scripts
  ```

---

Expo SDK 57 reference: https://docs.expo.dev/versions/v57.0.0/
