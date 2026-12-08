/**
 * ItemTile — one grid cell of the Odd One Out board.
 *
 * Visual states: `idle`, `error` (the most recent wrong tap), `found` (the
 * odd item revealed after the round ended). The tile renders the board's
 * procedural SVG geometric anomaly spec: every non-odd item shows the majority
 * geometry, and the odd item differs along exactly one structural geometric
 * dimension (shape, fill pattern, inner geometry, satellite dots, notch side,
 * or rotation). Every tile exposes a factual structural `accessibilityLabel`
 * describing its geometry; the odd item is never disclosed as "the odd one
 * out" while the round is live.
 *
 * Option affordance: every tile is a tappable answer option, so the idle
 * outline uses the interactive-boundary token (`borderStrong`, ≥3:1 vs
 * surface) at the answer-option weight instead of the decorative hairline
 * border.
 */
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Polygon, Rect } from 'react-native-svg';

import { testId } from '@/sdk';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useTheme } from '@/hooks/use-theme';

import { ANOMALY_PALETTE_HEX, describeGlyphSpec, renderSpecFor } from '../generator';
import { GAME_ID } from '../types';
import type {
  AnomalyGlyphSpec,
  AnomalyNotchSide,
  AnomalyShape,
  DeviationSpec,
} from '../types';

export type TileVisualState = 'idle' | 'error' | 'found';

export interface ItemTileProps {
  /** 0-based tile index; also the stable part of the semantic testID. */
  index: number;
  deviation: DeviationSpec;
  /** True for the board's single odd item. */
  isOdd: boolean;
  visual: TileVisualState;
  /** Rendered SVG size in dp (the grid scales it down on larger boards). */
  glyphSize: number;
  disabled?: boolean;
  /** Stable tap handler supplied by the grid (avoids per-render closures). */
  onPressTile?: (index: number) => void;
}

/** Primary shape path/geometry inside the 64×64 viewBox centered at (32, 34). */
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

function AnomalySvg({
  spec,
  size,
  inkColor,
  surfaceColor,
  clipId,
}: {
  spec: AnomalyGlyphSpec;
  size: number;
  inkColor: string;
  surfaceColor: string;
  clipId: string;
}) {
  const isSolid = spec.fillStyle === 'solid';
  const baseFill = isSolid ? inkColor : surfaceColor;
  const innerColor = isSolid ? surfaceColor : inkColor;
  const dotXs =
    spec.dotCount === 1
      ? [32]
      : spec.dotCount === 2
        ? [25, 39]
        : spec.dotCount === 3
          ? [20, 32, 44]
          : [];

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      accessible={false}
      importantForAccessibility="no-hide-descendants">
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
        {/* Base shape fill */}
        <ShapePrimitive shape={spec.shape} fill={baseFill} stroke="none" strokeWidth={0} />

        {/* Clipped procedural hatching / fill pattern */}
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

        {/* Crisp outer stroke */}
        <ShapePrimitive shape={spec.shape} fill="none" stroke={inkColor} strokeWidth={3.2} />

        {/* Directional edge notch cutout */}
        <NotchCutout side={spec.notchSide} fill={surfaceColor} />

        {/* Inner geometric marker */}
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
  );
}

export const ItemTile = memo(function ItemTile({
  index,
  deviation,
  isOdd,
  visual,
  glyphSize,
  disabled = false,
  onPressTile,
}: ItemTileProps) {
  const theme = useTheme();
  const spec = renderSpecFor(deviation, isOdd);
  const inkColor = ANOMALY_PALETTE_HEX[spec.palette] ?? theme.text;
  const revealed = visual === 'found';
  const geometryLabel = describeGlyphSpec(spec);

  // Verdicts change fill AND icon/shape, never colour alone: a wrong tap gets
  // a danger-soft fill plus a ✕ badge; the revealed odd item keeps its
  // accent-soft fill plus a ✓ badge. Both badges are opaque verdict-family
  // fills with their `*On` glyph, so the icon reads on any board behind it.
  const backgroundColor =
    visual === 'found' ? theme.accentSoft : visual === 'error' ? theme.dangerSoft : theme.surface;
  const borderColor =
    visual === 'found' ? theme.success : visual === 'error' ? theme.danger : theme.borderStrong;
  const borderWidth = visual === 'found' || visual === 'error' ? 3 : 2;
  const svgSize = Math.max(36, Math.round(glyphSize * 1.15));

  return (
    <Pressable
      testID={testId(GAME_ID, 'tile', String(index))}
      accessibilityRole="button"
      accessibilityLabel={
        revealed && isOdd
          ? `Item ${index + 1}, ${geometryLabel}, the odd one out`
          : visual === 'error'
            ? `Item ${index + 1}, ${geometryLabel}, incorrect`
            : `Item ${index + 1}, ${geometryLabel}`
      }
      accessibilityState={{ disabled, selected: visual === 'found' }}
      disabled={disabled}
      onPress={onPressTile ? () => onPressTile(index) : undefined}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor, borderColor, borderWidth },
        (pressed || visual === 'found') && styles.dim,
      ]}>
      <AnomalySvg
        spec={spec}
        size={svgSize}
        inkColor={inkColor}
        surfaceColor={backgroundColor}
        clipId={`odd-clip-${index}-${isOdd ? 'o' : 'm'}-${deviation.key}`}
      />
      {visual === 'error' ? (
        <View
          style={[styles.verdict, { backgroundColor: theme.danger }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name="close" color={theme.dangerOn} size={13} style={{ height: 18 }} />
        </View>
      ) : null}
      {revealed ? (
        <View
          style={[styles.verdict, { backgroundColor: theme.success }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name="check" color={theme.successOn} size={13} style={{ height: 18 }} />
        </View>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  tile: {
    aspectRatio: 1,
    // Campaign 065 touch-target guard: the grid sizes tiles by aspect ratio,
    // so declare the shared floor explicitly for compact boards.
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: Radii.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: {
    opacity: 0.85,
  },
  // Verdict badge: content-sized disc pinned to the tile corner with token
  // offsets. The fill + glyph pair is the non-colour-alone verdict channel.
  verdict: {
    position: 'absolute',
    right: Spacing.one,
    bottom: Spacing.one,
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.oneHalf,
    paddingVertical: Spacing.half,
  },
});
