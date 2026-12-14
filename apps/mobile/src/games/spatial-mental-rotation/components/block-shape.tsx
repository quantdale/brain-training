/**
 * BlockShape — Precision Architectural Drafting Polyominoes for Mental Rotation.
 *
 * Renders each polyomino on a nocturnal drafting plate with a subtle coordinate
 * blueprint grid and corner registration crosshairs. Each block is drawn as a
 * sculpted 3D isometric-lit beveled tile (base fill + sunlit top-left bevel
 * highlight + deep bottom-right shadow edge + subtle inner stud medallion)
 * paired with a CVD-safe geometric motif.
 *
 * Colors resolve from the theme palette at render time; generation only
 * records `colorIndex` (see `BLOCK_COLOR_COUNT`), so light/dark mode changes
 * never affect puzzle determinism.
 *
 * On verdict reveal (`animateSpinBack`), the candidate smoothly spins back to
 * align with the target using React Native's `Animated` API, respecting
 * `usePrefersReducedMotion()`.
 */
import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Radii, ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { Block } from '../types';

/** Palette slots for block colors; length must equal `BLOCK_COLOR_COUNT`. */
export const BLOCK_PALETTE: readonly ThemeColor[] = ['accent', 'success', 'warning', 'danger'];

/** Accessible motif labels paired 1-to-1 with `BLOCK_PALETTE` for CVD safety. */
export const BLOCK_MOTIF_LABELS: readonly string[] = ['dot', 'diamond', 'bars', 'cross'];

/** Default canvas size in px (shapes scale to fit). */
export const SHAPE_CANVAS = 200;

/** Max block cell size in px (shapes with few blocks don't become huge tiles). */
const MAX_CELL = 44;

/** Canvas padding in px. */
const PAD = 14;

/** Gap between adjacent block cells in px. */
const CELL_GAP = 3;

/** Duration of the verdict spin-back animation in ms. */
const SPIN_BACK_MS = 460;

export interface BlockShapeProps {
  blocks: readonly Block[];
  /** 'target' | 'candidate' — stable part of the semantic testIDs. */
  kind: 'target' | 'candidate';
  /** Optional canvas size override (tests / tutorial). */
  size?: number;
  /**
   * Clockwise degrees to spin the shape back on verdict reveal (e.g. +90, +180, -90).
   * Ignored unless `animateSpinBack` is true.
   */
  spinBackDegrees?: number;
  /** When true, smoothly rotates from 0° to `spinBackDegrees` (respecting reduced motion). */
  animateSpinBack?: boolean;
}

function renderMotif(colorIndex: number, cx: number, cy: number, tileSize: number, ink: string) {
  const r = Math.max(3, tileSize * 0.17);
  const strokeW = Math.max(1.8, tileSize * 0.08);
  switch (colorIndex % 4) {
    case 0:
      return <Circle cx={cx} cy={cy} r={r} fill={ink} />;
    case 1: {
      const d = r * 1.25;
      const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
      return <Polygon points={pts} fill={ink} />;
    }
    case 2: {
      const halfW = r * 1.2;
      const dy = r * 0.55;
      return (
        <G>
          <Line
            x1={cx - halfW}
            y1={cy - dy}
            x2={cx + halfW}
            y2={cy - dy}
            stroke={ink}
            strokeWidth={strokeW}
            strokeLinecap="round"
          />
          <Line
            x1={cx - halfW}
            y1={cy + dy}
            x2={cx + halfW}
            y2={cy + dy}
            stroke={ink}
            strokeWidth={strokeW}
            strokeLinecap="round"
          />
        </G>
      );
    }
    default: {
      const arm = r * 1.05;
      return (
        <G>
          <Line
            x1={cx - arm}
            y1={cy - arm}
            x2={cx + arm}
            y2={cy + arm}
            stroke={ink}
            strokeWidth={strokeW}
            strokeLinecap="round"
          />
          <Line
            x1={cx + arm}
            y1={cy - arm}
            x2={cx - arm}
            y2={cy + arm}
            stroke={ink}
            strokeWidth={strokeW}
            strokeLinecap="round"
          />
        </G>
      );
    }
  }
}

export const BlockShape = memo(function BlockShape({
  blocks,
  kind,
  size = SHAPE_CANVAS,
  spinBackDegrees = 0,
  animateSpinBack = false,
}: BlockShapeProps) {
  const theme = useTheme();
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const spinAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!animateSpinBack || spinBackDegrees === 0) {
      spinAnim.setValue(0);
      return;
    }
    if (reducedMotion) {
      spinAnim.setValue(spinBackDegrees);
      return;
    }
    spinAnim.setValue(0);
    const anim = Animated.timing(spinAnim, {
      toValue: spinBackDegrees,
      duration: SPIN_BACK_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [animateSpinBack, spinBackDegrees, reducedMotion, spinAnim]);

  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  for (const b of blocks) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x);
    maxY = Math.max(maxY, b.y);
  }
  const spanX = maxX - minX + 1;
  const spanY = maxY - minY + 1;
  const cell = Math.min(MAX_CELL, Math.floor((size - 2 * PAD) / Math.max(spanX, spanY)));
  const tile = Math.max(12, cell - CELL_GAP);
  const offsetX = (size - spanX * cell) / 2 + CELL_GAP / 2;
  const offsetY = (size - spanY * cell) / 2 + CELL_GAP / 2;
  const rx = Math.min(6, Math.round(tile * 0.16));
  const bevel = Math.max(3, Math.round(tile * 0.12));

  // Coordinates follow this rendered orientation. Color groups + motifs preserve
  // the matching task without relying on hue alone or revealing the answer.
  const cells = [...blocks].sort((a, b) => a.y - b.y || a.x - b.x).map((block) => {
    const motif = BLOCK_MOTIF_LABELS[block.colorIndex % BLOCK_MOTIF_LABELS.length];
    return `row ${block.y - minY + 1} column ${block.x - minX + 1}, color group ${block.colorIndex + 1} (${motif})`;
  });
  const description = `${kind === 'target' ? 'Target' : 'Candidate'} shape. ${spanY} rows by ${spanX} columns. Rows run top to bottom; columns run left to right. ${cells.length > 0 ? `Filled blocks: ${cells.join('; ')}. All other cells empty.` : 'All cells empty.'}`;

  const rotate = spinAnim.interpolate({
    inputRange: [-360, 360],
    outputRange: ['-360deg', '360deg'],
  });

  const motifInk = '#FFFFFF';
  const gridLineColor = 'rgba(216, 255, 90, 0.08)';
  const axisLineColor = 'rgba(216, 255, 90, 0.16)';
  const reticleColor = kind === 'target' ? p.phosphor : p.brass;
  const gridDivisions = 6;
  const gridStep = size / gridDivisions;
  const cornerInset = 8;
  const cornerArm = 10;
  const half = size / 2;

  return (
    <View
      style={[
        styles.canvas,
        {
          width: size,
          height: size,
          borderColor: p.stageBorder,
          backgroundColor: p.stage,
        },
      ]}
      testID={testId(GAME_ID, kind, 'shape')}
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}>
      {/* Static architectural blueprint grid + registration crosshairs */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {Array.from({ length: gridDivisions - 1 }, (_, i) => {
            const pos = Math.round((i + 1) * gridStep);
            const isCenter = i + 1 === gridDivisions / 2;
            const stroke = isCenter ? axisLineColor : gridLineColor;
            return (
              <G key={`grid-${i}`}>
                <Line x1={pos} y1={0} x2={pos} y2={size} stroke={stroke} strokeWidth={1} />
                <Line x1={0} y1={pos} x2={size} y2={pos} stroke={stroke} strokeWidth={1} />
              </G>
            );
          })}
          {/* Origin crosshair */}
          <Line x1={half - 5} y1={half} x2={half + 5} y2={half} stroke={reticleColor} strokeWidth={1} opacity={0.45} />
          <Line x1={half} y1={half - 5} x2={half} y2={half + 5} stroke={reticleColor} strokeWidth={1} opacity={0.45} />
          {/* Precision corner drafting brackets */}
          <Path
            d={[
              `M ${cornerInset} ${cornerInset + cornerArm} V ${cornerInset} H ${cornerInset + cornerArm}`,
              `M ${size - cornerInset - cornerArm} ${cornerInset} H ${size - cornerInset} V ${cornerInset + cornerArm}`,
              `M ${cornerInset} ${size - cornerInset - cornerArm} V ${size - cornerInset} H ${cornerInset + cornerArm}`,
              `M ${size - cornerInset - cornerArm} ${size - cornerInset} H ${size - cornerInset} V ${size - cornerInset - cornerArm}`,
            ].join(' ')}
            fill="none"
            stroke={reticleColor}
            strokeWidth={1.5}
            strokeLinecap="square"
            opacity={0.65}
          />
        </Svg>
      </View>

      {/* Kinetic polyomino layer */}
      <Animated.View
        style={[
          styles.svgWrap,
          animateSpinBack && spinBackDegrees !== 0 ? { transform: [{ rotate }] } : null,
        ]}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {blocks.map((block, index) => {
            const x = offsetX + (block.x - minX) * cell;
            const y = offsetY + (block.y - minY) * cell;
            const fill = theme[BLOCK_PALETTE[block.colorIndex % BLOCK_PALETTE.length]];
            const cx = x + tile / 2;
            const cy = y + tile / 2;
            const studRadius = Math.max(4, (tile - bevel * 2) * 0.36);

            return (
              <G key={index} testID={testId(GAME_ID, kind, 'block', String(index))}>
                {/* Deep isometric drop shadow */}
                <Rect
                  x={x + 2}
                  y={y + 3}
                  width={tile}
                  height={tile}
                  rx={rx}
                  fill="rgba(0,0,0,0.42)"
                />
                {/* Main sculptural tile body */}
                <Rect x={x} y={y} width={tile} height={tile} rx={rx} fill={fill} />
                {/* Sunlit top-left isometric bevel facets */}
                <Polygon
                  points={`${x + rx * 0.6},${y} ${x + tile - rx * 0.6},${y} ${x + tile - bevel},${y + bevel} ${x + bevel},${y + bevel}`}
                  fill="rgba(255,255,255,0.44)"
                />
                <Polygon
                  points={`${x},${y + rx * 0.6} ${x + bevel},${y + bevel} ${x + bevel},${y + tile - bevel} ${x},${y + tile - rx * 0.6}`}
                  fill="rgba(255,255,255,0.26)"
                />
                {/* Deep bottom-right sculptural shadow facets */}
                <Polygon
                  points={`${x + bevel},${y + tile - bevel} ${x + tile - bevel},${y + tile - bevel} ${x + tile - rx * 0.6},${y + tile} ${x + rx * 0.6},${y + tile}`}
                  fill="rgba(0,0,0,0.36)"
                />
                <Polygon
                  points={`${x + tile - bevel},${y + bevel} ${x + tile},${y + rx * 0.6} ${x + tile},${y + tile - rx * 0.6} ${x + tile - bevel},${y + tile - bevel}`}
                  fill="rgba(0,0,0,0.24)"
                />
                {/* Crisp sunlit specular top-left rim */}
                <Path
                  d={`M ${x + bevel} ${y + tile - bevel} V ${y + bevel} H ${x + tile - bevel}`}
                  fill="none"
                  stroke="rgba(255,255,255,0.32)"
                  strokeWidth={1}
                />
                {/* Subtle tactile inner stud medallion */}
                <Circle
                  cx={cx}
                  cy={cy + 0.6}
                  r={studRadius}
                  fill="rgba(0,0,0,0.16)"
                />
                <Circle
                  cx={cx}
                  cy={cy}
                  r={studRadius}
                  fill="rgba(255,255,255,0.12)"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth={0.8}
                />
                {/* CVD-safe geometric inner motif */}
                {renderMotif(block.colorIndex, cx, cy, tile, motifInk)}
              </G>
            );
          })}
        </Svg>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  canvas: {
    borderWidth: 1.5,
    borderRadius: Radii.large,
    overflow: 'hidden',
  },
  svgWrap: {
    flex: 1,
  },
});
