import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, Skeleton } from '@/components/ui';
import { Spacing } from '@/theme/tokens';

export type StateCardVariant = 'empty' | 'loading' | 'error';

export interface StateCardAction {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
}

export function StateCard({
  variant,
  title,
  message,
  testID,
  action,
}: {
  variant: StateCardVariant;
  title: string;
  message: string;
  testID?: string;
  action?: StateCardAction;
}) {
  return (
    <Card variant="plain" testID={testID} accessibilityLiveRegion="polite">
      {variant === 'loading' ? (
        <View style={styles.skeleton} testID={testID ? `${testID}-skeleton` : undefined}>
          <Skeleton height={Spacing.three} width="60%" />
          <Skeleton height={Spacing.twoHalf} width="90%" />
        </View>
      ) : null}
      <ThemedText type="headline" themeColor={variant === 'error' ? 'dangerText' : 'text'}>
        {title}
      </ThemedText>
      <ThemedText type="bodySmall" themeColor="textSecondary">
        {message}
      </ThemedText>
      {action ? (
        <Button
          testID={testID ? `${testID}-action` : undefined}
          label={action.label}
          accessibilityLabel={action.accessibilityLabel ?? action.label}
          variant={variant === 'error' ? 'secondary' : 'ghost'}
          size="sm"
          fullWidth={false}
          onPress={action.onPress}
          style={styles.action}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  skeleton: {
    gap: Spacing.two,
  },
  action: {
    marginTop: Spacing.one,
  },
});
