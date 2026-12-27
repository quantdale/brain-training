import { memo, useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Polygon, Rect } from 'react-native-svg';

import { useTheme } from '@/hooks/use-theme';
import { relativeLuminance } from '@/theme/contrast';

import type { ConjunctionItem, SearchShape, SearchTone } from './conjunction-glyph';

export const TONE_PALETTE_LIGHT: Record<SearchTone, { fill: string; detail: string }> = {
  cobalt: { fill: '#2563EB', detail: '#DBEAFE' },
  amber: { fill: '#D97706', detail: '#FEF3C7' },
  magenta: { fill: '#A21CAF', detail: '#FAE8FF' },
};

export const TONE_PALETTE_DARK: Record<SearchTone, { fill: string; detail: string }> = {
  cobalt: { fill: '#60A5FA', detail: '#0B1933' },
  amber: { fill: '#FBBF24', detail: '#2B1D00' },
  magenta: { fill: '#E879F9', detail: '#2E0936' },
};

export function isDarkSurface(surfaceHex: string): boolean {
  try {
    return relativeLuminance(surfaceHex) < 0.5;
  } catch {
    return false;
  }
}

export interface ConjunctionGlyphProps {
  readonly item: ConjunctionItem;
  readonly size?: number;
}

function renderShapePrimitive(shape: SearchShape, fill?: string) {
  if (shape === 'circle') {
    return <Circle cx={20} cy={20} r={14} fill={fill} />;
  }
  if (shape === 'square') {
    return <Rect x={7} y={7} width={26} height={26} rx={4} fill={fill} />;
  }
  if (shape === 'triangle') {
    return <Polygon points="20,5 35,33 5,33" fill={fill} />;
  }
  return <Polygon points="20,4 36,20 20,36 4,20" fill={fill} />;
}

export const ConjunctionGlyph = memo(function ConjunctionGlyph({
  item,
  size = 34,
}: ConjunctionGlyphProps) {
  const theme = useTheme();
  const rawId = useId();
  const clipId = `conj-clip-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isDark = isDarkSurface(theme.surface);
  const palette = isDark ? TONE_PALETTE_DARK[item.tone] : TONE_PALETTE_LIGHT[item.tone];

  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ pointerEvents: 'none' }}>
      <Svg width={size} height={size} viewBox="0 0 40 40">
        {item.tone === 'magenta' ? (
          <Defs>
            <ClipPath id={clipId}>{renderShapePrimitive(item.shape)}</ClipPath>
          </Defs>
        ) : null}

        {renderShapePrimitive(item.shape, palette.fill)}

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
          <G clipPath={`url(#${clipId})`}>
            <Line x1={10} y1={27} x2={27} y2={10} stroke={palette.detail} strokeWidth={2.5} strokeLinecap="round" />
            <Line x1={15} y1={32} x2={32} y2={15} stroke={palette.detail} strokeWidth={2.5} strokeLinecap="round" />
          </G>
        ) : null}
      </Svg>
    </View>
  );
});
