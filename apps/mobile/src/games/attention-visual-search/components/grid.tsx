/**
 * TileGrid — responsive square grid hosting conjunction `Tile`s.
 *
 * The grid is always square (`gridSize` tiles, side = sqrt(gridSize)); cell
 * padding keeps the aspect-ratio tiles flush without overflowing the row.
 */
import { memo } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { Spacing } from '@/constants/theme';

import type { ConjunctionItem } from './conjunction-glyph';
import { Tile } from './tile';
import type { TileVisualState } from './tile';

export interface TileGridProps {
  gridSize: number;
  /** Conjunction stimulus per grid cell (length === gridSize). */
  items?: readonly ConjunctionItem[];
  /** Semantic testID of the grid container. */
  testID: string;
  visualFor: (index: number) => TileVisualState;
  disabled?: boolean;
  /** Stable tap handler; passed through so memoized tiles skip re-renders. */
  onPressTile: (index: number, event?: GestureResponderEvent) => void;
}

export const TileGrid = memo(function TileGrid({
  gridSize,
  items,
  testID,
  visualFor,
  disabled = false,
  onPressTile,
}: TileGridProps) {
  const side = Math.round(Math.sqrt(gridSize));
  return (
    <View style={styles.grid} testID={testID} accessibilityLabel="Visual search board">
      {Array.from({ length: gridSize }, (_, index) => (
        <View key={index} style={[styles.cell, { width: `${100 / side}%` }]}>
          <Tile
            index={index}
            item={items?.[index]}
            visual={visualFor(index)}
            disabled={disabled}
            onPressTile={onPressTile}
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
