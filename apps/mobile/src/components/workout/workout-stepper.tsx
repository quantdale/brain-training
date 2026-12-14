/**
 * WorkoutStepper — BRIO tactile top progress header for the Continuous Workout
 * Runner.
 *
 * Crisp Duolingo × Brilliant chrome: tactile circular Pause/Exit keycap button,
 * segmented glossy rounded progress bars for legs 1..N (completed = emerald
 * `t.mint`, active = electric indigo `t.primary` with inner gloss, skipped =
 * muted coral, upcoming = `t.track`), and a clean tabular `1 / 4` pill.
 * Purely presentational; preserves all props, accessibility labels, and testIDs.
 */
import { X } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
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
  const t = useBrioTheme();
  const safeTotal = Math.max(1, totalLegs);
  const clampedLeg = Math.min(Math.max(1, currentLegNumber), safeTotal);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: t.canvas,
          borderBottomColor: t.border,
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
            backgroundColor: pressed ? t.surfaceAlt : t.surface,
            borderColor: t.border,
            borderBottomColor: t.cardLip,
            borderBottomWidth: pressed ? 1.5 : 3,
            opacity: exitDisabled ? 0.45 : 1,
            transform: [{ translateY: pressed ? 1.5 : 0 }],
          },
        ]}>
        <X size={18} color={t.ink} strokeWidth={2.5} />
      </Pressable>

      <View style={styles.trackWrap} accessible={false}>
        {segments.map((segment, index) => {
          const isCompleted = segment.status === 'completed';
          const isCurrent = segment.status === 'current';
          const isSkipped = segment.status === 'skipped';

          const segmentBg = isCompleted
            ? t.mint
            : isCurrent
              ? t.primary
              : isSkipped
                ? hexAlpha(t.coral, t.dark ? 0.28 : 0.18)
                : t.track;

          return (
            <View
              key={index}
              testID={`${testID}-segment-${index}`}
              accessibilityLabel={`Leg ${index + 1}${segment.label ? `, ${segment.label}` : ''}, ${segment.status}`}
              style={[
                styles.segment,
                {
                  backgroundColor: segmentBg,
                  borderColor: isSkipped
                    ? hexAlpha(t.coral, t.dark ? 0.48 : 0.34)
                    : 'transparent',
                  borderWidth: isSkipped ? 1 : 0,
                  shadowColor: isCurrent ? t.primary : 'transparent',
                  shadowOpacity: isCurrent ? (t.dark ? 0.5 : 0.24) : 0,
                  shadowRadius: isCurrent ? 5 : 0,
                  shadowOffset: { width: 0, height: 1 },
                },
              ]}>
              {isCompleted || isCurrent ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.segmentGloss,
                    {
                      backgroundColor: isCurrent
                        ? 'rgba(255, 255, 255, 0.42)'
                        : 'rgba(255, 255, 255, 0.34)',
                    },
                  ]}
                />
              ) : null}

              {isSkipped ? (
                <View
                  testID={`${testID}-segment-${index}-skipped`}
                  style={[
                    styles.skippedDash,
                    { backgroundColor: t.coral },
                  ]}
                />
              ) : null}
            </View>
          );
        })}
      </View>

      <View
        style={[
          styles.legPill,
          {
            backgroundColor: t.surface,
            borderColor: t.border,
            borderBottomColor: t.cardLip,
          },
        ]}>
        <Text
          testID="workout-leg-label"
          numberOfLines={1}
          style={[
            styles.legLabel,
            {
              color: t.ink,
              fontFamily: BrioFonts.mono,
            },
          ]}>
          {clampedLeg} / {safeTotal}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  exitButton: {
    width: MIN_TOUCH_TARGET - 4,
    height: MIN_TOUCH_TARGET - 4,
    borderRadius: 999,
    borderWidth: 1.5,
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
    height: 11,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  segmentGloss: {
    position: 'absolute',
    top: 2,
    left: 4,
    right: 4,
    height: 3,
    borderRadius: 999,
  },
  skippedDash: {
    width: '44%',
    height: 2.5,
    borderRadius: 999,
    opacity: 0.78,
  },
  legPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
    borderBottomWidth: 2.5,
    minWidth: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.1,
    fontVariant: ['tabular-nums'],
  },
});
