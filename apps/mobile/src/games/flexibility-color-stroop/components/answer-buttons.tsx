/**
 * AnswerButtons — BRIO 3D Physical Arcade Keycaps (2×2 grid) for Color Stroop.
 *
 * Chunky tactile arcade keycaps with a real 5px physical bottom lip
 * (`borderBottomWidth: 5`) that physically depresses on press (`borderBottomWidth: 1`
 * + downward travel with zero outer layout shift), paired with a glossy candy
 * top shine line, chromatic gem pip, and snappy spring settle.
 */
import { memo, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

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
  readonly lip: string;
  readonly border: string;
  readonly ink: string;
  readonly pip: string;
  readonly sheen: string;
}

const KEYCAP_PALETTE_LIGHT: Readonly<Record<StroopColor, KeycapPalette>> = {
  red: {
    fill: '#FF4D6D',
    lip: '#C9184A',
    border: '#F43F5E',
    ink: '#FFFFFF',
    pip: '#FFE4EA',
    sheen: 'rgba(255, 255, 255, 0.34)',
  },
  blue: {
    fill: '#3B82F6',
    lip: '#1D4ED8',
    border: '#2563EB',
    ink: '#FFFFFF',
    pip: '#DBEAFE',
    sheen: 'rgba(255, 255, 255, 0.34)',
  },
  green: {
    fill: '#10B981',
    lip: '#047857',
    border: '#059669',
    ink: '#FFFFFF',
    pip: '#D1FAE5',
    sheen: 'rgba(255, 255, 255, 0.34)',
  },
  yellow: {
    fill: '#FACC15',
    lip: '#CA8A04',
    border: '#EAB308',
    ink: '#291D00',
    pip: '#FEF9C3',
    sheen: 'rgba(255, 255, 255, 0.5)',
  },
};

const KEYCAP_PALETTE_DARK: Readonly<Record<StroopColor, KeycapPalette>> = {
  red: {
    fill: '#FF5C7C',
    lip: '#B81D42',
    border: '#FF859D',
    ink: '#FFFFFF',
    pip: '#FFE4EA',
    sheen: 'rgba(255, 255, 255, 0.3)',
  },
  blue: {
    fill: '#3B82F6',
    lip: '#1E40AF',
    border: '#60A5FA',
    ink: '#FFFFFF',
    pip: '#DBEAFE',
    sheen: 'rgba(255, 255, 255, 0.3)',
  },
  green: {
    fill: '#10B981',
    lip: '#065F46',
    border: '#34D399',
    ink: '#FFFFFF',
    pip: '#D1FAE5',
    sheen: 'rgba(255, 255, 255, 0.3)',
  },
  yellow: {
    fill: '#FACC15',
    lip: '#A16207',
    border: '#FDE047',
    ink: '#1E1600',
    pip: '#FEF9C3',
    sheen: 'rgba(255, 255, 255, 0.48)',
  },
};

const KEYCAP_HEIGHT = 76;
const LIP_IDLE = 5;
const LIP_PRESSED = 1;
const PRESS_TRAVEL = LIP_IDLE - LIP_PRESSED;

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
      toValue: 0.975,
      duration: 55,
      useNativeDriver: true,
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
      damping: 20,
      useNativeDriver: true,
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
              borderBottomColor: palette.lip,
              borderBottomWidth: depressed ? LIP_PRESSED : LIP_IDLE,
              marginTop: depressed ? PRESS_TRAVEL : 0,
              height: depressed ? KEYCAP_HEIGHT - PRESS_TRAVEL : KEYCAP_HEIGHT,
            },
          ];
        }}
        accessibilityLabel={`Answer ${color}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}>
        {/* Glossy arcade keycap top shine */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[styles.sheen, { backgroundColor: palette.sheen }]}
        />

        <View style={styles.keyBody}>
          {/* Tactile jewel pip with specular dot */}
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.swatchPip,
              {
                backgroundColor: hexAlpha(palette.ink, color === 'yellow' ? 0.16 : 0.24),
                borderColor: hexAlpha(palette.pip, 0.8),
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
    gap: 12,
    paddingVertical: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  keyWrap: {
    flex: 1,
    height: KEYCAP_HEIGHT,
    justifyContent: 'flex-end',
  },
  key: {
    position: 'relative',
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: LIP_IDLE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  sheen: {
    position: 'absolute',
    top: 4,
    left: 16,
    right: 16,
    height: 3,
    borderRadius: 99,
  },
  keyBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  swatchPip: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipCore: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  label: {
    fontFamily: BrioFonts.display,
    fontWeight: '900',
    fontSize: 17,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
});
