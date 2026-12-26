## Purpose

Expand the active Brain Training catalog from 30 to 46 high-integrity playable games by adding 16 original Studio modules (2 per cognitive realm across Memory, Attention, Speed, Math, Language, Logic & Problem Solving, Flexibility, and Spatial) while maintaining full SDK, adaptive difficulty, persistence, accessibility, cover artwork, and runtime stability guarantees.

## ADDED Requirements

### Requirement: Sixteen new original Studio games expand every cognitive realm reliably
The catalog SHALL include 16 new self-contained Studio game modules (2 in each of the 8 cognitive domains, totaling 46 active games) without colliding with any retired game tombstone ID, each with deterministic seeded generation, verified solvability, real dynamic adaptive difficulty staircases, interactive tutorials, and colocated engine and screen Jest suites.

#### Scenario: Every new game satisfies the full catalog persistence and lifecycle matrix
- **WHEN** the registry-derived persistence, lifecycle, safe-back, and structural contract suites run across all 46 registered games
- **THEN** every game passes success persistence, backward wall-clock safety, rejected-save handling, stale-completion dropping, pause HUD wiring, ≥44 dp touch targets, and semantic `testId()` contracts with zero exemptions

#### Scenario: Adaptive sessions dynamically adjust challenge rating
- **WHEN** a player completes an Adaptive run in any of the 16 new games
- **THEN** high-accuracy play steps difficulty up and persists a higher `challengeRating` while low-accuracy play steps difficulty down and persists a lower `challengeRating`

### Requirement: Discovery metadata, Brio previews, cover artwork, and runtime bundles remain synchronized
Every added game SHALL ship unique discovery identity metadata, a Brio tagline and animated preview mapping, and a unique deterministic 512×320 SVG-compiled cover PNG, and the application SHALL bundle and run cleanly with zero console or runtime errors.

#### Scenario: Deterministic generators and live runtime reflect the 46-game catalog
- **WHEN** `generate-game-registry.mjs --check`, `generate-covers.mjs --check`, `validate-provenance.mjs --check`, `expo export --platform web`, and live runtime smoke checks execute
- **THEN** all 46 games register deterministically with unique cover art under the asset budget and launch cleanly into live gameplay
