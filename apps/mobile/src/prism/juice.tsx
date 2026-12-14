/**
 * PRISM — Kinetic Physics, Particle Juice & Optical Aura Engine.
 *
 * Smooth spring feedback, radial prismatic particle bursts, animated
 * tabular odometer counters, floating zero-gravity levitation, and
 * reactive combo-heat perimeter glows. Respects reduceAnimationsOverride.
 */
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { DEFAULT_SETTINGS, useOptionalSettings } from '@/components/settings/settings-provider';
import { PrismFonts } from './theme';

/**
 * Radial luminous studio halo rendered with SVG RadialGradient so it works
 * identically across Android, iOS, and Web with zero native blur artifacts.
 */
export function AuraHalo({
  color,
  secondaryColor,
  size = 280,
  intensity = 0.42,
  style,
}: {
  color: string;
  secondaryColor?: string;
  size?: number;
  intensity?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const gradId = useMemo(
    () => `prism-halo-${Math.random().toString(36).slice(2, 8)}`,
    [],
  );

  return (
    <View
      pointerEvents="none"
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Defs>
          <RadialGradient id={gradId} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={color} stopOpacity={intensity} />
            <Stop
              offset="45%"
              stopColor={secondaryColor ?? color}
              stopOpacity={intensity * 0.42}
            />
            <Stop offset="100%" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={size} height={size} fill={`url(#${gradId})`} />
      </Svg>
    </View>
  );
}

/**
 * Tactile spring-physics pressable with native-driver scale compression and
 * optional haptic tick. Feels like machined Apple/Teenage Engineering hardware.
 */
export function SpringPressable({
  children,
  onPress,
  onLongPress,
  disabled = false,
  scaleTo = 0.965,
  haptic = 'light',
  style,
  contentStyle,
  testID,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  scaleTo?: number;
  haptic?: 'none' | 'selection' | 'light' | 'medium' | 'heavy';
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const ctx = useOptionalSettings();
  const settings = ctx?.settings ?? DEFAULT_SETTINGS;
  const reduceAnimationsOverride = ctx?.reduceAnimationsOverride ?? false;
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = () => {
    if (disabled || reduceAnimationsOverride) return;
    Animated.spring(scale, {
      toValue: scaleTo,
      speed: 44,
      bounciness: 2,
      useNativeDriver: true,
    }).start();
  };

  const onPressOut = () => {
    if (reduceAnimationsOverride) return;
    Animated.spring(scale, {
      toValue: 1,
      speed: 26,
      bounciness: 7,
      useNativeDriver: true,
    }).start();
  };

  const fireHaptic = () => {
    if (!settings.haptics || Platform.OS === 'web' || haptic === 'none') return;
    if (haptic === 'selection') {
      void Haptics.selectionAsync().catch(() => {});
    } else if (haptic === 'medium') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } else if (haptic === 'heavy') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    } else {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  };

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onLongPress={onLongPress}
      onPress={() => {
        if (disabled) return;
        fireHaptic();
        onPress?.();
      }}
      style={[disabled ? { opacity: 0.45 } : null, style]}>
      <Animated.View style={[contentStyle, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Radial prismatic shard burst emitted whenever `trigger` increments.
 * Used in PRISM FLOW combos, ritual completions, and tactile hits.
 */
const SHARD_COUNT = 16;
const SHARD_COLORS = ['#FFFFFF', '#60A5FA', '#C084FC', '#22D3EE', '#FBBF24', '#FF7EA8', '#34D399'];

export function ParticleBurst({
  trigger,
  color,
  radius = 110,
}: {
  trigger: number;
  color?: string;
  radius?: number;
}) {
  const reduceAnimationsOverride = useOptionalSettings()?.reduceAnimationsOverride ?? false;
  const progress = useRef(new Animated.Value(0)).current;

  const shards = useMemo(
    () =>
      Array.from({ length: SHARD_COUNT }, (_, idx) => {
        const angle = (idx / SHARD_COUNT) * Math.PI * 2 + (idx % 2 === 0 ? 0.14 : -0.1);
        const dist = radius * (0.55 + ((idx * 37) % 45) / 100);
        const size = 4 + (idx % 4) * 2.2;
        const shardColor = color && idx % 2 === 0 ? color : SHARD_COLORS[idx % SHARD_COLORS.length];
        return { angle, dist, size, shardColor };
      }),
    [color, radius],
  );

  useEffect(() => {
    if (trigger <= 0 || reduceAnimationsOverride) return;
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 640,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress, reduceAnimationsOverride, trigger]);

  if (trigger <= 0 || reduceAnimationsOverride) return null;

  return (
    <View pointerEvents="none" style={styles.burstOrigin}>
      {shards.map((s, i) => {
        const tx = progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, Math.cos(s.angle) * s.dist],
        });
        const ty = progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, Math.sin(s.angle) * s.dist],
        });
        const opacity = progress.interpolate({
          inputRange: [0, 0.15, 0.72, 1],
          outputRange: [0, 1, 0.75, 0],
        });
        const scale = progress.interpolate({
          inputRange: [0, 0.25, 1],
          outputRange: [0.3, 1.2, 0.15],
        });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: s.size,
              height: s.size,
              borderRadius: s.size / 2,
              backgroundColor: s.shardColor,
              opacity,
              transform: [{ translateX: tx }, { translateY: ty }, { scale }],
            }}
          />
        );
      })}
    </View>
  );
}

/**
 * Smoothly animated tabular odometer numeral (scores, mind index, ms readouts).
 */
export function OdometerNumber({
  value,
  suffix = '',
  prefix = '',
  style,
}: {
  value: number;
  suffix?: string;
  prefix?: string;
  style?: StyleProp<TextStyle>;
}) {
  const reduceAnimationsOverride = useOptionalSettings()?.reduceAnimationsOverride ?? false;
  const anim = useRef(new Animated.Value(value)).current;
  const textRef = useRef<Text>(null);
  const lastVal = useRef(value);

  useEffect(() => {
    if (reduceAnimationsOverride) {
      lastVal.current = value;
      anim.setValue(value);
      return;
    }
    const id = anim.addListener(({ value: v }) => {
      textRef.current?.setNativeProps?.({
        text: `${prefix}${Math.round(v).toLocaleString()}${suffix}`,
      });
    });
    Animated.timing(anim, {
      toValue: value,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(() => {
      lastVal.current = value;
    });
    return () => anim.removeListener(id);
  }, [anim, prefix, reduceAnimationsOverride, suffix, value]);

  return (
    <Text
      ref={textRef}
      style={[
        {
          fontFamily: PrismFonts.mono,
          fontVariant: ['tabular-nums'],
        },
        style,
      ]}>
      {`${prefix}${Math.round(value).toLocaleString()}${suffix}`}
    </Text>
  );
}

/**
 * Subtle zero-gravity vertical levitation wrapper for floating 3D sculptures.
 */
export function LevitatingFloat({
  children,
  amplitude = 7,
  duration = 3600,
  style,
}: {
  children: ReactNode;
  amplitude?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduceAnimationsOverride = useOptionalSettings()?.reduceAnimationsOverride ?? false;
  const floatVal = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceAnimationsOverride) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatVal, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatVal, {
          toValue: 0,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [duration, floatVal, reduceAnimationsOverride]);

  const translateY = floatVal.interpolate({
    inputRange: [0, 1],
    outputRange: [-amplitude, amplitude],
  });

  return (
    <Animated.View style={[style, { transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  burstOrigin: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
});
