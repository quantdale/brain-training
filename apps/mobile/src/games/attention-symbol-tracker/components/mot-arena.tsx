/**
 * MotArena — SVG Multiple-Object Tracking (MOT) arena for Symbol Tracker.
 *
 * Renders all token orbs moving smoothly along their deterministic seeded
 * trajectories inside a crisp theme-native Atelier canvas:
 * - During the initial cue beat (`progress < CUE_HOLD_FRACTION`), tracked orbs
 *   display a luminous highlight halo so the player locks onto them.
 * - During the tracking phase (`progress >= CUE_HOLD_FRACTION`), the highlight
 *   fades off and all orbs glide smoothly with wall bounces & collision
 *   separation (or smooth linear steps when `reducedMotion` is enabled).
 */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Rect, Text as SvgText } from 'react-native-svg';

import { Radii } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import {
  CUE_HOLD_FRACTION,
  ORB_RADIUS,
  sampleMotPosition,
  type MotOrbTrajectory,
} from '../mot';
import { trackerSymbolById } from '../symbols';

const ARENA_VIEWBOX = 300;

export interface MotArenaProps {
  readonly trajectories: readonly MotOrbTrajectory[];
  /** Normalized progress across the observe window, in [0, 1]. */
  readonly progress: number;
  /** Uses smooth direct linear steps instead of bouncing paths. */
  readonly reducedMotion: boolean;
  /** Semantic testID of the arena container (preserves `observe-board`). */
  readonly testID: string;
}

export const MotArena = memo(function MotArena({
  trajectories,
  progress,
  reducedMotion,
  testID,
}: MotArenaProps) {
  const theme = useTheme();
  const clamped = Math.min(1, Math.max(0, progress));
  const highlighting = clamped < CUE_HOLD_FRACTION;
  const motionProgress = highlighting
    ? 0
    : (clamped - CUE_HOLD_FRACTION) / (1 - CUE_HOLD_FRACTION);

  const orbPixelRadius = ORB_RADIUS * ARENA_VIEWBOX;

  return (
    <View
      style={[
        styles.frame,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
      testID={testID}
      accessibilityLabel={
        highlighting
          ? 'Multiple-object tracking arena: memorizing highlighted targets'
          : 'Multiple-object tracking arena: orbs in motion'
      }>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${ARENA_VIEWBOX} ${ARENA_VIEWBOX}`}
        importantForAccessibility="no-hide-descendants">
        {/* Subtle inner track border */}
        <Rect
          x={4}
          y={4}
          width={ARENA_VIEWBOX - 8}
          height={ARENA_VIEWBOX - 8}
          rx={14}
          fill={theme.surface}
          stroke={theme.border}
          strokeWidth={1.5}
        />
        {trajectories.map((traj) => {
          const pos = sampleMotPosition(traj, motionProgress, reducedMotion);
          const cx = pos.x * ARENA_VIEWBOX;
          const cy = pos.y * ARENA_VIEWBOX;
          const symbol = trackerSymbolById(traj.symbolId);
          const isCue = highlighting && traj.tracked;
          return (
            <G key={traj.symbolId}>
              {isCue ? (
                <Circle
                  cx={cx}
                  cy={cy}
                  r={orbPixelRadius + 5}
                  fill={theme.attentionSoft}
                  stroke={theme.attention}
                  strokeWidth={2.5}
                />
              ) : null}
              <Circle
                cx={cx}
                cy={cy}
                r={orbPixelRadius}
                fill={isCue ? theme.attention : theme.backgroundElement}
                stroke={isCue ? theme.attention : theme.border}
                strokeWidth={2}
              />
              <SvgText
                x={cx}
                y={cy + 7}
                fontSize={18}
                fontWeight="700"
                fill={isCue ? theme.attentionOn : symbol.color}
                textAnchor="middle">
                {symbol.glyph}
              </SvgText>
            </G>
          );
        })}
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    aspectRatio: 1,
    maxWidth: 340,
    alignSelf: 'center',
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
});
