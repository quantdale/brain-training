## Purpose

Expand the active Brain Training catalog from 78 to 94 high-integrity playable games by adding 16 original Studio modules (2 per cognitive realm across Memory, Attention, Speed, Math, Language, Logic & Problem Solving, Flexibility, and Spatial) while maintaining full SDK, adaptive difficulty, persistence, accessibility, cover artwork, and runtime stability guarantees.

## ADDED Requirements

### Requirement: Sixteen new original Studio games expand every cognitive realm reliably
The catalog SHALL include 16 additional self-contained Studio game modules (2 in each of the 8 cognitive domains, totaling 94 active games) without colliding with any active or retired game ID, each with deterministic seeded generation, verified solvability, real dynamic adaptive difficulty staircases, interactive tutorials, and colocated engine and screen Jest suites.

#### Scenario: Every new game satisfies the full 94-game catalog persistence and lifecycle matrix
- **WHEN** the registry-derived persistence, lifecycle, safe-back, touch-target, and structural contract suites run across all 94 registered games
- **THEN** every game passes success persistence, backward wall-clock safety, rejected-save handling, stale-completion dropping, pause HUD wiring, `MIN_TOUCH_TARGET` compliance, and semantic `testId()` contracts with zero exemptions

#### Scenario: Adaptive sessions dynamically adjust challenge rating
- **WHEN** a player completes an Adaptive run in any of the 16 new games
- **THEN** difficulty steps dynamically with performance and persists a live `challengeRating`

### Requirement: Discovery metadata, Brio previews, cover artwork, and live web runtime remain synchronized for 94 games
Every added game SHALL ship unique discovery identity metadata, a Brio tagline and animated preview mapping, and a unique deterministic 512×320 SVG-compiled cover PNG, and the application SHALL bundle and run cleanly across all 16 new games with zero console or page errors.

#### Scenario: Deterministic generators and live runtime reflect the 94-game catalog
- **WHEN** `generate-game-registry.mjs --check`, `generate-covers.mjs --check`, `validate-provenance.mjs --check`, `expo export --platform web`, and headless Playwright runtime checks execute
- **THEN** all 94 games register deterministically with unique cover art and all 16 new games launch cleanly into live playable sessions
