# core-integrity-and-tombstones Specification

## ADDED Requirements

### Requirement: Isolated Transactions and In-Transaction Evidence
Database commands SHALL serialize independent writers, prevent unrelated reads from observing uncommitted `previewImport` writes, fail closed on uncertain rollback, and validate decisive workout-ownership and streak-milestone evidence inside the committing transaction.

#### Scenario: Concurrent read during backup preview
- **WHEN** `previewImport` executes a dry-run transaction while a concurrent UI read queries sessions or profile state
- **THEN** the UI read observes only committed state and never sees uncommitted preview rows

#### Scenario: Rollback failure fails closed
- **WHEN** a transaction rollback throws an error
- **THEN** the transaction scope does not silently mark the connection clean and forces safe error/reopen handling

### Requirement: Indexed Workout Provenance Without Arbitrary Cutoff
Workout leg-evidence reconciliation SHALL resolve owning sessions via an indexed query without a `LIMIT 500` cutoff and without dropping valid settlements on deep histories.

#### Scenario: Active workout with more than 500 historical sessions
- **WHEN** `reconcileWorkoutPositions` evaluates an active workout on a database containing over 500 historical sessions
- **THEN** every valid owning session for the workout's legs is matched accurately in bounded indexed query time

### Requirement: Honest Backup Merge Inventory and Picker Cache Cleanup
Backup Merge preview SHALL disclose per-kind streak-inventory conflict behavior truthfully without claiming lossless preservation of overwritten counts, and file-picker imports SHALL clean up app-owned temporary cache copies after completion, cancellation, or error.

#### Scenario: Merge preview with divergent streak coverage
- **WHEN** a user previews a Merge import where both local and incoming histories cover streak dates
- **THEN** the preview explicitly reports any conservative count reduction before apply consent is granted

### Requirement: Calibrated Lifetime and Recency Domain Rating Model
Domain rating updates SHALL converge toward a bounded skill estimate under constant performance using current rating versus played difficulty anchor, without decaying on inactivity, inflating on manual Easy, or mutating historical `rating_history` rows.

#### Scenario: Constant performance converges without unbounded drift
- **WHEN** a player repeatedly scores 80% on Normal across 30 sessions in one domain
- **THEN** the domain rating converges smoothly to its calibrated equilibrium rather than increasing linearly forever

### Requirement: Retired-Game Tombstone Compatibility
The registry SHALL separate active playable games (`getPlayableGames`) from historical metadata lookup (`resolveGameMetadata`), preserving display names, primary/secondary domains, quest/achievement attribution, analytics totals, and backup round-trips for merged or retired games without rewriting historical `game_sessions.game_id`.

#### Scenario: Historical sessions survive game retirement
- **WHEN** a previously played game is moved to `RETIRED_GAME_METADATA`
- **THEN** its historical sessions remain attributed to its domain in quests, achievements, Progress analytics, Results, and backup exports while Play Again is suppressed or redirected to its successor

### Requirement: Truthful Cosmetics, Spotlight, and QA Evidence Identity
Equipped `accent` and `celebration` cosmetics SHALL render visible effects on supported surfaces; `SpotlightCard` SHALL draw only from active eligible games and honor featured difficulty; streak milestone XP awards SHALL render accurate labels in reward history; and `artifact-integrity.mjs` SHALL verify inputs against the resolved Git commit tree.

#### Scenario: Equipped celebration cosmetic renders visibly
- **WHEN** a user equips a purchased celebration cosmetic and claims a reward
- **THEN** the celebration banner reflects the equipped cosmetic rather than ignoring it
