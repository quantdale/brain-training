/**
 * StimulusDisplay — Calm High-Contrast Studio Card for Color Stroop.
 *
 * Crisp Manrope word centered on a clean 1px hairline neutral card (zero neon
 * glow, zero chunky bottom lip) so every Stroop ink color reads with high
 * contrast in both light and dark modes.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { BrioFonts, useBrioTheme } from '@/brio/theme';

import { STROOP_COLOR_HEX } from '../types';
import type { StroopColor } from '../types';

interface StimulusDisplayProps {
  word: string;
  inkColor: StroopColor;
  testID?: string;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Clear high-contrast editorial inks tuned for light surfaces (#FFFFFF). */
const DAYLIGHT_INK: Readonly<Record<StroopColor, string>> = {
  red: '#C43E4B',
  blue: '#2B5CE6',
  green: '#2E7D5B',
  yellow: '#C8941A',
};

/** Clear high-contrast editorial inks tuned for dark charcoal surfaces (#181B22). */
const MIDNIGHT_INK: Readonly<Record<StroopColor, string>> = {
  red: '#E06B77',
  blue: '#6D9AE0',
  green: '#52A882',
  yellow: '#E5BC4A',
};

export function StimulusDisplay({ word, inkColor, testID }: StimulusDisplayProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const palette = t.dark ? MIDNIGHT_INK : DAYLIGHT_INK;
  const hexColor = palette[inkColor] ?? STROOP_COLOR_HEX[inkColor];

  const [popScale] = useState(() => new Animated.Value(1));
  const [popOpacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      popOpacity.setValue(1);
      return;
    }
    popScale.setValue(0.94);
    popOpacity.setValue(0.5);
    const anim = Animated.parallel([
      Animated.spring(popScale, {
        toValue: 1,
        friction: 6.5,
        tension: 250,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(popOpacity, {
        toValue: 1,
        duration: 110,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [word, inkColor, reducedMotion, popScale, popOpacity]);

  return (
    <View
      style={[
        styles.stage,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
        },
      ]}
      testID={testID}>
      <Animated.View
        style={{
          opacity: popOpacity,
          transform: [{ scale: popScale }],
        }}>
        <Text
          style={[styles.word, { color: hexColor }]}
          accessibilityLabel={`Word: ${word}, ink color: ${inkColor}`}>
          {word}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 160,
    paddingHorizontal: 24,
    paddingVertical: 28,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  word: {
    fontFamily: BrioFonts.display,
    fontWeight: '800',
    fontSize: 54,
    lineHeight: 62,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
});
