/**
 * NumberPad — BRIO Physical 3D Mechanical Calculator Keycaps for Fast Math.
 *
 * A 3×4 tactile mechanical keypad (digits 1–9, backspace/0/submit) where every
 * keycap carries a physical 4px bottom bevel (`borderBottomWidth: 4`) that
 * depresses cleanly into its switch housing on tap, paired with crisp
 * JetBrainsMono digits, a warm coral backspace keycap, and an electric cobalt
 * (`#3B82F6`) submit keycap.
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

const ELECTRIC_COBALT = '#3B82F6';
const ELECTRIC_COBALT_LIP = '#1D5ED4';
const ELECTRIC_COBALT_DARK_LIP = '#1E40AF';

const KEYCAP_LIP_DEPTH = 4;
const KEYCAP_PRESSED_LIP = 1;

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
          backgroundColor: t.dark ? '#141A2E' : '#EAEFF9',
          borderColor: t.dark ? '#283359' : '#D9E1F2',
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
    ? ELECTRIC_COBALT
    : isBackspace
      ? t.coralSoft
      : t.dark
        ? '#212A48'
        : '#FFFFFF';

  const borderColor = accent
    ? t.dark
      ? '#60A5FA'
      : '#2563EB'
    : isBackspace
      ? hexAlpha(t.coral, t.dark ? 0.5 : 0.36)
      : t.dark
        ? '#34416E'
        : '#D8E0F0';

  const lipColor = accent
    ? t.dark
      ? ELECTRIC_COBALT_DARK_LIP
      : ELECTRIC_COBALT_LIP
    : isBackspace
      ? t.dark
        ? '#6B1830'
        : '#F4A9BC'
      : t.dark
        ? '#0D1224'
        : '#C3CEE6';

  const glyphColor = accent
    ? '#FFFFFF'
    : isBackspace
      ? t.coral
      : t.ink;

  const glossColor = accent
    ? 'rgba(255, 255, 255, 0.34)'
    : isBackspace
      ? t.dark
        ? 'rgba(255, 255, 255, 0.10)'
        : 'rgba(255, 255, 255, 0.72)'
      : t.dark
        ? 'rgba(255, 255, 255, 0.12)'
        : 'rgba(255, 255, 255, 0.95)';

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
            borderBottomColor: lipColor,
            borderBottomWidth: isPressed ? KEYCAP_PRESSED_LIP : KEYCAP_LIP_DEPTH,
            marginTop: isPressed ? KEYCAP_LIP_DEPTH - KEYCAP_PRESSED_LIP : 0,
          },
        ]}>
        {/* Tactile top specular keycap rim */}
        <View
          style={[styles.specular, { backgroundColor: glossColor }]}
          pointerEvents="none"
        />
        {icon ? (
          <AppIcon
            name={icon}
            size={24}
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
    gap: 9,
    alignSelf: 'stretch',
    padding: 10,
    borderRadius: 24,
    borderWidth: 1.5,
  },
  row: {
    flexDirection: 'row',
    gap: 9,
  },
  keyWrap: {
    flex: 1,
    height: 60,
    minHeight: MIN_TOUCH_TARGET + 12,
  },
  keyFace: {
    flex: 1,
    borderRadius: 17,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  specular: {
    position: 'absolute',
    top: 3,
    left: 14,
    right: 14,
    height: 2.5,
    borderRadius: 99,
  },
  digitLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
