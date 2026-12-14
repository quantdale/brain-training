/**
 * Persistent CORTEX Expedition Progress Rail for the Continuous Workout Runner.
 *
 * Architectural single-row chrome: circular exit button, connected milestone
 * nodes (`completed` emerald check tick, `current` glowing active domain node,
 * `upcoming` hollow node, `skipped` recessed dash), and a crisp monospaced
 * `STOP X / N` plate. Purely presentational; preserves all testIDs.
 */
import { Check, X } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { LiveSparkPulse } from '@/reboot/primitives';
import { useCortexTheme } from '@/reboot/theme';
import { Fonts, Radii, Spacing, type DomainName } from '@/theme/tokens';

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
  const p = useCortexTheme();
  const safeTotal = Math.max(1, totalLegs);
  const clampedLeg = Math.min(Math.max(1, currentLegNumber), safeTotal);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: p.paper,
          borderBottomColor: p.rule,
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
            backgroundColor: pressed ? p.field : p.vellum,
            borderColor: p.rule,
            opacity: exitDisabled ? 0.5 : 1,
          },
        ]}>
        <X size={18} color={p.ink} strokeWidth={2.3} />
      </Pressable>

      <View style={styles.railWrap} accessible={false}>
        {segments.map((segment, index) => {
          const isCompleted = segment.status === 'completed';
          const isCurrent = segment.status === 'current';
          const isSkipped = segment.status === 'skipped';
          const domainColor = segment.domain ? p.domains[segment.domain].base : p.phosphor;
          const prevSegment = index > 0 ? segments[index - 1] : null;
          const connectorLit = prevSegment?.status === 'completed';

          return (
            <View key={index} style={[styles.stepSlot, index === 0 && styles.firstStepSlot]}>
              {index > 0 ? (
                <View
                  style={[
                    styles.connector,
                    {
                      backgroundColor: connectorLit ? p.emerald : p.rule,
                    },
                  ]}
                />
              ) : null}

              <View
                testID={`${testID}-segment-${index}`}
                accessibilityLabel={`Leg ${index + 1}${segment.label ? `, ${segment.label}` : ''}, ${segment.status}`}
                style={[
                  styles.node,
                  isCompleted && {
                    backgroundColor: p.emerald,
                    borderColor: p.emerald,
                  },
                  isCurrent && {
                    backgroundColor: p.dark ? p.stageRaised : p.vellum,
                    borderColor: domainColor,
                    borderWidth: 2,
                    width: 28,
                    height: 28,
                  },
                  isSkipped && {
                    backgroundColor: p.field,
                    borderColor: p.ruleStrong,
                  },
                  !isCompleted &&
                    !isCurrent &&
                    !isSkipped && {
                      backgroundColor: p.vellum,
                      borderColor: p.rule,
                    },
                ]}>
                {isCompleted ? (
                  <Check size={13} color="#FFFFFF" strokeWidth={3} />
                ) : isCurrent ? (
                  <LiveSparkPulse color={domainColor} size={7} />
                ) : isSkipped ? (
                  <View
                    testID={`${testID}-segment-${index}-skipped`}
                    style={[styles.skippedDash, { backgroundColor: p.ruleStrong }]}
                  />
                ) : (
                  <View style={[styles.upcomingDot, { backgroundColor: p.ruleStrong }]} />
                )}
              </View>
            </View>
          );
        })}
      </View>

      <View
        style={[
          styles.plate,
          {
            backgroundColor: p.field,
            borderColor: p.rule,
          },
        ]}>
        <Text
          testID="workout-leg-label"
          numberOfLines={1}
          style={[
            styles.legLabel,
            {
              color: p.ink,
              fontFamily: Fonts.mono,
            },
          ]}>
          STOP {clampedLeg} / {safeTotal}
        </Text>
      </View>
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
  railWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepSlot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  firstStepSlot: {
    flex: 0,
  },
  connector: {
    flex: 1,
    height: 2,
    borderRadius: 1,
  },
  node: {
    width: 22,
    height: 22,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skippedDash: {
    width: 8,
    height: 2,
    borderRadius: Radii.pill,
  },
  upcomingDot: {
    width: 5,
    height: 5,
    borderRadius: 999,
    opacity: 0.55,
  },
  plate: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  legLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    fontVariant: ['tabular-nums'],
  },
});
