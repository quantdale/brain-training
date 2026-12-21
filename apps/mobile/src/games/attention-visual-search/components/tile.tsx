/**
 * Tile — one grid cell of the Visual Search conjunction board.
 *
 * Visual states:
 * - `idle` / `target`: live play cell on neutral `theme.surface` rendering its
 *   `ConjunctionGlyph` (shape + CVD-safe tone/pattern). Both target and
 *   distractors share identical neutral tile chrome so there is no O(1) color
 *   pop-out (AT-05).
 * - `selected`: correctly tapped target (emerald soft fill + border + ✓ badge).
 * - `reveal`: missed target revealed on a failed/timed-out round (amber soft
 *   fill + border).
 * - `error`: wrongly tapped distractor (danger soft fill + border + ✕ badge).
 */
import { memo } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { testId } from '@/sdk';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useTheme } from '@/hooks/use-theme';

import { describeAnomalyGlyph, type AnomalyGlyphSpec } from '../anomaly';
import { GAME_ID } from '../types';
import { AnomalyGlyph } from './anomaly-glyph-view';
import {
  describeConjunctionItem,
  type ConjunctionItem,
} from './conjunction-glyph';
import { ConjunctionGlyph } from './conjunction-glyph-view';

export type TileVisualState = 'idle' | 'target' | 'selected' | 'reveal' | 'error';

const FALLBACK_ITEM: ConjunctionItem = { shape: 'circle', tone: 'cobalt' };

export interface TileProps {
  /** 0-based tile index; also the stable part of the semantic testID. */
  index: number;
  /** Conjunction stimulus rendered inside this cell (conjunction rounds). */
  item?: ConjunctionItem;
  /** Structural anomaly spec rendered inside this cell (anomaly rounds). */
  anomalySpec?: AnomalyGlyphSpec;
  visual: TileVisualState;
  disabled?: boolean;
  /** Responsive glyph size in dp (~55–62% of the rendered tile size). */
  glyphSize?: number;
  /** Stable tap handler supplied by the grid (avoids per-render closures). */
  onPressTile?: (index: number, event?: GestureResponderEvent) => void;
}

export const Tile = memo(function Tile({
  index,
  item = FALLBACK_ITEM,
  anomalySpec,
  visual,
  disabled = false,
  glyphSize = 36,
  onPressTile,
}: TileProps) {
  const theme = useTheme();
  const backgroundColor =
    visual === 'selected'
      ? theme.successSoft
      : visual === 'error'
        ? theme.dangerSoft
        : visual === 'reveal'
          ? theme.warningSoft
          : theme.surface;

  const borderColor =
    visual === 'selected'
      ? theme.success
      : visual === 'error'
        ? theme.danger
        : visual === 'reveal'
          ? theme.warning
          : theme.border;

  const borderWidth =
    visual === 'selected' || visual === 'error' || visual === 'reveal' ? 2.5 : 1.5;

  const verdict =
    visual === 'selected'
      ? { icon: 'check' as const, backgroundColor: theme.success, color: theme.successOn }
      : visual === 'error'
        ? { icon: 'close' as const, backgroundColor: theme.danger, color: theme.dangerOn }
        : null;

  // Describe the visible structural features (never classify "target" or "odd").
  const appearance = anomalySpec ? describeAnomalyGlyph(anomalySpec) : describeConjunctionItem(item);
  const verdictSuffix =
    visual === 'error' ? ', incorrect' : visual === 'reveal' ? ', missed match' : '';

  return (
    <Pressable
      testID={testId(GAME_ID, 'tile', String(index))}
      accessibilityRole="button"
      accessibilityLabel={`Tile ${index + 1}, ${appearance}${verdictSuffix}`}
      accessibilityState={{ disabled, selected: visual === 'selected' }}
      disabled={disabled}
      onPress={onPressTile ? (event) => onPressTile(index, event) : undefined}
      style={({ pressed }) => [
        styles.tile,
        {
          backgroundColor,
          borderColor,
          borderWidth,
          borderStyle: visual === 'reveal' ? 'dashed' : 'solid',
        },
        pressed && !disabled && styles.dim,
      ]}>
      {anomalySpec ? (
        <AnomalyGlyph spec={anomalySpec} size={glyphSize} surfaceColor={backgroundColor} />
      ) : (
        <ConjunctionGlyph item={item} size={glyphSize} />
      )}
      {verdict ? (
        <View
          style={[styles.verdict, { backgroundColor: verdict.backgroundColor }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={verdict.icon} color={verdict.color} size={12} style={{ height: 16 }} />
        </View>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  tile: {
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
  verdict: {
    position: 'absolute',
    right: Spacing.one,
    bottom: Spacing.one,
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.half,
  },
});
