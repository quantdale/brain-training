import { StyleSheet, View } from 'react-native';

import { formatRelativeDay } from '@/components/shell/format';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { useTheme } from '@/hooks/use-theme';
import { Spacing, type ThemeColor } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { parseInstanceKey } from '@/workout/metadata';
import type { WorkoutCompletionSummary } from '@/workout/summary';
import { getWorkoutTemplate, WORKOUT_LENGTHS } from '@/workout/templates';
import { localDayStartMs } from './format';

export function WorkoutHistoryRow({
  summary,
  nowMs,
  testID,
}: {
  summary: WorkoutCompletionSummary;
  nowMs: number;
  testID?: string;
}) {
  const theme = useTheme();
  const parsed = parseInstanceKey(summary.key);
  const baseName =
    (parsed.templateId ? getWorkoutTemplate(parsed.templateId)?.name : null) ??
    "Today's Workout";
  const lengthLabel = parsed.templateId
    ? (WORKOUT_LENGTHS.find((spec) => spec.id === parsed.length)?.label ?? null)
    : null;
  const name = lengthLabel ? `${baseName} · ${lengthLabel}` : baseName;
  const dayLabel = formatRelativeDay(
    summary.finishedAt ?? localDayStartMs(summary.date),
    nowMs,
  );
  const progressLabel =
    summary.status === 'completed'
      ? `${summary.completedGames}/${summary.totalGames} games`
      : `${summary.completedGames}/${summary.totalGames} games · In progress`;
  const done = summary.status === 'completed';
  const markSoft: ThemeColor = done ? 'successSoft' : 'warningSoft';
  const markText = done ? 'successSoftText' : 'warningSoftText';

  return (
    <View
      style={styles.row}
      testID={testID}
      accessibilityLabel={`${name}, ${dayLabel}, ${progressLabel}, plus ${summary.totalXp} XP`}>
      <View
        style={[styles.mark, { backgroundColor: theme[markSoft] }]}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden>
        <AppIcon name={done ? 'check' : 'play'} size={18} color={theme[markText]} />
      </View>
      <View style={styles.text}>
        <ThemedText
          type="body"
          numberOfLines={1}
          testID={testID ? `${testID}-name` : undefined}>
          {name}
        </ThemedText>
        <ThemedText
          type="caption"
          themeColor="textSecondary"
          testID={testID ? `${testID}-detail` : undefined}>
          {dayLabel} · {progressLabel}
        </ThemedText>
      </View>
      <ThemedText
        type="label"
        themeColor="xpText"
        testID={testID ? `${testID}-xp` : undefined}>
        +{summary.totalXp} XP
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.twoHalf,
    minHeight: MIN_TOUCH_TARGET,
  },
  mark: {
    width: 32,
    height: 32,
    borderRadius: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: Spacing.half,
  },
});
