import type { Clock } from './timing';
import { systemClock } from './timing';

export type SessionStatus = 'created' | 'active' | 'paused' | 'completed' | 'abandoned';

/** Thrown when a session transition is not allowed in the current state. */
export class IllegalTransitionError extends Error {
  constructor(
    readonly from: SessionStatus,
    readonly to: SessionStatus,
    readonly method?: string,
  ) {
    const via = method !== undefined ? ` via ${method}()` : '';
    super(`Illegal session transition: ${from} → ${to}${via}`);
    this.name = 'IllegalTransitionError';
  }
}

export interface SessionLifecycleOptions {
  clock?: Clock;
  onStatusChange?: (status: SessionStatus, previous: SessionStatus) => void;
}

/**
 * Reference `SessionLifecycle` service. Games drive it from their own UI;
 * the app auto-pauses on backgrounding (constitution §11).
 */
export class SessionLifecycle {
  private status_: SessionStatus = 'created';
  private activeAccumMs = 0;
  private pausedAccumMs = 0;
  private segmentStartMs: number | null = null;
  private segmentKind: 'active' | 'paused' | null = null;
  private readonly clock: Clock;
  private readonly onStatusChange?: (status: SessionStatus, previous: SessionStatus) => void;

  constructor(options: SessionLifecycleOptions = {}) {
    this.clock = options.clock ?? systemClock;
    this.onStatusChange = options.onStatusChange;
  }

  get status(): SessionStatus {
    return this.status_;
  }

  start(): void {
    this.transition('start', 'active', 'active', ['created']);
  }

  pause(): void {
    this.transition('pause', 'paused', 'paused', ['active']);
  }

  resume(): void {
    this.transition('resume', 'active', 'active', ['paused']);
  }

  complete(): void {
    this.transition('complete', 'completed', null, ['active', 'paused']);
  }

  abandon(): void {
    this.transition('abandon', 'abandoned', null, ['active', 'paused']);
  }

  elapsedMs(): number {
    // INVARIANT: Clamp at 0 so a backwards-moving injectable/test clock never produces negative duration.
    return Math.max(
      0,
      this.activeAccumMs +
        (this.segmentKind === 'active' && this.segmentStartMs !== null
          ? this.clock.now() - this.segmentStartMs
          : 0),
    );
  }

  pausedDurationMs(): number {
    return Math.max(
      0,
      this.pausedAccumMs +
        (this.segmentKind === 'paused' && this.segmentStartMs !== null
          ? this.clock.now() - this.segmentStartMs
          : 0),
    );
  }

  private transition(
    method: string,
    to: SessionStatus,
    openSegment: 'active' | 'paused' | null,
    fromAllowed: readonly SessionStatus[],
  ): void {
    const from = this.status_;
    if (!fromAllowed.includes(from)) {
      throw new IllegalTransitionError(from, to, method);
    }

    // INVARIANT: Bank closed segment clamped at 0 so a backwards test clock cannot decrement accumulated time.
    if (this.segmentKind !== null && this.segmentStartMs !== null) {
      const segmentMs = Math.max(0, this.clock.now() - this.segmentStartMs);
      if (this.segmentKind === 'active') {
        this.activeAccumMs += segmentMs;
      } else {
        this.pausedAccumMs += segmentMs;
      }
      this.segmentStartMs = null;
      this.segmentKind = null;
    }

    if (openSegment !== null) {
      this.segmentStartMs = this.clock.now();
      this.segmentKind = openSegment;
    }

    this.status_ = to;
    this.onStatusChange?.(to, from);
  }
}

/**
 * Is this status terminal — the session can no longer make progress?
 *
 * Exported (Change 074) because "can this session be discarded and replaced?"
 * is a question several call sites need to answer, and answering it by
 * re-listing `'completed' | 'abandoned'` at each site is how a fourth status
 * would be added to one place and missed in another.
 */
export function isTerminalSessionStatus(status: SessionStatus): boolean {
  return status === 'completed' || status === 'abandoned';
}

/**
 * A second session was started while a non-terminal one was still running
 * (Change 074).
 *
 * A named error rather than a silent replacement, because the two possible
 * responses — discard the live session, or keep it — both lose something, and
 * which one is correct depends on intent the host does not have. Before this,
 * the host always discarded it silently.
 */
export class DuplicateSessionStartError extends Error {
  readonly gameId: string;
  readonly currentStatus: SessionStatus;

  constructor(gameId: string, currentStatus: SessionStatus) {
    super(
      `Duplicate session start for "${gameId}": a session is still ${currentStatus}. ` +
        `Starting again would abandon live play (its timer keeps running and its ` +
        `completion is dropped). Complete or abandon the running session first, ` +
        `or ignore this error if the second call was spurious.`,
    );
    this.name = 'DuplicateSessionStartError';
    this.gameId = gameId;
    this.currentStatus = currentStatus;
  }
}
