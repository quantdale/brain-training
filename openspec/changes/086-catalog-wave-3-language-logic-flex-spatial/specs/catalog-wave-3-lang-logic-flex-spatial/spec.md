# catalog-wave-3-lang-logic-flex-spatial Specification

## ADDED Requirements

### Requirement: Authentic Language Games With Unified Content Registration
Language SHALL ship 4 active games (`language-context-fit`, `language-sentence-builder`, `language-word-chain`, `language-word-scramble`) with `language-word-match` retired via tombstone, all 4 content packs registered and validated in `src/content/registry.ts`, zero first-letter giveaway in Word Chain, recoverable magnetic word-rail editing in Sentence Builder, and tactile letter-tile unscrambling in Word Scramble.

#### Scenario: Word Chain distractors share the required first letter
- **WHEN** `language-word-chain` generates a step requiring starting letter `E`
- **THEN** the UI does not print `E…` as a spoiler and distractors also begin with `E` while failing the outgoing chain bridge

### Requirement: Solvable Deductive Logic Games With Interactive Visuals
Logic SHALL ship 5 active games featuring CVD-safe symbol-coded `logic-code-cracker` history, cross-attribute interactive Einstein grids in `logic-deduction-table`, shuffled SVG DAGs in `logic-order-path`, visible-prefix uniqueness with SVG jump arcs in `logic-next-sequence`, and real Adaptive scaling with crosshairs and interactive tutorial in `logic-rule-grid`.

#### Scenario: Order Path clues are shuffled independently of solution order
- **WHEN** `logic-order-path` generates 100 seeded rounds
- **THEN** the displayed precedence clues are shuffled rather than sorted in solution order

### Requirement: Zero-Overlap High-Flow Flexibility Games
Flexibility SHALL ship 3 active games (`flexibility-card-sort`, `flexibility-color-stroop`, `flexibility-task-switch`) with `flexibility-cue-shift` and `flexibility-rule-flip` merged via tombstones into `flexibility-card-sort`, using 3–4 dimensions with leak-free unannounced shifts, live Adaptive scaling, auto-advancing trial flow, explicit `1–4 / 5–9` magnitude boundaries, and accurate non-opener repeat metrics.

#### Scenario: Task Switch opener trial is excluded from repeat metrics
- **WHEN** `flexibility-task-switch` completes trial 0
- **THEN** trial 0 is not counted in `repeatPlayed`, `repeatAccuracy`, or `switchCostMs`

### Requirement: Direct-Manipulation Spatial Games With Visual Geometry
Spatial SHALL ship 4 active games (`spatial-coordinate-turn`, `spatial-fold-match`, `spatial-grid-nav`, `spatial-mental-rotation`) with `spatial-transform-match` merged via tombstone into `spatial-mental-rotation`, featuring CVD-safe polyominoes and rotation playback, visible-source crease folding with exact `optionCount`, direct tap-the-cell SVG grid navigation with spoken start coordinates, and explicit `(0,0)` axis labeling on Expert Coordinate Turn.

#### Scenario: Grid Navigator accepts direct destination taps without 96dp mini-boards
- **WHEN** a player completes a `spatial-grid-nav` round
- **THEN** they tap the destination cell directly on the main SVG grid and see the marker glide along the executed path
