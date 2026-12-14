/**
 * FeedbackDisplay — PRISM Sleek Optical Verdict Pill for Color Stroop.
 *
 * The verdict is multi-channel and deliberately NOT any of the 4 Stroop
 * stimulus hues: hairline glass surface + semantic status border + circular
 * vector badge (`AppIcon size={20}`) + verbal headline + tabular ms tag.
 * Spring pop-in animation respects `usePrefersReducedMotion()`.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { AppIcon } from '@/components/ui/app-icon';
import { Colors, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';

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
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.9);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 6,
      tension: 240,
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
          soft: theme.successSoft,
          edge: theme.success,
          badge: theme.success,
          glyphColor: theme.successOn,
          titleColor: theme.successText,
        }
      : timedOut
        ? {
            title: "Time's up!",
            icon: 'time' as const,
            soft: theme.warningSoft,
            edge: theme.warning,
            badge: theme.warning,
            glyphColor: theme.warningOn,
            titleColor: theme.warningText,
          }
        : {
            title: 'Wrong!',
            icon: 'close' as const,
            soft: theme.dangerSoft,
            edge: theme.danger,
            badge: theme.danger,
            glyphColor: theme.dangerOn,
            titleColor: theme.dangerText,
          };

  return (
    <Animated.View
      style={[
        styles.pill,
        {
          backgroundColor: p.dark ? p.surface : verdict.soft,
          borderColor: hexAlpha(verdict.edge, p.dark ? 0.55 : 0.45),
          transform: [{ scale }],
        },
      ]}
      testID={testID}>
      <View
        style={[styles.badge, { backgroundColor: verdict.badge }]}
        importantForAccessibility="no-hide-descendants">
        <AppIcon name={verdict.icon} color={verdict.glyphColor} size={20} />
      </View>

      <View style={styles.copy}>
        <Text style={[styles.title, { color: verdict.titleColor }]}>
          {verdict.title}
        </Text>
        {!correct && (
          <Text style={[styles.correction, { color: p.inkSecondary }]}>
            It was {correctAnswer}
          </Text>
        )}
      </View>

      <View
        style={[
          styles.msChip,
          {
            backgroundColor: p.surfaceRaised,
            borderColor: p.hairline,
          },
        ]}>
        <Text style={[styles.msText, { color: p.ink }]}>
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
    borderRadius: 20,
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
    fontFamily: PrismFonts.sans,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  correction: {
    fontFamily: PrismFonts.sans,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '600',
  },
  msChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  msText: {
    fontFamily: PrismFonts.mono,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.4,
  },
});
