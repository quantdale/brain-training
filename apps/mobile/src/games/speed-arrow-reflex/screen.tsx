/**
 * Current Compass (`speed-arrow-reflex`) — Speed + Spatial directional reflex screen.
 *
 * Coral Currents visual craft:
 *  - Sculpted Coral Currents SVG compass stage with a bold directional arrow
 *    inside either a teal solid Calm Ring (`DIRECT`) or a golden-amber dashed
 *    swirling octagon Eddy Ring (`↻ TURN 90° CW`), 100% colorblind-accessible
 *    through distinct shape + text + color encoding.
 *  - Ergonomic 3D 4-way Compass D-Pad below the stage (`minHeight: 58`,
 *    instant `onPressIn` with double-fire guard, plus Web arrow/WASD keys).
 */
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Compass,
  Flame,
  RotateCw,
  Timer,
  X,
} from 'lucide-react-native';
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
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';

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
  COMPASS_VIEWBOX_HEIGHT,
  COMPASS_VIEWBOX_WIDTH,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialCurrentCompassState,
  currentCompassReducer,
  directionLabel,
  directionRotationDeg,
  meanOf,
  type CompassRound,
  type Direction,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 240;
const MISS_FEEDBACK_MS = 440;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const STAGE_CX = COMPASS_VIEWBOX_WIDTH / 2;
const STAGE_CY = COMPASS_VIEWBOX_HEIGHT / 2 + 10;

/** Regular octagon polygon vertices centered at `(cx, cy)` with radius `r`. */
function buildOctagonPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    // Rotate by 22.5 deg so top/bottom/left/right edges are cleanly flat.
    const angle = ((i * 45 + 22.5) * Math.PI) / 180;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

const OUTER_OCTAGON_POINTS = buildOctagonPoints(STAGE_CX, STAGE_CY, 67);
const INNER_OCTAGON_POINTS = buildOctagonPoints(STAGE_CX, STAGE_CY, 56);

export interface CurrentCompassScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function DirectionArrowIcon({
  direction,
  size,
  color,
}: {
  direction: Direction;
  size: number;
  color: string;
}) {
  switch (direction) {
    case 'up':
      return <ArrowUp size={size} color={color} strokeWidth={2.9} />;
    case 'down':
      return <ArrowDown size={size} color={color} strokeWidth={2.9} />;
    case 'left':
      return <ArrowLeft size={size} color={color} strokeWidth={2.9} />;
    case 'right':
      return <ArrowRight size={size} color={color} strokeWidth={2.9} />;
  }
}

/**
 * Sculpted Coral Currents SVG compass stage.
 * - Calm Ring (`isEddy === false`): solid teal circular ring + `DIRECT` badge.
 * - Eddy Ring (`isEddy === true`): golden-amber dashed octagonal ring with
 *   clockwise current-swirl arcs + `↻ TURN 90° CW` badge.
 * Uses unique `gradientPrefix` so main stage and tutorial never share SVG ids.
 */
function CoralCompassStage({
  arrowDirection,
  isEddy,
  wavePhase,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  arrowDirection: Direction;
  isEddy: boolean;
  wavePhase: number;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const seaGradId = `${gradientPrefix}-sea`;
  const glowGradId = `${gradientPrefix}-glow`;

  // Coral Currents palette: sunlit turquoise lagoon in Daylight, bioluminescent abyss in Starlight.
  const seaTop = t.dark ? '#0B243A' : '#CFF5F2';
  const seaMid = t.dark ? '#0F364C' : '#8ADDE2';
  const seaLow = t.dark ? '#114A5E' : '#3AB3C1';
  const reefBack = t.dark ? '#092B3E' : '#1E8D9E';
  const reefFront = t.dark ? '#071D2E' : '#126D7D';
  const currentFilament = t.dark
    ? 'rgba(132, 238, 247, 0.22)'
    : 'rgba(255, 255, 255, 0.56)';

  const calmRingStroke = t.dark ? '#38E0D8' : '#086E7D';
  const calmRingInner = t.dark ? '#B8FAFF' : '#E6FCFD';
  const calmDiscFill = t.dark ? 'rgba(9, 44, 62, 0.84)' : 'rgba(246, 254, 255, 0.90)';

  const eddyRingStroke = t.dark ? '#FBBF24' : '#B45309';
  const eddyRingInner = t.dark ? '#FEF3C7' : '#FFFBEB';
  const eddyDiscFill = t.dark ? 'rgba(58, 36, 12, 0.84)' : 'rgba(255, 249, 232, 0.92)';

  const arrowLeftFill = isEddy ? '#FFF7DB' : '#FFFDF7';
  const arrowRightFill = isEddy ? '#FCD34D' : '#67E8F9';
  const arrowCoreFill = isEddy ? '#B45309' : '#0A7B8A';
  const arrowStroke = isEddy ? '#78350F' : '#064E5B';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : isEddy
          ? t.amber
          : t.dark
            ? 'rgba(100, 224, 238, 0.36)'
            : '#4BB4C4';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : isEddy
          ? t.amberLip
          : t.dark
            ? '#051524'
            : '#1A7B8C';

  const deg = directionRotationDeg(arrowDirection);
  const waveShift = (wavePhase % 4) * 6 - 9;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-compass' : 'compass-stage')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: isEddy || feedbackKind !== null ? 2 : 1.5,
          backgroundColor: seaMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${COMPASS_VIEWBOX_WIDTH} ${COMPASS_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={seaGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={seaTop} />
            <Stop offset="58%" stopColor={seaMid} />
            <Stop offset="100%" stopColor={seaLow} />
          </LinearGradient>
          <LinearGradient id={glowGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop
              offset="0%"
              stopColor={isEddy ? '#FDE68A' : '#A5F3FC'}
              stopOpacity={t.dark ? '0.32' : '0.62'}
            />
            <Stop
              offset="100%"
              stopColor={isEddy ? '#F59E0B' : '#22D3EE'}
              stopOpacity="0"
            />
          </LinearGradient>
        </Defs>

        {/* Sunlit / abyssal Coral Currents ocean backdrop */}
        <Rect
          x={0}
          y={0}
          width={COMPASS_VIEWBOX_WIDTH}
          height={COMPASS_VIEWBOX_HEIGHT}
          fill={`url(#${seaGradId})`}
        />

        {/* Subtle golden atmospheric wash during Eddy Twist trials */}
        {isEddy ? (
          <Rect
            x={0}
            y={0}
            width={COMPASS_VIEWBOX_WIDTH}
            height={COMPASS_VIEWBOX_HEIGHT}
            fill={t.amber}
            opacity={t.dark ? 0.2 : 0.14}
          />
        ) : null}

        {/* Luminous current halo behind compass */}
        <Circle cx={STAGE_CX} cy={STAGE_CY} r={82} fill={`url(#${glowGradId})`} />

        {/* Flowing ocean current ribbons */}
        <Path
          d={`M 8 ${58 + waveShift * 0.4} Q 42 ${48 + waveShift * 0.4} 72 ${58 + waveShift * 0.4}`}
          fill="none"
          stroke={currentFilament}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        <Path
          d={`M 226 ${64 - waveShift * 0.4} Q 258 ${54 - waveShift * 0.4} 292 ${64 - waveShift * 0.4}`}
          fill="none"
          stroke={currentFilament}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
        <Path
          d={`M 14 ${158 - waveShift * 0.3} Q 48 ${168 - waveShift * 0.3} 82 ${158 - waveShift * 0.3}`}
          fill="none"
          stroke={currentFilament}
          strokeWidth={1.3}
          strokeLinecap="round"
        />
        <Path
          d={`M 220 ${154 + waveShift * 0.3} Q 254 ${144 + waveShift * 0.3} 288 ${154 + waveShift * 0.3}`}
          fill="none"
          stroke={currentFilament}
          strokeWidth={1.3}
          strokeLinecap="round"
        />

        {/* Stylized coral reef silhouettes along the sea floor */}
        <Path
          d="M 0 192 Q 24 176 48 188 T 104 186 Q 150 194 196 184 T 256 188 Q 278 176 300 190 L 300 212 L 0 212 Z"
          fill={reefBack}
          opacity={t.dark ? 0.5 : 0.24}
        />
        <Path
          d="M 0 202 Q 36 190 76 200 T 156 198 T 236 200 Q 270 190 300 202 L 300 212 L 0 212 Z"
          fill={reefFront}
          opacity={t.dark ? 0.65 : 0.32}
        />

        {/* Cardinal compass ticks around the ring */}
        <G opacity={0.62}>
          <Line
            x1={STAGE_CX}
            y1={STAGE_CY - 78}
            x2={STAGE_CX}
            y2={STAGE_CY - 71}
            stroke={isEddy ? eddyRingStroke : calmRingStroke}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <Line
            x1={STAGE_CX + 78}
            y1={STAGE_CY}
            x2={STAGE_CX + 71}
            y2={STAGE_CY}
            stroke={isEddy ? eddyRingStroke : calmRingStroke}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <Line
            x1={STAGE_CX}
            y1={STAGE_CY + 78}
            x2={STAGE_CX}
            y2={STAGE_CY + 71}
            stroke={isEddy ? eddyRingStroke : calmRingStroke}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <Line
            x1={STAGE_CX - 78}
            y1={STAGE_CY}
            x2={STAGE_CX - 71}
            y2={STAGE_CY}
            stroke={isEddy ? eddyRingStroke : calmRingStroke}
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        </G>

        {/* Distinct Ring Geometry: Solid Teal Circle (Calm) vs Dashed Golden Octagon + CW Swirl (Eddy) */}
        {isEddy ? (
          <G>
            {/* Outer dashed golden-amber octagon */}
            <Polygon
              points={OUTER_OCTAGON_POINTS}
              fill={eddyDiscFill}
              stroke={eddyRingStroke}
              strokeWidth={3.2}
              strokeDasharray="9 5"
              strokeLinejoin="round"
            />
            {/* Inner highlight octagon */}
            <Polygon
              points={INNER_OCTAGON_POINTS}
              fill="none"
              stroke={eddyRingInner}
              strokeWidth={1.4}
              strokeDasharray="4 4"
              opacity={0.9}
            />
            {/* Two explicit clockwise swirl arcs with tangent arrowheads */}
            <Path
              d={`M ${STAGE_CX - 34} ${STAGE_CY - 34} A 48 48 0 0 1 ${STAGE_CX + 38} ${STAGE_CY - 28}`}
              fill="none"
              stroke={eddyRingStroke}
              strokeWidth={2.2}
              strokeLinecap="round"
              opacity={0.85}
            />
            <Polygon
              points={`${STAGE_CX + 42},${STAGE_CY - 23} ${STAGE_CX + 31},${STAGE_CY - 24} ${STAGE_CX + 38},${STAGE_CY - 34}`}
              fill={eddyRingStroke}
              opacity={0.92}
            />
            <Path
              d={`M ${STAGE_CX + 34} ${STAGE_CY + 34} A 48 48 0 0 1 ${STAGE_CX - 38} ${STAGE_CY + 28}`}
              fill="none"
              stroke={eddyRingStroke}
              strokeWidth={2.2}
              strokeLinecap="round"
              opacity={0.85}
            />
            <Polygon
              points={`${STAGE_CX - 42},${STAGE_CY + 23} ${STAGE_CX - 31},${STAGE_CY + 24} ${STAGE_CX - 38},${STAGE_CY + 34}`}
              fill={eddyRingStroke}
              opacity={0.92}
            />
          </G>
        ) : (
          <G>
            {/* Outer solid teal circle ring */}
            <Circle
              cx={STAGE_CX}
              cy={STAGE_CY}
              r={64}
              fill={calmDiscFill}
              stroke={calmRingStroke}
              strokeWidth={3.2}
            />
            {/* Inner crisp concentric ring */}
            <Circle
              cx={STAGE_CX}
              cy={STAGE_CY}
              r={54}
              fill="none"
              stroke={calmRingInner}
              strokeWidth={1.6}
              opacity={0.92}
            />
            <Circle
              cx={STAGE_CX}
              cy={STAGE_CY}
              r={46}
              fill="none"
              stroke={calmRingStroke}
              strokeWidth={1}
              opacity={0.28}
            />
          </G>
        )}

        {/* Bold sculpted Coral Current Directional Arrow (base points UP) */}
        <G transform={`translate(${STAGE_CX}, ${STAGE_CY}) rotate(${deg})`}>
          {/* Soft drop shadow */}
          <Path
            d="M 0 -36 L 26 2 L 10 -2 L 10 32 L -10 32 L -10 -2 L -26 2 Z"
            fill="#061826"
            opacity={0.18}
            transform="translate(0, 4)"
          />
          {/* Left sunlit facet */}
          <Path
            d="M 0 -37 L -27 2 L -10 -2 L -10 31 L 0 25 Z"
            fill={arrowLeftFill}
            stroke={arrowStroke}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          {/* Right shaded facet */}
          <Path
            d="M 0 -37 L 27 2 L 10 -2 L 10 31 L 0 25 Z"
            fill={arrowRightFill}
            stroke={arrowStroke}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          {/* High-contrast arrow tip chevron */}
          <Path
            d="M 0 -37 L 10.5 -13 L 0 -17.5 L -10.5 -13 Z"
            fill={arrowCoreFill}
          />
          {/* Center spine keel */}
          <Line
            x1={0}
            y1={-17}
            x2={0}
            y2={24}
            stroke={arrowStroke}
            strokeWidth={1.3}
            opacity={0.45}
          />
        </G>
      </Svg>

      {/* Rule Badge — always visible, color + icon + text coded */}
      <View
        style={[styles.ruleBannerWrap, { pointerEvents: 'none' }]}
        testID={testId(GAME_ID, compact ? 'tutorial-rule-badge' : 'rule-badge')}>
        <View
          style={[
            styles.ruleBadge,
            {
              backgroundColor: isEddy ? t.amber : t.domains.speed.accent,
              borderColor: isEddy ? '#FEF3C7' : '#CFFAFE',
            },
          ]}>
          {isEddy ? (
            <RotateCw size={13} color="#FFFFFF" strokeWidth={2.8} />
          ) : (
            <View style={styles.calmCirclePip} />
          )}
          <Text style={[styles.ruleBadgeText, { fontFamily: BrioFonts.display }]}>
            {isEddy ? '↻ TURN 90° CW' : 'DIRECT'}
          </Text>
        </View>
      </View>

      {/* Instant emerald/coral feedback pill overlay */}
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
                ? `+${pointsEarned ?? 0}`
                : feedbackKind === 'timeout'
                  ? "TIME'S UP"
                  : 'MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type KeycapFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Physical 3D Directional Compass Keycap (`minHeight: 58`, `borderBottomWidth: 4`).
 * Fires immediately on `onPressIn` with a double-fire guard for `onPress`.
 */
function CompassKeycap({
  direction,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  direction: Direction;
  onPress: (dir: Direction) => void;
  disabled: boolean;
  tone?: KeycapFeedbackTone;
  compact?: boolean;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        icon: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        icon: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        icon: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#132A42' : '#F8FEFF',
      border: t.dark ? 'rgba(132, 238, 247, 0.28)' : '#B8DFE6',
      lip: t.dark ? '#071728' : '#85B9C4',
      icon: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Direction ${directionLabel(direction)}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
        onPress(direction);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(direction);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.keycapTouchWrap}>
      <Animated.View
        style={[
          styles.keycapFace,
          compact ? styles.keycapFaceCompact : null,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <DirectionArrowIcon
          direction={direction}
          size={compact ? 24 : 28}
          color={palette.icon}
        />
      </Animated.View>
    </Pressable>
  );
}

/**
 * Ergonomic 3D 4-Way Compass D-Pad (`UP`, `LEFT`, `RIGHT`, `DOWN`).
 */
function CompassDPad({
  onDirection,
  disabled,
  chosenDirection,
  expectedDirection,
  feedbackKind,
  isEddy,
  compact = false,
  testIdPrefix,
  t,
}: {
  onDirection: (dir: Direction) => void;
  disabled: boolean;
  chosenDirection: Direction | null;
  expectedDirection: Direction | null;
  feedbackKind: RoundFeedbackKind | null;
  isEddy: boolean;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (dir: Direction): KeycapFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return dir === chosenDirection ? 'correct' : 'idle';
    }
    if (dir === chosenDirection) return 'wrong';
    if (dir === expectedDirection) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.dpadContainer, compact ? styles.dpadContainerCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.dpadRow}>
        <CompassKeycap
          direction="up"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('up')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'up')}
          t={t}
        />
      </View>
      <View style={styles.dpadMiddleRow}>
        <CompassKeycap
          direction="left"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('left')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'left')}
          t={t}
        />
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[
            styles.compassMedallion,
            compact ? styles.compassMedallionCompact : null,
            {
              backgroundColor: isEddy ? t.amberSoft : t.domains.speed.soft,
              borderColor: isEddy ? t.amber : t.domains.speed.softBorder,
            },
          ]}>
          {isEddy ? (
            <RotateCw
              size={compact ? 20 : 22}
              color={t.amberText}
              strokeWidth={2.4}
            />
          ) : (
            <Compass
              size={compact ? 20 : 22}
              color={t.domains.speed.softText}
              strokeWidth={2.2}
            />
          )}
        </View>
        <CompassKeycap
          direction="right"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('right')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'right')}
          t={t}
        />
      </View>
      <View style={styles.dpadRow}>
        <CompassKeycap
          direction="down"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('down')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'down')}
          t={t}
        />
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: Calm teal circle ring with arrow pointing Left -> tap Left.
 * - Step 1: Golden amber dashed eddy octagon with arrow pointing Up -> tap Right (90° CW).
 */
function CurrentCompassTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{
    dir: Direction;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        arrowDirection: 'left' as Direction,
        isEddy: false,
        expected: 'left' as Direction,
        prompt: 'Calm teal ring: tap the exact heading the arrow points.',
      };
    }
    return {
      arrowDirection: 'up' as Direction,
      isEddy: true,
      expected: 'right' as Direction,
      prompt: 'Golden eddy ring: turn 90° clockwise from the arrow (Up → Right).',
    };
  }, [step]);

  const handleTap = useCallback(
    (dir: Direction) => {
      if (attempt?.correct) return;
      const correct = dir === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ dir, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Sharp heading! Calm rings always match the arrow directly.',
          actionLabel: 'Try Golden Eddy',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'On a calm teal ring, follow the arrow directly — tap Left.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Clean 90° turn! Up → Right, Right → Down, Down → Left, Left → Up.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Golden eddy rings rotate 90° clockwise — Up turns to Right.',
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

      <CoralCompassStage
        arrowDirection={demo.arrowDirection}
        isEddy={demo.isEddy}
        wavePhase={step}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={140}
        gradientPrefix={`tutorial-compass-${step}`}
        compact
        t={t}
      />

      <CompassDPad
        onDirection={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenDirection={attempt?.dir ?? null}
        expectedDirection={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        isEddy={demo.isEddy}
        compact
        testIdPrefix="tutorial-dpad"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function CurrentCompassScreen(props: CurrentCompassScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    currentCompassReducer,
    undefined,
    createInitialCurrentCompassState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof currentCompassReducer>[1]) => {
      const current = stateRef.current;
      const next = currentCompassReducer(current, action);
      stateRef.current = next;
      dispatch(action);
      return next === current ? null : next;
    },
    [],
  );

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

  // Subtle compass entrance & miss-shake animations (native driver disabled on web).
  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: CompassRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.93);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 440,
      damping: 22,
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

  // Brief pause-safe feedback beat before bringing in the next compass heading.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : MISS_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'advance-round', nowMs: clock.now() });
      if (next?.phase === 'results') {
        liveAudioHaptics.feedback('success');
      }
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
          roundTimeMs: state.config.roundTimeMs,
          eddyRate: state.config.eddyRate,
          adaptiveLevel: state.adaptiveLevel,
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
          directCorrect: state.stats.directCorrect,
          directTotal: state.stats.directTotal,
          directAccuracy: finalSummary.directAccuracy,
          eddyCorrect: state.stats.eddyCorrect,
          eddyTotal: state.stats.eddyTotal,
          eddyAccuracy: finalSummary.eddyAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          eddyCostMs: finalSummary.eddyCostMs,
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
    session,
    state.adaptiveLevel,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.startedAtMs,
    state.stats,
    props.persistSession,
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

  const handleDirection = useCallback(
    (direction: Direction) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', direction, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard arrow / WASD shortcut support.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let dir: Direction | null = null;
      if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') dir = 'up';
      else if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') dir = 'down';
      else if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') dir = 'left';
      else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') dir = 'right';
      if (dir !== null) {
        event.preventDefault();
        handleDirection(dir);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDirection, state.paused, state.phase]);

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

  const liveMeanRt = meanOf(state.stats.reactionTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.3;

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
        <CurrentCompassTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean RT */}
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
                {liveMeanRt !== null ? `${liveMeanRt} ms` : '— ms'}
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
                  backgroundColor: timerUrgent
                    ? t.coral
                    : currentRound.isEddy
                      ? t.amber
                      : t.domains.speed.accent,
                },
              ]}
            />
          </View>

          {/* Sculpted Coral Currents Compass Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <CoralCompassStage
              arrowDirection={currentRound.arrowDirection}
              isEddy={currentRound.isEddy}
              wavePhase={currentRound.wavePhase}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-compass"
              t={t}
            />
          </Animated.View>

          {/* Ergonomic 3D 4-Way Compass D-Pad */}
          <CompassDPad
            onDirection={handleDirection}
            disabled={state.phase !== 'playing' || state.paused}
            chosenDirection={state.lastFeedback?.chosenDirection ?? null}
            expectedDirection={state.lastFeedback?.expectedDirection ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            isEddy={currentRound.isEddy}
            testIdPrefix="dpad"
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
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.directAccuracy !== null ? (
            <StatRow
              label="Direct accuracy"
              value={`${Math.round(summary.directAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-direct-accuracy')}
            />
          ) : null}
          {summary.eddyAccuracy !== null ? (
            <StatRow
              label="Eddy 90° accuracy"
              value={`${Math.round(summary.eddyAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-eddy-accuracy')}
            />
          ) : null}
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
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
    gap: 12,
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
  stageFrame: {
    width: '100%',
    aspectRatio: COMPASS_VIEWBOX_WIDTH / COMPASS_VIEWBOX_HEIGHT,
    maxHeight: 228,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 174,
    borderRadius: 18,
  },
  ruleBannerWrap: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  ruleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  calmCirclePip: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#CFFAFE',
  },
  ruleBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
    right: 10,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  dpadContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 4,
    paddingBottom: 2,
  },
  dpadContainerCompact: {
    gap: 6,
    paddingTop: 2,
  },
  dpadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dpadMiddleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  keycapTouchWrap: {
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycapFace: {
    minWidth: 80,
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycapFaceCompact: {
    minWidth: 66,
    minHeight: 56,
    borderRadius: 14,
  },
  compassMedallion: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compassMedallionCompact: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
