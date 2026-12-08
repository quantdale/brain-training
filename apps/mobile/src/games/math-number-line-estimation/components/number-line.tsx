/**
 * NumberLine — the playfield for the Number Line Estimation game.
 *
 * Renders a crisp SVG horizontal ruler with labeled endpoints, optional
 * unlabeled decile ticks (hidden on Hard/Expert), and a numeric target. The
 * target position is revealed only after submission alongside an animated
 * shaded tolerance band.
 *
 * The player taps or drags horizontally along the ruler to scrub a floating
 * loupe pin above the thumb, or uses coarse (±10% of range) and fine (±1% of
 * range) accessible step controls. No live percentage readout is ever shown
 * during play (AT-01).
 *
 * Geometry is pure and exported (`valueToFraction` / `fractionToValue` /
 * `snapToValue`) so tests can verify the mapping without rendering.
 *
 * Resolved frame (PATTERNS-PLAY 6): the flag (target) stays visible alongside
 * the tolerance band and the player's estimate renders beside it as a verdict
 * marker — a verdict-family disc (shape + fill) with a ✓/✕ glyph, so the two
 * positions never read apart by colour alone. Timeouts show no marker (no
 * estimate was made).
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { G, Line, Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';

import { canonicalClamp01, testId } from '@/sdk';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { GameButton } from '@/components/game-ui';

import { GAME_ID } from '../types';
import type { RoundOutcome } from '../types';

/** Coarse accessible step: ±10% of the number line range (PR-19). */
export const COARSE_STEP_FRACTION = 0.1;

/** Fine accessible step: ±1% of the number line range (PR-19). */
export const FINE_STEP_FRACTION = 0.01;

const REVEAL_BAND_DURATION_MS = 220;

/**
 * Clamp a fraction into [0, 1] — delegates to the canonical SDK helper so
 * non-finite input collapses to 0 instead of propagating NaN (066
 * single-source contract; R2 residual).
 */
export function clamp01(value: number): number {
  return canonicalClamp01(value);
}

/** Map a value onto the [0, 1] fraction of the line it sits at. */
export function valueToFraction(value: number, lineMin: number, lineMax: number): number {
  const span = lineMax - lineMin;
  if (span <= 0) return 0;
  return clamp01((value - lineMin) / span);
}

/**
 * Map a tap fraction back to a value. The result is NOT rounded here — use
 * `snapToValue` so the rounding policy has exactly one definition.
 */
export function fractionToValue(fraction: number, lineMin: number, lineMax: number): number {
  const span = lineMax - lineMin;
  return lineMin + clamp01(fraction) * span;
}

/** Snap a raw (possibly fractional) value to the nearest integer in range. */
export function snapToValue(value: number, lineMin: number, lineMax: number): number {
  const snapped = Math.round(value);
  return Math.min(lineMax, Math.max(lineMin, snapped));
}

export interface NumberLineProps {
  readonly lineMin: number;
  readonly lineMax: number;
  /** Numeric target value; its position stays hidden until feedback. */
  readonly target: number;
  /** Submit handler receiving the committed snapped integer estimate. */
  readonly onEstimate: (value: number) => void;
  /** Disabled while paused / outside the estimating phase. */
  readonly disabled?: boolean;
  /**
   * Player's snapped estimate; rendered as a verdict marker next to the flag
   * in the resolved frame. Null (or omitted) means no estimate was made
   * (timeout) — only the flag shows.
   */
  readonly estimate?: number | null;
  /**
   * Resolved outcome from the reducer. When set, the line is a read-only
   * verdict frame: the target flag and tolerance band are revealed and the
   * estimate marker carries the verdict. Null while the round is open.
   */
  readonly outcome?: RoundOutcome | null;
  /**
   * Injectable line width for deterministic tests; when omitted the width is
   * measured via onLayout (production path).
   */
  readonly width?: number;
  /**
   * Whether to show unlabeled decile ticks on the SVG ruler. Hidden on
   * Hard/Expert so players rely on pure magnitude interpolation (AT-01).
   */
  readonly showTicks?: boolean;
  /**
   * Hit tolerance as a percent of the line span. Rendered as an animated
   * shaded band around the target only after submission (`resolved`).
   */
  readonly tolerancePct?: number;
}

export function NumberLine({
  lineMin,
  lineMax,
  target,
  onEstimate,
  disabled = false,
  estimate = null,
  outcome = null,
  width,
  showTicks = true,
  tolerancePct,
}: NumberLineProps) {
  const theme = useTheme();
  const { reduceAnimations } = useReducedMotionSetting();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [draftFraction, setDraftFraction] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [committed, setCommitted] = useState(false);
  const committedRef = useRef(false);
  const lineWidth = width ?? measuredWidth;
  const resolved = outcome !== null;
  const locked = disabled || resolved || committed;

  // Refs for direct horizontal drag/pan scrubbing (event-handler only).
  const touchStartXRef = useRef(0);
  const dragOriginXRef = useRef(0);
  const dragStartFractionRef = useRef(0.5);

  // Animated reveal for the shaded tolerance band (respects reduced motion).
  const [bandAnim] = useState(() => new Animated.Value(resolved && reduceAnimations ? 1 : 0));
  useEffect(() => {
    if (!resolved) {
      bandAnim.setValue(0);
      return;
    }
    if (reduceAnimations) {
      bandAnim.setValue(1);
      return;
    }
    bandAnim.setValue(0);
    const anim = Animated.timing(bandAnim, {
      toValue: 1,
      duration: REVEAL_BAND_DURATION_MS,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [resolved, reduceAnimations, bandAnim]);

  const adjustPosition = (direction: -1 | 1, stepSize: number = FINE_STEP_FRACTION) => {
    if (locked || committedRef.current) return;
    setDraftFraction((previous) =>
      clamp01(Number(((previous ?? 0.5) + direction * stepSize).toFixed(6))),
    );
  };

  const commitEstimate = () => {
    if (locked || committedRef.current || draftFraction === null) return;
    committedRef.current = true;
    setCommitted(true);
    setIsDragging(false);
    onEstimate(snapToValue(fractionToValue(draftFraction, lineMin, lineMax), lineMin, lineMax));
  };

  const handlePress = (locationX: number | undefined) => {
    if (
      locked ||
      committedRef.current ||
      lineWidth <= 0 ||
      locationX === undefined ||
      !Number.isFinite(locationX)
    ) {
      return;
    }
    setDraftFraction(clamp01(locationX / lineWidth));
  };

  const deciles = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const flagFraction = valueToFraction(target, lineMin, lineMax);
  const draftSliderNow = Math.round((draftFraction ?? 0.5) * 100);
  const estimateFraction =
    estimate !== null ? valueToFraction(estimate, lineMin, lineMax) : null;
  const markerFill =
    outcome === 'hit' ? theme.success : outcome === 'miss' ? theme.danger : null;
  const markerOn =
    outcome === 'hit' ? theme.successOn : outcome === 'miss' ? theme.dangerOn : null;
  const markerIcon = outcome === 'hit' ? 'check' : outcome === 'miss' ? 'close' : null;
  const trackBorder =
    outcome === 'hit'
      ? theme.success
      : outcome === 'miss'
        ? theme.danger
        : outcome === 'timeout'
          ? theme.warning
          : null;

  const hasToleranceBand =
    resolved && tolerancePct !== undefined && Number.isFinite(tolerancePct) && tolerancePct > 0;
  const bandStart = hasToleranceBand ? clamp01(flagFraction - tolerancePct / 100) : 0;
  const bandEnd = hasToleranceBand ? clamp01(flagFraction + tolerancePct / 100) : 0;

  const accessibilityLabel = resolved
    ? outcome === 'hit'
      ? `Correct: the target was at ${target}; you estimated ${estimate}.`
      : outcome === 'miss'
        ? `Too far off: the target was at ${target}; you estimated ${estimate}.`
        : `Timed out: the target was at ${target}; no estimate was made.`
    : `Target ${target}. Number line from ${lineMin} to ${lineMax}. Choose where the target belongs, then submit your estimate.`;

  return (
    <View style={styles.wrap} testID={testId(GAME_ID, 'number-line-wrap')}>
      <View style={styles.targetRow}>
        <ThemedText type="small" themeColor="textSecondary">
          Place this number
        </ThemedText>
        <ThemedText type="headline" themeColor="text" testID={testId(GAME_ID, 'target-value')}>
          {target}
        </ThemedText>
      </View>

      <View style={styles.labelsRow}>
        <Text
          style={[styles.label, { color: theme.textSecondary }]}
          testID={testId(GAME_ID, 'line-label-min')}>
          {lineMin}
        </Text>
        <Text
          style={[styles.label, { color: theme.textSecondary }]}
          testID={testId(GAME_ID, 'line-label-max')}>
          {lineMax}
        </Text>
      </View>

      {/* Floating loupe pin above the thumb during live placement (no numeric/percent spoiler). */}
      {!resolved ? (
        <View style={styles.loupeTrack} pointerEvents="none">
          {draftFraction !== null ? (
            <View
              testID={testId(GAME_ID, 'line-loupe')}
              style={[
                styles.loupePin,
                {
                  left: `${draftFraction * 100}%`,
                  transform: [{ translateX: -12 }, { translateY: isDragging ? -4 : 0 }],
                },
              ]}>
              <Svg width={24} height={24} viewBox="0 0 24 24">
                <Path
                  d="M12 2C7.58 2 4 5.58 4 10c0 5.25 8 12 8 12s8-6.75 8-12c0-4.42-3.58-8-8-8z"
                  fill={theme.math}
                />
                <Path
                  d="M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"
                  fill={theme.surface}
                />
              </Svg>
            </View>
          ) : null}
        </View>
      ) : null}

      <View
        onTouchStart={(evt) => {
          touchStartXRef.current = evt.nativeEvent.pageX;
        }}
        onStartShouldSetResponder={() => false}
        onMoveShouldSetResponder={(evt) =>
          !locked &&
          !committedRef.current &&
          lineWidth > 0 &&
          Math.abs(evt.nativeEvent.pageX - touchStartXRef.current) > 4
        }
        onResponderGrant={(evt) => {
          if (locked || committedRef.current || lineWidth <= 0) return;
          dragOriginXRef.current = evt.nativeEvent.pageX;
          const locX = evt.nativeEvent.locationX;
          const start =
            typeof locX === 'number' && Number.isFinite(locX)
              ? clamp01(locX / lineWidth)
              : (draftFraction ?? 0.5);
          dragStartFractionRef.current = start;
          setIsDragging(true);
          setDraftFraction(start);
        }}
        onResponderMove={(evt) => {
          if (locked || committedRef.current || lineWidth <= 0) return;
          const dx = evt.nativeEvent.pageX - dragOriginXRef.current;
          setDraftFraction(clamp01(dragStartFractionRef.current + dx / lineWidth));
        }}
        onResponderRelease={() => setIsDragging(false)}
        onResponderTerminate={() => setIsDragging(false)}>
        <Pressable
          testID={testId(GAME_ID, 'number-line')}
          accessibilityLabel={accessibilityLabel}
          accessibilityRole={resolved ? 'text' : 'adjustable'}
          accessibilityHint={
            resolved
              ? undefined
              : 'Tap or drag the line, or use the coarse and fine step buttons. Then choose Submit estimate.'
          }
          accessibilityValue={
            resolved
              ? undefined
              : {
                  min: 0,
                  max: 100,
                  now: draftSliderNow,
                  text:
                    draftFraction === null
                      ? 'No position selected. Adjust from the midpoint.'
                      : 'Position placed on the line.',
                }
          }
          accessibilityActions={
            resolved
              ? undefined
              : [
                  { name: 'increment', label: 'Move right fine' },
                  { name: 'decrement', label: 'Move left fine' },
                  { name: 'incrementCoarse', label: 'Move right coarse' },
                  { name: 'decrementCoarse', label: 'Move left coarse' },
                  { name: 'activate', label: 'Submit estimate' },
                ]
          }
          onAccessibilityAction={(event) => {
            const name = event.nativeEvent.actionName;
            if (name === 'increment') adjustPosition(1, FINE_STEP_FRACTION);
            if (name === 'decrement') adjustPosition(-1, FINE_STEP_FRACTION);
            if (name === 'incrementCoarse') adjustPosition(1, COARSE_STEP_FRACTION);
            if (name === 'decrementCoarse') adjustPosition(-1, COARSE_STEP_FRACTION);
            if (name === 'activate') commitEstimate();
          }}
          disabled={locked}
          onPress={(event) => handlePress(event.nativeEvent.locationX)}
          onLayout={(event) => {
            if (width === undefined) {
              setMeasuredWidth(event.nativeEvent.layout.width);
            }
          }}
          hitSlop={8}
          style={({ pressed }) => [
            styles.lineTrack,
            {
              backgroundColor: theme.surface,
              opacity: disabled && !resolved ? 0.5 : pressed && !resolved ? 0.9 : 1,
              borderColor: trackBorder ?? theme.border,
              borderWidth: trackBorder !== null ? 2 : 1,
            },
          ]}>
          {/* Crisp SVG ruler rail + endpoint caps + optional decile ticks. */}
          <Svg
            width="100%"
            height={48}
            viewBox="0 0 1000 48"
            preserveAspectRatio="none"
            style={styles.svgLayer}
            pointerEvents="none">
            <Line
              x1={0}
              y1={24}
              x2={1000}
              y2={24}
              stroke={theme.textSecondary}
              strokeWidth={2}
              strokeOpacity={0.6}
            />
            <Line
              x1={2}
              y1={8}
              x2={2}
              y2={40}
              stroke={theme.textSecondary}
              strokeWidth={3}
            />
            <Line
              x1={998}
              y1={8}
              x2={998}
              y2={40}
              stroke={theme.textSecondary}
              strokeWidth={3}
            />
            {showTicks ? (
              <G testID={testId(GAME_ID, 'ruler-ticks')}>
                {deciles.map((d) => {
                  const x = d * 100;
                  const isMidpoint = d === 5;
                  return (
                    <Line
                      key={d}
                      x1={x}
                      y1={isMidpoint ? 12 : 17}
                      x2={x}
                      y2={isMidpoint ? 36 : 31}
                      stroke={theme.textSecondary}
                      strokeWidth={isMidpoint ? 2 : 1.5}
                      strokeOpacity={isMidpoint ? 0.8 : 0.55}
                    />
                  );
                })}
              </G>
            ) : null}
          </Svg>

          {/* Animated shaded tolerance band — mounts only on reveal. */}
          {hasToleranceBand ? (
            <Animated.View
              pointerEvents="none"
              testID={testId(GAME_ID, 'tolerance-band')}
              style={[
                styles.toleranceBand,
                {
                  left: `${bandStart * 100}%`,
                  width: `${(bandEnd - bandStart) * 100}%`,
                  backgroundColor: theme.math,
                  opacity: bandAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, 0.24],
                  }),
                  transform: [{ scaleX: bandAnim }],
                },
              ]}
            />
          ) : null}

          {/* This is the answer position. It must never mount during play. */}
          {resolved ? (
            <View
              pointerEvents="none"
              testID={testId(GAME_ID, 'line-flag')}
              style={[styles.flag, { left: `${flagFraction * 100}%`, backgroundColor: theme.math }]}
            />
          ) : null}

          {!resolved && draftFraction !== null ? (
            <View
              pointerEvents="none"
              testID={testId(GAME_ID, 'line-selection')}
              style={[
                styles.selection,
                {
                  left: `${draftFraction * 100}%`,
                  borderColor: theme.math,
                  backgroundColor: theme.surface,
                },
              ]}
            />
          ) : null}

          {resolved &&
          estimateFraction !== null &&
          markerFill !== null &&
          markerOn !== null &&
          markerIcon !== null ? (
            <View
              pointerEvents="none"
              testID={testId(GAME_ID, 'line-guess')}
              style={[
                styles.guess,
                {
                  left: `${estimateFraction * 100}%`,
                  backgroundColor: markerFill,
                },
              ]}
              importantForAccessibility="no-hide-descendants">
              <AppIcon
                name={markerIcon}
                size={16}
                color={markerOn}
                testID={`status-icon-${markerIcon}`}
              />
            </View>
          ) : null}
        </Pressable>
      </View>

      {!resolved ? (
        <>
          <ThemedText
            type="small"
            themeColor="textSecondary"
            testID={testId(GAME_ID, 'selection-status')}>
            {draftFraction === null
              ? 'Tap or drag the line, then submit.'
              : 'Position placed — adjust or submit.'}
          </ThemedText>
          <View style={styles.controls}>
            <GameButton
              small
              variant="secondary"
              label="« Far left"
              testID={testId(GAME_ID, 'estimate-decrease-coarse')}
              onPress={() => adjustPosition(-1, COARSE_STEP_FRACTION)}
              disabled={locked || draftFraction === 0}
              style={styles.stepControl}
            />
            <GameButton
              small
              variant="secondary"
              label="‹ Left"
              testID={testId(GAME_ID, 'estimate-decrease')}
              onPress={() => adjustPosition(-1, FINE_STEP_FRACTION)}
              disabled={locked || draftFraction === 0}
              style={styles.stepControl}
            />
            <GameButton
              small
              variant="secondary"
              label="Right ›"
              testID={testId(GAME_ID, 'estimate-increase')}
              onPress={() => adjustPosition(1, FINE_STEP_FRACTION)}
              disabled={locked || draftFraction === 1}
              style={styles.stepControl}
            />
            <GameButton
              small
              variant="secondary"
              label="Far right »"
              testID={testId(GAME_ID, 'estimate-increase-coarse')}
              onPress={() => adjustPosition(1, COARSE_STEP_FRACTION)}
              disabled={locked || draftFraction === 1}
              style={styles.stepControl}
            />
            <GameButton
              label="Submit estimate"
              testID={testId(GAME_ID, 'submit-estimate')}
              onPress={commitEstimate}
              disabled={locked || draftFraction === null}
              style={styles.control}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.one,
    // Must span its container: inside the centered feedback card this wrapper
    // would otherwise shrink-wrap to its content and collapse the line track
    // (absolute-positioned children add no intrinsic width) — device-captured
    // defect where the resolved number line rendered as a ~60px pill.
    alignSelf: 'stretch',
  },
  targetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  loupeTrack: {
    height: 24,
    position: 'relative',
  },
  loupePin: {
    position: 'absolute',
    top: 0,
    width: 24,
    height: 24,
  },
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  stepControl: {
    flexGrow: 1,
    minWidth: 72,
  },
  control: {
    flexGrow: 1,
    maxWidth: '100%',
    minWidth: 120,
  },
  labelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  lineTrack: {
    height: 48,
    borderRadius: 8,
    overflow: 'hidden',
  },
  svgLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  toleranceBand: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
  flag: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    width: 3,
    borderRadius: 2,
  },
  selection: {
    position: 'absolute',
    top: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 3,
    transform: [{ translateX: -14 }],
  },
  // Estimate marker: a verdict-family disc (shape + fill + glyph) centred on
  // the tapped position. The bar flag and the disc read apart by shape, so
  // the two positions never differ by colour alone. `translateX` centres the
  // 28 dp disc on the fraction (half its width).
  guess: {
    position: 'absolute',
    top: 10,
    width: 28,
    height: 28,
    borderRadius: Radii.pill,
    transform: [{ translateX: -14 }],
    alignItems: 'center',
    justifyContent: 'center',
  },
});
