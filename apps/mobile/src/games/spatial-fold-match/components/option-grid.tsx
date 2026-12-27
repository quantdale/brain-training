import { AppIcon } from '@/components/ui/app-icon';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import type { ReadonlyGrid } from '../generator';
import { describeGrid, GridView } from './grid-view';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

export interface OptionGridProps {
  index: number;
  grid: ReadonlyGrid;
  selected: boolean;
  correct: boolean;
  disabled?: boolean;
  onPressOption?: (index: number) => void;
}

export const OptionGrid = memo(function OptionGrid({
  index,
  grid,
  selected,
  correct,
  disabled = false,
  onPressOption,
}: OptionGridProps) {
  const theme = useTheme();

  const isWrongPick = selected && !correct;
  const verdictIcon = correct ? 'check' : isWrongPick ? 'close' : null;
  const backgroundColor = correct
    ? theme.successSoft
    : isWrongPick
      ? theme.dangerSoft
      : undefined;
  const borderColor = correct
    ? theme.success
    : isWrongPick
      ? theme.danger
      : theme.border;
  const verdictLabel = correct
    ? `Option ${index + 1}, correct`
    : isWrongPick
      ? `Option ${index + 1}, wrong pick`
      : `Option ${index + 1}`;
  const accessibilityLabel = `${verdictLabel}. ${describeGrid(grid)}`;

  return (
    <Pressable
      testID={testId(GAME_ID, 'option', String(index))}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPressOption ? () => onPressOption(index) : undefined}
      style={({ pressed }) => [
        styles.container,
        {
          backgroundColor,
          borderColor,
          borderWidth: verdictIcon !== null ? 3 : 2,
          opacity: pressed || disabled ? 0.8 : 1,
        },
      ]}>
      <View importantForAccessibility="no-hide-descendants">
        <GridView
          grid={grid}
          testID={testId(GAME_ID, 'option-grid', String(index))}
        />
      </View>
      {verdictIcon !== null ? (
        <View
          testID={testId(GAME_ID, 'option-verdict', String(index))}
          style={[
            styles.verdict,
            { backgroundColor: correct ? theme.success : theme.danger },
          ]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={verdictIcon} color={correct ? theme.successOn : theme.dangerOn} size={16} />
        </View>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: {
    borderRadius: Radii.medium,
    padding: Spacing.one,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
  },
  verdict: {
    position: 'absolute',
    top: Spacing.one,
    right: Spacing.one,
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
