import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';

import { GameButton } from './button';

export interface NumberPadProps {
  numbers: readonly number[];
  usedIndices: readonly number[];
  disabled: boolean;
  onNumberPress: (index: number) => void;
}

export const NumberPad = memo(function NumberPad({
  numbers,
  usedIndices,
  disabled,
  onNumberPress,
}: NumberPadProps) {
  return (
    <View style={styles.container} testID={testId(GAME_ID, 'number-pad')}>
      <View style={styles.row}>
        {numbers.map((num, index) => (
          <NumberKey
            key={`${index}-${num}`}
            index={index}
            num={num}
            isUsed={usedIndices.includes(index)}
            disabled={disabled}
            onNumberPress={onNumberPress}
          />
        ))}
      </View>
    </View>
  );
});

export interface NumberKeyProps {
  index: number;
  num: number;
  isUsed: boolean;
  disabled: boolean;
  onNumberPress: (index: number) => void;
}

export const NumberKey = memo(function NumberKey({
  index,
  num,
  isUsed,
  disabled,
  onNumberPress,
}: NumberKeyProps) {
  return (
    <GameButton
      testID={testId(GAME_ID, 'number', String(index))}
      label={String(num)}
      variant="secondary"
      disabled={disabled || isUsed}
      onPress={() => onNumberPress?.(index)}
    />
  );
});

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    justifyContent: 'center',
  },
});
