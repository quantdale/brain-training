/**
 * Flicker Watch (`attention-change-flicker`) — Rensink Change-Blindness Flicker screen.
 *
 * Features:
 *  - Cloud Sanctuary mosaic stage displaying a responsive 3×3 (levels 0..3) or
 *    4×4 (levels 4..6) grid of colorblind-safe sculpted SVG tiles.
 *  - Deterministic flicker cycle via `useGameInterval` (`FRAME A` -> `MASK`
 *    [160ms blank slate] -> `FRAME B` -> `MASK` ...), paused cleanly whenever
 *    `paused` is true.
 *  - Subtle `FRAME A / MASK / FRAME B` dot indicator and countdown bar.
 *  - Interactive 2-step `<TutorialFrame>` (2×2 color+shape flicker, then 3×3
 *    hollow/solid toggle flicker).
 *  - Live 7-level (0..6) 2-up / 1-down Adaptive staircase via `@/sdk/adaptive`.
 */
import { Check, Eye, X } from 'lucide-react-native';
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
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';

import { BrioFonts, useBrioTheme, type BrioTheme } from '@/brio/theme';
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
  FLICKER_MASK_MS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialFlickerWatchState,
  flickerWatchReducer,
  resolveFlickerCycle,
  type FlickerColorIndex,
  type FlickerDisplayFrame,
  type FlickerRound,
  type FlickerTile,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 40;
const CORRECT_FEEDBACK_MS = 520;
const MISS_FEEDBACK_MS = 720;
const TUTORIAL_FRAME_MS = 720;
const TUTORIAL_WRONG_FLASH_MS = 380;

const TILE_MIN_4X4 = Math.max(54, MIN_TOUCH_TARGET);
const TILE_MIN_3X3 = Math.max(72, MIN_TOUCH_TARGET);
const TILE_MIN_2X2 = Math.max(76, MIN_TOUCH_TARGET);

const TUTORIAL_STEP_0_FRAME_A: readonly FlickerTile[] = [
  { shape: 'circle', colorIndex: 0, rotationDeg: 0, hollow: false },
  { shape: 'diamond', colorIndex: 3, rotationDeg: 0, hollow: false },
  { shape: 'triangle', colorIndex: 2, rotationDeg: 0, hollow: false },
  { shape: 'square', colorIndex: 4, rotationDeg: 0, hollow: true },
];

const TUTORIAL_STEP_0_FRAME_B: readonly FlickerTile[] = [
  { shape: 'circle', colorIndex: 0, rotationDeg: 0, hollow: false },
  { shape: 'diamond', colorIndex: 3, rotationDeg: 0, hollow: false },
  { shape: 'star', colorIndex: 1, rotationDeg: 0, hollow: false },
  { shape: 'square', colorIndex: 4, rotationDeg: 0, hollow: true },
];
const TUTORIAL_STEP_0_CHANGED_INDEX = 2;

const TUTORIAL_STEP_1_FRAME_A: readonly FlickerTile[] = [
  { shape: 'circle', colorIndex: 0, rotationDeg: 0, hollow: false },
  { shape: 'square', colorIndex: 2, rotationDeg: 0, hollow: true },
  { shape: 'triangle', colorIndex: 1, rotationDeg: 90, hollow: false },
  { shape: 'diamond', colorIndex: 4, rotationDeg: 0, hollow: true },
  { shape: 'hex', colorIndex: 3, rotationDeg: 0, hollow: false },
  { shape: 'star', colorIndex: 0, rotationDeg: 0, hollow: true },
  { shape: 'square', colorIndex: 1, rotationDeg: 0, hollow: false },
  { shape: 'circle', colorIndex: 4, rotationDeg: 0, hollow: true },
  { shape: 'triangle', colorIndex: 2, rotationDeg: 270, hollow: false },
];

const TUTORIAL_STEP_1_FRAME_B: readonly FlickerTile[] = TUTORIAL_STEP_1_FRAME_A.map(
  (tile, idx) => (idx === 4 ? { ...tile, hollow: true } : { ...tile }),
);
const TUTORIAL_STEP_1_CHANGED_INDEX = 4;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface FlickerWatchScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function formatSeconds(ms: number | null): string {
  if (ms === null) return '—';
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatCycles(cycles: number | null): string {
  if (cycles === null) return '—';
  return `${cycles.toFixed(1)}×`;
}

/**
 * High-contrast, colorblind-safe 5-hue palette paired with shape and fill redundancy.
 */
function paletteForColorIndex(
  colorIndex: FlickerColorIndex,
  dark: boolean,
): { readonly primary: string; readonly inner: string; readonly name: string } {
  switch (colorIndex) {
    case 0:
      return dark
        ? { primary: '#60A5FA', inner: '#DBEAFE', name: 'sky' }
        : { primary: '#1D5FD6', inner: '#DBEAFE', name: 'sky' };
    case 1:
      return dark
        ? { primary: '#FB7185', inner: '#FFE4E6', name: 'coral' }
        : { primary: '#C94426', inner: '#FED7AA', name: 'coral' };
    case 2:
      return dark
        ? { primary: '#FBBF24', inner: '#FEF3C7', name: 'amber' }
        : { primary: '#C27A06', inner: '#FEF3C7', name: 'amber' };
    case 3:
      return dark
        ? { primary: '#2DD4BF', inner: '#CCFBF1', name: 'teal' }
        : { primary: '#0D8078', inner: '#CCFBF1', name: 'teal' };
    case 4:
      return dark
        ? { primary: '#C084FC', inner: '#F3E8FF', name: 'plum' }
        : { primary: '#6B38B3', inner: '#EDE9FE', name: 'plum' };
  }
}

/**
 * Sculpted SVG motif rendered inside each Cloud Sanctuary mosaic tile.
 * `'triangle'` uses an asymmetric directional dart/chevron silhouette so
 * 90°/180°/270° orientations are unmistakably distinct.
 */
function FlickerMotifSvg({
  tile,
  size,
  inverted,
  dark,
}: {
  readonly tile: FlickerTile;
  readonly size: number;
  readonly inverted: boolean;
  readonly dark: boolean;
}) {
  const palette = paletteForColorIndex(tile.colorIndex, dark);
  const strokeColor = inverted ? '#FFFFFF' : palette.primary;
  const fillColor = tile.hollow ? 'none' : strokeColor;
  const strokeWidth = tile.hollow ? 4.2 : 2.2;
  const transform =
    tile.rotationDeg !== 0 ? `rotate(${tile.rotationDeg} 24 24)` : undefined;

  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <G transform={transform}>
        {tile.shape === 'circle' ? (
          <>
            <Circle
              cx={24}
              cy={24}
              r={14}
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
            />
            {!tile.hollow ? (
              <Circle
                cx={24}
                cy={24}
                r={5}
                fill={inverted ? 'rgba(255,255,255,0.38)' : palette.inner}
                opacity={0.78}
              />
            ) : null}
          </>
        ) : null}

        {tile.shape === 'square' ? (
          <>
            <Rect
              x={11}
              y={11}
              width={26}
              height={26}
              rx={4}
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
            />
            {!tile.hollow ? (
              <Rect
                x={19}
                y={19}
                width={10}
                height={10}
                rx={2}
                fill={inverted ? 'rgba(255,255,255,0.38)' : palette.inner}
                opacity={0.78}
              />
            ) : null}
          </>
        ) : null}

        {tile.shape === 'triangle' ? (
          <>
            {/* Asymmetric directional arrowhead/chevron pointing up at 0° */}
            <Path
              d="M24 6 L40 37 L24 30 L8 37 Z"
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeLinejoin="round"
            />
            {!tile.hollow ? (
              <Circle
                cx={24}
                cy={19}
                r={3.2}
                fill={inverted ? 'rgba(255,255,255,0.48)' : palette.inner}
                opacity={0.88}
              />
            ) : null}
          </>
        ) : null}

        {tile.shape === 'diamond' ? (
          <>
            <Polygon
              points="24,7 41,24 24,41 7,24"
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeLinejoin="round"
            />
            {!tile.hollow ? (
              <Polygon
                points="24,17 31,24 24,31 17,24"
                fill={inverted ? 'rgba(255,255,255,0.38)' : palette.inner}
                opacity={0.78}
              />
            ) : null}
          </>
        ) : null}

        {tile.shape === 'star' ? (
          <Polygon
            points="24,6 29.2,17.1 41.2,18.7 32.4,27 34.6,39 24,33.2 13.4,39 15.6,27 6.8,18.7 18.8,17.1"
            fill={fillColor}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}

        {tile.shape === 'hex' ? (
          <>
            <Polygon
              points="24,7 38.7,15.5 38.7,32.5 24,41 9.3,32.5 9.3,15.5"
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeLinejoin="round"
            />
            {!tile.hollow ? (
              <Circle
                cx={24}
                cy={24}
                r={4.8}
                fill={inverted ? 'rgba(255,255,255,0.38)' : palette.inner}
                opacity={0.78}
              />
            ) : null}
          </>
        ) : null}
      </G>
    </Svg>
  );
}

/**
 * Cloud Sanctuary status strip with subtle `FRAME A / MASK / FRAME B` dot indicator
 * and optional per-round countdown bar.
 */
function FlickerStatusStrip({
  displayFrame,
  flickerCycles,
  timerProgress,
  timerUrgent,
  showTimer,
  indicatorTestId,
  timerTestId,
  t,
}: {
  readonly displayFrame: FlickerDisplayFrame;
  readonly flickerCycles: number;
  readonly timerProgress: number;
  readonly timerUrgent: boolean;
  readonly showTimer: boolean;
  readonly indicatorTestId: string;
  readonly timerTestId?: string;
  readonly t: BrioTheme;
}) {
  const stripBg = t.dark ? 'rgba(22, 33, 66, 0.88)' : '#F1F6FC';
  const stripBorder = t.dark ? 'rgba(147, 197, 253, 0.28)' : '#C6D9EE';

  const phases: readonly { readonly id: FlickerDisplayFrame; readonly label: string }[] = [
    { id: 'frame-a', label: 'FRAME A' },
    { id: 'mask', label: 'MASK' },
    { id: 'frame-b', label: 'FRAME B' },
  ];

  return (
    <View
      style={[
        styles.statusStrip,
        {
          backgroundColor: stripBg,
          borderColor: stripBorder,
        },
      ]}>
      <View style={styles.statusRow}>
        <View
          testID={indicatorTestId}
          accessibilityLabel={`Active display ${displayFrame}, cycle ${flickerCycles}`}
          style={styles.phaseDotsRow}>
          {phases.map((entry) => {
            const active = displayFrame === entry.id;
            const dotColor =
              entry.id === 'mask'
                ? active
                  ? t.amber
                  : t.dark
                    ? 'rgba(148, 163, 184, 0.35)'
                    : '#B8C7D9'
                : active
                  ? t.domains.attention.accent
                  : t.dark
                    ? 'rgba(148, 163, 184, 0.35)'
                    : '#B8C7D9';
            return (
              <View
                key={entry.id}
                style={[
                  styles.phaseChip,
                  {
                    backgroundColor: active
                      ? t.dark
                        ? 'rgba(37, 56, 108, 0.92)'
                        : '#FFFFFF'
                      : 'transparent',
                    borderColor: active ? dotColor : 'transparent',
                  },
                ]}>
                <View style={[styles.phaseDot, { backgroundColor: dotColor }]} />
                <Text
                  style={[
                    styles.phaseChipLabel,
                    {
                      color: active ? t.ink : t.inkMuted,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  {entry.label}
                </Text>
              </View>
            );
          })}
        </View>

        {showTimer && timerTestId !== undefined ? (
          <View
            testID={timerTestId}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent
                    ? t.coral
                    : t.domains.attention.accent,
                },
              ]}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Cloud Sanctuary alternating mosaic board.
 * Renders Frame A, blank Mask slate, or Frame B with locked grid dimensions
 * and responsive touch targets (>= 72dp on 3×3, >= 54dp on 4×4).
 */
function FlickerMosaicBoard({
  gridSize,
  frameA,
  frameB,
  displayFrame,
  changedIndex,
  tappedIndex,
  feedbackKind,
  pointsEarned,
  flickerCycles,
  disabled,
  gradientPrefix,
  boardTestId,
  tileTestIdPrefix,
  onTapTile,
  t,
}: {
  readonly gridSize: 2 | 3 | 4;
  readonly frameA: readonly FlickerTile[];
  readonly frameB: readonly FlickerTile[];
  readonly displayFrame: FlickerDisplayFrame;
  readonly changedIndex: number;
  readonly tappedIndex: number | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly pointsEarned?: number;
  readonly flickerCycles: number;
  readonly disabled: boolean;
  readonly gradientPrefix: string;
  readonly boardTestId: string;
  readonly tileTestIdPrefix: string;
  readonly onTapTile: (tileIndex: number) => void;
  readonly t: BrioTheme;
}) {
  const isMask = displayFrame === 'mask' && feedbackKind === null;
  const activeTiles = displayFrame === 'frame-a' && feedbackKind === null ? frameA : frameB;

  const rows = useMemo(() => {
    const grouped: { readonly tile: FlickerTile; readonly index: number }[][] = [];
    for (let r = 0; r < gridSize; r += 1) {
      const rowItems: { readonly tile: FlickerTile; readonly index: number }[] = [];
      for (let c = 0; c < gridSize; c += 1) {
        const index = r * gridSize + c;
        rowItems.push({ tile: activeTiles[index], index });
      }
      grouped.push(rowItems);
    }
    return grouped;
  }, [activeTiles, gridSize]);

  const tileMinDim =
    gridSize === 4 ? TILE_MIN_4X4 : gridSize === 3 ? TILE_MIN_3X3 : TILE_MIN_2X2;
  const iconSize = gridSize === 4 ? 30 : gridSize === 3 ? 38 : 42;

  const gradId = `${gradientPrefix}-sanctuary-sky`;
  const skyTop = t.dark ? '#141D3B' : '#EAF3FC';
  const skyMid = t.dark ? '#19254A' : '#F4F8FD';
  const skyLow = t.dark ? '#111936' : '#E2EEF9';

  const frameBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(147, 197, 253, 0.34)'
          : '#B9CFE7';

  const frameLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#95B2D1';

  return (
    <View
      testID={boardTestId}
      style={[
        styles.sanctuaryFrame,
        {
          borderColor: frameBorder,
          borderBottomColor: frameLip,
          backgroundColor: skyMid,
        },
      ]}>
      {/* Cloud Sanctuary subtle atmospheric SVG backdrop */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 320 320"
          preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="55%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={320} height={320} fill={`url(#${gradId})`} />
          <Path
            d="M0 246 Q80 218 160 238 T320 228 L320 320 L0 320 Z"
            fill={t.dark ? '#3B82F6' : '#FFFFFF'}
            opacity={t.dark ? 0.08 : 0.45}
          />
          <Circle
            cx={264}
            cy={46}
            r={54}
            fill={t.dark ? '#60A5FA' : '#FFFFFF'}
            opacity={t.dark ? 0.06 : 0.42}
          />
        </Svg>
      </View>

      <View style={styles.stageHeaderRow}>
        <View
          style={[
            styles.stageBadge,
            {
              backgroundColor: t.dark
                ? 'rgba(15, 23, 42, 0.72)'
                : 'rgba(255, 255, 255, 0.86)',
              borderColor: t.dark
                ? 'rgba(147, 197, 253, 0.24)'
                : 'rgba(148, 179, 214, 0.45)',
            },
          ]}>
          <Eye size={11} color={t.domains.attention.softText} strokeWidth={2.5} />
          <Text
            style={[
              styles.stageBadgeText,
              { color: t.domains.attention.softText, fontFamily: BrioFonts.monoBold },
            ]}>
            {isMask ? 'FLICKER MASK' : 'TAP THE CHANGING TILE'}
          </Text>
        </View>
      </View>

      <View style={[styles.mosaicGrid, gridSize === 4 ? styles.mosaicGridCompact : null]}>
        {rows.map((rowItems, rIdx) => (
          <View
            key={`row-${rIdx}`}
            style={[styles.mosaicRow, gridSize === 4 ? styles.mosaicRowCompact : null]}>
            {rowItems.map(({ tile, index }) => {
              const row = Math.floor(index / gridSize);
              const col = index % gridSize;
              const isCorrectSpot =
                feedbackKind === 'correct' && index === changedIndex;
              const isWrongSpot =
                feedbackKind === 'wrong' && index === tappedIndex;
              const isRevealTarget =
                (feedbackKind === 'wrong' || feedbackKind === 'timeout') &&
                index === changedIndex;

              const bgColor = isMask
                ? t.dark
                  ? '#1A2444'
                  : '#DCE8F5'
                : isWrongSpot
                  ? t.coral
                  : isCorrectSpot
                    ? t.mint
                    : isRevealTarget
                      ? t.amberSoft
                      : t.dark
                        ? '#202D54'
                        : '#FFFFFF';

              const borderColor = isMask
                ? t.dark
                  ? 'rgba(147, 197, 253, 0.14)'
                  : '#C5D7EA'
                : isWrongSpot
                  ? '#FFE4E6'
                  : isCorrectSpot
                    ? '#A7F3D0'
                    : isRevealTarget
                      ? t.amber
                      : t.dark
                        ? 'rgba(147, 197, 253, 0.24)'
                        : '#CBDCEE';

              const lipColor = isMask
                ? t.dark
                  ? '#101730'
                  : '#B7CCE3'
                : isWrongSpot
                  ? t.coralLip
                  : isCorrectSpot
                    ? t.mintLip
                    : isRevealTarget
                      ? t.amber
                      : t.dark
                        ? '#0D1530'
                        : '#A8C1DC';

              const inverted = isWrongSpot || isCorrectSpot;
              const colorMeta = paletteForColorIndex(tile.colorIndex, t.dark);

              return (
                <Pressable
                  key={`cell-${index}`}
                  testID={testId(GAME_ID, tileTestIdPrefix, String(index))}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isMask
                      ? `Tile row ${row + 1} column ${col + 1}, blank flicker mask`
                      : `Tile row ${row + 1} column ${col + 1}, ${tile.hollow ? 'hollow' : 'solid'} ${colorMeta.name} ${tile.shape}`
                  }
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => onTapTile(index)}
                  style={({ pressed }) => [
                    styles.mosaicTile,
                    {
                      minHeight: tileMinDim,
                      minWidth: tileMinDim,
                      backgroundColor: bgColor,
                      borderColor,
                      borderBottomColor: lipColor,
                      transform: [{ scale: pressed && !disabled ? 0.94 : 1 }],
                    },
                  ]}>
                  {!isMask ? (
                    <FlickerMotifSvg
                      tile={tile}
                      size={iconSize}
                      inverted={inverted}
                      dark={t.dark}
                    />
                  ) : null}

                  {isCorrectSpot ? (
                    <View
                      style={[styles.cornerBadge, { pointerEvents: 'none' }]}>
                      <Check size={11} color="#FFFFFF" strokeWidth={3.2} />
                    </View>
                  ) : null}

                  {isWrongSpot ? (
                    <View
                      style={[styles.cornerBadge, { pointerEvents: 'none' }]}>
                      <X size={11} color="#FFFFFF" strokeWidth={3.2} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.78)',
              },
            ]}>
            {feedbackKind === 'correct' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0} · ${flickerCycles}×`
                : feedbackKind === 'timeout'
                  ? "TIME'S UP"
                  : 'CHANGED TILE SHOWN'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`:
 *  - Step 0: 2×2 mini flicker grid where one tile changes shape + color.
 *  - Step 1: 3×3 flicker grid where one tile flips hollow / solid.
 */
function FlickerWatchTutorial({
  onComplete,
  onSkip,
  t,
}: {
  readonly onComplete: () => void;
  readonly onSkip?: () => void;
  readonly t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [solved, setSolved] = useState(false);
  const [wrongIndex, setWrongIndex] = useState<number | null>(null);
  const [wrongSeq, setWrongSeq] = useState(0);

  const gridSize: 2 | 3 = step === 0 ? 2 : 3;
  const frameA = step === 0 ? TUTORIAL_STEP_0_FRAME_A : TUTORIAL_STEP_1_FRAME_A;
  const frameB = step === 0 ? TUTORIAL_STEP_0_FRAME_B : TUTORIAL_STEP_1_FRAME_B;
  const changedIndex =
    step === 0 ? TUTORIAL_STEP_0_CHANGED_INDEX : TUTORIAL_STEP_1_CHANGED_INDEX;

  useGameInterval(
    !solved,
    () => {
      setElapsedMs((prev) => prev + TICK_MS);
    },
    TICK_MS,
  );

  useGameTimeout(
    wrongIndex !== null && !solved,
    () => {
      setWrongIndex(null);
    },
    TUTORIAL_WRONG_FLASH_MS,
    `tut-wrong-${step}-${wrongSeq}`,
  );

  const cycle = resolveFlickerCycle(elapsedMs, TUTORIAL_FRAME_MS, FLICKER_MASK_MS);

  const handleTap = useCallback(
    (tileIndex: number) => {
      if (solved) return;
      if (tileIndex === changedIndex) {
        setSolved(true);
        setWrongIndex(null);
        liveAudioHaptics.feedback('success');
      } else {
        setWrongIndex(tileIndex);
        setWrongSeq((prev) => prev + 1);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [changedIndex, solved],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (solved && step === 0) {
      return {
        status: 'correct',
        message: 'Spotted! Now watch a subtler 3×3 grid where one tile flips hollow and solid.',
        actionLabel: 'Next Example',
        onAction: () => {
          setStep(1);
          setSolved(false);
          setWrongIndex(null);
          setElapsedMs(0);
        },
      };
    }
    if (solved && step === 1) {
      return {
        status: 'correct',
        message: 'Sharp eyes! Tap the single changing tile as quickly as you spot it.',
        actionLabel: 'Start Watching',
        onAction: onComplete,
      };
    }
    if (wrongIndex !== null) {
      return {
        status: 'wrong',
        message:
          step === 0
            ? 'That tile stays steady — watch for the tile changing shape and color.'
            : 'That tile stays steady — watch for the tile toggling between solid and hollow.',
      };
    }
    return null;
  }, [onComplete, solved, step, wrongIndex]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <FlickerStatusStrip
        displayFrame={solved ? 'frame-b' : cycle.displayFrame}
        flickerCycles={cycle.flickerCycles}
        timerProgress={1}
        timerUrgent={false}
        showTimer={false}
        indicatorTestId={testId(GAME_ID, 'tutorial-indicator')}
        t={t}
      />

      <FlickerMosaicBoard
        gridSize={gridSize}
        frameA={frameA}
        frameB={frameB}
        displayFrame={solved ? 'frame-b' : cycle.displayFrame}
        changedIndex={changedIndex}
        tappedIndex={solved ? changedIndex : wrongIndex}
        feedbackKind={solved ? 'correct' : wrongIndex !== null ? 'wrong' : null}
        pointsEarned={180}
        flickerCycles={cycle.flickerCycles}
        disabled={solved}
        gradientPrefix={`tutorial-step-${step}`}
        boardTestId={testId(GAME_ID, 'tutorial-board')}
        tileTestIdPrefix="tutorial-tile"
        onTapTile={handleTap}
        t={t}
      />
    </TutorialFrame>
  );
}

export default function FlickerWatchScreen(props: FlickerWatchScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    flickerWatchReducer,
    undefined,
    createInitialFlickerWatchState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof flickerWatchReducer>[1]) => {
      const current = stateRef.current;
      const next = flickerWatchReducer(current, action);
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

  const [boardScale] = useState(() => new Animated.Value(1));

  const currentRound: FlickerRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      boardScale.setValue(1);
      return;
    }
    boardScale.setValue(0.96);
    const anim = Animated.spring(boardScale, {
      toValue: 1,
      stiffness: 380,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [boardScale, reducedMotion, state.phase, state.roundIndex]);

  // First play opens the interactive 2-step tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe flicker cycle & per-round countdown interval.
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

  // Pause-safe feedback beat before advancing to the next flicker round.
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
          minGridSize: state.config.minGridSize,
          maxGridSize: state.config.maxGridSize,
          frameMs: state.config.frameMs,
          maskMs: state.config.maskMs,
          roundLimitMs: state.config.roundLimitMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          roundsCorrect: state.stats.roundsCorrect,
          roundsWrong: state.stats.roundsWrong,
          roundsTimedOut: state.stats.roundsTimedOut,
          wrongTaps: state.stats.wrongTaps,
          bestStreak: state.stats.bestStreak,
          accuracy: finalSummary.accuracy,
          meanSpottingMs: finalSummary.meanSpottingMs,
          meanFlickerCycles: finalSummary.meanFlickerCycles,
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

  const handleTapTile = useCallback(
    (tileIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'tap-tile', tileIndex, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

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
        <FlickerWatchTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          <FlickerStatusStrip
            displayFrame={state.displayFrame}
            flickerCycles={state.flickerCycles}
            timerProgress={timerProgress}
            timerUrgent={timerUrgent}
            showTimer
            indicatorTestId={testId(GAME_ID, 'flicker-indicator')}
            timerTestId={testId(GAME_ID, 'round-timer-bar')}
            t={t}
          />

          <Animated.View style={{ transform: [{ scale: boardScale }] }}>
            <FlickerMosaicBoard
              gridSize={currentRound.gridSize}
              frameA={currentRound.frameA}
              frameB={currentRound.frameB}
              displayFrame={state.displayFrame}
              changedIndex={currentRound.changedIndex}
              tappedIndex={state.lastFeedback?.tappedIndex ?? null}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              flickerCycles={state.lastFeedback?.flickerCycles ?? state.flickerCycles}
              disabled={state.phase !== 'playing' || state.paused}
              gradientPrefix={`play-round-${state.roundIndex}`}
              boardTestId={testId(GAME_ID, 'board')}
              tileTestIdPrefix="tile"
              onTapTile={handleTapTile}
              t={t}
            />
          </Animated.View>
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.roundsCorrect}/${state.stats.roundsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Avg spot time"
            value={formatSeconds(summary.meanSpottingMs)}
            testID={testId(GAME_ID, 'result-spotting-ms')}
          />
          <StatRow
            label="Avg cycles"
            value={formatCycles(summary.meanFlickerCycles)}
            testID={testId(GAME_ID, 'result-cycles')}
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
    gap: 12,
  },
  statusStrip: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: 16,
    borderWidth: 1.5,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  phaseDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  phaseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  phaseDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  phaseChipLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  timerTrack: {
    flex: 1,
    minWidth: 68,
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  sanctuaryFrame: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 14,
    gap: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  stageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  stageBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  mosaicGrid: {
    gap: 10,
  },
  mosaicGridCompact: {
    gap: 7,
  },
  mosaicRow: {
    flexDirection: 'row',
    gap: 10,
  },
  mosaicRowCompact: {
    gap: 7,
  },
  mosaicTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cornerBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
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
});
