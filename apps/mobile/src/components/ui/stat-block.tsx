import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { METRIC_COLOR_KEYS, Spacing, type MetricName, type ThemeColor, type TypographyName } from '@/theme/tokens';

export interface StatBlockProps {
  label: string;
  value: string;
  metric?: MetricName;
  icon?: ReactNode;
  delta?: string;
  tone?: ThemeColor;
  testID?: string;
  valueType?: TypographyName;
}

export function StatBlock({
  label,
  value,
  metric,
  icon,
  delta,
  tone,
  testID,
  valueType = 'numeralLg',
}: StatBlockProps) {
  const valueColor: ThemeColor = tone ?? (metric ? METRIC_COLOR_KEYS[metric] : 'text');

  return (
    <View testID={testID} style={styles.block}>
      {icon ? <View style={styles.icon}>{icon}</View> : null}
      <ThemedText type="eyebrow" themeColor="textSecondary" testID={testID ? `${testID}-label` : undefined}>
        {label}
      </ThemedText>
      <ThemedText type={valueType} themeColor={valueColor} testID={testID ? `${testID}-value` : undefined}>
        {value}
      </ThemedText>
      {delta ? (
        <ThemedText type="caption" themeColor="textSecondary" testID={testID ? `${testID}-delta` : undefined}>
          {delta}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: Spacing.one,
  },
  icon: {
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
});
