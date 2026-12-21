/**
 * BlockShape — Clean Architectural Stone & Slate Polyomino Card for Mental Rotation.
 *
 * Renders each polyomino on a crisp 1px hairline card with a subtle drafting
 * dot grid. Each block is rendered as a matte architectural stone/slate tile
 * with restrained edge shading and a high-contrast CVD-safe white geometric
 * motif.
 *
 * On verdict reveal (`animateSpinBack`), the candidate smoothly spins back to
 * align with the target using React Native's `Animated` API, respecting
 * `usePrefersReducedMotion()` and `useNativeDriver: Platform.OS !== 'web'`.
 */
import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Rect } from 'react-native-svg';

import { useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { ThemeColor } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { Block } from '../types';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Palette slots for block colors; length must equal `BLOCK_COLOR_COUNT`. */
export const BLOCK_PALETTE: readonly ThemeColor[] = ['accent', 'success', 'warning', 'danger'];

/** Accessible motif labels paired 1-to-1 with `BLOCK_PALETTE` for CVD safety. */
export const BLOCK_MOTIF_LABELS: readonly string[] = ['dot', 'diamond', 'bars', 'cross'];

interface SculptedBlockSwatch {
  readonly face: string;
  readonly edge: string;
  readonly rim: string;
}

/** Architectural stone & slate block palette (Light). */
const LIGHT_BLOCK_SWATCHES: readonly SculptedBlockSwatch[] = [
  { face: '#4B5C9E', edge: '#38467A', rim: 'rgba(255, 255, 255, 0.28)' }, // Architectural Slate Indigo
  { face: '#B85A68', edge: '#91424F', rim: 'rgba(255, 255, 255, 0.28)' }, // Dusty Terracotta Rose
  { face: '#2E7D63', edge: '#205C48', rim: 'rgba(255, 255, 255, 0.28)' }, // Mineral Sage
  { face: '#B57435', edge: '#8C5623', rim: 'rgba(255, 255, 255, 0.32)' }, // Warm Sandstone Ochre
];

/** Architectural stone & slate block palette (Dark). */
const DARK_BLOCK_SWATCHES: readonly SculptedBlockSwatch[] = [
  { face: '#6A7EC4', edge: '#475794', rim: 'rgba(255, 255, 255, 0.26)' }, // Muted Slate Blue
  { face: '#C9707D', edge: '#994D59', rim: 'rgba(255, 255, 255, 0.26)' }, // Warm Clay Rose
  { face: '#4E9E83', edge: '#34735D', rim: 'rgba(255, 255, 255, 0.26)' }, // Muted Celadon Sage
  { face: '#C98F55', edge: '#996838', rim: 'rgba(255, 255, 255, 0.28)' }, // Muted Ochre Stone
];

/** Legacy default canvas size constant (kept exported for compatibility). */
export const SHAPE_CANVAS = 180;

/**
 * Compute a responsive square canvas size so Target and Candidate tablets fit
 * side-by-side above the fold on 360×640 through tablet viewports.
 */
export function responsiveShapeCanvasSize(windowWidth: number, chromeBudget = 118): number {
  const usable = Math.min(windowWidth, 560) - chromeBudget;
  return Math.max(112, Math.min(180, Math.floor(usable / 2)));
}

/** Max block cell size in px (shapes with few blocks don't become huge tiles). */
const MAX_CELL = 44;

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
  size,
  spinBackDegrees = 0,
  animateSpinBack = false,
}: BlockShapeProps) {
  const t = useBrioTheme();
  const { width: windowWidth } = useWindowDimensions();
  const resolvedSize = size ?? responsiveShapeCanvasSize(windowWidth);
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
      useNativeDriver: USE_NATIVE_DRIVER,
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
  const pad = Math.max(8, Math.round(resolvedSize * 0.07));
  const cell = Math.min(MAX_CELL, Math.floor((resolvedSize - 2 * pad) / Math.max(spanX, spanY)));
  const tile = Math.max(12, cell - CELL_GAP);
  const offsetX = (resolvedSize - spanX * cell) / 2 + CELL_GAP / 2;
  const offsetY = (resolvedSize - spanY * cell) / 2 + CELL_GAP / 2 - 1;
  const rx = Math.min(7, Math.round(tile * 0.18));
  const extrudeY = 1.5;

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
  const dotStep = resolvedSize / (dotGridCount + 1);
  const half = resolvedSize / 2;

  return (
    <View
      style={[
        styles.canvas,
        {
          width: resolvedSize,
          height: resolvedSize,
          backgroundColor: t.surface,
          borderColor: kind === 'target' ? spatial.softBorder : t.border,
        },
      ]}
      testID={testId(GAME_ID, kind, 'shape')}
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}>
      {/* Subtle architectural drafting dot grid + origin pip */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width={resolvedSize} height={resolvedSize} viewBox={`0 0 ${resolvedSize} ${resolvedSize}`}>
          {Array.from({ length: dotGridCount }, (_, row) =>
            Array.from({ length: dotGridCount }, (_, col) => (
              <Circle
                key={`dot-${row}-${col}`}
                cx={Math.round((col + 1) * dotStep)}
                cy={Math.round((row + 1) * dotStep)}
                r={1}
                fill={spatial.accent}
                fillOpacity={t.dark ? 0.2 : 0.15}
              />
            )),
          )}
          <Circle
            cx={half}
            cy={half}
            r={2}
            fill={spatial.accent}
            fillOpacity={t.dark ? 0.36 : 0.26}
          />
        </Svg>
      </View>

      {/* Clean architectural stone/slate polyomino layer */}
      <Animated.View
        style={[
          styles.svgWrap,
          animateSpinBack && spinBackDegrees !== 0 ? { transform: [{ rotate }] } : null,
        ]}>
        <Svg width={resolvedSize} height={resolvedSize} viewBox={`0 0 ${resolvedSize} ${resolvedSize}`}>
          {blocks.map((block, index) => {
            const x = offsetX + (block.x - minX) * cell;
            const y = offsetY + (block.y - minY) * cell;
            const swatch = swatches[block.colorIndex % swatches.length];
            const cx = x + tile / 2;
            const cy = y + tile / 2;

            return (
              <G key={index} testID={testId(GAME_ID, kind, 'block', String(index))}>
                {/* Subtle architectural bottom edge */}
                <Rect
                  x={x}
                  y={y + extrudeY}
                  width={tile}
                  height={tile}
                  rx={rx}
                  fill={swatch.edge}
                />
                {/* Crisp matte stone tile face */}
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
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  svgWrap: {
    flex: 1,
  },
});
