import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useRouteFocusEffect } from '@/routing/use-route-focus-effect';

import { DuplicateSessionStartError, SessionLifecycle, isTerminalSessionStatus, systemClock } from '@/sdk';
import type { Clock, SessionStatus } from '@/sdk';

import { markGameSessionStart } from '@/sdk/perf';
import { createSessionId } from './session-identity';
import { useWorkoutSessionLaunch } from '@/workout/session-launch-context';
import { registerWorkoutSessionLaunch } from '@/workout/session-provenance';

export interface SessionStartIdentity {
  readonly sessionId: string;
  readonly startedAtMs: number;
}

export interface SessionWallClock {
  readonly startedAtMs: number;
  readonly completedAtMs: number;
}

// SAFETY: Clamp startedAtMs <= nowMs on wall-clock step-back (NTP/manual change) while keeping completedAt on current clock so repository rejects never discard finished sessions.
export function resolveSessionWallClock(startedAtMs: number, nowMs: number): SessionWallClock {
  return { startedAtMs: Math.min(startedAtMs, nowMs), completedAtMs: nowMs };
}

export interface UseGameSessionOptions {
  readonly gameId: string;
  readonly clock?: Clock;
  readonly canPause?: () => boolean;
  readonly onPause?: () => void;
}

export interface GameSessionController {
  begin(): SessionStartIdentity;
  beginIfIdle(onBegin?: (identity: SessionStartIdentity) => void): boolean;
  requestPause(): boolean;
  resume(): void;
  resumeIfPaused(): boolean;
  completeIfActive(): void;
  completionWallClock(startedAtMs: number): SessionWallClock;
  abandonIfActive(): void;
  elapsedMs(): number;
  pausedDurationMs(): number;
  status(): SessionStatus | null;
  claimFinalize(): boolean;
  isCurrentSession(sessionId: string | null | undefined): boolean;
}

export function useGameSession(options: UseGameSessionOptions): GameSessionController {
  const { gameId, clock = systemClock } = options;
  const workoutLaunch = useWorkoutSessionLaunch();

  const lifecycleRef = useRef<SessionLifecycle | null>(null);
  const finalizedRef = useRef(false);
  const currentSessionIdRef = useRef<string | null>(null);

  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const requestPause = useCallback((): boolean => {
    const lifecycle = lifecycleRef.current;
    if (lifecycle === null || lifecycle.status !== 'active') {
      return false;
    }
    const { canPause, onPause } = optionsRef.current;
    if (canPause !== undefined && !canPause()) {
      return false;
    }
    lifecycle.pause();
    onPause?.();
    return true;
  }, []);

  // SAFETY: Auto-pause on Stack screen blur or app background through the guarded pause path; focus/foreground never auto-resumes.
  useRouteFocusEffect(useCallback(() => () => {
    requestPause();
  }, [requestPause]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        requestPause();
      }
    });
    return () => subscription.remove();
  }, [requestPause]);

  // SAFETY: Reject duplicate begin() while a previous session is non-terminal; publish lifecycle before throwable work and abandon+clear on failure so live timers cannot leak.
  const begin = useCallback((): SessionStartIdentity => {
    const previous = lifecycleRef.current;
    if (previous !== null && !isTerminalSessionStatus(previous.status)) {
      throw new DuplicateSessionStartError(gameId, previous.status);
    }

    const lifecycle = new SessionLifecycle({ clock });
    lifecycle.start();
    lifecycleRef.current = lifecycle;
    try {
      finalizedRef.current = false;
      markGameSessionStart(gameId);
      const sessionId = createSessionId(gameId);
      currentSessionIdRef.current = sessionId;
      // SAFETY: Match workout launch gameId against this screen so tampered route params cannot claim another game's completion.
      if (workoutLaunch?.gameId === gameId) {
        registerWorkoutSessionLaunch(sessionId, workoutLaunch);
      }
      return { sessionId, startedAtMs: Date.now() };
    } catch (error) {
      lifecycle.abandon();
      lifecycleRef.current = null;
      currentSessionIdRef.current = null;
      throw error;
    }
  }, [clock, gameId, workoutLaunch]);

  const beginIfIdle = useCallback(
    (onBegin?: (identity: SessionStartIdentity) => void): boolean => {
      const previous = lifecycleRef.current;
      if (previous !== null && !isTerminalSessionStatus(previous.status)) {
        return false;
      }
      const identity = begin();
      onBegin?.(identity);
      return true;
    },
    [begin],
  );

  return {
    begin,
    beginIfIdle,

    requestPause,

    resume: useCallback(() => {
      lifecycleRef.current?.resume();
    }, []),

    // SAFETY: Guard resume against rapid double-taps or completion races while PauseOverlay unmounts so illegal SDK transitions are no-ops instead of crashes.
    resumeIfPaused: useCallback((): boolean => {
      const lifecycle = lifecycleRef.current;
      if (lifecycle === null || lifecycle.status !== 'paused') {
        return false;
      }
      lifecycle.resume();
      return true;
    }, []),

    completeIfActive: useCallback(() => {
      const lifecycle = lifecycleRef.current;
      if (
        lifecycle !== null &&
        lifecycle.status !== 'completed' &&
        lifecycle.status !== 'abandoned'
      ) {
        lifecycle.complete();
      }
    }, []),

    completionWallClock: useCallback(
      (startedAtMs: number) => resolveSessionWallClock(startedAtMs, Date.now()),
      [],
    ),

    abandonIfActive: useCallback(() => {
      const lifecycle = lifecycleRef.current;
      if (
        lifecycle !== null &&
        lifecycle.status !== 'completed' &&
        lifecycle.status !== 'abandoned'
      ) {
        lifecycle.abandon();
      }
    }, []),

    elapsedMs: useCallback(() => lifecycleRef.current?.elapsedMs() ?? 0, []),
    pausedDurationMs: useCallback(() => lifecycleRef.current?.pausedDurationMs() ?? 0, []),
    status: useCallback(() => lifecycleRef.current?.status ?? null, []),
    claimFinalize: useCallback(() => {
      if (finalizedRef.current) {
        return false;
      }
      finalizedRef.current = true;
      return true;
    }, []),
    isCurrentSession: useCallback(
      (sessionId: string | null | undefined) =>
        sessionId !== null &&
        sessionId !== undefined &&
        currentSessionIdRef.current === sessionId,
      [],
    ),
  };
}
