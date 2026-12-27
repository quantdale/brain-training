----------------------------- MODULE DailyRhythm -----------------------------
EXTENDS Naturals

CONSTANTS MaxDays, MaxGrace

VARIABLES
  day,             \* Current local rhythm day index (rolls over at 03:00 local)
  rhythmStreak,    \* Active compassionate rhythm streak length
  playedToday,     \* TRUE iff at least one meaningful session completed today
  graceTokens,     \* Earned Grace Days available
  lanternKeeper    \* Permanent milestone flag (monotonic once earned)

vars == <<day, rhythmStreak, playedToday, graceTokens, lanternKeeper>>

TypeOK ==
  /\ day \in 0..MaxDays
  /\ rhythmStreak \in 0..MaxDays
  /\ playedToday \in BOOLEAN
  /\ graceTokens \in 0..MaxGrace
  /\ lanternKeeper \in BOOLEAN

Init ==
  /\ day = 0
  /\ rhythmStreak = 0
  /\ playedToday = FALSE
  /\ graceTokens = 0
  /\ lanternKeeper = FALSE

OpenAppWithoutPlay ==
  \* INVARIANT: Simply opening the app never advances streak or awards grace.
  UNCHANGED vars

CompleteMeaningfulSession ==
  IF playedToday THEN
    UNCHANGED vars
  ELSE
    LET nextStreak == rhythmStreak + 1
        earnsGrace == (nextStreak % 7 = 0) /\ (graceTokens < MaxGrace)
    IN
      /\ playedToday' = TRUE
      /\ rhythmStreak' = nextStreak
      /\ graceTokens' = IF earnsGrace THEN graceTokens + 1 ELSE graceTokens
      /\ lanternKeeper' = lanternKeeper \/ (nextStreak >= 7)
      /\ UNCHANGED <<day>>

RolloverAt3AM ==
  /\ day < MaxDays
  /\ day' = day + 1
  /\ playedToday' = FALSE
  /\ IF playedToday THEN
       UNCHANGED <<rhythmStreak, graceTokens, lanternKeeper>>
     ELSE IF rhythmStreak > 0 /\ graceTokens > 0 THEN
       /\ graceTokens' = graceTokens - 1
       /\ UNCHANGED <<rhythmStreak, lanternKeeper>>
     ELSE
       /\ rhythmStreak' = 0
       /\ UNCHANGED <<graceTokens, lanternKeeper>>

Next ==
  \/ OpenAppWithoutPlay
  \/ CompleteMeaningfulSession
  \/ RolloverAt3AM

\* Safety invariants
GraceBounded == graceTokens \in 0..MaxGrace
StreakBoundedByDays == rhythmStreak <= day + 1
LanternKeeperMonotonic == [][lanternKeeper => lanternKeeper']_vars

Spec == Init /\ [][Next]_vars
=============================================================================
