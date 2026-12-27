import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { AppIcon, Card } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/theme/tokens';
import type { WorkoutSelectionReason } from '@/workout/personalize';
import type { WorkoutTemplate } from '@/workout/templates';

export function summarizeSelectionReasons(
  reasons: readonly WorkoutSelectionReason[],
): string[] {
  const lines: string[] = [];
  const countBy = (kind: WorkoutSelectionReason['kind']): number =>
    reasons.filter((reason) => reason.kind === kind).length;

  const weak = countBy('weak-domain');
  if (weak > 0) {
    lines.push(
      `${weak} ${weak === 1 ? 'game targets' : 'games target'} your weaker domains first.`,
    );
  }
  const stale = countBy('stale-domain');
  if (stale > 0) {
    lines.push(
      `${stale} ${stale === 1 ? 'game revisits' : 'games revisit'} skills you haven't trained lately.`,
    );
  }
  if (countBy('recency-avoided') > 0) {
    lines.push('Recently played games move later in the order.');
  }
  return lines;
}

export function WorkoutFocusExplanation({
  template,
  reasons,
  testID = 'workout-focus-explanation',
}: {
  template: WorkoutTemplate;
  reasons: readonly WorkoutSelectionReason[] | null;
  testID?: string;
}) {
  const theme = useTheme();
  const summaryLines = reasons ? summarizeSelectionReasons(reasons) : [];
  const focusLabel = template.focus ? `${template.focus} focus` : template.name;

  return (
    <Card variant="outlined" padding="sm" style={styles.card} testID={testID}>
      <View style={styles.titleRow}>
        <AppIcon name="sparkles" size={14} color={theme.accent} />
        <ThemedText type="label" themeColor="accentText">
          Why {focusLabel}?
        </ThemedText>
      </View>
      <ThemedText type="bodySmall" themeColor="textSecondary">
        {template.description}
      </ThemedText>
      {summaryLines.length > 0 ? (
        <View testID={`${testID}-reasons`}>
          {summaryLines.map((line) => (
            <ThemedText
              key={line}
              type="caption"
              themeColor="textSecondary"
              style={styles.reasonLine}>
              · {line}
            </ThemedText>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.oneHalf,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  reasonLine: {
    marginTop: Spacing.half,
  },
});
