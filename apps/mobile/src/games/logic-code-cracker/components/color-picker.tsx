import { memo, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export const COLOR_PALETTE = [
  '#C4454D',
  '#3568B5',
  '#2E8260',
  '#C9972C',
  '#765DA8',
  '#C46D32',
  '#2B7E8C',
  '#B8507A',
] as const;

export const COLOR_LIP_PALETTE = [
  '#9A323A',
  '#254E8C',
  '#206147',
  '#9E741E',
  '#5A4585',
  '#9A5122',
  '#1E5E69',
  '#913B5E',
] as const;

export const COLOR_NAMES = [
  'Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Teal', 'Pink',
] as const;

export interface ColorPickerProps {
  colorCount: number;
  onSelectColor: (colorIndex: number) => void;
  disabled?: boolean;
}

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
