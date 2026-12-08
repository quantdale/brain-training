/**
 * Compass / heading rendering for the Spatial Coordinate Turn game.
 *
 * `CompassView` draws a heading as a compass face: a ring with a rotated needle
 * (a plain rotated `View`, no Skia) plus the direction glyph + label.
 * `OptionArrow` / `OptionCoord` render one answer option. Distinct glyphs AND
 * text labels are used (never colour alone) so the options are distinguishable
 * and the accessibility labels never disclose the correct answer.
 *
 * Plain Views/Text only. Static rotations (transform rotate to a fixed angle)
 * are used, not animations — there is nothing to guard behind reduced-motion.
 */
import { AppIcon } from '@/components/ui/app-icon';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Text as SvgText } from 'react-native-svg';

import { testId } from '@/sdk';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import type { Command, Coord, Dir } from '../types';

/** Unicode arrow glyph per heading (inherently encodes direction). */
export const DIR_ARROW: Readonly<Record<Dir, string>> = {
  N: '↑',
  NE: '↗',
  E: '→',
  SE: '↘',
  S: '↓',
  SW: '↙',
  W: '←',
  NW: '↖',
};

/** Short text label per heading (also the accessible label stem). */
export const DIR_LABEL: Readonly<Record<Dir, string>> = {
  N: 'N',
  NE: 'NE',
  E: 'E',
  SE: 'SE',
  S: 'S',
  SW: 'SW',
  W: 'W',
  NW: 'NW',
};

/** Heading → clockwise angle in degrees (N = 0, E = 90, …). */
const DIR_ANGLE: Readonly<Record<Dir, number>> = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
};

/** Human-readable label for a command. */
export function commandLabel(command: Command, directions: 4 | 8 = 4): string {
  switch (command.type) {
    case 'left':
      return `Turn left ${360 / directions}°`;
    case 'right':
      return `Turn right ${360 / directions}°`;
    case 'about':
      return 'Turn around 180°';
    case 'forward':
      return `Move forward ${command.steps ?? 1}`;
    case 'back':
      return `Move back ${command.steps ?? 1}`;
  }
}

export interface CompassViewProps {
  readonly heading: Dir;
  readonly testID: string;
  /** Diameter in px (default 96). */
  readonly size?: number;
}

/** A crisp SVG compass rose showing a single heading. */
export function CompassView({ heading, testID, size = 112 }: CompassViewProps) {
  const theme = useTheme();
  const angle = DIR_ANGLE[heading];
  const half = size / 2;
  const ringR = half - 6;
  const cardinalOuter = ringR - 2;
  const cardinalInner = ringR - 9;
  const interInner = ringR - 6;
  const labelR = ringR - 17;
  const needleLen = ringR * 0.54;
  const tailLen = ringR * 0.24;
  const needleHalfW = Math.max(4, size * 0.048);

  const ticks = [0, 45, 90, 135, 180, 225, 270, 315];

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Heading ${DIR_LABEL[heading]}`}
      style={[styles.compass, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Outer compass bezel */}
        <Circle
          cx={half}
          cy={half}
          r={ringR}
          fill={theme.surface}
          stroke={theme.border}
          strokeWidth={2}
        />
        {/* Inner decorative rose ring */}
        <Circle
          cx={half}
          cy={half}
          r={ringR * 0.62}
          fill="none"
          stroke={theme.border}
          strokeWidth={1}
          strokeDasharray="3 3"
          opacity={0.5}
        />
        {/* 8-point compass ticks */}
        {ticks.map((deg) => {
          const rad = ((deg - 90) * Math.PI) / 180;
          const isCardinal = deg % 90 === 0;
          const inner = isCardinal ? cardinalInner : interInner;
          return (
            <Line
              key={deg}
              x1={half + Math.cos(rad) * inner}
              y1={half + Math.sin(rad) * inner}
              x2={half + Math.cos(rad) * cardinalOuter}
              y2={half + Math.sin(rad) * cardinalOuter}
              stroke={isCardinal ? theme.text : theme.textSecondary}
              strokeWidth={isCardinal ? 2 : 1.25}
              strokeLinecap="round"
            />
          );
        })}
        {/* Cardinal labels */}
        <SvgText
          x={half}
          y={half - labelR + 4}
          fontSize={11}
          fontWeight="700"
          fill={theme.spatial}
          textAnchor="middle">
          N
        </SvgText>
        <SvgText
          x={half + labelR}
          y={half + 4}
          fontSize={10}
          fontWeight="700"
          fill={theme.textSecondary}
          textAnchor="middle">
          E
        </SvgText>
        <SvgText
          x={half}
          y={half + labelR + 4}
          fontSize={10}
          fontWeight="700"
          fill={theme.textSecondary}
          textAnchor="middle">
          S
        </SvgText>
        <SvgText
          x={half - labelR}
          y={half + 4}
          fontSize={10}
          fontWeight="700"
          fill={theme.textSecondary}
          textAnchor="middle">
          W
        </SvgText>
        {/* Rotated directional needle */}
        <G transform={`rotate(${angle}, ${half}, ${half})`}>
          {/* Forward pointer */}
          <Polygon
            points={`${half},${half - needleLen} ${half + needleHalfW},${half} ${half - needleHalfW},${half}`}
            fill={theme.spatial}
          />
          {/* Subtle counter-tail */}
          <Polygon
            points={`${half},${half + tailLen} ${half + needleHalfW * 0.7},${half} ${half - needleHalfW * 0.7},${half}`}
            fill={theme.border}
          />
        </G>
        {/* Center pivot */}
        <Circle cx={half} cy={half} r={3.5} fill={theme.text} />
      </Svg>
    </View>
  );
}

export interface AxisPlaneViewProps {
  /** Starting coordinate (explicitly labeled `(0,0)` on standard position rounds). */
  readonly start: Coord;
  /** Optional revealed final coordinate shown on roundResult. */
  readonly revealPos?: Coord | null;
  readonly testID: string;
  /** Square canvas edge length in px (default 148). */
  readonly size?: number;
}

/** Explicit `(0,0)` labeled Cartesian axis plane for Expert position rounds. */
export function AxisPlaneView({
  start,
  revealPos = null,
  testID,
  size = 148,
}: AxisPlaneViewProps) {
  const theme = useTheme();
  const pad = 20;
  const inner = size - pad * 2;
  const half = size / 2;
  const maxExtent = Math.max(
    3,
    Math.abs(start.x) + 1,
    Math.abs(start.y) + 1,
    revealPos ? Math.abs(revealPos.x) + 1 : 0,
    revealPos ? Math.abs(revealPos.y) + 1 : 0,
  );
  const step = inner / (maxExtent * 2);
  const toSvgX = (x: number) => half + x * step;
  const toSvgY = (y: number) => half - y * step;

  const gridLines: number[] = [];
  for (let v = -maxExtent; v <= maxExtent; v += 1) {
    gridLines.push(v);
  }

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Coordinate plane starting at (${start.x}, ${start.y}). North is +Y, East is +X.`}
      style={[
        styles.axisPlane,
        { width: size, height: size, borderColor: theme.border, backgroundColor: theme.surface },
      ]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Subtle integer gridlines */}
        {gridLines.map((v) => {
          if (v === 0) return null;
          const x = toSvgX(v);
          const y = toSvgY(v);
          return (
            <G key={v}>
              <Line x1={x} y1={pad} x2={x} y2={size - pad} stroke={theme.border} strokeWidth={0.75} opacity={0.45} />
              <Line x1={pad} y1={y} x2={size - pad} y2={y} stroke={theme.border} strokeWidth={0.75} opacity={0.45} />
            </G>
          );
        })}
        {/* Primary X and Y axes */}
        <Line x1={pad} y1={half} x2={size - pad} y2={half} stroke={theme.textSecondary} strokeWidth={1.6} />
        <Line x1={half} y1={pad} x2={half} y2={size - pad} stroke={theme.textSecondary} strokeWidth={1.6} />
        {/* Axis direction labels */}
        <SvgText x={half} y={pad - 5} fontSize={10} fontWeight="700" fill={theme.spatial} textAnchor="middle">
          +Y (N)
        </SvgText>
        <SvgText x={size - pad + 2} y={half + 3} fontSize={9} fontWeight="700" fill={theme.textSecondary} textAnchor="start">
          +X
        </SvgText>
        {/* Origin / start dot and explicit (0,0) label */}
        <Circle cx={toSvgX(start.x)} cy={toSvgY(start.y)} r={4.5} fill={theme.spatial} />
        <SvgText
          x={toSvgX(start.x) + 7}
          y={toSvgY(start.y) + 12}
          fontSize={10}
          fontWeight="700"
          fill={theme.text}
          textAnchor="start">
          {`(${start.x},${start.y})`}
        </SvgText>
        {/* Optional revealed destination marker */}
        {revealPos !== null ? (
          <G>
            <Circle
              cx={toSvgX(revealPos.x)}
              cy={toSvgY(revealPos.y)}
              r={5}
              fill={theme.success}
              stroke={theme.surface}
              strokeWidth={1.5}
            />
          </G>
        ) : null}
      </Svg>
    </View>
  );
}

export interface CommandListProps {
  readonly commands: readonly Command[];
  /** One turn advances one heading in the active direction set. */
  readonly directions?: 4 | 8;
  readonly testID: string;
}

/** Readable vertical list of the command sequence. */
export function CommandList({ commands, directions = 4, testID }: CommandListProps) {
  return (
    <View style={styles.commandList} testID={testID}>
      {commands.map((command, i) => (
        <ThemedText
          key={i}
          type="bodyLarge"
          testID={testId(GAME_ID, 'command', String(i))}>
          {`${i + 1}. ${commandLabel(command, directions)}`}
        </ThemedText>
      ))}
    </View>
  );
}

export interface OptionArrowProps {
  readonly dir: Dir;
  readonly index: number;
  readonly selected: boolean;
  readonly correct: boolean;
  readonly disabled?: boolean;
  readonly onPress?: () => void;
}

/** One heading answer option: a circular button with arrow glyph + label. */
export function OptionArrow({ dir, index, selected, correct, disabled = false, onPress }: OptionArrowProps) {
  const theme = useTheme();
  // Verdicts change fill AND border AND glyph, never colour alone
  // (PATTERNS-PLAY 6, spatial-transform-match canary): the correct option
  // gets a success-soft fill plus a ✓ badge, the wrong pick a danger-soft
  // fill plus a ✕ badge. Badges are decorative for assistive tech; the
  // button's accessibility label carries the verdict in words. Both states
  // stay visible together on the round result.
  const isWrongPick = selected && !correct;
  const verdictIcon = correct ? 'check' : isWrongPick ? 'close' : null;
  const backgroundColor = correct
    ? theme.successSoft
    : isWrongPick
      ? theme.dangerSoft
      : undefined;
  const borderColor = correct
    ? theme.success
    : isWrongPick
      ? theme.danger
      : theme.border;

  return (
    <Pressable
      testID={testId(GAME_ID, 'option', String(index))}
      accessibilityRole="button"
      accessibilityLabel={
        correct
          ? `Direction ${DIR_LABEL[dir]}, correct`
          : isWrongPick
            ? `Direction ${DIR_LABEL[dir]}, wrong pick`
            : `Direction ${DIR_LABEL[dir]}`
      }
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor,
          borderColor,
          borderWidth: verdictIcon !== null ? 3 : 2,
          opacity: pressed || disabled ? 0.8 : 1,
        },
      ]}>
      <ThemedText type="headline" style={{ color: theme.text }}>
        {DIR_ARROW[dir]}
      </ThemedText>
      <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
        {DIR_LABEL[dir]}
      </ThemedText>
      {verdictIcon !== null ? (
        <View
          testID={testId(GAME_ID, 'option-verdict', String(index))}
          style={[
            styles.verdict,
            { backgroundColor: correct ? theme.success : theme.danger },
          ]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={verdictIcon} color={correct ? theme.successOn : theme.dangerOn} size={16} />
        </View>
      ) : null}
    </Pressable>
  );
}

export interface OptionCoordProps {
  readonly coord: Coord;
  readonly index: number;
  readonly selected: boolean;
  readonly correct: boolean;
  readonly disabled?: boolean;
  readonly onPress?: () => void;
}

/** One position answer option: a button with an (x, y) coordinate label. */
export function OptionCoord({ coord, index, selected, correct, disabled = false, onPress }: OptionCoordProps) {
  const theme = useTheme();
  const isWrongPick = selected && !correct;
  const verdictIcon = correct ? 'check' : isWrongPick ? 'close' : null;
  const backgroundColor = correct
    ? theme.successSoft
    : isWrongPick
      ? theme.dangerSoft
      : undefined;
  const borderColor = correct
    ? theme.success
    : isWrongPick
      ? theme.danger
      : theme.border;
  const label = `x ${coord.x}, y ${coord.y}`;

  return (
    <Pressable
      testID={testId(GAME_ID, 'option', String(index))}
      accessibilityRole="button"
      accessibilityLabel={
        correct
          ? `Coordinate ${label}, correct`
          : isWrongPick
            ? `Coordinate ${label}, wrong pick`
            : `Coordinate ${label}`
      }
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.optionCoord,
        {
          backgroundColor,
          borderColor,
          borderWidth: verdictIcon !== null ? 3 : 2,
          opacity: pressed || disabled ? 0.8 : 1,
        },
      ]}>
      <ThemedText type="bodyLarge" style={{ color: theme.text }}>
        {`(${coord.x}, ${coord.y})`}
      </ThemedText>
      {verdictIcon !== null ? (
        <View
          testID={testId(GAME_ID, 'option-verdict', String(index))}
          style={[
            styles.verdict,
            { backgroundColor: correct ? theme.success : theme.danger },
          ]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={verdictIcon} color={correct ? theme.successOn : theme.dangerOn} size={16} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  compass: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  axisPlane: {
    borderWidth: 1.5,
    borderRadius: Radii.medium,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  commandList: {
    gap: Spacing.one,
  },
  // Minimum 44px touch target per platform accessibility guidance.
  option: {
    width: 72,
    height: 72,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: Radii.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.half,
  },
  optionCoord: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.three,
    borderRadius: Radii.medium,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdict: {
    position: 'absolute',
    top: Spacing.one,
    right: Spacing.one,
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
