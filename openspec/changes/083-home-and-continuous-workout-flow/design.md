# Design — 083-home-and-continuous-workout-flow

## Continuous Workout Architecture (`/workout/[key]`)
1. **Single Route Ownership:** Home navigates once to `/workout/<encodedInstanceKey>`. The runner mounts a persistent header (`[Pause/Exit]` + 4-segment stepper + `Leg N / M`), swapping leg instances cleanly via `<ErrorBoundary key={legKey}>` without pushing new router entries.
2. **Embedded `GameHost` Mode (`mode="workout"`):**
   - Suppresses `"Back to games"` and full standalone intro chrome.
   - Displays a concise **Leg Ready** card (domain emblem, game title, 1-line rule, `"Begin Leg N"` CTA, optional `"Skip leg"` when `canSkipLeg(instance)` holds). If first-ever play of that game, presents its interactive tutorial before arming the gameplay clock.
   - Retains `PauseOverlay`, `AppState` auto-pause, `BackHandler` interception, and `gestureEnabled: false`. Quitting mid-workout confirms pause/exit and calls `router.dismissTo('/')`, preserving completed legs and leaving the current unplayed leg cleanly resumable from Home.
3. **Atomic Single-Transaction Commit + Advance:**
   - Extend `SessionRepository.completeSession` (or add `completeWorkoutLeg`) so that when valid `workoutProvenance` is attached, `game_sessions`, `rating_history`, `domain_ratings`, `currency_ledger` (`operation_id = 'gameplay:' + session.id`), and `WorkoutRepository.advanceForSessionInTx(txn, ...)` commit in **one atomic SQLite transaction**.
   - Returns `{ completionOutcome, workoutAdvance }` synchronously so the runner immediately transitions to the inline **Leg Complete Beat** (legs `1..N-1`) or **Unified Workout Summary** (final leg) without a delayed React `useEffect` second transaction.
   - Retain cold-boot `reconcileWorkoutPositions` for legacy/restored/offline edge cases.
4. **State & Route Fixes (`PR-06/07/08/20`):**
   - `useWorkout`: model explicit `{ status: 'loading' | 'present' | 'absent' | 'error', generation }`; ignore stale generation reads; clear retained instance on authoritative `null` after Wipe/Replace; wait for `homeData.loaded` before creating an unpersisted daily plan.
   - Paid reroll: return committed durable receipt `{ intentId, chargedCoins, instance }` directly from the write; on uncertain error, reconcile by `intentId` rather than claiming `"Your coins were not spent"`; align `"workout-reroll"` in `rewards/history.ts`.
   - Template selector: key resume/complete status by exact `(templateId, length)` tuple, never falling back across lengths.
   - `/results`: distinguish explicit malformed `?id=` (render clean invalid-session state without advancing any workout) from omitted `?id=`.

## Verification Strategy
- Integration tests covering full 4-leg continuous workout, mid-leg pause/exit/resume, process-kill restart of short leg, skip, paid reroll receipt & lost-ack recovery, Wipe/Replace retained-Home clearing, cross-length template independence, and malformed `/results?id=`.
