# catalog-wave-2-speed-math Specification

## ADDED Requirements

### Requirement: Fair High-Flow Speed Games With Committed Onset and onPressIn
Speed SHALL ship 4 active games (`speed-order-sweep`, `speed-quick-compare`, `speed-reaction-time`, `speed-tap-rush`) with `speed-color-match` retired via tombstone, using committed presentation onsets, `onPressIn` timing, identical Go/No-Go wait copy, direct split-card comparison without wrong-tap speed inflation, physical 44dp edge clearance, and screen-reader accessible Tap Rush play.

#### Scenario: Reaction Time wait copy is identical across Go and No-Go trials
- **WHEN** `speed-reaction-time` enters the wait phase for a Go trial versus a No-Go trial
- **THEN** the rendered wait instruction and accessibility text are byte-identical until the stimulus reveals

### Requirement: Spoiler-Free Direct-Manipulation Math Instruments
Math SHALL ship 5 active games featuring direct-drag `math-number-line-estimation` without live `%` spoilers and with coarse/fine accessible controls, recoverable `math-equation-builder` tile combining without orphan parentheses or silent Submit no-ops, per-problem Adaptive budget normalization in `math-fast-math`, multi-operator balance equations in `math-missing-operator`, and matched-band quantitative expressions in `math-value-ordering`.

#### Scenario: Number Line live play exposes no percentage spoiler and stays accessible on Expert
- **WHEN** a player plays `math-number-line-estimation` on Expert `[250, 750]`
- **THEN** no live percentage readout is shown before submission and coarse/fine accessible controls reach any target in at most 15 actions
