# Persistence, Data Integrity, Economy & Progression Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Integration Replay](Integration.md) · [Security & Privacy](SP.md)

**Audited Baseline:** `cad27da3` (code-identical to `b2e9341d`). Paths below start at `apps/mobile/src/` unless rooted at repository root. Covers `db/` (24 files), `data-portability/` (16 files), `streaks/` (7 files), `quests/` (9 files), `achievements/` (6 files), `rewards/` (3 files), `cosmetics/` (8 files), `mastery/` (3 files), `analytics/` (23 files), and `progression/` (4 files).

---

## 1. Native SQLite Core & Schema v16 Integrity (Verified Strong Foundation)

Verified in source and targeted Node SQLite suites (`migration-matrix`, `import-integrity-audit`, `atomic-trigger-boundary`, `workout-roundtrip-audit` — 4 suites, **46/46 PASS**):
- **Schema & Migrations (`db/schema.ts:12, 751-955`, `db/migrate.ts:111-159, 168-265`):** Sequential v1–v16 migrations with monotonic version validation, pre-v14 `normalizeLegacyIntegerStorage()` (closing the legacy REAL `duration_ms` upgrade blocker), `ensureSchemaGuards()` trigger self-healing, and atomic DDL + `user_version` hops.
- **Native Transaction Discipline (`db/adapters/expo.ts:123-156, 216-238`, `db/transaction-scope.ts:326-346`):** Re-asserts `PRAGMA foreign_keys = ON` on the main connection, releases scopes in `finally`, and poisons the connection fail-closed if `ROLLBACK` fails.
- **13-Table Portability Completeness (`data-portability/{serialize,deserialize,apply,wipe,triggers}.ts`):** All 13 tables (`profile`, `game_sessions` [14 cols incl. v14 `completed_local_date`], `domain_ratings`, `rating_history`, `currency_ledger` [incl. `operation_id`], `game_favorites`, `xp_awards`, `tutorial_state`, `workout_instances` [10 cols incl. `metadata_json` & `skipped_indices_json`], `quests`, `quest_progress`, `achievements`, `achievement_unlocks`) are consistently serialized, checksummed, validated, merged/replaced in one transaction, and wiped safely via `clearLocalDataInTransaction`.
- **Economy & Claim Idempotency:** `db/sessions.ts:465-557` guards duplicate session completions; `db/economy-write-bounds.ts` enforces statement-atomic safe-integer bounds; `streaks/actions.ts`, `quests/rewards.ts`, `achievements/rewards.ts`, and `rewards/inbox.ts` enforce idempotent operation keys and period catch-up.

*Limits:* Physical device crash consistency, power loss, disk-full handling, and real legacy database corpora remain **NOT VERIFIED**.

---

## 2. Browser Persistence & Web Portability Defects

### DB-01 | Medium | High | Browser commit can report success after snapshot storage aborts
- **Files:** `db/adapters/expo.web.ts:34-56, 84-98, 156-181, 280-295, 308-316`.
- **Evidence (VERIFIED with injected IndexedDB abort):** Commits in memory, clears dirty state before serialization, and awaits a save whose `onabort`, `onerror`, and `oncomplete` handlers all resolve. A transaction (including Replace Restore or a completed session) therefore reports success even when IndexedDB explicitly aborts or rejects the snapshot write. Reloading before another successful mutation loses the committed data.

### DB-02 | Medium | High | A stale browser tab can supersede newer history
- **Files:** `db/adapters/expo.web.ts:19-21, 84-95, 113-130, 147-181, 280-291`.
- **Mechanism:** Each browser tab holds a private in-memory SQLite instance hydrated once at startup and later overwrites the entire serialized blob under the same IndexedDB key with no revision/etag check. Tab B saving an unrelated preference overwrites sessions or wipes committed by Tab A. Amplified by `db/index.ts:257` (`ensureProfile`), whose ignored `INSERT` still trips `expo.web.ts`'s mutating-SQL detector (`lines 145, 231-234`) and schedules full-image writes.

### DB-03 | Medium | Medium | Failed snapshot hydration can lead to replacement of recoverable data
- **Files:** `db/adapters/expo.web.ts:59-81, 118-130`; `db/index.ts:239-258`; `db/migrate.ts:235-240`.
- **Mechanism:** Maps a failed IndexedDB `get` to absence and continues after `deserialize` throws. If the resulting memory DB is empty and writable, fresh migrations run and commit an empty v16 snapshot over the original IndexedDB key before the user can inspect or recover prior history.

### DB-04 | Low | High | Failed web `BEGIN` leaves later standalone writes outside snapshot flushing
- **Files:** `db/adapters/expo.web.ts:145-154, 166-193, 217-220, 280-296, 308-316`.
- **Evidence (VERIFIED via Node probe):** `inTransaction` is set `true` before `BEGIN` outside `try`. If `BEGIN` rejects, `inTransaction` remains `true`, suppressing standalone snapshot flushes including on `close()` (until a later successful transaction resets it).

### DB-05 | Medium | High | Web backup export fails unconditionally before displaying JSON
*(High impact on Web preview; Medium overall)*
- **Files:** `app/data-management.tsx:81, 256, 315-321`; `data-portability/file-transport.ts:135-141`; `node_modules/expo-file-system/src/ExpoFileSystem.web.ts:1-60`.
- **Mechanism:** `onExport()` awaits `backupTransport.writeBackup(preferredName, text, { saveNew: true })` (line 319) **before** calling `setExportText(text)` (line 320). On Web, `ExpoFileSystem.web.ts` exports an empty `FileSystemDirectory` stub with only `constructor()` (no `.exists`, no `.create()`). `ensureBackupDirectory()` unconditionally throws `TypeError: dir.create is not a function`, stranding Web preview users from both file export AND the inline Advanced JSON copy fallback (and breaking `listBackups()` on mount).

### DB-06 | Medium | High | Web SQLite adapter omits foreign-key and transaction-scope parity
- **Files:** `db/adapters/expo.web.ts:280-297` vs `db/adapters/expo.ts:123-156` & `db/transaction-scope.ts:33-41`.
- **Mechanism:** Unlike native `expo.ts`, `expo.web.ts` does not re-assert `PRAGMA foreign_keys = ON` before `BEGIN` inside `runTransaction()` and does not register with `transactionScopes` (throwing a generic `Error` instead of `SQLiteReentrantTransactionError` on nested calls).

---

## 3. Progression, Streaks, Economy, Tombstones & Analytics Data Integrity

### P2-06 | Medium | High | Streak Recovery awards extra free day and 150-coin Shield strictly dominates 200-coin Recovery
- **Files:** `streaks/rules.ts:27-38, 109-126, 165-199, 271-302, 338-377`; `app/rewards.tsx:326-368`.
- **Three confirmed defects:**
  1. **Spec vs writer divergence (+1 free covered day):** Pure `applyRecovery` (`rules.ts:169, 194`) explicitly documents *"today itself is not counted unless active/covered"* and advances `current` by `missedDays`. However, `applyRecoveryToSettings` (`288-302`) and `applyShieldToSettings` (`368-371`) call `missedDateRange(lastActiveDate, today)` (`while (cursor <= end)` — inclusive of `today`!). For a 1-day miss (`Aug 11`) recovered on `Aug 12`, `coveredDates` adds both `Aug 11` AND `Aug 12`, counting `today` before the player plays. *(Note: `streaks/__tests__/actions.test.ts:117` & `apply-hardening.test.ts:99` assert `covered` includes `TODAY`, cementing the divergence.)*
  2. **Economy pricing inversion:** `SHIELD_COST_COINS = 150` while `RECOVERY_COST_COINS = 200` (`rules.ts:29-31`), neither has a purchase cap (`canPurchase`), and `canApplyShield`/`applyShieldToSettings` provide the **exact same uncapped `inRecoveryWindow` recovery PLUS proactive `inFreezeWindow` freeze**. At 200 coins, Recovery is strictly dominated by 150-coin Shield.
  3. **Missing progression sync invalidation:** `app/rewards.tsx:332-340` calls `refresh()` after applying a streak item without `invalidateProgressionFocusSync()`, delaying `ach-streak-7/30/100` unlocks for up to 5 seconds when the session fingerprint is unchanged.

### P2-07 | Medium | High | Retired-game rows in Brio Recent Sessions dead-end in "Unknown game"
- **Files:** `brio/screens/stats-screen.tsx:1362, 1386`; `app/game-detail/[id].tsx:123-125, 199-214`; `registry/retired.ts:32-89`; contrast with `app/progress-game.tsx:116-120`.
- **Mechanism:** `stats-screen.tsx:1362` properly resolves the 7 retired tombstone IDs via `resolveGameMetadata()` to render historical rows, but tapping a row (`line 1386`) routes unconditionally to `/game-detail/${gameId}`. `game-detail/[id].tsx:125` calls `getGameDefinition()` (active catalog only) and renders `"Unknown game"` instead of routing retired IDs to `/progress-game?gameId=...`.

### P2-12 | Low | High | Backup round-trip edge asymmetries for `skippedIndices` and `prismFlowBest*`
- **Files:** `data-portability/serialize.ts:97-106, 275` vs `deserialize.ts:334-344` & `db/workout.ts:303`; `data-portability/apply.ts:144-149, 297-304` vs `brio/data.ts:119-127`.
- **Evidence:** (1) `serialize.ts` omits the `value < legCount - 1` upper clamp enforced by `db/workout.ts:303` and `deserialize.ts:336`, so a corrupt/legacy workout row with an out-of-range skipped index can be exported and then rejected by the app's own deserializer. (2) `PERSONAL_BEST_SETTING_KEYS` in `apply.ts` merges `brioBlitzBest*` and `brioEndlessBest*` via `Math.max` but omits legacy `prismFlowBestScore`/`prismFlowBestStreak`, which `brio/data.ts:120-126` still reads via `Math.max`.

### P2-13 | Low | High | Future-dated session filtering and domain-coverage edge inconsistencies
- **Files:** `analytics/progress-disclosure.ts:152-156`; `analytics/game-insights.ts:265`; `analytics/domain-insights.ts:125-127`; `analytics/activity-calendar.ts:62-66`; `app/rewards.tsx:207`; `analytics/training-balance.ts:105, 123`; `brio/screens/stats-screen.tsx:304-307`.
- **Evidence:** Lifetime averages/bests in `progress-disclosure`, `game-insights`, `domain-insights`, `activity-calendar`, and `rewards.tsx:207` (`getDistinctActivityDates()` without `throughMs`) do not consistently exclude `completedAt > nowMs`. `training-balance.ts` counts keys outside `knownDomains`, allowing `balanceCoverage > 1.0`. `stats-screen.tsx:304-307` re-derives local day from `new Date(item.completedAt)` instead of `activityLocalDate(item)` when falling back from `dailyCounts`.

### P2-14 | Low | High | Workout provenance queries bypass Schema v16 expression index
- **Files:** `db/schema.ts:421-433`; `db/workout.ts:487-490, 1314-1322`; `db/sessions.ts:652-658`.
- **Mechanism:** Schema v16 indexes `CASE WHEN json_valid(raw_result_json) THEN json_extract(raw_result_json, '$.workoutProvenance.instanceKey') ELSE NULL END`. `loadPlayedLegs` matches this expression, but `sessionsForInstances` and `findSessionOwningWorkoutProvenance` call bare `json_extract(raw_result_json, ...)` without `json_valid`, bypassing the v16 index and throwing on any malformed JSON row (causing `sessionsForInstances` to drop provenance in its `catch` fallback).

### P2-15 | Low | High | Dead mastery branches, zero `frozenDays`, and Grid Recall Adaptive rating cap
- **Files:** `mastery/engine.ts:88-91, 123-134`; `streaks/reconstruct.ts:161`; `games/memory-grid-recall/difficulty.ts:28-35, 114-126`.
- **Evidence:** (1) In `mastery/engine.ts`, `nextMilestoneFor`'s `developing` (`hardStrong >= 2`, line 127) and `proficient` (`expertStrong >= 1`, line 133) branches are unreachable because `computeMastery` already promoted them. (2) `reconstructStreak` unconditionally returns `frozenDays: 0` even when `coveredDates` extends the active run. (3) `memory-grid-recall` Adaptive starts at `5` targets across `6` rounds (`maxReachable = 10 < maxTargetCount 12`), capping `sessionChallengeRating` at `7/9 = 0.778` (while `normalizedResult = 1.0` remains reachable).

### Cross-Referenced Data-Integrity Findings
- **`INT-01` (High):** 8 studio games persist `350..920` `challengeRating` into `game_sessions`, distorting `domain_ratings`, `rating_history`, workout personalization, AND `analytics/` (`metrics-map.ts:119-122`, `projections.ts:187-189`), and backups faithfully preserve those corrupted records ([Integration.md](Integration.md)).
- **`SYS-02` (Medium):** Blitz post-wipe retention and SQLite resurrection ([CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md#sys-02--medium--high--blitz-retains-stale-or-wiped-records-and-can-lower-or-resurrect-saved-bests)).
- **`SYS-09` (Medium):** Web `localStorage` theme resurrection after Wipe/Replace ([CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md#sys-09--medium--high--web-localstorage-resurrects-wiped-theme-after-data-wipe-or-replace)).
- **`UX-06` (High):** Cold start never hydrates `activeCosmetics` from SQLite `profile.settings` ([UX.md](UX.md#ux-06--high--high--paid-cosmetics-are-invisible-in-brio-and-never-hydrated-on-cold-start)).
- **Documented merge tradeoff (not a bug):** `data-portability/apply.ts:613-648` merges `domain_ratings` via `Math.max(rating, sessions, updatedAt)` rather than replaying `rating_history` (matching `preview.ts:164-165`), and `db/sessions.ts:656-666, 800` limited queries lack an ID tie-breaker on equal timestamps.
