/**
 * AnomalyGlyph — procedural `<ClipPath>` SVG renderer for Visual Search's
 * structural odd-one-out rounds (ported from `attention-odd-one-out`).
 *
 * Uses luminance-based Light/Dark surface detection (`isDarkSurface`) so every
 * CVD-safe palette color maintains >= 4.5:1 contrast in both Light and Dark Mode
 * (fixing the ~2.1:1 dark-mode hex collapse from the retired Odd One Out game).
 */
import { memo, useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Polygon, Rect } from 'react-native-svg';

import { useTheme } from '@/hooks/use-theme';

import {
  resolveAnomalyInkColor,
  type AnomalyGlyphSpec,
  type AnomalyNotchSide,
  type AnomalyShape,
} from '../anomaly';
import { isDarkSurface } from './conjunction-glyph-view';

function ShapePrimitive({
  shape,
  fill,
  stroke,
  strokeWidth,
}: {
  shape: AnomalyShape;
  fill: string;
  stroke: string;
  strokeWidth: number;
}) {
  switch (shape) {
    case 'circle':
      return <Circle cx={32} cy={34} r={19} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
    case 'square':
      return (
        <Rect
          x={14}
          y={16}
          width={36}
          height={36}
          rx={4}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      );
    case 'triangle':
      return (
        <Polygon
          points="32,14 52,50 12,50"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'diamond':
      return (
        <Polygon
          points="32,13 52,34 32,55 12,34"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'hexagon':
      return (
        <Polygon
          points="32,14 49,24 49,44 32,54 15,44 15,24"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'pentagon':
      return (
        <Polygon
          points="32,14 51,28 44,51 20,51 13,28"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'shield':
      return (
        <Path
          d="M16 17 H48 V33 C48 44 39 51 32 54 C25 51 16 44 16 33 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
    case 'arrow':
      return (
        <Polygon
          points="32,13 51,33 40,33 40,53 24,53 24,33 13,33"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      );
  }
}

function NotchCutout({ side, fill }: { side: AnomalyNotchSide; fill: string }) {
  switch (side) {
    case 'none':
      return null;
    case 'top':
      return <Polygon points="26,12 38,12 32,23" fill={fill} />;
    case 'bottom':
      return <Polygon points="26,56 38,56 32,45" fill={fill} />;
    case 'left':
      return <Polygon points="11,28 11,40 22,34" fill={fill} />;
    case 'right':
      return <Polygon points="53,28 53,40 42,34" fill={fill} />;
  }
}

export interface AnomalyGlyphProps {
  readonly spec: AnomalyGlyphSpec;
  readonly size?: number;
  readonly surfaceColor?: string;
}

export const AnomalyGlyph = memo(function AnomalyGlyph({
  spec,
  size = 38,
  surfaceColor,
}: AnomalyGlyphProps) {
  const theme = useTheme();
  const rawId = useId();
  const clipId = `anom-clip-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const effectiveSurface = surfaceColor ?? theme.surface;
  const isDark = isDarkSurface(effectiveSurface);
  const inkColor = resolveAnomalyInkColor(spec.palette, isDark, theme.text);

  const isSolid = spec.fillStyle === 'solid';
  const baseFill = isSolid ? inkColor : effectiveSurface;
  const innerColor = isSolid ? effectiveSurface : inkColor;
  const dotXs =
    spec.dotCount === 1
      ? [32]
      : spec.dotCount === 2
        ? [25, 39]
        : spec.dotCount === 3
          ? [20, 32, 44]
          : [];

  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ pointerEvents: 'none' }}>
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Defs>
          <ClipPath id={clipId}>
            <ShapePrimitive shape={spec.shape} fill="#000" stroke="none" strokeWidth={0} />
          </ClipPath>
        </Defs>

        {/* Top satellite pips (outside rotation so count stays unambiguous). */}
        {dotXs.map((cx) => (
          <Circle key={cx} cx={cx} cy={6} r={3.2} fill={inkColor} />
        ))}

        <G rotation={spec.rotation} origin="32, 34">
          <ShapePrimitive shape={spec.shape} fill={baseFill} stroke="none" strokeWidth={0} />

          {spec.fillStyle === 'striped-h' ? (
            <G clipPath={`url(#${clipId})`}>
              {[18, 26, 34, 42, 50].map((y) => (
                <Line key={y} x1={10} y1={y} x2={54} y2={y} stroke={inkColor} strokeWidth={3.2} />
              ))}
            </G>
          ) : null}

          {spec.fillStyle === 'striped-d' ? (
            <G clipPath={`url(#${clipId})`}>
              {[-12, -2, 8, 18, 28, 38, 48].map((offset) => (
                <Line
                  key={offset}
                  x1={offset}
                  y1={10}
                  x2={offset + 34}
                  y2={58}
                  stroke={inkColor}
                  strokeWidth={3.2}
                />
              ))}
            </G>
          ) : null}

          {spec.fillStyle === 'half-left' ? (
            <G clipPath={`url(#${clipId})`}>
              <Rect x={8} y={10} width={24} height={48} fill={inkColor} />
            </G>
          ) : null}

          {spec.fillStyle === 'checkered' ? (
            <G clipPath={`url(#${clipId})`}>
              {[0, 1, 2, 3].map((row) =>
                [0, 1, 2, 3].map((col) =>
                  (row + col) % 2 === 0 ? (
                    <Rect
                      key={`${row}-${col}`}
                      x={12 + col * 10}
                      y={14 + row * 10}
                      width={10}
                      height={10}
                      fill={inkColor}
                    />
                  ) : null,
                ),
              )}
            </G>
          ) : null}

          <ShapePrimitive shape={spec.shape} fill="none" stroke={inkColor} strokeWidth={3.2} />
          <NotchCutout side={spec.notchSide} fill={effectiveSurface} />

          {spec.innerGeometry === 'dot' ? (
            <Circle cx={32} cy={34} r={5.2} fill={innerColor} />
          ) : null}
          {spec.innerGeometry === 'ring' ? (
            <Circle cx={32} cy={34} r={6.5} fill="none" stroke={innerColor} strokeWidth={3} />
          ) : null}
          {spec.innerGeometry === 'cross' ? (
            <G>
              <Line x1={25} y1={34} x2={39} y2={34} stroke={innerColor} strokeWidth={3.2} strokeLinecap="round" />
              <Line x1={32} y1={27} x2={32} y2={41} stroke={innerColor} strokeWidth={3.2} strokeLinecap="round" />
            </G>
          ) : null}
          {spec.innerGeometry === 'bar' ? (
            <Line x1={23} y1={34} x2={41} y2={34} stroke={innerColor} strokeWidth={3.5} strokeLinecap="round" />
          ) : null}
          {spec.innerGeometry === 'star-dot' ? (
            <Polygon
              points="32,26 34.4,31.2 40,31.8 35.8,35.6 37,41.2 32,38.4 27,41.2 28.2,35.6 24,31.8 29.6,31.2"
              fill={innerColor}
            />
          ) : null}
        </G>
      </Svg>
    </View>
  );
});
