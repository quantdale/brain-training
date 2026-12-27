import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui/card';
import { Radii, Spacing } from '@/theme/tokens';
import type { ThemeColor } from '@/theme/tokens';
import { useTheme } from '@/hooks/use-theme';

export type FeedbackCardTone = 'success' | 'danger' | 'warning' | 'accent' | 'streak' | 'neutral';

export interface FeedbackCardProps {
  tone?: FeedbackCardTone;
  emoji?: string;
  title: string;
  detail?: string;
  testID?: string;
  children?: React.ReactNode;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
}

const TONE_BACKGROUND: Record<FeedbackCardTone, ThemeColor> = {
  success: 'successSoft',
  danger: 'dangerSoft',
  warning: 'warningSoft',
  accent: 'accentSoft',
  streak: 'streakSoft',
  neutral: 'surface',
};

const TONE_FOREGROUND: Record<FeedbackCardTone, ThemeColor> = {
  success: 'success',
  danger: 'danger',
  warning: 'warning',
  accent: 'accent',
  streak: 'streak',
  neutral: 'textSecondary',
};

export function FeedbackCard({
  tone = 'accent',
  emoji,
  title,
  detail,
  testID,
  children,
  accessibilityLiveRegion = 'polite',
}: FeedbackCardProps) {
  const theme = useTheme();
  const foreground = theme[TONE_FOREGROUND[tone]];

  return (
    <Card tone={TONE_BACKGROUND[tone]} testID={testID} accessibilityLiveRegion={accessibilityLiveRegion}>
      <View style={styles.header}>
        {emoji !== undefined ? (
          <View
            testID={testID ? `${testID}-emoji` : undefined}
            style={[styles.emojiCircle, { backgroundColor: theme.surface }]}>
            <ThemedText type="subtitle" allowFontScaling={false}>
              {emoji}
            </ThemedText>
          </View>
        ) : null}
        <View style={styles.textColumn}>
          <ThemedText type="headline" style={{ color: foreground }}>
            {title}
          </ThemedText>
          {detail !== undefined ? (
            <ThemedText type="bodySmall" themeColor="textSecondary">
              {detail}
            </ThemedText>
          ) : null}
        </View>
      </View>
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
  },
  emojiCircle: {
    width: 44,
    height: 44,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textColumn: {
    flex: 1,
    gap: Spacing.half,
  },
});
