/**
 * Playfield — the Tap Rush tap surface.
 *
 * A square field hosting the current target (Go-orb or X-decoy) with an
 * embedded shrinking SVG radial countdown halo directly around the target.
 *
 * - Physical 44dp edge clearance: `clampTargetToArena` enforces
 *   `max(radiusPx, 22dp) / arenaWidth` so edge targets never clip.
 * - Low-latency input: `onPressIn` triggers immediately on finger-down, with
 *   a deduplicated `onPress` fallback for keyboard/screen-reader/test events.
 * - Accessible Grid Mode (PR-19): when a screen reader is active, switches to
 *   a focusable 3×3 or 4×4 discrete cell grid with clear row/column/stimulus
 *   labels so TalkBack/VoiceOver players can play fairly.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { canonicalClamp01, systemClock, testId } from '@/sdk';
import type { Clock } from '@/sdk';

import { clampTargetToArena, targetDiameter, validFieldGeometry } from '../geometry';
import { GAME_ID } from '../types';
import type { FieldGeometry, TargetPosition } from '../types';

const HALO_PADDING = 14;
const HALO_STROKE_WIDTH = 3.5;
const HALO_TICK_MS = 32;
const DEFAULT_GRID_GEOMETRY: FieldGeometry = { width: 320, height: 320 };

export interface PlayfieldProps {
  /** The live target, or null (round transition / idle). */
  target: TargetPosition | null;
  /** Target radius as a fraction of the field width. */
  radius: number;
  disabled?: boolean;
  /** Semantic testID of the field. */
  testID: string;
  /** Semantic testID of the target marker (defaults to `GAME_ID.target`). */
  targetTestID?: string;
  /** Monotonic deadline for the embedded radial halo (optional). */
  deadlineMs?: number | null;
  /** Total response window for the embedded radial halo (optional). */
  windowMs?: number;
  /** Clock used to sample remaining halo fraction. */
  clock?: Clock;
  /** When true (screen reader active), renders a focusable discrete cell grid. */
  accessibleGridMode?: boolean;
  /** Grid dimension in accessible grid mode (3 for 3×3, 4 for 4×4). */
  gridSize?: 3 | 4;
  /** Called once valid field layout geometry is measured. */
  onLayoutReady?: (geometry: FieldGeometry) => void;
  /** Stable tap handler (memoized field skips re-renders). */
  onTap: (x: number, y: number, geometry: FieldGeometry) => void;
}

/** Map a normalized target position to a deterministic discrete grid cell. */
export function targetToGridCell(
  target: TargetPosition,
  gridSize: 3 | 4,
): { readonly row: number; readonly col: number } {
  const col = Math.min(gridSize - 1, Math.max(0, Math.floor(target.x * gridSize)));
  const row = Math.min(gridSize - 1, Math.max(0, Math.floor(target.y * gridSize)));
  return { row, col };
}

export const Playfield = memo(function Playfield({
  target,
  radius,
  disabled = false,
  testID,
  targetTestID = testId(GAME_ID, 'target'),
  deadlineMs = null,
  windowMs = 0,
  clock = systemClock,
  accessibleGridMode = false,
  gridSize = 3,
  onLayoutReady,
  onTap,
}: PlayfieldProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [geometry, setGeometry] = useState<FieldGeometry>({ width: 0, height: 0 });
  const pressInHandledRef = useRef(false);

  const [haloProgress, setHaloProgress] = useState(1);

  useEffect(() => {
    if (
      target === null ||
      disabled ||
      reducedMotion ||
      deadlineMs === null ||
      windowMs <= 0
    ) {
      setHaloProgress(1);
      return;
    }
    const sample = () => {
      setHaloProgress(canonicalClamp01((deadlineMs - clock.now()) / windowMs));
    };
    sample();
    const interval = setInterval(sample, HALO_TICK_MS);
    return () => clearInterval(interval);
  }, [target, disabled, reducedMotion, deadlineMs, windowMs, clock]);

  const handleLayout = (event: { nativeEvent: { layout: FieldGeometry } }) => {
    const { width, height } = event.nativeEvent.layout;
    const next: FieldGeometry = { width, height };
    setGeometry(next);
    if (validFieldGeometry(next)) {
      onLayoutReady?.(next);
    }
  };

  const dispatchCanvasTap = (event: {
    nativeEvent: { locationX: number; locationY: number };
  }) => {
    if (!validFieldGeometry(geometry) || target === null || disabled) {
      return;
    }
    const x = Math.min(1, Math.max(0, event.nativeEvent.locationX / geometry.width));
    const y = Math.min(1, Math.max(0, event.nativeEvent.locationY / geometry.height));
    onTap(x, y, geometry);
  };

  const handlePressIn = (event: {
    nativeEvent: { locationX: number; locationY: number };
  }) => {
    pressInHandledRef.current = true;
    dispatchCanvasTap(event);
  };

  const handlePress = (event: {
    nativeEvent: { locationX: number; locationY: number };
  }) => {
    if (pressInHandledRef.current) {
      pressInHandledRef.current = false;
      return;
    }
    dispatchCanvasTap(event);
  };

  if (accessibleGridMode) {
    const activeCell = target !== null ? targetToGridCell(target, gridSize) : null;
    const isDecoy = target?.kind === 'decoy';
    const effectiveGeometry = validFieldGeometry(geometry) ? geometry : DEFAULT_GRID_GEOMETRY;

    const handleCellPress = (row: number, col: number) => {
      if (disabled || target === null || activeCell === null) {
        return;
      }
      if (row === activeCell.row && col === activeCell.col) {
        onTap(target.x, target.y, effectiveGeometry);
      } else {
        // Compute a point guaranteed outside the target's circle in the opposite corner.
        const missX = target.x > 0.5 ? 0.05 : 0.95;
        const missY = target.y > 0.5 ? 0.05 : 0.95;
        onTap(missX, missY, effectiveGeometry);
      }
    };

    const announcement =
      activeCell === null
        ? ''
        : isDecoy
          ? `Decoy X at row ${activeCell.row + 1}, column ${activeCell.col + 1}. Hold off.`
          : `Target at row ${activeCell.row + 1}, column ${activeCell.col + 1}. Tap now.`;

    return (
      <View
        testID={testID}
        onLayout={handleLayout}
        style={[
          styles.gridField,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}>
        {announcement.length > 0 ? (
          <View accessibilityLiveRegion="polite" testID={testId(GAME_ID, 'grid-announcement')}>
            <ThemedText type="small" themeColor="textSecondary">
              {announcement}
            </ThemedText>
          </View>
        ) : null}
        <View style={styles.gridRows}>
          {Array.from({ length: gridSize }, (_, row) => (
            <View key={row} style={styles.gridRow}>
              {Array.from({ length: gridSize }, (_, col) => {
                const isTargetCell =
                  activeCell !== null && activeCell.row === row && activeCell.col === col;
                const cellLabel = isTargetCell
                  ? isDecoy
                    ? `Row ${row + 1}, Column ${col + 1}: Decoy X — do not tap`
                    : `Row ${row + 1}, Column ${col + 1}: Target — tap now`
                  : `Row ${row + 1}, Column ${col + 1}: Empty`;
                return (
                  <Pressable
                    key={`${row}-${col}`}
                    testID={testId(GAME_ID, 'grid-cell', `${row}-${col}`)}
                    accessibilityRole="button"
                    accessibilityLabel={cellLabel}
                    accessibilityState={{ disabled, selected: isTargetCell }}
                    disabled={disabled}
                    onPress={() => handleCellPress(row, col)}
                    style={({ pressed }) => [
                      styles.gridCell,
                      {
                        backgroundColor: isTargetCell
                          ? isDecoy
                            ? theme.dangerSoft
                            : theme.speed
                          : theme.background,
                        borderColor: isTargetCell
                          ? isDecoy
                            ? theme.danger
                            : theme.speed
                          : theme.borderStrong,
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}>
                    {isTargetCell ? (
                      isDecoy ? (
                        <AppIcon
                          name="close"
                          size={22}
                          color={theme.danger}
                          testID={testId(GAME_ID, 'decoy-icon-close')}
                        />
                      ) : (
                        <View
                          testID={targetTestID}
                          style={[styles.gridOrbDot, { backgroundColor: theme.ctaPrimaryOn }]}
                        />
                      )
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    );
  }

  const diameter = targetDiameter(radius, geometry.width);
  const displayTarget = target !== null ? clampTargetToArena(target, radius, geometry) : null;
  const isDecoy = displayTarget?.kind === 'decoy';
  const haloSize = diameter + HALO_PADDING;
  const haloRadius = (haloSize - HALO_STROKE_WIDTH) / 2;
  const haloCircumference = 2 * Math.PI * haloRadius;
  const haloDashOffset = haloCircumference * (1 - haloProgress);
  const haloStrokeColor = isDecoy ? theme.danger : theme.speed;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={
        isDecoy
          ? 'Decoy X is visible — hold off until it disappears'
          : 'Tap the glowing target before it disappears'
      }
      accessibilityState={{ disabled }}
      disabled={disabled}
      onLayout={handleLayout}
      onPressIn={handlePressIn}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.field,
        { backgroundColor: theme.surface, borderColor: theme.border },
        pressed && styles.pressed,
      ]}>
      {displayTarget !== null ? (
        <>
          <View
            testID={`${targetTestID}.halo`}
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.haloWrapper,
              {
                left: `${displayTarget.x * 100}%`,
                top: `${displayTarget.y * 100}%`,
                width: haloSize,
                height: haloSize,
              },
            ]}>
            <Svg width={haloSize} height={haloSize}>
              <Circle
                cx={haloSize / 2}
                cy={haloSize / 2}
                r={haloRadius}
                stroke={theme.border}
                strokeWidth={HALO_STROKE_WIDTH}
                fill="none"
                opacity={0.45}
              />
              <Circle
                cx={haloSize / 2}
                cy={haloSize / 2}
                r={haloRadius}
                stroke={haloStrokeColor}
                strokeWidth={HALO_STROKE_WIDTH}
                fill="none"
                strokeDasharray={haloCircumference}
                strokeDashoffset={haloDashOffset}
                strokeLinecap="round"
                transform={`rotate(-90 ${haloSize / 2} ${haloSize / 2})`}
              />
            </Svg>
          </View>
          <View
            testID={targetTestID}
            accessibilityLabel={isDecoy ? 'Decoy X — do not tap' : 'Target'}
            accessible
            // The target is a visual marker, not a control: without this, Android
            // hit-tests the tap onto this child and reports locationX/Y relative
            // to it, so the field's normalized hit test computed from those
            // coordinates misses every on-target tap (device-proven defect).
            pointerEvents="none"
            style={[
              styles.target,
              isDecoy ? styles.decoyTarget : styles.goTarget,
              {
                left: `${displayTarget.x * 100}%`,
                top: `${displayTarget.y * 100}%`,
                width: diameter,
                height: diameter,
                backgroundColor: isDecoy ? theme.dangerSoft : theme.speed,
                borderColor: isDecoy ? theme.danger : 'transparent',
              },
            ]}>
            {isDecoy ? (
              <AppIcon
                name="close"
                size={Math.max(20, Math.round(diameter * 0.5))}
                color={theme.danger}
                testID={testId(GAME_ID, 'decoy-icon-close')}
              />
            ) : (
              <View style={[styles.goInnerDot, { backgroundColor: theme.ctaPrimaryOn }]} />
            )}
          </View>
        </>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  field: {
    alignSelf: 'stretch',
    aspectRatio: 1,
    minHeight: MIN_TOUCH_TARGET,
    maxWidth: '100%',
    borderRadius: Radii.large,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.92,
  },
  haloWrapper: {
    position: 'absolute',
    transform: [{ translateX: '-50%' }, { translateY: '-50%' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  target: {
    position: 'absolute',
    aspectRatio: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateX: '-50%' }, { translateY: '-50%' }],
  },
  goTarget: {
    borderRadius: Radii.pill,
  },
  decoyTarget: {
    borderRadius: Radii.medium,
    borderWidth: 3,
  },
  goInnerDot: {
    width: 10,
    height: 10,
    borderRadius: Radii.pill,
    opacity: 0.85,
  },
  gridField: {
    alignSelf: 'stretch',
    borderRadius: Radii.large,
    borderWidth: 1.5,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  gridRows: {
    gap: Spacing.two,
  },
  gridRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  gridCell: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: 56,
    borderRadius: Radii.medium,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridOrbDot: {
    width: 14,
    height: 14,
    borderRadius: Radii.pill,
  },
});
