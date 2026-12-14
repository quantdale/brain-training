/**
 * WorkoutStepper — Playful stepping-stone trail progress header for the
 * Continuous Workout Runner.
 *
 * Frosted glass header resting over the living game world, sculpted 3D exit
 * button, connected stepping-stone trail pips for legs 1..N (completed =
 * gleaming emerald stone with check seal, current = illuminated realm-accent
 * stone with halo ring, skipped = soft coral stone with dash mark, upcoming =
 * quiet frosted pebble), and a crisp tabular `1 / 4` pill. Purely
 * presentational; preserves all props, accessibility labels, and testIDs.
 */
import { Check, X } from 'lucide-react-native';
import { Fragment } from 'react';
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
  const dense = segments.length > 5;
  const stoneSize = dense ? 22 : 26;
  const activeSize = dense ? 26 : 30;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: t.cardGlassStrong,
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
            backgroundColor: pressed ? t.surfaceAlt : t.cardGlass,
            borderColor: t.border,
            borderBottomColor: t.cardLip,
            opacity: exitDisabled ? 0.45 : 1,
          },
        ]}>
        <X size={17} color={t.ink} strokeWidth={2.4} />
      </Pressable>

      <View style={styles.trailWrap} accessible={false}>
        {segments.map((segment, index) => {
          const isCompleted = segment.status === 'completed';
          const isCurrent = segment.status === 'current';
          const isSkipped = segment.status === 'skipped';
          const domainSwatch = segment.domain ? t.domains[segment.domain] : null;
          const activeAccent = domainSwatch?.accent ?? t.primary;
          const activeLip = domainSwatch?.lip ?? t.primaryLip;

          const size = isCurrent ? activeSize : stoneSize;
          const bg = isCompleted
            ? t.mint
            : isCurrent
              ? activeAccent
              : isSkipped
                ? t.coralSoft
                : t.surfaceAlt;
          const borderColor = isCompleted
            ? 'rgba(255, 255, 255, 0.28)'
            : isCurrent
              ? 'rgba(255, 255, 255, 0.36)'
              : isSkipped
                ? hexAlpha(t.coral, t.dark ? 0.56 : 0.42)
                : t.border;
          const lipColor = isCompleted
            ? t.mintLip
            : isCurrent
              ? activeLip
              : isSkipped
                ? hexAlpha(t.coralLip, 0.55)
                : t.cardLip;

          const bridgeLit = isCompleted;

          return (
            <Fragment key={index}>
              <View style={styles.stoneSlot}>
                {isCurrent ? (
                  <View
                    style={[
                      styles.activeHalo,
                      {
                        width: activeSize + 8,
                        height: activeSize + 8,
                        borderRadius: (activeSize + 8) / 2,
                        backgroundColor: hexAlpha(activeAccent, t.dark ? 0.28 : 0.18),
                      },
                    ]}
                  />
                ) : null}
                <View
                  testID={`${testID}-segment-${index}`}
                  accessibilityLabel={`Leg ${index + 1}${segment.label ? `, ${segment.label}` : ''}, ${segment.status}`}
                  style={[
                    styles.stone,
                    {
                      width: size,
                      height: size,
                      borderRadius: size / 2,
                      backgroundColor: bg,
                      borderColor,
                      borderBottomColor: lipColor,
                    },
                  ]}>
                  {isCompleted ? (
                    <Check
                      size={dense ? 11 : 13}
                      color={t.mintOn}
                      strokeWidth={3.1}
                    />
                  ) : isCurrent ? (
                    <Text
                      style={[
                        styles.stoneNumber,
                        dense && styles.stoneNumberDense,
                        { color: '#FFFFFF', fontFamily: BrioFonts.mono },
                      ]}>
                      {index + 1}
                    </Text>
                  ) : isSkipped ? (
                    <View
                      testID={`${testID}-segment-${index}-skipped`}
                      style={[
                        styles.skippedDash,
                        { backgroundColor: t.coral },
                      ]}
                    />
                  ) : (
                    <Text
                      style={[
                        styles.stoneNumber,
                        dense && styles.stoneNumberDense,
                        { color: t.inkMuted, fontFamily: BrioFonts.mono },
                      ]}>
                      {index + 1}
                    </Text>
                  )}
                </View>
              </View>

              {index < segments.length - 1 ? (
                <View
                  style={[
                    styles.bridge,
                    {
                      backgroundColor: bridgeLit ? t.mint : t.track,
                    },
                  ]}
                />
              ) : null}
            </Fragment>
          );
        })}
      </View>

      <View
        style={[
          styles.legPill,
          {
            backgroundColor: t.cardGlass,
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
    borderRadius: 13,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trailWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stoneSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  activeHalo: {
    position: 'absolute',
  },
  stone: {
    borderWidth: 1,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stoneNumber: {
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stoneNumberDense: {
    fontSize: 10,
  },
  bridge: {
    flex: 1,
    height: 3,
    minWidth: 6,
    maxWidth: 36,
    borderRadius: 999,
    marginHorizontal: 3,
  },
  skippedDash: {
    width: 10,
    height: 2.5,
    borderRadius: 999,
  },
  legPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderBottomWidth: 2,
    minWidth: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legLabel: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.15,
    fontVariant: ['tabular-nums'],
  },
});
