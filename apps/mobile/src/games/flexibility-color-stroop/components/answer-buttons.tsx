/**
 * AnswerButtons — chunky 3D-lipped tactile swatch keys (2×2 grid) for Color
 * Stroop's "Chromatic Clash Arena".
 *
 * Each key pairs the literal `STROOP_COLOR_HEX` mechanic hue with a deeper
 * physical 3D bottom lip, a bright swatch bar + dot, crisp high-contrast bold
 * label, and spring press compression (`Animated` with `useNativeDriver: true`).
 * Memoized to avoid unnecessary re-renders on unrelated parent updates.
 */
import { memo, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';

import { STROOP_COLOR_HEX, STROOP_COLORS } from '../types';
import type { StroopColor } from '../types';

interface AnswerButtonsProps {
  onPress: (color: StroopColor) => void;
  disabled?: boolean;
  testID?: string;
}

/** Darker 3D lip companion for each literal Stroop mechanic hue. */
const STROOP_LIP_HEX: Readonly<Record<StroopColor, string>> = {
  red: '#9E1F1C',
  blue: '#125699',
  green: '#27692B',
  yellow: '#B5920A',
};

/** High-contrast label ink on each literal Stroop hue. */
const STROOP_INK_HEX: Readonly<Record<StroopColor, string>> = {
  red: '#FFFFFF',
  blue: '#FFFFFF',
  green: '#FFFFFF',
  yellow: '#14211D',
};

interface SwatchKeyProps {
  color: StroopColor;
  disabled: boolean;
  testID?: string;
  onPress: (color: StroopColor) => void;
}

const SwatchKey = memo(function SwatchKey({
  color,
  disabled,
  testID,
  onPress,
}: SwatchKeyProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [pressAnim] = useState(() => new Animated.Value(0));

  const swatchHex = STROOP_COLOR_HEX[color];
  const lipHex = STROOP_LIP_HEX[color];
  const labelInk = STROOP_INK_HEX[color];

  const handlePressIn = () => {
    if (reducedMotion || disabled) return;
    Animated.spring(pressAnim, {
      toValue: 1,
      friction: 7,
      tension: 320,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    if (reducedMotion) {
      pressAnim.setValue(0);
      return;
    }
    Animated.spring(pressAnim, {
      toValue: 0,
      friction: 6,
      tension: 260,
      useNativeDriver: true,
    }).start();
  };

  const scale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.96],
  });
  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 3],
  });

  return (
    <Animated.View
      style={[
        styles.keyWrap,
        {
          opacity: disabled ? 0.48 : 1,
          transform: [{ scale }, { translateY }],
        },
      ]}>
      <Pressable
        testID={testID}
        onPress={onPress ? () => onPress(color) : undefined}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled}
        style={[
          styles.key,
          {
            backgroundColor: swatchHex,
            borderColor: p.dark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(20, 33, 29, 0.14)',
            borderBottomColor: lipHex,
          },
        ]}
        accessibilityLabel={`Answer ${color}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}>
        {/* Top tactile bevel highlight */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={styles.sheen}
        />
        <View style={styles.keyBody}>
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swatchDot,
              {
                borderColor: labelInk,
                backgroundColor:
                  color === 'yellow' ? 'rgba(20, 33, 29, 0.14)' : 'rgba(255, 255, 255, 0.22)',
              },
            ]}
          />
          <ThemedText type="headline" style={[styles.label, { color: labelInk }]}>
            {color}
          </ThemedText>
        </View>
      </Pressable>
    </Animated.View>
  );
});

export const AnswerButtons = memo(function AnswerButtons({
  onPress,
  disabled = false,
  testID,
}: AnswerButtonsProps) {
  const firstRow = STROOP_COLORS.slice(0, 2);
  const secondRow = STROOP_COLORS.slice(2, 4);

  return (
    <View style={styles.grid} testID={testID}>
      <View style={styles.row}>
        {firstRow.map((color) => (
          <SwatchKey
            key={color}
            color={color}
            disabled={disabled}
            testID={`${testID}-${color}`}
            onPress={onPress}
          />
        ))}
      </View>
      <View style={styles.row}>
        {secondRow.map((color) => (
          <SwatchKey
            key={color}
            color={color}
            disabled={disabled}
            testID={`${testID}-${color}`}
            onPress={onPress}
          />
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  grid: {
    alignSelf: 'stretch',
    gap: 12,
    paddingVertical: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  keyWrap: {
    flex: 1,
  },
  key: {
    position: 'relative',
    minHeight: 74,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    overflow: 'hidden',
  },
  sheen: {
    position: 'absolute',
    top: 3,
    left: 12,
    right: 12,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  keyBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  swatchDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  label: {
    fontWeight: '900',
    fontSize: 18,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
});
