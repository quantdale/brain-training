// SAFETY: Motion helpers are purely visual and must never drive gameplay clocks, deadlines, reaction times, or scoring; every helper collapses under reduced motion without delaying input.

import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, type ViewStyle } from 'react-native';

import {
  useReducedMotionSetting,
  type ReducedMotionSetting,
} from '@/components/sensory/reduced-motion-setting';
import { Motion, Springs } from '@/theme/tokens';

export { useReducedMotionSetting, type ReducedMotionSetting };

export const ATELIER_SPRING = {
  damping: 20,
  stiffness: 380,
  mass: 0.6,
} as const;

export const ATELIER_DURATION = {
  press: 95,
  micro: 170,
  legTransition: 280,
  reducedCrossfade: 80,
} as const;

export const PRESS_SCALE = {
  surface: 0.97,
  cell: 0.94,
  cta: 0.98,
} as const;

export interface PressFeedbackOptions {
  pressedScale?: number;
  enabled?: boolean;
  onPressIn?: () => void;
  onPressOut?: () => void;
}

export interface PressFeedback {
  animatedStyle: Animated.WithAnimatedObject<ViewStyle>;
  onPressIn: () => void;
  onPressOut: () => void;
  pressed: boolean;
}

export function usePressFeedback(options: PressFeedbackOptions = {}): PressFeedback {
  const { pressedScale = PRESS_SCALE.surface, enabled = true, onPressIn, onPressOut } = options;
  const { reduceAnimations: reducedMotion } = useReducedMotionSetting();
  const [scale] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);
  const animate = enabled && !reducedMotion;

  // INVARIANT: Track and stop in-flight drivers on rapid taps, policy changes, or unmount so animations cannot accumulate or leave surfaces stuck scaled.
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
          useNativeDriver: Platform.OS !== 'web',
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
          useNativeDriver: Platform.OS !== 'web',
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

export interface EntranceOptions {
  index?: number;
  enabled?: boolean;
}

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
      useNativeDriver: Platform.OS !== 'web',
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

export function useAnimatedProgress(
  target: number,
  options: { duration?: number; enabled?: boolean; withNumericValue?: boolean } = {},
): { value: Animated.Value; numericValue: number | null } {
  const { duration = Motion.entrance, enabled = true, withNumericValue = false } = options;
  const { reduceAnimations: reducedMotion } = useReducedMotionSetting();
  const [animated] = useState(() => new Animated.Value(target));
  const [numericValue, setNumericValue] = useState<number | null>(withNumericValue ? target : null);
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

  const mirroredValue = !enabled || reducedMotion ? target : numericValue;
  return { value: animated, numericValue: withNumericValue ? mirroredValue : null };
}

export function launchAnimation(animation: Animated.CompositeAnimation): () => void {
  animation.start();
  return () => animation.stop();
}
