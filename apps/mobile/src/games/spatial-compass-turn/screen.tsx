/**
 * Bearing Drift (`spatial-compass-turn`) — Mental Compass-Heading Rotation screen.
 *
 * Escher Citadel brass compass rose aesthetic:
 *  - Sculpted SVG brass compass rose displays the starting needle locked on
 *    `startHeading` with zero animated rotation hints during active play.
 *  - Sequential turn-command chips (`90° CW ↻`, `45° CCW ↺`, `180° Flip ⇄`, ...)
 *    sit directly below the rose.
 *  - Clean 4×2 bearing keypad (`[N, NE, E, SE]` / `[S, SW, W, NW]`) with
 *    tactile 3D lips and `minHeight: Math.max(MIN_TOUCH_TARGET, 50)`.
 *  - On feedback, renders the emerald final-heading needle directly on the
 *    brass compass rose.
 */
import { ArrowRight, Check, Compass, Flame, Timer, X } from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameSession,
  useGameTimeout,
  type GameHostView,
} from '@/components/game-host';
import {
  persistStudioGameSession,
  type StudioSessionPersistence,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { ThemedText } from '@/components/themed-text';
import { useSafeBack } from '@/components/ui';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  parseGameDefinitionJson,
  systemClock,
  testId,
  type Clock,
  type GameScreenProps,
} from '@/sdk';

import {
  CARDINAL_HEADINGS,
  COMPASS_HEADINGS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TURN_45_CCW,
  TURN_90_CW,
  bearingDriftReducer,
  buildBearingDriftRound,
  compassHeadingToCartesian,
  computeSessionSummary,
  createInitialBearingDriftState,
  headingFullName,
  headingToDegrees,
  meanOf,
  type BearingDriftRound,
  type CompassHeading,
  type CompassTurn,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 520;
const MISS_FEEDBACK_MS = 920;
const BEARING_BUTTON_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 50);

const KEYPAD_ROW_TOP: readonly CompassHeading[] = ['N', 'NE', 'E', 'SE'];
const KEYPAD_ROW_BOTTOM: readonly CompassHeading[] = ['S', 'SW', 'W', 'NW'];

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface BearingDriftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type BearingTone = 'idle' | 'correct' | 'wrong' | 'hint';

function buildNeedlePolygon(
  cx: number,
  cy: number,
  heading: CompassHeading,
  tipLen: number,
  tailLen: number,
  halfWidth: number,
): string {
  const rad = (headingToDegrees(heading) * Math.PI) / 180;
  const ux = Math.sin(rad);
  const uy = -Math.cos(rad);
  const px = -uy;
  const py = ux;

  const tipX = cx + ux * tipLen;
  const tipY = cy + uy * tipLen;
  const tailX = cx - ux * tailLen;
  const tailY = cy - uy * tailLen;
  const leftX = cx + px * halfWidth;
  const leftY = cy + py * halfWidth;
  const rightX = cx - px * halfWidth;
  const rightY = cy - py * halfWidth;

  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${tailX.toFixed(1)},${tailY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`;
}

/**
 * Escher Citadel brass compass rose SVG with static starting needle and
 * post-answer emerald final-heading needle overlay.
 */
function CompassRoseSvg({
  size,
  startHeading,
  targetHeading,
  chosenHeading,
  feedbackKind,
  testIdPrefix,
  t,
}: {
  readonly size: number;
  readonly startHeading: CompassHeading;
  readonly targetHeading: CompassHeading;
  readonly chosenHeading: CompassHeading | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const cx = size / 2;
  const cy = size / 2;
  const bezelR = size * 0.365;
  const innerRingR = size * 0.275;
  const labelRingR = size * 0.445;

  const brassStroke = t.dark ? '#E6B85C' : '#A67223';
  const brassSoft = t.dark ? 'rgba(230, 184, 92, 0.26)' : 'rgba(166, 114, 35, 0.24)';
  const meridianStroke = t.dark ? 'rgba(155, 182, 255, 0.24)' : 'rgba(55, 72, 166, 0.18)';
  const rosePrimaryFill = t.dark ? 'rgba(230, 184, 92, 0.20)' : 'rgba(181, 122, 34, 0.16)';
  const roseSecondaryFill = t.dark ? 'rgba(129, 140, 248, 0.16)' : 'rgba(55, 72, 166, 0.11)';

  const startNeedleFill = t.dark ? '#F9C74F' : '#C97B08';
  const startNeedleStroke = t.dark ? '#FFF3CC' : '#7A4604';
  const startTip = useMemo(
    () => compassHeadingToCartesian(cx, cy, bezelR * 0.88, startHeading),
    [bezelR, cx, cy, startHeading],
  );
  const startPoly = useMemo(
    () => buildNeedlePolygon(cx, cy, startHeading, bezelR * 0.88, bezelR * 0.26, 6.2),
    [bezelR, cx, cy, startHeading],
  );

  const showFinalNeedle = feedbackKind !== null;
  const finalTip = useMemo(
    () => compassHeadingToCartesian(cx, cy, bezelR * 0.9, targetHeading),
    [bezelR, cx, cy, targetHeading],
  );
  const finalPoly = useMemo(
    () => buildNeedlePolygon(cx, cy, targetHeading, bezelR * 0.9, bezelR * 0.22, 5.8),
    [bezelR, cx, cy, targetHeading],
  );

  const showWrongMarker =
    feedbackKind === 'wrong' && chosenHeading !== null && chosenHeading !== targetHeading;
  const wrongTip = useMemo(
    () =>
      chosenHeading
        ? compassHeadingToCartesian(cx, cy, bezelR * 0.82, chosenHeading)
        : null,
    [bezelR, chosenHeading, cx, cy],
  );

  return (
    <View
      accessible
      accessibilityLabel={`Brass compass rose pointing ${headingFullName(startHeading)}`}
      style={{ width: size, height: size, position: 'relative' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Outer architectural brass bezel */}
        <Circle
          cx={cx}
          cy={cy}
          r={bezelR}
          fill={t.dark ? 'rgba(14, 23, 54, 0.72)' : 'rgba(255, 250, 239, 0.86)'}
          stroke={brassStroke}
          strokeWidth={2}
        />
        <Circle
          cx={cx}
          cy={cy}
          r={bezelR - 5}
          fill="none"
          stroke={brassSoft}
          strokeWidth={1}
        />
        <Circle
          cx={cx}
          cy={cy}
          r={innerRingR}
          fill="none"
          stroke={meridianStroke}
          strokeWidth={1}
          strokeDasharray="3 4"
        />

        {/* 8 compass spokes + ornamental star facets */}
        {COMPASS_HEADINGS.map((heading) => {
          const isCardinal = CARDINAL_HEADINGS.includes(heading);
          const facetPoly = buildNeedlePolygon(
            cx,
            cy,
            heading,
            isCardinal ? bezelR * 0.72 : bezelR * 0.52,
            0,
            isCardinal ? 5.5 : 3.6,
          );
          return (
            <Polygon
              key={`facet-${heading}`}
              points={facetPoly}
              fill={isCardinal ? rosePrimaryFill : roseSecondaryFill}
              stroke={isCardinal ? brassSoft : meridianStroke}
              strokeWidth={0.8}
            />
          );
        })}

        {COMPASS_HEADINGS.map((heading) => {
          const isCardinal = CARDINAL_HEADINGS.includes(heading);
          const outer = compassHeadingToCartesian(cx, cy, bezelR - 1, heading);
          const inner = compassHeadingToCartesian(cx, cy, bezelR - (isCardinal ? 9 : 6), heading);
          return (
            <Line
              key={`tick-${heading}`}
              x1={inner.x}
              y1={inner.y}
              x2={outer.x}
              y2={outer.y}
              stroke={isCardinal ? brassStroke : meridianStroke}
              strokeWidth={isCardinal ? 2 : 1.2}
              strokeLinecap="round"
            />
          );
        })}

        {/* Static starting heading needle (brass/amber, never animated as a hint) */}
        <Polygon
          points={startPoly}
          fill={startNeedleFill}
          fillOpacity={showFinalNeedle ? 0.45 : 0.96}
          stroke={startNeedleStroke}
          strokeOpacity={showFinalNeedle ? 0.5 : 0.9}
          strokeWidth={1.3}
        />
        <Circle
          cx={startTip.x}
          cy={startTip.y}
          r={3.2}
          fill={startNeedleStroke}
          fillOpacity={showFinalNeedle ? 0.45 : 1}
        />

        {/* Wrong guess marker on miss */}
        {showWrongMarker && wrongTip !== null ? (
          <>
            <Line
              x1={cx}
              y1={cy}
              x2={wrongTip.x}
              y2={wrongTip.y}
              stroke={t.coral}
              strokeWidth={2.4}
              strokeDasharray="4 3"
              strokeLinecap="round"
            />
            <Circle cx={wrongTip.x} cy={wrongTip.y} r={4} fill={t.coral} />
          </>
        ) : null}

        {/* Post-answer emerald final-heading needle */}
        {showFinalNeedle ? (
          <>
            <Line
              x1={cx}
              y1={cy}
              x2={finalTip.x}
              y2={finalTip.y}
              stroke={hexAlpha(t.mint, 0.36)}
              strokeWidth={9}
              strokeLinecap="round"
            />
            <Polygon
              points={finalPoly}
              fill={t.mint}
              stroke="#FFFFFF"
              strokeWidth={1.4}
            />
            <Circle cx={finalTip.x} cy={finalTip.y} r={3.6} fill="#FFFFFF" />
          </>
        ) : null}

        {/* Central brass pivot hub */}
        <Circle
          cx={cx}
          cy={cy}
          r={6}
          fill={showFinalNeedle ? t.mint : startNeedleFill}
          stroke="#FFFFFF"
          strokeWidth={1.8}
        />
      </Svg>

      {/* Crisp 8-point bearing labels around the rim */}
      {COMPASS_HEADINGS.map((heading) => {
        const pos = compassHeadingToCartesian(cx, cy, labelRingR, heading);
        const isCardinal = CARDINAL_HEADINGS.includes(heading);
        const isStart = heading === startHeading;
        const isTargetReveal = showFinalNeedle && heading === targetHeading;
        const isWrongReveal = showWrongMarker && heading === chosenHeading;

        const labelColor = isTargetReveal
          ? t.mint
          : isWrongReveal
            ? t.coral
            : isStart
              ? t.dark
                ? '#FFD166'
                : '#A35D00'
              : isCardinal
                ? t.ink
                : t.inkMuted;

        return (
          <View
            key={`rim-${heading}`}
            style={[
              styles.rimLabelBox,
              {
                left: pos.x - 14,
                top: pos.y - 10,
                pointerEvents: 'none',
              },
            ]}>
            <Text
              style={[
                isCardinal ? styles.rimLabelCardinal : styles.rimLabelIntercardinal,
                {
                  color: labelColor,
                  fontFamily: isCardinal ? BrioFonts.display : BrioFonts.monoBold,
                },
              ]}>
              {heading}
            </Text>
          </View>
        );
      })}

      {/* Semantic marker for emerald final-heading reveal in tests & a11y */}
      {showFinalNeedle ? (
        <View
          testID={testId(GAME_ID, testIdPrefix, 'final-needle-reveal')}
          style={[styles.finalNeedleBadge, { pointerEvents: 'none' }]}
          accessible
          accessibilityLabel={`Final heading ${headingFullName(targetHeading)}`}>
          <Text
            style={[
              styles.finalNeedleBadgeText,
              { backgroundColor: t.mint, fontFamily: BrioFonts.monoBold },
            ]}>
            {targetHeading}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Horizontal row of sequential turn-command pills (`90° CW ↻` → `45° CCW ↺`).
 */
function TurnCommandStrip({
  turns,
  testIdPrefix,
  t,
}: {
  readonly turns: readonly CompassTurn[];
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  return (
    <View
      testID={testId(GAME_ID, testIdPrefix, 'turn-chips')}
      style={styles.turnStripRow}>
      {turns.map((turn, idx) => {
        const chipBg =
          turn.direction === 'cw'
            ? t.dark
              ? 'rgba(245, 184, 46, 0.18)'
              : 'rgba(217, 134, 11, 0.14)'
            : turn.direction === 'ccw'
              ? t.dark
                ? 'rgba(99, 149, 255, 0.22)'
                : 'rgba(55, 72, 166, 0.12)'
              : t.dark
                ? 'rgba(167, 139, 250, 0.22)'
                : 'rgba(109, 40, 217, 0.11)';

        const chipBorder =
          turn.direction === 'cw'
            ? t.dark
              ? 'rgba(249, 199, 79, 0.52)'
              : 'rgba(181, 116, 7, 0.42)'
            : turn.direction === 'ccw'
              ? t.dark
                ? 'rgba(147, 197, 253, 0.50)'
                : 'rgba(55, 72, 166, 0.36)'
              : t.dark
                ? 'rgba(196, 181, 253, 0.50)'
                : 'rgba(109, 40, 217, 0.34)';

        const chipInk =
          turn.direction === 'cw'
            ? t.dark
              ? '#FFE08A'
              : '#854D0E'
            : turn.direction === 'ccw'
              ? t.dark
                ? '#BFDBFE'
                : '#1E3A8A'
              : t.dark
                ? '#DDD6FE'
                : '#5B21B6';

        return (
          <View key={`${turn.id}-${idx}`} style={styles.turnChipGroup}>
            {idx > 0 ? (
              <ArrowRight
                size={13}
                color={t.inkMuted}
                strokeWidth={2.5}
              />
            ) : null}
            <View
              testID={testId(GAME_ID, testIdPrefix, 'turn', String(idx))}
              accessible
              accessibilityLabel={`Turn ${idx + 1}: ${turn.accessibilityLabel}`}
              style={[
                styles.turnChip,
                {
                  backgroundColor: chipBg,
                  borderColor: chipBorder,
                },
              ]}>
              <Text
                style={[
                  styles.turnChipText,
                  { color: chipInk, fontFamily: BrioFonts.monoBold },
                ]}>
                {turn.label}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Escher Citadel compass blueprint stage housing the start header chip,
 * brass compass rose SVG, turn-command strip, and feedback pill.
 */
function CompassStage({
  round,
  feedbackKind,
  chosenHeading,
  pointsEarned,
  compact = false,
  testIdPrefix,
  t,
}: {
  readonly round: BearingDriftRound;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly chosenHeading: CompassHeading | null;
  readonly pointsEarned?: number;
  readonly compact?: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const roseSize = compact ? 154 : 182;

  const blueprintBg = t.dark ? '#10193A' : '#F8F1E5';
  const blueprintGrid = t.dark ? 'rgba(148, 178, 255, 0.11)' : 'rgba(65, 86, 155, 0.09)';
  const blueprintCorner = t.dark ? 'rgba(255, 212, 121, 0.48)' : 'rgba(164, 114, 52, 0.45)';

  const frameBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(155, 182, 255, 0.30)'
          : '#D7C09E';

  const frameLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#080D22'
          : '#BA9D77';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-compass' : 'compass-stage')}
      style={[
        styles.blueprintFrame,
        compact ? styles.blueprintFrameCompact : null,
        {
          backgroundColor: blueprintBg,
          borderColor: frameBorder,
          borderBottomColor: frameLip,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
        },
      ]}>
      {/* Escher Citadel blueprint grid backdrop */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" viewBox="0 0 300 260" preserveAspectRatio="none">
          <Rect x={0} y={0} width={300} height={260} fill={blueprintBg} />
          {[30, 60, 90, 120, 150, 180, 210, 240, 270].map((x) => (
            <Line
              key={`vx-${x}`}
              x1={x}
              y1={0}
              x2={x}
              y2={260}
              stroke={blueprintGrid}
              strokeWidth={1}
            />
          ))}
          {[26, 52, 78, 104, 130, 156, 182, 208, 234].map((y) => (
            <Line
              key={`hy-${y}`}
              x1={0}
              y1={y}
              x2={300}
              y2={y}
              stroke={blueprintGrid}
              strokeWidth={1}
            />
          ))}
          <Path d="M 12 24 L 12 12 L 24 12" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
          <Path d="M 276 12 L 288 12 L 288 24" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
          <Path d="M 12 236 L 12 248 L 24 248" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
          <Path d="M 276 248 L 288 248 L 288 236" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
        </Svg>
      </View>

      {/* Starting bearing badge */}
      <View style={[styles.startBadgeRow, { pointerEvents: 'none' }]}>
        <View
          testID={testId(GAME_ID, testIdPrefix, 'start-heading')}
          style={[
            styles.startBadge,
            {
              backgroundColor: t.dark
                ? 'rgba(24, 36, 77, 0.90)'
                : 'rgba(255, 250, 240, 0.94)',
              borderColor: t.dark ? 'rgba(255, 212, 121, 0.34)' : '#DFC7A2',
            },
          ]}>
          <Compass size={13} color={t.amber} strokeWidth={2.5} />
          <Text
            style={[
              styles.startBadgeText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            START · {round.startHeading}
          </Text>
        </View>
      </View>

      {/* Centered Brass Compass Rose */}
      <View style={styles.roseCenter}>
        <CompassRoseSvg
          size={roseSize}
          startHeading={round.startHeading}
          targetHeading={round.targetHeading}
          chosenHeading={chosenHeading}
          feedbackKind={feedbackKind}
          testIdPrefix={testIdPrefix}
          t={t}
        />
      </View>

      {/* Sequential Turn Chips */}
      <TurnCommandStrip turns={round.turns} testIdPrefix={testIdPrefix} t={t} />

      {/* Post-answer feedback pill */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.72)',
              },
            ]}>
            {feedbackKind === 'correct' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0} · ${round.targetHeading}`
                : feedbackKind === 'timeout'
                  ? `TIME'S UP · ${round.targetHeading}`
                  : `FINAL BEARING · ${round.targetHeading}`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function resolveKeyVisual(tone: BearingTone, isStart: boolean, t: BrioTheme) {
  if (tone === 'correct' || tone === 'hint') {
    return {
      bg: t.mint,
      border: hexAlpha('#FFFFFF', 0.45),
      lip: t.mintLip,
      ink: t.mintOn,
    };
  }
  if (tone === 'wrong') {
    return {
      bg: t.coral,
      border: hexAlpha('#FFFFFF', 0.45),
      lip: t.coralLip,
      ink: t.coralOn,
    };
  }
  if (isStart) {
    return t.dark
      ? {
          bg: '#232F5E',
          border: '#E6B85C',
          lip: '#111A3B',
          ink: '#FFE08A',
        }
      : {
          bg: '#FFF6E2',
          border: '#D99B38',
          lip: '#B37B22',
          ink: '#7A4604',
        };
  }
  if (t.dark) {
    return {
      bg: '#18244D',
      border: '#4A62B8',
      lip: '#0E1633',
      ink: '#EDF2FF',
    };
  }
  return {
    bg: '#FAF4EA',
    border: '#CEB692',
    lip: '#A98E67',
    ink: '#212D5E',
  };
}

/**
 * Single sculpted 3D compass bearing keycap (`minHeight >= 50`).
 */
function BearingKeyButton({
  heading,
  isStart,
  tone,
  disabled,
  reducedMotion,
  onPress,
  testID: buttonTestID,
  t,
}: {
  readonly heading: CompassHeading;
  readonly isStart: boolean;
  readonly tone: BearingTone;
  readonly disabled: boolean;
  readonly reducedMotion: boolean;
  readonly onPress: (heading: CompassHeading) => void;
  readonly testID: string;
  readonly t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const visual = useMemo(() => resolveKeyVisual(tone, isStart, t), [isStart, t, tone]);
  const isCardinal = CARDINAL_HEADINGS.includes(heading);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={headingFullName(heading)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) {
          pressY.setValue(0);
          return;
        }
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onPress(heading);
      }}
      style={styles.bearingPressable}>
      <Animated.View
        style={[
          styles.bearingKeyFace,
          {
            backgroundColor: visual.bg,
            borderColor: visual.border,
            borderBottomColor: visual.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          style={[
            isCardinal ? styles.bearingKeyTextCardinal : styles.bearingKeyTextIntercardinal,
            { color: visual.ink, fontFamily: BrioFonts.display },
          ]}>
          {heading}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Clean 4×2 bearing keypad (`[N, NE, E, SE]` / `[S, SW, W, NW]`).
 */
function BearingKeypad({
  round,
  onSelectHeading,
  disabled,
  chosenHeading,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  readonly round: BearingDriftRound;
  readonly onSelectHeading: (heading: CompassHeading) => void;
  readonly disabled: boolean;
  readonly chosenHeading: CompassHeading | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly reducedMotion: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const toneFor = (heading: CompassHeading): BearingTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return heading === round.targetHeading ? 'correct' : 'idle';
    }
    if (heading === chosenHeading) return 'wrong';
    if (heading === round.targetHeading) return 'hint';
    return 'idle';
  };

  return (
    <View style={styles.keypadWrap} testID={testId(GAME_ID, testIdPrefix, 'keypad')}>
      <View style={styles.keypadRow}>
        {KEYPAD_ROW_TOP.map((heading) => (
          <BearingKeyButton
            key={heading}
            heading={heading}
            isStart={heading === round.startHeading}
            tone={toneFor(heading)}
            disabled={disabled}
            reducedMotion={reducedMotion}
            onPress={onSelectHeading}
            testID={testId(GAME_ID, testIdPrefix, 'bearing', heading)}
            t={t}
          />
        ))}
      </View>
      <View style={styles.keypadRow}>
        {KEYPAD_ROW_BOTTOM.map((heading) => (
          <BearingKeyButton
            key={heading}
            heading={heading}
            isStart={heading === round.startHeading}
            tone={toneFor(heading)}
            disabled={disabled}
            reducedMotion={reducedMotion}
            onPress={onSelectHeading}
            testID={testId(GAME_ID, testIdPrefix, 'bearing', heading)}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`:
 *  - Step 0: Start `N`, turn `90° CW ↻` → tap `E`.
 *  - Step 1: Start `E`, turns `90° CW ↻` then `45° CCW ↺` → tap `SE`.
 */
function BearingDriftTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  readonly onComplete: () => void;
  readonly onSkip?: () => void;
  readonly reducedMotion: boolean;
  readonly t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{
    readonly heading: CompassHeading;
    readonly correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const round = buildBearingDriftRound({
        index: 0,
        startHeading: 'N',
        turns: [TURN_90_CW],
        timeLimitMs: 14000,
      });
      return {
        round,
        prompt: 'Start at N and rotate 90° clockwise. Tap the final bearing.',
      };
    }
    const round = buildBearingDriftRound({
      index: 1,
      startHeading: 'E',
      turns: [TURN_90_CW, TURN_45_CCW],
      timeLimitMs: 14000,
    });
    return {
      round,
      prompt: 'Chain turns in order: start at E, rotate 90° CW, then 45° CCW.',
    };
  }, [step]);

  const handleSelect = useCallback(
    (heading: CompassHeading) => {
      if (attempt?.correct) return;
      const correct = heading === demo.round.targetHeading;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ heading, correct });
    },
    [attempt?.correct, demo.round.targetHeading],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! Turning 90° clockwise from North lands on East.',
          actionLabel: 'Try Chained Turns',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'A 90° clockwise quarter-turn from N points right — tap E.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Spot on! E → 90° CW reaches S, then 45° CCW steps back to SE.',
        actionLabel: 'Start Navigating',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Step in order: E + 90° CW = S, then S − 45° CCW = SE.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <CompassStage
        round={demo.round}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        chosenHeading={attempt?.heading ?? null}
        pointsEarned={120}
        compact
        testIdPrefix="tutorial"
        t={t}
      />

      <BearingKeypad
        round={demo.round}
        onSelectHeading={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenHeading={attempt?.heading ?? null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function BearingDriftScreen(props: BearingDriftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    bearingDriftReducer,
    undefined,
    createInitialBearingDriftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof bearingDriftReducer>[1]) => {
    const current = stateRef.current;
    const next = bearingDriftReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'playing' || current.phase === 'feedback') && !current.paused;
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: BearingDriftRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 400,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, stageScale, state.phase, state.roundIndex]);

  useEffect(() => {
    if (
      state.phase !== 'feedback' ||
      !state.lastFeedback ||
      state.lastFeedback.kind === 'correct' ||
      reducedMotion
    ) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -7,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 60,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
        duration: 50,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, shakeX, state.lastFeedback, state.phase]);

  // First play opens the interactive tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe per-round countdown timer.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.roundDeadlineMs) {
        const next = applyAction({ type: 'round-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Pause-safe feedback beat before advancing to the next bearing round.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : MISS_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-round', nowMs: clock.now() });
    },
    feedbackDurationMs,
    `round-${state.roundIndex}`,
  );

  const summary = useMemo(
    () => computeSessionSummary(state.stats, state.config, state.forcedNormalized),
    [state.config, state.forcedNormalized, state.stats],
  );

  // Persist completed session atomically via shared studio-persist helper.
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      state.sessionId === null ||
      state.startedAtMs === null ||
      !session.claimFinalize()
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const sessionId = state.sessionId;
    const finalSummary = computeSessionSummary(
      state.stats,
      state.config,
      state.forcedNormalized,
    );

    dispatch({ type: 'persist-started' });

    void persistStudioGameSession(
      {
        sessionId,
        gameId: GAME_ID,
        gameVersion: GAME_VERSION,
        generatorVersion: GENERATOR_VERSION,
        scoringVersion: SCORING_VERSION,
        difficulty: state.difficulty,
        challengeRating: state.config.challengeRating,
        difficultyParams: {
          rounds: state.config.rounds,
          roundLimitMs: state.config.roundLimitMs,
          minTurns: state.config.minTurns,
          maxTurns: state.config.maxTurns,
          adaptiveLevel: state.staircase.level,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          timeoutCount: state.stats.timeoutCount,
          accuracy: finalSummary.accuracy,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
          meanReactionMs: finalSummary.meanReactionMs,
          meanAbsErrorDeg: finalSummary.meanAbsErrorDeg,
          maxStreak: state.stats.maxStreak,
          settledAdaptiveLevel: state.staircase.level,
          forced: state.forced,
        },
        startedAtMs,
        completedAtMs,
        activeDurationMs,
        pausedDurationMs,
      },
      props.persistSession,
    ).then((outcome) => {
      if (!session.isCurrentSession(sessionId)) return;
      if (outcome.ok) {
        dispatch({
          type: 'persist-succeeded',
          xp: outcome.xp,
          coins: outcome.coins,
        });
      } else {
        dispatch({
          type: 'persist-failed',
          xp: outcome.xp,
          error: outcome.error ?? 'Unable to save session',
        });
      }
    });
  }, [
    props.persistSession,
    session,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.staircase.level,
    state.startedAtMs,
    state.stats,
  ]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    if (current.phase === 'results') {
      session.completeIfActive();
    }
    const seed = resolveSessionSeed(sessionSeed);
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
      });
    });
  }, [applyAction, clock, session, sessionSeed]);

  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      applyAction({ type: 'resume', nowMs: clock.now() });
    }
  }, [applyAction, clock, session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [goBack, session]);

  const handleSelectHeading = useCallback(
    (heading: CompassHeading) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', heading, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`1`–`8`) mapping clockwise across N..NW.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = Number(event.key) - 1;
      if (Number.isInteger(idx) && idx >= 0 && idx < COMPASS_HEADINGS.length) {
        event.preventDefault();
        handleSelectHeading(COMPASS_HEADINGS[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectHeading, state.paused, state.phase]);

  const handleOpenTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial]);

  const handleCompleteTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleSkipTutorial = useCallback(() => {
    if (isDevBuild()) {
      tutorial.skipForQa(GAME_ID);
    } else {
      tutorial.complete(GAME_ID);
    }
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleForceComplete = useCallback(
    (outcome: 'win' | 'lose') => {
      assertDevOnly();
      const current = stateRef.current;
      if (current.phase === 'intro') {
        const seed = resolveSessionSeed(sessionSeed);
        session.beginIfIdle((identity) => {
          applyAction({
            type: 'start-session',
            sessionId: identity.sessionId,
            startedAtMs: identity.startedAtMs,
            nowMs: clock.now(),
            seed,
          });
        });
      }
      applyAction({ type: 'force-complete', outcome });
    },
    [applyAction, clock, session, sessionSeed],
  );

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const liveMeanRt = meanOf(state.stats.correctReactionTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.28;

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={GAME_DEF.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={handleOpenTutorial}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      interceptBack={inSession}
      header={
        <ThemedText
          type="subtitle"
          themeColor="stageInk"
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}>
          Round {Math.min(state.roundIndex + 1, state.config.rounds)}/{state.config.rounds}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{
        value: Math.min(state.roundIndex + 1, state.config.rounds),
        total: state.config.rounds,
      }}
      qaPanel={
        isDevBuild() ? (
          <QaPanelShell
            gameId={GAME_ID}
            onForceWin={() => handleForceComplete('win')}
            onForceLose={() => handleForceComplete('lose')}
          />
        ) : undefined
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <BearingDriftTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean correct RT */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: state.stats.streak >= 3 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 3 ? hexAlpha(t.amber, 0.55) : t.border,
                },
              ]}>
              <Flame
                size={15}
                color={state.stats.streak >= 3 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: state.stats.streak >= 3 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'mean-rt')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Timer size={14} color={t.inkMuted} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {liveMeanRt !== null ? `${(liveMeanRt / 1000).toFixed(1)} s` : '— s'}
              </Text>
            </View>
          </View>

          {/* Per-round countdown bar */}
          <View
            testID={testId(GAME_ID, 'round-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent ? t.coral : t.domains.spatial.accent,
                },
              ]}
            />
          </View>

          {/* Escher Citadel Brass Compass Rose & Turn Sequence Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <CompassStage
              round={currentRound}
              feedbackKind={state.lastFeedback?.kind ?? null}
              chosenHeading={state.lastFeedback?.chosenHeading ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              testIdPrefix="play"
              t={t}
            />
          </Animated.View>

          {/* 4×2 Bearing Keypad */}
          <BearingKeypad
            round={currentRound}
            onSelectHeading={handleSelectHeading}
            disabled={state.phase !== 'playing' || state.paused}
            chosenHeading={state.lastFeedback?.chosenHeading ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            reducedMotion={reducedMotion}
            testIdPrefix="play"
            t={t}
          />
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={summary.normalizedResult}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          reward={{
            xp: state.persistedXp,
            coins: state.persistedCoins,
          }}
          onRestart={handleStart}
          onQuit={handleQuit}>
          <StatRow
            label="Score"
            value={String(Math.round(state.stats.score))}
            testID={testId(GAME_ID, 'result-score')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.roundsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Mean time"
            value={
              summary.meanCorrectRtMs !== null
                ? `${(summary.meanCorrectRtMs / 1000).toFixed(2)} s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.maxStreak)}
            testID={testId(GAME_ID, 'result-best-streak')}
          />
          <StatRow
            label="XP"
            value={String(state.persistedXp)}
            testID={testId(GAME_ID, 'result-xp')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  sessionBody: {
    gap: 11,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryValue: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  timerTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  blueprintFrame: {
    width: '100%',
    minHeight: 274,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    paddingVertical: 11,
    paddingHorizontal: 10,
    justifyContent: 'space-between',
    gap: 6,
  },
  blueprintFrameCompact: {
    minHeight: 234,
    borderRadius: 18,
    paddingVertical: 9,
  },
  startBadgeRow: {
    alignItems: 'center',
    zIndex: 2,
  },
  startBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  startBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  roseCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  rimLabelBox: {
    position: 'absolute',
    width: 28,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rimLabelCardinal: {
    fontSize: 13,
    fontWeight: '800',
  },
  rimLabelIntercardinal: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  finalNeedleBadge: {
    position: 'absolute',
    right: 2,
    top: 2,
    zIndex: 3,
  },
  finalNeedleBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  turnStripRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    zIndex: 2,
  },
  turnChipGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  turnChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  turnChipText: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    right: 10,
    alignItems: 'center',
    zIndex: 4,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  keypadWrap: {
    gap: 8,
  },
  keypadRow: {
    flexDirection: 'row',
    gap: 8,
  },
  bearingPressable: {
    flex: 1,
    minHeight: BEARING_BUTTON_MIN_HEIGHT,
  },
  bearingKeyFace: {
    flex: 1,
    minHeight: BEARING_BUTTON_MIN_HEIGHT,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  bearingKeyTextCardinal: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  bearingKeyTextIntercardinal: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  tutorialStepPrompt: {
    fontSize: 14.5,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 8,
  },
});
