import { AppIcon } from '@/components/ui/app-icon';
import { memo } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

export type OptionVisualState = 'idle' | 'correct' | 'wrong' | 'dim';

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
      ? `Correct: option ${index + 1}, ${label}`
      : visual === 'wrong'
        ? `Wrong pick: option ${index + 1}, ${label}`
        : visual === 'dim'
          ? `Option ${index + 1}: ${label}, locked`
          : `Option ${index + 1}: ${label}`;

  return (
    <Pressable
      testID={testId(GAME_ID, 'option', String(index))}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={
        visual === 'idle' && !disabled ? `Pick ${label} as the next term` : undefined
      }
      accessibilityState={{ disabled, selected: isVerdict }}
      disabled={disabled}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      onPress={onPressOption ? () => onPressOption(index) : undefined}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor,
          borderColor,
          opacity: pressed ? 0.7 : visual === 'dim' ? 0.5 : 1,
        },
      ]}>
      {isVerdict ? (
        <AppIcon name={visual === 'correct' ? 'check' : 'close'} color={foregroundColor} size={20} />
      ) : null}
      <ThemedText type="bodyLarge" style={[styles.number, { color: foregroundColor }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
});

export interface OptionListProps {
  options: readonly number[];
  visualFor: (index: number) => OptionVisualState;
  disabled?: boolean;
  onPressOption: (index: number) => void;
}

export const OptionList = memo(function OptionList({
  options,
  visualFor,
  disabled = false,
  onPressOption,
}: OptionListProps) {
  return (
    <>
      {options.map((value, index) => (
        <Option
          key={index}
          index={index}
          label={String(value)}
          visual={visualFor(index)}
          disabled={disabled}
          onPressOption={onPressOption}
        />
      ))}
    </>
  );
});

const styles = StyleSheet.create({
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    minWidth: 120,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
  },
  number: {
    fontVariant: ['tabular-nums'],
  },
});
