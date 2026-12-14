/**
 * StimulusDisplay — PRISM Editorial Obsidian Gallery Stage for Color Stroop.
 *
 * Giant dramatic `InstrumentSerif` stimulus word centered on a pure dark
 * obsidian stage (`#050608`) with subtle dichroic violet glass rim (`#C084FC`)
 * so all four chromatic Stroop hues pop with gallery-poster luminance.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { PrismFonts, hexAlpha } from '@/prism/theme';

import { STROOP_COLOR_HEX } from '../types';
import type { StroopColor } from '../types';

interface StimulusDisplayProps {
  word: string;
  inkColor: StroopColor;
  testID?: string;
}

const DICHROIC_VIOLET = '#C084FC';

/** Luminous high-chroma gallery inks tuned for pure obsidian (#050608). */
const OBSIDIAN_GALLERY_INK: Record<StroopColor, string> = {
  red: '#FF4D6D',
  blue: '#3B82F6',
  green: '#22C55E',
  yellow: '#FACC15',
};

export function StimulusDisplay({ word, inkColor, testID }: StimulusDisplayProps) {
  const reducedMotion = usePrefersReducedMotion();
  const hexColor = OBSIDIAN_GALLERY_INK[inkColor] ?? STROOP_COLOR_HEX[inkColor];

  const [popScale] = useState(() => new Animated.Value(1));
  const [popOpacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      popOpacity.setValue(1);
      return;
    }
    popScale.setValue(0.86);
    popOpacity.setValue(0.4);
    const anim = Animated.parallel([
      Animated.spring(popScale, {
        toValue: 1,
        friction: 5.5,
        tension: 230,
        useNativeDriver: true,
      }),
      Animated.timing(popOpacity, {
        toValue: 1,
        duration: 135,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [word, inkColor, reducedMotion, popScale, popOpacity]);

  return (
    <View style={styles.stage} testID={testID}>
      {/* Subtle dichroic violet top optical edge glint */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.violetRim,
          { backgroundColor: hexAlpha(DICHROIC_VIOLET, 0.45) },
        ]}
      />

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
    minHeight: 164,
    paddingHorizontal: 24,
    paddingVertical: 30,
    borderRadius: 26,
    backgroundColor: '#050608',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.11)',
    overflow: 'hidden',
  },
  violetRim: {
    position: 'absolute',
    top: 0,
    left: 44,
    right: 44,
    height: 1.5,
    borderRadius: 1,
  },
  word: {
    fontFamily: PrismFonts.serif,
    fontSize: 64,
    lineHeight: 74,
    letterSpacing: 1.2,
    textAlign: 'center',
  },
});
