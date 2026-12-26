/**
 * Shadow Cast — 3D-to-2D Orthographic Projection game screen.
 *
 * Inspired by Monument Valley's Escher Citadel:
 *  - Sculpted alabaster-and-indigo 3x3 isometric voxel sculptures rendered in
 *    strict back-to-front painter's order on a grounded architectural plinth.
 *  - Bold glowing golden directional sunbeam arrow + edge highlight right on the
 *    3D stage AND an active view pill (`TOP VIEW`, `FRONT VIEW`, `SIDE VIEW`)
 *    make the active projection axis 100% unambiguous.
 *  - 2x2 grid of 4 strictly distinct 3x3 SVG shadow silhouette cards
 *    (`minHeight: 74`, `borderBottomWidth: 4`), pause-frozen timer, live
 *    2-up/1-down adaptive staircase, and interactive 2-step tutorial.
 */
import {
  ArrowDown,
  ArrowUpLeft,
  ArrowUpRight,
  Check,
  Flame,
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
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  GRID_SIZE,
  SCORING_VERSION,
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  computeSessionSummary,
  createInitialShadowCastState,
  meanOf,
  projectShadow,
  projectTowerGeometry,
  shadowCastReducer,
  viewDisplayLabel,
  viewStageBadgeLabel,
  type HeightMap,
  type Point2D,
  type ProjectionView,
  type RoundFeedbackKind,
  type ShadowCastRound,
  type ShadowGrid,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 380;
const MISS_FEEDBACK_MS = 760;

const GAME_DEF = parseGameDefinitionJson(gameJson);

// Tutorial Step 0: TOP VIEW of simple L-stack.
const TUTORIAL_STEP_0_HEIGHTS: HeightMap = [
  [2, 1, 0],
  [1, 0, 0],
  [1, 0, 0],
];
const TUTORIAL_STEP_0_CHOICES: readonly ShadowGrid[] = [
  projectShadow(TUTORIAL_STEP_0_HEIGHTS, 'top'), // index 0 (correct)
  [
    [false, true, true],
    [false, false, true],
    [false, false, true],
  ],
  [
    [true, true, false],
    [true, true, false],
    [true, false, false],
  ],
  [
    [true, false, false],
    [true, false, false],
    [true, true, false],
  ],
];
const TUTORIAL_STEP_0_CORRECT_INDEX = 0;

// Tutorial Step 1: FRONT VIEW of stepped 3-2-1 stack.
const TUTORIAL_STEP_1_HEIGHTS: HeightMap = [
  [3, 2, 1],
  [2, 1, 0],
  [0, 0, 0],
];
const TUTORIAL_STEP_1_CHOICES: readonly ShadowGrid[] = [
  [
    [false, false, true],
    [false, true, true],
    [true, true, true],
  ],
  projectShadow(TUTORIAL_STEP_1_HEIGHTS, 'front'), // index 1 (correct)
  [
    [true, true, false],
    [true, true, false],
    [true, true, true],
  ],
  [
    [false, false, false],
    [true, true, false],
    [true, true, true],
  ],
];
const TUTORIAL_STEP_1_CORRECT_INDEX = 1;

export interface SpatialShadowCastScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/** Sunlit cream-lavender top tone subtly brightens with vertical elevation `z`. */
function topFaceFillForElevation(z: number, dark: boolean): string {
  const lightPalette = ['#F9EFE2', '#FDF5E9', '#FFF9F0', '#FFFDF8'];
  const darkPalette = ['#E3D4FF', '#ECE0FF', '#F4ECFF', '#FBF7FF'];
  const palette = dark ? darkPalette : lightPalette;
  return palette[Math.max(0, Math.min(palette.length - 1, z))];
}

/** Build a crisp SVG triangular arrowhead pointing from `start` toward `end`. */
function buildArrowheadPoints(start: Point2D, end: Point2D, length = 11, halfWidth = 6): string {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const mag = Math.hypot(dx, dy) || 1;
  const ux = dx / mag;
  const uy = dy / mag;
  const px = -uy;
  const py = ux;

  const baseX = end.x - ux * length;
  const baseY = end.y - uy * length;
  const leftX = baseX + px * halfWidth;
  const leftY = baseY + py * halfWidth;
  const rightX = baseX - px * halfWidth;
  const rightY = baseY - py * halfWidth;

  return `${end.x.toFixed(1)},${end.y.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`;
}

function ViewDirectionIcon({
  view,
  size,
  color,
}: {
  view: ProjectionView;
  size: number;
  color: string;
}) {
  if (view === 'top') {
    return <ArrowDown size={size} color={color} strokeWidth={2.7} />;
  }
  if (view === 'front') {
    return <ArrowUpRight size={size} color={color} strokeWidth={2.7} />;
  }
  return <ArrowUpLeft size={size} color={color} strokeWidth={2.7} />;
}

/**
 * Custom SVG Escher Citadel 3D Isometric Voxel Stage with glowing golden
 * directional sunbeam arrow and highlighted projection axis.
 */
function IsometricShadowStage({
  heights,
  view,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  heights: HeightMap;
  view: ProjectionView;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const geometry = useMemo(
    () => projectTowerGeometry(heights, STAGE_VIEWBOX_WIDTH, STAGE_VIEWBOX_HEIGHT),
    [heights],
  );

  const skyGradId = `${gradientPrefix}-sky`;
  const glowGradId = `${gradientPrefix}-glow`;
  const beamGradId = `${gradientPrefix}-beam`;

  const skyTop = t.dark ? '#111536' : '#F4EFFF';
  const skyMid = t.dark ? '#1D2254' : '#E5DCFA';
  const skyLow = t.dark ? '#2D2B6A' : '#D2C4F2';
  const citadelSilhouette = t.dark ? '#121536' : '#B7A5E5';
  const plinthFill = t.dark ? 'rgba(139, 155, 255, 0.14)' : 'rgba(99, 108, 198, 0.12)';
  const plinthOccupiedFill = t.dark ? 'rgba(139, 155, 255, 0.24)' : 'rgba(67, 78, 168, 0.20)';
  const plinthStroke = t.dark ? 'rgba(196, 206, 255, 0.30)' : 'rgba(67, 78, 168, 0.28)';

  const leftFaceFill = t.dark ? '#7B8EF5' : '#8B9BFF';
  const rightFaceFill = t.dark ? '#353E8E' : '#434EA8';
  const cubeStroke = t.dark ? '#141944' : '#262E72';
  const rimHighlight = t.dark ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.85)';

  // Warm golden sunbeam palette for the active orthographic projection axis.
  const goldCore = '#FBBF24';
  const goldHalo = t.dark ? 'rgba(251, 191, 36, 0.34)' : 'rgba(245, 158, 11, 0.36)';
  const goldStroke = t.dark ? '#FDE68A' : '#D97706';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(164, 178, 255, 0.34)'
          : '#B9B0EA';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A0D26'
          : '#958BD4';

  const strokeW = Math.max(0.95, Math.min(1.4, geometry.unitSize * 0.045));
  const { axisGuides } = geometry;

  const arrowStart =
    view === 'top'
      ? axisGuides.topArrowStart
      : view === 'front'
        ? axisGuides.frontArrowStart
        : axisGuides.rightArrowStart;
  const arrowEnd =
    view === 'top'
      ? axisGuides.topArrowEnd
      : view === 'front'
        ? axisGuides.frontArrowEnd
        : axisGuides.rightArrowEnd;

  const arrowHeadPoints = buildArrowheadPoints(arrowStart, arrowEnd, 11, 6.5);

  const stageBadgePosition =
    view === 'top'
      ? styles.stageAxisBadgeTop
      : view === 'front'
        ? styles.stageAxisBadgeFront
        : styles.stageAxisBadgeSide;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'sculpture-stage')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
          backgroundColor: skyMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet">
        <Defs>
          <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={skyTop} />
            <Stop offset="58%" stopColor={skyMid} />
            <Stop offset="100%" stopColor={skyLow} />
          </LinearGradient>
          <LinearGradient id={glowGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={t.dark ? '#C4B5FD' : '#FFFFFF'} stopOpacity="0.52" />
            <Stop offset="100%" stopColor={t.dark ? '#6366F1' : '#DDD6FE'} stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id={beamGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor="#FDE68A" stopOpacity="0.50" />
            <Stop offset="100%" stopColor="#F59E0B" stopOpacity="0.02" />
          </LinearGradient>
        </Defs>

        {/* Escher Citadel sky wash */}
        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${skyGradId})`}
        />

        {/* Soft zenith sunlight / moonlight halo behind the sculpture */}
        <Circle cx={160} cy={116} r={96} fill={`url(#${glowGradId})`} />

        {/* Subtle golden sunbeam cone when projecting from TOP VIEW */}
        {view === 'top' ? (
          <Polygon
            points="108,0 212,0 256,162 64,162"
            fill={`url(#${beamGradId})`}
          />
        ) : null}

        {/* Distant stepped Escher citadel silhouettes */}
        <Path
          d="M 0 218 L 28 218 L 28 190 L 42 178 L 56 190 L 56 210 L 92 210 L 92 224 L 228 224 L 228 206 L 258 206 L 258 182 L 274 168 L 290 182 L 290 214 L 320 214 L 320 240 L 0 240 Z"
          fill={citadelSilhouette}
          opacity={t.dark ? 0.45 : 0.28}
        />

        {/* Grounded 3x3 isometric plinth grid (z = 0) */}
        <G>
          {geometry.plinthTiles.map((tile) => (
            <Polygon
              key={tile.key}
              points={tile.points}
              fill={tile.occupied ? plinthOccupiedFill : plinthFill}
              stroke={plinthStroke}
              strokeWidth={1}
              strokeLinejoin="round"
            />
          ))}
        </G>

        {/* Highlighted golden plinth edge for FRONT or SIDE projection */}
        {view === 'front' ? (
          <G>
            <Line
              x1={axisGuides.frontEdgeStart.x}
              y1={axisGuides.frontEdgeStart.y}
              x2={axisGuides.frontEdgeEnd.x}
              y2={axisGuides.frontEdgeEnd.y}
              stroke={goldHalo}
              strokeWidth={8}
              strokeLinecap="round"
            />
            <Line
              x1={axisGuides.frontEdgeStart.x}
              y1={axisGuides.frontEdgeStart.y}
              x2={axisGuides.frontEdgeEnd.x}
              y2={axisGuides.frontEdgeEnd.y}
              stroke={goldCore}
              strokeWidth={3}
              strokeLinecap="round"
            />
          </G>
        ) : null}

        {view === 'right' ? (
          <G>
            <Line
              x1={axisGuides.rightEdgeStart.x}
              y1={axisGuides.rightEdgeStart.y}
              x2={axisGuides.rightEdgeEnd.x}
              y2={axisGuides.rightEdgeEnd.y}
              stroke={goldHalo}
              strokeWidth={8}
              strokeLinecap="round"
            />
            <Line
              x1={axisGuides.rightEdgeStart.x}
              y1={axisGuides.rightEdgeStart.y}
              x2={axisGuides.rightEdgeEnd.x}
              y2={axisGuides.rightEdgeEnd.y}
              stroke={goldCore}
              strokeWidth={3}
              strokeLinecap="round"
            />
          </G>
        ) : null}

        {/* Isometric voxel cubes rendered in strict painter's algorithm back-to-front order */}
        <G>
          {geometry.cubes.map((cube) => (
            <G key={cube.key}>
              <Polygon
                points={cube.leftPoints}
                fill={leftFaceFill}
                stroke={cubeStroke}
                strokeWidth={strokeW}
                strokeLinejoin="round"
              />
              <Polygon
                points={cube.rightPoints}
                fill={rightFaceFill}
                stroke={cubeStroke}
                strokeWidth={strokeW}
                strokeLinejoin="round"
              />
              <Polygon
                points={cube.topPoints}
                fill={topFaceFillForElevation(cube.z, t.dark)}
                stroke={cubeStroke}
                strokeWidth={strokeW}
                strokeLinejoin="round"
              />
              {cube.isTopOfColumn ? (
                <Path
                  d={cube.topRimPath}
                  fill="none"
                  stroke={rimHighlight}
                  strokeWidth={Math.max(0.8, strokeW * 0.8)}
                  strokeLinecap="round"
                />
              ) : null}
            </G>
          ))}
        </G>

        {/* Bold glowing golden directional sunbeam arrow on the active projection axis */}
        <G>
          <Line
            x1={arrowStart.x}
            y1={arrowStart.y}
            x2={arrowEnd.x}
            y2={arrowEnd.y}
            stroke={goldHalo}
            strokeWidth={10}
            strokeLinecap="round"
          />
          <Line
            x1={arrowStart.x}
            y1={arrowStart.y}
            x2={arrowEnd.x}
            y2={arrowEnd.y}
            stroke={goldCore}
            strokeWidth={3.5}
            strokeLinecap="round"
          />
          <Polygon
            points={arrowHeadPoints}
            fill={goldCore}
            stroke={goldStroke}
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
        </G>
      </Svg>

      {/* High-contrast golden axis label right on the 3D stage */}
      <View
        style={[styles.stageAxisBadgeWrap, stageBadgePosition, { pointerEvents: 'none' }]}
        testID={testId(GAME_ID, compact ? 'tutorial-stage-axis' : 'stage-axis-label')}>
        <View
          style={[
            styles.stageAxisBadge,
            {
              backgroundColor: t.dark ? 'rgba(245, 158, 11, 0.92)' : '#F59E0B',
              borderColor: '#FEF3C7',
            },
          ]}>
          <Text style={[styles.stageAxisBadgeText, { fontFamily: BrioFonts.monoBold }]}>
            {viewStageBadgeLabel(view)}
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
                borderColor: 'rgba(255, 255, 255, 0.68)',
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
                  : 'SHADOW MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type ChoiceTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Crisp 3x3 SVG Orthographic Shadow Silhouette inside a tactile 3D choice card
 * (`minHeight: 74`, `borderBottomWidth: 4`).
 */
function ShadowChoiceCard({
  grid,
  index,
  view,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  grid: ShadowGrid;
  index: number;
  view: ProjectionView;
  onPress: (index: number) => void;
  disabled: boolean;
  tone?: ChoiceTone;
  compact?: boolean;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.42),
        lip: t.mintLip,
        filledCell: '#FFFFFF',
        filledStroke: hexAlpha('#064E3B', 0.35),
        emptyCell: hexAlpha('#FFFFFF', 0.16),
        emptyStroke: hexAlpha('#FFFFFF', 0.34),
        baseLine: hexAlpha('#FFFFFF', 0.72),
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.42),
        lip: t.coralLip,
        filledCell: '#FFFFFF',
        filledStroke: hexAlpha('#7F1D1D', 0.35),
        emptyCell: hexAlpha('#FFFFFF', 0.16),
        emptyStroke: hexAlpha('#FFFFFF', 0.34),
        baseLine: hexAlpha('#FFFFFF', 0.72),
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        filledCell: t.mint,
        filledStroke: t.mintLip,
        emptyCell: t.dark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(16, 185, 129, 0.10)',
        emptyStroke: hexAlpha(t.mint, 0.45),
        baseLine: t.mint,
      };
    }
    return {
      bg: t.dark ? '#1C2454' : '#FFFDFB',
      border: t.dark ? 'rgba(176, 190, 255, 0.30)' : '#D6CEF2',
      lip: t.dark ? '#0B102E' : '#B5A9E2',
      filledCell: t.dark ? '#C7D2FE' : '#312E81',
      filledStroke: t.dark ? '#818CF8' : '#1E1B4B',
      emptyCell: t.dark ? 'rgba(139, 155, 255, 0.08)' : 'rgba(99, 108, 198, 0.07)',
      emptyStroke: t.dark ? 'rgba(165, 180, 252, 0.24)' : 'rgba(99, 108, 198, 0.24)',
      baseLine: t.dark ? 'rgba(251, 191, 36, 0.65)' : 'rgba(217, 119, 6, 0.60)',
    };
  }, [t, tone]);

  const svgSize = compact ? 54 : 62;
  const cellSize = 24;
  const gap = 4;
  const pad = 8;
  const totalSpan = pad * 2 + GRID_SIZE * cellSize + (GRID_SIZE - 1) * gap; // 96

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Shadow silhouette ${index + 1}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onPress(index);
      }}
      style={[styles.choiceTouchWrap, compact ? styles.choiceTouchWrapCompact : null]}>
      <Animated.View
        style={[
          styles.choiceFace,
          compact ? styles.choiceFaceCompact : null,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Svg
          width={svgSize}
          height={svgSize}
          viewBox={`0 0 ${totalSpan} ${totalSpan}`}
          preserveAspectRatio="xMidYMid meet">
          {grid.map((row, r) =>
            row.map((filled, c) => {
              const x = pad + c * (cellSize + gap);
              const y = pad + r * (cellSize + gap);
              return (
                <Rect
                  key={`${r}-${c}`}
                  x={x}
                  y={y}
                  width={cellSize}
                  height={cellSize}
                  rx={4}
                  ry={4}
                  fill={filled ? palette.filledCell : palette.emptyCell}
                  stroke={filled ? palette.filledStroke : palette.emptyStroke}
                  strokeWidth={filled ? 1.5 : 1}
                />
              );
            }),
          )}
          {/* Ground line for elevation views (`front` / `right`) */}
          {view !== 'top' ? (
            <Line
              x1={pad - 2}
              y1={totalSpan - 3}
              x2={totalSpan - pad + 2}
              y2={totalSpan - 3}
              stroke={palette.baseLine}
              strokeWidth={2.2}
              strokeLinecap="round"
            />
          ) : null}
        </Svg>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 Grid of 4 strictly distinct 3x3 SVG shadow silhouette choices.
 */
function ShadowChoiceGrid({
  choices,
  view,
  onSelect,
  disabled,
  chosenIndex,
  correctChoiceIndex,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  choices: readonly ShadowGrid[];
  view: ProjectionView;
  onSelect: (index: number) => void;
  disabled: boolean;
  chosenIndex: number | null;
  correctChoiceIndex: number | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (index: number): ChoiceTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return index === chosenIndex ? 'correct' : 'idle';
    }
    if (index === chosenIndex) return 'wrong';
    if (index === correctChoiceIndex) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.choiceGrid, compact ? styles.choiceGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.choiceRow}>
        {[0, 1].map((idx) => {
          const grid = choices[idx];
          if (!grid) return null;
          return (
            <ShadowChoiceCard
              key={idx}
              grid={grid}
              index={idx}
              view={view}
              onPress={onSelect}
              disabled={disabled}
              tone={toneFor(idx)}
              compact={compact}
              testID={testId(GAME_ID, testIdPrefix, String(idx))}
              t={t}
            />
          );
        })}
      </View>
      <View style={styles.choiceRow}>
        {[2, 3].map((idx) => {
          const grid = choices[idx];
          if (!grid) return null;
          return (
            <ShadowChoiceCard
              key={idx}
              grid={grid}
              index={idx}
              view={view}
              onPress={onSelect}
              disabled={disabled}
              tone={toneFor(idx)}
              compact={compact}
              testID={testId(GAME_ID, testIdPrefix, String(idx))}
              t={t}
            />
          );
        })}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: `TOP VIEW` of simple L-stack.
 *  - Step 1: `FRONT VIEW` of stepped 3-2-1 stack.
 */
function ShadowCastTutorial({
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
    choiceIndex: number;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        heights: TUTORIAL_STEP_0_HEIGHTS,
        view: 'top' as ProjectionView,
        choices: TUTORIAL_STEP_0_CHOICES,
        correctIndex: TUTORIAL_STEP_0_CORRECT_INDEX,
        prompt: 'TOP VIEW: Match the 3×3 footprint seen from directly above.',
      };
    }
    return {
      heights: TUTORIAL_STEP_1_HEIGHTS,
      view: 'front' as ProjectionView,
      choices: TUTORIAL_STEP_1_CHOICES,
      correctIndex: TUTORIAL_STEP_1_CORRECT_INDEX,
      prompt: 'FRONT VIEW: Follow the golden arrow and match the 3-2-1 height silhouette.',
    };
  }, [step]);

  const handleSelect = useCallback(
    (choiceIndex: number) => {
      if (attempt?.correct) return;
      const correct = choiceIndex === demo.correctIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choiceIndex, correct });
    },
    [attempt?.correct, demo.correctIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! The L-stack covers the full left column plus one top-middle block.',
          actionLabel: 'Try Front View',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Look straight down: every column with at least 1 cube fills its cell on the 3×3 grid.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Mastered! Left column rises 3 high, center 2, right 1.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Follow the golden FRONT arrow: left-to-right column heights are 3, 2, 1.',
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

      <IsometricShadowStage
        heights={demo.heights}
        view={demo.view}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={125}
        gradientPrefix={`tutorial-shadow-${step}`}
        compact
        t={t}
      />

      <ShadowChoiceGrid
        choices={demo.choices}
        view={demo.view}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.choiceIndex ?? null}
        correctChoiceIndex={attempt ? demo.correctIndex : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SpatialShadowCastScreen(props: SpatialShadowCastScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    shadowCastReducer,
    undefined,
    createInitialShadowCastState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof shadowCastReducer>[1]) => {
    const current = stateRef.current;
    const next = shadowCastReducer(current, action);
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

  const currentRound: ShadowCastRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.94);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 400,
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

  // Brief pause-safe feedback beat before advancing to the next sculpture.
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
          views: state.config.views.join(','),
          maxHeight: state.config.maxHeight,
          minCubes: state.config.minCubes,
          maxCubes: state.config.maxCubes,
          roundTimeMs: state.config.roundTimeMs,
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
          topCorrect: state.stats.topCorrect,
          frontCorrect: state.stats.frontCorrect,
          rightCorrect: state.stats.rightCorrect,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          settledAdaptiveLevel:
            state.difficulty === 'adaptive' ? state.staircase.level : null,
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

  const handleSelectChoice = useCallback(
    (choiceIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', choiceIndex, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard 1-4 shortcut support for rapid desktop testing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = ['1', '2', '3', '4'].indexOf(event.key);
      if (idx === -1) return;
      event.preventDefault();
      handleSelectChoice(idx);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectChoice, state.paused, state.phase]);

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
  const timerUrgent = timerProgress <= 0.28;
  const remainingSec = (state.roundRemainingMs / 1000).toFixed(1);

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
        <ShadowCastTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Active Projection View pill + Countdown */}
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
              testID={testId(GAME_ID, 'view-badge')}
              style={[
                styles.viewPill,
                {
                  backgroundColor: t.amberSoft,
                  borderColor: hexAlpha(t.amber, 0.7),
                },
              ]}>
              <ViewDirectionIcon view={currentRound.view} size={14} color={t.amberText} />
              <Text
                style={[
                  styles.viewPillText,
                  { color: t.amberText, fontFamily: BrioFonts.monoBold },
                ]}>
                {viewDisplayLabel(currentRound.view)}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'round-timer-text')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: timerUrgent ? t.coralSoft : t.surfaceAlt,
                  borderColor: timerUrgent ? hexAlpha(t.coral, 0.55) : t.border,
                },
              ]}>
              <Timer
                size={14}
                color={timerUrgent ? t.coral : t.inkMuted}
                strokeWidth={2.3}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: timerUrgent ? t.coral : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {remainingSec}s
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

          {/* Escher Citadel 3D Isometric Sculpture Stage with golden axis arrow */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <IsometricShadowStage
              heights={currentRound.heights}
              view={currentRound.view}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-shadow"
              t={t}
            />
          </Animated.View>

          {/* 2x2 Tactile 3x3 SVG Shadow Silhouette Grid */}
          <ShadowChoiceGrid
            choices={currentRound.choices}
            view={currentRound.view}
            onSelect={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenIndex={state.lastFeedback?.chosenIndex ?? null}
            correctChoiceIndex={state.lastFeedback?.correctChoiceIndex ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="choice"
            t={t}
          />

          {/* Compact mean-RT status readout */}
          {liveMeanRt !== null ? (
            <View style={styles.meanRtFooter} testID={testId(GAME_ID, 'mean-rt')}>
              <Text
                style={[
                  styles.meanRtText,
                  { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
                ]}>
                Avg {(liveMeanRt / 1000).toFixed(2)}s
              </Text>
            </View>
          ) : null}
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
            label="Top / Front / Side"
            value={`${state.stats.topCorrect} / ${state.stats.frontCorrect} / ${state.stats.rightCorrect}`}
            testID={testId(GAME_ID, 'result-views')}
          />
          <StatRow
            label="Mean time"
            value={
              summary.meanReactionMs !== null
                ? `${(summary.meanReactionMs / 1000).toFixed(2)}s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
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
    gap: 11,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
  viewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  viewPillText: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.6,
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
    aspectRatio: STAGE_VIEWBOX_WIDTH / STAGE_VIEWBOX_HEIGHT,
    maxHeight: 236,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 168,
    borderRadius: 18,
  },
  stageAxisBadgeWrap: {
    position: 'absolute',
  },
  stageAxisBadgeTop: {
    top: 10,
    left: 10,
  },
  stageAxisBadgeFront: {
    bottom: 10,
    left: 10,
  },
  stageAxisBadgeSide: {
    bottom: 10,
    right: 10,
  },
  stageAxisBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  stageAxisBadgeText: {
    color: '#1E1B4B',
    fontSize: 11.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    top: 10,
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
  choiceGrid: {
    gap: 10,
    paddingTop: 2,
  },
  choiceGridCompact: {
    gap: 8,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 10,
  },
  choiceTouchWrap: {
    flex: 1,
    minHeight: 74,
  },
  choiceTouchWrapCompact: {
    minHeight: 68,
  },
  choiceFace: {
    flex: 1,
    minHeight: 74,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  choiceFaceCompact: {
    minHeight: 68,
    borderRadius: 14,
    paddingVertical: 4,
  },
  meanRtFooter: {
    alignItems: 'center',
  },
  meanRtText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
