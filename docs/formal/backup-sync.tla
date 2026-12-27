------------------------------ MODULE BackupSync ------------------------------
EXTENDS Naturals, FiniteSets

CONSTANTS SessionIds

VARIABLES
  localSessions,    \* Set of completed session IDs committed to local SQLite
  backupSessions,   \* Snapshot of session IDs stored in last exported backup
  backupCorrupt,    \* TRUE if backup checksum/schema validation fails
  ledgerBalance     \* Append-only currency ledger entry count

vars == <<localSessions, backupSessions, backupCorrupt, ledgerBalance>>

TypeOK ==
  /\ localSessions \subseteq SessionIds
  /\ backupSessions \subseteq SessionIds
  /\ backupCorrupt \in BOOLEAN
  /\ ledgerBalance \in Nat

Init ==
  /\ localSessions = {}
  /\ backupSessions = {}
  /\ backupCorrupt = FALSE
  /\ ledgerBalance = 0

CompleteLocalSession(s) ==
  /\ s \in SessionIds
  /\ s \notin localSessions
  /\ localSessions' = localSessions \cup {s}
  /\ ledgerBalance' = ledgerBalance + 1
  /\ UNCHANGED <<backupSessions, backupCorrupt>>

ExportBackup ==
  /\ backupSessions' = localSessions
  /\ backupCorrupt' = FALSE
  /\ UNCHANGED <<localSessions, ledgerBalance>>

CorruptBackup ==
  /\ backupCorrupt' = TRUE
  /\ UNCHANGED <<localSessions, backupSessions, ledgerBalance>>

MergeRestoreBackup ==
  IF backupCorrupt THEN
    \* INVARIANT: Fail-closed restore preserves local SQLite untouched.
    UNCHANGED vars
  ELSE
    /\ localSessions' = localSessions \cup backupSessions
    /\ ledgerBalance' = IF Cardinality(localSessions \cup backupSessions) > ledgerBalance
                        THEN Cardinality(localSessions \cup backupSessions)
                        ELSE ledgerBalance
    /\ UNCHANGED <<backupSessions, backupCorrupt>>

Next ==
  \/ \E s \in SessionIds : CompleteLocalSession(s)
  \/ ExportBackup
  \/ CorruptBackup
  \/ MergeRestoreBackup

\* Safety invariants
LedgerCoversSessions == ledgerBalance >= Cardinality(localSessions)
MergeNeverDropsLocal == [][localSessions \subseteq localSessions']_vars

Spec == Init /\ [][Next]_vars
=============================================================================
