import { StyleSheet, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { HAIRLINE } from '@/components/ui/radius';
import { Spacing } from '@/constants/theme';

export interface StatRowProps {
  label: string;
  value: string;
  testID?: string;
}

export function StatRow({ label, value, testID }: StatRowProps) {
  const theme = useTheme();
  return (
    <View
      style={[styles.statRow, styles.divider, { borderBottomColor: theme.border }]}
      accessible
      accessibilityLabel={`${label}: ${value}`}>
      <ThemedText type="bodySmall" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="body" testID={testID} style={styles.statValue}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  statRow: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  statValue: {
    fontWeight: '700',
  },
  divider: {
    borderBottomWidth: HAIRLINE,
  },
});
