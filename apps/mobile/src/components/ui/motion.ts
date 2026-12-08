/**
 * Shared motion plumbing for the UI kit (ADR-0008).
 *
 * Three non-negotiable contracts everything in the app relies on:
 *   1. ZERO GAMEPLAY-CLOCK COUPLING — all motion helpers in this module are
 *      purely visual and MUST NEVER drive gameplay clocks, deadlines,
 *      reaction-time stamps, or scoring. Gameplay timing uses monotonic
 *      `Date.now()` / committed-onset stamps only.
 *   2. Motion never delays input — presses fire immediately; animation only
 *      draws what already happened.
 *   3. Reduced-motion parity — every Reanimated and RN `Animated` helper reads
 *      `useReducedMotionSetting()` (persisted `reduceAnimations` toggle
 *      defaulting to OS Reduce Motion) and collapses springs/slides to instant
 *      or `<= 100ms` crossfades without altering gameplay timing or fairness.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, type ViewStyle } from 'react-native';
import {
  cancelAnimation,
  Easing as ReanimatedEasing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  useReducedMotionSetting,
  type ReducedMotionSetting,
} from '@/components/sensory/reduced-motion-setting';
import { Motion, Springs } from '@/theme/tokens';

export { useReducedMotionSetting, type ReducedMotionSetting };

/** Canonical Atelier spring physics (ADR-0008): crisp settle, zero overshoot bounce. */
export const ATELIER_SPRING = {
  damping: 20,
  stiffness: 380,
  mass: 0.6,
} as const;

/** Canonical Atelier motion durations in milliseconds (ADR-0008). */
export const ATELIER_DURATION = {
  press: 95,
  micro: 170,
  legTransition: 280,
  reducedCrossfade: 80,
} as const;

/** Press-scale values by interaction class. */
export const PRESS_SCALE = {
  /** List rows, cards, chips. */
  surface: 0.97,
  /** Board cells, tiles and other dense grids. */
  cell: 0.94,
  /** Full-width hero CTAs — barely perceptible, still felt. */
  cta: 0.98,
} as const;

/** Options for {@link usePressFeedback}. */
export interface PressFeedbackOptions {
  /** Scale applied while pressed. */
  pressedScale?: number;
  /** When false the scale animation is skipped entirely. */
  enabled?: boolean;
  /** Optional press-in hook (e.g. to set local pressed state). */
  onPressIn?: () => void;
  /** Optional press-out hook. */
  onPressOut?: () => void;
}

/** Animated style + handlers to spread onto a pressable surface. */
export interface PressFeedback {
  animatedStyle: Animated.WithAnimatedObject<ViewStyle>;
  onPressIn: () => void;
  onPressOut: () => void;
  /** True while the surface is held down (drives pressed-state styling). */
  pressed: boolean;
}

/**
 * Press physics for a surface: scale in fast, settle back with a short spring,
 * and report the pressed flag so callers can swap fill/border at the same time.
 * Under reduced motion the value stays at 1 and only `pressed` changes.
 */
export function usePressFeedback(options: PressFeedbackOptions = {}): PressFeedback {
  const { pressedScale = PRESS_SCALE.surface, enabled = true, onPressIn, onPressOut } = options;
  const { reduceAnimations: reducedMotion } = useReducedMotionSetting();
  // Lazy state (not a ref) so the animated value is created once but never
  // read through a ref during render.
  const [scale] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);
  const animate = enabled && !reducedMotion;

  // 061: track drivers so a new press stops the in-flight one (rapid
  // taps must not accumulate drivers). Policy changes and unmount stop
  // everything: disabling the surface or enabling reduced motion mid-press
  // must not leave a held scale waiting for a press-out that may never arrive.
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const runDriver = (animation: Animated.CompositeAnimation) => {
    animRef.current?.stop();
    animRef.current = animation;
    animation.start(() => {
      if (animRef.current === animation) {
        animRef.current = null;
      }
    });
  };
  useEffect(() => {
    return () => {
      animRef.current?.stop();
      animRef.current = null;
      scale.setValue(1);
    };
  }, [animate, scale]);

  const handlePressIn = () => {
    setPressed(true);
    if (animate) {
      runDriver(
        Animated.timing(scale, {
          toValue: pressedScale,
          duration: Motion.press,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      );
    }
    onPressIn?.();
  };

  const handlePressOut = () => {
    setPressed(false);
    if (animate) {
      runDriver(
        Animated.spring(scale, {
          toValue: 1,
          ...Springs.press,
          useNativeDriver: true,
        }),
      );
    }
    onPressOut?.();
  };

  return {
    animatedStyle: { transform: [{ scale }] },
    onPressIn: handlePressIn,
    onPressOut: handlePressOut,
    pressed,
  };
}

/** Options for {@link useEntranceTransition}. */
export interface EntranceOptions {
  /** Position in a staggered group; multiplied by `Motion.stagger`. */
  index?: number;
  /** Set false for surfaces that must appear instantly (e.g. above the fold). */
  enabled?: boolean;
}

/**
 * Fade + short rise used when a screen's content mounts. The stagger keeps a
 * dense screen from arriving as one block without ever delaying interaction:
 * every child is mounted and hit-testable from the first frame.
 */
export function useEntranceTransition(options: EntranceOptions = {}): Animated.WithAnimatedObject<ViewStyle> {
  const { index = 0, enabled = true } = options;
  const { reduceAnimations: reducedMotion } = useReducedMotionSetting();
  const [progress] = useState(() => new Animated.Value(enabled && !reducedMotion ? 0 : 1));

  useEffect(() => {
    if (!enabled || reducedMotion) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: Motion.entrance,
      delay: Math.min(index, 6) * Motion.stagger,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [enabled, index, progress, reducedMotion]);

  return {
    opacity: progress,
    transform: [
      {
        translateY: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [Motion.travel, 0],
        }),
      },
    ],
  };
}

/**
 * Value that animates toward `target` whenever it changes — used by meters and
 * rings so a progress change reads as movement rather than a jump.
 *
 * The animated node is driven on the JS thread (width/percentage cannot use the
 * native driver); callers that only need the visual fill should map it to a
 * `scaleX` transform, which IS native-driver friendly. Pass
 * `withNumericValue` when a component needs the interpolated number for text
 * or accessibility, and it will re-render per frame — keep that to small
 * subtrees.
 */
export function useAnimatedProgress(
  target: number,
  options: { duration?: number; enabled?: boolean; withNumericValue?: boolean } = {},
): { value: Animated.Value; numericValue: number | null } {
  const { duration = Motion.entrance, enabled = true, withNumericValue = false } = options;
  const { reduceAnimations: reducedMotion } = useReducedMotionSetting();
  const [animated] = useState(() => new Animated.Value(target));
  const [numericValue, setNumericValue] = useState<number | null>(withNumericValue ? target : null);
  // The initial Animated.Value already equals `target`, so a mount-time timing
  // run would only burn frames (and re-render `withNumericValue` consumers)
  // without any visual change. Only animate genuine transitions.
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!withNumericValue) return;
    const subscription = animated.addListener(({ value }) => setNumericValue(value));
    return () => animated.removeListener(subscription);
  }, [animated, withNumericValue]);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      animated.setValue(target);
      return;
    }
    if (!enabled || reducedMotion) {
      animated.setValue(target);
      return;
    }
    const animation = Animated.timing(animated, {
      toValue: target,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [animated, duration, enabled, reducedMotion, target, withNumericValue]);

  // Under reduced motion the value is the target by definition, so the mirror
  // is derived rather than written back through state inside an effect.
  const mirroredValue = !enabled || reducedMotion ? target : numericValue;
  return { value: animated, numericValue: withNumericValue ? mirroredValue : null };
}

/**
 * Fire-and-forget animation with unmount safety (061). Starts the driver
 * and returns an effect cleanup that stops it, so fast navigation (Done /
 * Next / dismiss mid-flight) cannot orphan drivers writing to unmounted
 * values. Effect authors use it as:
 * `useEffect(() => launchAnimation(Animated.timing(...)), [...])`.
 */
export function launchAnimation(animation: Animated.CompositeAnimation): () => void {
  animation.start();
  return () => animation.stop();
}

// ---------------------------------------------------------------------------
// ADR-0008 Reanimated 4 UI-thread motion helpers (purely visual; zero clock coupling)
// ---------------------------------------------------------------------------

/** Options for {@link useSpringPress}. */
export interface SpringPressOptions {
  /** Target scale while pressed. Defaults to `PRESS_SCALE.surface` (0.97). */
  scaleTo?: number;
  /** When true, scale animation is disabled. */
  disabled?: boolean;
  /** Optional immediate callback invoked on press-in. */
  onPressIn?: () => void;
  /** Optional immediate callback invoked on press-out. */
  onPressOut?: () => void;
}

/** Reanimated animated style + press handlers returned by {@link useSpringPress}. */
export interface SpringPressResult {
  animatedStyle: ReturnType<typeof useAnimatedStyle>;
  onPressIn: () => void;
  onPressOut: () => void;
}

/**
 * Tactile UI-thread press spring (ADR-0008).
 *
 * Scales down quickly on press-in (`ATELIER_DURATION.press`) and settles back
 * with `ATELIER_SPRING` on press-out. When `reduceAnimations` or `disabled` is
 * active, skips all timing/spring work and holds scale at `1` immediately.
 * Purely visual — never delays callbacks or couples to gameplay clocks.
 */
export function useSpringPress(options: SpringPressOptions = {}): SpringPressResult {
  const { scaleTo = PRESS_SCALE.surface, disabled = false, onPressIn, onPressOut } = options;
  const { reduceAnimations } = useReducedMotionSetting();
  const scale = useSharedValue(1);
  const animate = !disabled && !reduceAnimations;

  const handlePressIn = useCallback(() => {
    if (animate) {
      scale.set(
        withTiming(scaleTo, {
          duration: ATELIER_DURATION.press,
          easing: ReanimatedEasing.out(ReanimatedEasing.quad),
        }),
      );
    } else {
      scale.set(1);
    }
    onPressIn?.();
  }, [animate, onPressIn, scale, scaleTo]);

  const handlePressOut = useCallback(() => {
    if (animate) {
      scale.set(withSpring(1, ATELIER_SPRING));
    } else {
      scale.set(1);
    }
    onPressOut?.();
  }, [animate, onPressOut, scale]);

  useEffect(() => {
    if (!animate) {
      cancelAnimation(scale);
      scale.set(1);
    }
    return () => {
      cancelAnimation(scale);
      scale.set(1);
    };
  }, [animate, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return {
    animatedStyle,
    onPressIn: handlePressIn,
    onPressOut: handlePressOut,
  };
}

/** Reanimated animated style returned by {@link useFadeSlideIn} and {@link useLegTransition}. */
export interface ReanimatedViewStyleResult {
  animatedStyle: ReturnType<typeof useAnimatedStyle>;
}

/**
 * UI-thread fade + vertical slide helper (ADR-0008).
 *
 * Under `reduceAnimations`, vertical travel collapses immediately to `0` and
 * opacity transitions with `ATELIER_DURATION.reducedCrossfade` (`80ms`, `<= 100ms`).
 * Purely visual — never drives gameplay clocks or state readiness.
 */
export function useFadeSlideIn(
  visible: boolean,
  offsetY = 12,
): ReanimatedViewStyleResult {
  const { reduceAnimations } = useReducedMotionSetting();
  const opacity = useSharedValue(visible ? 1 : 0);
  const translateY = useSharedValue(visible || reduceAnimations ? 0 : offsetY);

  useEffect(() => {
    if (reduceAnimations) {
      cancelAnimation(translateY);
      translateY.set(0);
      opacity.set(
        withTiming(visible ? 1 : 0, {
          duration: ATELIER_DURATION.reducedCrossfade,
          easing: ReanimatedEasing.out(ReanimatedEasing.quad),
        }),
      );
    } else {
      opacity.set(
        withTiming(visible ? 1 : 0, {
          duration: ATELIER_DURATION.micro,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        }),
      );
      translateY.set(
        withTiming(visible ? 0 : offsetY, {
          duration: ATELIER_DURATION.micro,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        }),
      );
    }
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [offsetY, opacity, reduceAnimations, translateY, visible]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: translateY.get() }],
  }));

  return { animatedStyle };
}

/**
 * UI-thread workout leg-to-leg horizontal slide + fade transition (ADR-0008).
 *
 * Animates whenever `activeIndex` changes (`ATELIER_DURATION.legTransition` = 280ms).
 * Under `reduceAnimations`, horizontal slide collapses to `0` and fades in over
 * `ATELIER_DURATION.reducedCrossfade` (`80ms`, `<= 100ms`). Purely visual —
 * never gates leg timers or input handling.
 */
export function useLegTransition(
  activeIndex: number,
  slideDistance = 24,
): ReanimatedViewStyleResult {
  const { reduceAnimations } = useReducedMotionSetting();
  const prevIndexRef = useRef(activeIndex);
  const opacity = useSharedValue(1);
  const translateX = useSharedValue(0);

  useEffect(() => {
    if (prevIndexRef.current === activeIndex) {
      return;
    }
    const direction = activeIndex >= prevIndexRef.current ? 1 : -1;
    prevIndexRef.current = activeIndex;

    if (reduceAnimations) {
      cancelAnimation(translateX);
      translateX.set(0);
      opacity.set(0);
      opacity.set(
        withTiming(1, {
          duration: ATELIER_DURATION.reducedCrossfade,
          easing: ReanimatedEasing.out(ReanimatedEasing.quad),
        }),
      );
    } else {
      opacity.set(0);
      translateX.set(direction * slideDistance);
      opacity.set(
        withTiming(1, {
          duration: ATELIER_DURATION.legTransition,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        }),
      );
      translateX.set(
        withTiming(0, {
          duration: ATELIER_DURATION.legTransition,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        }),
      );
    }

    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateX);
    };
  }, [activeIndex, opacity, reduceAnimations, slideDistance, translateX]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateX: translateX.get() }],
  }));

  return { animatedStyle };
}
