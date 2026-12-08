/**
 * TriggerButton — the large tap target of the Reaction Time game.
 *
 * While waiting (`active=false`) it reads as a neutral surface; the moment the
 * GO signal is displayed (`active=true`) it fills with the accent color and
 * flips its label. On NO-GO rounds (`hold=true`, only ever with `active=true`)
 * it instead fills with the danger color and shows the ✕ DON'T TAP marker, so
 * the stimulus class is unmistakable at a glance (color is backed by text and
 * an accessibility label — never color alone). The visual change is the
 * signal the player reacts to, so the screen captures the monotonic clock
 * reading at the exact render where `active` turns true (see screen.tsx
 * `goAtMs`).
 */
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { Elevation, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface TriggerButtonProps {
  /** True when the GO signal is displayed (accent/danger fill + label). */
  active: boolean;
  /** True on NO-GO trials: danger fill + ✕ marker; the player must withhold. */
  hold?: boolean;
  disabled?: boolean;
  /** Stable tap handler (memoized button skips re-renders). */
  onPress: () => void;
  /** Semantic testID of the trigger surface. */
  testID: string;
}

const RING_SIZE = 164;
const RING_RADIUS = 72;
const RING_STROKE = 4;

export const TriggerButton = memo(function TriggerButton({
  active,
  hold = false,
  disabled = false,
  onPress,
  testID,
}: TriggerButtonProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  // Deduplicate physical press-down (`onPressIn`) followed by finger-lift
  // (`onPress`) while preserving `onPress` fallback for accessibility/tests.
  const pressInHandledRef = useRef(false);
  const [pulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    pressInHandledRef.current = false;
  }, [active, hold]);

  // Steady non-spoiling anticipation pulse during wait; burst/lock on reveal.
  // Respects reduced motion by holding static scale = 1.
  useEffect(() => {
    if (reducedMotion || disabled) {
      pulse.setValue(1);
      return;
    }
    if (!active) {
      pulse.setValue(0.96);
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, {
            toValue: 1.03,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulse, {
            toValue: 0.96,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      loop.start();
      return () => {
        loop.stop();
      };
    }
    pulse.setValue(0.9);
    const snap = Animated.timing(pulse, {
      toValue: 1,
      duration: 140,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    snap.start();
    return () => {
      snap.stop();
    };
  }, [active, disabled, pulse, reducedMotion]);

  // Stimulus class drives the whole visual: neutral wait → green GO → red HOLD.
  // Crucially, when `active` is false, `isGo` and `isHold` are both false so
  // wait-phase visuals and accessibility text are byte-identical across Go and
  // No-Go trials.
  const isGo = active && !hold;
  const isHold = active && hold;
  // Change 076: GO is the success stimulus (green "tap now"), HOLD danger
  // (red "wait") — two reds would be indistinguishable at reaction speed.
  const fillColor = isGo ? theme.success : isHold ? theme.danger : theme.surface;
  const borderColor = isGo ? theme.success : isHold ? theme.danger : theme.border;
  // Label/glyph drawn ON the fill: the `on` slot keeps GO/HOLD legible in
  // both themes (Campaign 026 colour sweep — never a raw white literal).
  const onFill = isGo ? theme.successOn : theme.dangerOn;
  const ringStroke = isGo ? theme.successOn : isHold ? theme.dangerOn : theme.speed;

  const handlePressIn = () => {
    pressInHandledRef.current = true;
    onPress();
  };

  const handlePress = () => {
    if (pressInHandledRef.current) {
      pressInHandledRef.current = false;
      return;
    }
    onPress();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={
        isGo ? 'GO — tap now' : isHold ? 'NO-GO — do not tap' : 'Wait for signal'
      }
      accessibilityState={{ disabled, busy: false }}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.trigger,
        {
          backgroundColor: fillColor,
          borderColor,
        },
        (pressed || disabled) && styles.dim,
      ]}>
      <Animated.View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, styles.ringLayer, { transform: [{ scale: pulse }] }]}>
        <Svg
          testID={`${testID}.tension-ring`}
          width={RING_SIZE}
          height={RING_SIZE}
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}>
          <Circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            stroke={ringStroke}
            strokeOpacity={active ? 0.25 : 0.18}
            strokeWidth={RING_STROKE}
            fill="none"
          />
          <Circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            stroke={ringStroke}
            strokeOpacity={active ? 0.85 : 0.55}
            strokeWidth={RING_STROKE}
            strokeDasharray={isHold ? '10 10' : active ? undefined : '28 14'}
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      </Animated.View>
      <View style={styles.content}>
        {isHold ? (
          <ThemedText type="title" style={[styles.marker, { color: theme.dangerOn }]}>
            ✕
          </ThemedText>
        ) : null}
        <ThemedText
          type="title"
          style={{ color: isGo || isHold ? onFill : theme.textSecondary }}>
          {isGo ? 'GO!' : isHold ? "DON'T TAP" : 'Wait…'}
        </ThemedText>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  trigger: {
    // Bounded depth (P3 "ReactionTime depth"): the stimulus is this screen's
    // focal surface, so `Elevation.raised` lifts it off the session surface
    // (the arcade-panel `focal` pattern) instead of reading as a flat card.
    // Presentation only — signal timing is captured elsewhere and untouched.
    ...Elevation.raised,
    alignSelf: 'stretch',
    minHeight: 220,
    borderRadius: Radii.large,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    overflow: 'hidden',
  },
  ringLayer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
  },
  marker: {
    // The ✕ marker only renders on the HOLD (danger) fill.
    fontSize: 44,
    lineHeight: 52,
  },
  dim: {
    opacity: 0.6,
  },
});
