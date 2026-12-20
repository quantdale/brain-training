/**
 * FeedbackDisplay — Calm Sage / Amber / Crimson Verdict Banner for Color Stroop.
 *
 * Clean 1px hairline banner with muted sage on correct answers, muted amber on
 * timeout, and muted crimson on wrong answers — paired with a crisp circular
 * vector badge (`AppIcon size={18}`), clear verbal headline, and a tabular
 * JetBrainsMono response-time chip. Respects `usePrefersReducedMotion()`.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { AppIcon } from '@/components/ui/app-icon';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Radii, Spacing } from '@/constants/theme';

interface FeedbackDisplayProps {
  correct: boolean;
  correctAnswer: string;
  responseTimeMs: number;
  /** True when the round ended by stimulus timeout (no answer was given). */
  timedOut?: boolean;
  testID?: string;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export function FeedbackDisplay({
  correct,
  correctAnswer,
  responseTimeMs,
  timedOut = false,
  testID,
}: FeedbackDisplayProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.95);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 6.5,
      tension: 260,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    pop.start();
    return () => pop.stop();
  }, [correct, correctAnswer, responseTimeMs, timedOut, reducedMotion, scale]);

  const verdict =
    correct && !timedOut
      ? {
          title: 'Correct!',
          icon: 'check' as const,
          soft: t.mintSoft,
          edge: t.mint,
          badge: t.mint,
          glyphColor: '#FFFFFF',
          titleColor: t.mintText,
        }
      : timedOut
        ? {
            title: "Time's up!",
            icon: 'time' as const,
            soft: t.amberSoft,
            edge: t.amber,
            badge: t.amber,
            glyphColor: '#FFFFFF',
            titleColor: t.amberText,
          }
        : {
            title: 'Wrong!',
            icon: 'close' as const,
            soft: t.coralSoft,
            edge: t.coral,
            badge: t.coral,
            glyphColor: '#FFFFFF',
            titleColor: t.coralText,
          };

  return (
    <Animated.View
      style={[
        styles.pill,
        {
          backgroundColor: verdict.soft,
          borderColor: hexAlpha(verdict.edge, t.dark ? 0.42 : 0.28),
          transform: [{ scale }],
        },
      ]}
      testID={testID}>
      <View
        style={[
          styles.badge,
          { backgroundColor: verdict.badge },
        ]}
        importantForAccessibility="no-hide-descendants">
        <AppIcon name={verdict.icon} color={verdict.glyphColor} size={18} />
      </View>

      <View style={styles.copy}>
        <Text style={[styles.title, { color: verdict.titleColor }]}>
          {verdict.title}
        </Text>
        {!correct && (
          <Text style={[styles.correction, { color: t.inkSecondary }]}>
            It was {correctAnswer}
          </Text>
        )}
      </View>

      <View
        style={[
          styles.msChip,
          {
            backgroundColor: t.surface,
            borderColor: t.border,
          },
        ]}>
        <Text style={[styles.msText, { color: t.ink }]}>
          {Math.round(responseTimeMs)}ms
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginVertical: Spacing.two,
  },
  badge: {
    width: 34,
    height: 34,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: BrioFonts.display,
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  correction: {
    fontFamily: BrioFonts.sans,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '400',
  },
  msChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  msText: {
    fontFamily: BrioFonts.mono,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.3,
  },
});
