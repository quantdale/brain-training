/**
 * ColorPicker — gleaming beveled enamel/jewel vault token tray for Code Cracker.
 *
 * Each token is a 3D-lipped enamel button with an inner specular highlight
 * ring, crisp high-contrast geometric PegSymbol, and physical spring depression
 * on tap. Memoized so unchanged swatches skip re-renders.
 */
import { memo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';

/** Color palette — 8 distinct colors for the game. Stimulus hues are the
 * mechanic itself (Mastermind-style color identity), so they stay literal
 * here by design — verdict language never re-hues them. */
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

const TOKEN_LIP = 3;

/** One tappable enamel vault token. Memoized so only it re-renders when its props change. */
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
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const pressAnim = useRef(new Animated.Value(0)).current;

  const animatePress = (toValue: number) => {
    if (reducedMotion) {
      pressAnim.setValue(toValue);
      return;
    }
    Animated.spring(pressAnim, {
      toValue,
      friction: 7,
      tension: 300,
      useNativeDriver: true,
    }).start();
  };

  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, TOKEN_LIP - 0.5],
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
        style={[
          styles.tokenShell,
          { backgroundColor: p.dark ? '#05080A' : 'rgba(20, 33, 29, 0.34)' },
          disabled && styles.disabled,
        ]}>
        <Animated.View
          style={[
            styles.colorCircle,
            {
              backgroundColor: COLOR_PALETTE[index],
              transform: [{ translateY }],
            },
          ]}>
          {/* Specular enamel highlight ring */}
          <View style={styles.specularRing} pointerEvents="none" />
          {/* Top-left jewel gloss */}
          <View style={styles.glossArc} pointerEvents="none" />
          <PegSymbol
            colorIndex={index}
            size={24}
            testID={testId(GAME_ID, 'color-symbol', String(index))}
          />
        </Animated.View>
      </Pressable>
      <Text style={[styles.label, { color: p.muted }]}>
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
  const p = useCortexTheme();
  return (
    <View
      style={[
        styles.tray,
        { backgroundColor: p.field, borderColor: p.rule },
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
    borderRadius: Radii.large,
    borderWidth: 1,
    paddingVertical: Spacing.twoHalf,
    paddingHorizontal: Spacing.two,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.twoHalf,
    justifyContent: 'center',
  },
  cell: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  tokenShell: {
    // Real 48 dp interaction area (≥44 dp floor) with physical 3D lip.
    width: 48,
    height: 48 + TOKEN_LIP,
    borderRadius: 24,
    paddingBottom: TOKEN_LIP,
  },
  colorCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  specularRing: {
    position: 'absolute',
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  glossArc: {
    position: 'absolute',
    top: 3,
    left: 10,
    right: 10,
    height: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  disabled: {
    opacity: 0.45,
  },
  label: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
});
