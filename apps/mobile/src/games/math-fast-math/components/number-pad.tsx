/**
 * NumberPad — the Fast Math answer entry surface.
 *
 * A 3×4 keypad (digits 1–9, then backspace/0/submit). Every key is a semantic
 * testID target: `math-fast-math.digit.<d>`, `math-fast-math.backspace`,
 * `math-fast-math.submit`. The parent renders it only while a problem is
 * active and enabled, so no disabled state is needed here.
 *
 * The pad and each `Key` are `memo`ized; the screen keeps `onDigit`,
 * `onBackspace`, `onSubmit` stable across the 100 ms budget ticks, so the
 * keypad does not re-render on every tick (only when the problem changes).
 */
import { memo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { liveAudioHaptics, testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useTheme } from '@/hooks/use-theme';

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
  // PR-17: trigger tactile tap haptic on finger-down (`onPressIn`) for digit
  // and backspace keys, with an `onPress` fallback when `onPressIn` was not
  // delivered (e.g. programmatic/accessibility activation). Submit (`accent`)
  // keeps authoritative verdict haptics in `handleSubmit`.
  const pressInHapticFired = useRef(false);
  const handlePressIn = accent
    ? undefined
    : () => {
        pressInHapticFired.current = true;
        liveAudioHaptics.haptic('light');
      };
  const handlePressOut = accent
    ? undefined
    : () => {
        pressInHapticFired.current = false;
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
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: false }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.key,
        { backgroundColor: accent ? theme.math : theme.surface, borderColor: theme.border },
        pressed && styles.pressed,
      ]}>
      {icon ? (
        <AppIcon name={icon} size={24} color={accent ? theme.mathOn : theme.text} testID={`control-icon-${icon}`} />
      ) : (
        <ThemedText type="headline" style={{ color: accent ? theme.mathOn : theme.text }}>
          {label}
        </ThemedText>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  pad: {
    gap: Spacing.two,
    alignSelf: 'stretch',
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  key: {
    flex: 1,
    aspectRatio: 1.6,
    // Campaign 065 touch-target guard: aspect-ratio keys declare the shared
    // vertical floor so a narrow pad can never shrink a key below 44 dp.
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
