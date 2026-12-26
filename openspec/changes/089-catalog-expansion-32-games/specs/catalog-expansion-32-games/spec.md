## Purpose

Expand the active Brain Training catalog from 46 to 78 high-integrity playable games by adding 32 original Studio modules (4 per cognitive realm across Memory, Attention, Speed, Math, Language, Logic & Problem Solving, Flexibility, and Spatial) while maintaining full SDK, adaptive difficulty, persistence, accessibility, cover artwork, and runtime stability guarantees.

## ADDED Requirements

### Requirement: Thirty-two new original Studio games expand every cognitive realm reliably
The catalog SHALL include 32 additional self-contained Studio game modules (4 in each of the 8 cognitive domains, totaling 78 active games) without colliding with any active or retired game ID, each with deterministic seeded generation, verified solvability, real dynamic adaptive difficulty staircases, interactive tutorials, and colocated engine and screen Jest suites.

#### Scenario: Every new game satisfies the full 78-game catalog persistence and lifecycle matrix
- **WHEN** the registry-derived persistence, lifecycle, safe-back, touch-target, and structural contract suites run across all 78 registered games
- **THEN** every game passes success persistence, backward wall-clock safety, rejected-save handling, stale-completion dropping, pause HUD wiring, `MIN_TOUCH_TARGET` compliance, and semantic `testId()` contracts with zero exemptions

#### Scenario: Adaptive sessions dynamically adjust challenge rating
- **WHEN** a player completes an Adaptive run in any of the 32 new games
- **THEN** difficulty steps dynamically with performance and persists a live `challengeRating`

### Requirement: Discovery metadata, Brio previews, cover artwork, and live web runtime remain synchronized for 78 games
Every added game SHALL ship unique discovery identity metadata, a Brio tagline and animated preview mapping, and a unique deterministic 512×320 SVG-compiled cover PNG, and the application SHALL bundle and run cleanly across all 32 new games with zero console or page errors.

#### Scenario: Deterministic generators and live runtime reflect the 78-game catalog
- **WHEN** `generate-game-registry.mjs --check`, `generate-covers.mjs --check`, `validate-provenance.mjs --check`, `expo export --platform web`, and headless Playwright runtime checks execute
- **THEN** all 78 games register deterministically with unique cover art and all 32 new games launch cleanly into live playable sessions
