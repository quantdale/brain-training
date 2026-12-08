/**
 * Card — one 4-attribute WCST card of the Card Sort game (Color × SVG Shape ×
 * Count × Fill/Pattern).
 *
 * Uses `react-native-svg` for crisp geometric shapes and CVD-safe fill
 * patterns (`solid`, `outline`, `striped`) plus a text caption so color is
 * never the sole cue. Content colors are a fixed deterministic palette (game
 * content, not theme tokens) so the color rule stays identical across themes.
 */
import { AppIcon } from '@/components/ui/app-icon';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, Path, Pattern, Polygon, Rect } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useTheme } from '@/hooks/use-theme';

import type { Card, CardCount, ColorId, FillId, ShapeId } from '../types';

/** Fixed CVD-safe high-contrast palette for card colors (theme-independent). */
export const CARD_COLOR_HEX: Readonly<Record<ColorId, string>> = {
  red: '#D5485B',
  blue: '#2E6BE6',
  green: '#1E9E62',
  yellow: '#D98E04',
};

/** Legacy text glyphs retained as an export for reference/diagnostics. */
export const SHAPE_GLYPHS: Readonly<Record<ShapeId, string>> = {
  circle: '●',
  triangle: '▲',
  square: '■',
  star: '★',
};

export type CardVisualState = 'idle' | 'selected' | 'correct' | 'error';

export interface CardViewProps {
  /** 0-based card index; also supplied to the stable tap handler. */
  index: number;
  card: Card;
  /** Semantic testID of the card surface. */
  testID: string;
  /** Stable tap handler supplied by the grid (avoids per-render closures). */
  onPressCard?: (index: number) => void;
  disabled?: boolean;
  visual?: CardVisualState;
}

/** Coordinates (cx, cy) in a 100×64 viewBox for 1..4 evenly spaced shapes. */
const LAYOUT_CENTERS: Readonly<Record<CardCount, readonly { cx: number; cy: number; r: number }[]>> = {
  1: [{ cx: 50, cy: 32, r: 20 }],
  2: [
    { cx: 30, cy: 32, r: 16 },
    { cx: 70, cy: 32, r: 16 },
  ],
  3: [
    { cx: 50, cy: 17, r: 13 },
    { cx: 30, cy: 46, r: 13 },
    { cx: 70, cy: 46, r: 13 },
  ],
  4: [
    { cx: 30, cy: 18, r: 12 },
    { cx: 70, cy: 18, r: 12 },
    { cx: 30, cy: 46, r: 12 },
    { cx: 70, cy: 46, r: 12 },
  ],
};

function starPath(cx: number, cy: number, outerR: number): string {
  const innerR = outerR * 0.44;
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = (-Math.PI / 2) + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outerR : innerR;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `${pts.join(' ')} Z`;
}

function SvgShape({
  shape,
  cx,
  cy,
  r,
  fillAttr,
  strokeColor,
  strokeWidth,
}: {
  shape: ShapeId;
  cx: number;
  cy: number;
  r: number;
  fillAttr: string;
  strokeColor: string;
  strokeWidth: number;
}) {
  switch (shape) {
    case 'circle':
      return (
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          fill={fillAttr}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
        />
      );
    case 'square':
      return (
        <Rect
          x={cx - r * 0.88}
          y={cy - r * 0.88}
          width={r * 1.76}
          height={r * 1.76}
          rx={3}
          fill={fillAttr}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
        />
      );
    case 'triangle': {
      const top = `${cx},${(cy - r).toFixed(1)}`;
      const left = `${(cx - r * 0.95).toFixed(1)},${(cy + r * 0.82).toFixed(1)}`;
      const right = `${(cx + r * 0.95).toFixed(1)},${(cy + r * 0.82).toFixed(1)}`;
      return (
        <Polygon
          points={`${top} ${right} ${left}`}
          fill={fillAttr}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    }
    case 'star':
      return (
        <Path
          d={starPath(cx, cy, r * 1.05)}
          fill={fillAttr}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
  }
}

function formatCardLabel(card: Card): string {
  const fillPart = card.fill === 'solid' ? '' : ` ${card.fill}`;
  const countPart = card.count > 1 ? `${card.count} ` : '';
  return `${countPart}${card.color}${fillPart} ${card.shape}`;
}

function captionFor(card: Card): string {
  const parts: string[] = [card.color];
  if (card.fill !== 'solid') {
    parts.push(card.fill);
  }
  return parts.join(' · ');
}

function fillAttributes(fill: FillId, color: string, patternId: string) {
  if (fill === 'outline') {
    return { fillAttr: 'none', strokeWidth: 3.5 };
  }
  if (fill === 'striped') {
    return { fillAttr: `url(#${patternId})`, strokeWidth: 3 };
  }
  return { fillAttr: color, strokeWidth: 1.5 };
}

export const CardView = memo(function CardView({
  index,
  card,
  testID,
  onPressCard,
  disabled = false,
  visual = 'idle',
}: CardViewProps) {
  const theme = useTheme();
  const color = CARD_COLOR_HEX[card.color];
  const borderColor =
    visual === 'correct'
      ? theme.success
      : visual === 'error'
        ? theme.danger
        : visual === 'selected'
          ? theme.flexibility
          : theme.border;
  const background =
    visual === 'correct'
      ? theme.successSoft
      : visual === 'error'
        ? theme.dangerSoft
        : visual === 'selected'
          ? theme.flexibilitySoft
          : theme.surface;
  const verdictIcon = visual === 'correct' ? 'check' : visual === 'error' ? 'close' : null;
  const verdictFill = visual === 'correct' ? theme.success : visual === 'error' ? theme.danger : null;
  const verdictOn = visual === 'correct' ? theme.successOn : visual === 'error' ? theme.dangerOn : null;
  const cardDesc = formatCardLabel(card);
  const accessibilityLabel =
    visual === 'correct'
      ? `Correct: ${cardDesc}`
      : visual === 'error'
        ? `Wrong pick: ${cardDesc}`
        : cardDesc;

  const patternId = `stripe-${index}-${card.color}-${card.shape}`;
  const { fillAttr, strokeWidth } = fillAttributes(card.fill, color, patternId);
  const centers = LAYOUT_CENTERS[card.count];

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected: visual === 'selected' || visual === 'correct' }}
      disabled={disabled}
      onPress={onPressCard ? () => onPressCard(index) : undefined}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: background, borderColor, borderWidth: verdictIcon !== null ? 3 : 2 },
        pressed && styles.dim,
      ]}>
      <Svg
        width={96}
        height={62}
        viewBox="0 0 100 64"
        accessible={false}
        importantForAccessibility="no-hide-descendants">
        {card.fill === 'striped' ? (
          <Defs>
            <Pattern
              id={patternId}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)">
              <Line x1="0" y1="0" x2="0" y2="7" stroke={color} strokeWidth="3.5" />
            </Pattern>
          </Defs>
        ) : null}
        {centers.map((pos, idx) => (
          <SvgShape
            key={idx}
            shape={card.shape}
            cx={pos.cx}
            cy={pos.cy}
            r={pos.r}
            fillAttr={fillAttr}
            strokeColor={color}
            strokeWidth={strokeWidth}
          />
        ))}
      </Svg>
      <ThemedText type="caption" themeColor="textSecondary">
        {captionFor(card)}
      </ThemedText>
      {verdictIcon !== null && verdictFill !== null && verdictOn !== null ? (
        <View
          testID={`${testID}.verdict`}
          style={[styles.verdict, { backgroundColor: verdictFill }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={verdictIcon} color={verdictOn} size={16} />
        </View>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    aspectRatio: 1,
    borderRadius: Radii.medium,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.two,
    gap: Spacing.half,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
  },
  verdict: {
    position: 'absolute',
    top: Spacing.one,
    right: Spacing.one,
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: {
    opacity: 0.85,
  },
});
