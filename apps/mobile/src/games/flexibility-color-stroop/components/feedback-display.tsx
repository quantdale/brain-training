/**
 * FeedbackDisplay — crisp animated hit/miss verdict pill for Color Stroop.
 *
 * The verdict is multi-channel and deliberately NOT any of the 4 Stroop
 * stimulus hues: soft verdict surface + crisp verdict border + opaque circular
 * glyph badge (✓ / ✕ / ⏱) + verbal headline + tabular response-time tag.
 * Spring pop-in animation respects `usePrefersReducedMotion()`.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCortexTheme } from '@/reboot/theme';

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
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.86);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 5,
      tension: 230,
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
          text: 'successText' as const,
        }
      : timedOut
        ? {
            title: "Time's up!",
            icon: 'time' as const,
            soft: theme.warningSoft,
            edge: theme.warning,
            badge: theme.warning,
            glyphColor: theme.warningOn,
            text: 'warningText' as const,
          }
        : {
            title: 'Wrong!',
            icon: 'close' as const,
            soft: theme.dangerSoft,
            edge: theme.danger,
            badge: theme.danger,
            glyphColor: theme.dangerOn,
            text: 'dangerText' as const,
          };

  return (
    <Animated.View
      style={[
        styles.pill,
        {
          backgroundColor: verdict.soft,
          borderColor: verdict.edge,
          transform: [{ scale }],
        },
      ]}
      testID={testID}>
      <View
        style={[styles.badge, { backgroundColor: verdict.badge }]}
        importantForAccessibility="no-hide-descendants">
        <AppIcon name={verdict.icon} color={verdict.glyphColor} size={18} />
      </View>

      <View style={styles.copy}>
        <ThemedText type="headline" themeColor={verdict.text} style={styles.title}>
          {verdict.title}
        </ThemedText>
        {!correct && (
          <ThemedText type="smallBold" themeColor="text" style={styles.correction}>
            It was {correctAnswer}
          </ThemedText>
        )}
      </View>

      <View
        style={[
          styles.msChip,
          {
            backgroundColor: p.stage,
            borderColor: p.stageBorder,
          },
        ]}>
        <ThemedText type="caption" style={[styles.msText, { color: p.stageInk }]}>
          {Math.round(responseTimeMs)}ms
        </ThemedText>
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
    borderWidth: 2,
    borderBottomWidth: 4,
    marginVertical: Spacing.two,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontWeight: '800',
  },
  correction: {
    fontWeight: '700',
  },
  msChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  msText: {
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.6,
  },
});
