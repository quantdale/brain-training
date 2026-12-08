/**
 * TileGrid — responsive square grid hosting `Tile`s with an optional
 * constellation glow trail connecting consecutive revealed nodes.
 *
 * The grid is always square (`gridSize` tiles, side = sqrt(gridSize)); cell
 * padding keeps the aspect-ratio tiles flush without overflowing the row.
 */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { Tile } from './tile';
import type { TileVisualState } from './tile';

export interface TileGridProps {
  gridSize: number;
  /** Semantic testID of the grid container. */
  testID: string;
  visualFor: (index: number) => TileVisualState;
  /** Optional ordered tile indices to connect with a constellation glow trail. */
  trail?: readonly number[];
  disabled?: boolean;
  onPressTile: (index: number, event: GestureResponderEvent) => void;
}

/** Normalized center (0..100) of `tileIndex` on a `side × side` grid. */
function tileCenter(tileIndex: number, side: number): { x: number; y: number } {
  const row = Math.floor(tileIndex / side);
  const col = tileIndex % side;
  return {
    x: ((col + 0.5) / side) * 100,
    y: ((row + 0.5) / side) * 100,
  };
}

export const TileGrid = memo(function TileGrid({
  gridSize,
  testID,
  visualFor,
  trail,
  disabled = false,
  onPressTile,
}: TileGridProps) {
  const theme = useTheme();
  const side = Math.round(Math.sqrt(gridSize));
  const hasTrail = trail !== undefined && trail.length >= 2;

  return (
    <View style={styles.wrapper}>
      <View style={styles.grid} testID={testID} accessibilityLabel="Memory board">
        {Array.from({ length: gridSize }, (_, index) => (
          <View key={index} style={[styles.cell, { width: `${100 / side}%` }]}>
            <Tile index={index} visual={visualFor(index)} disabled={disabled} onPressTile={onPressTile} />
          </View>
        ))}
      </View>
      {hasTrail ? (
        <Svg
          testID={`${testID}.constellation-trail`}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants">
          {trail.slice(0, -1).map((fromTile, i) => {
            const toTile = trail[i + 1];
            const from = tileCenter(fromTile, side);
            const to = tileCenter(toTile, side);
            const isNewest = i === trail.length - 2;
            return (
              <Line
                key={`${fromTile}-${toTile}-${i}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={theme.memory}
                strokeWidth={isNewest ? 2.4 : 1.6}
                strokeOpacity={isNewest ? 0.65 : 0.35}
                strokeLinecap="round"
              />
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
    alignSelf: 'stretch',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'stretch',
  },
  cell: {
    padding: Spacing.one,
  },
});
