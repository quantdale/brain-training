import { AppIcon } from '@/components/ui/app-icon';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { GameButton } from '@/components/game-ui';

import { GAME_ID } from '../types';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

export type SymbolOptionVisual = 'idle' | 'correct' | 'wrong' | 'dim';

export interface SymbolOptionsProps {
  readonly options: readonly number[];
  readonly onSelect: (value: number) => void;
  readonly renderSymbol: (value: number) => string;
  readonly disabled?: boolean;
  readonly visualFor?: (value: number) => SymbolOptionVisual;
}

const VerdictChip = memo(function VerdictChip({
  label,
  visual,
  testID,
}: {
  label: string;
  visual: 'correct' | 'wrong';
  testID: string;
}) {
  const theme = useTheme();
  const backgroundColor = visual === 'correct' ? theme.success : theme.danger;
  const foregroundColor = visual === 'correct' ? theme.successOn : theme.dangerOn;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={visual === 'correct' ? `Correct: ${label}` : `Wrong pick: ${label}`}
      accessibilityState={{ disabled: true, selected: true }}
      disabled
      style={[styles.chip, { backgroundColor, borderColor: theme.border }]}>
      <AppIcon name={visual === 'correct' ? 'check' : 'close'} color={foregroundColor} size={20} />
      <ThemedText type="bodyLarge" style={{ color: foregroundColor }}>
        {label}
      </ThemedText>
    </Pressable>
  );
});

export function SymbolOptions({ options, onSelect, renderSymbol, disabled, visualFor }: SymbolOptionsProps) {
  return (
    <View style={styles.row} testID={testId(GAME_ID, 'symbol-options')}>
      {options.map((value) => {
        const visual = visualFor?.(value) ?? 'idle';
        if (visual === 'correct' || visual === 'wrong') {
          return (
            <VerdictChip
              key={value}
              label={renderSymbol(value)}
              visual={visual}
              testID={testId(GAME_ID, 'symbol-option', String(value))}
            />
          );
        }
        return (
          <GameButton
            key={value}
            testID={testId(GAME_ID, 'symbol-option', String(value))}
            label={renderSymbol(value)}
            onPress={() => onSelect(value)}
            disabled={disabled || visual === 'dim'}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
  },
});
