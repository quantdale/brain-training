/**
 * Cell — one grid cell of the Symbol Tracker board.
 *
 * Visual states:
 * - `idle`: unselected cell during live play
 * - `target`: highlighted during observe/demo
 * - `selected`: the player's own respond-phase tap
 * - `correct`: tracked symbol that the player FOUND (emerald fill + ✓ badge)
 * - `missed`: tracked symbol that the player MISSED (AT-07: amber soft fill +
 *   dashed amber border + amber dashed ring ○ badge — NEVER green ✓!)
 * - `error`: non-tracked symbol wrongly selected (crimson fill + ✕ badge)
 *
 * Verdicts are multi-channel (PATTERNS-PLAY 6): every post-scoring state
 * changes fill, border weight/style, icon shape, AND accessibility label.
 */
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { testId } from '@/sdk';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii } from '@/constants/theme';
import { Spacing } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useTheme } from '@/hooks/use-theme';

import { EMPTY } from '../generator';
import { trackerSymbolById } from '../symbols';
import { GAME_ID } from '../types';

export type CellVisualState =
  | 'idle'
  | 'target'
  | 'selected'
  | 'correct'
  | 'missed'
  | 'error';

export interface CellProps {
  /** 0-based cell index; also the stable part of the semantic testID. */
  index: number;
  /** Symbol id occupying this cell, or `EMPTY` (-1). */
  symbolId: number;
  visual: CellVisualState;
  disabled?: boolean;
  /** Rendered-board handler plus the physical native delivery identity. */
  onPressCell?: (index: number, event?: GestureResponderEvent) => void;
}

export const Cell = memo(function Cell({
  index,
  symbolId,
  visual,
  disabled = false,
  onPressCell,
}: CellProps) {
  const theme = useTheme();
  const empty = symbolId === EMPTY;
  const symbol = trackerSymbolById(symbolId);
  const backgroundColor =
    visual === 'target'
      ? theme.attention
      : visual === 'error'
        ? theme.dangerSoft
        : visual === 'correct'
          ? theme.successSoft
          : visual === 'missed'
            ? theme.warningSoft
            : visual === 'selected'
              ? theme.attentionSoft
              : theme.surface;
  const borderColor =
    visual === 'error'
      ? theme.danger
      : visual === 'correct'
        ? theme.success
        : visual === 'missed'
          ? theme.warning
          : theme.border;
  const borderWidth =
    visual === 'error' || visual === 'correct' || visual === 'missed' ? 3 : 1.5;
  const borderStyle = visual === 'missed' ? 'dashed' : 'solid';
  const accessibilityLabel = empty
    ? 'Empty slot'
    : visual === 'error'
      ? `Wrong pick: ${symbol.label}`
      : visual === 'correct'
        ? `Correct: ${symbol.label}`
        : visual === 'missed'
          ? `Missed target: ${symbol.label}`
          : symbol.label;

  return (
    <Pressable
      testID={testId(GAME_ID, 'cell', String(index))}
      accessibilityRole={empty ? 'text' : 'button'}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || empty, selected: visual === 'selected' }}
      disabled={disabled || empty}
      onPress={onPressCell ? (event) => onPressCell(index, event) : undefined}
      style={({ pressed }) => [
        styles.cell,
        { backgroundColor, borderColor, borderWidth, borderStyle },
        (pressed || visual === 'target') && styles.dim,
      ]}
    >
      {empty ? null : (
        <Text style={[styles.glyph, { color: symbol.color }]} allowFontScaling={false}>
          {symbol.glyph}
        </Text>
      )}
      {visual === 'error' ? (
        <View
          style={[styles.verdict, { backgroundColor: theme.danger }]}
          testID={testId(GAME_ID, 'cell-verdict', String(index))}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name="close" color={theme.dangerOn} size={13} style={{ height: 18 }} />
        </View>
      ) : null}
      {visual === 'correct' ? (
        <View
          style={[styles.verdict, { backgroundColor: theme.success }]}
          testID={testId(GAME_ID, 'cell-verdict', String(index))}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name="check" color={theme.successOn} size={13} style={{ height: 18 }} />
        </View>
      ) : null}
      {visual === 'missed' ? (
        <View
          style={[styles.verdict, { backgroundColor: theme.warning }]}
          testID={testId(GAME_ID, 'cell-verdict', String(index))}
          importantForAccessibility="no-hide-descendants">
          <Svg width={13} height={18} viewBox="0 0 24 24">
            <Circle
              cx={12}
              cy={12}
              r={8}
              fill="none"
              stroke={theme.warningOn}
              strokeWidth={3}
              strokeDasharray="4 3"
            />
          </Svg>
        </View>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  cell: {
    aspectRatio: 1,
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    borderRadius: Radii.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: {
    opacity: 0.85,
  },
  glyph: {
    fontSize: 22,
    fontWeight: '700',
  },
  verdict: {
    position: 'absolute',
    right: Spacing.one,
    bottom: Spacing.one,
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.oneHalf,
    paddingVertical: Spacing.half,
  },
});
