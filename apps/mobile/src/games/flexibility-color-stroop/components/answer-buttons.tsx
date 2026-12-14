/**
 * AnswerButtons — Clean Tactile Answer Grid (2×2) for Color Stroop.
 *
 * Crisp matte answer keys (`borderBottomWidth: 2` max, zero candy sheen) in
 * unmistakable, poised editorial Stroop pigments with subtle spring press
 * feedback and `useNativeDriver: Platform.OS !== 'web'`.
 */
import { memo, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Spacing } from '@/constants/theme';

import { STROOP_COLORS } from '../types';
import type { StroopColor } from '../types';

interface AnswerButtonsProps {
  onPress: (color: StroopColor) => void;
  disabled?: boolean;
  testID?: string;
}

interface KeycapPalette {
  readonly fill: string;
  readonly edge: string;
  readonly border: string;
  readonly ink: string;
  readonly pip: string;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const KEYCAP_PALETTE_LIGHT: Readonly<Record<StroopColor, KeycapPalette>> = {
  red: {
    fill: '#C43E4B',
    edge: '#9E2E39',
    border: '#B03440',
    ink: '#FFFFFF',
    pip: '#FADCE0',
  },
  blue: {
    fill: '#2B5CE6',
    edge: '#2048B8',
    border: '#2550CC',
    ink: '#FFFFFF',
    pip: '#DBE6FC',
  },
  green: {
    fill: '#2E7D5B',
    edge: '#216145',
    border: '#276D4F',
    ink: '#FFFFFF',
    pip: '#D4ECE1',
  },
  yellow: {
    fill: '#D4A12A',
    edge: '#A87D1B',
    border: '#BA8B20',
    ink: '#1F1703',
    pip: '#FAF0D0',
  },
};

const KEYCAP_PALETTE_DARK: Readonly<Record<StroopColor, KeycapPalette>> = {
  red: {
    fill: '#C94F5B',
    edge: '#96353F',
    border: '#D96A75',
    ink: '#FFFFFF',
    pip: '#FADCE0',
  },
  blue: {
    fill: '#4674DA',
    edge: '#3055AA',
    border: '#5C8AF0',
    ink: '#FFFFFF',
    pip: '#DBE6FC',
  },
  green: {
    fill: '#398A67',
    edge: '#26664B',
    border: '#52A882',
    ink: '#FFFFFF',
    pip: '#D4ECE1',
  },
  yellow: {
    fill: '#D9AD3E',
    edge: '#A37E22',
    border: '#E5BF5E',
    ink: '#1A1403',
    pip: '#FAF0D0',
  },
};

const KEYCAP_HEIGHT = 68;
const EDGE_IDLE = 2;
const EDGE_PRESSED = 1;
const PRESS_TRAVEL = EDGE_IDLE - EDGE_PRESSED;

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
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  const palette = t.dark ? KEYCAP_PALETTE_DARK[color] : KEYCAP_PALETTE_LIGHT[color];

  const handlePressIn = () => {
    if (reducedMotion || disabled) return;
    Animated.timing(scale, {
      toValue: 0.98,
      duration: 55,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const handlePressOut = () => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    Animated.spring(scale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  return (
    <Animated.View
      style={[
        styles.keyWrap,
        {
          opacity: disabled ? 0.48 : 1,
          transform: [{ scale }],
        },
      ]}>
      <Pressable
        testID={testID}
        onPress={onPress ? () => onPress(color) : undefined}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled}
        style={({ pressed }) => {
          const depressed = pressed && !disabled;
          return [
            styles.key,
            {
              backgroundColor: palette.fill,
              borderColor: palette.border,
              borderBottomColor: palette.edge,
              borderBottomWidth: depressed ? EDGE_PRESSED : EDGE_IDLE,
              marginTop: depressed ? PRESS_TRAVEL : 0,
              height: depressed ? KEYCAP_HEIGHT - PRESS_TRAVEL : KEYCAP_HEIGHT,
            },
          ];
        }}
        accessibilityLabel={`Answer ${color}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}>
        <View style={styles.keyBody}>
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swatchPip,
              {
                pointerEvents: 'none',
                backgroundColor: hexAlpha(palette.ink, color === 'yellow' ? 0.14 : 0.2),
                borderColor: hexAlpha(palette.pip, 0.72),
              },
            ]}>
            <View style={[styles.pipCore, { backgroundColor: palette.pip }]} />
          </View>
          <Text style={[styles.label, { color: palette.ink }]}>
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
    gap: 10,
    paddingVertical: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  keyWrap: {
    flex: 1,
    height: KEYCAP_HEIGHT,
    justifyContent: 'flex-end',
  },
  key: {
    position: 'relative',
    borderRadius: 14,
    borderWidth: 1,
    borderBottomWidth: EDGE_IDLE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  keyBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  swatchPip: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipCore: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontFamily: BrioFonts.display,
    fontWeight: '800',
    fontSize: 16,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
});
