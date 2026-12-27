import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { testId } from '@/sdk';
import { Radii, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ThemedText } from '@/components/themed-text';
import { effectiveFontScale } from '@/components/a11y/font-scale';
import { MIN_TOUCH_TARGET } from '@/components/a11y/touch-target';

import { GAME_ID } from '../types';

export interface GridProps {
  readonly size: number;
  readonly square: readonly (readonly number[])[];
  readonly blankIndex: number;
  readonly blanks?: readonly number[];
  readonly renderSymbol: (value: number) => string;
  readonly testIdCell: (i: number) => string;
  readonly disabled?: boolean;
  readonly targetValue?: number;
  readonly focusedIndex?: number;
  readonly onFocusCell?: (index: number) => void;
  readonly pencilMarks?: Readonly<Record<number, readonly number[]>>;
}

export function Grid({
  size,
  square,
  blankIndex,
  blanks,
  renderSymbol,
  testIdCell,
  disabled,
  targetValue,
  focusedIndex,
  onFocusCell,
  pencilMarks,
}: GridProps) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const scale = effectiveFontScale(fontScale);
  const [availableWidth, setAvailableWidth] = useState<number | null>(null);
  const gap = Spacing.one;
  const preferredCellSize = 56 * scale;
  const minimumCellSize = Math.max(
    MIN_TOUCH_TARGET,
    Typography.bodyLarge.lineHeight * scale + Spacing.three,
  );
  const fittedSize =
    availableWidth === null ? preferredCellSize : (availableWidth - gap * (size - 1)) / size;
  const cellSize = Math.max(minimumCellSize, Math.min(preferredCellSize, fittedSize));
  const boardWidth = size * cellSize + (size - 1) * gap;
  const scrollable = availableWidth !== null && boardWidth > availableWidth;
  const blankSet = new Set([blankIndex, ...(blanks ?? [])]);

  const activeCell = focusedIndex ?? blankIndex;
  const activeRow = Math.floor(activeCell / size);
  const activeCol = activeCell % size;

  return (
    <View
      style={styles.viewport}
      testID={testId(GAME_ID, 'grid-viewport')}
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width;
        if (Number.isFinite(width) && width > 0) setAvailableWidth(width);
      }}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        scrollEnabled={scrollable}
        showsHorizontalScrollIndicator={scrollable}
        contentContainerStyle={styles.scrollContent}
        testID={testId(GAME_ID, 'grid-scroll')}>
        <View style={[styles.grid, { width: boardWidth, gap }]} testID={testId(GAME_ID, 'grid')}>
          {Array.from({ length: size }, (_, row) => (
            <View
              key={row}
              style={[styles.row, { gap }]}
              testID={testId(GAME_ID, 'grid-row', String(row))}>
              {Array.from({ length: size }, (_, column) => {
                const index = row * size + column;
                const asked = index === blankIndex;
                const hidden = blankSet.has(index);
                const isFocused = index === activeCell;
                const inCrosshair = !isFocused && (row === activeRow || column === activeCol);
                const cellMarks = hidden ? (pencilMarks?.[index] ?? []) : [];
                const symbol =
                  asked && targetValue !== undefined
                    ? renderSymbol(targetValue)
                    : hidden
                      ? asked
                        ? '?'
                        : '·'
                      : renderSymbol(square[row][column]);
                const marksSummary =
                  cellMarks.length > 0
                    ? ` Notes: ${cellMarks.map(renderSymbol).join(', ')}.`
                    : '';
                const label = asked
                  ? targetValue === undefined
                    ? 'Asked cell, missing symbol'
                    : `Asked cell, answer ${symbol}`
                  : hidden
                    ? 'Hidden cell'
                    : `Symbol ${symbol}`;

                const cellBg = isFocused
                  ? theme.logicSoft
                  : inCrosshair
                    ? theme.logicSoft
                    : theme.surface;

                const cellStyle = [
                  styles.cell,
                  {
                    width: cellSize,
                    height: cellSize,
                    borderWidth: asked ? 3 : isFocused ? 2 : 1,
                    borderStyle: (hidden && !asked ? 'dashed' : 'solid') as 'dashed' | 'solid',
                    borderColor: asked
                      ? theme.text
                      : isFocused
                        ? theme.logic
                        : inCrosshair
                          ? theme.logic
                          : theme.borderStrong,
                    backgroundColor: cellBg,
                  },
                ];

                const content =
                  cellMarks.length > 0 && targetValue === undefined ? (
                    <ThemedText
                      type="caption"
                      themeColor="textSecondary"
                      style={styles.notesText}
                      testID={testId(GAME_ID, 'cell-notes', String(index))}>
                      {cellMarks.map(renderSymbol).join(' ')}
                    </ThemedText>
                  ) : (
                    <ThemedText type="bodyLarge" themeColor="text">
                      {symbol}
                    </ThemedText>
                  );

                if (hidden && onFocusCell && !disabled) {
                  return (
                    <Pressable
                      key={index}
                      onPress={() => onFocusCell(index)}
                      accessibilityRole="button"
                      accessibilityLabel={`Row ${row + 1}, column ${column + 1}. ${label}.${marksSummary}`}
                      accessibilityState={{ selected: isFocused }}
                      style={cellStyle}
                      testID={testIdCell(index)}>
                      {content}
                    </Pressable>
                  );
                }

                return (
                  <View
                    key={index}
                    accessible
                    accessibilityRole="text"
                    accessibilityLabel={`Row ${row + 1}, column ${column + 1}. ${label}.${marksSummary}`}
                    style={cellStyle}
                    testID={testIdCell(index)}>
                    {content}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      {scrollable ? (
        <ThemedText type="caption" themeColor="textSecondary">
          Swipe sideways to view every column.
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    width: '100%',
    gap: Spacing.one,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'column',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  cell: {
    borderRadius: Radii.medium,
    flexShrink: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  notesText: {
    textAlign: 'center',
    paddingHorizontal: 2,
  },
});
