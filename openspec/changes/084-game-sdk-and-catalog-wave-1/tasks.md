# Tasks — 084-game-sdk-and-catalog-wave-1

- [x] 1.1 Upgrade `components/game-host/timers.ts` with registration/cue-epoch retirement and early-wake rescheduling (`PR-16`), add `beginIfIdle()` to `use-game-session.ts`, and upgrade `TutorialFrame` for interactive play-to-learn flows.
- [x] 1.2 Retire `memory-pattern-tap-back` and `memory-sequence-memory` into `RETIRED_GAME_METADATA` (`supersededByGameId: 'memory'`) and fold Path/Blind/Timed modes, constellation glow trail, lit-tile a11y, and committed onset into `memory`.
- [x] 1.3 Upgrade `memory-grid-recall` (card flip + 3-state verdict fixing `AT-07`), `memory-pair-recall` (CVD-safe SVG tokens + interactive tutorial), `memory-prospective-cue` (animated briefing + interactive tutorial), and `memory-running-order` (150ms ISI + guaranteed drops fixing `AT-06`).
- [x] 1.4 Upgrade `attention-odd-one-out` (50+ CVD-safe SVG anomalies + structural a11y fixing `AT-04`) and `attention-sustained-vigilance` (exact per-phase deadlines fixing `AT-03` + interactive 5-trial tutorial).
- [x] 1.5 Redesign `attention-symbol-tracker` (true animated MOT), `attention-target-count` (asymmetric option windows fixing `PR-15` + real Adaptive + interactive tutorial), and `attention-visual-search` (Treisman conjunction search + auto-advance fixing `AT-05`).
- [x] 1.6 Remove duplicate in-stage Score strips across all 10 Wave 1 games, bump affected `versions.ts`, regenerate game registry, and pass `typecheck`, `eslint`, `validate-provenance`, and Wave 1 Jest suites.
