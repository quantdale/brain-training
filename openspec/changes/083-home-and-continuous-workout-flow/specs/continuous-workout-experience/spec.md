# continuous-workout-experience Specification

## ADDED Requirements

### Requirement: Single-Route Continuous Daily and Focus Workout
Starting or resuming a workout SHALL run all remaining legs inside a single `/workout/[key]` runner with a persistent leg progress stepper, compact Leg Ready / first-play tutorial gates that never start gameplay clocks prematurely, an inline Leg Complete Beat between legs without returning to Home or pushing standalone Results routes, and a unified Workout Complete Summary upon finishing the final leg.

#### Scenario: Four-leg daily workout runs seamlessly without stack growth
- **WHEN** a player taps `Start Today's Workout` on Home and completes all 4 legs
- **THEN** each leg transitions through the inline Leg Complete Beat directly into the next leg inside `/workout/[key]`, finishes on the unified Workout Complete Summary with aggregate XP, coins, streak, and expandable per-leg stats, and returns cleanly to Home on `Done`

#### Scenario: Mid-workout exit preserves completed legs and resumes cleanly
- **WHEN** a player completes Leg 1, pauses and exits during Leg 2, and taps `Continue Workout` on Home
- **THEN** Leg 1 remains persisted with zero duplicate rewards and the runner resumes directly at Leg 2

### Requirement: Atomic Single-Transaction Session Commit and Leg Advance
Completing a workout leg SHALL commit the `game_sessions` record, rating updates, idempotent gameplay currency ledger entry, and workout leg position advance inside a single atomic SQLite transaction.

#### Scenario: Process kill cannot create duplicate rewards or split commit state
- **WHEN** a workout leg completes and commits
- **THEN** both the session row and the advanced workout `current_index` are durably committed together with zero duplicate `operation_id` credits

### Requirement: Authoritative Workout, Reroll, Template, and Results State
Home SHALL clear retained workout state on authoritative `null` after Wipe/Replace, wait for loaded ratings/recency before creating an unpersisted daily plan, bind paid rerolls to a durable receipt without misleading free-retry copy, key template status by exact `(templateId, length)`, and `/results` SHALL reject malformed explicit `?id=` parameters instead of loading the latest session.

#### Scenario: Retained Home clears after data wipe
- **WHEN** the user wipes local data and returns to a retained Home tab
- **THEN** Home clears the wiped workout instance and never offers to launch a removed leg

#### Scenario: Malformed results id does not load latest session
- **WHEN** `/results?id=!!!invalid!!!` is opened with populated session history
- **THEN** the screen displays a recoverable not-found/invalid state and never loads or advances the most recent session
