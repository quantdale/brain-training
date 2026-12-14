/**
 * NumberPad — PRISM Machined Physical Tactile Keypad for Fast Math.
 *
 * A 3×4 Teenage-Engineering-inspired anodized glass keypad (digits 1–9,
 * backspace/0/submit) with crisp spring press compression, subtle hairline
 * glass rim, top specular reflection, coral backspace key, and a luminous
 * Cobalt Glass submit key (`#60A5FA`).
 *
 * Preserves semantic testIDs (`math-fast-math.digit.<d>`,
 * `math-fast-math.backspace`, `math-fast-math.submit`), memoization, and the
 * PR-17 `onPressIn` haptic deduplication contract.
 */
import { memo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { Colors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';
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

const COBALT_DARK = '#60A5FA';
const COBALT_LIGHT = '#2563EB';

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
  theme,
  accent = false,
}: KeyProps) {
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const pressAnim = useRef(new Animated.Value(0)).current;
  const isBackspace = icon === 'backspace';

  // PR-17: trigger tactile tap haptic on finger-down (`onPressIn`) for digit
  // and backspace keys, with an `onPress` fallback when `onPressIn` was not
  // delivered (e.g. programmatic/accessibility activation). Submit (`accent`)
  // keeps authoritative verdict haptics in `handleSubmit`.
  const pressInHapticFired = useRef(false);

  const animatePress = (toValue: number) => {
    if (reducedMotion) {
      pressAnim.setValue(toValue);
      return;
    }
    Animated.spring(pressAnim, {
      toValue,
      speed: toValue === 1 ? 52 : 30,
      bounciness: toValue === 1 ? 1 : 6,
      useNativeDriver: true,
    }).start();
  };

  const handlePressIn = () => {
    animatePress(1);
    if (!accent) {
      pressInHapticFired.current = true;
      liveAudioHaptics.haptic('light');
    }
  };

  const handlePressOut = () => {
    animatePress(0);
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

  const cobalt = p.dark ? COBALT_DARK : COBALT_LIGHT;
  const faceBg = accent
    ? cobalt
    : isBackspace
      ? p.coralSoft
      : p.dark
        ? '#12141D'
        : '#FFFFFF';

  const borderColor = accent
    ? p.dark
      ? '#93C5FD'
      : '#1D4ED8'
    : isBackspace
      ? hexAlpha(p.coral, 0.34)
      : p.dark
        ? 'rgba(255, 255, 255, 0.11)'
        : 'rgba(12, 13, 17, 0.12)';

  const glyphColor = accent
    ? p.dark
      ? '#051226'
      : '#FFFFFF'
    : isBackspace
      ? p.coral
      : p.ink;

  const specularColor = accent
    ? 'rgba(255, 255, 255, 0.52)'
    : p.dark
      ? 'rgba(255, 255, 255, 0.12)'
      : 'rgba(255, 255, 255, 0.9)';

  const scale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.945],
  });
  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1.5],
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
      style={styles.keyWrap}>
      <Animated.View
        style={[
          styles.keyFace,
          {
            backgroundColor: faceBg,
            borderColor,
            transform: [{ scale }, { translateY }],
          },
        ]}>
        {/* Precision glass rim top specular highlight */}
        <View
          style={[styles.specular, { backgroundColor: specularColor }]}
          pointerEvents="none"
        />
        {icon ? (
          <AppIcon
            name={icon}
            size={23}
            color={glyphColor}
            testID={`control-icon-${icon}`}
          />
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
    gap: 9,
    alignSelf: 'stretch',
  },
  row: {
    flexDirection: 'row',
    gap: 9,
  },
  keyWrap: {
    flex: 1,
    height: 56,
    minHeight: MIN_TOUCH_TARGET + 8,
  },
  keyFace: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  specular: {
    position: 'absolute',
    top: 1,
    left: 14,
    right: 14,
    height: 1.5,
    borderRadius: 1,
  },
  digitLabel: {
    fontFamily: PrismFonts.sans,
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
