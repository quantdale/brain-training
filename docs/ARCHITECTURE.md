# Architecture Direction

This document records the current architectural shape. It is intentionally higher-level than implementation code and should be updated as accepted ADRs refine it.

## Target shape

```text
App shell (5-tab Brio shell: src/app/(tabs)/* -> src/brio/screens/* + GameFloatingDock)
├── Quest    (index.tsx    -> src/brio/screens/today-screen.tsx)
├── Blitz    (flow.tsx     -> src/brio/screens/blitz-screen.tsx)
├── Worlds   (games.tsx    -> src/brio/screens/games-screen.tsx)
├── Atlas    (progress.tsx -> src/brio/screens/stats-screen.tsx)
├── Camp     (profile.tsx  -> src/brio/screens/you-screen.tsx)
│
├── Core domain
│   ├── Local profile
│   ├── SQLite + migrations
│   ├── Sessions/history
│   ├── Skill ratings
│   ├── XP/player level
│   ├── Currency transaction ledger
│   └── Daily calendar/streak state
│
├── Game Platform
│   ├── Game SDK (src/sdk/)
│   ├── Generated game registry/index (scripts/generate-game-registry.mjs)
│   ├── Provenance drift validator (scripts/validate-provenance.mjs --check)
│   ├── Scoring normalization & Studio persistence adapter (studio-persist.ts)
│   ├── Difficulty/adaptation
│   ├── deterministic RNG
│   ├── timing abstraction
│   ├── tutorial/help contract
│   └── QA/diagnostics contract
│
├── Game modules (30 active games across 8 domains: 22 classic + 8 studio; 20 retired tombstones in src/registry/retired.ts)
│   ├── memory/*
│   ├── attention/*
│   ├── speed/*
│   ├── math/*
│   ├── language/*
│   ├── logic/*
│   ├── flexibility/*
│   └── spatial/*
│
├── Content Platform
│   ├── bundled core packs
│   ├── pack version/integrity metadata
│   └── future optional downloadable packs
│
└── Future seams (see notes below)
    ├── auth (not implemented)
    ├── cloud sync (seam exists: src/sync/** is an offline no-op change log)
    ├── AI/RAG (not implemented)
    ├── entitlements/monetization (scope stubs exist: src/entitlements/**)
    ├── notifications/widgets (scope stubs exist: src/notifications/**)
    └── public-release services (not implemented)
```

## Game module layouts & provenance

The 30-game active catalog uses two self-contained layouts under `apps/mobile/src/games/<id>/` (with 20 append-only retired tombstones in `apps/mobile/src/registry/retired.ts`):

- **22 classic modules:** split across `difficulty.ts`, `generator.ts`, `reducer.ts`, `scoring.ts`, `session.ts`, `types.ts`, `versions.ts`, `game.json`, `index.ts`, and `screen.tsx`.
- **8 studio modules:** consolidate generation, difficulty, and scoring in `engine.ts` alongside `game.json`, `index.ts`, `screen.tsx`, and `versions.ts`, persisting results through `src/components/game-host/studio-persist.ts`.

Every game declares semver provenance in `game.json` (`gameVersion`, `generatorVersion`, `contentVersion`) and `versions.ts` (`SCORING_VERSION`, `versionToNumber` → `@/sdk` `packVersion`). `node scripts/validate-provenance.mjs --check` enforces strictly increasing versions whenever challenge-identity files change (classic `generator.ts`/`difficulty.ts`/`scoring.ts`/`content/*` or studio `engine.ts` and their local transitive imports). See `apps/mobile/AGENTS.md` for the full route map and cover-artwork wiring checklist.

Seam status (reconciled 2026-09-21, Campaign 066): `src/sync`,
`src/entitlements`, `src/notifications`, and `src/assistant` exist as
non-shipping seams or stubs; auth and public-release services are not
implemented. Product decisions behind any of these remain deferred
(`docs/DEFERRED_DECISIONS.md`).

## Non-negotiable architectural characteristics

- offline-first local writes
- SQLite as canonical local persistent state
- modular games with limited shared edit hotspots
- deterministic procedural content where applicable
- versioned persistent/scoring/generator contracts
- safe atomic completion of game sessions
- Android automation without host mouse/keyboard
- one-emulator expensive-validation owner
- explicit QA hooks/semantic IDs from the start

## Pending architecture

Phase 1 shipped; the directory structure and APIs are implemented in
`apps/mobile/src/**` and governed by the layer rules above. Any
structural change still needs an ADR under `docs/adr/`.
