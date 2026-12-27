import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Radii, Spacing, type ThemeColor } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { Tappable } from './tappable';
import { AppIcon } from './app-icon';
import { useStackedRow, type RowLayout } from './row-layout';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  meta?: string;
  metaTestID?: string;
  icon?: ReactNode;
  tone?: ThemeColor;
  onPress?: () => void;
  testID?: string;
  accessibilityHint?: string;
  accessibilityLabel?: string;
  showChevron?: boolean;
  disabled?: boolean;
  layout?: RowLayout;
}

export function ListRow({
  title,
  subtitle,
  meta,
  metaTestID,
  icon,
  tone,
  onPress,
  testID,
  accessibilityHint,
  accessibilityLabel,
  showChevron,
  disabled = false,
  layout = 'auto',
}: ListRowProps) {
  const theme = useTheme();
  const stacked = useStackedRow(layout);
  const pressable = onPress !== undefined;
  const chevron = pressable && (showChevron ?? true);
  const name = accessibilityLabel ?? [title, meta, subtitle].filter(Boolean).join('. ');
  const metadata = meta ? (
    <ThemedText type="caption" themeColor="textSecondary"
      style={[styles.meta, stacked && styles.metaStacked]} testID={metaTestID}>
      {meta}
    </ThemedText>
  ) : null;

  const content = (
    <>
      {icon ? (
        <View
          style={[
            styles.icon,
            { backgroundColor: tone ? theme[tone] : theme.surfaceSunken },
          ]}>
          {icon}
        </View>
      ) : null}
      <View style={styles.texts}>
        <ThemedText type="body" themeColor={disabled ? 'textSecondary' : 'text'}>
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="bodySmall" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        ) : null}
        {stacked ? metadata : null}
      </View>
      {stacked ? null : metadata}
      {chevron ? (
        <AppIcon name="chevron" color={theme.textMuted} size={20} />
      ) : null}
    </>
  );

  if (pressable) {
    return (
      <Tappable
        testID={testID}
        onPress={onPress}
        disabled={disabled}
        accessibilityLabel={name}
        accessibilityHint={accessibilityHint}
        style={[styles.row, disabled && { backgroundColor: theme.surfaceSunken }]}
        pressedStyle={{ backgroundColor: theme.backgroundSelected }}>
        {content}
      </Tappable>
    );
  }

  return (
    <View testID={testID} accessibilityLabel={accessibilityLabel} style={styles.row}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.two,
  },
  icon: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.two,
    borderRadius: Radii.medium,
  },
  texts: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  meta: {
    flexShrink: 1,
    maxWidth: '35%',
    textAlign: 'right',
  },
  metaStacked: {
    maxWidth: '100%',
    textAlign: 'left',
    alignSelf: 'flex-start',
  },
});
