/**
 * NumberPad — Clean Elevate Tactile Keypad for Fast Math.
 *
 * A 3×4 tactile keypad (digits 1–9, backspace/0/submit) with crisp 1px borders
 * and subtle 2px max bottom edge, JetBrainsMono digits, muted crimson backspace
 * key, and calm steel-cobalt (`#3562AD`) submit key.
 *
 * Preserves semantic testIDs (`math-fast-math.digit.<d>`,
 * `math-fast-math.backspace`, `math-fast-math.submit`), memoization, and the
 * PR-17 `onPressIn` haptic deduplication contract.
 */
import { memo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { useTheme } from '@/hooks/use-theme';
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

const STEEL_COBALT = '#3562AD';
const STEEL_COBALT_EDGE = '#274C8C';

const KEY_EDGE_DEPTH = 2;
const KEY_PRESSED_EDGE = 1;

export const NumberPad = memo(function NumberPad({
  onDigit,
  onBackspace,
  onSubmit,
}: NumberPadProps) {
  const theme = useTheme();
  const t = useBrioTheme();

  return (
    <View
      style={[
        styles.padTray,
        {
          backgroundColor: t.surfaceAlt,
          borderColor: t.border,
        },
      ]}
      testID={testId(GAME_ID, 'number-pad')}
      accessible={false}>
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
  theme?: ReturnType<typeof useTheme>;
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
  const t = useBrioTheme();
  const [isPressed, setIsPressed] = useState(false);
  const isBackspace = icon === 'backspace';

  // PR-17: trigger tactile tap haptic on finger-down (`onPressIn`) for digit
  // and backspace keys, with an `onPress` fallback when `onPressIn` was not
  // delivered (e.g. programmatic/accessibility activation). Submit (`accent`)
  // keeps authoritative verdict haptics in `handleSubmit`.
  const pressInHapticFired = useRef(false);

  const handlePressIn = () => {
    setIsPressed(true);
    if (!accent) {
      pressInHapticFired.current = true;
      liveAudioHaptics.haptic('light');
    }
  };

  const handlePressOut = () => {
    setIsPressed(false);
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

  const faceBg = accent
    ? STEEL_COBALT
    : isBackspace
      ? t.coralSoft
      : t.surface;

  const borderColor = accent
    ? STEEL_COBALT_EDGE
    : isBackspace
      ? hexAlpha(t.coral, t.dark ? 0.4 : 0.28)
      : t.border;

  const edgeColor = accent
    ? STEEL_COBALT_EDGE
    : isBackspace
      ? hexAlpha(t.coral, t.dark ? 0.5 : 0.34)
      : t.cardLip;

  const glyphColor = accent
    ? '#FFFFFF'
    : isBackspace
      ? t.coralText
      : t.ink;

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
      <View
        style={[
          styles.keyFace,
          {
            backgroundColor: faceBg,
            borderColor,
            borderBottomColor: edgeColor,
            borderBottomWidth: isPressed ? KEY_PRESSED_EDGE : KEY_EDGE_DEPTH,
            marginTop: isPressed ? KEY_EDGE_DEPTH - KEY_PRESSED_EDGE : 0,
          },
        ]}>
        {icon ? (
          <AppIcon
            name={icon}
            size={22}
            color={glyphColor}
            testID={`control-icon-${icon}`}
          />
        ) : (
          <Text style={[styles.digitLabel, { color: glyphColor }]}>
            {label}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  padTray: {
    gap: 8,
    alignSelf: 'stretch',
    padding: 8,
    borderRadius: 18,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  keyWrap: {
    flex: 1,
    height: 58,
    minHeight: MIN_TOUCH_TARGET + 10,
  },
  keyFace: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  digitLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 25,
    lineHeight: 29,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
