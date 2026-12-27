import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Tappable } from '@/components/ui/tappable';
import { Spacing } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

export function SectionHeader({
  title,
  eyebrow,
  caption,
  actionLabel,
  onActionPress,
  actionTestID,
  actionAccessibilityLabel,
}: {
  title: string;
  eyebrow?: string;
  caption?: string;
  actionLabel?: string;
  onActionPress?: () => void;
  actionTestID?: string;
  actionAccessibilityLabel?: string;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.text}>
        {eyebrow ? (
          <ThemedText type="eyebrow" themeColor="textMuted">
            {eyebrow}
          </ThemedText>
        ) : null}
        <ThemedText type="headline">{title}</ThemedText>
        {caption ? (
          <ThemedText type="caption" themeColor="textSecondary">
            {caption}
          </ThemedText>
        ) : null}
      </View>
      {actionLabel && onActionPress ? (
        <Tappable
          testID={actionTestID}
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          feedback="tap"
          onPress={onActionPress}
          style={styles.action}>
          <ThemedText type="label" themeColor="accentText">
            {actionLabel}
          </ThemedText>
        </Tappable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  text: {
    flex: 1,
    gap: Spacing.half,
  },
  action: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: Spacing.one,
  },
});
