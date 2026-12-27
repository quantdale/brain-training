/** Millisecond-resolution clock. Implementations must be monotonic. */
export interface Clock {
  now(): number;
}

/** Wrap any finite clock source so wall-clock rollback cannot move time back. */
export function createMonotonicClock(readNow: () => number): Clock {
  let lastNow = Number.NEGATIVE_INFINITY;
  return {
    now: () => {
      const candidate = readNow();
      // INVARIANT: Never step backwards if the underlying clock source rolls back or returns non-finite values.
      if (!Number.isFinite(candidate)) {
        return lastNow === Number.NEGATIVE_INFINITY ? 0 : lastNow;
      }
      lastNow = Math.max(lastNow, candidate);
      return lastNow;
    },
  };
}

const readSystemNow = () => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    const perfNow = performance.now();
    if (Number.isFinite(perfNow)) return perfNow;
  }
  return Date.now();
};

/**
 * Real monotonic clock. Prefers `performance.now()` (monotonic, high
 * resolution, available on Hermes/RN, Node ≥ 16, and browsers) and falls back
 * to a rollback-safe `Date.now()` source where unavailable.
 */
export const systemClock: Clock = createMonotonicClock(readSystemNow);

/** Fake clock for tests: manual `advance`/`set` control over time. */
export interface FakeClock extends Clock {
  advance(ms: number): number;
  set(ms: number): void;
}

/** Create a fake clock starting at `initialNow` ms (default 0). */
export function createFakeClock(initialNow = 0): FakeClock {
  let nowMs = initialNow;
  return {
    now: () => nowMs,
    advance: (ms: number) => {
      nowMs += ms;
      return nowMs;
    },
    set: (ms: number) => {
      nowMs = ms;
    },
  };
}

/** Stopwatch measuring elapsed time against a clock; 0 before `start()`. */
export class Stopwatch {
  private startMs: number | null = null;

  constructor(private readonly clock: Clock = systemClock) {}

  start(): void {
    this.startMs = this.clock.now();
  }

  elapsedMs(): number {
    return this.startMs === null ? 0 : this.clock.now() - this.startMs;
  }

  reset(): void {
    this.startMs = null;
  }

  get isRunning(): boolean {
    return this.startMs !== null;
  }
}
