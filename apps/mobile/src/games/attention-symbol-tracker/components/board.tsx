import { memo } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { Spacing } from '@/constants/theme';

import { EMPTY } from '../generator';
import { Cell } from './cell';
import type { CellVisualState } from './cell';

export interface BoardProps {
  gridSize: number;
  board: readonly number[];
  testID: string;
  visualFor: (index: number) => CellVisualState;
  disabled?: boolean;
  onPressCell: (index: number, event?: GestureResponderEvent) => void;
}

export const Board = memo(function Board({
  gridSize,
  board,
  testID,
  visualFor,
  disabled = false,
  onPressCell,
}: BoardProps) {
  const side = Math.round(Math.sqrt(gridSize));
  return (
    <View
      style={styles.grid}
      testID={testID}
      role="group"
      accessibilityLabel="Symbol Tracker board"
    >
      {Array.from({ length: gridSize }, (_, index) => (
        <View key={index} style={[styles.cell, { width: `${100 / side}%` }]}>
          <Cell
            index={index}
            symbolId={board[index] ?? EMPTY}
            visual={visualFor(index)}
            disabled={disabled}
            onPressCell={onPressCell}
          />
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'stretch',
  },
  cell: {
    padding: Spacing.one,
  },
});
