/**
 * Cross Section (`spatial-slice-view`) — 3D-to-2D Solid Slicing screen.
 *
 * Architectural Escher Citadel aesthetic:
 *  - Sculpted 3D geometric solids (sphere, cylinder, cone, cube, square pyramid,
 *    triangular prism, hexagonal prism, rectangular box) sliced by a luminous
 *    translucent golden cutting plane + glowing dashed intersection seam.
 *  - High-contrast cut-plane badge (`HORIZONTAL SLICE`, `VERTICAL THROUGH APEX`,
 *    `OBLIQUE DIAGONAL`, `CORNER DIAGONAL`, etc.) and brief geometric feedback
 *    explanation on reveal.
 *  - 2x2 grid of 4 tactile 2D cross-section shape cards pairing a crisp SVG
 *    silhouette with its bold canonical shape label (`minHeight >= 78`).
 */
import { Check, Flame, Layers, Timer, X } from 'lucide-react-native';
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
  Ellipse,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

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
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  computeSessionSummary,
  createInitialCrossSectionState,
  crossSectionReducer,
  getScenarioById,
  isPolyhedralSolid,
  pointsToSvgString,
  projectCuttingSheetQuad,
  projectIso,
  projectPolyhedronScene,
  shapeDisplayLabel,
  type CrossSectionRound,
  type CrossSectionShape,
  type FaceTone,
  type RoundFeedbackKind,
  type SliceScenario,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 650;
const MISS_FEEDBACK_MS = 1050;
const OPTION_CARD_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 78);

const GAME_DEF = parseGameDefinitionJson(gameJson);

const TUTORIAL_STEP_0_SCENARIO = getScenarioById('cylinder-horizontal');
const TUTORIAL_STEP_0_OPTIONS: readonly CrossSectionShape[] = [
  'circle',
  'ellipse',
  'rectangle',
  'square',
];
const TUTORIAL_STEP_0_CORRECT_INDEX = 0;

const TUTORIAL_STEP_1_SCENARIO = getScenarioById('cone-vertical-apex');
const TUTORIAL_STEP_1_OPTIONS: readonly CrossSectionShape[] = [
  'circle',
  'triangle',
  'trapezoid',
  'ellipse',
];
const TUTORIAL_STEP_1_CORRECT_INDEX = 1;

export interface SpatialSliceViewScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function faceFillForTone(tone: FaceTone, dark: boolean): string {
  switch (tone) {
    case 'top':
      return dark ? '#EFE5FF' : '#FFF7EA';
    case 'left':
      return dark ? '#7E91F8' : '#8FA0FF';
    case 'right':
      return dark ? '#3B4599' : '#4C58B8';
    case 'accent':
      return dark ? '#5C69C8' : '#6D7AE0';
  }
}

/**
 * Renders the curved 3D solids (`sphere`, `cylinder`, `cone`) plus their
 * luminous translucent golden cutting sheet and dashed golden intersection seam.
 */
function CurvedSolidSvgLayers({
  scenario,
  gradientPrefix,
  dark,
}: {
  scenario: SliceScenario;
  gradientPrefix: string;
  dark: boolean;
}) {
  const sheetQuad = useMemo(
    () => pointsToSvgString(projectCuttingSheetQuad(scenario.plane)),
    [scenario.plane],
  );

  const solidGradId = `${gradientPrefix}-curved-body`;
  const sphereGradId = `${gradientPrefix}-sphere-rad`;
  const sheetGradId = `${gradientPrefix}-sheet`;

  const strokeColor = dark ? '#161B47' : '#29327A';
  const topCapFill = dark ? '#EEE4FF' : '#FFF6E8';
  const goldStroke = dark ? '#FDE68A' : '#D97706';
  const goldSeam = '#FBBF24';

  const isHorizontal = Math.abs(scenario.plane.normal.z) > 0.95;
  const isVertical = Math.abs(scenario.plane.normal.z) < 0.05;

  if (scenario.solid === 'sphere') {
    const cx = 160;
    const cy = 118;
    const r = 54;
    const tiltDeg = isHorizontal ? 0 : -24;

    return (
      <G>
        <Defs>
          <RadialGradient id={sphereGradId} cx="36%" cy="30%" r="72%">
            <Stop offset="0%" stopColor={dark ? '#F5EEFF' : '#FFFDF8'} />
            <Stop offset="48%" stopColor={dark ? '#8B9BFF' : '#96A6FF'} />
            <Stop offset="100%" stopColor={dark ? '#2B337A' : '#3C47A0'} />
          </RadialGradient>
          <LinearGradient id={sheetGradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor="#FDE68A" stopOpacity="0.46" />
            <Stop offset="100%" stopColor="#F59E0B" stopOpacity="0.22" />
          </LinearGradient>
        </Defs>

        {/* Back luminous golden cutting sheet */}
        <Polygon
          points={sheetQuad}
          fill={`url(#${sheetGradId})`}
          stroke={goldStroke}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />

        {/* Sculpted 3D sphere body */}
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          fill={`url(#${sphereGradId})`}
          stroke={strokeColor}
          strokeWidth={1.5}
        />

        {/* Subtle latitude/longitude architectural contour arcs */}
        <Ellipse
          cx={cx}
          cy={cy}
          rx={r}
          ry={18}
          fill="none"
          stroke={dark ? 'rgba(255,255,255,0.20)' : 'rgba(41,50,122,0.16)'}
          strokeWidth={1}
          strokeDasharray="3 4"
        />

        {/* Luminous translucent front golden slice band */}
        <G transform={`rotate(${tiltDeg} ${cx} ${cy})`}>
          <Ellipse
            cx={cx}
            cy={cy - (isHorizontal ? 2 : 4)}
            rx={isHorizontal ? r : r * 0.96}
            ry={isHorizontal ? 19 : 21}
            fill="rgba(251, 191, 36, 0.24)"
            stroke={goldSeam}
            strokeWidth={2.4}
            strokeDasharray="6 3.5"
          />
        </G>

        {/* Translucent front sheet sheen */}
        <Polygon
          points={sheetQuad}
          fill="rgba(253, 230, 138, 0.14)"
          stroke={goldStroke}
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      </G>
    );
  }

  if (scenario.solid === 'cylinder') {
    const cx = 160;
    const topY = 66;
    const botY = 164;
    const rx = 46;
    const ry = 17;

    return (
      <G>
        <Defs>
          <LinearGradient id={solidGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={dark ? '#9CA9FF' : '#A9B6FF'} />
            <Stop offset="38%" stopColor={dark ? '#7E90F5' : '#8E9EFF'} />
            <Stop offset="100%" stopColor={dark ? '#313A86' : '#404CA8'} />
          </LinearGradient>
          <LinearGradient id={sheetGradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor="#FDE68A" stopOpacity="0.46" />
            <Stop offset="100%" stopColor="#F59E0B" stopOpacity="0.20" />
          </LinearGradient>
        </Defs>

        {/* Back golden cutting sheet */}
        <Polygon
          points={sheetQuad}
          fill={`url(#${sheetGradId})`}
          stroke={goldStroke}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />

        {/* Cylinder body */}
        <Path
          d={`M ${cx - rx} ${topY} L ${cx - rx} ${botY} A ${rx} ${ry} 0 0 0 ${cx + rx} ${botY} L ${cx + rx} ${topY} Z`}
          fill={`url(#${solidGradId})`}
          stroke={strokeColor}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        {/* Hidden back half of bottom rim */}
        <Path
          d={`M ${cx - rx} ${botY} A ${rx} ${ry} 0 0 1 ${cx + rx} ${botY}`}
          fill="none"
          stroke={dark ? 'rgba(255,255,255,0.22)' : 'rgba(41,50,122,0.22)'}
          strokeWidth={1}
          strokeDasharray="3 4"
        />
        {/* Cylinder sunlit top ellipse */}
        <Ellipse
          cx={cx}
          cy={topY}
          rx={rx}
          ry={ry}
          fill={topCapFill}
          stroke={strokeColor}
          strokeWidth={1.5}
        />

        {/* Exact dashed golden intersection contour on the cylinder */}
        {isHorizontal ? (
          <Ellipse
            cx={cx}
            cy={(topY + botY) / 2 - 2}
            rx={rx}
            ry={ry}
            fill="rgba(251, 191, 36, 0.25)"
            stroke={goldSeam}
            strokeWidth={2.5}
            strokeDasharray="6 3.5"
          />
        ) : isVertical ? (
          <G>
            <Polygon
              points={`${cx - rx},${topY} ${cx + rx},${topY} ${cx + rx},${botY} ${cx - rx},${botY}`}
              fill="rgba(251, 191, 36, 0.22)"
              stroke={goldSeam}
              strokeWidth={2.4}
              strokeDasharray="6 3.5"
              strokeLinejoin="round"
            />
          </G>
        ) : (
          <G transform={`rotate(-22 ${cx} ${(topY + botY) / 2})`}>
            <Ellipse
              cx={cx}
              cy={(topY + botY) / 2}
              rx={rx * 1.07}
              ry={ry * 1.15}
              fill="rgba(251, 191, 36, 0.26)"
              stroke={goldSeam}
              strokeWidth={2.5}
              strokeDasharray="6 3.5"
            />
          </G>
        )}

        {/* Front translucent golden sheet sheen */}
        <Polygon
          points={sheetQuad}
          fill="rgba(253, 230, 138, 0.14)"
          stroke={goldStroke}
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      </G>
    );
  }

  // Cone
  const cx = 160;
  const apexY = 52;
  const botY = 168;
  const rx = 52;
  const ry = 19;

  return (
    <G>
      <Defs>
        <LinearGradient id={solidGradId} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0%" stopColor={dark ? '#A5B2FF' : '#B1BEFF'} />
          <Stop offset="42%" stopColor={dark ? '#8092F5' : '#8E9FFF'} />
          <Stop offset="100%" stopColor={dark ? '#313A86' : '#414DA8'} />
        </LinearGradient>
        <LinearGradient id={sheetGradId} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor="#FDE68A" stopOpacity="0.46" />
          <Stop offset="100%" stopColor="#F59E0B" stopOpacity="0.20" />
        </LinearGradient>
      </Defs>

      {/* Back golden cutting sheet */}
      <Polygon
        points={sheetQuad}
        fill={`url(#${sheetGradId})`}
        stroke={goldStroke}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />

      {/* Cone body */}
      <Path
        d={`M ${cx} ${apexY} L ${cx - rx} ${botY} A ${rx} ${ry} 0 0 0 ${cx + rx} ${botY} Z`}
        fill={`url(#${solidGradId})`}
        stroke={strokeColor}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      {/* Hidden back rim of circular base */}
      <Path
        d={`M ${cx - rx} ${botY} A ${rx} ${ry} 0 0 1 ${cx + rx} ${botY}`}
        fill="none"
        stroke={dark ? 'rgba(255,255,255,0.24)' : 'rgba(41,50,122,0.22)'}
        strokeWidth={1}
        strokeDasharray="3 4"
      />
      {/* Subtle apex highlight */}
      <Circle cx={cx} cy={apexY} r={2.6} fill={topCapFill} />

      {/* Exact dashed golden intersection contour on the cone */}
      {isHorizontal ? (
        <Ellipse
          cx={cx}
          cy={112}
          rx={rx * 0.52}
          ry={ry * 0.52}
          fill="rgba(251, 191, 36, 0.28)"
          stroke={goldSeam}
          strokeWidth={2.5}
          strokeDasharray="5.5 3"
        />
      ) : isVertical ? (
        <Polygon
          points={`${cx},${apexY} ${cx - rx},${botY} ${cx + rx},${botY}`}
          fill="rgba(251, 191, 36, 0.24)"
          stroke={goldSeam}
          strokeWidth={2.4}
          strokeDasharray="6 3.5"
          strokeLinejoin="round"
        />
      ) : (
        <G transform={`rotate(-19 ${cx} 118)`}>
          <Ellipse
            cx={cx}
            cy={118}
            rx={rx * 0.62}
            ry={ry * 0.72}
            fill="rgba(251, 191, 36, 0.28)"
            stroke={goldSeam}
            strokeWidth={2.5}
            strokeDasharray="5.5 3"
          />
        </G>
      )}

      {/* Front translucent golden sheet sheen */}
      <Polygon
        points={sheetQuad}
        fill="rgba(253, 230, 138, 0.14)"
        stroke={goldStroke}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
    </G>
  );
}

/**
 * Architectural 3D Escher Citadel SVG stage rendering the active solid,
 * luminous golden cutting sheet, dashed intersection seam, solid & cut badges,
 * and instant feedback pill.
 */
function IsometricSliceStage({
  scenario,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  scenario: SliceScenario;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const polyScene = useMemo(() => {
    if (!isPolyhedralSolid(scenario.solid)) return null;
    return projectPolyhedronScene(scenario.solid, scenario.plane);
  }, [scenario.plane, scenario.solid]);

  const skyGradId = `${gradientPrefix}-sky`;
  const glowGradId = `${gradientPrefix}-glow`;
  const polySheetGradId = `${gradientPrefix}-poly-sheet`;

  const skyTop = t.dark ? '#111536' : '#F4EFFF';
  const skyMid = t.dark ? '#1D2254' : '#E5DCFA';
  const skyLow = t.dark ? '#2D2B6A' : '#D2C4F2';
  const citadelSilhouette = t.dark ? '#121536' : '#B7A5E5';
  const shadowFill = t.dark ? 'rgba(6, 9, 28, 0.42)' : 'rgba(56, 62, 138, 0.16)';
  const edgeStroke = t.dark ? '#141944' : '#262E72';
  const hiddenEdgeStroke = t.dark
    ? 'rgba(220, 226, 255, 0.20)'
    : 'rgba(45, 53, 128, 0.20)';
  const goldStroke = t.dark ? '#FDE68A' : '#D97706';
  const goldSeam = '#FBBF24';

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

  const shadowCenter = projectIso({ x: 0, y: 0, z: -1.18 });

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'solid-stage')}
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
            <Stop offset="0%" stopColor={t.dark ? '#C4B5FD' : '#FFFFFF'} stopOpacity="0.50" />
            <Stop offset="100%" stopColor={t.dark ? '#6366F1' : '#DDD6FE'} stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id={polySheetGradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor="#FDE68A" stopOpacity="0.48" />
            <Stop offset="100%" stopColor="#F59E0B" stopOpacity="0.22" />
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

        {/* Zenith halo behind the 3D solid */}
        <Circle cx={160} cy={116} r={92} fill={`url(#${glowGradId})`} />

        {/* Distant stepped architectural silhouettes */}
        <Path
          d="M 0 212 L 26 212 L 26 188 L 40 176 L 54 188 L 54 206 L 88 206 L 88 218 L 232 218 L 232 202 L 260 202 L 260 180 L 276 168 L 292 180 L 292 210 L 320 210 L 320 232 L 0 232 Z"
          fill={citadelSilhouette}
          opacity={t.dark ? 0.44 : 0.26}
        />

        {/* Grounded plinth shadow beneath the solid */}
        <Ellipse
          cx={shadowCenter.x}
          cy={Math.min(204, shadowCenter.y + 12)}
          rx={62}
          ry={16}
          fill={shadowFill}
        />

        {polyScene !== null ? (
          <G>
            {/* Subtle dashed structural back-edges */}
            <G>
              {polyScene.hiddenEdges.map((edge) => (
                <Line
                  key={edge.key}
                  x1={edge.x1}
                  y1={edge.y1}
                  x2={edge.x2}
                  y2={edge.y2}
                  stroke={hiddenEdgeStroke}
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />
              ))}
            </G>

            {/* Far half of the solid (behind the cutting plane) */}
            <G>
              {polyScene.farFaces.map((face) => (
                <Polygon
                  key={face.key}
                  points={face.points}
                  fill={faceFillForTone(face.tone, t.dark)}
                  stroke={edgeStroke}
                  strokeWidth={1.35}
                  strokeLinejoin="round"
                />
              ))}
            </G>

            {/* Luminous translucent golden cutting sheet */}
            <Polygon
              points={polyScene.sheetPoints}
              fill={`url(#${polySheetGradId})`}
              stroke={goldStroke}
              strokeWidth={1.7}
              strokeLinejoin="round"
            />

            {/* Soft golden highlight along the interior slice polygon */}
            {polyScene.cutPolygonPoints.length > 0 ? (
              <Polygon
                points={polyScene.cutPolygonPoints}
                fill="rgba(251, 191, 36, 0.34)"
                stroke={goldSeam}
                strokeWidth={1.6}
                strokeDasharray="5 3"
                strokeLinejoin="round"
              />
            ) : null}

            {/* Near half of the solid (in front of the cutting plane) */}
            <G opacity={0.88}>
              {polyScene.nearFaces.map((face) => (
                <Polygon
                  key={face.key}
                  points={face.points}
                  fill={faceFillForTone(face.tone, t.dark)}
                  stroke={edgeStroke}
                  strokeWidth={1.35}
                  strokeLinejoin="round"
                />
              ))}
            </G>

            {/* Crisp dashed golden intersection seam across visible front faces */}
            <G>
              {polyScene.visibleCutSegments.map((seg) => (
                <Line
                  key={seg.key}
                  x1={seg.x1}
                  y1={seg.y1}
                  x2={seg.x2}
                  y2={seg.y2}
                  stroke={goldSeam}
                  strokeWidth={2.6}
                  strokeDasharray="5.5 3"
                  strokeLinecap="round"
                />
              ))}
            </G>
          </G>
        ) : (
          <CurvedSolidSvgLayers
            scenario={scenario}
            gradientPrefix={gradientPrefix}
            dark={t.dark}
          />
        )}
      </Svg>

      {/* Top-left solid name pill */}
      <View
        style={[styles.solidLabelWrap, { pointerEvents: 'none' }]}
        testID={testId(GAME_ID, compact ? 'tutorial-solid-label' : 'solid-label')}>
        <View
          style={[
            styles.solidLabelPill,
            {
              backgroundColor: t.dark ? 'rgba(17, 21, 54, 0.84)' : 'rgba(255, 253, 251, 0.90)',
              borderColor: t.dark ? 'rgba(196, 206, 255, 0.32)' : '#C8BFE8',
            },
          ]}>
          <Text
            style={[
              styles.solidLabelText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {scenario.solidLabel}
          </Text>
        </View>
      </View>

      {/* Top-right luminous golden cut-plane badge */}
      <View
        style={[styles.cutBadgeWrap, { pointerEvents: 'none' }]}
        testID={testId(GAME_ID, compact ? 'tutorial-cut-badge' : 'cut-badge')}>
        <View
          style={[
            styles.cutBadgePill,
            {
              backgroundColor: t.dark ? 'rgba(245, 158, 11, 0.92)' : '#F59E0B',
              borderColor: '#FEF3C7',
            },
          ]}>
          <Text style={[styles.cutBadgeText, { fontFamily: BrioFonts.monoBold }]}>
            {scenario.cutBadge}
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
                  : 'SLICE MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Crisp 2D geometric silhouette SVG for each canonical cross-section shape. */
function CrossSectionShapeIcon({
  shape,
  fill,
  stroke,
  size = 44,
}: {
  shape: CrossSectionShape;
  fill: string;
  stroke: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" preserveAspectRatio="xMidYMid meet">
      {shape === 'circle' ? (
        <Circle cx={32} cy={32} r={21} fill={fill} stroke={stroke} strokeWidth={2.6} />
      ) : null}
      {shape === 'ellipse' ? (
        <Ellipse cx={32} cy={32} rx={26} ry={15} fill={fill} stroke={stroke} strokeWidth={2.6} />
      ) : null}
      {shape === 'square' ? (
        <Rect
          x={13}
          y={13}
          width={38}
          height={38}
          rx={3}
          fill={fill}
          stroke={stroke}
          strokeWidth={2.6}
        />
      ) : null}
      {shape === 'rectangle' ? (
        <Rect
          x={7}
          y={18}
          width={50}
          height={28}
          rx={3}
          fill={fill}
          stroke={stroke}
          strokeWidth={2.6}
        />
      ) : null}
      {shape === 'triangle' ? (
        <Polygon
          points="32,10 55,52 9,52"
          fill={fill}
          stroke={stroke}
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
      ) : null}
      {shape === 'trapezoid' ? (
        <Polygon
          points="19,16 45,16 56,50 8,50"
          fill={fill}
          stroke={stroke}
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
      ) : null}
      {shape === 'pentagon' ? (
        <Polygon
          points="32,9 54,25 46,52 18,52 10,25"
          fill={fill}
          stroke={stroke}
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
      ) : null}
      {shape === 'hexagon' ? (
        <Polygon
          points="32,9 52,20 52,44 32,55 12,44 12,20"
          fill={fill}
          stroke={stroke}
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
      ) : null}
    </Svg>
  );
}

type ChoiceTone = 'idle' | 'correct' | 'wrong' | 'hint';

function CrossSectionChoiceCard({
  shape,
  index,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  shape: CrossSectionShape;
  index: number;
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
        border: hexAlpha('#FFFFFF', 0.46),
        lip: t.mintLip,
        shapeFill: '#FFFFFF',
        shapeStroke: '#065F46',
        labelInk: '#FFFFFF',
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.46),
        lip: t.coralLip,
        shapeFill: '#FFFFFF',
        shapeStroke: '#881337',
        labelInk: '#FFFFFF',
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        shapeFill: t.mint,
        shapeStroke: t.mintLip,
        labelInk: t.ink,
      };
    }
    return {
      bg: t.dark ? '#1C2454' : '#FFFDFB',
      border: t.dark ? 'rgba(176, 190, 255, 0.30)' : '#D6CEF2',
      lip: t.dark ? '#0B102E' : '#B5A9E2',
      shapeFill: t.dark ? '#C7D2FE' : '#4338CA',
      shapeStroke: t.dark ? '#818CF8' : '#1E1B4B',
      labelInk: t.ink,
    };
  }, [t, tone]);

  const label = shapeDisplayLabel(shape);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`${label} cross section`}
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
      style={styles.choiceTouchWrap}>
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
        <CrossSectionShapeIcon
          shape={shape}
          fill={palette.shapeFill}
          stroke={palette.shapeStroke}
          size={compact ? 38 : 44}
        />
        <Text
          style={[
            styles.choiceLabel,
            { color: palette.labelInk, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function CrossSectionChoiceGrid({
  options,
  onSelect,
  disabled,
  chosenIndex,
  correctIndex,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  options: readonly CrossSectionShape[];
  onSelect: (index: number) => void;
  disabled: boolean;
  chosenIndex: number | null;
  correctIndex: number | null;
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
    if (index === correctIndex) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.choiceGrid, compact ? styles.choiceGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.choiceRow}>
        {[0, 1].map((idx) => {
          const shape = options[idx];
          if (!shape) return null;
          return (
            <CrossSectionChoiceCard
              key={idx}
              shape={shape}
              index={idx}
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
          const shape = options[idx];
          if (!shape) return null;
          return (
            <CrossSectionChoiceCard
              key={idx}
              shape={shape}
              index={idx}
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
 * Interactive 2-step guided practice inside `<TutorialFrame>`:
 *  - Step 0: Cylinder + Horizontal slice -> Circle
 *  - Step 1: Cone + Vertical slice through apex -> Triangle
 */
function CrossSectionTutorial({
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
        scenario: TUTORIAL_STEP_0_SCENARIO,
        options: TUTORIAL_STEP_0_OPTIONS,
        correctIndex: TUTORIAL_STEP_0_CORRECT_INDEX,
        prompt: 'A golden plane slices straight across this cylinder. Pick the 2D cut shape.',
      };
    }
    return {
      scenario: TUTORIAL_STEP_1_SCENARIO,
      options: TUTORIAL_STEP_1_OPTIONS,
      correctIndex: TUTORIAL_STEP_1_CORRECT_INDEX,
      prompt: 'Now slice vertically straight through the cone apex. What shape appears?',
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
          message: TUTORIAL_STEP_0_SCENARIO.explanation,
          actionLabel: 'Try Cone Slice',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Imagine looking straight down at the flat cut across a round cylinder.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: TUTORIAL_STEP_1_SCENARIO.explanation,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'The plane cuts from the pointed tip down both slanted sides to the flat base.',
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

      <IsometricSliceStage
        scenario={demo.scenario}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={140}
        gradientPrefix={`tutorial-slice-${step}`}
        compact
        t={t}
      />

      <CrossSectionChoiceGrid
        options={demo.options}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.choiceIndex ?? null}
        correctIndex={attempt ? demo.correctIndex : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SpatialSliceViewScreen(props: SpatialSliceViewScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    crossSectionReducer,
    undefined,
    createInitialCrossSectionState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof crossSectionReducer>[1]) => {
    const current = stateRef.current;
    const next = crossSectionReducer(current, action);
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

  const currentRound: CrossSectionRound | null = state.rounds[state.roundIndex] ?? null;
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

  // First launch opens the 2-step interactive tutorial automatically.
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

  // Brief pause-safe feedback beat showing the explanation note before advancing.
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
    `slice-round-${state.roundIndex}`,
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
          tiers: state.config.allowedTiers.join(','),
          roundLimitMs: state.config.roundLimitMs,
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
          maxStreak: state.stats.maxStreak,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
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

  // Web keyboard 1-4 shortcuts for fast desktop play.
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

  const timerProgress =
    currentRound && currentRound.roundLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.roundLimitMs))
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
        <CrossSectionTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry row: Streak flame + Tier badge + Countdown */}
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
              testID={testId(GAME_ID, 'tier-badge')}
              style={[
                styles.tierPill,
                {
                  backgroundColor: t.amberSoft,
                  borderColor: hexAlpha(t.amber, 0.7),
                },
              ]}>
              <Layers size={14} color={t.amberText} strokeWidth={2.5} />
              <Text
                style={[
                  styles.tierPillText,
                  { color: t.amberText, fontFamily: BrioFonts.monoBold },
                ]}>
                TIER {currentRound.scenario.tier}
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

          {/* Escher Citadel 3D Solid & Golden Cutting Plane Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <IsometricSliceStage
              scenario={currentRound.scenario}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-slice"
              t={t}
            />
          </Animated.View>

          {/* Brief geometric explanation note revealed on feedback */}
          {state.lastFeedback !== null ? (
            <View
              testID={testId(GAME_ID, 'feedback-explanation')}
              style={[
                styles.explanationBanner,
                {
                  backgroundColor:
                    state.lastFeedback.kind === 'correct' ? t.mintSoft : t.coralSoft,
                  borderColor:
                    state.lastFeedback.kind === 'correct'
                      ? hexAlpha(t.mint, 0.55)
                      : hexAlpha(t.coral, 0.55),
                },
              ]}>
              <Text
                style={[
                  styles.explanationText,
                  { color: t.ink, fontFamily: BrioFonts.semibold },
                ]}>
                {state.lastFeedback.explanation}
              </Text>
            </View>
          ) : null}

          {/* 2x2 Sculpted 2D Silhouette Choice Grid */}
          <CrossSectionChoiceGrid
            options={currentRound.options}
            onSelect={handleSelectChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenIndex={state.lastFeedback?.chosenIndex ?? null}
            correctIndex={state.lastFeedback?.correctIndex ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="choice"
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
                ? `${(summary.meanCorrectRtMs / 1000).toFixed(2)}s`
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
    gap: 10,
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
  tierPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  tierPillText: {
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
    maxHeight: 232,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 168,
    borderRadius: 18,
  },
  solidLabelWrap: {
    position: 'absolute',
    top: 10,
    left: 10,
  },
  solidLabelPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  solidLabelText: {
    fontSize: 12,
    fontWeight: '700',
  },
  cutBadgeWrap: {
    position: 'absolute',
    bottom: 10,
    right: 10,
  },
  cutBadgePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  cutBadgeText: {
    color: '#1C1406',
    fontSize: 11,
    fontWeight: '800',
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
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  explanationBanner: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  explanationText: {
    fontSize: 12.5,
    lineHeight: 17,
    textAlign: 'center',
  },
  choiceGrid: {
    gap: 10,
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
    minHeight: OPTION_CARD_MIN_HEIGHT,
  },
  choiceFace: {
    flex: 1,
    minHeight: OPTION_CARD_MIN_HEIGHT,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    gap: 4,
  },
  choiceFaceCompact: {
    minHeight: Math.max(MIN_TOUCH_TARGET, 70),
    borderRadius: 15,
    paddingVertical: 6,
  },
  choiceLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  tutorialStepPrompt: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 8,
  },
});
