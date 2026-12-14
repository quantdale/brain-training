/**
 * TimerBar — sleek fused observatory countdown rail for Mental Rotation.
 *
 * Pure view over `(remainingMs, budgetMs)` with smooth color shift from
 * phosphor-lime -> warm brass -> vermilion coral as the budget drains, paired
 * with a crisp monospaced tabular seconds readout. The value comes from the
 * reducer's `timeRemainingMs`, so it freezes cleanly while paused.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';

export interface TimerBarProps {
  remainingMs: number;
  budgetMs: number;
  testID: string;
}

export function TimerBar({ remainingMs, budgetMs, testID }: TimerBarProps) {
  const p = useCortexTheme();
  const clampedMs = Math.max(0, remainingMs);
  const fraction = budgetMs > 0 ? Math.min(1, clampedMs / budgetMs) : 0;
  const color =
    fraction > 0.5 ? p.phosphor : fraction > 0.25 ? p.brass : p.coral;
  const secondsLabel =
    clampedMs < 5000 && clampedMs > 0
      ? `${(clampedMs / 1000).toFixed(1)}s`
      : `${Math.ceil(clampedMs / 1000)}s`;

  return (
    <View
      style={[
        styles.shell,
        {
          backgroundColor: p.stage,
          borderColor: p.stageBorder,
        },
      ]}
      testID={testID}
      accessibilityLabel={`${Math.round(clampedMs / 1000)} seconds left`}>
      <View style={[styles.track, { backgroundColor: p.stageRaised }]}>
        <View
          style={[
            styles.fill,
            {
              width: `${Math.round(fraction * 100)}%`,
              backgroundColor: color,
            },
          ]}>
          {/* Leading luminous cap */}
          {fraction > 0.04 ? (
            <View style={styles.capHighlight} pointerEvents="none" />
          ) : null}
        </View>
        {/* Subtle observatory quarter-tick dividers */}
        <View style={styles.ticks} pointerEvents="none">
          <View style={[styles.tick, { left: '25%', backgroundColor: p.stage }]} />
          <View style={[styles.tick, { left: '50%', backgroundColor: p.stage }]} />
          <View style={[styles.tick, { left: '75%', backgroundColor: p.stage }]} />
        </View>
      </View>

      <View
        style={[
          styles.readoutPill,
          { backgroundColor: p.stageRaised, borderColor: p.stageBorder },
        ]}
        importantForAccessibility="no-hide-descendants">
        <View style={[styles.dot, { backgroundColor: color }]} />
        <Text style={[styles.readoutText, { color: fraction <= 0.25 ? p.coral : p.stageInk }]}>
          {secondsLabel}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.oneHalf,
    paddingHorizontal: Spacing.two,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  track: {
    flex: 1,
    height: 10,
    borderRadius: Radii.pill,
    overflow: 'hidden',
    position: 'relative',
  },
  fill: {
    height: '100%',
    borderRadius: Radii.pill,
    justifyContent: 'center',
    alignItems: 'flex-end',
    overflow: 'hidden',
  },
  capHighlight: {
    width: 6,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  ticks: {
    ...StyleSheet.absoluteFillObject,
  },
  tick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1.5,
    opacity: 0.45,
  },
  readoutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: Radii.pill,
    borderWidth: 1,
    minWidth: 54,
    justifyContent: 'center',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  readoutText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
