/**
 * TokenGrid — the Order Sweep board: every number token visible at once,
 * laid out in a fixed grid of `round.columns` columns.
 *
 * Pure presentation: it receives the round and how many of the ordered values
 * have been swept (`clearedCount` — always the smallest values), and reports
 * taps via `onTap(tokenId)`. It never owns timing or scoring.
 *
 * Accessibility: each token exposes its number as an `accessibilityLabel`
 * plus a cleared state, so the board is fully usable by screen reader without
 * relying on color alone. Cleared tokens are disabled but stay visible so the
 * player can see their sweep path.
 */
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

import { GAME_ID } from '../types';
import type { OrderSweepRound } from '../types';

export interface TokenGridProps {
  readonly round: OrderSweepRound;
  /** How many of the ascending values have been swept so far. */
  readonly clearedCount: number;
  readonly disabled: boolean;
  readonly onTap: (tokenId: number) => void;
  /** Semantic testID of the grid; tokens share it plus `.token.<value>`. */
  readonly testID: string;
}

/** Center of `cellId` inside a `(columns * 100) × (rows * 100)` SVG viewBox. */
function cellCenter(cellId: number, columns: number): { x: number; y: number } {
  const row = Math.floor(cellId / columns);
  const col = cellId % columns;
  return {
    x: (col + 0.5) * 100,
    y: (row + 0.5) * 100,
  };
}

export function TokenGrid({ round, clearedCount, disabled, onTap, testID }: TokenGridProps) {
  const theme = useTheme();
  const clearedValues = new Set(round.order.slice(0, clearedCount));
  // Deduplicate physical press-down (`onPressIn`) followed by finger-lift
  // (`onPress`) while preserving `onPress` fallback for accessibility/tests.
  const lastPressInTokenRef = useRef<number | null>(null);

  useEffect(() => {
    lastPressInTokenRef.current = null;
  }, [round]);

  // Ordered cell indices of cleared tokens for the SVG sweep trail.
  const valueToCellId = new Map<number, number>();
  for (const token of round.tokens) {
    valueToCellId.set(token.value, token.id);
  }
  const trailIds: number[] = [];
  for (let i = 0; i < clearedCount && i < round.order.length; i += 1) {
    const id = valueToCellId.get(round.order[i]);
    if (id !== undefined) trailIds.push(id);
  }

  const handlePressIn = (tokenId: number) => {
    lastPressInTokenRef.current = tokenId;
    onTap(tokenId);
  };

  const handlePress = (tokenId: number) => {
    if (lastPressInTokenRef.current === tokenId) {
      lastPressInTokenRef.current = null;
      return;
    }
    onTap(tokenId);
  };

  // Chunk the row-major tokens into visual rows of `columns` cells; missing
  // cells (when count % columns !== 0) render as empty spacers so every token
  // keeps the same width.
  const cells: ReactNode[] = [];
  for (let cell = 0; cell < round.rows * round.columns; cell += 1) {
    const token = round.tokens.find((candidate) => candidate.id === cell) ?? null;
    if (token === null) {
      cells.push(<View key={`hole-${cell}`} style={styles.cell} />);
      continue;
    }
    const cleared = clearedValues.has(token.value);
    cells.push(
      <Pressable
        key={token.id}
        testID={testId(GAME_ID, 'token', String(token.value))}
        accessibilityRole="button"
        accessibilityLabel={`Number ${token.value}${cleared ? ', cleared' : ''}`}
        accessibilityState={{ disabled: disabled || cleared }}
        accessibilityHint={cleared ? undefined : 'Sweep in ascending order'}
        disabled={disabled || cleared}
        onPressIn={() => handlePressIn(token.id)}
        onPress={() => handlePress(token.id)}
        style={({ pressed }) => [
          styles.cell,
          styles.token,
          {
            backgroundColor: cleared ? theme.speedSoft : theme.surface,
            borderColor: cleared ? theme.speedSoft : theme.border,
            opacity: disabled || cleared ? 0.55 : pressed ? 0.8 : 1,
          },
        ]}>
        <ThemedText type="subtitle" style={{ color: cleared ? theme.speedText : theme.text }}>
          {token.value}
        </ThemedText>
      </Pressable>,
    );
  }

  const gridRows: ReactNode[] = [];
  for (let row = 0; row < round.rows; row += 1) {
    gridRows.push(
      <View key={`row-${row}`} style={styles.row}>
        {cells.slice(row * round.columns, (row + 1) * round.columns)}
      </View>,
    );
  }

  return (
    <View style={styles.wrapper}>
      <View
        style={styles.grid}
        testID={testID}
        accessible={false}
        accessibilityLabel={`${clearedCount} of ${round.order.length} numbers swept`}>
        {gridRows}
      </View>
      {trailIds.length >= 2 ? (
        <Svg
          testID={`${testID}.sweep-trail`}
          viewBox={`0 0 ${round.columns * 100} ${round.rows * 100}`}
          preserveAspectRatio="none"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants">
          {trailIds.slice(0, -1).map((fromId, index) => {
            const toId = trailIds[index + 1];
            const from = cellCenter(fromId, round.columns);
            const to = cellCenter(toId, round.columns);
            const isNewest = index === trailIds.length - 2;
            return (
              <Line
                key={`${fromId}-${toId}-${index}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={theme.speed}
                strokeWidth={isNewest ? 5 : 3.5}
                strokeOpacity={isNewest ? 0.8 : 0.45}
                strokeLinecap="round"
              />
            );
          })}
          {trailIds.map((id, index) => {
            const center = cellCenter(id, round.columns);
            const isHead = index === trailIds.length - 1;
            return (
              <Circle
                key={`node-${id}`}
                cx={center.x}
                cy={center.y}
                r={isHead ? 7 : 4.5}
                fill={theme.speed}
                fillOpacity={isHead ? 0.85 : 0.5}
              />
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
    alignSelf: 'stretch',
  },
  grid: {
    gap: Spacing.oneHalf,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
  },
  cell: {
    flex: 1,
    aspectRatio: 1,
  },
  token: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
  },
});
