/**
 * FlipCueBanner — Clean Rule-Shift Banner for Color Stroop.
 *
 * Crisp 1px hairline card with muted violet (`t.violet`) for INK rules and
 * muted amber (`t.amber`) for WORD rules, making mid-session rule inversions
 * unmistakable without neon glow or chunky lips.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Radii, Spacing } from '@/constants/theme';

import type { AnswerRule } from '../types';

interface FlipCueBannerProps {
  newRule: AnswerRule;
  testID?: string;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export function FlipCueBanner({ newRule, testID }: FlipCueBannerProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.94);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 6.5,
      tension: 250,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    pop.start();
    return () => pop.stop();
  }, [newRule, reducedMotion, scale]);

  const isInk = newRule === 'ink';
  const accent = isInk ? t.violet : t.amber;
  const flipBadgeBg = isInk ? t.violetSoft : t.amberSoft;
  const flipBadgeBorder = hexAlpha(accent, t.dark ? 0.4 : 0.28);
  const flipBadgeInk = isInk ? t.violetText : t.amberText;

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
          borderColor: hexAlpha(accent, t.dark ? 0.46 : 0.34),
          transform: [{ scale }],
        },
      ]}
      testID={testID}
      accessibilityLabel={`Rule changed. Now answer the ${ruleLabel}.`}>
      {/* Quiet top rule accent line */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.topBar, { pointerEvents: 'none', backgroundColor: accent }]}
      />

      <View
        style={[
          styles.rulePill,
          {
            backgroundColor: flipBadgeBg,
            borderColor: flipBadgeBorder,
          },
        ]}>
        <View style={[styles.dot, { backgroundColor: accent }]} />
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
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 18,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    marginVertical: Spacing.two,
    gap: 8,
    overflow: 'hidden',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  rulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pillText: {
    fontFamily: BrioFonts.mono,
    fontWeight: '700',
    fontSize: 11,
    letterSpacing: 1.4,
  },
  ruleHeadline: {
    fontFamily: BrioFonts.display,
    fontWeight: '800',
    fontSize: 25,
    lineHeight: 30,
    letterSpacing: -0.35,
    textAlign: 'center',
  },
  ruleAccent: {
    fontFamily: BrioFonts.display,
    fontWeight: '800',
    fontSize: 25,
    lineHeight: 30,
    letterSpacing: 0.1,
  },
  description: {
    fontFamily: BrioFonts.sans,
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
    fontWeight: '400',
  },
});
