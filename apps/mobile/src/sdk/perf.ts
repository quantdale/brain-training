import { systemClock } from './timing';
import type { Clock } from './timing';
import { isDevBuild } from './types/qa';

/** Record-shape version — bump on breaking changes to the record contract. */
export const PERF_SCHEMA_VERSION = 1;

/** Ring-buffer capacity: enough recent sessions for a QA run to inspect. */
export const PERF_RING_CAPACITY = 128;

/** Stable event names; QA tooling keys off these literals. */
export type PerfEventName =
  | 'game-session-start'
  | 'game-first-interaction-latency'
  | 'session-persist-duration'
  | 'progress-snapshot-load'
  | 'bootstrap-db-init'
  | 'bootstrap-progression';

/** Extra record payload; values restricted so emission stays one-line JSON. */
export type PerfDetailValue = string | number | boolean;
export type PerfDetail = Readonly<Record<string, PerfDetailValue>>;

/**
 * One recorded mark or measure. `durationMs` exists on measures only and is
 * measured against the monotonic perf clock (never wall time).
 */
export interface PerfRecord {
  readonly schemaVersion: number;
  readonly kind: 'mark' | 'measure';
  readonly name: PerfEventName;
  readonly atMs: number;
  readonly durationMs?: number;
  readonly gameId?: string;
  readonly detail?: PerfDetail;
}

/** Open measurement handle; `end` records exactly once, later calls no-op. */
export interface PerfMeasure {
  end(detail?: PerfDetail): void;
}

export interface PerfEventContext {
  readonly gameId?: string;
  readonly detail?: PerfDetail;
}

const recentRecords: PerfRecord[] = [];
const pendingFirstInteraction = new Map<string, number>();
let perfClock: Clock = systemClock;

/**
 * Replace the monotonic clock used for durations (tests / deterministic QA).
 * Callers should `resetPerfForTests()` afterwards to restore the default.
 */
export function setPerfClockForTests(clock: Clock): void {
  perfClock = clock;
}

/** Clear the ring buffer + pending windows and restore the default clock. */
export function resetPerfForTests(): void {
  recentRecords.length = 0;
  pendingFirstInteraction.clear();
  perfClock = systemClock;
}

function pushRecord(record: PerfRecord): void {
  recentRecords.push(record);
  if (recentRecords.length > PERF_RING_CAPACITY) {
    recentRecords.shift();
  }
}

function emitPerfRecord(record: PerfRecord): void {
  // INVARIANT: Suppress stdout under automated test runners to avoid log noise while keeping the in-process ring buffer populated.
  if (
    process.env.NODE_TEST_CONTEXT !== undefined ||
    process.env.PERF_SILENT === '1'
  ) {
    return;
  }
  console.log(`[perf] ${JSON.stringify(record)}`);
}

function recordEvent(
  kind: PerfRecord['kind'],
  name: PerfEventName,
  context: PerfEventContext | undefined,
  durationMs?: number,
): void {
  if (!isDevBuild()) {
    return;
  }
  const record: PerfRecord = {
    schemaVersion: PERF_SCHEMA_VERSION,
    kind,
    name,
    atMs: Date.now(),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(context?.gameId !== undefined ? { gameId: context.gameId } : {}),
    ...(context?.detail !== undefined ? { detail: context.detail } : {}),
  };
  pushRecord(record);
  emitPerfRecord(record);
}

/** Record an instant mark (no duration). No-op outside dev builds. */
export function markPerfEvent(name: PerfEventName, context?: PerfEventContext): void {
  recordEvent('mark', name, context);
}

/**
 * Start a duration measure; call `end(detail?)` when the span closes. The
 * returned handle is safe to abandon: an un-ended measure simply never
 * reaches the buffer. In production builds the handle is a no-op.
 */
export function startPerfMeasure(name: PerfEventName, context?: PerfEventContext): PerfMeasure {
  if (!isDevBuild()) {
    return noopMeasure;
  }
  const startMs = perfClock.now();
  let ended = false;
  return {
    end(detail?: PerfDetail): void {
      if (ended) {
        return;
      }
      ended = true;
      // INVARIANT: Clamp at 0 so a backwards-moving test clock never emits a negative duration.
      recordEvent(
        'measure',
        name,
        { ...context, ...(detail !== undefined ? { detail } : {}) },
        Math.max(0, perfClock.now() - startMs),
      );
    },
  };
}

const noopMeasure: PerfMeasure = { end: () => {} };

/**
 * Mark a game session start and open its game-start→first-interaction
 * latency window. A later `markGameFirstInteraction(gameId)` closes it; a
 * new start for the same game overwrites any unconsumed window.
 */
export function markGameSessionStart(gameId: string): void {
  if (!isDevBuild()) {
    return;
  }
  pendingFirstInteraction.set(gameId, perfClock.now());
  recordEvent('mark', 'game-session-start', { gameId });
}

/**
 * Close the game-start→first-interaction window opened by
 * `markGameSessionStart`. Silent no-op when no window is pending (already
 * consumed, or a touch before the session began).
 */
export function markGameFirstInteraction(gameId: string): void {
  if (!isDevBuild()) {
    return;
  }
  const startMs = pendingFirstInteraction.get(gameId);
  if (startMs === undefined) {
    return;
  }
  pendingFirstInteraction.delete(gameId);
  recordEvent(
    'measure',
    'game-first-interaction-latency',
    { gameId },
    Math.max(0, perfClock.now() - startMs),
  );
}

/**
 * Measure a session-completion persistence span (the completion DB write as
 * observed by the caller). End with `{ outcome: … }` describing how the
 * write resolved (e.g. `'succeeded'` / `'failed'` / `'superseded'`).
 */
export function trackSessionPersist(gameId: string): PerfMeasure {
  return startPerfMeasure('session-persist-duration', { gameId });
}

/**
 * Measure a progress-snapshot load (projection query path). End with
 * `{ outcome: 'rows' | 'fallback' | 'error', rowCount? }`.
 */
export function trackProgressSnapshotLoad(): PerfMeasure {
  return startPerfMeasure('progress-snapshot-load');
}

/**
 * Snapshot of the most recent records, oldest → newest. Empty outside dev
 * builds, so QA tooling may call it unconditionally.
 */
export function getRecentPerfRecords(): readonly PerfRecord[] {
  if (!isDevBuild()) {
    return [];
  }
  return [...recentRecords];
}
