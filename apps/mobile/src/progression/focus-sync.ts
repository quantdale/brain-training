import type { AppDatabase } from '@/db';
import { localDateForTimestamp } from '@/platform/local-calendar';
import type { QuestSnapshot } from '@/quests';

export const FOCUS_PROGRESSION_SYNC_MIN_MS = 5000;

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

export function progressionInputFingerprint(
  newest: ProgressionInput | null | undefined,
): string {
  return newest ? `${newest.id}@${newest.completedAt}` : '';
}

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

export function progressionFocusSyncDue(nowMs: number, fingerprint: string): boolean {
  return lastSuccess === null || differsFrom(lastSuccess, {
    nowMs, fingerprint, day: localDateForTimestamp(nowMs), revision,
  });
}

export function markProgressionSynced(
  nowMs: number,
  fingerprint: string,
  snapshot: QuestSnapshot | null,
): void {
  lastSuccess = { nowMs, fingerprint, day: localDateForTimestamp(nowMs), snapshot, revision };
}

export function invalidateProgressionFocusSync(): void {
  revision += 1;
  lastSuccess = null;
}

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

export function lastSyncedQuestSnapshot(): QuestSnapshot | null {
  return lastSuccess?.snapshot ?? null;
}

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

export function resetProgressionFocusSyncForTests(): void {
  invalidateProgressionFocusSync();
  inFlight = null;
}
