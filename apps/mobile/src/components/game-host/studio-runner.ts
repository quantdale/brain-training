import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Animated, Easing, Platform } from 'react-native';

import type { TutorialLifecycle } from '@/sdk';

import {
  persistStudioGameSession,
  type StudioSessionCommitInput,
  type StudioSessionCommitOutcome,
  type StudioSessionPersistence,
} from './studio-persist';
import type { GameSessionController } from './use-game-session';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface StudioReducerResult<S, A> {
  readonly state: S;
  readonly stateRef: { readonly current: S };
  readonly dispatch: (action: A) => void;
  readonly applyAction: (action: A) => S | null;
}

export function useStudioReducer<S, A>(
  reducer: (state: S, action: A) => S,
  createInitialState: () => S,
): StudioReducerResult<S, A> {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);
  const stateRef = useRef<S>(state);

  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: A): S | null => {
      const current = stateRef.current;
      const next = reducer(current, action);
      stateRef.current = next;
      dispatch(action);
      return next === current ? null : next;
    },
    [reducer],
  );

  return { state, stateRef, dispatch, applyAction };
}

export function useStudioTutorialAutoOpen(
  tutorial: TutorialLifecycle,
  gameId: string,
  onOpen: () => void,
): void {
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  });

  useEffect(() => {
    if (tutorial.shouldShowTutorial(gameId)) {
      onOpenRef.current();
    }
  }, [gameId, tutorial]);
}

export interface StudioFeedbackMotionOptions {
  readonly activePlaying: boolean;
  readonly roundTrigger: number;
  readonly shouldShake: boolean;
  readonly shakeTrigger: unknown;
  readonly reducedMotion: boolean;
  readonly initialScale?: number;
  readonly stiffness?: number;
  readonly damping?: number;
}

export interface StudioFeedbackMotion {
  readonly cardScale: Animated.Value;
  readonly shakeX: Animated.Value;
}

export function useStudioFeedbackMotion(
  options: StudioFeedbackMotionOptions,
): StudioFeedbackMotion {
  const {
    activePlaying,
    roundTrigger,
    shouldShake,
    shakeTrigger,
    reducedMotion,
    initialScale = 0.96,
    stiffness = 420,
    damping = 22,
  } = options;
  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!activePlaying || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(initialScale);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness,
      damping,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [activePlaying, cardScale, damping, initialScale, reducedMotion, roundTrigger, stiffness]);

  useEffect(() => {
    if (!shouldShake || reducedMotion) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -7,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 60,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
        duration: 50,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, shakeTrigger, shakeX, shouldShake]);

  return { cardScale, shakeX };
}

export interface StudioSessionFinalizeOptions {
  readonly shouldFinalize: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly session: GameSessionController;
  readonly persister?: StudioSessionPersistence;
  readonly buildPayload: (timing: {
    readonly sessionId: string;
    readonly startedAtMs: number;
    readonly completedAtMs: number;
    readonly activeDurationMs: number;
    readonly pausedDurationMs: number;
  }) => StudioSessionCommitInput;
  readonly onBeforePersist?: () => void;
  readonly onPersistStarted: () => void;
  readonly onPersistSettled: (outcome: StudioSessionCommitOutcome) => void;
}

export function useStudioSessionFinalize(options: StudioSessionFinalizeOptions): void {
  const { shouldFinalize, sessionId, startedAtMs, session, persister } = options;
  const callbacksRef = useRef(options);
  useEffect(() => {
    callbacksRef.current = options;
  });

  useEffect(() => {
    if (
      !shouldFinalize ||
      sessionId === null ||
      startedAtMs === null ||
      !session.claimFinalize()
    ) {
      return;
    }

    session.completeIfActive();
    callbacksRef.current.onBeforePersist?.();

    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const wallClock = session.completionWallClock(startedAtMs);
    const payload = callbacksRef.current.buildPayload({
      sessionId,
      startedAtMs: wallClock.startedAtMs,
      completedAtMs: wallClock.completedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });

    callbacksRef.current.onPersistStarted();

    void persistStudioGameSession(payload, persister).then((outcome) => {
      if (!session.isCurrentSession(sessionId)) return;
      callbacksRef.current.onPersistSettled(outcome);
    });
  }, [persister, session, sessionId, shouldFinalize, startedAtMs]);
}

export function useWebKeydown(
  active: boolean,
  onKeyDown: (event: KeyboardEvent) => void,
): void {
  const onKeyDownRef = useRef(onKeyDown);
  useEffect(() => {
    onKeyDownRef.current = onKeyDown;
  });

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !active) {
      return;
    }
    const listener = (event: KeyboardEvent) => onKeyDownRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [active]);
}
