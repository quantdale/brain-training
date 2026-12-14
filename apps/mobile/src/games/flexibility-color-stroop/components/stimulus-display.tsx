/**
 * StimulusDisplay — "Kinetic Poster Stage" for Color Stroop.
 *
 * Renders the color word in its literal `STROOP_COLOR_HEX` ink color (the hue
 * IS the game's mechanic) on a high-contrast nocturnal stage (`p.stage`) with
 * subtle architectural framing marks, spring pop-in animation on every word or
 * ink change, and ultra-bold 52px display typography.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { useCortexTheme } from '@/reboot/theme';

import { STROOP_COLOR_HEX } from '../types';
import type { StroopColor } from '../types';

interface StimulusDisplayProps {
  word: string;
  inkColor: StroopColor;
  testID?: string;
}

const POSTER_INK_HEX: Record<StroopColor, string> = {
  red: '#C82333',
  blue: '#1D4ED8',
  green: '#15803D',
  yellow: '#B45309',
};

export function StimulusDisplay({ word, inkColor, testID }: StimulusDisplayProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const hexColor = POSTER_INK_HEX[inkColor] ?? STROOP_COLOR_HEX[inkColor];

  const [popScale] = useState(() => new Animated.Value(1));
  const [popOpacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      popOpacity.setValue(1);
      return;
    }
    popScale.setValue(0.84);
    popOpacity.setValue(0.45);
    const anim = Animated.parallel([
      Animated.spring(popScale, {
        toValue: 1,
        friction: 5,
        tension: 220,
        useNativeDriver: true,
      }),
      Animated.timing(popOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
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
          // Warm archival poster card guarantees maximum chroma contrast for all
          // 4 Stroop inks (especially green & blue) in both Light and Dark mode.
          backgroundColor: '#FBF8F1',
          borderColor: p.dark ? p.phosphor : p.stage,
        },
      ]}
      testID={testID}>
      {/* Architectural corner framing ticks */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickTL, { borderColor: '#16221E' }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickTR, { borderColor: '#16221E' }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickBL, { borderColor: '#16221E' }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickBR, { borderColor: '#16221E' }]}
      />

      <Animated.View
        style={{
          opacity: popOpacity,
          transform: [{ scale: popScale }],
        }}>
        <ThemedText
          type="display"
          style={[styles.word, { color: hexColor }]}
          accessibilityLabel={`Word: ${word}, ink color: ${inkColor}`}>
          {word}
        </ThemedText>
      </Animated.View>
    </View>
  );
}

const TICK_SIZE = 12;
const TICK_INSET = 10;

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 148,
    paddingHorizontal: 20,
    paddingVertical: 28,
    borderRadius: 24,
    borderWidth: 2,
    borderBottomWidth: 5,
    overflow: 'hidden',
  },
  word: {
    fontSize: 52,
    lineHeight: 60,
    fontWeight: '900',
    letterSpacing: 2.5,
    textAlign: 'center',
  },
  tick: {
    position: 'absolute',
    width: TICK_SIZE,
    height: TICK_SIZE,
    opacity: 0.4,
  },
  tickTL: {
    top: TICK_INSET,
    left: TICK_INSET,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 3,
  },
  tickTR: {
    top: TICK_INSET,
    right: TICK_INSET,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 3,
  },
  tickBL: {
    bottom: TICK_INSET,
    left: TICK_INSET,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 3,
  },
  tickBR: {
    bottom: TICK_INSET,
    right: TICK_INSET,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 3,
  },
});