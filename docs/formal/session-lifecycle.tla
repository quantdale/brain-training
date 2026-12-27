--------------------------- MODULE SessionLifecycle ---------------------------
EXTENDS Naturals

CONSTANTS MaxTicks

VARIABLES
  status,          \* "created" | "active" | "paused" | "completed" | "abandoned"
  activeMs,        \* Monotonic active play duration
  pausedMs,        \* Monotonic paused duration
  finalizedCount,  \* Number of atomic DB commits claimed for this session
  appInBackground, \* TRUE when OS app is backgrounded or route is blurred
  tickCount

vars == <<status, activeMs, pausedMs, finalizedCount, appInBackground, tickCount>>

Statuses == {"created", "active", "paused", "completed", "abandoned"}
Terminal == {"completed", "abandoned"}

TypeOK ==
  /\ status \in Statuses
  /\ activeMs \in Nat
  /\ pausedMs \in Nat
  /\ finalizedCount \in 0..1
  /\ appInBackground \in BOOLEAN
  /\ tickCount \in 0..MaxTicks

Init ==
  /\ status = "created"
  /\ activeMs = 0
  /\ pausedMs = 0
  /\ finalizedCount = 0
  /\ appInBackground = FALSE
  /\ tickCount = 0

Start ==
  /\ status = "created"
  /\ appInBackground = FALSE
  /\ status' = "active"
  /\ UNCHANGED <<activeMs, pausedMs, finalizedCount, appInBackground, tickCount>>

Pause ==
  /\ status = "active"
  /\ status' = "paused"
  /\ UNCHANGED <<activeMs, pausedMs, finalizedCount, appInBackground, tickCount>>

BackgroundApp ==
  /\ appInBackground = FALSE
  /\ appInBackground' = TRUE
  /\ status' = IF status = "active" THEN "paused" ELSE status
  /\ UNCHANGED <<activeMs, pausedMs, finalizedCount, tickCount>>

ForegroundApp ==
  /\ appInBackground = TRUE
  /\ appInBackground' = FALSE
  \* INVARIANT: Foregrounding NEVER auto-resumes a paused session.
  /\ UNCHANGED <<status, activeMs, pausedMs, finalizedCount, tickCount>>

Resume ==
  /\ status = "paused"
  /\ appInBackground = FALSE
  /\ status' = "active"
  /\ UNCHANGED <<activeMs, pausedMs, finalizedCount, appInBackground, tickCount>>

Complete ==
  /\ status \in {"active", "paused"}
  /\ finalizedCount = 0
  /\ status' = "completed"
  /\ finalizedCount' = 1
  /\ UNCHANGED <<activeMs, pausedMs, appInBackground, tickCount>>

Abandon ==
  /\ status \in {"active", "paused"}
  /\ status' = "abandoned"
  /\ UNCHANGED <<activeMs, pausedMs, finalizedCount, appInBackground, tickCount>>

Tick ==
  /\ tickCount < MaxTicks
  /\ tickCount' = tickCount + 1
  /\ activeMs' = IF status = "active" THEN activeMs + 1 ELSE activeMs
  /\ pausedMs' = IF status = "paused" THEN pausedMs + 1 ELSE pausedMs
  /\ UNCHANGED <<status, finalizedCount, appInBackground>>

Next ==
  \/ Start
  \/ Pause
  \/ BackgroundApp
  \/ ForegroundApp
  \/ Resume
  \/ Complete
  \/ Abandon
  \/ Tick

\* Safety invariants checked by TLC
NoDoubleCommit == finalizedCount <= 1
CompletedImpliesCommitted == (status = "completed") => (finalizedCount = 1)
AbandonedNeverCommits == (status = "abandoned") => (finalizedCount = 0)
BackgroundNeverActive == appInBackground => (status /= "active")
TimeConservation == (activeMs + pausedMs) <= tickCount

Spec == Init /\ [][Next]_vars
=============================================================================
