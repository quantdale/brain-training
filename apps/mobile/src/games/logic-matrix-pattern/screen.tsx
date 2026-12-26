/**
 * Raven Tiles — 3×3 Astrolabe Progressive Geometric Matrix Reasoning screen.
 *
 * Astrolabe Observatory craft:
 *  - Sculpted brass-bezel 3×3 matrix board rendering crisp, 100% colorblind-safe
 *    SVG geometric tiles (solid, hatched/striped, and hollow textures paired
 *    redundantly with teal/amber/rose tones), directional pointers, and 2×2
 *    mini-dot XOR overlay subgrids.
 *  - 2×2 grid of four strictly distinct tactile SVG candidate tiles (`minHeight: 68`)
 *    with emerald/coral feedback and concise rule-explanation confirmation.
 *  - Pause-safe countdown bar, live streak/tier/mean-solve telemetry, interactive
 *    2-step tutorial, and real 2-up/1-down adaptive staircase persistence.
 */
import { Check, Flame, Grid3X3, Timer, X } from 'lucide-react-native';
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
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';

import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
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
  FILL_LABELS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  MATRIX_ADAPTIVE_LEVELS,
  SCORING_VERSION,
  SHAPE_LABELS,
  computeSessionSummary,
  createInitialRavenTilesState,
  isDirectionalShape,
  meanOf,
  ravenTilesReducer,
  tileSignature,
  type MatrixRound,
  type MatrixTile,
  type RoundFeedbackKind,
  type TileFill,
  type TileShape,
  type TileTone,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 650;
const MISS_FEEDBACK_MS = 1400;
const CANDIDATE_MIN_HEIGHT = Math.max(68, MIN_TOUCH_TARGET);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface RavenTilesScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface TonePalette {
  readonly fill: string;
  readonly rim: string;
  readonly highlight: string;
  readonly stripedBg: string;
  readonly stripe: string;
}

function getTonePalette(tone: TileTone, dark: boolean): TonePalette {
  switch (tone) {
    case 'teal':
      return dark
        ? {
            fill: '#14B8A6',
            rim: '#99F6E4',
            highlight: '#CCFBF1',
            stripedBg: 'rgba(20, 184, 166, 0.22)',
            stripe: '#5EEAD4',
          }
        : {
            fill: '#0D9488',
            rim: '#0F5C54',
            highlight: '#99F6E4',
            stripedBg: 'rgba(13, 148, 136, 0.16)',
            stripe: '#0F5C54',
          };
    case 'amber':
      return dark
        ? {
            fill: '#F59E0B',
            rim: '#FDE68A',
            highlight: '#FEF3C7',
            stripedBg: 'rgba(245, 158, 11, 0.22)',
            stripe: '#FCD34D',
          }
        : {
            fill: '#D97706',
            rim: '#78350F',
            highlight: '#FDE68A',
            stripedBg: 'rgba(217, 119, 6, 0.16)',
            stripe: '#92400E',
          };
    case 'rose':
      return dark
        ? {
            fill: '#F43F5E',
            rim: '#FECDD3',
            highlight: '#FFE4E6',
            stripedBg: 'rgba(244, 63, 94, 0.22)',
            stripe: '#FDA4AF',
          }
        : {
            fill: '#E11D48',
            rim: '#881337',
            highlight: '#FDA4AF',
            stripedBg: 'rgba(225, 29, 72, 0.15)',
            stripe: '#9F1239',
          };
  }
}

/**
 * Single geometric or directional glyph in a `24×24` local coordinate space
 * centered at `(12, 12)`, with 100% colorblind-safe solid/striped/hollow fills.
 */
function GlyphPrimitive({
  shape,
  fill,
  palette,
}: {
  shape: TileShape;
  fill: TileFill;
  palette: TonePalette;
}) {
  const fillColor =
    fill === 'solid'
      ? palette.fill
      : fill === 'striped'
        ? palette.stripedBg
        : 'none';
  const strokeWidth = fill === 'hollow' ? 2.6 : 1.9;

  switch (shape) {
    case 'circle':
      return (
        <>
          <Circle
            cx={12}
            cy={12}
            r={9}
            fill={fillColor}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
          />
          {fill === 'solid' ? (
            <Circle cx={9.3} cy={9.2} r={2.3} fill={palette.highlight} opacity={0.5} />
          ) : null}
          {fill === 'striped' ? (
            <>
              <Line
                x1={6.4}
                y1={12.4}
                x2={12.4}
                y2={6.4}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
              <Line
                x1={7.2}
                y1={16.8}
                x2={16.8}
                y2={7.2}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
              <Line
                x1={11.6}
                y1={17.6}
                x2={17.6}
                y2={11.6}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
            </>
          ) : null}
        </>
      );

    case 'square':
      return (
        <>
          <Rect
            x={3.5}
            y={3.5}
            width={17}
            height={17}
            rx={2.6}
            fill={fillColor}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
          />
          {fill === 'solid' ? (
            <Rect
              x={6}
              y={6}
              width={12}
              height={3.6}
              rx={1.2}
              fill={palette.highlight}
              opacity={0.42}
            />
          ) : null}
          {fill === 'striped' ? (
            <>
              <Line
                x1={6}
                y1={12}
                x2={12}
                y2={6}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
              <Line
                x1={6}
                y1={18}
                x2={18}
                y2={6}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
              <Line
                x1={12}
                y1={18}
                x2={18}
                y2={12}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
            </>
          ) : null}
        </>
      );

    case 'triangle':
      return (
        <>
          <Polygon
            points="12,3 21,19.5 3,19.5"
            fill={fillColor}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          {fill === 'solid' ? (
            <Polygon
              points="12,7.2 16.4,15 7.6,15"
              fill={palette.highlight}
              opacity={0.42}
            />
          ) : null}
          {fill === 'striped' ? (
            <>
              <Line
                x1={8.8}
                y1={12.4}
                x2={15.2}
                y2={12.4}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
              <Line
                x1={6.6}
                y1={16.2}
                x2={17.4}
                y2={16.2}
                stroke={palette.stripe}
                strokeWidth={2}
                strokeLinecap="round"
              />
            </>
          ) : null}
        </>
      );

    case 'diamond':
      return (
        <>
          <Polygon
            points="12,2.5 21.5,12 12,21.5 2.5,12"
            fill={fillColor}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          {fill === 'solid' ? (
            <Polygon
              points="12,6.2 16.8,12 12,12 7.2,12"
              fill={palette.highlight}
              opacity={0.46}
            />
          ) : null}
          {fill === 'striped' ? (
            <>
              <Line
                x1={8.6}
                y1={8.6}
                x2={15.4}
                y2={8.6}
                stroke={palette.stripe}
                strokeWidth={1.9}
                strokeLinecap="round"
              />
              <Line
                x1={6.2}
                y1={12}
                x2={17.8}
                y2={12}
                stroke={palette.stripe}
                strokeWidth={1.9}
                strokeLinecap="round"
              />
              <Line
                x1={8.6}
                y1={15.4}
                x2={15.4}
                y2={15.4}
                stroke={palette.stripe}
                strokeWidth={1.9}
                strokeLinecap="round"
              />
            </>
          ) : null}
        </>
      );

    case 'arrow':
      return (
        <>
          <Polygon
            points="12,2.5 20.5,11.5 15.6,11.5 15.6,21 8.4,21 8.4,11.5 3.5,11.5"
            fill={fillColor}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          {fill === 'solid' ? (
            <Polygon
              points="12,5.8 16.2,10.2 7.8,10.2"
              fill={palette.highlight}
              opacity={0.45}
            />
          ) : null}
          {fill === 'striped' ? (
            <>
              <Line
                x1={8.6}
                y1={10}
                x2={15.4}
                y2={10}
                stroke={palette.stripe}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
              <Line
                x1={9.8}
                y1={14.2}
                x2={14.2}
                y2={14.2}
                stroke={palette.stripe}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
              <Line
                x1={9.8}
                y1={18}
                x2={14.2}
                y2={18}
                stroke={palette.stripe}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
            </>
          ) : null}
        </>
      );

    case 'chevron':
      return (
        <>
          <Polygon
            points="12,3 21,17.2 16.5,20.5 12,13.4 7.5,20.5 3,17.2"
            fill={fillColor}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          {fill === 'solid' ? (
            <Polygon
              points="12,6.4 16.2,12.5 12,10.2 7.8,12.5"
              fill={palette.highlight}
              opacity={0.44}
            />
          ) : null}
          {fill === 'striped' ? (
            <>
              <Line
                x1={7.8}
                y1={12.8}
                x2={12}
                y2={7.5}
                stroke={palette.stripe}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
              <Line
                x1={16.2}
                y1={12.8}
                x2={12}
                y2={7.5}
                stroke={palette.stripe}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
              <Line
                x1={6.4}
                y1={16.2}
                x2={12}
                y2={10.8}
                stroke={palette.stripe}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
              <Line
                x1={17.6}
                y1={16.2}
                x2={12}
                y2={10.8}
                stroke={palette.stripe}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
            </>
          ) : null}
        </>
      );

    case 'wedge':
      return (
        <>
          <Path
            d="M 12 3 L 20.5 16.8 A 11.5 11.5 0 0 1 3.5 16.8 Z"
            fill={fillColor}
            stroke={palette.rim}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          {fill === 'solid' ? (
            <Polygon
              points="12,6.8 16.2,14 7.8,14"
              fill={palette.highlight}
              opacity={0.42}
            />
          ) : null}
          {fill === 'striped' ? (
            <>
              <Line
                x1={8.8}
                y1={12.2}
                x2={15.2}
                y2={12.2}
                stroke={palette.stripe}
                strokeWidth={1.9}
                strokeLinecap="round"
              />
              <Line
                x1={6.6}
                y1={15.8}
                x2={17.4}
                y2={15.8}
                stroke={palette.stripe}
                strokeWidth={1.9}
                strokeLinecap="round"
              />
            </>
          ) : null}
        </>
      );
  }
}

const XOR_QUADRANT_CENTERS: readonly (readonly [number, number, string])[] = [
  [20, 20, 'top-left'],
  [52, 20, 'top-right'],
  [20, 52, 'bottom-left'],
  [52, 52, 'bottom-right'],
];

function describeTileAccessibility(tile: MatrixTile): string {
  const fillLabel = FILL_LABELS[tile.fill].toLowerCase();
  const shapeLabel = SHAPE_LABELS[tile.shape].toLowerCase();
  if (tile.kind === 'xor' && tile.xorMask) {
    const active = XOR_QUADRANT_CENTERS.filter((_, idx) => tile.xorMask?.[idx]).map(
      ([, , name]) => name,
    );
    return `XOR grid with ${fillLabel} ${shapeLabel} at ${active.join(', ')}`;
  }
  const dirNote = isDirectionalShape(tile.shape) ? `, rotated ${tile.rotation} degrees` : '';
  return `${tile.count} ${fillLabel} ${shapeLabel}${tile.count > 1 ? 's' : ''}${dirNote}`;
}

/**
 * Crisp sculpted Astrolabe SVG geometric tile (`72×72` viewBox).
 */
function MatrixTileSvg({
  tile,
  size = 56,
  t,
}: {
  tile: MatrixTile;
  size?: number;
  t: BrioTheme;
}) {
  const palette = getTonePalette(tile.tone, t.dark);
  const gridLineColor = t.dark ? 'rgba(229, 182, 92, 0.28)' : 'rgba(148, 108, 46, 0.28)';
  const socketColor = t.dark ? 'rgba(229, 182, 92, 0.36)' : 'rgba(148, 108, 46, 0.36)';

  const glyphPlacements = useMemo(() => {
    if (tile.count === 1) {
      return [{ cx: 36, cy: 36, scale: 1.85 }];
    }
    if (tile.count === 2) {
      return [
        { cx: 20.5, cy: 36, scale: 1.1 },
        { cx: 51.5, cy: 36, scale: 1.1 },
      ];
    }
    return [
      { cx: 36, cy: 20, scale: 0.98 },
      { cx: 20, cy: 50, scale: 0.98 },
      { cx: 52, cy: 50, scale: 0.98 },
    ];
  }, [tile.count]);

  const rotation = isDirectionalShape(tile.shape) ? tile.rotation : 0;

  return (
    <View
      accessible
      accessibilityLabel={describeTileAccessibility(tile)}
      style={[styles.tileSvgWrap, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox="0 0 72 72">
        {tile.kind === 'xor' && tile.xorMask ? (
          <>
            <Line
              x1={36}
              y1={8}
              x2={36}
              y2={64}
              stroke={gridLineColor}
              strokeWidth={1.4}
            />
            <Line
              x1={8}
              y1={36}
              x2={64}
              y2={36}
              stroke={gridLineColor}
              strokeWidth={1.4}
            />
            {XOR_QUADRANT_CENTERS.map(([cx, cy], idx) =>
              tile.xorMask?.[idx] ? (
                <G
                  key={idx}
                  transform={`translate(${cx}, ${cy}) scale(0.95) translate(-12, -12)`}>
                  <GlyphPrimitive
                    shape={tile.shape}
                    fill={tile.fill}
                    palette={palette}
                  />
                </G>
              ) : (
                <Circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r={5.2}
                  fill="none"
                  stroke={socketColor}
                  strokeWidth={1.5}
                  strokeDasharray="2.5,2.5"
                />
              ),
            )}
          </>
        ) : (
          glyphPlacements.map((pos, idx) => (
            <G
              key={idx}
              transform={`translate(${pos.cx}, ${pos.cy}) rotate(${rotation}) scale(${pos.scale}) translate(-12, -12)`}>
              <GlyphPrimitive
                shape={tile.shape}
                fill={tile.fill}
                palette={palette}
              />
            </G>
          ))
        )}
      </Svg>
    </View>
  );
}

/**
 * 3×3 Astrolabe Geometric Matrix Board with `?` missing bottom-right corner.
 */
function AstrolabeMatrixBoard({
  grid,
  solution,
  feedbackKind,
  compact = false,
  boardTestID,
  missingCellTestID,
  t,
}: {
  grid: MatrixRound['grid'];
  solution: MatrixTile;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  boardTestID: string;
  missingCellTestID: string;
  t: BrioTheme;
}) {
  const frameBg = t.dark ? '#141B38' : '#FBF4E4';
  const frameBorder = t.dark ? 'rgba(229, 182, 92, 0.36)' : '#D4B06E';
  const frameLip = t.dark ? '#0A0F24' : '#B18541';
  const cellBg = t.dark ? '#1C264D' : '#FFFDF7';
  const cellBorder = t.dark ? 'rgba(229, 182, 92, 0.24)' : '#DFC79A';

  const missingBg =
    feedbackKind === 'correct'
      ? t.mintSoft
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralSoft
        : t.dark
          ? '#243162'
          : '#F5E4C2';
  const missingBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? '#E5B454'
          : '#C48E3A';
  const questionInk = t.dark ? '#FDE6A8' : '#7C4D10';

  const tileSize = compact ? 48 : 58;

  return (
    <View
      testID={boardTestID}
      style={[
        styles.matrixFrame,
        compact ? styles.matrixFrameCompact : null,
        {
          backgroundColor: frameBg,
          borderColor: frameBorder,
          borderBottomColor: frameLip,
        },
      ]}>
      {grid.map((row, rIdx) => (
        <View key={`row-${rIdx}`} style={styles.matrixRow}>
          {row.map((cell, cIdx) => {
            const isMissing = rIdx === 2 && cIdx === 2;
            if (isMissing) {
              return (
                <View
                  key={`cell-${rIdx}-${cIdx}`}
                  testID={missingCellTestID}
                  style={[
                    styles.matrixCell,
                    compact ? styles.matrixCellCompact : null,
                    styles.missingCell,
                    {
                      backgroundColor: missingBg,
                      borderColor: missingBorder,
                      borderStyle: feedbackKind === null ? 'dashed' : 'solid',
                    },
                  ]}>
                  {feedbackKind !== null ? (
                    <MatrixTileSvg tile={solution} size={tileSize} t={t} />
                  ) : (
                    <Text
                      style={[
                        styles.missingQuestion,
                        compact ? styles.missingQuestionCompact : null,
                        { color: questionInk, fontFamily: BrioFonts.monoBold },
                      ]}>
                      ?
                    </Text>
                  )}
                </View>
              );
            }

            return (
              <View
                key={`cell-${rIdx}-${cIdx}`}
                style={[
                  styles.matrixCell,
                  compact ? styles.matrixCellCompact : null,
                  { backgroundColor: cellBg, borderColor: cellBorder },
                ]}>
                <MatrixTileSvg tile={cell} size={tileSize} t={t} />
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

type OptionTone = 'idle' | 'correct' | 'wrong' | 'hint';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function CandidateTileButton({
  tile,
  index,
  onPress,
  disabled,
  tone = 'idle',
  reducedMotion,
  buttonTestID,
  t,
}: {
  tile: MatrixTile;
  index: number;
  onPress: (optionIndex: number) => void;
  disabled: boolean;
  tone?: OptionTone;
  reducedMotion: boolean;
  buttonTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        badgeBg: t.mint,
        badgeInk: '#FFFFFF',
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coralSoft,
        border: t.coral,
        lip: t.coralLip,
        badgeBg: t.coral,
        badgeInk: '#FFFFFF',
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        badgeBg: t.mint,
        badgeInk: '#FFFFFF',
      };
    }
    return {
      bg: t.dark ? '#1C2752' : '#FFFDF7',
      border: t.dark ? 'rgba(235, 192, 108, 0.32)' : '#D7BA89',
      lip: t.dark ? '#0B112B' : '#B99357',
      badgeBg: t.dark ? 'rgba(229, 182, 92, 0.2)' : '#F3E4C6',
      badgeInk: t.dark ? '#FDE6A8' : '#6B460F',
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Option ${OPTION_LETTERS[index]}: ${describeTileAccessibility(tile)}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 540,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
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
      style={styles.candidateTouchWrap}>
      <Animated.View
        style={[
          styles.candidateFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View
          style={[
            styles.optionBadge,
            { backgroundColor: palette.badgeBg, pointerEvents: 'none' },
          ]}>
          <Text
            style={[
              styles.optionBadgeText,
              { color: palette.badgeInk, fontFamily: BrioFonts.monoBold },
            ]}>
            {OPTION_LETTERS[index]}
          </Text>
        </View>
        <MatrixTileSvg tile={tile} size={56} t={t} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2×2 Grid of 4 strictly distinct SVG candidate tiles (`minHeight: 68`).
 */
function CandidateTileGrid({
  options,
  onSelect,
  disabled,
  chosenIndex,
  expectedIndex,
  feedbackKind,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  options: readonly [MatrixTile, MatrixTile, MatrixTile, MatrixTile];
  onSelect: (optionIndex: number) => void;
  disabled: boolean;
  chosenIndex: number | null;
  expectedIndex: number | null;
  feedbackKind: RoundFeedbackKind | null;
  reducedMotion: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (idx: number): OptionTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return idx === chosenIndex ? 'correct' : 'idle';
    }
    if (idx === chosenIndex) return 'wrong';
    if (idx === expectedIndex) return 'hint';
    return 'idle';
  };

  return (
    <View testID={testId(GAME_ID, testIdPrefix)} style={styles.candidateGrid}>
      {options.map((tile, idx) => (
        <CandidateTileButton
          key={`${idx}-${tileSignature(tile)}`}
          tile={tile}
          index={idx}
          onPress={onSelect}
          disabled={disabled}
          tone={toneFor(idx)}
          reducedMotion={reducedMotion}
          buttonTestID={testId(GAME_ID, testIdPrefix, String(idx))}
          t={t}
        />
      ))}
    </View>
  );
}

interface TutorialStepSpec {
  readonly prompt: string;
  readonly grid: MatrixRound['grid'];
  readonly solution: MatrixTile;
  readonly options: readonly [MatrixTile, MatrixTile, MatrixTile, MatrixTile];
  readonly expectedIndex: number;
}

const TUT_TILE = (
  shape: TileShape,
  fill: TileFill,
  tone: TileTone,
  count: 1 | 2 | 3,
): MatrixTile => ({
  kind: 'glyph',
  shape,
  fill,
  tone,
  count,
  rotation: 0,
  xorMask: null,
});

const TUTORIAL_STEPS: readonly TutorialStepSpec[] = [
  {
    prompt: 'Step 1: Each row keeps its shape while the count climbs 1 → 2 → 3.',
    grid: [
      [
        TUT_TILE('circle', 'solid', 'teal', 1),
        TUT_TILE('circle', 'solid', 'teal', 2),
        TUT_TILE('circle', 'solid', 'teal', 3),
      ],
      [
        TUT_TILE('square', 'solid', 'amber', 1),
        TUT_TILE('square', 'solid', 'amber', 2),
        TUT_TILE('square', 'solid', 'amber', 3),
      ],
      [
        TUT_TILE('triangle', 'solid', 'rose', 1),
        TUT_TILE('triangle', 'solid', 'rose', 2),
        TUT_TILE('triangle', 'solid', 'rose', 3),
      ],
    ],
    solution: TUT_TILE('triangle', 'solid', 'rose', 3),
    options: [
      TUT_TILE('triangle', 'solid', 'rose', 2),
      TUT_TILE('triangle', 'solid', 'rose', 3),
      TUT_TILE('circle', 'solid', 'teal', 3),
      TUT_TILE('square', 'solid', 'amber', 3),
    ],
    expectedIndex: 1,
  },
  {
    prompt: 'Step 2: Every row and column uses all 3 shapes once, and fill cycles across columns.',
    grid: [
      [
        TUT_TILE('circle', 'solid', 'teal', 1),
        TUT_TILE('square', 'striped', 'amber', 1),
        TUT_TILE('triangle', 'hollow', 'rose', 1),
      ],
      [
        TUT_TILE('square', 'solid', 'teal', 1),
        TUT_TILE('triangle', 'striped', 'amber', 1),
        TUT_TILE('circle', 'hollow', 'rose', 1),
      ],
      [
        TUT_TILE('triangle', 'solid', 'teal', 1),
        TUT_TILE('circle', 'striped', 'amber', 1),
        TUT_TILE('square', 'hollow', 'rose', 1),
      ],
    ],
    solution: TUT_TILE('square', 'hollow', 'rose', 1),
    options: [
      TUT_TILE('square', 'solid', 'teal', 1),
      TUT_TILE('circle', 'hollow', 'rose', 1),
      TUT_TILE('square', 'hollow', 'rose', 1),
      TUT_TILE('triangle', 'striped', 'amber', 1),
    ],
    expectedIndex: 2,
  },
];

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 */
function RavenTilesTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  reducedMotion: boolean;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{ index: number; correct: boolean } | null>(null);

  const demo = TUTORIAL_STEPS[step];

  const handleSelect = useCallback(
    (optionIndex: number) => {
      if (attempt?.correct) return;
      const correct = optionIndex === demo.expectedIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ index: optionIndex, correct });
    },
    [attempt?.correct, demo.expectedIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact match! Row 3 holds Triangles counting 1 → 2 → 3.',
          actionLabel: 'Next Matrix',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Row 3 uses Triangles and Col 3 has 3 shapes. Pick 3 solid Triangles.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Mastered! Row 3 is missing a Square, and Col 3 is always Hollow.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Check Row 3 for the missing shape (Square) and Col 3 for the fill (Hollow).',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <AstrolabeMatrixBoard
        grid={demo.grid}
        solution={demo.solution}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        boardTestID={testId(GAME_ID, 'tutorial-board')}
        missingCellTestID={testId(GAME_ID, 'tutorial-missing')}
        t={t}
      />

      <CandidateTileGrid
        options={demo.options}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.index ?? null}
        expectedIndex={attempt ? demo.expectedIndex : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial-option"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function RavenTilesScreen(props: RavenTilesScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    ravenTilesReducer,
    undefined,
    createInitialRavenTilesState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof ravenTilesReducer>[1]) => {
    const current = stateRef.current;
    const next = ravenTilesReducer(current, action);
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

  const [boardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: MatrixRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      boardScale.setValue(1);
      return;
    }
    boardScale.setValue(0.95);
    const anim = Animated.spring(boardScale, {
      toValue: 1,
      stiffness: 380,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [boardScale, reducedMotion, state.phase, state.roundIndex]);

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

  // Auto-open interactive tutorial on first launch.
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
          settledTier: state.staircase.level,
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
          xorCorrect: state.stats.xorCorrect,
          xorTotal: state.stats.xorTotal,
          xorAccuracy: finalSummary.xorAccuracy,
          tripleCorrect: state.stats.tripleCorrect,
          tripleTotal: state.stats.tripleTotal,
          bestStreak: state.stats.bestStreak,
          meanSolveMs: finalSummary.meanSolveMs,
          settledTier: state.staircase.level,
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

  const handleSelectOption = useCallback(
    (optionIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', optionIndex, nowMs: clock.now() });
      if (next === null) return;
      liveAudioHaptics.feedback(
        next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong',
      );
    },
    [applyAction, clock, session],
  );

  // Web keyboard 1-4 shortcut support for quick desktop play.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused || !currentRound) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = Number(event.key) - 1;
      if (idx >= 0 && idx < currentRound.options.length) {
        event.preventDefault();
        handleSelectOption(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleSelectOption, state.paused, state.phase]);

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

  const liveMeanSolve = meanOf(state.stats.solveTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.25;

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
        <RavenTilesTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Tier badge + Mean solve time */}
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
                size={14}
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
                styles.telemetryPill,
                { backgroundColor: t.surfaceAlt, borderColor: t.border },
              ]}>
              <Grid3X3 size={14} color={t.domains.logic.accent} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                T{currentRound.tierLevel + 1}/{MATRIX_ADAPTIVE_LEVELS.length}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'mean-solve-time')}
              style={[
                styles.telemetryPill,
                { backgroundColor: t.surfaceAlt, borderColor: t.border },
              ]}>
              <Timer size={14} color={t.inkMuted} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {liveMeanSolve !== null ? `${(liveMeanSolve / 1000).toFixed(1)}s` : '—'}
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
                  backgroundColor: timerUrgent ? t.coral : t.domains.logic.accent,
                },
              ]}
            />
          </View>

          {/* 3×3 Astrolabe Matrix Board */}
          <Animated.View
            style={[
              styles.boardWrap,
              { transform: [{ scale: boardScale }, { translateX: shakeX }] },
            ]}>
            <AstrolabeMatrixBoard
              grid={currentRound.grid}
              solution={currentRound.solution}
              feedbackKind={state.lastFeedback?.kind ?? null}
              boardTestID={testId(GAME_ID, 'matrix-board')}
              missingCellTestID={testId(GAME_ID, 'missing-cell')}
              t={t}
            />
          </Animated.View>

          {/* Concise rule explanation banner on feedback */}
          {state.lastFeedback !== null ? (
            <View
              testID={testId(GAME_ID, 'round-feedback')}
              style={[
                styles.feedbackCard,
                {
                  backgroundColor:
                    state.lastFeedback.kind === 'correct' ? t.mintSoft : t.coralSoft,
                  borderColor:
                    state.lastFeedback.kind === 'correct' ? t.mint : t.coral,
                },
              ]}>
              <View
                style={[
                  styles.feedbackPill,
                  {
                    backgroundColor:
                      state.lastFeedback.kind === 'correct' ? t.mint : t.coral,
                  },
                ]}>
                {state.lastFeedback.kind === 'correct' ? (
                  <Check size={13} color="#FFFFFF" strokeWidth={3} />
                ) : (
                  <X size={13} color="#FFFFFF" strokeWidth={3} />
                )}
                <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
                  {state.lastFeedback.kind === 'correct'
                    ? `+${state.lastFeedback.pointsEarned}`
                    : state.lastFeedback.kind === 'timeout'
                      ? "TIME'S UP"
                      : 'MISS'}
                </Text>
              </View>
              <Text
                testID={testId(GAME_ID, 'rule-explanation')}
                style={[
                  styles.ruleExplanationText,
                  {
                    color:
                      state.lastFeedback.kind === 'correct' ? t.mintText : t.coralText,
                    fontFamily: BrioFonts.semibold,
                  },
                ]}>
                {state.lastFeedback.ruleExplanation}
              </Text>
            </View>
          ) : null}

          {/* 2×2 Grid of 4 Strictly Distinct Candidate Tiles */}
          <CandidateTileGrid
            options={currentRound.options}
            onSelect={handleSelectOption}
            disabled={state.phase !== 'playing' || state.paused}
            chosenIndex={state.lastFeedback?.chosenIndex ?? null}
            expectedIndex={state.lastFeedback?.expectedIndex ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            reducedMotion={reducedMotion}
            testIdPrefix="option"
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
            label="Mean solve"
            value={
              summary.meanSolveMs !== null
                ? `${(summary.meanSolveMs / 1000).toFixed(2)}s`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-solve')}
          />
          {summary.xorAccuracy !== null ? (
            <StatRow
              label="XOR matrices"
              value={`${Math.round(summary.xorAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-xor-accuracy')}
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
    gap: 8,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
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
  boardWrap: {
    alignItems: 'center',
  },
  matrixFrame: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    padding: 8,
    gap: 6,
  },
  matrixFrameCompact: {
    maxWidth: 270,
    padding: 7,
    gap: 5,
    borderRadius: 16,
  },
  matrixRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  matrixCell: {
    flex: 1,
    aspectRatio: 1,
    minHeight: 66,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matrixCellCompact: {
    minHeight: 56,
    borderRadius: 10,
  },
  missingCell: {
    borderWidth: 2,
  },
  missingQuestion: {
    fontSize: 28,
    fontWeight: '800',
  },
  missingQuestionCompact: {
    fontSize: 24,
  },
  tileSvgWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackCard: {
    borderRadius: 14,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  ruleExplanationText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  candidateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 2,
  },
  candidateTouchWrap: {
    width: '48%',
    minHeight: CANDIDATE_MIN_HEIGHT,
  },
  candidateFace: {
    width: '100%',
    minHeight: CANDIDATE_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  optionBadge: {
    position: 'absolute',
    top: 6,
    left: 7,
    minWidth: 20,
    height: 20,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  optionBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
