# Audit Map — Campaign 088

| Requirement | Verification Surface |
| --- | --- |
| 16 new Studio game modules across all 8 realms | `src/sdk/__tests__/catalog/registry-membership.test.ts`, `src/sdk/__tests__/catalog-contracts.test.ts`, `src/test-utils/__tests__/catalog-structure.test.ts` |
| Persistence, pause, touch-target, and stale-save safety | `src/components/game-host/__tests__/catalog-persistence-matrix.test.tsx`, `src/sdk/__tests__/game-lifecycle-contract.test.ts`, `src/__tests__/safe-back-catalog.test.ts` |
| Adaptive staircases and deterministic generation | Per-game `src/games/<id>/__tests__/engine.test.ts` and `screen.test.tsx` (16 new suites × 2) |
| Discovery metadata, previews, and deterministic cover art | `src/components/discovery/__tests__/game-identity.test.tsx`, `src/components/discovery/__tests__/game-cover-artwork.test.tsx`, `src/brio/__tests__/today-screen-retired.test.tsx` |
| End-to-end build and live playability | `npx expo export --platform web`, Playwright live Expo Web verification, and Android emulator smoke (if available) |
