# Audit Map — Campaign 089

| Requirement | Verification Surface |
| --- | --- |
| 32 new Studio game modules across all 8 realms (78 total) | `registry-membership.test.ts`, `catalog-contracts.test.ts`, `catalog-structure.test.ts`, `version-pack.test.ts` |
| Persistence, lifecycle, pause, touch-target, safe-back | `catalog-persistence-matrix.test.tsx`, `game-lifecycle-contract.test.ts`, `safe-back-catalog.test.ts`, `kit-contract-single-definition.test.tsx` |
| Adaptive staircases, deterministic generation, solvability | 64 new colocated `engine.test.ts` & `screen.test.tsx` suites |
| Discovery metadata, previews, deterministic cover art | `game-identity.test.tsx`, `game-cover-artwork.test.tsx`, `today-screen-retired.test.tsx` |
| End-to-end bundle & live playability | `expo export --platform web` & headless Playwright live 32/32 game verification |
