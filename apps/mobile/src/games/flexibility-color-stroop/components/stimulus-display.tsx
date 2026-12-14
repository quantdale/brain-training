/**
 * StimulusDisplay — BRIO Color Clash Tactile Studio Stage for Color Stroop.
 *
 * Monumental crisp Manrope word centered on an elevated 3D tactile stage card
 * in both Daylight Studio (crisp white card + porcelain bottom lip) and
 * Midnight Arcade (velvety twilight-slate card + crisp rim), accented by a
 * subtle chromatic ambient glow that lets every Stroop hue pop unmistakably.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';

import { STROOP_COLOR_HEX } from '../types';
import type { StroopColor } from '../types';

interface StimulusDisplayProps {
  word: string;
  inkColor: StroopColor;
  testID?: string;
}

/** High-chroma tactile inks tuned for Daylight Studio (#FFFFFF). */
const DAYLIGHT_INK: Readonly<Record<StroopColor, string>> = {
  red: '#F43F5E',
  blue: '#2563EB',
  green: '#10B981',
  yellow: '#EAB308',
};

/** Luminous jewel inks tuned for Midnight Arcade (#181E34). */
const MIDNIGHT_INK: Readonly<Record<StroopColor, string>> = {
  red: '#FF5C7C',
  blue: '#60A5FA',
  green: '#34D399',
  yellow: '#FACC15',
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
    popScale.setValue(0.86);
    popOpacity.setValue(0.35);
    const anim = Animated.parallel([
      Animated.spring(popScale, {
        toValue: 1,
        friction: 5.5,
        tension: 250,
        useNativeDriver: true,
      }),
      Animated.timing(popOpacity, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [word, inkColor, reducedMotion, popScale, popOpacity]);

  const stageBorder = t.dark
    ? hexAlpha(hexColor, 0.34)
    : hexAlpha(hexColor, 0.24);
  const stageLip = t.dark ? t.cardLip : hexAlpha(hexColor, 0.28);
  const glowTint = hexAlpha(hexColor, t.dark ? 0.16 : 0.1);
  const innerGlowTint = hexAlpha(hexColor, t.dark ? 0.12 : 0.08);

  return (
    <View
      style={[
        styles.stage,
        {
          backgroundColor: t.surface,
          borderColor: stageBorder,
          borderBottomColor: stageLip,
        },
      ]}
      testID={testID}>
      {/* Subtle colored ambient stage halo */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.ambientGlowOuter, { backgroundColor: glowTint }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.ambientGlowInner, { backgroundColor: innerGlowTint }]}
      />

      {/* Crisp chromatic top studio accent bar */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.topAccent, { backgroundColor: hexAlpha(hexColor, t.dark ? 0.85 : 0.72) }]}
      />

      <Animated.View
        style={{
          opacity: popOpacity,
          transform: [{ scale: popScale }],
        }}>
        <Text
          style={[
            styles.word,
            {
              color: hexColor,
              textShadowColor:
                !t.dark && inkColor === 'yellow'
                  ? 'rgba(161, 98, 7, 0.26)'
                  : hexAlpha(hexColor, t.dark ? 0.34 : 0.14),
              textShadowOffset: { width: 0, height: 2 },
              textShadowRadius: !t.dark && inkColor === 'yellow' ? 3 : 8,
            },
          ]}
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
    minHeight: 168,
    paddingHorizontal: 24,
    paddingVertical: 30,
    borderRadius: 26,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    overflow: 'hidden',
  },
  topAccent: {
    position: 'absolute',
    top: 0,
    left: 44,
    right: 44,
    height: 4,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  ambientGlowOuter: {
    position: 'absolute',
    width: 220,
    height: 112,
    borderRadius: 56,
  },
  ambientGlowInner: {
    position: 'absolute',
    width: 146,
    height: 76,
    borderRadius: 38,
  },
  word: {
    fontFamily: BrioFonts.display,
    fontWeight: '900',
    fontSize: 58,
    lineHeight: 66,
    letterSpacing: 2.2,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
});
