## Purpose

Rescue Day-1/Day-7 product trust, establish real Native Android runtime ground truth for the Brio UI, deliver honest Adaptive difficulty and real per-game Mastery progression, and prune the game catalog from 43 uneven modules to 30 high-integrity games without schema-breaking churn.

## ADDED Requirements

### Requirement: Branding assets and cross-platform persistence are trustworthy
Application launcher icons SHALL be valid format-matching assets unified under the isometric fortress mark, and Web SQLite persistence SHALL complete multi-session Daily Workouts without WASM memory faults or silent IndexedDB data loss.

#### Scenario: Four-leg Daily Workout persists cleanly on Web
- **WHEN** a user completes 4 consecutive game sessions in a Daily Workout on Expo Web
- **THEN** every session persists to IndexedDB with zero `wa-sqlite.wasm` out-of-bounds errors and backup export/import succeeds cleanly without developer CLI error messages

#### Scenario: Launcher icons are valid unified PNG assets
- **WHEN** branding PNG assets under `apps/mobile/assets/branding/` are inspected
- **THEN** every `.png` file starts with PNG magic bytes and aligns Android adaptive, monochrome, and splash artwork with the primary fortress mark

### Requirement: Primary controls, motion, audio, and game viewports meet baseline accessibility and usability
Primary CTAs, floating dock tabs, Worlds game details, OS Reduce Motion, mute-switch audio playback, and active gameplay boards SHALL be immediately legible, reachable without long-press exclusivity, and unclipped at `360×640` and `390×844`.

#### Scenario: First launch displays the primary daily action above the fold
- **WHEN** a user opens the Home screen on `390×844` or `360×640`
- **THEN** the primary Daily Workout CTA renders with WCAG AA contrast (>=4.5:1) fully above the floating dock

#### Scenario: Difficulty and game details are reachable in one tap
- **WHEN** a user browses the Worlds catalog using touch, keyboard, or a screen reader
- **THEN** each game tile exposes an accessible 1-tap trigger and accessibility action to open preview, difficulty selection, stats, and Favorites without requiring a 950ms hold

### Requirement: Adaptive difficulty, Mastery, workouts, and Peak-End results reflect genuine performance
Adaptive mode SHALL genuinely adapt within and across sessions, Studio games SHALL persist real challenge ratings, Workout Shuffle SHALL preserve V4 weighted selection, and post-game results SHALL display honest Mastery, streak, and outcome telemetry.

#### Scenario: Adaptive session updates challenge rating honestly
- **WHEN** a player completes an Adaptive run in any active game
- **THEN** difficulty adjusts dynamically to performance and persists a real non-static `challengeRating` used to warm-start future Adaptive runs

#### Scenario: Daily Workout shuffle and completion preserve core guarantees
- **WHEN** a user shuffles a Daily Workout or completes all legs
- **THEN** shuffle uses Engine V4 weighting without charging coins and completion surfaces current `streakDays`, real Mastery progress, and honest non-punitive feedback without 0% confetti

### Requirement: The active catalog is pruned to 30 high-integrity games with tested Studio engines and expanded verbal pools
Redundant and broken catalog modules SHALL be merged or retired via `RETIRED_GAME_METADATA` tombstones (`43 -> 30`), P0 scoring exploits and dead procedural generators SHALL be eliminated, verbal flagship content pools SHALL expand with seen-item rotation, and every active Studio game SHALL carry colocated Jest tests.

#### Scenario: Retired games remain readable in historical data while excluded from active selection
- **WHEN** the catalog is pruned from 43 to 30 active games
- **THEN** all 13 retired/merged IDs are recorded in `retired.ts`, generated registry and covers match the 30 active games cleanly, and existing user sessions remain valid
