/**
 * TimerBar — BRIO Glossy Candy-Highlight Countdown Timer Bar for Mental Rotation.
 *
 * Pure view over `(remainingMs, budgetMs)` rendered with BRIO's glossy
 * `<ShinyProgressBar>` craft, shifting cleanly from royal indigo -> warm amber
 * -> vibrant coral in the final seconds, paired with a crisp tabular countdown
 * pill badge.
 */
import { StyleSheet, Text, View } from 'react-native';

import { ShinyProgressBar } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';

export interface TimerBarProps {
  remainingMs: number;
  budgetMs: number;
  testID: string;
}

export function TimerBar({ remainingMs, budgetMs, testID }: TimerBarProps) {
  const t = useBrioTheme();
  const clampedMs = Math.max(0, remainingMs);
  const fraction = budgetMs > 0 ? Math.min(1, clampedMs / budgetMs) : 0;

  const isUrgent = fraction <= 0.25;
  const isWarning = !isUrgent && fraction <= 0.5;

  const color = isUrgent ? t.coral : isWarning ? t.amber : t.primary;
  const pillBg = isUrgent ? t.coralSoft : isWarning ? t.amberSoft : t.primarySoft;
  const pillBorder = isUrgent
    ? hexAlpha(t.coral, 0.45)
    : isWarning
      ? hexAlpha(t.amber, 0.45)
      : t.domains.spatial.softBorder;
  const pillText = isUrgent ? t.coralText : isWarning ? t.amberText : t.primarySoftText;

  const secondsLabel =
    clampedMs < 5000 && clampedMs > 0
      ? `${(clampedMs / 1000).toFixed(1)}s`
      : `${Math.ceil(clampedMs / 1000)}s`;

  return (
    <View
      style={styles.row}
      testID={testID}
      accessibilityLabel={`${Math.round(clampedMs / 1000)} seconds left`}>
      <View
        style={[
          styles.trackFrame,
          {
            backgroundColor: t.track,
            borderColor: t.border,
          },
        ]}>
        <ShinyProgressBar
          progress={fraction}
          color={color}
          height={12}
          trackColor="transparent"
        />
      </View>

      <View
        style={[
          styles.readoutPill,
          {
            backgroundColor: pillBg,
            borderColor: pillBorder,
          },
        ]}
        importantForAccessibility="no-hide-descendants">
        <View style={[styles.dot, { backgroundColor: color }]} />
        <Text style={[styles.readoutText, { color: pillText }]}>
          {secondsLabel}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    alignSelf: 'stretch',
    paddingVertical: 4,
  },
  trackFrame: {
    flex: 1,
    borderRadius: 99,
    borderWidth: 1,
    overflow: 'hidden',
  },
  readoutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minWidth: 58,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  readoutText: {
    fontFamily: BrioFonts.mono,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
