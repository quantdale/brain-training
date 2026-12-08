/**
 * Persistent Atelier stepper header for the Continuous Workout Runner
 * (Change 083 / Task 1.4).
 *
 * Compact single-row chrome: [Pause/Exit] button, N horizontal progress
 * segments (`completed` emerald fill, `current` active domain/accent highlight,
 * `upcoming` muted track, `skipped` subtle dash), and a tabular `Leg X / N`
 * readout. Purely presentational.
 */
import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui';
import { Radii, Spacing, type DomainName } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type WorkoutStepperSegmentStatus =
  | 'completed'
  | 'current'
  | 'upcoming'
  | 'skipped';

export interface WorkoutStepperSegment {
  readonly status: WorkoutStepperSegmentStatus;
  readonly domain?: DomainName;
  readonly label?: string;
}

export interface WorkoutStepperProps {
  readonly segments: readonly WorkoutStepperSegment[];
  /** 1-based leg number displayed on the right (clamped to `[1, totalLegs]`). */
  readonly currentLegNumber: number;
  readonly totalLegs: number;
  readonly onExit: () => void;
  readonly exitDisabled?: boolean;
  readonly testID?: string;
}

export function WorkoutStepper({
  segments,
  currentLegNumber,
  totalLegs,
  onExit,
  exitDisabled = false,
  testID = 'workout-stepper',
}: WorkoutStepperProps) {
  const theme = useTheme();
  const safeTotal = Math.max(1, totalLegs);
  const clampedLeg = Math.min(Math.max(1, currentLegNumber), safeTotal);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.background,
          borderBottomColor: theme.border,
        },
      ]}
      testID={testID}
      accessibilityLabel={`Workout progress, Leg ${clampedLeg} of ${safeTotal}`}>
      <Pressable
        onPress={onExit}
        disabled={exitDisabled}
        testID="workout-exit-button"
        accessibilityRole="button"
        accessibilityLabel="Pause or exit workout"
        accessibilityState={{ disabled: exitDisabled }}
        hitSlop={6}
        style={({ pressed }) => [
          styles.exitButton,
          {
            backgroundColor: pressed ? theme.surfaceSunken : theme.surface,
            borderColor: theme.border,
            opacity: exitDisabled ? 0.5 : 1,
          },
        ]}>
        <AppIcon name="close" size={18} color={theme.text} />
      </Pressable>

      <View style={styles.track} accessible={false}>
        {segments.map((segment, index) => {
          const isCompleted = segment.status === 'completed';
          const isCurrent = segment.status === 'current';
          const isSkipped = segment.status === 'skipped';

          const fillColor = isCompleted
            ? theme.success
            : isCurrent
              ? segment.domain
                ? theme[segment.domain]
                : theme.accent
              : theme.surfaceSunken;

          return (
            <View
              key={index}
              testID={`${testID}-segment-${index}`}
              accessibilityLabel={`Leg ${index + 1}${segment.label ? `, ${segment.label}` : ''}, ${segment.status}`}
              style={[
                styles.segment,
                {
                  backgroundColor: fillColor,
                  borderColor:
                    isCompleted || isCurrent ? 'transparent' : theme.border,
                },
              ]}>
              {isSkipped ? (
                <View
                  testID={`${testID}-segment-${index}-skipped`}
                  style={[styles.skippedDash, { backgroundColor: theme.borderStrong }]}
                />
              ) : null}
            </View>
          );
        })}
      </View>

      <ThemedText
        type="caption"
        themeColor="textSecondary"
        testID="workout-leg-label"
        style={styles.legLabel}>
        Leg {clampedLeg} / {safeTotal}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  exitButton: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: Radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  segment: {
    flex: 1,
    height: 8,
    borderRadius: Radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  skippedDash: {
    width: 10,
    height: 2,
    borderRadius: Radii.pill,
  },
  legLabel: {
    fontVariant: ['tabular-nums'],
    minWidth: 64,
    textAlign: 'right',
  },
});
