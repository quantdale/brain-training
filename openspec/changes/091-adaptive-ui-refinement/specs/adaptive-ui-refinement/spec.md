## ADDED Requirements

### Requirement: Contextual actions

The app SHALL keep actions tied to the visible selection, describe exit consequences accurately and show backup feedback where the export was requested.

#### Scenario: Filtered discovery

- **WHEN** the user filters Worlds
- **THEN** results and surprise selection respect the same filters and an empty set has a recovery path

#### Scenario: Export before deletion

- **WHEN** a pre-deletion export finishes
- **THEN** the result is visible at the initiating control before deletion

### Requirement: Phone usability

The app SHALL support compact phone access to mode launch, practice feedback and progression details without changing the underlying game rules.

#### Scenario: Short screen

- **WHEN** a user visits Blitz or finishes a practice step at 360×640
- **THEN** the primary action is reachable and not covered by fixed navigation
