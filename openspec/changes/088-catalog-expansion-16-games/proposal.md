# Proposal — Campaign 088: 16-Game Catalog Expansion (30 → 46 Active Games)

## Motivation

Owner explicitly authorized expanding the active game catalog with at least 16 new, stable, reliable, high-craft games (`/goal Add more games. Atleast 16. Ensure it works. Stable and reliable.`).

## Scope

Add **16 brand-new Studio game modules** — **2 per cognitive realm** across all 8 realms — bringing the active catalog from **30 → 46 games** without colliding with any of the 20 retired tombstones in `apps/mobile/src/registry/retired.ts`:

| Realm | New Games (2 per realm) |
| --- | --- |
| Memory | `memory-digit-span` (Vault Digits), `memory-card-flip` (Lantern Pairs) |
| Attention | `attention-dual-signal` (Twin Beacons), `attention-trail-connect` (Starlight Trail) |
| Speed | `speed-parity-dash` (Parity Dash), `speed-arrow-reflex` (Current Compass) |
| Math | `math-fraction-compare` (Ratio Scales), `math-make-sum` (Sum Forge) |
| Language | `language-synonym-snap` (Word Kin), `language-analogy-bridge` (Analogy Arch) |
| Logic & Problem Solving | `logic-balance-scale` (Brass Scales), `logic-truth-knights` (Oracle Gate) |
| Flexibility | `flexibility-number-letter` (Glyph Shift), `flexibility-simon-arrow` (Echo Shift) |
| Spatial | `spatial-cube-net` (Origami Box), `spatial-block-count` (Isometric Stacks) |

## Quality Bar

Every new game module uses the consolidated Studio layout (`game.json`, `versions.ts`, `engine.ts`, `screen.tsx`, `index.ts`, plus colocated `__tests__/engine.test.ts` and `__tests__/screen.test.tsx`) and satisfies:
- Deterministic seeded generation (`createRng`), verified solvability/uniqueness invariants, and zero floating-point ambiguity.
- Real dynamic adaptive staircases (`@/sdk` `adaptive.ts`) persisting live `challengeRating` via `persistStudioGameSession`.
- Pause-safe timers (`useGameSession`, `useGameInterval`, `useGameTimeout`), opaque pause overlay, `<TutorialFrame>` interactive guided practice, dev-only `<QaPanelShell>`, semantic `testId()`, `useSafeBack('/games')`, and ≥44 dp touch targets.
- Complete discovery identity (`game-identity.tsx`), Brio live preview (`game-previews.tsx`), unique 512×320 SVG cover artwork, regenerated deterministic registry & cover manifest, and full verification (static checks, typecheck, lint, full Jest + coverage floors, web export, and live runtime verification).
