/**
 * TimerBar — PRISM Razor-Thin Luminous Sapphire Timer Ribbon for Mental Rotation.
 *
 * Pure view over `(remainingMs, budgetMs)` shifting cleanly from Sapphire Glass
 * (`#818CF8`) -> Solar Amber (`#FBBF24`) -> Coral (`#FB7185`) as the budget
 * drains, paired with a quiet tabular `JetBrainsMono` seconds readout.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Radii } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts } from '@/prism/theme';

export interface TimerBarProps {
  remainingMs: number;
  budgetMs: number;
  testID: string;
}

const SAPPHIRE_DARK = '#818CF8';
const SAPPHIRE_LIGHT = '#4F46E5';

export function TimerBar({ remainingMs, budgetMs, testID }: TimerBarProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const clampedMs = Math.max(0, remainingMs);
  const fraction = budgetMs > 0 ? Math.min(1, clampedMs / budgetMs) : 0;
  const sapphire = p.dark ? SAPPHIRE_DARK : SAPPHIRE_LIGHT;
  const color =
    fraction > 0.5 ? sapphire : fraction > 0.25 ? p.amber : p.coral;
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
          styles.track,
          { backgroundColor: p.dark ? 'rgba(255, 255, 255, 0.08)' : p.well },
        ]}>
        <View
          style={[
            styles.ribbon,
            {
              width: `${Math.round(fraction * 100)}%`,
              backgroundColor: color,
            },
          ]}>
          {fraction > 0.03 ? (
            <View style={styles.sparkCap} pointerEvents="none" />
          ) : null}
        </View>
      </View>

      <View style={styles.readout} importantForAccessibility="no-hide-descendants">
        <View style={[styles.dot, { backgroundColor: color }]} />
        <Text
          style={[
            styles.readoutText,
            { color: fraction <= 0.25 ? p.coral : p.inkSecondary },
          ]}>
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
    gap: 12,
    alignSelf: 'stretch',
    paddingVertical: 4,
  },
  track: {
    flex: 1,
    height: 4,
    borderRadius: Radii.pill,
    overflow: 'hidden',
  },
  ribbon: {
    height: '100%',
    borderRadius: Radii.pill,
    alignItems: 'flex-end',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  sparkCap: {
    width: 8,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
  },
  readout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minWidth: 44,
    justifyContent: 'flex-end',
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  readoutText: {
    fontFamily: PrismFonts.mono,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
