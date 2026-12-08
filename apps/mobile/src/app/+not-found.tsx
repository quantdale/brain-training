/**
 * Unmatched route fallback (`+not-found.tsx`, Change 082 AT-12).
 *
 * Catches any unknown deep link or retired route (e.g. removed dev prototypes
 * or relocated recovery components) and offers a clean Atelier path back to
 * the Home screen.
 */
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { AppIcon, Button, Card } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { Radii, Spacing } from '@/theme/tokens';

export default function NotFoundScreen() {
  const theme = useTheme();

  return (
    <View
      testID="not-found-screen"
      style={[styles.container, { backgroundColor: theme.background }]}
    >
      <Card variant="outlined" padding="lg" style={styles.card}>
        <View style={[styles.iconBadge, { backgroundColor: theme.backgroundElement }]}>
          <AppIcon name="help" size={28} color={theme.textSecondary} />
        </View>
        <ThemedText
          type="subtitle"
          themeColor="text"
          testID="not-found-title"
          style={styles.title}
        >
          Page not found
        </ThemedText>
        <ThemedText
          type="bodyRead"
          themeColor="textSecondary"
          testID="not-found-message"
          style={styles.message}
        >
          This screen does not exist. Return to Home to continue training.
        </ThemedText>
        <Button
          label="Back to Home"
          variant="primary"
          size="md"
          testID="not-found-home-button"
          accessibilityLabel="Back to Home"
          accessibilityHint="Returns to the training Home screen"
          onPress={() => router.replace('/')}
          style={styles.button}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
    gap: Spacing.twoHalf,
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  title: {
    textAlign: 'center',
  },
  message: {
    textAlign: 'center',
  },
  button: {
    alignSelf: 'stretch',
    marginTop: Spacing.two,
  },
});
