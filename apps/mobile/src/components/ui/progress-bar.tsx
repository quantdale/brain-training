import { Animated, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Radii, Spacing, type ThemeColor } from '@/theme/tokens';
import { useAnimatedProgress } from './motion';

export interface ProgressBarProps {
  value: number;
  tone?: ThemeColor;
  rollbackValue?: number;
  trackColor?: string;
  height?: number;
  label?: string;
  valueLabel?: string;
  accessibilityLabel?: string;
  testID?: string;
}

export function ProgressBar({
  value,
  tone = 'accent',
  rollbackValue,
  trackColor,
  height = Spacing.two,
  label,
  valueLabel,
  accessibilityLabel,
  testID,
}: ProgressBarProps) {
  const theme = useTheme();
  const clamped = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
  const percent = Math.round(clamped * 100);
  const rollback =
    rollbackValue === undefined || Number.isNaN(rollbackValue)
      ? null
      : Math.min(1, Math.max(0, rollbackValue));
  const { value: fill } = useAnimatedProgress(clamped);
  const fillColor = theme[tone];
  const summary = valueLabel ?? `${percent}%`;

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      accessibilityLabel={accessibilityLabel ?? (label ? `${label}, ${summary}` : summary)}
      style={styles.root}>
      {label || valueLabel ? (
        <View style={styles.captionRow}>
          {label ? (
            <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1} style={styles.caption}>
              {label}
            </ThemedText>
          ) : null}
          <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
            {summary}
          </ThemedText>
        </View>
      ) : null}
      <View style={[styles.track, { height, backgroundColor: trackColor ?? theme.meterTrack }]}>
        {rollback !== null ? (
          <View
            testID={testID ? `${testID}-rollback` : undefined}
            style={[
              styles.segment,
              {
                width: `${Math.round(rollback * 100)}%`,
                backgroundColor: fillColor,
                opacity: 0.35,
              },
            ]}
          />
        ) : null}
        <Animated.View
          testID={testID ? `${testID}-fill` : undefined}
          style={[
            styles.segment,
            styles.fill,
            {
              backgroundColor: fillColor,
              transform: [{ scaleX: fill }],
              // INVARIANT: Anchor scaleX fill at left center over a full-width bar so native-driver growth expands from the leading edge instead of the center.
              transformOrigin: 'left center',
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.one,
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  caption: {
    flexShrink: 1,
  },
  track: {
    borderRadius: Radii.pill,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  segment: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: Radii.pill,
  },
  fill: {
    width: '100%',
  },
});
