/**
 * WorkoutStepper — PRISM ultra-thin segmented luminous progress bar for the
 * Continuous Workout Runner.
 *
 * Clean floating exit orb, razor-thin glowing segment track across the top of
 * the workout (`completed`, luminous `current`, quiet `upcoming`, recessed
 * `skipped`), and a whisper-quiet `1 of 4` tabular indicator. Purely
 * presentational; preserves all props and testIDs.
 */
import { X } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { PRISM_WORLD_BY_KEY } from '@/prism/artwork';
import { PrismFonts, hexAlpha, usePrismTheme } from '@/prism/theme';
import { type DomainName } from '@/theme/tokens';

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
  const p = usePrismTheme();
  const safeTotal = Math.max(1, totalLegs);
  const clampedLeg = Math.min(Math.max(1, currentLegNumber), safeTotal);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: p.canvas,
          borderBottomColor: p.hairline,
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
            backgroundColor: pressed
              ? p.surfaceRaised
              : p.dark
                ? 'rgba(255, 255, 255, 0.07)'
                : 'rgba(12, 13, 17, 0.06)',
            borderColor: p.hairline,
            opacity: exitDisabled ? 0.45 : 1,
          },
        ]}>
        <X size={17} color={p.ink} strokeWidth={2.2} />
      </Pressable>

      <View style={styles.trackWrap} accessible={false}>
        {segments.map((segment, index) => {
          const isCompleted = segment.status === 'completed';
          const isCurrent = segment.status === 'current';
          const isSkipped = segment.status === 'skipped';
          const worldGlow = segment.domain
            ? PRISM_WORLD_BY_KEY[segment.domain].glow
            : p.prismGlow;

          const segmentBg = isCompleted
            ? p.emerald
            : isCurrent
              ? p.dark
                ? '#FFFFFF'
                : p.ink
              : isSkipped
                ? p.dark
                  ? 'rgba(255, 255, 255, 0.14)'
                  : 'rgba(12, 13, 17, 0.14)'
                : p.dark
                  ? 'rgba(255, 255, 255, 0.10)'
                  : 'rgba(12, 13, 17, 0.08)';

          return (
            <View
              key={index}
              testID={`${testID}-segment-${index}`}
              accessibilityLabel={`Leg ${index + 1}${segment.label ? `, ${segment.label}` : ''}, ${segment.status}`}
              style={[
                styles.segment,
                {
                  backgroundColor: segmentBg,
                  height: isCurrent ? 5 : 3.5,
                  shadowColor: isCurrent ? worldGlow : 'transparent',
                  shadowOpacity: isCurrent && p.dark ? 0.65 : 0,
                  shadowRadius: isCurrent ? 6 : 0,
                  shadowOffset: { width: 0, height: 0 },
                },
                isCurrent && !p.dark
                  ? { backgroundColor: hexAlpha(worldGlow, 1) }
                  : null,
              ]}>
              {isSkipped ? (
                <View
                  testID={`${testID}-segment-${index}-skipped`}
                  style={[
                    styles.skippedDash,
                    { backgroundColor: p.inkMuted },
                  ]}
                />
              ) : null}
            </View>
          );
        })}
      </View>

      <Text
        testID="workout-leg-label"
        numberOfLines={1}
        style={[
          styles.legLabel,
          {
            color: p.inkSecondary,
            fontFamily: PrismFonts.sans,
          },
        ]}>
        {clampedLeg} of {safeTotal}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  exitButton: {
    width: MIN_TOUCH_TARGET - 4,
    height: MIN_TOUCH_TARGET - 4,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  segment: {
    flex: 1,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  skippedDash: {
    width: '40%',
    height: 1.5,
    borderRadius: 999,
    opacity: 0.7,
  },
  legLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
    fontVariant: ['tabular-nums'],
    minWidth: 38,
    textAlign: 'right',
  },
});
