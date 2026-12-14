/**
 * FlipCueBanner — BRIO Color Clash Tactile Rule-Shift Banner for Color Stroop.
 *
 * Crisp Daylight Studio / Midnight Arcade 3D tactile card with vivid violet
 * (`#8B5CF6`) for INK rules and warm sunburst amber (`#FF9500`) for WORD rules,
 * making mid-session rule inversions joyful and unmistakable at a glance.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Radii, Spacing } from '@/constants/theme';

import type { AnswerRule } from '../types';

interface FlipCueBannerProps {
  newRule: AnswerRule;
  testID?: string;
}

const VIOLET_ACCENT_LIGHT = '#8B5CF6';
const VIOLET_LIP_LIGHT = '#6836D6';
const VIOLET_ACCENT_DARK = '#A78BFA';
const VIOLET_LIP_DARK = '#5B21B6';

export function FlipCueBanner({ newRule, testID }: FlipCueBannerProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.88);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 5.5,
      tension: 250,
      useNativeDriver: true,
    });
    pop.start();
    return () => pop.stop();
  }, [newRule, reducedMotion, scale]);

  const isInk = newRule === 'ink';
  const violetAccent = t.dark ? VIOLET_ACCENT_DARK : VIOLET_ACCENT_LIGHT;
  const violetLip = t.dark ? VIOLET_LIP_DARK : VIOLET_LIP_LIGHT;

  const accent = isInk ? violetAccent : t.amber;
  const lip = isInk ? violetLip : t.amberLip;
  const flipBadgeBg = isInk ? t.amberSoft : t.violetSoft;
  const flipBadgeBorder = isInk ? hexAlpha(t.amber, 0.45) : hexAlpha(violetAccent, 0.45);
  const flipBadgeInk = isInk ? t.amberText : t.violetText;
  const flipDotColor = isInk ? t.amber : violetAccent;

  const ruleLabel = isInk ? 'INK COLOR' : 'WORD';
  const description = isInk
    ? 'Tap the color the word is written in'
    : 'Tap the color the word says';

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          backgroundColor: t.surface,
          borderColor: hexAlpha(accent, t.dark ? 0.58 : 0.42),
          borderBottomColor: lip,
          transform: [{ scale }],
        },
      ]}
      testID={testID}
      accessibilityLabel={`Rule changed. Now answer the ${ruleLabel}.`}>
      {/* Crisp glossy top arcade accent bar */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.topBar, { backgroundColor: accent }]}
      />

      {/* Vivid violet / amber flip badge */}
      <View
        style={[
          styles.rulePill,
          {
            backgroundColor: flipBadgeBg,
            borderColor: flipBadgeBorder,
          },
        ]}>
        <View style={[styles.dot, { backgroundColor: flipDotColor }]} />
        <Text style={[styles.pillText, { color: flipBadgeInk }]}>RULE FLIP</Text>
      </View>

      <Text style={[styles.ruleHeadline, { color: t.ink }]}>
        Answer the{' '}
        <Text style={[styles.ruleAccent, { color: accent }]}>{ruleLabel}</Text>
      </Text>

      <Text style={[styles.description, { color: t.inkSecondary }]}>
        {description}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'relative',
    alignSelf: 'stretch',
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 20,
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    alignItems: 'center',
    marginVertical: Spacing.two,
    gap: 10,
    overflow: 'hidden',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 4,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  rulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  pillText: {
    fontFamily: BrioFonts.mono,
    fontWeight: '800',
    fontSize: 11,
    letterSpacing: 1.8,
  },
  ruleHeadline: {
    fontFamily: BrioFonts.display,
    fontWeight: '800',
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  ruleAccent: {
    fontFamily: BrioFonts.display,
    fontWeight: '900',
    fontSize: 27,
    lineHeight: 33,
    letterSpacing: 0.2,
  },
  description: {
    fontFamily: BrioFonts.sans,
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
    fontWeight: '600',
  },
});
