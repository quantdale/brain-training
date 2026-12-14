import React, { useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useSparkFX, type SparkSoundKind } from './fx';
import { useWonderTheme } from './theme';

export function ClaySurface({
  children,
  style,
  accentColor,
  edgeColor,
  padding = 16,
  radius = 24,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accentColor?: string;
  edgeColor?: string;
  padding?: number;
  radius?: number;
}) {
  const { theme } = useWonderTheme();
  return (
    <View
      style={[
        styles.claySurface,
        {
          backgroundColor: accentColor ?? theme.surface,
          borderColor: edgeColor ?? theme.bevelBorder,
          borderBottomColor: edgeColor ?? theme.bevelShadow,
          borderRadius: radius,
          padding,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function BouncyButton({
  label,
  subtitle,
  onPress,
  color,
  edgeColor,
  textColor,
  icon,
  sound = 'pop',
  style,
  compact = false,
  disabled = false,
}: {
  label: string;
  subtitle?: string;
  onPress: () => void;
  color?: string;
  edgeColor?: string;
  textColor?: string;
  icon?: React.ReactNode;
  sound?: SparkSoundKind;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
  disabled?: boolean;
}) {
  const { theme } = useWonderTheme();
  const { playSound } = useSparkFX();
  const pressAnim = useRef(new Animated.Value(0)).current;

  const bg = color ?? theme.primary;
  const edge = edgeColor ?? theme.primaryEdge;
  const fg = textColor ?? theme.textOnAccent;

  const handlePressIn = () => {
    Animated.spring(pressAnim, {
      toValue: 1,
      friction: 7,
      tension: 260,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressAnim, {
      toValue: 0,
      friction: 6,
      tension: 200,
      useNativeDriver: true,
    }).start();
  };

  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 3],
  });

  const scale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.97],
  });

  return (
    <Pressable
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={() => {
        playSound(sound);
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[disabled ? styles.disabled : null, style]}
    >
      <Animated.View
        style={[
          styles.bouncyButton,
          {
            backgroundColor: bg,
            borderColor: edge,
            borderBottomColor: edge,
            paddingVertical: compact ? 10 : 14,
            paddingHorizontal: compact ? 14 : 20,
            transform: [{ translateY }, { scale }],
          },
        ]}
      >
        <View style={styles.bouncyRow}>
          {icon ? <View style={styles.iconSlot}>{icon}</View> : null}
          <View style={styles.bouncyTextWrap}>
            <Text
              style={[
                styles.bouncyLabel,
                { color: fg, fontSize: compact ? 14 : 16 },
              ]}
              numberOfLines={1}
            >
              {label}
            </Text>
            {subtitle ? (
              <Text
                style={[styles.bouncySubtitle, { color: fg }]}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
}

export function DomainOrbRing({
  label,
  percent,
  color,
  size = 66,
  onPress,
}: {
  label: string;
  percent: number;
  color: string;
  size?: number;
  onPress?: () => void;
}) {
  const { theme } = useWonderTheme();
  const { playSound } = useSparkFX();
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const content = (
    <View style={styles.orbWrap}>
      <View
        style={[
          styles.orbRingBox,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: theme.surfaceElevated,
            borderColor: theme.bevelBorder,
          },
        ]}
      >
        <Svg width={size} height={size} style={styles.orbSvg}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={theme.surfaceMuted}
            strokeWidth={strokeWidth}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="none"
            rotation="-90"
            origin={`${size / 2}, ${size / 2}`}
          />
        </Svg>
        <Text style={[styles.orbValue, { color: theme.text }]}>
          {clamped}%
        </Text>
      </View>
      <Text
        style={[styles.orbLabel, { color: theme.textSecondary }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable
      onPress={() => {
        playSound('pop');
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${clamped} percent`}
    >
      {content}
    </Pressable>
  );
}

export function SparkChip({
  label,
  active = false,
  color,
  onPress,
  icon,
}: {
  label: string;
  active?: boolean;
  color?: string;
  onPress?: () => void;
  icon?: React.ReactNode;
}) {
  const { theme } = useWonderTheme();
  const { playSound } = useSparkFX();
  const activeBg = color ?? theme.primary;

  return (
    <Pressable
      onPress={() => {
        if (onPress) {
          playSound('pop');
          onPress();
        }
      }}
      accessibilityRole={onPress ? 'button' : 'text'}
      style={[
        styles.chip,
        {
          backgroundColor: active ? activeBg : theme.surface,
          borderColor: active ? activeBg : theme.bevelBorder,
          borderBottomColor: active ? theme.primaryEdge : theme.bevelShadow,
        },
      ]}
    >
      {icon ? <View style={styles.chipIcon}>{icon}</View> : null}
      <Text
        style={[
          styles.chipText,
          { color: active ? theme.textOnAccent : theme.text },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  claySurface: {
    borderWidth: 2,
    borderBottomWidth: 5,
    shadowColor: '#2B1E34',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  bouncyButton: {
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  bouncyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSlot: {
    marginRight: 8,
  },
  bouncyTextWrap: {
    alignItems: 'center',
  },
  bouncyLabel: {
    fontWeight: '900',
    letterSpacing: 0.2,
  },
  bouncySubtitle: {
    fontSize: 11,
    fontWeight: '700',
    opacity: 0.9,
    marginTop: 1,
  },
  disabled: {
    opacity: 0.55,
  },
  orbWrap: {
    alignItems: 'center',
    width: 78,
  },
  orbRingBox: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  orbSvg: {
    position: 'absolute',
  },
  orbValue: {
    fontSize: 13,
    fontWeight: '900',
  },
  orbLabel: {
    fontSize: 11,
    fontWeight: '800',
    marginTop: 6,
    textAlign: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 2,
    borderBottomWidth: 4,
  },
  chipIcon: {
    marginRight: 6,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '800',
  },
});
