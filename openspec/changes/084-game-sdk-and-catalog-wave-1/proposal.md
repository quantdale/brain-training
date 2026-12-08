# Proposal — 084-game-sdk-and-catalog-wave-1

## Why

Every audited game currently duplicates 200–300 LOC of session/finalization plumbing, 7+ games lack `handleStart` double-tap guards (`DuplicateSessionStartError`), `timers.ts` reads latest callback refs without cue/epoch retirement (`PR-16`), 19+ games render a duplicate in-stage `Score` strip, and 10 games still use passive text tutorials. In Domains 1–2 (Memory & Attention), severe mechanical and redundancy defects undermine enjoyment and fairness: 3 overlapping tile-flash Memory games (`memory`, `pattern-tap-back`, `sequence-memory`), `memory-running-order` lacking ISI on repeats and collapsing to zero-drop recall, `memory-grid-recall` & `attention-symbol-tracker` marking missed targets green ✓, `attention-target-count` leaking answers in the median button (`PR-15`), `attention-visual-search` degraded to an O(1) orange square pop-out draining the clock on `"Next"`, `attention-symbol-tracker` doing an instant scramble instead of real Multiple-Object Tracking, `attention-odd-one-out` having a red-green CVD trap and 11-variant ceiling, and `attention-sustained-vigilance` suffering +50% timing jitter from a 250ms ticker.

## What Changes

- **Shared `GameHost` & SDK Unification:** Add idempotent `beginIfIdle()` in `useGameSession`, epoch-safe active-deadline timers in `components/game-host/timers.ts` (`PR-16`), shared `useGameRunner` hook removing boilerplate, eliminate duplicate in-stage Score strips, and upgrade `TutorialFrame` to Brilliant-style play-to-learn interactive drawers.
- **Memory Wave (`7 → 5` active games):** Merge `memory-pattern-tap-back` and `memory-sequence-memory` into `memory` (registering tombstones in `RETIRED_GAME_METADATA`); upgrade `memory` (constellation glow trail + Path/Blind/Timed modes + lit a11y labels), `memory-grid-recall` (`rotateY` flip + 3-state verdict), `memory-pair-recall` (CVD-safe SVG tokens + interactive bind/re-bind tutorial), `memory-prospective-cue` (animated briefing + conveyor + interactive tutorial), and `memory-running-order` (guaranteed `streamLen >= recallLength + 2..4` + 150ms ISI).
- **Attention Wave (`5` flagship games):** Upgrade `attention-odd-one-out` (50+ procedural SVG CVD-safe anomalies + structural a11y labels) and `attention-sustained-vigilance` (exact per-phase deadlines + interactive 5-trial Go/No-Go tutorial); redesign `attention-symbol-tracker` (true animated SVG/Reanimated Multiple-Object Tracking), `attention-target-count` (asymmetric option windows killing median exploit + real Adaptive + interactive tutorial), and `attention-visual-search` (Treisman conjunction search + 350ms auto-advance).

## Capabilities

### New Capabilities

- `catalog-wave-1-memory-attention`: Epoch-safe shared GameHost/timer/tutorial contracts and 10 zero-overlap Brilliant-caliber Memory (5) and Attention (5) games with all PR-13..PR-19 and AT-03..AT-07 defects resolved.
