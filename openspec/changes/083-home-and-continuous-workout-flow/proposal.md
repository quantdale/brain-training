# Proposal — 083-home-and-continuous-workout-flow

## Why

Today's Daily Workout feels like four disconnected mini-apps: Home pushes `/game/leg1` (full intro + difficulty selector) → plays → renders full standalone Results → pushes `/game/leg2` (stacking 8+ routes deep) → pops backward into prior results on quit → and ends with no consolidated Daily Workout summary card. Simultaneously, Home stacks 10+ sections including redundant Quick Actions and 4 duplicate subtitles, while verified state bugs (`PR-06`, `PR-07`, `PR-08`, `PR-20`) allow retained Home to ignore `null` after Wipe/Replace, paid rerolls to misreport `"Your coins were not spent"` on post-commit read failure, cold mount to create today's plan from unloaded `EMPTY_HOME`, completed Short templates to disable Standard/Extended, and malformed `/results?id=` links to silently load and advance the latest session.

## What Changes

- **Atelier Home Redesign:** Make `Today's Workout` the unambiguous first-viewport CTA with a compact `Today` header (streak + coin pills), 5-day circular streak strip, single Hero Workout card with 4-segment progress track, compact 4-game preview list, and a progressively disclosed `Customize` sheet (focus templates, lengths, reroll, skip). Remove redundant Quick Actions and copy clutter.
- **Continuous Daily Workout Runner (`/workout/[key]`):** Replace unbounded per-leg stack pushes with ONE dedicated runner route featuring a persistent 4-leg stepper (`1 ● 2 ○ 3 ○ 4`), compact Leg Ready brief (with first-play interactive tutorial gate never starting clocks early), **atomic single-transaction session commit + workout leg advance** (zero kill-window lag, zero double credits), sleek inline **Leg Complete Beat** (`✓ Order Path · 92% · +25 XP` → `Up Next: Number Line · Continue →`), and a **Unified Workout Complete Summary** (total XP, coins, streak update, expandable per-leg breakdown, domain rating movements) for both Daily and Focus workouts.
- **Eliminate Standalone Double-Intro Friction:** Move difficulty selection onto `game-detail/[id].tsx` so launching from Games enters active play cleanly without hitting a second identical intro wall.
- **State & Route Integrity Fixes (`PR-06`, `PR-07`, `PR-08`, `PR-20`):** Explicit `loading / loaded-present / loaded-absent / failed` workout state handling (clearing retained Home on authoritative `null`), durable paid-reroll receipt + `"workout-reroll"` ledger label alignment, exact `(date, templateId, length)` template state, waiting for authoritative ratings/recency before creating unpersisted daily plans, and strict `/results?id=` error state on malformed IDs.

## Capabilities

### New Capabilities

- `continuous-workout-experience`: Focused Atelier Home screen with progressive disclosure, a single-route continuous Daily/Focus Workout runner with atomic session-commit + leg-advance and unified final summary, single-step standalone game launch, and repaired workout/results state ownership.
