/**
 * ColorPicker — PRISM Machined Luminous Crystal Orb Tray for Code Cracker.
 *
 * Each token is a precision-machined circular crystal orb with an inner
 * refractive glass rim, bright specular highlight dot, crisp high-contrast
 * geometric `PegSymbol`, and spring scale compression on tap. Memoized so
 * unchanged swatches skip re-renders.
 */
import { memo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';

/** Color palette — 8 distinct luminous crystal colors for the game. Stimulus
 * hues are the mechanic itself (Mastermind-style color identity), so they stay
 * literal here by design — verdict language never re-hues them. */
export const COLOR_PALETTE = [
  '#E74C3C', // Red
  '#3498DB', // Blue
  '#2ECC71', // Green
  '#F39C12', // Yellow
  '#9B59B6', // Purple
  '#E67E22', // Orange
  '#1ABC9C', // Teal
  '#E91E63', // Pink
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

const OBSIDIAN_CYAN = '#22D3EE';

/** One tappable luminous crystal orb. Memoized so only it re-renders when its props change. */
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
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const animatePress = (toValue: number) => {
    if (reducedMotion) {
      scaleAnim.setValue(1);
      return;
    }
    Animated.spring(scaleAnim, {
      toValue,
      speed: toValue < 1 ? 52 : 28,
      bounciness: toValue < 1 ? 1 : 7,
      useNativeDriver: true,
    }).start();
  };

  return (
    <View style={styles.cell}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${COLOR_NAMES[index]} ${PEG_SHAPE_NAMES[index]}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPressIn={() => animatePress(0.9)}
        onPressOut={() => animatePress(1)}
        onPress={onSelectColor ? () => onSelectColor(index) : undefined}
        style={[styles.orbTarget, disabled && styles.disabled]}>
        <Animated.View
          style={[
            styles.crystalOrb,
            {
              backgroundColor: COLOR_PALETTE[index],
              transform: [{ scale: scaleAnim }],
            },
          ]}>
          {/* Inner refractive crystal rim */}
          <View style={styles.refractiveRim} pointerEvents="none" />
          {/* Precision top-left specular highlight dot */}
          <View style={styles.specularDot} pointerEvents="none" />
          <PegSymbol
            colorIndex={index}
            size={22}
            testID={testId(GAME_ID, 'color-symbol', String(index))}
          />
        </Animated.View>
      </Pressable>
      <Text style={[styles.label, { color: p.inkSecondary }]}>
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
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  return (
    <View
      style={[
        styles.tray,
        {
          backgroundColor: p.surface,
          borderColor: p.dark ? hexAlpha(OBSIDIAN_CYAN, 0.2) : p.hairline,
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
    alignSelf: 'stretch',
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: Spacing.two,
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
  crystalOrb: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  refractiveRim: {
    position: 'absolute',
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  specularDot: {
    position: 'absolute',
    top: 6,
    left: 10,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
  },
  disabled: {
    opacity: 0.42,
  },
  label: {
    fontFamily: PrismFonts.sans,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
    textAlign: 'center',
  },
});
