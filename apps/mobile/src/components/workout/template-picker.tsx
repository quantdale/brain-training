import { StyleSheet, View } from 'react-native';

import { Chip } from '@/components/ui';
import { Spacing } from '@/theme/tokens';
import type { WorkoutLength } from '@/workout/metadata';
import {
  WORKOUT_LENGTHS,
  type WorkoutLengthSpec,
  type WorkoutTemplate,
} from '@/workout/templates';
import type { WorkoutStatus } from '@/db';

export interface TemplateResumeInfo {
  completedGames: number;
  totalGames: number;
  status: WorkoutStatus;
}

export function WorkoutLengthChips({
  selected,
  onSelect,
  lengths = WORKOUT_LENGTHS,
  testIDPrefix = 'workout-length',
}: {
  selected: WorkoutLength;
  onSelect: (length: WorkoutLength) => void;
  lengths?: readonly WorkoutLengthSpec[];
  testIDPrefix?: string;
}) {
  return (
    <View style={styles.row} testID={`${testIDPrefix}-row`}>
      {lengths.map((spec) => {
        const active = spec.id === selected;
        return (
          <Chip
            key={spec.id}
            testID={`${testIDPrefix}-${spec.id}`}
            label={spec.label}
            count={spec.gameCount}
            selected={active}
            accessibilityLabel={`${spec.label} workout, ${spec.gameCount} games`}
            onPress={() => onSelect(spec.id)}
          />
        );
      })}
    </View>
  );
}

export function WorkoutTemplateChips({
  templates,
  selectedId,
  startedIds,
  resumeById,
  onSelect,
  testIDPrefix = 'workout-template',
}: {
  templates: readonly WorkoutTemplate[];
  selectedId: string | null;
  startedIds?: ReadonlySet<string>;
  resumeById?: ReadonlyMap<string, TemplateResumeInfo>;
  onSelect: (templateId: string) => void;
  testIDPrefix?: string;
}) {
  return (
    <View style={styles.row} testID={`${testIDPrefix}-row`}>
      {templates.map((template) => {
        const active = template.id === selectedId;
        const resume = resumeById?.get(template.id);
        const started = startedIds?.has(template.id) ?? false;
        const label = started
          ? resumeMarkerLabel(template.name, started, resume)
          : template.name;
        return (
          <Chip
            key={template.id}
            testID={`${testIDPrefix}-${template.id}`}
            label={label}
            selected={active}
            accessibilityLabel={label}
            onPress={() => onSelect(template.id)}
          />
        );
      })}
    </View>
  );
}

function resumeMarkerLabel(
  name: string,
  started: boolean,
  resume: TemplateResumeInfo | undefined,
): string {
  if (!started) {
    return name;
  }
  if (resume?.status === 'completed') {
    return `${name} · Completed`;
  }
  if (
    resume &&
    resume.completedGames > 0 &&
    resume.totalGames > resume.completedGames
  ) {
    return `${name} · ${resume.completedGames} of ${resume.totalGames} done`;
  }
  return `${name} · Started`;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
