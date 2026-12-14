/**
 * FeedbackDisplay — BRIO Snappy Emerald / Amber / Coral Verdict Banner for Color Stroop.
 *
 * Tactile 3D feedback pill with celebratory emerald on correct answers, warm
 * sunburst amber on timeout, and vivid coral on wrong answers — paired with a
 * circular vector badge (`AppIcon size={20}`), clear verbal headline, and a
 * tabular JetBrainsMono response-time chip. Respects `usePrefersReducedMotion()`.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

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
    scale.setValue(0.88);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 5.5,
      tension: 260,
      useNativeDriver: true,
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
          lip: t.mintLip,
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
            lip: t.amberLip,
            badge: t.amber,
            glyphColor: '#FFFFFF',
            titleColor: t.amberText,
          }
        : {
            title: 'Wrong!',
            icon: 'close' as const,
            soft: t.coralSoft,
            edge: t.coral,
            lip: t.coralLip,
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
          borderColor: hexAlpha(verdict.edge, t.dark ? 0.56 : 0.42),
          borderBottomColor: t.dark ? verdict.lip : hexAlpha(verdict.lip, 0.55),
          transform: [{ scale }],
        },
      ]}
      testID={testID}>
      <View
        style={[
          styles.badge,
          {
            backgroundColor: verdict.badge,
            borderBottomColor: verdict.lip,
          },
        ]}
        importantForAccessibility="no-hide-descendants">
        <AppIcon name={verdict.icon} color={verdict.glyphColor} size={20} />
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
            borderColor: hexAlpha(verdict.edge, t.dark ? 0.4 : 0.28),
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
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    marginVertical: Spacing.two,
  },
  badge: {
    width: 38,
    height: 38,
    borderRadius: Radii.pill,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: BrioFonts.display,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  correction: {
    fontFamily: BrioFonts.sans,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
  },
  msChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
  },
  msText: {
    fontFamily: BrioFonts.mono,
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.4,
  },
});
