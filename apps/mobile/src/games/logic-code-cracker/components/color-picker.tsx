/**
 * ColorPicker — BRIO 3D Tabletop Code-Breaker Marble Tray for Code Cracker.
 *
 * Each swatch is a glossy spherical/beveled color marble with a top specular
 * shine dot, physical 3D keycap bottom lip, crisp high-contrast geometric
 * `PegSymbol`, and spring depression on tap inside a tactile 3D tray
 * (`borderBottomWidth: 4`). Memoized so unchanged swatches skip re-renders.
 */
import { memo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';

/** Color palette — 8 distinct glossy tabletop marble colors for the game.
 * Stimulus hues are the mechanic itself (Mastermind-style color identity), so
 * they stay literal here by design — verdict language never re-hues them. */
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

/** Shaded 3D physical bottom lips paired 1-to-1 with `COLOR_PALETTE`. */
export const COLOR_LIP_PALETTE = [
  '#B62F22', // Red lip
  '#1D6FA5', // Blue lip
  '#1D9B52', // Green lip
  '#BF7408', // Yellow lip
  '#71398A', // Purple lip
  '#B35C11', // Orange lip
  '#11876F', // Teal lip
  '#B01148', // Pink lip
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

/** One tappable glossy 3D marble. Memoized so only it re-renders when its props change. */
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
      stiffness: toValue > 0 ? 480 : 340,
      damping: toValue > 0 ? 24 : 18,
      useNativeDriver: true,
    }).start();
  };

  const scale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.92],
  });

  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 2.5],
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
              borderBottomColor: COLOR_LIP_PALETTE[index],
              transform: [{ translateY }, { scale }],
            },
          ]}>
          {/* Soft upper dome gloss sheen */}
          <View style={styles.domeSheen} pointerEvents="none" />
          {/* Crisp top-left specular shine dot */}
          <View style={styles.specularDot} pointerEvents="none" />
          {/* Subtle lower spherical rim shade */}
          <View style={styles.lowerShade} pointerEvents="none" />
          <PegSymbol
            colorIndex={index}
            size={21}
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
          borderBottomColor: t.cardLip,
        },
      ]}
      testID={testId(GAME_ID, 'color-picker')}>
      {/* Crisp tabletop inner top highlight */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.trayTopSheen,
          { backgroundColor: t.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.9)' },
        ]}
      />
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
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingVertical: 14,
    paddingHorizontal: Spacing.two,
    overflow: 'hidden',
  },
  trayTopSheen: {
    position: 'absolute',
    top: 1,
    left: 20,
    right: 20,
    height: 2,
    borderRadius: 99,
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
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.42)',
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  domeSheen: {
    position: 'absolute',
    top: 2,
    left: 7,
    right: 7,
    height: 15,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  specularDot: {
    position: 'absolute',
    top: 6,
    left: 10,
    width: 8,
    height: 6,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.86)',
    transform: [{ rotate: '-22deg' }],
  },
  lowerShade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 10,
    backgroundColor: 'rgba(0, 0, 0, 0.14)',
  },
  disabled: {
    opacity: 0.44,
  },
  label: {
    fontFamily: BrioFonts.sans,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.1,
    textAlign: 'center',
  },
});
