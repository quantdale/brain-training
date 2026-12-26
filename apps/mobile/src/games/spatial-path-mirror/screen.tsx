/**
 * Symmetry Trace (`spatial-path-mirror`) — 2D Axial Reflection screen.
 *
 * Monument Valley Escher Citadel blueprint aesthetic:
 *  - Top architectural blueprint stage renders a 4x4 lattice with a directed
 *    asymmetric trail (hollow Start Circle -> bold End Arrowhead) and a glowing
 *    golden dashed mirror axis line + bold axis badge.
 *  - Below the stage: a 2x2 grid of 4 strictly distinct 4x4 SVG candidate tiles
 *    (`minHeight: 82`) sculpted with tactile 3D lips (`borderBottomWidth: 4`).
 *  - Post-answer feedback highlights the exact reflected trajectory in emerald
 *    both on the answer card and as a ghosted reflection overlay on the stage.
 */
import { Check, Flame, Sparkles, Timer, X } from 'lucide-react-native';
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
import Svg, { Circle, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';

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
  GRID_SIZE,
  SCORING_VERSION,
  axisBadgeLabel,
  buildPathMirrorRound,
  computeSessionSummary,
  createInitialSymmetryTraceState,
  meanOf,
  symmetryTraceReducer,
  type ChoiceLetter,
  type GridPoint,
  type MirrorAxis,
  type MirrorCandidate,
  type PathMirrorRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 460;
const MISS_FEEDBACK_MS = 860;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface SymmetryTraceScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

const TUTORIAL_STEP_0_PATH: readonly GridPoint[] = [
  { row: 0, col: 0 },
  { row: 1, col: 0 },
  { row: 2, col: 0 },
  { row: 2, col: 1 },
];

const TUTORIAL_STEP_1_PATH: readonly GridPoint[] = [
  { row: 0, col: 0 },
  { row: 0, col: 1 },
  { row: 0, col: 2 },
  { row: 1, col: 2 },
  { row: 1, col: 1 },
];

interface PixelPoint {
  readonly x: number;
  readonly y: number;
}

function latticeToPixel(
  pt: GridPoint,
  size: number,
  pad: number,
  gridSize: number = GRID_SIZE,
): PixelPoint {
  const step = (size - pad * 2) / Math.max(1, gridSize - 1);
  return {
    x: pad + pt.col * step,
    y: pad + pt.row * step,
  };
}

function computeArrowheadPolygon(
  from: PixelPoint,
  to: PixelPoint,
  headLen: number,
  headHalfWidth: number,
): { readonly polygonPoints: string; readonly trimmedEnd: PixelPoint } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const tipX = to.x + ux * (headLen * 0.34);
  const tipY = to.y + uy * (headLen * 0.34);
  const baseX = to.x - ux * (headLen * 0.66);
  const baseY = to.y - uy * (headLen * 0.66);

  const leftX = baseX + px * headHalfWidth;
  const leftY = baseY + py * headHalfWidth;
  const rightX = baseX - px * headHalfWidth;
  const rightY = baseY - py * headHalfWidth;

  return {
    polygonPoints: `${tipX.toFixed(1)},${tipY.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`,
    trimmedEnd: { x: baseX, y: baseY },
  };
}

function mirrorAxisSegment(
  axis: MirrorAxis,
  size: number,
  inset: number,
): { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number } {
  const mid = size / 2;
  switch (axis) {
    case 'vertical':
      return { x1: mid, y1: inset, x2: mid, y2: size - inset };
    case 'horizontal':
      return { x1: inset, y1: mid, x2: size - inset, y2: mid };
    case 'diag-main':
      return { x1: inset, y1: inset, x2: size - inset, y2: size - inset };
    case 'diag-anti':
      return { x1: size - inset, y1: inset, x2: inset, y2: size - inset };
  }
}

/**
 * Reusable 4x4 SVG lattice renderer for directed trails:
 *  - Hollow Start Circle at `points[0]`
 *  - Bold End Arrowhead at `points[last]`
 *  - Optional glowing golden dashed mirror axis line (on source stage)
 *  - Optional emerald ghosted reflection overlay (during post-answer feedback)
 */
function DirectedTrailSvg({
  points,
  size,
  gridSize = GRID_SIZE,
  axis = null,
  ghostPath = null,
  trailColor,
  trailGlowColor,
  nodeColor,
  gridLineColor,
  canvasBg,
  ghostColor,
  compact = false,
}: {
  readonly points: readonly GridPoint[];
  readonly size: number;
  readonly gridSize?: number;
  readonly axis?: MirrorAxis | null;
  readonly ghostPath?: readonly GridPoint[] | null;
  readonly trailColor: string;
  readonly trailGlowColor: string;
  readonly nodeColor: string;
  readonly gridLineColor: string;
  readonly canvasBg: string;
  readonly ghostColor?: string;
  readonly compact?: boolean;
}) {
  const pad = compact ? 13 : 24;
  const strokeWidth = compact ? 3.2 : 4.8;
  const glowWidth = compact ? 6.5 : 10.5;
  const startRadius = compact ? 4.4 : 6.8;
  const startStroke = compact ? 2.4 : 3.2;
  const waypointRadius = compact ? 1.8 : 2.8;
  const nodeRadius = compact ? 2 : 3.1;
  const headLen = compact ? 9.5 : 14.5;
  const headHalfWidth = compact ? 5.2 : 7.8;

  const pixelPts = useMemo(
    () => points.map((pt) => latticeToPixel(pt, size, pad, gridSize)),
    [gridSize, pad, points, size],
  );

  const ghostPixelPts = useMemo(
    () => (ghostPath ? ghostPath.map((pt) => latticeToPixel(pt, size, pad, gridSize)) : null),
    [ghostPath, gridSize, pad, size],
  );

  const arrow = useMemo(() => {
    if (pixelPts.length < 2) return null;
    return computeArrowheadPolygon(
      pixelPts[pixelPts.length - 2],
      pixelPts[pixelPts.length - 1],
      headLen,
      headHalfWidth,
    );
  }, [headHalfWidth, headLen, pixelPts]);

  const ghostArrow = useMemo(() => {
    if (!ghostPixelPts || ghostPixelPts.length < 2) return null;
    return computeArrowheadPolygon(
      ghostPixelPts[ghostPixelPts.length - 2],
      ghostPixelPts[ghostPixelPts.length - 1],
      headLen * 0.9,
      headHalfWidth * 0.9,
    );
  }, [ghostPixelPts, headHalfWidth, headLen]);

  const mainPolylineStr = useMemo(() => {
    if (pixelPts.length === 0) return '';
    const pts = arrow ? [...pixelPts.slice(0, -1), arrow.trimmedEnd] : pixelPts;
    return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  }, [arrow, pixelPts]);

  const ghostPolylineStr = useMemo(() => {
    if (!ghostPixelPts || ghostPixelPts.length === 0) return '';
    const pts = ghostArrow
      ? [...ghostPixelPts.slice(0, -1), ghostArrow.trimmedEnd]
      : ghostPixelPts;
    return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  }, [ghostArrow, ghostPixelPts]);

  const axisSeg = axis ? mirrorAxisSegment(axis, size, compact ? 4 : 8) : null;
  const gridIndices = useMemo(
    () => Array.from({ length: gridSize }, (_, i) => i),
    [gridSize],
  );

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {/* Subtle 4x4 orthogonal lattice hairlines */}
      {gridIndices.map((idx) => {
        const a = latticeToPixel({ row: idx, col: 0 }, size, pad, gridSize);
        const b = latticeToPixel({ row: idx, col: gridSize - 1 }, size, pad, gridSize);
        const c = latticeToPixel({ row: 0, col: idx }, size, pad, gridSize);
        const d = latticeToPixel({ row: gridSize - 1, col: idx }, size, pad, gridSize);
        return (
          <Path
            key={`grid-${idx}`}
            d={`M ${a.x} ${a.y} L ${b.x} ${b.y} M ${c.x} ${c.y} L ${d.x} ${d.y}`}
            stroke={gridLineColor}
            strokeWidth={compact ? 0.9 : 1.1}
          />
        );
      })}

      {/* 16 Lattice node sockets */}
      {gridIndices.map((r) =>
        gridIndices.map((c) => {
          const p = latticeToPixel({ row: r, col: c }, size, pad, gridSize);
          return (
            <Circle
              key={`node-${r}-${c}`}
              cx={p.x}
              cy={p.y}
              r={nodeRadius}
              fill={nodeColor}
            />
          );
        }),
      )}

      {/* Glowing golden dashed mirror axis line */}
      {axisSeg ? (
        <>
          <Line
            x1={axisSeg.x1}
            y1={axisSeg.y1}
            x2={axisSeg.x2}
            y2={axisSeg.y2}
            stroke="rgba(245, 184, 46, 0.30)"
            strokeWidth={compact ? 5 : 9}
            strokeLinecap="round"
          />
          <Line
            x1={axisSeg.x1}
            y1={axisSeg.y1}
            x2={axisSeg.x2}
            y2={axisSeg.y2}
            stroke="#F5B82E"
            strokeWidth={compact ? 2 : 3}
            strokeDasharray={compact ? '5 4' : '8 5'}
            strokeLinecap="round"
          />
          <Circle cx={axisSeg.x1} cy={axisSeg.y1} r={compact ? 2.5 : 4} fill="#F5B82E" />
          <Circle cx={axisSeg.x2} cy={axisSeg.y2} r={compact ? 2.5 : 4} fill="#F5B82E" />
        </>
      ) : null}

      {/* Optional emerald reflected trail overlay during post-answer feedback */}
      {ghostPixelPts && ghostColor && ghostPolylineStr ? (
        <>
          <Polyline
            points={ghostPolylineStr}
            fill="none"
            stroke={hexAlpha(ghostColor, 0.25)}
            strokeWidth={glowWidth * 0.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Polyline
            points={ghostPolylineStr}
            fill="none"
            stroke={ghostColor}
            strokeWidth={strokeWidth * 0.85}
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {ghostArrow ? <Polygon points={ghostArrow.polygonPoints} fill={ghostColor} /> : null}
          <Circle
            cx={ghostPixelPts[0].x}
            cy={ghostPixelPts[0].y}
            r={startRadius * 0.85}
            fill={canvasBg}
            stroke={ghostColor}
            strokeWidth={startStroke * 0.9}
          />
        </>
      ) : null}

      {/* Main directed polyline trail */}
      {mainPolylineStr ? (
        <>
          <Polyline
            points={mainPolylineStr}
            fill="none"
            stroke={trailGlowColor}
            strokeWidth={glowWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Polyline
            points={mainPolylineStr}
            fill="none"
            stroke={trailColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : null}

      {/* Intermediate vertex pips */}
      {pixelPts.slice(1, -1).map((pt, idx) => (
        <Circle
          key={`wp-${idx}`}
          cx={pt.x}
          cy={pt.y}
          r={waypointRadius}
          fill={trailColor}
        />
      ))}

      {/* Bold End Arrowhead */}
      {arrow ? <Polygon points={arrow.polygonPoints} fill={trailColor} /> : null}

      {/* Hollow Start Circle */}
      {pixelPts.length > 0 ? (
        <Circle
          cx={pixelPts[0].x}
          cy={pixelPts[0].y}
          r={startRadius}
          fill={canvasBg}
          stroke={trailColor}
          strokeWidth={startStroke}
        />
      ) : null}
    </Svg>
  );
}

/**
 * Top Escher Citadel architectural blueprint stage showing the source directed
 * trail, glowing golden mirror axis line, and bold mirror axis badge.
 */
function MirrorBlueprintStage({
  round,
  feedbackKind,
  pointsEarned,
  compact = false,
  testIdPrefix,
  t,
}: {
  readonly round: PathMirrorRound;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly pointsEarned?: number;
  readonly compact?: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const blueprintBg = t.dark ? '#111A3B' : '#F8F1E5';
  const blueprintGrid = t.dark ? 'rgba(148, 178, 255, 0.12)' : 'rgba(65, 86, 155, 0.10)';
  const blueprintCorner = t.dark ? 'rgba(255, 212, 121, 0.50)' : 'rgba(164, 114, 52, 0.48)';
  const trailColor = t.dark ? '#7CC4FF' : '#2647A8';
  const trailGlow = t.dark ? 'rgba(124, 196, 255, 0.25)' : 'rgba(38, 71, 168, 0.16)';
  const nodeColor = t.dark ? 'rgba(173, 198, 255, 0.34)' : 'rgba(65, 86, 155, 0.28)';
  const latticeLine = t.dark ? 'rgba(148, 178, 255, 0.14)' : 'rgba(65, 86, 155, 0.12)';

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
          ? '#090E24'
          : '#BA9D77';

  const canvasSize = compact ? 156 : 188;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-blueprint' : 'blueprint-frame')}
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
      {/* Escher Citadel drafting backdrop */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" viewBox="0 0 300 240" preserveAspectRatio="none">
          <Rect x={0} y={0} width={300} height={240} fill={blueprintBg} />
          {[30, 60, 90, 120, 150, 180, 210, 240, 270].map((x) => (
            <Line
              key={`vx-${x}`}
              x1={x}
              y1={0}
              x2={x}
              y2={240}
              stroke={blueprintGrid}
              strokeWidth={1}
            />
          ))}
          {[24, 48, 72, 96, 120, 144, 168, 192, 216].map((y) => (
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
          <Path d="M 12 216 L 12 228 L 24 228" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
          <Path d="M 276 228 L 288 228 L 288 216" fill="none" stroke={blueprintCorner} strokeWidth={1.6} />
        </Svg>
      </View>

      {/* Bold golden axis badge */}
      <View style={[styles.axisBadgeRow, { pointerEvents: 'none' }]}>
        <View
          testID={testId(GAME_ID, testIdPrefix, 'axis-badge')}
          style={[
            styles.axisBadge,
            {
              backgroundColor: t.dark ? 'rgba(26, 37, 82, 0.92)' : 'rgba(255, 250, 240, 0.95)',
              borderColor: t.dark ? 'rgba(245, 184, 46, 0.52)' : '#D6A442',
            },
          ]}>
          <Sparkles size={13} color={t.amber} strokeWidth={2.5} />
          <Text
            style={[
              styles.axisBadgeText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {axisBadgeLabel(round.axis)}
          </Text>
        </View>
      </View>

      {/* Source 4x4 SVG path grid with mirror axis */}
      <View style={styles.stageSvgCenter}>
        <DirectedTrailSvg
          points={round.sourcePath}
          size={canvasSize}
          gridSize={round.gridSize}
          axis={round.axis}
          ghostPath={feedbackKind !== null ? round.mirroredPath : null}
          trailColor={trailColor}
          trailGlowColor={trailGlow}
          nodeColor={nodeColor}
          gridLineColor={latticeLine}
          canvasBg={blueprintBg}
          ghostColor={t.mint}
        />
      </View>

      {/* Post-answer feedback overlay pill */}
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
                ? `+${pointsEarned ?? 0} · MATCH ${round.expectedChoice}`
                : feedbackKind === 'timeout'
                  ? `TIME'S UP · ${round.expectedChoice}`
                  : `MIRROR IS ${round.expectedChoice}`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type CandidateTone = 'idle' | 'correct' | 'wrong' | 'hint';

function resolveCandidatePalette(tone: CandidateTone, t: BrioTheme) {
  if (tone === 'correct' || tone === 'hint') {
    return {
      bg: t.mint,
      border: hexAlpha('#FFFFFF', 0.55),
      lip: t.mintLip,
      badgeBg: hexAlpha('#042F1E', 0.28),
      badgeInk: '#FFFFFF',
      trail: '#FFFFFF',
      trailGlow: 'rgba(255, 255, 255, 0.30)',
      node: 'rgba(255, 255, 255, 0.38)',
      grid: 'rgba(255, 255, 255, 0.16)',
    };
  }
  if (tone === 'wrong') {
    return {
      bg: t.coral,
      border: hexAlpha('#FFFFFF', 0.55),
      lip: t.coralLip,
      badgeBg: hexAlpha('#4A0B14', 0.30),
      badgeInk: '#FFFFFF',
      trail: '#FFFFFF',
      trailGlow: 'rgba(255, 255, 255, 0.28)',
      node: 'rgba(255, 255, 255, 0.36)',
      grid: 'rgba(255, 255, 255, 0.16)',
    };
  }
  if (t.dark) {
    return {
      bg: '#1A2650',
      border: 'rgba(136, 169, 255, 0.34)',
      lip: '#0B122C',
      badgeBg: 'rgba(124, 196, 255, 0.18)',
      badgeInk: '#DCEAFF',
      trail: '#8FD0FF',
      trailGlow: 'rgba(143, 208, 255, 0.24)',
      node: 'rgba(173, 198, 255, 0.34)',
      grid: 'rgba(148, 178, 255, 0.14)',
    };
  }
  return {
    bg: '#FFFFFF',
    border: '#CFD9F0',
    lip: '#A9B9DE',
    badgeBg: '#EDF2FF',
    badgeInk: '#1F3A8A',
    trail: '#2447A6',
    trailGlow: 'rgba(36, 71, 166, 0.16)',
    node: 'rgba(65, 86, 155, 0.28)',
    grid: 'rgba(65, 86, 155, 0.11)',
  };
}

/**
 * Single sculpted 3D SVG candidate trajectory tile (`minHeight: 82`).
 */
function CandidatePathTile({
  candidate,
  gridSize,
  tone,
  disabled,
  reducedMotion,
  compact,
  testID: tileTestID,
  onPress,
  t,
}: {
  readonly candidate: MirrorCandidate;
  readonly gridSize: number;
  readonly tone: CandidateTone;
  readonly disabled: boolean;
  readonly reducedMotion: boolean;
  readonly compact?: boolean;
  readonly testID: string;
  readonly onPress: (choice: ChoiceLetter) => void;
  readonly t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const palette = useMemo(() => resolveCandidatePalette(tone, t), [t, tone]);
  const svgSize = compact ? 74 : 84;

  return (
    <Pressable
      testID={tileTestID}
      accessibilityRole="button"
      accessibilityLabel={`Mirrored trajectory option ${candidate.choice}`}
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
        onPress(candidate.choice);
      }}
      style={styles.candidatePressable}>
      <Animated.View
        style={[
          styles.candidateCard,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View
          style={[
            styles.candidateLetterBadge,
            { backgroundColor: palette.badgeBg, pointerEvents: 'none' },
          ]}>
          <Text
            style={[
              styles.candidateLetterText,
              { color: palette.badgeInk, fontFamily: BrioFonts.display },
            ]}>
            {candidate.choice}
          </Text>
        </View>

        {tone === 'correct' || tone === 'hint' ? (
          <View
            style={[
              styles.candidateCheckBadge,
              { backgroundColor: '#FFFFFF', pointerEvents: 'none' },
            ]}>
            <Check size={11} color={t.mint} strokeWidth={3.5} />
          </View>
        ) : null}

        <View style={[styles.candidateSvgWrap, { pointerEvents: 'none' }]}>
          <DirectedTrailSvg
            points={candidate.points}
            size={svgSize}
            gridSize={gridSize}
            trailColor={palette.trail}
            trailGlowColor={palette.trailGlow}
            nodeColor={palette.node}
            gridLineColor={palette.grid}
            canvasBg={palette.bg}
            compact
          />
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 grid of 4 strictly distinct 4x4 SVG candidate path tiles.
 */
function CandidateTileGrid({
  round,
  onSelectChoice,
  disabled,
  chosenChoice,
  feedbackKind,
  reducedMotion,
  compact = false,
  testIdPrefix,
  t,
}: {
  readonly round: PathMirrorRound;
  readonly onSelectChoice: (choice: ChoiceLetter) => void;
  readonly disabled: boolean;
  readonly chosenChoice: ChoiceLetter | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly reducedMotion: boolean;
  readonly compact?: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const toneFor = (choice: ChoiceLetter): CandidateTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === round.expectedChoice ? 'correct' : 'idle';
    }
    if (choice === chosenChoice) return 'wrong';
    if (choice === round.expectedChoice) return 'hint';
    return 'idle';
  };

  const topRow = round.options.slice(0, 2);
  const bottomRow = round.options.slice(2, 4);

  return (
    <View
      style={styles.candidateGrid}
      testID={testId(GAME_ID, testIdPrefix, 'choices')}>
      <View style={styles.candidateRow}>
        {topRow.map((candidate) => (
          <CandidatePathTile
            key={candidate.choice}
            candidate={candidate}
            gridSize={round.gridSize}
            tone={toneFor(candidate.choice)}
            disabled={disabled}
            reducedMotion={reducedMotion}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, 'choice', candidate.choice)}
            onPress={onSelectChoice}
            t={t}
          />
        ))}
      </View>
      <View style={styles.candidateRow}>
        {bottomRow.map((candidate) => (
          <CandidatePathTile
            key={candidate.choice}
            candidate={candidate}
            gridSize={round.gridSize}
            tone={toneFor(candidate.choice)}
            disabled={disabled}
            reducedMotion={reducedMotion}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, 'choice', candidate.choice)}
            onPress={onSelectChoice}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: Vertical mirror (`↔`) of an L-trail on the left side.
 *  - Step 1: Horizontal mirror (`↕`) of a hook-trail in the top half.
 */
function SymmetryTraceTutorial({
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
    readonly choice: ChoiceLetter;
    readonly correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const round = buildPathMirrorRound({
        index: 0,
        sourcePath: TUTORIAL_STEP_0_PATH,
        axis: 'vertical',
        timeLimitMs: 13000,
        lureProfile: 'standard',
        seed: `${GAME_ID}::tutorial-step-0`,
      });
      return {
        round,
        prompt: 'Flip the L-trail across the vertical golden mirror (left ↔ right).',
      };
    }
    const round = buildPathMirrorRound({
      index: 1,
      sourcePath: TUTORIAL_STEP_1_PATH,
      axis: 'horizontal',
      timeLimitMs: 12000,
      lureProfile: 'standard',
      seed: `${GAME_ID}::tutorial-step-1`,
    });
    return {
      round,
      prompt: 'Now reflect the hook-trail across the horizontal mirror (top ↕ bottom).',
    };
  }, [step]);

  const handleSelect = useCallback(
    (choice: ChoiceLetter) => {
      if (attempt?.correct) return;
      const correct = choice === demo.round.expectedChoice;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct });
    },
    [attempt?.correct, demo.round.expectedChoice],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: `Tile ${demo.round.expectedChoice} mirrors the L-trail cleanly to the right with matching start ring and arrow!`,
          actionLabel: 'Try Horizontal Flip',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: `Keep the hollow start ring at the top-right and the arrow pointing left — tap ${demo.round.expectedChoice}.`,
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: `Exact reflection! Track both the hollow start ring and arrow direction across any mirror line.`,
        actionLabel: 'Start Tracing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: `Flip top to bottom while keeping left-to-right unchanged — tap ${demo.round.expectedChoice}.`,
    };
  }, [attempt, demo.round.expectedChoice, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <MirrorBlueprintStage
        round={demo.round}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        compact
        testIdPrefix="tutorial"
        t={t}
      />

      <CandidateTileGrid
        round={demo.round}
        onSelectChoice={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenChoice={attempt?.choice ?? null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        compact
        testIdPrefix="tutorial"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SymmetryTraceScreen(props: SymmetryTraceScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    symmetryTraceReducer,
    undefined,
    createInitialSymmetryTraceState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof symmetryTraceReducer>[1]) => {
    const current = stateRef.current;
    const next = symmetryTraceReducer(current, action);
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

  const currentRound: PathMirrorRound | null = state.rounds[state.roundIndex] ?? null;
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

  // Pause-safe feedback beat before advancing to the next mirrored trail.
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
          roundTimeMs: state.config.roundTimeMs,
          lureProfile: state.config.lureProfile,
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
          cardinalCorrect: state.stats.cardinalCorrect,
          cardinalTotal: state.stats.cardinalTotal,
          diagonalCorrect: state.stats.diagonalCorrect,
          diagonalTotal: state.stats.diagonalTotal,
          diagonalAccuracy: finalSummary.diagonalAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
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

  const handleChoice = useCallback(
    (choice: ChoiceLetter) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', choice, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`A`-`D` or `1`-`4`) for desktop accessibility.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const upper = event.key.toUpperCase();
      let choice: ChoiceLetter | null = null;
      if (upper === 'A' || event.key === '1') choice = 'A';
      else if (upper === 'B' || event.key === '2') choice = 'B';
      else if (upper === 'C' || event.key === '3') choice = 'C';
      else if (upper === 'D' || event.key === '4') choice = 'D';
      if (choice !== null) {
        event.preventDefault();
        handleChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleChoice, state.paused, state.phase]);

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
        <SymmetryTraceTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean think time */}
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

          {/* Escher Citadel Mirror Blueprint Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <MirrorBlueprintStage
              round={currentRound}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              testIdPrefix="play"
              t={t}
            />
          </Animated.View>

          {/* 2x2 Grid of 4 Candidate Reflected Trajectory Tiles */}
          <CandidateTileGrid
            round={currentRound}
            onSelectChoice={handleChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenChoice={state.lastFeedback?.chosenChoice ?? null}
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
              summary.meanReactionMs !== null
                ? `${(summary.meanReactionMs / 1000).toFixed(2)} s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.diagonalAccuracy !== null ? (
            <StatRow
              label="Diagonal mirrors"
              value={`${Math.round(summary.diagonalAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-diagonal-accuracy')}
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
    gap: 10,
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
    minHeight: 244,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    paddingVertical: 12,
    paddingHorizontal: 12,
    justifyContent: 'space-between',
  },
  blueprintFrameCompact: {
    minHeight: 204,
    borderRadius: 18,
    paddingVertical: 8,
  },
  axisBadgeRow: {
    alignItems: 'center',
    zIndex: 2,
  },
  axisBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  axisBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  stageSvgCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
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
    gap: 5,
    paddingHorizontal: 12,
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
  candidateGrid: {
    gap: 9,
  },
  candidateRow: {
    flexDirection: 'row',
    gap: 9,
  },
  candidatePressable: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: 82,
  },
  candidateCard: {
    width: '100%',
    minHeight: 82,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    position: 'relative',
  },
  candidateLetterBadge: {
    position: 'absolute',
    top: 7,
    left: 8,
    width: 22,
    height: 22,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  candidateLetterText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  candidateCheckBadge: {
    position: 'absolute',
    top: 7,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  candidateSvgWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
