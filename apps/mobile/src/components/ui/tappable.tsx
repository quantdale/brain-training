import { forwardRef, type ReactNode } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  type Insets,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { hitSlopToTouchTarget } from '@/platform/touch';
import { liveAudioHaptics, type FeedbackEvent } from '@/sdk';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { PRESS_SCALE, usePressFeedback } from './motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface TappableProps
  extends Omit<PressableProps, 'style' | 'children' | 'onPressIn' | 'onPressOut' | 'hitSlop'> {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  pressedScale?: number;
  feedback?: FeedbackEvent | false;
  minTarget?: number;
  hitSlop?: number | Insets;
  renderedSize?: number;
  onPressIn?: () => void;
  onPressOut?: () => void;
  disabled?: boolean;
}

export const Tappable = forwardRef<React.ComponentRef<typeof Pressable>, TappableProps>(function Tappable(
  {
    children,
    style,
    pressedStyle,
    pressedScale = PRESS_SCALE.surface,
    feedback = 'tap',
    minTarget = MIN_TOUCH_TARGET,
    hitSlop,
    renderedSize,
    onPressIn,
    onPressOut,
    disabled,
    accessibilityRole = 'button',
    accessibilityState,
    ...rest
  },
  ref,
) {
  const { animatedStyle, onPressIn: handlePressIn, onPressOut: handlePressOut, pressed } = usePressFeedback({
    pressedScale,
    enabled: !disabled,
    onPressIn,
    onPressOut,
  });

  const resolvedHitSlop = hitSlop ?? hitSlopToTouchTarget(renderedSize ?? minTarget) ?? undefined;

  // SAFETY: Destructure accessibilityState out and spread {...rest} first so caller props cannot override the component's own disabled accessibility state.
  const mergedAccessibilityState = {
    ...accessibilityState,
    disabled: disabled === true,
  };

  return (
    <AnimatedPressable
      {...rest}
      ref={ref}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityState={mergedAccessibilityState}
      hitSlop={resolvedHitSlop}
      onPressIn={() => {
        if (disabled) return;
        if (feedback !== false) {
          liveAudioHaptics.feedback(feedback);
        }
        handlePressIn();
      }}
      onPressOut={handlePressOut}
      style={[style, pressed && pressedStyle, animatedStyle]}>
      {children}
    </AnimatedPressable>
  );
});

export const pressStyles = StyleSheet.create({
  dimmed: { opacity: 0.72 },
});
