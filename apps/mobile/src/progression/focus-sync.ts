/**
 * Focus-time progression-sync throttle (hardening packet, finding 1).
 *
 * Home, Profile, and Rewards share focus-time progression work. Equivalent
 * reads reuse the bounded quest snapshot; a changed session or calendar day
 * must not inherit an older in-flight result.
 *
 * Unlike a pure time window, the gate is INPUT-AWARE: the newest persisted
 * session is fingerprinted, and a changed fingerprint always forces a sync.
 * A completion performed in-app is therefore never hidden by the window, even
 * when the player reaches the next surface in under the minimum interval.
 *
 * The state is module-level (one process-wide gate): the surfaces read the
 * same persisted progression, so one sync refreshes all of them, and Rewards
 * (which remounts per visit rather than focusing) is throttled across visits
 * too. `resetProgressionFocusSyncForTests` keeps unit tests isolated.
 */
import type { AppDatabase } from '@/db';
import { localDateForTimestamp } from '@/platform/local-calendar';
import type { QuestSnapshot } from '@/quests';

/** Minimum age of the last successful sync before a focus schedules another. */
export const FOCUS_PROGRESSION_SYNC_MIN_MS = 5000;

/** Identity of the newest persisted session (the sync's primary input). */
export interface ProgressionInput {
  readonly id: string;
  readonly completedAt: number;
}

interface SyncInput {
  nowMs: number;
  day: string | null;
  fingerprint: string;
  revision: number;
}

let revision = 0;
let lastSuccess: (SyncInput & { snapshot: QuestSnapshot | null }) | null = null;
let inFlight: (SyncInput & { promise: Promise<QuestSnapshot> }) | null = null;

/**
 * Stable identity of the newest session. An absent newest session maps to `''`
 * (not null) so a fresh gate still syncs exactly once before throttling.
 */
export function progressionInputFingerprint(
  newest: ProgressionInput | null | undefined,
): string {
  return newest ? `${newest.id}@${newest.completedAt}` : '';
}

/**
 * Pure decision (unit-tested): a changed input always syncs — a completion
 * performed in-app is never hidden by the window; otherwise sync only when the
 * window elapsed since the last successful sync.
 */
export function shouldSyncProgression(
  lastSyncMs: number,
  nowMs: number,
  fingerprint: string,
  lastFingerprint: string | null,
): boolean {
  if (lastFingerprint !== fingerprint) {
    return true;
  }
  const elapsed = nowMs - lastSyncMs;
  return elapsed < 0 || elapsed > FOCUS_PROGRESSION_SYNC_MIN_MS;
}

function differsFrom(previous: SyncInput, current: SyncInput): boolean {
  return previous.revision !== current.revision || previous.day !== current.day ||
    shouldSyncProgression(previous.nowMs, current.nowMs, current.fingerprint, previous.fingerprint);
}

/** Decision against the shared gate state. */
export function progressionFocusSyncDue(nowMs: number, fingerprint: string): boolean {
  return lastSuccess === null || differsFrom(lastSuccess, {
    nowMs, fingerprint, day: localDateForTimestamp(nowMs), revision,
  });
}

/**
 * Record a successful full sync. Call only after `refreshProgression` resolves
 * so a failed sync is retried on the next focus instead of being throttled.
 */
export function markProgressionSynced(
  nowMs: number,
  fingerprint: string,
  snapshot: QuestSnapshot | null,
): void {
  lastSuccess = { nowMs, fingerprint, day: localDateForTimestamp(nowMs), snapshot, revision };
}

/** A committed reward or restore can change progression without a new session. */
export function invalidateProgressionFocusSync(): void {
  revision += 1;
  lastSuccess = null;
}

/**
 * Run the (mockable) sync exactly once when a window is open: the first caller
 * executes it, concurrent callers join the same attempt, and the gate is only
 * marked after the sync resolves. A rejection leaves the window open so the
 * next focus retries.
 */
export async function runProgressionSync(
  sync: (now: Date) => Promise<QuestSnapshot>,
  now: Date,
  fingerprint: string,
): Promise<QuestSnapshot> {
  const nowMs = now.getTime();
  const input = { nowMs, fingerprint, day: localDateForTimestamp(nowMs), revision };
  while (inFlight !== null) {
    const previous = inFlight;
    if (!differsFrom(previous, input)) return previous.promise;
    // A newer input cannot consume the old snapshot, but syncs write to the
    // same database, so wait for the old attempt (even if it failed) first.
    await previous.promise.catch(() => undefined);
  }
  if (lastSuccess?.snapshot && !differsFrom(lastSuccess, input)) return lastSuccess.snapshot;

  input.revision = revision;
  const promise = sync(now);
  const attempt = { ...input, promise };
  inFlight = attempt;
  try {
    const snapshot = await promise;
    if (inFlight === attempt && input.revision === revision) lastSuccess = { ...input, snapshot };
    return snapshot;
  } finally {
    if (inFlight === attempt) inFlight = null;
  }
}

/**
 * Quest snapshot from the last successful sync, reused by Profile when its
 * focus is throttled (the persisted rows are unchanged inside the window).
 */
export function lastSyncedQuestSnapshot(): QuestSnapshot | null {
  return lastSuccess?.snapshot ?? null;
}

/**
 * Cheap newest-session read for the fingerprint. Partial test doubles and a
 * degraded db legitimately lack `listRecent`; those map to "no input" rather
 * than failing the surface load.
 */
export async function readNewestProgressionInput(
  db: AppDatabase,
  throughMs: number,
): Promise<ProgressionInput | null> {
  try {
    const listRecent = db.sessions?.listRecent;
    if (typeof listRecent !== 'function') {
      return null;
    }
    const rows = await listRecent.call(db.sessions, 1, throughMs);
    const newest = rows[0];
    return newest ? { id: newest.id, completedAt: newest.completedAt } : null;
  } catch {
    return null;
  }
}

/** Test-only: reset the shared gate so suites start from a clean window. */
export function resetProgressionFocusSyncForTests(): void {
  invalidateProgressionFocusSync();
  inFlight = null;
}
