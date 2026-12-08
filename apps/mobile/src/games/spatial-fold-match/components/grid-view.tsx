/**
 * GridView — responsive boolean grid renderer with optional SVG dashed crease
 * overlay and smooth fold reveal animation on verdict.
 *
 * Renders a `boolean[][]` (rows × cols) as fixed-size square cells. Filled
 * cells use the domain hue; empty cells use the surface color. When `crease`
 * is provided (source sheet), an SVG dashed crease line marks the exact fold
 * axis so players can mentally fold the sheet directly without memorizing it.
 *
 * Accessibility: each cell is labeled only by its position and whether it is
 * "filled"/"empty". The label NEVER discloses correctness (it never says
 * "correct"), so a11y users cannot cheat the puzzle.
 *
 * Reduced motion: the verdict fold reveal animation is guarded behind
 * `usePrefersReducedMotion()` so reduced-motion users get a static board.
 */
import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { testId } from '@/sdk';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { usePrefersReducedMotion } from '@/components/game-ui';

import { GAME_ID } from '../types';
import type { FoldType } from '../types';
import type { ReadonlyGrid } from '../generator';

/** Describe the displayed cells, never the keyed fold or correct option. */
export function describeGrid(grid: ReadonlyGrid): string {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const filled = grid.flatMap((row, r) => row.flatMap((cell, c) => (cell ? [`row ${r + 1} column ${c + 1}`] : [])));
  return `${rows} rows by ${cols} columns. Rows run top to bottom; columns run left to right. ${filled.length > 0 ? `Filled cells: ${filled.join('; ')}. All other cells empty.` : 'All cells empty.'}`;
}

export interface GridViewProps {
  /** The grid to render (rows × cols boolean matrix). */
  grid: ReadonlyGrid;
  /** Semantic testID of the grid container. */
  testID: string;
  /** Optional accessibility label for the whole grid. */
  accessibilityLabel?: string;
  /** Square cell edge length in px (min ~40). */
  cellSize?: number;
  /** Optional fold axis to overlay as a crisp dashed SVG crease line. */
  crease?: FoldType | null;
  /** When true (on verdict), plays a smooth fold-axis reveal animation (respecting reduced motion). */
  animateFold?: boolean;
}

const FOLD_ANIM_MS = 420;

export const GridView = memo(function GridView({
  grid,
  testID,
  accessibilityLabel = 'Grid',
  cellSize = 44,
  crease = null,
  animateFold = false,
}: GridViewProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const foldAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!animateFold || crease === null || reducedMotion) {
      foldAnim.setValue(0);
      return;
    }
    foldAnim.setValue(0);
    const anim = Animated.sequence([
      Animated.timing(foldAnim, {
        toValue: 1,
        duration: FOLD_ANIM_MS,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(foldAnim, {
        toValue: 0,
        duration: FOLD_ANIM_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [animateFold, crease, reducedMotion, foldAnim]);

  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const gap = Spacing.one;
  const totalWidth = cols * cellSize + Math.max(0, cols - 1) * gap;
  const totalHeight = rows * cellSize + Math.max(0, rows - 1) * gap;
  const radius = Math.min(8, Math.round(cellSize * 0.18));

  // Crease position mirrors `foldGridV` (`Math.floor(cols / 2)`) and `foldGridH`
  // (`Math.floor(rows / 2)`): for even dimensions the line falls cleanly in the
  // gap between halves; for odd dimensions it bisects the middle column/row.
  const showV = crease === 'foldV' || crease === 'foldVH';
  const showH = crease === 'foldH' || crease === 'foldVH';
  const vX =
    cols % 2 === 0
      ? (cols / 2) * cellSize + (cols / 2 - 0.5) * gap
      : Math.floor(cols / 2) * (cellSize + gap) + cellSize / 2;
  const hY =
    rows % 2 === 0
      ? (rows / 2) * cellSize + (rows / 2 - 0.5) * gap
      : Math.floor(rows / 2) * (cellSize + gap) + cellSize / 2;

  const foldTransform =
    animateFold && crease !== null && !reducedMotion
      ? crease === 'foldV'
        ? [{ perspective: 600 }, { rotateY: foldAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '28deg'] }) }]
        : crease === 'foldH'
          ? [{ perspective: 600 }, { rotateX: foldAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-28deg'] }) }]
          : [{ scale: foldAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.9] }) }]
      : undefined;

  return (
    <Animated.View
      style={[
        styles.gridWrap,
        foldTransform ? { transform: foldTransform } : null,
      ]}
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${accessibilityLabel}. ${describeGrid(grid)}`}>
      <View style={styles.grid}>
        {grid.map((row, r) => (
          <View key={r} style={styles.row}>
            {row.map((filled, c) => (
              <View
                key={c}
                testID={testId(GAME_ID, 'cell', `${r}-${c}`)}
                accessibilityLabel={`Row ${r + 1} column ${c + 1} ${filled ? 'filled' : 'empty'}`}
                importantForAccessibility="no"
                style={[
                  styles.cell,
                  {
                    width: cellSize,
                    height: cellSize,
                    borderRadius: radius,
                    backgroundColor: filled ? theme.spatial : theme.surface,
                    borderColor: theme.border,
                  },
                ]}
              />
            ))}
          </View>
        ))}
      </View>
      {(showV || showH) && totalWidth > 0 && totalHeight > 0 ? (
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          testID={testId(GAME_ID, 'crease-line')}
          style={[styles.creaseOverlay, { width: totalWidth, height: totalHeight }]}>
          <Svg width={totalWidth} height={totalHeight} viewBox={`0 0 ${totalWidth} ${totalHeight}`}>
            {showV ? (
              <Line
                x1={vX}
                y1={0}
                x2={vX}
                y2={totalHeight}
                stroke={theme.accent}
                strokeWidth={3}
                strokeDasharray="6 4"
                strokeLinecap="round"
              />
            ) : null}
            {showH ? (
              <Line
                x1={0}
                y1={hY}
                x2={totalWidth}
                y2={hY}
                stroke={theme.accent}
                strokeWidth={3}
                strokeDasharray="6 4"
                strokeLinecap="round"
              />
            ) : null}
          </Svg>
        </View>
      ) : null}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  gridWrap: {
    alignSelf: 'center',
    position: 'relative',
  },
  grid: {
    alignSelf: 'center',
    gap: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.one,
  },
  cell: {
    borderWidth: 1.5,
  },
  creaseOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
