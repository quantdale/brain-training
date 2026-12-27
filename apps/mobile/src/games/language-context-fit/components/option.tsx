import { memo } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';

export type OptionVisualState = 'idle' | 'correct' | 'wrong' | 'muted';

export interface OptionProps {
  index: number;
  label: string;
  visual: OptionVisualState;
  disabled?: boolean;
  onPressOption?: (index: number) => void;
}

export const Option = memo(function Option({
  index,
  label,
  visual,
  disabled = false,
  onPressOption,
}: OptionProps) {
  const theme = useTheme();

  const isVerdict = visual === 'correct' || visual === 'wrong';
  const backgroundColor =
    visual === 'correct' ? theme.success : visual === 'wrong' ? theme.danger : theme.surface;
  const foregroundColor =
    visual === 'correct' ? theme.successOn : visual === 'wrong' ? theme.dangerOn : theme.text;
  const borderColor = theme.border;

  const accessibilityLabel =
    visual === 'correct'
      ? `Correct: ${label}`
      : visual === 'wrong'
        ? `Wrong pick: ${label}`
        : visual === 'muted'
          ? `${label}, locked`
          : label;

  return (
    <Pressable
      testID={testId(GAME_ID, 'option', String(index))}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={
        visual === 'idle' && !disabled ? `Pick ${label} to fill the blank` : undefined
      }
      accessibilityState={{ disabled, selected: isVerdict }}
      disabled={disabled}
      onPress={onPressOption ? () => onPressOption(index) : undefined}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor,
          borderColor,
          opacity: pressed ? 0.6 : visual === 'muted' ? 0.5 : 1,
        },
      ]}>
      {isVerdict ? (
        <AppIcon
          name={visual === 'correct' ? 'check' : 'close'}
          size={20}
          color={foregroundColor}
          testID={testId(GAME_ID, 'status-icon', visual === 'correct' ? 'check' : 'close')}
        />
      ) : null}
      <ThemedText type="bodyLarge" style={{ color: foregroundColor, textAlign: 'center' }}>
        {label}
      </ThemedText>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  option: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    minHeight: 56,
  },
});
