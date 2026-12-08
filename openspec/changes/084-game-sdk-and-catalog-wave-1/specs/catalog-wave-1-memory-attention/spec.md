# catalog-wave-1-memory-attention Specification

## ADDED Requirements

### Requirement: Epoch-Safe GameHost Timers and Idempotent Start
Shared game timers SHALL bind callbacks to a registration and cue epoch so stale timers never fire into newer cues or paused states, and `useGameSession.beginIfIdle()` SHALL prevent double-tap `DuplicateSessionStartError` crashes across all games.

#### Scenario: Stale timer callback is discarded after cue advance
- **WHEN** a timer registered for cue epoch 1 fires after the reducer has advanced to cue epoch 2 or entered pause
- **THEN** the stale callback is a no-op and does not mutate round state

### Requirement: Zero-Overlap Memory Catalog With Honest Visuals and Tutorials
Memory SHALL ship 5 distinct active games (`memory`, `memory-grid-recall`, `memory-pair-recall`, `memory-prospective-cue`, `memory-running-order`) with `memory-pattern-tap-back` and `memory-sequence-memory` retired via tombstones, interactive tutorials on all 5 games, distinct found/missed/extra verdicts, lit-tile accessibility labels, and Running Order ISI plus guaranteed dropped items.

#### Scenario: Running Order consecutive repeats remain perceptually distinct
- **WHEN** `memory-running-order` generates two consecutive identical symbols in a stream
- **THEN** a 150ms inter-stimulus gap and entrance transition separate them and `streamLen` exceeds `recallLength` by at least 2

### Requirement: Fair, Distinct Attention Games Without Exploits or Jitter
Attention SHALL ship 5 active games with zero median-choice exploit in `attention-target-count`, authentic animated Multiple-Object Tracking in `attention-symbol-tracker`, Treisman conjunction search with auto-advance in `attention-visual-search`, CVD-safe procedural SVG anomalies in `attention-odd-one-out`, and exact per-phase deadlines in `attention-sustained-vigilance`.

#### Scenario: Target Count option window defeats median guessing
- **WHEN** `attention-target-count` generates 500 seeded Normal/Hard/Expert rounds
- **THEN** the correct count is distributed across all 5 option positions rather than locked to the median slot
