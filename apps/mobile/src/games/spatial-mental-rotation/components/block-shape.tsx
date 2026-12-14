/**
 * BlockShape — BRIO Monument-Valley × Brilliant 3D Tactile Spatial Block Card.
 *
 * Renders each polyomino on a crisp Daylight Studio / Midnight Arcade tactile
 * card (`borderBottomWidth: 4`) with a whisper-subtle geometric dot grid.
 * Each block is sculpted as a beveled 3D-shaded royal-indigo / coral / emerald /
 * amber tile with crisp top highlight, extruded 3D base pedestal, bottom facet
 * shade, and a high-contrast CVD-safe white geometric motif so blocks pop off
 * the card cleanly in both Light and Dark themes.
 *
 * On verdict reveal (`animateSpinBack`), the candidate smoothly spins back to
 * align with the target using React Native's `Animated` API, respecting
 * `usePrefersReducedMotion()`.
 */
import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';

import { hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { ThemeColor } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { Block } from '../types';

/** Palette slots for block colors; length must equal `BLOCK_COLOR_COUNT`. */
export const BLOCK_PALETTE: readonly ThemeColor[] = ['accent', 'success', 'warning', 'danger'];

/** Accessible motif labels paired 1-to-1 with `BLOCK_PALETTE` for CVD safety. */
export const BLOCK_MOTIF_LABELS: readonly string[] = ['dot', 'diamond', 'bars', 'cross'];

interface SculptedBlockSwatch {
  readonly face: string;
  readonly baseLip: string;
  readonly rim: string;
}

/** Monument-Valley × Brilliant 3D block palette (Daylight Studio). */
const LIGHT_BLOCK_SWATCHES: readonly SculptedBlockSwatch[] = [
  { face: '#4F46E5', baseLip: '#312E81', rim: 'rgba(255, 255, 255, 0.42)' }, // Royal Indigo
  { face: '#FF4D6D', baseLip: '#BE123C', rim: 'rgba(255, 255, 255, 0.42)' }, // Vibrant Coral
  { face: '#10B981', baseLip: '#047857', rim: 'rgba(255, 255, 255, 0.42)' }, // Mint Jade
  { face: '#F59E0B', baseLip: '#B45309', rim: 'rgba(255, 255, 255, 0.48)' }, // Sunburst Amber
];

/** Monument-Valley × Brilliant 3D block palette (Midnight Arcade). */
const DARK_BLOCK_SWATCHES: readonly SculptedBlockSwatch[] = [
  { face: '#6366F1', baseLip: '#3730A3', rim: 'rgba(255, 255, 255, 0.46)' }, // Electric Indigo
  { face: '#FF5C7C', baseLip: '#B81D40', rim: 'rgba(255, 255, 255, 0.46)' }, // Radiant Coral
  { face: '#2DD4A0', baseLip: '#058C60', rim: 'rgba(255, 255, 255, 0.46)' }, // Luminous Mint
  { face: '#FFB020', baseLip: '#B46900', rim: 'rgba(255, 255, 255, 0.50)' }, // Golden Amber
];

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
  const r = Math.max(3, tileSize * 0.16);
  const strokeW = Math.max(1.8, tileSize * 0.085);
  switch (colorIndex % 4) {
    case 0:
      return <Circle cx={cx} cy={cy} r={r} fill={ink} />;
    case 1: {
      const d = r * 1.25;
      const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
      return <Polygon points={pts} fill={ink} />;
    }
    case 2: {
      const halfW = r * 1.18;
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
  const t = useBrioTheme();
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
  const offsetY = (size - spanY * cell) / 2 + CELL_GAP / 2 - 1;
  const rx = Math.min(8, Math.round(tile * 0.2));
  const bevel = Math.max(3, Math.round(tile * 0.14));
  const extrudeY = Math.max(2.5, Math.round(tile * 0.08));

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

  const spatial = t.domains.spatial;
  const swatches = t.dark ? DARK_BLOCK_SWATCHES : LIGHT_BLOCK_SWATCHES;
  const motifInk = '#FFFFFF';
  const dotGridCount = 7;
  const dotStep = size / (dotGridCount + 1);
  const half = size / 2;

  return (
    <View
      style={[
        styles.canvas,
        {
          width: size,
          height: size,
          backgroundColor: t.surface,
          borderColor: kind === 'target' ? spatial.softBorder : t.border,
          borderBottomColor:
            kind === 'target'
              ? t.dark
                ? '#111530'
                : hexAlpha(spatial.accent, 0.36)
              : t.cardLip,
        },
      ]}
      testID={testId(GAME_ID, kind, 'shape')}
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}>
      {/* Crisp top studio card sheen */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.topSheen,
          {
            backgroundColor:
              kind === 'target'
                ? hexAlpha(spatial.accent, t.dark ? 0.45 : 0.35)
                : t.dark
                  ? 'rgba(255, 255, 255, 0.08)'
                  : 'rgba(255, 255, 255, 0.9)',
          },
        ]}
      />

      {/* Crisp Monument-Valley architectural drafting dot grid + origin pip */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {Array.from({ length: dotGridCount }, (_, row) =>
            Array.from({ length: dotGridCount }, (_, col) => (
              <Circle
                key={`dot-${row}-${col}`}
                cx={Math.round((col + 1) * dotStep)}
                cy={Math.round((row + 1) * dotStep)}
                r={1.15}
                fill={spatial.accent}
                fillOpacity={t.dark ? 0.24 : 0.18}
              />
            )),
          )}
          <Circle
            cx={half}
            cy={half}
            r={2.2}
            fill={spatial.accent}
            fillOpacity={t.dark ? 0.45 : 0.32}
          />
        </Svg>
      </View>

      {/* Beveled 3D-shaded sculpted geometric polyomino layer */}
      <Animated.View
        style={[
          styles.svgWrap,
          animateSpinBack && spinBackDegrees !== 0 ? { transform: [{ rotate }] } : null,
        ]}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {blocks.map((block, index) => {
            const x = offsetX + (block.x - minX) * cell;
            const y = offsetY + (block.y - minY) * cell;
            const swatch = swatches[block.colorIndex % swatches.length];
            const cx = x + tile / 2;
            const cy = y + tile / 2;
            const innerInset = bevel;

            return (
              <G key={index} testID={testId(GAME_ID, kind, 'block', String(index))}>
                {/* Soft grounded drop shadow */}
                <Rect
                  x={x + 1}
                  y={y + extrudeY + 2}
                  width={tile}
                  height={tile}
                  rx={rx}
                  fill={t.dark ? 'rgba(5, 8, 22, 0.56)' : 'rgba(28, 36, 72, 0.16)'}
                />
                {/* Physical 3D extruded bottom base pedestal */}
                <Rect
                  x={x}
                  y={y + extrudeY}
                  width={tile}
                  height={tile}
                  rx={rx}
                  fill={swatch.baseLip}
                />
                {/* Crisp sculpted block top face */}
                <Rect
                  x={x}
                  y={y}
                  width={tile}
                  height={tile}
                  rx={rx}
                  fill={swatch.face}
                  stroke={swatch.rim}
                  strokeWidth={1}
                />
                {/* Crisp top highlight bevel facet */}
                <Polygon
                  points={`${x + rx * 0.5},${y + 0.6} ${x + tile - rx * 0.5},${y + 0.6} ${x + tile - innerInset},${y + innerInset} ${x + innerInset},${y + innerInset}`}
                  fill="rgba(255, 255, 255, 0.38)"
                />
                {/* Left light-catching bevel facet */}
                <Polygon
                  points={`${x + 0.6},${y + rx * 0.5} ${x + innerInset},${y + innerInset} ${x + innerInset},${y + tile - innerInset} ${x + 0.6},${y + tile - rx * 0.5}`}
                  fill="rgba(255, 255, 255, 0.18)"
                />
                {/* Bottom shaded facet */}
                <Polygon
                  points={`${x + innerInset},${y + tile - innerInset} ${x + tile - innerInset},${y + tile - innerInset} ${x + tile - rx * 0.5},${y + tile - 0.6} ${x + rx * 0.5},${y + tile - 0.6}`}
                  fill="rgba(0, 0, 0, 0.24)"
                />
                {/* Right shaded facet */}
                <Polygon
                  points={`${x + tile - innerInset},${y + innerInset} ${x + tile - 0.6},${y + rx * 0.5} ${x + tile - 0.6},${y + tile - rx * 0.5} ${x + tile - innerInset},${y + tile - innerInset}`}
                  fill="rgba(0, 0, 0, 0.14)"
                />
                {/* Inner top-left specular crease */}
                <Path
                  d={`M ${x + innerInset} ${y + tile - innerInset} V ${y + innerInset} H ${x + tile - innerInset}`}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.58)"
                  strokeWidth={1}
                />
                {/* CVD-safe crisp white geometric motif */}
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
    position: 'relative',
    borderWidth: 1.5,
    borderBottomWidth: 4,
    borderRadius: 24,
    overflow: 'hidden',
  },
  topSheen: {
    position: 'absolute',
    top: 1,
    left: 22,
    right: 22,
    height: 2,
    borderRadius: 99,
    zIndex: 2,
  },
  svgWrap: {
    flex: 1,
  },
});
