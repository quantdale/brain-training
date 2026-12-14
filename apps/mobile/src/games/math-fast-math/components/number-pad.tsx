/**
 * NumberPad — chunky 3D-lipped mechanical keycaps for Fast Math.
 *
 * A 3×4 tactile keypad (digits 1–9, then backspace/0/submit) with physical
 * bottom lips and crisp spring depression on press. Warm vellum/slate numeric
 * keys, coral Clear/Backspace key, and an unmistakable electric phosphor-lime
 * Submit key.
 *
 * Every key preserves its semantic testID (`math-fast-math.digit.<d>`,
 * `math-fast-math.backspace`, `math-fast-math.submit`) and memoization so the
 * keypad does not re-render on 100 ms budget ticks.
 */
import { memo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCortexTheme } from '@/reboot/theme';
import { liveAudioHaptics, testId } from '@/sdk';

import { GAME_ID } from '../types';

export interface NumberPadProps {
  onDigit: (digit: number, event?: GestureResponderEvent) => void;
  onBackspace: (event?: GestureResponderEvent) => void;
  onSubmit: (event?: GestureResponderEvent) => void;
}

const ROWS: readonly (readonly (number | 'backspace' | 'submit')[])[] = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
  ['backspace', 0, 'submit'],
];

const KEY_LIP_DEPTH = 4;

export const NumberPad = memo(function NumberPad({ onDigit, onBackspace, onSubmit }: NumberPadProps) {
  const theme = useTheme();
  return (
    <View style={styles.pad} testID={testId(GAME_ID, 'number-pad')} accessible={false}>
      {ROWS.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {row.map((key) => {
            if (key === 'backspace') {
              return (
                <Key
                  key="backspace"
                  icon="backspace"
                  accessibilityLabel="Delete last digit"
                  testID={testId(GAME_ID, 'backspace')}
                  onPress={onBackspace}
                  theme={theme}
                />
              );
            }
            if (key === 'submit') {
              return (
                <Key
                  key="submit"
                  icon="check"
                  accessibilityLabel="Submit answer"
                  testID={testId(GAME_ID, 'submit')}
                  onPress={onSubmit}
                  theme={theme}
                  accent
                />
              );
            }
            return (
              <Key
                key={key}
                label={String(key)}
                accessibilityLabel={`Digit ${key}`}
                testID={testId(GAME_ID, 'digit', String(key))}
                onPressDigit={onDigit}
                digit={key}
                theme={theme}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
});

export interface KeyProps {
  label?: string;
  icon?: AppIconName;
  accessibilityLabel: string;
  testID: string;
  /** Provided for backspace/submit (no extra payload). */
  onPress?: (event?: GestureResponderEvent) => void;
  /** Provided for digit keys (carries the digit value). */
  onPressDigit?: (digit: number, event?: GestureResponderEvent) => void;
  digit?: number;
  theme: ReturnType<typeof useTheme>;
  accent?: boolean;
}

export const Key = memo(function Key({
  label,
  icon,
  accessibilityLabel,
  testID,
  onPress,
  onPressDigit,
  digit,
  accent = false,
}: KeyProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const pressAnim = useRef(new Animated.Value(0)).current;
  const isBackspace = icon === 'backspace';

  // PR-17: trigger tactile tap haptic on finger-down (`onPressIn`) for digit
  // and backspace keys, with an `onPress` fallback when `onPressIn` was not
  // delivered (e.g. programmatic/accessibility activation). Submit (`accent`)
  // keeps authoritative verdict haptics in `handleSubmit`.
  const pressInHapticFired = useRef(false);

  const animateDepth = (toValue: number) => {
    if (reducedMotion) {
      pressAnim.setValue(toValue);
      return;
    }
    Animated.spring(pressAnim, {
      toValue,
      friction: 7,
      tension: 320,
      useNativeDriver: true,
    }).start();
  };

  const handlePressIn = () => {
    animateDepth(1);
    if (!accent) {
      pressInHapticFired.current = true;
      liveAudioHaptics.haptic('light');
    }
  };

  const handlePressOut = () => {
    animateDepth(0);
    if (!accent) {
      pressInHapticFired.current = false;
    }
  };

  const handlePress = (event: GestureResponderEvent) => {
    if (!accent && !pressInHapticFired.current) {
      liveAudioHaptics.haptic('light');
    }
    pressInHapticFired.current = false;
    if (onPressDigit !== undefined && digit !== undefined) {
      onPressDigit(digit, event);
    } else {
      onPress?.(event);
    }
  };

  // Three tactile mechanical keycap palettes: electric phosphor submit, coral backspace, vellum/slate digits.
  const faceBg = accent ? p.phosphor : isBackspace ? p.coralSoft : p.vellum;
  const lipBg = accent
    ? p.dark
      ? '#6F8F18'
      : '#87A61F'
    : isBackspace
      ? p.dark
        ? '#6E2B14'
        : '#D48A6A'
      : p.dark
        ? '#070B0D'
        : '#C5BBA6';
  const borderColor = accent
    ? p.dark
      ? '#E5FF8C'
      : '#A6C732'
    : isBackspace
      ? p.coral
      : p.rule;
  const glyphColor = accent ? p.phosphorInk : isBackspace ? p.coral : p.ink;
  const specularColor = accent
    ? 'rgba(255, 255, 255, 0.45)'
    : p.dark
      ? 'rgba(255, 255, 255, 0.08)'
      : 'rgba(255, 255, 255, 0.72)';

  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, KEY_LIP_DEPTH - 1],
  });

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: false }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[styles.keyShell, { backgroundColor: lipBg }]}>
      <Animated.View
        style={[
          styles.keyFace,
          {
            backgroundColor: faceBg,
            borderColor,
            transform: [{ translateY }],
          },
        ]}>
        {/* Top-edge mechanical bevel gleam */}
        <View
          style={[styles.specular, { backgroundColor: specularColor }]}
          pointerEvents="none"
        />
        {icon ? (
          <View style={styles.iconRow}>
            <AppIcon
              name={icon}
              size={22}
              color={glyphColor}
              testID={`control-icon-${icon}`}
            />
            {accent ? (
              <Text style={[styles.submitTag, { color: glyphColor }]}>GO</Text>
            ) : null}
          </View>
        ) : (
          <Text style={[styles.digitLabel, { color: glyphColor }]}>
            {label}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  pad: {
    gap: Spacing.oneHalf,
    alignSelf: 'stretch',
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
  },
  keyShell: {
    flex: 1,
    height: 52,
    minHeight: MIN_TOUCH_TARGET + KEY_LIP_DEPTH,
    borderRadius: Radii.medium + 1,
    paddingBottom: KEY_LIP_DEPTH,
  },
  keyFace: {
    flex: 1,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  specular: {
    position: 'absolute',
    top: 0,
    left: 6,
    right: 6,
    height: 2,
    borderRadius: 1,
  },
  digitLabel: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
  },
  submitTag: {
    fontFamily: Fonts.mono,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1,
  },
});
