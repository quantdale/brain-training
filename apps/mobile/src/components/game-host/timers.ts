import { useEffect, useLayoutEffect, useRef } from 'react';

import type { Clock } from '@/sdk';

// INVARIANT: Scheduled game timers bind { registrationId, cueEpoch } so stale callbacks racing pause, cue advance, or unmount are discarded as no-ops.
export interface TimerRegistrationToken {
  readonly registrationId: number;
  readonly cueEpoch: number | string | undefined;
}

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

// INVARIANT: Pause-safe deadline preserves remaining budget while inactive and reschedules early setTimeout wakeups until the monotonic clock reaches deadlineMs.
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

      // INVARIANT: Mark the window terminal and retire its token before invoking onFire so a synchronous state transition cannot double-subtract the window during cleanup.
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
