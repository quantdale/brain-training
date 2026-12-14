/**
 * AnswerButtons — PRISM Tactile Chromatic Swatch Keys (2×2 grid) for Color Stroop.
 *
 * Each key pairs a crisp obsidian/alabaster machined frame with a luminous
 * chromatic jewel orb, tinted hairline glass rim, subtle top specular line,
 * and smooth spring press compression (`Animated` with `useNativeDriver: true`).
 */
import { memo, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';

import { STROOP_COLORS } from '../types';
import type { StroopColor } from '../types';

interface AnswerButtonsProps {
  onPress: (color: StroopColor) => void;
  disabled?: boolean;
  testID?: string;
}

/** Luminous chromatic gallery swatches matching StimulusDisplay inks. */
const SWATCH_HEX: Readonly<Record<StroopColor, string>> = {
  red: '#FF4D6D',
  blue: '#3B82F6',
  green: '#22C55E',
  yellow: '#FACC15',
};

const SWATCH_LIGHT_TEXT: Readonly<Record<StroopColor, string>> = {
  red: '#D42648',
  blue: '#1D4ED8',
  green: '#15803D',
  yellow: '#A16207',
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
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const [pressAnim] = useState(() => new Animated.Value(0));

  const swatchHex = SWATCH_HEX[color];
  const labelColor = p.dark ? '#F7F8FA' : SWATCH_LIGHT_TEXT[color];
  const keyBg = p.dark ? hexAlpha(swatchHex, 0.14) : '#FFFFFF';
  const keyBorder = hexAlpha(swatchHex, p.dark ? 0.48 : 0.45);

  const handlePressIn = () => {
    if (reducedMotion || disabled) return;
    Animated.spring(pressAnim, {
      toValue: 1,
      speed: 52,
      bounciness: 1,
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
      speed: 28,
      bounciness: 6,
      useNativeDriver: true,
    }).start();
  };

  const scale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.95],
  });

  return (
    <Animated.View
      style={[
        styles.keyWrap,
        {
          opacity: disabled ? 0.45 : 1,
          transform: [{ scale }],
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
            backgroundColor: keyBg,
            borderColor: keyBorder,
          },
        ]}
        accessibilityLabel={`Answer ${color}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}>
        {/* Crisp chromatic optical top glint */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[styles.sheen, { backgroundColor: hexAlpha(swatchHex, 0.72) }]}
        />

        <View style={styles.keyBody}>
          {/* Luminous chromatic jewel swatch orb with specular dot */}
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[styles.swatchOrb, { backgroundColor: swatchHex }]}>
            <View style={styles.orbSpecular} />
          </View>
          <Text style={[styles.label, { color: labelColor }]}>
            {color}
          </Text>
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
    minHeight: 72,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    overflow: 'hidden',
  },
  sheen: {
    position: 'absolute',
    top: 0,
    left: 22,
    right: 22,
    height: 2,
    borderRadius: 1,
  },
  keyBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  swatchOrb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    overflow: 'hidden',
  },
  orbSpecular: {
    position: 'absolute',
    top: 3,
    left: 4,
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
  },
  label: {
    fontFamily: PrismFonts.sans,
    fontWeight: '800',
    fontSize: 16,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
});
