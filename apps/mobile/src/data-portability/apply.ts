import {
  LOCAL_PROFILE_ID,
  type AppDatabase,
  initializeConnection,
  runMigrations,
  type SQLiteAdapter,
} from "@/db";
import { PROGRESSION_SEED_VERSION_KEY } from "@/progression/seeding";
import { localDateForTimestamp } from "@/platform/local-calendar";
import { BackupDataValidationError, type BackupData, type ImportMode } from "./types";
import {
  emptyCounters,
  type ImportCounters,
  type ImportResult,
  type LossyImportRecord,
  type StreakInventoryConflict,
} from "./report";
import type { ParsedBackup } from "./deserialize";
import { clearLocalDataInTransaction } from "./triggers";

function toJson(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

function parseStoredProfileSettings(text: string): NonNullable<BackupData['profile']>['settings'] {
  try {
    const settings: unknown = JSON.parse(text);
    if (settings !== null && typeof settings === 'object' && !Array.isArray(settings)) {
      return { ...settings };
    }
  } catch {
  }
  return {};
}

function dedupeNonNullKey<T>(
  items: readonly T[],
  key: (item: T) => string | null,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (k !== null) {
      if (seen.has(k)) {
        continue;
      }
      seen.add(k);
    }
    out.push(item);
  }
  return out;
}

function xpAwardIdentity(
  award: BackupData["xpAwards"][number],
): string | null {
  const source = award.source;
  const stable =
    source.startsWith("achievement:") ||
    source.startsWith("milestone:") ||
    /^quest:[^:]+:.+$/.test(source) ||
    source.startsWith("brio-blitz:");
  return stable ? composite(source, award.reason) : null;
}

const composite = (...parts: (string | number | null)[]): string =>
  JSON.stringify(parts);

function occurrenceCounts<T>(items: readonly T[], key: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const identity = key(item);
    counts.set(identity, (counts.get(identity) ?? 0) + 1);
  }
  return counts;
}

function consumeOccurrence(counts: Map<string, number>, identity: string): boolean {
  const remaining = counts.get(identity) ?? 0;
  if (remaining === 0) return false;
  counts.set(identity, remaining - 1);
  return true;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function nonNegativeCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

const STREAK_ITEM_KEYS = ["freeze", "shield", "recovery"] as const;

const PERSONAL_BEST_SETTING_KEYS = [
  "brioBlitzBestScore",
  "brioBlitzBestStreak",
  "brioEndlessBestScore",
  "brioEndlessBestStreak",
] as const;

export function analyzeStreakInventoryMerge(
  targetSettings: Record<string, unknown>,
  incomingSettings: Record<string, unknown>,
): StreakInventoryConflict[] {
  const target = isPlainObject(targetSettings.streaks) ? targetSettings.streaks : {};
  const incoming = isPlainObject(incomingSettings.streaks) ? incomingSettings.streaks : {};
  const anyCoverage =
    stringArray(target.coveredDates).length > 0 ||
    stringArray(incoming.coveredDates).length > 0;

  const conflicts: StreakInventoryConflict[] = [];
  for (const kind of STREAK_ITEM_KEYS) {
    const deviceCount = nonNegativeCount(target[kind]);
    const backupCount = nonNegativeCount(incoming[kind]);
    if (deviceCount === undefined || backupCount === undefined || deviceCount === backupCount) {
      continue;
    }
    const mergedCount = anyCoverage
      ? Math.min(deviceCount, backupCount)
      : Math.max(deviceCount, backupCount);
    conflicts.push({
      kind,
      deviceCount,
      backupCount,
      mergedCount,
      reducesDeviceCount: mergedCount < deviceCount,
      reducesBackupCount: mergedCount < backupCount,
      conservativeDueToCoverage: anyCoverage,
    });
  }
  return conflicts;
}

function mergeStreakSettings(
  target: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...target, ...incoming };

  for (const key of ["claimedMilestones", "coveredDates"]) {
    if (target[key] !== undefined || incoming[key] !== undefined) {
      merged[key] = [
        ...new Set([...stringArray(target[key]), ...stringArray(incoming[key])]),
      ];
    }
  }
  if (merged.coveredDates !== undefined) {
    merged.coveredDates = stringArray(merged.coveredDates).sort();
  }

  const anyCoverage =
    stringArray(target.coveredDates).length > 0 ||
    stringArray(incoming.coveredDates).length > 0;
  for (const key of STREAK_ITEM_KEYS) {
    const counts = [nonNegativeCount(target[key]), nonNegativeCount(incoming[key])].filter(
      (count): count is number => count !== undefined,
    );
    if (counts.length > 0) {
      merged[key] = anyCoverage ? Math.min(...counts) : Math.max(...counts);
    }
  }

  const usage = (value: unknown) => isPlainObject(value) &&
    typeof value.period === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value.period) &&
    typeof value.count === "number" && Number.isSafeInteger(value.count) && value.count >= 0
    ? { ...value, period: value.period, count: value.count }
    : null;
  const deviceUsage = usage(target.freezeUsed);
  const backupUsage = usage(incoming.freezeUsed);
  if (deviceUsage !== null && backupUsage !== null) {
    merged.freezeUsed = deviceUsage.period === backupUsage.period
      ? { ...backupUsage, count: Math.max(deviceUsage.count, backupUsage.count) }
      : deviceUsage.period > backupUsage.period ? deviceUsage : backupUsage;
  } else if (deviceUsage !== null || backupUsage !== null) {
    merged.freezeUsed = deviceUsage ?? backupUsage;
  }
  return merged;
}

export function mergeProfileSettings(
  target: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...target, ...incoming };
  if (target.streaks !== undefined || incoming.streaks !== undefined) {
    merged.streaks = mergeStreakSettings(
      isPlainObject(target.streaks) ? target.streaks : {},
      isPlainObject(incoming.streaks) ? incoming.streaks : {},
    );
  }
  if (target.cosmetics !== undefined || incoming.cosmetics !== undefined) {
    const t = isPlainObject(target.cosmetics) ? target.cosmetics : {};
    const i = isPlainObject(incoming.cosmetics) ? incoming.cosmetics : {};
    const out: Record<string, unknown> = { ...t, ...i };

    const owned = stringArray(t.owned);
    const ownedSet = new Set(owned);
    for (const item of stringArray(i.owned)) {
      if (!ownedSet.has(item)) {
        owned.push(item);
        ownedSet.add(item);
      }
    }
    if (t.owned !== undefined || i.owned !== undefined) {
      out.owned = owned;
    }

    const tEquipped = isPlainObject(t.equipped) ? t.equipped : {};
    const iEquipped = isPlainObject(i.equipped) ? i.equipped : {};
    if (t.equipped !== undefined || i.equipped !== undefined) {
      out.equipped = { ...tEquipped, ...iEquipped };
    }

    merged.cosmetics = out;
  }
  for (const key of PERSONAL_BEST_SETTING_KEYS) {
    const values = [nonNegativeCount(target[key]), nonNegativeCount(incoming[key])].filter(
      (value): value is number => value !== undefined,
    );
    if (values.length > 0) {
      merged[key] = Math.max(...values);
    }
  }
  return merged;
}

function stripImportedProgressionFingerprint(
  profile: BackupData["profile"],
): BackupData["profile"] {
  if (!profile || !(PROGRESSION_SEED_VERSION_KEY in profile.settings)) {
    return profile;
  }
  const settings = { ...profile.settings };
  delete settings[PROGRESSION_SEED_VERSION_KEY];
  return { ...profile, settings };
}

async function writeProfile(
  txn: SQLiteAdapter,
  profile: BackupData["profile"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  if (!profile) {
    return;
  }
  const displayName = profile.displayName;
  const settings = profile.settings;
  if (mode === "merge") {
    const existing = await txn.get<{
      display_name: string;
      settings_json: string;
      updated_at: number;
    }>("SELECT display_name, settings_json, updated_at FROM profile WHERE id = ?", [
      LOCAL_PROFILE_ID,
    ]);
    if (existing) {
      const merged = mergeProfileSettings(parseStoredProfileSettings(existing.settings_json), settings);
      const resolvedName = displayName || existing.display_name;
      const updatedAt = Math.max(profile.updatedAt, existing.updated_at);
      await txn.run(
        "UPDATE profile SET display_name = ?, settings_json = ?, updated_at = ? WHERE id = ?",
        [resolvedName, toJson(merged), updatedAt, LOCAL_PROFILE_ID],
      );
      c.profileMerged = true;
      return;
    }
  }
  await txn.run(
    "INSERT INTO profile (id, display_name, settings_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    [
      LOCAL_PROFILE_ID,
      displayName,
      toJson(settings),
      profile.createdAt,
      profile.updatedAt,
    ],
  );
  c.profileMerged = true;
}

async function writeSessions(
  txn: SQLiteAdapter,
  sessions: BackupData["gameSessions"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  const INSERT =
    "INSERT INTO game_sessions (id, game_id, game_version, generator_version, scoring_version, seed, difficulty_json, raw_result_json, normalized_result, xp, started_at, completed_at, duration_ms, completed_local_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";
  for (const s of sessions) {
    if (mode === "merge") {
      const existing = await txn.get<{ id: string }>(
        "SELECT id FROM game_sessions WHERE id = ?",
        [s.id],
      );
      if (existing) {
        c.sessionsSkipped += 1;
        continue;
      }
    }
    await txn.run(INSERT, [
      s.id,
      s.gameId,
      s.gameVersion,
      s.generatorVersion,
      s.scoringVersion,
      s.seed,
      toJson(s.difficulty),
      toJson(s.rawResult),
      s.normalizedResult,
      s.xp,
      s.startedAt,
      s.completedAt,
      Math.round(s.durationMs),
      s.completedLocalDate ?? localDateForTimestamp(s.completedAt),
    ]);
    c.sessionsAdded += 1;
  }
}

async function writeRatingHistory(
  txn: SQLiteAdapter,
  history: BackupData["ratingHistory"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  const INSERT =
    "INSERT INTO rating_history (session_id, domain, delta, rating_after, created_at) VALUES (?, ?, ?, ?, ?)";
  for (const r of history) {
    if (mode === "merge") {
      const existing = await txn.get<{ id: number }>(
        "SELECT id FROM rating_history WHERE session_id = ? AND domain = ?",
        [r.sessionId, r.domain],
      );
      if (existing) continue;
    }
    await txn.run(INSERT, [
      r.sessionId,
      r.domain,
      r.delta,
      r.ratingAfter,
      r.createdAt,
    ]);
    c.ratingHistoryAdded += 1;
  }
}

async function writeLedger(
  txn: SQLiteAdapter,
  ledger: BackupData["currencyLedger"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  const INSERT =
    "INSERT INTO currency_ledger (amount, reason, session_id, created_at, operation_id) VALUES (?, ?, ?, ?, ?)";
  const existing = mode === "merge"
    ? await txn.all<BackupData["currencyLedger"][number]>(
        "SELECT amount, reason, session_id AS sessionId, created_at AS createdAt, operation_id AS operationId FROM currency_ledger",
      )
    : [];
  const operations = new Map(existing.flatMap((e, index) => e.operationId === null ? [] : [[e.operationId, index] as const]));
  const fingerprint = (e: BackupData["currencyLedger"][number]) =>
    composite(e.sessionId, e.reason, e.amount, e.createdAt);
  const canonicalGameplay = (e: BackupData["currencyLedger"][number]) =>
    e.reason === "gameplay" && e.sessionId !== null && e.operationId === `gameplay:${e.sessionId}`;
  const legacy = new Map<string, number[]>();
  const unkeyedMatches = new Map<string, number[]>();
  existing.forEach((e, index) => {
    const key = fingerprint(e);
    if (e.operationId === null) {
      const matches = legacy.get(key) ?? [];
      matches.push(index);
      legacy.set(key, matches);
    }
    if (e.operationId === null || canonicalGameplay(e)) {
      const matches = unkeyedMatches.get(key) ?? [];
      matches.push(index);
      unkeyedMatches.set(key, matches);
    }
  });
  const consumed = new Set<number>();
  const consume = (candidates: Map<string, number[]>, key: string) => {
    const indexes = candidates.get(key);
    while (indexes?.length) {
      const index = indexes.pop()!;
      if (!consumed.has(index)) {
        consumed.add(index);
        return true;
      }
    }
    return false;
  };
  const ordered = mode === "merge" ? [
    ...ledger.filter((e) => e.operationId !== null),
    ...ledger.filter((e) => e.operationId === null),
  ] : ledger;
  for (const e of ordered) {
    if (mode === "merge") {
      if (e.operationId !== null) {
        const exact = operations.get(e.operationId);
        if (exact !== undefined) {
          consumed.add(exact);
          continue;
        }
        if (canonicalGameplay(e) && consume(legacy, fingerprint(e))) continue;
      } else if (consume(unkeyedMatches, fingerprint(e))) {
        continue;
      }
    }
    await txn.run(INSERT, [
      e.amount,
      e.reason,
      e.sessionId,
      e.createdAt,
      e.operationId,
    ]);
    if (e.operationId !== null) operations.set(e.operationId, -1);
    c.ledgerAdded += 1;
  }
}

async function writeXpAwards(
  txn: SQLiteAdapter,
  awards: BackupData["xpAwards"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  const INSERT =
    "INSERT INTO xp_awards (amount, reason, source, created_at) VALUES (?, ?, ?, ?)";
  const existing = mode === "merge"
    ? await txn.all<BackupData["xpAwards"][number]>(
        "SELECT amount, reason, source, created_at AS createdAt FROM xp_awards",
      )
    : [];
  const identities = new Set(existing.flatMap((a) => {
    const identity = xpAwardIdentity(a);
    return identity === null ? [] : [identity];
  }));
  const fingerprint = (a: BackupData["xpAwards"][number]) =>
    composite(a.source, a.amount, a.reason, a.createdAt);
  const generic = occurrenceCounts(existing.filter((a) => xpAwardIdentity(a) === null), fingerprint);
  for (const a of awards) {
    const stable = xpAwardIdentity(a);
    if (mode === "merge") {
      if (stable !== null ? identities.has(stable) : consumeOccurrence(generic, fingerprint(a))) continue;
    }
    await txn.run(INSERT, [a.amount, a.reason, a.source, a.createdAt]);
    if (stable !== null) identities.add(stable);
    c.xpAwardsAdded += 1;
  }
}

async function validateImportedEconomy(txn: SQLiteAdapter, mode: ImportMode): Promise<void> {
  let sessionXp: number;
  let awardXp: number;
  let balance: number;
  try {
    sessionXp = (await txn.get<{ total: number }>(
      "SELECT COALESCE(SUM(xp), 0) AS total FROM game_sessions",
    ))?.total ?? 0;
    awardXp = (await txn.get<{ total: number }>(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM xp_awards",
    ))?.total ?? 0;
    balance = (await txn.get<{ balance: number }>("SELECT balance FROM currency_balance"))?.balance ?? 0;
  } catch (error) {
    if (error instanceof Error && /integer overflow/i.test(error.message)) {
      throw new BackupDataValidationError(["Import would overflow exact currency or XP totals."]);
    }
    throw error;
  }
  if (![sessionXp, awardXp, sessionXp + awardXp, balance].every(Number.isSafeInteger)) {
    throw new BackupDataValidationError(["Import would exceed safe exact currency or XP totals."]);
  }
  if (mode === "merge" && balance < 0) {
    throw new BackupDataValidationError([
      "Merge would create a negative currency balance from conflicting spending histories; no data was changed.",
    ]);
  }
}

async function writeFavorites(
  txn: SQLiteAdapter,
  favorites: BackupData["gameFavorites"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  for (const f of favorites) {
    if (mode === "merge") {
      const ex = await txn.get<{ game_id: string }>(
        "SELECT game_id FROM game_favorites WHERE game_id = ?",
        [f.gameId],
      );
      if (ex) continue;
    }
    await txn.run(
      "INSERT INTO game_favorites (game_id, created_at) VALUES (?, ?)",
      [f.gameId, f.createdAt],
    );
    c.favoritesAdded += 1;
  }
}

async function writeDomainRatings(
  txn: SQLiteAdapter,
  ratings: BackupData["domainRatings"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  for (const d of ratings) {
    if (mode === "merge") {
      const ex = await txn.get<{
        rating: number;
        sessions: number;
        updated_at: number;
      }>(
        "SELECT rating, sessions, updated_at FROM domain_ratings WHERE domain = ?",
        [d.domain],
      );
      if (ex) {
        const rating = Math.max(ex.rating, d.rating);
        const sessions = Math.max(ex.sessions, d.sessions);
        const updatedAt = Math.max(ex.updated_at, d.updatedAt);
        await txn.run(
          "UPDATE domain_ratings SET rating = ?, sessions = ?, updated_at = ? WHERE domain = ?",
          [rating, sessions, updatedAt, d.domain],
        );
        c.domainRatingsUpdated += 1;
        continue;
      }
    }
    await txn.run(
      "INSERT INTO domain_ratings (domain, rating, sessions, updated_at) VALUES (?, ?, ?, ?)",
      [d.domain, d.rating, d.sessions, d.updatedAt],
    );
    c.domainRatingsUpdated += 1;
  }
}

async function writeTutorial(
  txn: SQLiteAdapter,
  states: BackupData["tutorialState"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  const incomingWins = (
    existing: {
      updated_at: number;
      completed: number;
      replay_requested: number;
      version: string | null;
    },
    incoming: BackupData["tutorialState"][number],
  ): boolean => {
    if (incoming.updatedAt !== existing.updated_at) {
      return incoming.updatedAt > existing.updated_at;
    }
    const existingKey = JSON.stringify([
      existing.version,
      existing.completed === 1,
      existing.replay_requested === 1,
    ]);
    const incomingKey = JSON.stringify([
      incoming.version,
      incoming.completed,
      incoming.replayRequested,
    ]);
    return incomingKey > existingKey;
  };

  for (const t of states) {
    if (mode === "merge") {
      const ex = await txn.get<{ game_id: string }>(
        "SELECT game_id FROM tutorial_state WHERE game_id = ?",
        [t.gameId],
      );
      if (ex) {
        const current = await txn.get<{
          completed: number;
          replay_requested: number;
          version: string | null;
          updated_at: number;
        }>(
          "SELECT completed, replay_requested, version, updated_at FROM tutorial_state WHERE game_id = ?",
          [t.gameId],
        );
        if (!current) {
          throw new Error(`tutorial state disappeared during merge (${t.gameId})`);
        }
        const winnerIsIncoming = incomingWins(current, t);
        const winner = winnerIsIncoming
          ? {
              replayRequested: t.replayRequested,
              version: t.version,
              updatedAt: t.updatedAt,
            }
          : {
              replayRequested: current.replay_requested === 1,
              version: current.version,
              updatedAt: current.updated_at,
            };
        const completed = current.completed === 1 || t.completed;
        await txn.run(
          "UPDATE tutorial_state SET completed = ?, replay_requested = ?, version = ?, updated_at = ? WHERE game_id = ?",
          [
            completed ? 1 : 0,
            winner.replayRequested ? 1 : 0,
            winner.version,
            winner.updatedAt,
            t.gameId,
          ],
        );
        c.tutorialsUpdated += 1;
        continue;
      }
    }
    await txn.run(
      "INSERT INTO tutorial_state (game_id, completed, replay_requested, version, updated_at) VALUES (?, ?, ?, ?, ?)",
      [
        t.gameId,
        t.completed ? 1 : 0,
        t.replayRequested ? 1 : 0,
        t.version,
        t.updatedAt,
      ],
    );
    c.tutorialsUpdated += 1;
  }
}

async function writeWorkouts(
  txn: SQLiteAdapter,
  workouts: BackupData["workoutInstances"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  const metadataJson = (w: BackupData["workoutInstances"][number]) =>
    w.metadata == null ? null : JSON.stringify(w.metadata);
  const skippedJson = (w: BackupData["workoutInstances"][number]) =>
    w.skippedIndices == null ? null : JSON.stringify(w.skippedIndices);
  for (const w of workouts) {
    const json = JSON.stringify(w.gameIds);
    const updatedAt = Math.max(w.createdAt, w.updatedAt);
    if (mode === "merge") {
      const ex = await txn.get<{ updated_at: number }>(
        "SELECT MAX(created_at, updated_at) AS updated_at FROM workout_instances WHERE date = ?",
        [w.date],
      );
      if (ex) {
        if (ex.updated_at >= updatedAt) {
          continue;
        }
        await txn.run(
          "UPDATE workout_instances SET game_ids_json = ?, status = ?, current_index = ?, skipped_indices_json = ?, reroll_attempt = ?, seed_version = ?, updated_at = ?, metadata_json = ? WHERE date = ?",
          [
            json,
            w.status,
            w.currentIndex,
            skippedJson(w),
            w.rerollAttempt,
            w.seedVersion,
            updatedAt,
            metadataJson(w),
            w.date,
          ],
        );
        c.workoutsUpdated += 1;
        continue;
      }
    }
    await txn.run(
      "INSERT INTO workout_instances (date, game_ids_json, status, current_index, skipped_indices_json, reroll_attempt, seed_version, created_at, updated_at, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        w.date,
        json,
        w.status,
        w.currentIndex,
        skippedJson(w),
        w.rerollAttempt,
        w.seedVersion,
        w.createdAt,
        updatedAt,
        metadataJson(w),
      ],
    );
    c.workoutsUpdated += 1;
  }
}

async function writeQuestDefinitions(
  txn: SQLiteAdapter,
  defs: BackupData["questDefinitions"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  for (const q of defs) {
    if (mode === "merge") {
      const ex = await txn.get<{ version: number }>(
        "SELECT version FROM quests WHERE id = ?",
        [q.id],
      );
      if (ex) {
        if (ex.version >= q.version) continue;
        await txn.run(
          "UPDATE quests SET kind = ?, title = ?, description = ?, criteria_json = ?, reward_xp = ?, reward_currency = ?, version = ? WHERE id = ?",
          [
            q.kind,
            q.title,
            q.description,
            toJson(q.criteria),
            q.rewardXp,
            q.rewardCurrency,
            q.version,
            q.id,
          ],
        );
        c.questDefinitionsUpdated += 1;
        continue;
      }
    }
    await txn.run(
      "INSERT INTO quests (id, kind, title, description, criteria_json, reward_xp, reward_currency, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        q.id,
        q.kind,
        q.title,
        q.description,
        toJson(q.criteria),
        q.rewardXp,
        q.rewardCurrency,
        q.version,
      ],
    );
    c.questDefinitionsUpdated += 1;
  }
}

async function writeQuestProgress(
  txn: SQLiteAdapter,
  progress: BackupData["questProgress"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  for (const p of progress) {
    if (mode === "merge") {
      const ex = await txn.get<{
        progress: number;
        completed_at: number | null;
        claimed_at: number | null;
      }>(
        "SELECT progress, completed_at, claimed_at FROM quest_progress WHERE quest_id = ? AND period = ?",
        [p.questId, p.period],
      );
      if (ex) {
        const progressVal = Math.max(ex.progress, p.progress);
        const completedAt = ex.completed_at ?? p.completedAt;
        const claimedAt = ex.claimed_at ?? p.claimedAt;
        await txn.run(
          "UPDATE quest_progress SET progress = ?, completed_at = ?, claimed_at = ? WHERE quest_id = ? AND period = ?",
          [progressVal, completedAt, claimedAt, p.questId, p.period],
        );
        c.questProgressUpdated += 1;
        continue;
      }
    }
    await txn.run(
      "INSERT INTO quest_progress (quest_id, period, progress, completed_at, claimed_at) VALUES (?, ?, ?, ?, ?)",
      [p.questId, p.period, p.progress, p.completedAt, p.claimedAt],
    );
    c.questProgressUpdated += 1;
  }
}

async function writeAchievementDefinitions(
  txn: SQLiteAdapter,
  defs: BackupData["achievementDefinitions"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  for (const d of defs) {
    if (mode === "merge") {
      const ex = await txn.get<{ version: number }>(
        "SELECT version FROM achievements WHERE id = ?",
        [d.id],
      );
      if (ex) {
        if (ex.version >= d.version) continue;
        await txn.run(
          "UPDATE achievements SET title = ?, description = ?, criteria_json = ?, reward_xp = ?, reward_currency = ?, version = ? WHERE id = ?",
          [
            d.title,
            d.description,
            toJson(d.criteria),
            d.rewardXp,
            d.rewardCurrency,
            d.version,
            d.id,
          ],
        );
        c.achievementDefinitionsUpdated += 1;
        continue;
      }
    }
    await txn.run(
      "INSERT INTO achievements (id, title, description, criteria_json, reward_xp, reward_currency, version) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        d.id,
        d.title,
        d.description,
        toJson(d.criteria),
        d.rewardXp,
        d.rewardCurrency,
        d.version,
      ],
    );
    c.achievementDefinitionsUpdated += 1;
  }
}

async function writeAchievementUnlocks(
  txn: SQLiteAdapter,
  unlocks: BackupData["achievementUnlocks"],
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  for (const u of unlocks) {
    if (mode === "merge") {
      const ex = await txn.get<{
        unlocked_at: number;
        claimed_at: number | null;
      }>(
        "SELECT unlocked_at, claimed_at FROM achievement_unlocks WHERE achievement_id = ?",
        [u.achievementId],
      );
      if (ex) {
        const unlockedAt = Math.min(ex.unlocked_at, u.unlockedAt);
        const claimedAt = ex.claimed_at ?? u.claimedAt;
        await txn.run(
          "UPDATE achievement_unlocks SET unlocked_at = ?, claimed_at = ? WHERE achievement_id = ?",
          [unlockedAt, claimedAt, u.achievementId],
        );
        c.achievementUnlocksUpdated += 1;
        continue;
      }
    }
    await txn.run(
      "INSERT INTO achievement_unlocks (achievement_id, unlocked_at, claimed_at) VALUES (?, ?, ?)",
      [u.achievementId, u.unlockedAt, u.claimedAt],
    );
    c.achievementUnlocksUpdated += 1;
  }
}

export async function applyData(
  txn: SQLiteAdapter,
  data: BackupData,
  mode: ImportMode,
  c: ImportCounters,
): Promise<void> {
  const gameSessions = dedupeNonNullKey(data.gameSessions, (s) => s.id);
  const domainRatings = dedupeNonNullKey(data.domainRatings, (d) => d.domain);
  const ratingHistory = dedupeNonNullKey(data.ratingHistory, (r) =>
    composite(r.sessionId, r.domain),
  );
  const currencyLedger = dedupeNonNullKey(
    data.currencyLedger,
    (e) => e.operationId,
  );
  const gameFavorites = dedupeNonNullKey(data.gameFavorites, (f) => f.gameId);
  const tutorialState = dedupeNonNullKey(data.tutorialState, (t) => t.gameId);
  const workoutInstances = dedupeNonNullKey(
    data.workoutInstances,
    (w) => w.date,
  );
  const questDefinitions = dedupeNonNullKey(data.questDefinitions, (q) => q.id);
  const questProgress = dedupeNonNullKey(data.questProgress, (q) =>
    composite(q.questId, q.period),
  );
  const achievementDefinitions = dedupeNonNullKey(
    data.achievementDefinitions,
    (a) => a.id,
  );
  const achievementUnlocks = dedupeNonNullKey(
    data.achievementUnlocks,
    (a) => a.achievementId,
  );
  const xpAwards = dedupeNonNullKey(data.xpAwards, xpAwardIdentity);

  if (mode === "replace") {
    await clearLocalDataInTransaction(txn);
  }

  const sanitizedProfile =
    mode === "replace"
      ? stripImportedProgressionFingerprint(data.profile)
      : data.profile;

  await writeProfile(txn, sanitizedProfile, mode, c);
  await writeFavorites(txn, gameFavorites, mode, c);
  await writeDomainRatings(txn, domainRatings, mode, c);
  await writeSessions(txn, gameSessions, mode, c);
  await writeRatingHistory(txn, ratingHistory, mode, c);
  await writeLedger(txn, currencyLedger, mode, c);
  await writeXpAwards(txn, xpAwards, mode, c);
  await writeTutorial(txn, tutorialState, mode, c);
  await writeWorkouts(txn, workoutInstances, mode, c);
  await writeQuestDefinitions(txn, questDefinitions, mode, c);
  await writeQuestProgress(txn, questProgress, mode, c);
  await writeAchievementDefinitions(txn, achievementDefinitions, mode, c);
  await writeAchievementUnlocks(txn, achievementUnlocks, mode, c);
  await validateImportedEconomy(txn, mode);
}

function summarizeWritten(c: ImportCounters): number {
  return (
    c.sessionsAdded +
    c.ratingHistoryAdded +
    c.ledgerAdded +
    c.xpAwardsAdded +
    c.favoritesAdded +
    c.domainRatingsUpdated +
    c.tutorialsUpdated +
    c.workoutsUpdated +
    c.questDefinitionsUpdated +
    c.questProgressUpdated +
    c.achievementDefinitionsUpdated +
    c.achievementUnlocksUpdated +
    (c.profileMerged ? 1 : 0)
  );
}

export async function applyImport(
  db: AppDatabase,
  parsed: ParsedBackup,
  mode: ImportMode,
  acknowledgedLossy?: LossyImportRecord,
): Promise<ImportResult> {
  const c = emptyCounters(mode);
  await db.transaction((txn) => applyData(txn, parsed.data, mode, c));
  return {
    ...c,
    totalWritten: summarizeWritten(c),
    ...(acknowledgedLossy ? { lossy: acknowledgedLossy } : {}),
  };
}

export async function buildDatabaseFromBackup(
  parsed: ParsedBackup,
  makeAdapter: () => Promise<SQLiteAdapter> | SQLiteAdapter,
): Promise<SQLiteAdapter> {
  const adapter = await makeAdapter();
  await initializeConnection(adapter);
  await runMigrations(adapter);
  const c = emptyCounters("replace");
  await adapter.transaction(async (txn) => {
    await applyData(txn, parsed.data, "replace", c);
  });
  return adapter;
}
