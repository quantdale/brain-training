# Scoped Formal Verification Models (`docs/formal/`)

This directory holds focused TLA+ state-machine specifications for the repository's highest-blast-radius invariants, paired with deterministic property-based tests in `apps/mobile/tests/unit/` and visual statecharts in [`docs/STATECHARTS.md`](../STATECHARTS.md).

## Models

| Spec | Production Implementation | Verified Invariants | Executable Counterpart |
| --- | --- | --- | --- |
| [`session-lifecycle.tla`](session-lifecycle.tla) | `apps/mobile/src/sdk/lifecycle.ts`, `apps/mobile/src/components/game-host/use-game-session.ts`, `studio-runner.ts` | `NoDoubleCommit`, `CompletedImpliesCommitted`, `AbandonedNeverCommits`, `BackgroundNeverActive`, `TimeConservation` | `apps/mobile/tests/unit/domain-invariants-pbt.test.ts` |
| [`backup-sync.tla`](backup-sync.tla) | `apps/mobile/src/data-portability/`, `apps/mobile/src/sync/`, `apps/mobile/src/db/` | `LedgerCoversSessions`, `MergeNeverDropsLocal`, fail-closed corrupt restore | `apps/mobile/tests/smoke/backup-roundtrip.smoke.test.ts` |
| [`daily-rhythm.tla`](daily-rhythm.tla) | `apps/mobile/src/streaks/` (plus proposed Campaign 2 unified 03:00 DB rollover) | `GraceBounded`, `StreakBoundedByDays`, `LanternKeeperMonotonic`, app-open no-op | `apps/mobile/tests/unit/streaks-and-rhythm.test.ts` |

## Running Model Checks Locally (Optional TLC)

When Java and `tla2tools.jar` are installed locally:

```bash
java -cp tla2tools.jar tlc2.TLC docs/formal/session-lifecycle.tla
java -cp tla2tools.jar tlc2.TLC docs/formal/backup-sync.tla
java -cp tla2tools.jar tlc2.TLC docs/formal/daily-rhythm.tla
```

Formal models stay scoped to stateful core protocols; individual mini-games are verified by the all-94-game deterministic property-based harness (`apps/mobile/tests/unit/all-games-property.test.ts`).
