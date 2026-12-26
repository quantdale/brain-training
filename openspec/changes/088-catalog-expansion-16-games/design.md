# Design — Campaign 088: 16-Game Studio Expansion

## Architecture

All 16 new modules implement the canonical **Studio layout** under `apps/mobile/src/games/<id>/`:
- `game.json`: manifest validated by `parseGameDefinitionJson` with non-null `generatorVersion`, `hasTutorial: true`, `sdkVersion: "0.1.0"`.
- `versions.ts`: exports `SCORING_VERSION = '1.0.0'` and `versionToNumber` delegating to `packVersion`.
- `engine.ts`: pure deterministic game engine, `difficultyConfigFor(level)` covering all 5 levels (`easy | normal | hard | expert | adaptive`), dynamic adaptive staircase using `@/sdk` (`createStaircaseState`, `stepStaircase`, `computeAdaptiveChallengeRating`), exhaustive reducer (`assertExhaustive`), and normalized scoring `[0, 1]`. Curated verbal games (`language-synonym-snap`, `language-analogy-bridge`) integrate `@/sdk` `seen-items` LRU decks.
- `screen.tsx`: Brio-themed tactile React Native + SVG screen wired to `<GameHost>`, `useGameSession`, `useSafeBack('/games')`, `<TutorialFrame>`, `<QaPanelShell>` (behind `isDevBuild()` + `assertDevOnly()`), `<GameResults>`, and `persistStudioGameSession` with live `challengeRating` and stale-completion guards.
- `index.ts`: exports `default`, frozen `gameDefinition`, and `* from './engine'`.
- `__tests__/engine.test.ts` & `__tests__/screen.test.tsx`: deterministic generation, solvability, adaptive staircase progression, tutorial completion/skip, pause/resume, and persistence verification.

## Swarm Partitioning & Convergence

- **Waves 1–3 (parallel coder subagents, ≤ 6 concurrent ≤ 7 ceiling):** Each worker owns exclusively one `apps/mobile/src/games/<id>/**` directory.
- **Orchestrator convergence:** Updates shared discovery (`game-identity.tsx`), previews (`game-previews.tsx`), cover scene scripts (`scripts/artwork/*.mjs`), runs deterministic generators (`generate-game-registry.mjs`, `generate-covers.mjs`), updates catalog-size test pins (`30 → 46`) and Jest signal floors, and executes full static, Jest, coverage, build, and runtime verification.
