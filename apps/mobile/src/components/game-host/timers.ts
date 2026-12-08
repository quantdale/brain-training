/**
 * Pause-aware timer helpers for GameHost-based games (campaign 010, debt D1).
 *
 * Every game screen duplicated the same effect shape: run an interval/timeout
 * only while the relevant phase is live, and cancel it while paused so pause
 * freezes timing. These helpers centralize that invariant:
 *
 * - the timer exists only while `active` is true (games pass
 *   `phase === '…' && !state.paused`);
 * - the callback is kept in a ref, so changing handler identity does not
 *   restart the timer mid-interval;
 * - cleanup clears the timer on deactivation/unmount.
 *
 * Gameplay time must always come from the session lifecycle / monotonic clock
 * carried through dispatched actions — these helpers only pace the ticks.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';

import type { Clock } from '@/sdk';

/**
 * Epoch-bound registration token attached to scheduled game timers (`PR-16`).
 *
 * A callback may only execute if both its monotonic `registrationId` and its
 * `cueEpoch` still match the active timer registration and latest committed
 * phase state. Any stale callback that races pause, cue advance, or unmount is
 * discarded as a no-op.
 */
export interface TimerRegistrationToken {
  readonly registrationId: number;
  readonly cueEpoch: number | string | undefined;
}

/** Run `onTick` every `ms` while `active`; cancel otherwise. */
export function useGameInterval(active: boolean, onTick: () => void, ms: number): void {
  const onTickRef = useRef(onTick);
  useEffect(() => {
    onTickRef.current = onTick;
  });
  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = setInterval(() => onTickRef.current(), ms);
    return () => clearInterval(timer);
  }, [active, ms]);
}

/**
 * Fire `onFire` once after `ms` while `active`; cancel otherwise.
 *
 * Optionally binds the scheduled timeout to `cueEpoch` (`PR-16`) so that any
 * stale callback firing after a cue advance, pause, or re-registration is
 * discarded as a no-op.
 */
export function useGameTimeout(
  active: boolean,
  onFire: () => void,
  ms: number,
  cueEpoch?: number | string,
): void {
  const onFireRef = useRef(onFire);
  const registrationIdRef = useRef(0);
  const activeTokenRef = useRef<TimerRegistrationToken | null>(null);
  const latestStateRef = useRef<{ active: boolean; cueEpoch: number | string | undefined }>({
    active,
    cueEpoch,
  });

  useLayoutEffect(() => {
    onFireRef.current = onFire;
    latestStateRef.current = { active, cueEpoch };
  });

  useEffect(() => {
    registrationIdRef.current += 1;
    const registrationId = registrationIdRef.current;

    if (!active) {
      activeTokenRef.current = null;
      return;
    }

    const token: TimerRegistrationToken = { registrationId, cueEpoch };
    activeTokenRef.current = token;

    const timer = setTimeout(() => {
      if (
        activeTokenRef.current === null ||
        activeTokenRef.current.registrationId !== token.registrationId ||
        activeTokenRef.current.cueEpoch !== token.cueEpoch ||
        !latestStateRef.current.active ||
        latestStateRef.current.cueEpoch !== token.cueEpoch
      ) {
        return;
      }
      activeTokenRef.current = null;
      onFireRef.current();
    }, Math.max(0, ms));

    return () => {
      clearTimeout(timer);
      if (activeTokenRef.current?.registrationId === token.registrationId) {
        activeTokenRef.current = null;
      }
    };
  }, [active, cueEpoch, ms]);
}

/**
 * Fire once after a pause-safe, epoch-safe deadline.
 *
 * Unlike `useGameTimeout`, this helper preserves the remaining budget when
 * `active` is temporarily disabled for a pause. `resetKey` identifies a new
 * gameplay window; changing it (or advancing `cueEpoch`) starts a fresh
 * duration even when the phase happens to reuse the same timeout value.
 *
 * Guarantees (`PR-16`):
 * - Every scheduled timeout carries a `{ registrationId, cueEpoch }` token;
 *   callbacks that wake after pause, re-registration, or cue advance are
 *   discarded as no-ops.
 * - If `setTimeout` wakes before the monotonic clock reaches `deadlineMs`
 *   (`clock.now() < deadlineMs`), the remaining delta is rescheduled instead
 *   of firing early.
 */
export function useGameDeadlineTimeout(
  active: boolean,
  onFire: () => void,
  durationMs: number,
  clock: Clock,
  resetKey: string | number,
  cueEpoch?: number | string,
): void {
  const effectiveCueEpoch = cueEpoch ?? resetKey;
  const onFireRef = useRef(onFire);
  const registrationIdRef = useRef(0);
  const activeTokenRef = useRef<TimerRegistrationToken | null>(null);
  const latestStateRef = useRef<{ active: boolean; cueEpoch: number | string }>({
    active,
    cueEpoch: effectiveCueEpoch,
  });
  const deadlineRef = useRef<{
    key: string | number;
    cueEpoch: number | string;
    remainingMs: number;
    activeSinceMs: number | null;
  } | null>(null);

  useLayoutEffect(() => {
    onFireRef.current = onFire;
    latestStateRef.current = { active, cueEpoch: effectiveCueEpoch };
  });

  useEffect(() => {
    const duration = Math.max(0, durationMs);
    const previous = deadlineRef.current;
    const isFreshWindow =
      previous === null ||
      previous.key !== resetKey ||
      previous.cueEpoch !== effectiveCueEpoch;
    const deadline = isFreshWindow
      ? {
          key: resetKey,
          cueEpoch: effectiveCueEpoch,
          remainingMs: duration,
          activeSinceMs: null,
        }
      : previous;
    deadlineRef.current = deadline;

    registrationIdRef.current += 1;
    const registrationId = registrationIdRef.current;

    if (!active) {
      activeTokenRef.current = null;
      if (deadline.activeSinceMs !== null) {
        deadline.remainingMs = Math.max(
          0,
          deadline.remainingMs - Math.max(0, clock.now() - deadline.activeSinceMs),
        );
        deadline.activeSinceMs = null;
      }
      return;
    }

    const token: TimerRegistrationToken = {
      registrationId,
      cueEpoch: effectiveCueEpoch,
    };
    activeTokenRef.current = token;

    const startedAt = clock.now();
    deadline.activeSinceMs = startedAt;
    const deadlineMs = startedAt + deadline.remainingMs;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const isTokenCurrent = (): boolean =>
      activeTokenRef.current !== null &&
      activeTokenRef.current.registrationId === token.registrationId &&
      activeTokenRef.current.cueEpoch === token.cueEpoch &&
      latestStateRef.current.active &&
      latestStateRef.current.cueEpoch === token.cueEpoch;

    const handleWake = () => {
      timer = null;
      if (!isTokenCurrent()) {
        return;
      }

      const now = clock.now();
      if (now < deadlineMs) {
        const remaining = deadlineMs - now;
        deadline.remainingMs = remaining;
        deadline.activeSinceMs = now;
        timer = setTimeout(handleWake, Math.max(1, Math.ceil(remaining)));
        return;
      }

      // Mark the window terminal and retire the token before invoking user
      // code. A synchronous state transition can otherwise trigger cleanup
      // that subtracts the same window a second time.
      activeTokenRef.current = null;
      deadline.activeSinceMs = null;
      deadline.remainingMs = 0;
      onFireRef.current();
    };

    timer = setTimeout(handleWake, deadline.remainingMs);

    return () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (activeTokenRef.current?.registrationId === token.registrationId) {
        activeTokenRef.current = null;
      }
      if (deadline.activeSinceMs !== null) {
        deadline.remainingMs = Math.max(
          0,
          deadline.remainingMs - Math.max(0, clock.now() - deadline.activeSinceMs),
        );
        deadline.activeSinceMs = null;
      }
    };
  }, [active, clock, durationMs, effectiveCueEpoch, resetKey]);
}
