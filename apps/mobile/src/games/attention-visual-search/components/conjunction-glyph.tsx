/**
 * ConjunctionGlyph — CVD-safe SVG renderer for Treisman conjunction search.
 *
 * Every stimulus combines two independent features:
 *   1. `shape` — circle, triangle, square, or diamond
 *   2. `tone`  — cobalt (solid), amber (ringed), or magenta (striped)
 *
 * Each tone pairs an Okabe-Ito-inspired high-contrast hue (light + dark mode)
 * with a distinct internal pattern, so colour-vision-deficient players can
 * discriminate both features reliably without relying on hue alone.
 */
import { memo } from 'react';
import Svg, { Circle, Line, Polygon, Rect } from 'react-native-svg';

import { useTheme } from '@/hooks/use-theme';

export type SearchShape = 'circle' | 'triangle' | 'square' | 'diamond';
export type SearchTone = 'cobalt' | 'amber' | 'magenta';

export interface ConjunctionItem {
  readonly shape: SearchShape;
  readonly tone: SearchTone;
}

export const SEARCH_SHAPES: readonly SearchShape[] = ['circle', 'triangle', 'square', 'diamond'];
export const SEARCH_TONES: readonly SearchTone[] = ['cobalt', 'amber', 'magenta'];

const TONE_LABELS: Record<SearchTone, string> = {
  cobalt: 'solid blue',
  amber: 'ringed amber',
  magenta: 'striped plum',
};

const TONE_PALETTE_LIGHT: Record<SearchTone, { fill: string; detail: string }> = {
  cobalt: { fill: '#2563EB', detail: '#DBEAFE' },
  amber: { fill: '#D97706', detail: '#FEF3C7' },
  magenta: { fill: '#A21CAF', detail: '#FAE8FF' },
};

const TONE_PALETTE_DARK: Record<SearchTone, { fill: string; detail: string }> = {
  cobalt: { fill: '#60A5FA', detail: '#0B1933' },
  amber: { fill: '#FBBF24', detail: '#2B1D00' },
  magenta: { fill: '#E879F9', detail: '#2E0936' },
};

/** Human-readable appearance label combining both features (never leaks "target"). */
export function describeConjunctionItem(item: ConjunctionItem): string {
  return `${TONE_LABELS[item.tone]} ${item.shape}`;
}

export interface ConjunctionGlyphProps {
  readonly item: ConjunctionItem;
  readonly size?: number;
}

export const ConjunctionGlyph = memo(function ConjunctionGlyph({
  item,
  size = 34,
}: ConjunctionGlyphProps) {
  const theme = useTheme();
  const isDark = theme.surface !== '#FFFFFF';
  const palette = isDark ? TONE_PALETTE_DARK[item.tone] : TONE_PALETTE_LIGHT[item.tone];

  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" importantForAccessibility="no-hide-descendants">
      {item.shape === 'circle' ? (
        <Circle cx={20} cy={20} r={14} fill={palette.fill} />
      ) : item.shape === 'square' ? (
        <Rect x={7} y={7} width={26} height={26} rx={4} fill={palette.fill} />
      ) : item.shape === 'triangle' ? (
        <Polygon points="20,5 35,33 5,33" fill={palette.fill} />
      ) : (
        <Polygon points="20,4 36,20 20,36 4,20" fill={palette.fill} />
      )}

      {/* Non-color pattern channel per tone: cobalt=solid, amber=inner ring, magenta=diagonal stripes */}
      {item.tone === 'amber' ? (
        <Circle
          cx={20}
          cy={item.shape === 'triangle' ? 23 : 20}
          r={5.5}
          fill="none"
          stroke={palette.detail}
          strokeWidth={3}
        />
      ) : null}

      {item.tone === 'magenta' ? (
        <>
          <Line x1={12} y1={28} x2={28} y2={12} stroke={palette.detail} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={16} y1={31} x2={31} y2={16} stroke={palette.detail} strokeWidth={2.5} strokeLinecap="round" />
        </>
      ) : null}
    </Svg>
  );
});
