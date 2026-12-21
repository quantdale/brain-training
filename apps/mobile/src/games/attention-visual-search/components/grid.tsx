/**
 * TileGrid — responsive square grid hosting conjunction `Tile`s.
 *
 * The grid is always square (`gridSize` tiles, side = sqrt(gridSize)); cell
 * padding keeps the aspect-ratio tiles flush without overflowing the row.
 */
import { memo, useState } from 'react';
import {
  StyleSheet,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { Spacing } from '@/constants/theme';

import { renderAnomalySpecFor, type DeviationSpec } from '../anomaly';
import type { ConjunctionItem } from './conjunction-glyph';
import { Tile } from './tile';
import type { TileVisualState } from './tile';

export interface TileGridProps {
  gridSize: number;
  /** Conjunction stimulus per grid cell (length === gridSize). */
  items?: readonly ConjunctionItem[];
  /** Structural anomaly deviation for anomaly rounds; when set, overrides `items`. */
  anomalyDeviation?: DeviationSpec | null;
  /** Target (odd) tile index used when `anomalyDeviation` is active. */
  targetIndex?: number;
  /** Semantic testID of the grid container. */
  testID: string;
  visualFor: (index: number) => TileVisualState;
  disabled?: boolean;
  /** Stable tap handler; passed through so memoized tiles skip re-renders. */
  onPressTile: (index: number, event?: GestureResponderEvent) => void;
}

/**
 * Compute responsive glyph size (~58% of each square tile) so 2×2 through 5×5
 * conjunction grids look balanced instead of rendering tiny 32dp glyphs inside
 * 155dp tiles.
 */
export function computeConjunctionGlyphSize(
  gridWidth: number,
  side: number,
): number {
  const safeSide = Math.max(1, side);
  const tileWidth = Math.max(
    MIN_TOUCH_TARGET,
    Math.floor(gridWidth / safeSide) - Spacing.one * 2,
  );
  return Math.max(28, Math.min(96, Math.round(tileWidth * 0.58)));
}

export const TileGrid = memo(function TileGrid({
  gridSize,
  items,
  anomalyDeviation = null,
  targetIndex = -1,
  testID,
  visualFor,
  disabled = false,
  onPressTile,
}: TileGridProps) {
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const side = Math.round(Math.sqrt(gridSize));
  const estimatedGridWidth = Math.max(240, Math.min(windowWidth - 32, 560) - 34);
  const glyphSize = computeConjunctionGlyphSize(
    measuredWidth ?? estimatedGridWidth,
    side,
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== measuredWidth) {
      setMeasuredWidth(nextWidth);
    }
  };

  return (
    <View
      style={styles.grid}
      onLayout={handleLayout}
      testID={testID}
      accessibilityLabel="Visual search board">
      {Array.from({ length: gridSize }, (_, index) => (
        <View key={index} style={[styles.cell, { width: `${100 / side}%` }]}>
          <Tile
            index={index}
            item={items?.[index]}
            anomalySpec={
              anomalyDeviation !== null
                ? renderAnomalySpecFor(anomalyDeviation, index === targetIndex)
                : undefined
            }
            visual={visualFor(index)}
            disabled={disabled}
            glyphSize={glyphSize}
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
