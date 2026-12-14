/**
 * ColorPicker — Refined Tabletop Ceramic Marble Tray for Code Cracker.
 *
 * Each swatch is a matte ceramic marble in muted high-contrast editorial
 * pigment with crisp CVD-safe geometric `PegSymbol` and subtle spring press
 * inside a clean 1px hairline board tray (zero chunky 4px toy lips).
 * Memoized so unchanged swatches skip re-renders.
 */
import { memo, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Color palette — 8 distinct refined tabletop ceramic marble pigments.
 * Stimulus hues are the mechanic itself (Mastermind-style color identity), so
 * they stay literal here by design — verdict language never re-hues them. */
export const COLOR_PALETTE = [
  '#C4454D', // Red (ceramic crimson)
  '#3568B5', // Blue (slate cobalt)
  '#2E8260', // Green (sage jade)
  '#C9972C', // Yellow (warm ochre)
  '#765DA8', // Purple (muted plum)
  '#C46D32', // Orange (terracotta)
  '#2B7E8C', // Teal (deep ceramic teal)
  '#B8507A', // Pink (dusty rose)
] as const;

/** Subtle shaded ceramic bottom edges paired 1-to-1 with `COLOR_PALETTE`. */
export const COLOR_LIP_PALETTE = [
  '#9A323A', // Red edge
  '#254E8C', // Blue edge
  '#206147', // Green edge
  '#9E741E', // Yellow edge
  '#5A4585', // Purple edge
  '#9A5122', // Orange edge
  '#1E5E69', // Teal edge
  '#913B5E', // Pink edge
] as const;

/** Human-readable names for each color (used in accessibility labels). */
export const COLOR_NAMES = [
  'Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Teal', 'Pink',
] as const;

export interface ColorPickerProps {
  /** Number of available colors (2-8). */
  colorCount: number;
  /** Called when the player taps a color. */
  onSelectColor: (colorIndex: number) => void;
  /** Whether the picker is disabled (e.g. during reveal, after round end). */
  disabled?: boolean;
}

/** One tappable matte ceramic marble. Memoized so only it re-renders when its props change. */
const ColorSwatch = memo(function ColorSwatch({
  index,
  disabled,
  testID,
  onSelectColor,
}: {
  index: number;
  disabled: boolean;
  testID: string;
  onSelectColor?: (colorIndex: number) => void;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const pressAnim = useRef(new Animated.Value(0)).current;

  const animatePress = (toValue: number) => {
    if (reducedMotion) {
      pressAnim.setValue(0);
      return;
    }
    Animated.spring(pressAnim, {
      toValue,
      stiffness: toValue > 0 ? 440 : 340,
      damping: toValue > 0 ? 24 : 20,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  const scale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.94],
  });

  return (
    <View style={styles.cell}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${COLOR_NAMES[index]} ${PEG_SHAPE_NAMES[index]}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPressIn={() => animatePress(1)}
        onPressOut={() => animatePress(0)}
        onPress={onSelectColor ? () => onSelectColor(index) : undefined}
        style={[styles.orbTarget, disabled && styles.disabled]}>
        <Animated.View
          style={[
            styles.marble,
            {
              backgroundColor: COLOR_PALETTE[index],
              borderColor: COLOR_LIP_PALETTE[index],
              borderBottomColor: COLOR_LIP_PALETTE[index],
              transform: [{ scale }],
            },
          ]}>
          {/* Subtle satin ceramic sheen dot */}
          <View style={[styles.specularDot, { pointerEvents: 'none' }]} />
          <PegSymbol
            colorIndex={index}
            size={20}
            testID={testId(GAME_ID, 'color-symbol', String(index))}
          />
        </Animated.View>
      </Pressable>
      <Text style={[styles.label, { color: t.inkSecondary }]}>
        {COLOR_NAMES[index]}
      </Text>
    </View>
  );
});

export const ColorPicker = memo(function ColorPicker({
  colorCount,
  onSelectColor,
  disabled = false,
}: ColorPickerProps) {
  const t = useBrioTheme();

  return (
    <View
      style={[
        styles.tray,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
        },
      ]}
      testID={testId(GAME_ID, 'color-picker')}>
      <View style={styles.grid}>
        {Array.from({ length: colorCount }, (_, i) => (
          <ColorSwatch
            key={i}
            index={i}
            disabled={disabled}
            testID={testId(GAME_ID, 'color', String(i))}
            onSelectColor={onSelectColor}
          />
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  tray: {
    position: 'relative',
    alignSelf: 'stretch',
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: Spacing.two,
    overflow: 'hidden',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  cell: {
    alignItems: 'center',
    gap: 5,
  },
  orbTarget: {
    // Exact 48×48 dp circular touch target (≥44 dp floor; verified by verdict-language test).
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  marble: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  specularDot: {
    position: 'absolute',
    top: 6,
    left: 10,
    width: 6,
    height: 4,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
    transform: [{ rotate: '-20deg' }],
  },
  disabled: {
    opacity: 0.44,
  },
  label: {
    fontFamily: BrioFonts.sans,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.1,
    textAlign: 'center',
  },
});
