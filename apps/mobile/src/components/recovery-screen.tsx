// SAFETY: RecoveryScreen must remain dependency-free (plain RN primitives + static tokens + OS color scheme) because providers, theme store, and DB may have failed when it renders.
import { Pressable, ScrollView, Text, useColorScheme, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export interface RecoveryScreenProps {
  testIDPrefix: string;
  title: string;
  message: string;
  steps: readonly string[];
  detail?: string | null;
  retryLabel?: string;
  onRetry: () => void;
  retryAccessibilityLabel?: string;
  retryHint?: string;
}

export function RecoveryScreen({
  testIDPrefix,
  title,
  message,
  steps,
  detail,
  retryLabel = 'Retry',
  retryAccessibilityLabel,
  onRetry,
  retryHint = 'Re-attempts the initialization that failed',
}: RecoveryScreenProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = Colors[scheme];
  const styles = makeStyles(theme);
  return (
    <ScrollView
      testID={testIDPrefix}
      style={styles.container}
      contentContainerStyle={styles.content}
      accessibilityLiveRegion="polite">
      <View style={styles.panel}>
      <Text
        testID={`${testIDPrefix}-title`}
        style={styles.title}
        maxFontSizeMultiplier={2}>
        {title}
      </Text>
      <Text
        testID={`${testIDPrefix}-message`}
        style={styles.message}
        maxFontSizeMultiplier={2}>
        {message}
      </Text>
      <View style={styles.steps}>
        {steps.map((step) => (
          <Text key={step} style={styles.step} maxFontSizeMultiplier={2}>
            • {step}
          </Text>
        ))}
      </View>
      {detail ? (
        <Text
          testID={`${testIDPrefix}-detail`}
          style={styles.detail}
          selectable
          maxFontSizeMultiplier={2}>
          {detail}
        </Text>
      ) : null}
      <Pressable
        testID={`${testIDPrefix}-retry`}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={retryAccessibilityLabel ?? 'Retry initialization'}
        accessibilityHint={retryHint}
        hitSlop={12}
        style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}>
        <Text style={styles.retryText} maxFontSizeMultiplier={2}>
          {retryLabel}
        </Text>
      </Pressable>
      </View>
    </ScrollView>
  );
}

function makeStyles(theme: (typeof Colors)[keyof typeof Colors]) {
  return {
    container: {
      flex: 1,
      backgroundColor: theme.background,
    },
    content: {
      flexGrow: 1,
      justifyContent: 'center' as const,
      alignItems: 'center' as const,
      paddingHorizontal: Spacing.three,
      paddingVertical: Spacing.six,
    },
    panel: { width: '100%' as const, maxWidth: 440, alignItems: 'stretch' as const },
    title: {
      fontSize: 24,
      lineHeight: 30,
      fontWeight: '700' as const,
      color: theme.text,
      marginBottom: Spacing.two,
    },
    message: {
      fontSize: 16,
      lineHeight: 24,
      color: theme.textSecondary,
      marginBottom: Spacing.three,
    },
    steps: {
      marginBottom: Spacing.three,
      gap: Spacing.one,
    },
    step: {
      fontSize: 14,
      lineHeight: 22,
      fontWeight: '600' as const,
      color: theme.textSecondary,
    },
    detail: {
      fontSize: 13,
      lineHeight: 18,
      color: theme.dangerText,
      marginBottom: Spacing.four,
    },
    retry: {
      minHeight: Math.max(48, MIN_TOUCH_TARGET),
      justifyContent: 'center' as const,
      paddingVertical: Spacing.twoHalf,
      paddingHorizontal: Spacing.five,
      borderRadius: Radii.pill,
      backgroundColor: theme.accent,
    },
    retryPressed: { opacity: 0.7 },
    retryText: { fontSize: 16, lineHeight: 24, textAlign: 'center' as const, fontWeight: '600' as const, color: theme.accentOn },
  };
}
