/**
 * Live interactive SVG GridBoard for the Spatial Grid Navigator game.
 *
 * Replaces the old 4 tiny 96dp mini-boards with ONE direct tap-the-cell SVG
 * board:
 *  - Renders an N×N SVG grid with crisp tiles and obstacle cells (hatched blocks).
 *  - Speaks the start coordinates and facing direction in `accessibilityLabel` (PR-19).
 *  - Accepts direct taps on any non-obstacle cell to submit the final destination.
 *  - On reveal (`revealPath`), draws the executed SVG polyline and smoothly glides
 *    a marker along the executed path using React Native's `Animated` API
 *    (respecting `useReducedMotion()`).
 */
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Line, Polyline, Rect } from 'react-native-svg';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { AppIcon } from '@/components/ui/app-icon';
import { hitSlopToTouchTarget } from '@/platform';
import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID, cellsEqual } from '../types';
import type { Cell, Command, Dir } from '../types';

/** Unicode arrow glyphs per facing direction (4-way + 8-way diagonals). */
export const DIR_ARROW: Readonly<Record<Dir, string>> = {
  N: '↑',
  NE: '↗',
  E: '→',
  SE: '↘',
  S: '↓',
  SW: '↙',
  W: '←',
  NW: '↖',
};

/** Spoken direction names for screen readers (PR-19). */
export const DIR_NAME: Readonly<Record<Dir, string>> = {
  N: 'north',
  NE: 'northeast',
  E: 'east',
  SE: 'southeast',
  S: 'south',
  SW: 'southwest',
  W: 'west',
  NW: 'northwest',
};

/** Human-readable label for a command (supports multi-step moves and 45° diagonal turns). */
export function commandLabel(command: Command, directions: 4 | 8 = 4): string {
  const steps = command.steps ?? 1;
  switch (command.type) {
    case 'forward':
      return steps > 1 ? `Move forward ${steps}` : 'Move forward';
    case 'back':
      return steps > 1 ? `Move back ${steps}` : 'Move back';
    case 'left':
      return directions === 8 ? 'Turn left 45°' : 'Turn left';
    case 'right':
      return directions === 8 ? 'Turn right 45°' : 'Turn right';
  }
}

export interface GridMarker {
  /** Tile fill. Verdict markers use the `*Soft` family (see screen.tsx). */
  readonly cell: Cell;
  readonly color: string;
  /**
   * Tile border. Defaults to the decorative hairline; verdict markers pass
   * the verdict-family base so the boundary carries the verdict too.
   */
  readonly border?: string;
  /**
   * Centered ✓/✕ icon. Decorative for assistive tech; hidden from the
   * accessibility tree where rendered.
   */
  readonly icon?: 'check' | 'close';
  /** Glyph colour. */
  readonly iconColor?: string;
}

export interface GridBoardProps {
  readonly side: number;
  readonly start?: Cell | null;
  readonly startDir?: Dir;
  /** Obstacle cells rendered as hatched impassable blocks. */
  readonly obstacles?: readonly Cell[];
  /** Executed cell-by-cell path from start to finalCell (drawn on `revealPath`). */
  readonly path?: readonly Cell[];
  /** When true (on verdict), draws the executed path and glides the marker along it. */
  readonly revealPath?: boolean;
  readonly markers?: readonly GridMarker[];
  /** Direct tap-the-cell handler; omitted on read-only previews. */
  readonly onPressCell?: (cell: Cell) => void;
  /** Disables cell taps (e.g., after the round verdict is shown). */
  readonly disabled?: boolean;
  /** Optional board pixel size (default 264). */
  readonly size?: number;
  readonly testID: string;
  /**
   * Optional accessibility label override. When omitted and `start`/`startDir`
   * are provided, a spoken label including the start coordinates is generated
   * automatically (PR-19).
   */
  readonly accessibilityLabel?: string;
}

export const DEFAULT_BOARD_SIZE = 328;
const CELL_GAP = 4;
const GLIDE_STEP_MS = 180;

/**
 * Compute responsive board pixel size so 5×5, 6×6, and 7×7 grids stay >= 44dp
 * per cell whenever viewport width permits, clamped safely inside the screen.
 */
export function computeResponsiveBoardSize(side: number, windowWidth: number): number {
  const minForTouchTarget = side * MIN_TOUCH_TARGET + CELL_GAP * Math.max(0, side - 1);
  const desired = Math.max(DEFAULT_BOARD_SIZE, minForTouchTarget);
  const maxForViewport = Math.max(264, Math.min(windowWidth - 24, 380));
  return Math.min(desired, maxForViewport);
}

/** Build the PR-19 spoken accessibility label including start coordinates. */
export function buildBoardAccessibilityLabel(
  side: number,
  start?: Cell | null,
  startDir?: Dir,
  obstacleCount = 0,
): string {
  const parts = [`Game board, ${side} by ${side}.`];
  if (start && startDir) {
    parts.push(
      `Start at row ${start.row + 1}, column ${start.col + 1}, facing ${DIR_NAME[startDir]}.`,
    );
  }
  if (obstacleCount > 0) {
    parts.push(`${obstacleCount} obstacle ${obstacleCount === 1 ? 'cell' : 'cells'}.`);
  }
  return parts.join(' ');
}

/** One live interactive N×N SVG board with obstacles, direct cell tap, and path glide. */
export function GridBoard({
  side,
  start,
  startDir,
  obstacles = [],
  path = [],
  revealPath = false,
  markers = [],
  onPressCell,
  disabled = false,
  size,
  testID,
  accessibilityLabel,
}: GridBoardProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const { width: windowWidth } = useWindowDimensions();
  const boardSize = size ?? computeResponsiveBoardSize(side, windowWidth);

  const cellStride = (boardSize - CELL_GAP * (side - 1)) / side;
  const cellHitSlop = hitSlopToTouchTarget(cellStride);
  const tileRx = Math.min(8, Math.max(4, Math.round(cellStride * 0.16)));

  const cellLeft = (col: number) => col * (cellStride + CELL_GAP);
  const cellTop = (row: number) => row * (cellStride + CELL_GAP);
  const cellCenterX = (col: number) => cellLeft(col) + cellStride / 2;
  const cellCenterY = (row: number) => cellTop(row) + cellStride / 2;

  const [glideX] = useState(() => new Animated.Value(0));
  const [glideY] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!revealPath || path.length < 2) {
      if (start) {
        glideX.setValue(cellCenterX(start.col));
        glideY.setValue(cellCenterY(start.row));
      }
      return;
    }
    const last = path[path.length - 1];
    if (reducedMotion) {
      glideX.setValue(cellCenterX(last.col));
      glideY.setValue(cellCenterY(last.row));
      return;
    }
    const first = path[0];
    glideX.setValue(cellCenterX(first.col));
    glideY.setValue(cellCenterY(first.row));
    const steps = path.slice(1).map((step) =>
      Animated.parallel([
        Animated.timing(glideX, {
          toValue: cellCenterX(step.col),
          duration: GLIDE_STEP_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(glideY, {
          toValue: cellCenterY(step.row),
          duration: GLIDE_STEP_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    const anim = Animated.sequence(steps);
    anim.start();
    return () => {
      anim.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart reveal glide animation only when path, board geometry, or reducedMotion changes
  }, [revealPath, path, side, boardSize, reducedMotion]);

  const markerAt = (row: number, col: number): GridMarker | undefined =>
    markers.find((m) => m.cell.row === row && m.cell.col === col);
  const isObstacleAt = (row: number, col: number): boolean =>
    obstacles.some((o) => o.row === row && o.col === col);

  const resolvedLabel =
    accessibilityLabel ??
    buildBoardAccessibilityLabel(side, start, startDir, obstacles.length);

  const polylinePoints =
    revealPath && path.length >= 2
      ? path.map((c) => `${cellCenterX(c.col)},${cellCenterY(c.row)}`).join(' ')
      : '';

  const glideDotSize = Math.max(12, Math.min(18, cellStride * 0.34));

  return (
    <View
      style={[styles.boardWrap, { width: boardSize, height: boardSize }]}
      testID={testID}
      accessibilityLabel={resolvedLabel}>
      {/* Vector board layer: tiles, hatched obstacles, and revealed path */}
      <Svg
        width={boardSize}
        height={boardSize}
        viewBox={`0 0 ${boardSize} ${boardSize}`}
        style={styles.svgLayer}
        pointerEvents="none">
        {Array.from({ length: side * side }, (_, index) => {
          const row = Math.floor(index / side);
          const col = index % side;
          const x = cellLeft(col);
          const y = cellTop(row);
          const obstacle = isObstacleAt(row, col);
          const marker = markerAt(row, col);
          const hasVerdictBorder = marker !== undefined && marker.border !== undefined;
          const fill = obstacle
            ? theme.border
            : marker !== undefined
              ? marker.color
              : theme.surface;
          const stroke = obstacle
            ? theme.textSecondary
            : hasVerdictBorder
              ? marker!.border!
              : theme.border;
          const strokeWidth = hasVerdictBorder ? 3 : 1.5;

          return (
            <G key={index}>
              <Rect
                x={x}
                y={y}
                width={cellStride}
                height={cellStride}
                rx={tileRx}
                fill={fill}
                stroke={stroke}
                strokeWidth={strokeWidth}
              />
              {obstacle ? (
                <G opacity={0.55}>
                  <Line
                    x1={x + 5}
                    y1={y + 5}
                    x2={x + cellStride - 5}
                    y2={y + cellStride - 5}
                    stroke={theme.textSecondary}
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                  <Line
                    x1={x + cellStride - 5}
                    y1={y + 5}
                    x2={x + 5}
                    y2={y + cellStride - 5}
                    stroke={theme.textSecondary}
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                </G>
              ) : null}
            </G>
          );
        })}

        {/* Executed path polyline + step dots on reveal */}
        {polylinePoints.length > 0 ? (
          <G>
            <Polyline
              points={polylinePoints}
              fill="none"
              stroke={theme.spatial}
              strokeWidth={3}
              strokeDasharray="6 4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {path.map((step, i) => (
              <Circle
                key={i}
                cx={cellCenterX(step.col)}
                cy={cellCenterY(step.row)}
                r={i === path.length - 1 ? 5 : 3}
                fill={theme.spatial}
              />
            ))}
          </G>
        ) : null}
      </Svg>

      {/* Interactive cell overlay (direct tap targets + start/verdict icons) */}
      {Array.from({ length: side * side }, (_, index) => {
        const row = Math.floor(index / side);
        const col = index % side;
        const cell: Cell = { row, col };
        const isStart = start !== null && start !== undefined && cellsEqual(start, cell);
        const obstacle = isObstacleAt(row, col);
        const marker = markerAt(row, col);
        const isMarked = marker !== undefined;
        const interactive = onPressCell !== undefined && !disabled && !obstacle;

        const cellA11yLabel = obstacle
          ? `Row ${row + 1} column ${col + 1}, obstacle`
          : isStart && startDir
            ? `Row ${row + 1} column ${col + 1}, start facing ${DIR_NAME[startDir]}`
            : `Row ${row + 1} column ${col + 1}`;

        const content = (
          <>
            {isStart && startDir ? (
              <ThemedText
                type={side >= 6 ? 'bodyLarge' : 'headline'}
                style={{ color: theme.spatial }}
                testID={testId(GAME_ID, 'start-marker')}>
                {DIR_ARROW[startDir]}
              </ThemedText>
            ) : null}
            {!isStart && isMarked && marker!.icon ? (
              <View importantForAccessibility="no-hide-descendants">
                <AppIcon
                  name={marker!.icon}
                  color={marker!.iconColor ?? theme.text}
                  size={side >= 6 ? 16 : 20}
                />
              </View>
            ) : null}
          </>
        );

        const posStyle = {
          left: cellLeft(col),
          top: cellTop(row),
          width: cellStride,
          height: cellStride,
        };

        if (onPressCell !== undefined) {
          return (
            <Pressable
              key={index}
              testID={testId(GAME_ID, 'cell', `${row}-${col}`)}
              accessibilityRole="button"
              accessibilityLabel={cellA11yLabel}
              accessibilityState={{ disabled: !interactive }}
              disabled={!interactive}
              hitSlop={cellHitSlop}
              onPress={() => onPressCell(cell)}
              style={({ pressed }) => [
                styles.cellOverlay,
                posStyle,
                pressed && interactive
                  ? { backgroundColor: theme.spatial, opacity: 0.25, borderRadius: tileRx }
                  : null,
              ]}>
              {content}
            </Pressable>
          );
        }

        return (
          <View
            key={index}
            testID={testId(GAME_ID, 'cell', `${row}-${col}`)}
            style={[styles.cellOverlay, posStyle]}>
            {content}
          </View>
        );
      })}

      {/* Gliding marker along executed path on reveal */}
      {revealPath && path.length >= 2 ? (
        <Animated.View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          testID={testId(GAME_ID, 'path-marker')}
          style={[
            styles.glideDot,
            {
              width: glideDotSize,
              height: glideDotSize,
              borderRadius: glideDotSize / 2,
              backgroundColor: theme.spatial,
              borderColor: theme.surface,
              transform: [
                { translateX: Animated.subtract(glideX, glideDotSize / 2) },
                { translateY: Animated.subtract(glideY, glideDotSize / 2) },
              ],
            },
          ]}
        />
      ) : null}
    </View>
  );
}

export interface CommandListProps {
  readonly commands: readonly Command[];
  readonly directions?: 4 | 8;
  readonly testID: string;
}

/** Readable list of the command sequence. */
export function CommandList({ commands, directions = 4, testID }: CommandListProps) {
  return (
    <View style={styles.commandList} testID={testID}>
      {commands.map((command, i) => (
        <ThemedText
          key={i}
          type="bodyLarge"
          testID={testId(GAME_ID, 'command', String(i))}>
          {`${i + 1}. ${commandLabel(command, directions)}`}
        </ThemedText>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  boardWrap: {
    alignSelf: 'center',
    position: 'relative',
  },
  svgLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  cellOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.small,
  },
  glideDot: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderWidth: 2,
  },
  commandList: {
    gap: Spacing.one,
  },
});
