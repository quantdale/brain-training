/**
 * Silhouette Fit (`spatial-tangram-fit`) — 2D Polyomino Cavity Completion &
 * Mental Rotation Fit screen.
 *
 * Inspired by Monument Valley's Escher Citadel stonework:
 *  - Sculpted sunlit sandstone courtyard tiles surround a recessed dark slate
 *    polyomino cavity.
 *  - Below the courtyard, a 2×2 grid of 4 crisp SVG polyomino option cards
 *    (`minHeight >= 74`) invites the player to pick the unique piece that seals
 *    the cavity completely.
 *  - On rotation tiers (Adaptive Tiers 3–6, Normal/Hard/Expert), the matching
 *    piece is rotated 90°/180°/270° with a clear `↻ Rotate mentally to fit` cue,
 *    while all 3 distractors are verified non-congruent under every planar
 *    rotation (including mirror-lure distractors on Level 6 / Expert).
 *  - On feedback, the emerald solution piece snaps directly into the cavity.
 */
import { Check, Flame, RotateCw, Sparkles, Timer, X } from 'lucide-react-native';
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
import Svg, { G, Line, Path, Rect } from 'react-native-svg';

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
  buildTangramRound,
  computeSessionSummary,
  createInitialSilhouetteFitState,
  meanOf,
  silhouetteFitReducer,
  type OptionSlot,
  type PolyominoCell,
  type RoundFeedbackKind,
  type TangramOption,
  type TangramRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 480;
const MISS_FEEDBACK_MS = 860;
const OPTION_CARD_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 74);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface SilhouetteFitScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type OptionFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

interface CardVisualPalette {
  readonly bg: string;
  readonly border: string;
  readonly lip: string;
  readonly badgeBg: string;
  readonly badgeInk: string;
  readonly pieceFill: string;
  readonly pieceHighlight: string;
  readonly pieceShade: string;
  readonly pieceStroke: string;
}

function resolveOptionVisual(
  slot: OptionSlot,
  tone: OptionFeedbackTone,
  t: BrioTheme,
): CardVisualPalette {
  if (tone === 'correct' || tone === 'hint') {
    return {
      bg: t.mint,
      border: hexAlpha('#FFFFFF', 0.55),
      lip: t.mintLip,
      badgeBg: 'rgba(255, 255, 255, 0.24)',
      badgeInk: t.mintOn,
      pieceFill: '#ECFDF5',
      pieceHighlight: '#FFFFFF',
      pieceShade: '#A7F3D0',
      pieceStroke: '#047857',
    };
  }
  if (tone === 'wrong') {
    return {
      bg: t.coral,
      border: hexAlpha('#FFFFFF', 0.5),
      lip: t.coralLip,
      badgeBg: 'rgba(255, 255, 255, 0.22)',
      badgeInk: t.coralOn,
      pieceFill: '#FFF1F2',
      pieceHighlight: '#FFFFFF',
      pieceShade: '#FECDD3',
      pieceStroke: '#9F1239',
    };
  }

  // Distinct calm Escher Citadel stone/mineral hues per card slot.
  if (t.dark) {
    switch (slot) {
      case 'A':
        return {
          bg: '#1B254D',
          border: '#4E67B8',
          lip: '#0E1531',
          badgeBg: 'rgba(130, 162, 255, 0.20)',
          badgeInk: '#DCE6FF',
          pieceFill: '#6D8CF0',
          pieceHighlight: '#9BB3FF',
          pieceShade: '#4762BA',
          pieceStroke: '#273A7D',
        };
      case 'B':
        return {
          bg: '#1A2D46',
          border: '#4991AD',
          lip: '#0E1B2B',
          badgeBg: 'rgba(104, 206, 232, 0.20)',
          badgeInk: '#D9F6FF',
          pieceFill: '#4DB6CC',
          pieceHighlight: '#83D9EB',
          pieceShade: '#2F8296',
          pieceStroke: '#1A4E5C',
        };
      case 'C':
        return {
          bg: '#2A234D',
          border: '#7C6EC4',
          lip: '#161130',
          badgeBg: 'rgba(173, 158, 255, 0.20)',
          badgeInk: '#EDE9FF',
          pieceFill: '#9582F2',
          pieceHighlight: '#BEB2FF',
          pieceShade: '#6756BF',
          pieceStroke: '#3D3080',
        };
      case 'D':
        return {
          bg: '#32282B',
          border: '#B88D56',
          lip: '#1D1517',
          badgeBg: 'rgba(242, 198, 128, 0.20)',
          badgeInk: '#FFF0D6',
          pieceFill: '#E0AC62',
          pieceHighlight: '#F7CE8F',
          pieceShade: '#B07D38',
          pieceStroke: '#6B4818',
        };
    }
  }

  switch (slot) {
    case 'A':
      return {
        bg: '#F4F7FF',
        border: '#9FB3EB',
        lip: '#758DD1',
        badgeBg: '#E2E9FF',
        badgeInk: '#213675',
        pieceFill: '#4D6FE0',
        pieceHighlight: '#7D99F2',
        pieceShade: '#3452B8',
        pieceStroke: '#223680',
      };
    case 'B':
      return {
        bg: '#EEF9FB',
        border: '#8AC5D4',
        lip: '#5C9FB0',
        badgeBg: '#D8F1F7',
        badgeInk: '#124D5C',
        pieceFill: '#2493AB',
        pieceHighlight: '#55B7CC',
        pieceShade: '#186E82',
        pieceStroke: '#0E4857',
      };
    case 'C':
      return {
        bg: '#F6F3FF',
        border: '#B5A3E6',
        lip: '#8D77CC',
        badgeBg: '#EAE3FF',
        badgeInk: '#3D2878',
        pieceFill: '#745CD6',
        pieceHighlight: '#9E8AE8',
        pieceShade: '#543EB0',
        pieceStroke: '#382680',
      };
    case 'D':
      return {
        bg: '#FDF6EB',
        border: '#DFBA82',
        lip: '#BD9253',
        badgeBg: '#F6E7CE',
        badgeInk: '#613E0E',
        pieceFill: '#CF8A2E',
        pieceHighlight: '#EBB163',
        pieceShade: '#A36617',
        pieceStroke: '#6E4108',
      };
  }
}

/**
 * Crisp sculpted SVG polyomino preview rendered inside each 2×2 option card.
 */
function PolyominoOptionSvg({
  cells,
  cols,
  rows,
  visual,
  compact = false,
}: {
  readonly cells: readonly PolyominoCell[];
  readonly cols: number;
  readonly rows: number;
  readonly visual: CardVisualPalette;
  readonly compact?: boolean;
}) {
  const maxSpan = Math.max(cols, rows, 3);
  const boxHeight = compact ? 50 : 54;
  const boxWidth = compact ? 84 : 96;
  const padding = 4;
  const cellSize = Math.floor(
    Math.min((boxWidth - padding * 2) / maxSpan, (boxHeight - padding * 2) / maxSpan),
  );
  const pieceW = cols * cellSize;
  const pieceH = rows * cellSize;
  const originX = (boxWidth - pieceW) / 2;
  const originY = (boxHeight - pieceH) / 2;
  const bevel = Math.max(2, Math.round(cellSize * 0.16));
  const cellSet = useMemo(
    () => new Set(cells.map((c) => `${c.col},${c.row}`)),
    [cells],
  );

  return (
    <Svg width={boxWidth} height={boxHeight} viewBox={`0 0 ${boxWidth} ${boxHeight}`}>
      {cells.map((cell) => {
        const x = originX + cell.col * cellSize;
        const y = originY + cell.row * cellSize;
        const hasTop = cellSet.has(`${cell.col},${cell.row - 1}`);
        const hasBottom = cellSet.has(`${cell.col},${cell.row + 1}`);
        const hasLeft = cellSet.has(`${cell.col - 1},${cell.row}`);
        const hasRight = cellSet.has(`${cell.col + 1},${cell.row}`);
        return (
          <G key={`opt-${cell.col}-${cell.row}`}>
            <Rect
              x={x}
              y={y}
              width={cellSize}
              height={cellSize}
              rx={2}
              fill={visual.pieceFill}
            />
            {/* Top-left sunlit stone bevel */}
            {!hasTop ? (
              <Rect
                x={x + 1}
                y={y + 1}
                width={cellSize - 2}
                height={bevel}
                fill={visual.pieceHighlight}
                opacity={0.72}
              />
            ) : null}
            {!hasLeft ? (
              <Rect
                x={x + 1}
                y={y + 1}
                width={bevel}
                height={cellSize - 2}
                fill={visual.pieceHighlight}
                opacity={0.55}
              />
            ) : null}
            {/* Bottom-right carved stone lip */}
            {!hasBottom ? (
              <Rect
                x={x + 1}
                y={y + cellSize - bevel - 1}
                width={cellSize - 2}
                height={bevel}
                fill={visual.pieceShade}
                opacity={0.8}
              />
            ) : null}
            {!hasRight ? (
              <Rect
                x={x + cellSize - bevel - 1}
                y={y + 1}
                width={bevel}
                height={cellSize - 2}
                fill={visual.pieceShade}
                opacity={0.68}
              />
            ) : null}
            {/* Subtle tile seam & outer perimeter */}
            <Rect
              x={x + 0.5}
              y={y + 0.5}
              width={cellSize - 1}
              height={cellSize - 1}
              rx={1.5}
              fill="none"
              stroke={visual.pieceStroke}
              strokeWidth={1.1}
              opacity={0.85}
            />
          </G>
        );
      })}
    </Svg>
  );
}

/**
 * Sculpted Escher Citadel stone-frame SVG stage displaying sunlit sandstone
 * tiles around the recessed dark slate cavity. On feedback, snaps the emerald
 * solution piece cleanly into the cavity.
 */
function CourtyardStage({
  round,
  feedbackKind,
  pointsEarned,
  snapProgress,
  compact = false,
  testIdPrefix,
  t,
}: {
  readonly round: TangramRound;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly pointsEarned?: number;
  readonly snapProgress: Animated.Value;
  readonly compact?: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const { cols, rows, cavityMask } = round.board;
  const maxDim = Math.max(cols, rows);
  const cellSize = compact ? (maxDim >= 4 ? 36 : 44) : maxDim >= 4 ? 42 : 50;
  const framePad = 10;
  const svgW = cols * cellSize + framePad * 2;
  const svgH = rows * cellSize + framePad * 2;

  const blueprintBg = t.dark ? '#111A3B' : '#F8F1E5';
  const blueprintGrid = t.dark ? 'rgba(148, 178, 255, 0.11)' : 'rgba(65, 86, 155, 0.09)';
  const blueprintCorner = t.dark ? 'rgba(255, 212, 121, 0.48)' : 'rgba(164, 114, 52, 0.45)';

  // Escher Citadel stone & recessed cavity palette
  const plinthFill = t.dark ? '#232C52' : '#D2BC99';
  const plinthStroke = t.dark ? '#43548C' : '#A6885E';
  const stoneFill = t.dark ? '#384673' : '#EFE0C6';
  const stoneTop = t.dark ? '#5466A1' : '#FFF7E8';
  const stoneBottom = t.dark ? '#232D4F' : '#C9AE84';
  const stoneSeam = t.dark ? '#283359' : '#BFA377';

  const cavityFill = t.dark ? '#090F24' : '#1A243D';
  const cavityInsetShadow = t.dark ? '#040712' : '#0E1529';
  const cavitySubgrid = t.dark ? 'rgba(148, 178, 255, 0.15)' : 'rgba(205, 222, 255, 0.16)';
  const cavityOutline = t.dark ? '#8BA6F7' : '#D4AF6A';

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

  const isCavity = (c: number, r: number): boolean => {
    if (c < 0 || c >= cols || r < 0 || r >= rows) return false;
    return (cavityMask & (1 << (r * cols + c))) !== 0;
  };

  const showSolution = feedbackKind !== null;
  const solutionScale = snapProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.84, 1],
  });

  const gridCells: { readonly col: number; readonly row: number; readonly cavity: boolean }[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      gridCells.push({ col: c, row: r, cavity: isCavity(c, r) });
    }
  }

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-courtyard' : 'courtyard-frame')}
      style={[
        styles.courtyardFrame,
        compact ? styles.courtyardFrameCompact : null,
        {
          backgroundColor: blueprintBg,
          borderColor: frameBorder,
          borderBottomColor: frameLip,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
        },
      ]}>
      {/* Architectural Escher Citadel blueprint backdrop */}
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

      {/* Top prompt / mental-rotation cue chip */}
      <View style={[styles.promptChipRow, { pointerEvents: 'none' }]}>
        <View
          testID={testId(
            GAME_ID,
            testIdPrefix,
            round.rotationRequired ? 'rotation-cue' : 'direct-cue',
          )}
          style={[
            styles.promptChip,
            {
              backgroundColor: round.rotationRequired
                ? t.dark
                  ? 'rgba(54, 41, 108, 0.92)'
                  : 'rgba(243, 237, 255, 0.95)'
                : t.dark
                  ? 'rgba(26, 37, 82, 0.90)'
                  : 'rgba(255, 250, 240, 0.94)',
              borderColor: round.rotationRequired
                ? t.dark
                  ? 'rgba(175, 158, 255, 0.55)'
                  : '#B5A0E8'
                : t.dark
                  ? 'rgba(255, 212, 121, 0.34)'
                  : '#DFC7A2',
            },
          ]}>
          {round.rotationRequired ? (
            <RotateCw size={13} color={t.domains.spatial.accent} strokeWidth={2.6} />
          ) : (
            <Sparkles size={13} color={t.amber} strokeWidth={2.5} />
          )}
          <Text
            style={[
              styles.promptChipText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {round.rotationRequired ? '↻ Rotate mentally to fit' : 'SEAL THE CAVITY'}
          </Text>
        </View>
      </View>

      {/* Centered Sculpted Stone Courtyard with Recessed Cavity */}
      <View style={styles.courtyardCenterStage}>
        <View style={{ width: svgW, height: svgH, position: 'relative' }}>
          <Svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`}>
            {/* Outer carved Citadel stone plinth */}
            <Rect
              x={1}
              y={1}
              width={svgW - 2}
              height={svgH - 2}
              rx={12}
              fill={plinthFill}
              stroke={plinthStroke}
              strokeWidth={2}
            />

            {/* Courtyard Grid: Sunlit Sandstone Tiles vs Recessed Dark Slate Cavity */}
            {gridCells.map(({ col, row, cavity }) => {
              const x = framePad + col * cellSize;
              const y = framePad + row * cellSize;

              if (!cavity) {
                return (
                  <G key={`stone-${col}-${row}`}>
                    <Rect
                      x={x + 1}
                      y={y + 1}
                      width={cellSize - 2}
                      height={cellSize - 2}
                      rx={4}
                      fill={stoneFill}
                    />
                    {/* Top & left sunlit sandstone bevel */}
                    <Rect
                      x={x + 2}
                      y={y + 2}
                      width={cellSize - 4}
                      height={4}
                      rx={1.5}
                      fill={stoneTop}
                      opacity={0.78}
                    />
                    <Rect
                      x={x + 2}
                      y={y + 2}
                      width={3.5}
                      height={cellSize - 4}
                      rx={1.5}
                      fill={stoneTop}
                      opacity={0.55}
                    />
                    {/* Bottom & right carved sandstone bevel */}
                    <Rect
                      x={x + 2}
                      y={y + cellSize - 6}
                      width={cellSize - 4}
                      height={4}
                      rx={1.5}
                      fill={stoneBottom}
                      opacity={0.82}
                    />
                    <Rect
                      x={x + cellSize - 5.5}
                      y={y + 2}
                      width={3.5}
                      height={cellSize - 4}
                      rx={1.5}
                      fill={stoneBottom}
                      opacity={0.62}
                    />
                    <Rect
                      x={x + 1}
                      y={y + 1}
                      width={cellSize - 2}
                      height={cellSize - 2}
                      rx={4}
                      fill="none"
                      stroke={stoneSeam}
                      strokeWidth={1}
                    />
                  </G>
                );
              }

              const wallTop = !isCavity(col, row - 1);
              const wallBottom = !isCavity(col, row + 1);
              const wallLeft = !isCavity(col - 1, row);
              const wallRight = !isCavity(col + 1, row);

              return (
                <G key={`cavity-${col}-${row}`}>
                  {/* Deep recessed dark slate cavity floor */}
                  <Rect x={x} y={y} width={cellSize} height={cellSize} fill={cavityFill} />
                  {/* Inner recessed shadow lips along exposed stone walls */}
                  {wallTop ? (
                    <Rect
                      x={x}
                      y={y}
                      width={cellSize}
                      height={5}
                      fill={cavityInsetShadow}
                      opacity={0.92}
                    />
                  ) : null}
                  {wallLeft ? (
                    <Rect
                      x={x}
                      y={y}
                      width={5}
                      height={cellSize}
                      fill={cavityInsetShadow}
                      opacity={0.82}
                    />
                  ) : null}
                  {/* Subtle unit sub-grid lines inside cavity so cell counts read effortlessly */}
                  <Rect
                    x={x + 0.5}
                    y={y + 0.5}
                    width={cellSize - 1}
                    height={cellSize - 1}
                    fill="none"
                    stroke={cavitySubgrid}
                    strokeWidth={1}
                  />
                  {/* Crisp golden/slate rim around exterior cavity silhouette */}
                  {wallTop ? (
                    <Line
                      x1={x}
                      y1={y + 0.75}
                      x2={x + cellSize}
                      y2={y + 0.75}
                      stroke={cavityOutline}
                      strokeWidth={1.6}
                    />
                  ) : null}
                  {wallBottom ? (
                    <Line
                      x1={x}
                      y1={y + cellSize - 0.75}
                      x2={x + cellSize}
                      y2={y + cellSize - 0.75}
                      stroke={cavityOutline}
                      strokeWidth={1.6}
                    />
                  ) : null}
                  {wallLeft ? (
                    <Line
                      x1={x + 0.75}
                      y1={y}
                      x2={x + 0.75}
                      y2={y + cellSize}
                      stroke={cavityOutline}
                      strokeWidth={1.6}
                    />
                  ) : null}
                  {wallRight ? (
                    <Line
                      x1={x + cellSize - 0.75}
                      y1={y}
                      x2={x + cellSize - 0.75}
                      y2={y + cellSize}
                      stroke={cavityOutline}
                      strokeWidth={1.6}
                    />
                  ) : null}
                </G>
              );
            })}
          </Svg>

          {/* Animated emerald solution piece snapping directly into the cavity on feedback */}
          {showSolution ? (
            <Animated.View
              testID={testId(GAME_ID, testIdPrefix, 'cavity-solution')}
              style={[
                StyleSheet.absoluteFill,
                {
                  pointerEvents: 'none',
                  opacity: snapProgress,
                  transform: [{ scale: solutionScale }],
                },
              ]}>
              <Svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`}>
                {round.board.cavityCells.map((cell) => {
                  const x = framePad + cell.col * cellSize;
                  const y = framePad + cell.row * cellSize;
                  const topOpen = !isCavity(cell.col, cell.row - 1);
                  const bottomOpen = !isCavity(cell.col, cell.row + 1);
                  const leftOpen = !isCavity(cell.col - 1, cell.row);
                  const rightOpen = !isCavity(cell.col + 1, cell.row);
                  return (
                    <G key={`sol-${cell.col}-${cell.row}`}>
                      <Rect
                        x={x + 1}
                        y={y + 1}
                        width={cellSize - 2}
                        height={cellSize - 2}
                        rx={3}
                        fill={t.mint}
                      />
                      {topOpen ? (
                        <Rect
                          x={x + 2}
                          y={y + 2}
                          width={cellSize - 4}
                          height={4}
                          fill="#A7F3D0"
                          opacity={0.75}
                        />
                      ) : null}
                      {leftOpen ? (
                        <Rect
                          x={x + 2}
                          y={y + 2}
                          width={3.5}
                          height={cellSize - 4}
                          fill="#A7F3D0"
                          opacity={0.55}
                        />
                      ) : null}
                      {bottomOpen ? (
                        <Rect
                          x={x + 2}
                          y={y + cellSize - 6}
                          width={cellSize - 4}
                          height={4}
                          fill="#047857"
                          opacity={0.68}
                        />
                      ) : null}
                      {rightOpen ? (
                        <Rect
                          x={x + cellSize - 5.5}
                          y={y + 2}
                          width={3.5}
                          height={cellSize - 4}
                          fill="#047857"
                          opacity={0.55}
                        />
                      ) : null}
                      <Rect
                        x={x + 1}
                        y={y + 1}
                        width={cellSize - 2}
                        height={cellSize - 2}
                        rx={3}
                        fill="none"
                        stroke="#D1FAE5"
                        strokeWidth={1.2}
                        opacity={0.85}
                      />
                    </G>
                  );
                })}
              </Svg>
            </Animated.View>
          ) : null}
        </View>
      </View>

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
                ? round.answerRotation !== 0
                  ? `+${pointsEarned ?? 0} · ${round.expectedSlot} (↻ ${round.answerRotation}°)`
                  : `+${pointsEarned ?? 0} · Sealed (${round.expectedSlot})`
                : feedbackKind === 'timeout'
                  ? `TIME'S UP · Fit ${round.expectedSlot}`
                  : round.answerRotation !== 0
                    ? `Exact fit: ${round.expectedSlot} (↻ ${round.answerRotation}°)`
                    : `Exact fit: ${round.expectedSlot}`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Single tactile 3D SVG polyomino option card (`minHeight >= 74`).
 */
function PolyominoOptionCard({
  option,
  onPress,
  disabled,
  tone,
  reducedMotion,
  compact = false,
  testID: cardTestID,
  t,
}: {
  readonly option: TangramOption;
  readonly onPress: (slot: OptionSlot) => void;
  readonly disabled: boolean;
  readonly tone: OptionFeedbackTone;
  readonly reducedMotion: boolean;
  readonly compact?: boolean;
  readonly testID: string;
  readonly t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const visual = useMemo(
    () => resolveOptionVisual(option.slot, tone, t),
    [option.slot, t, tone],
  );

  return (
    <Pressable
      testID={cardTestID}
      accessibilityRole="button"
      accessibilityLabel={`Piece option ${option.slot}`}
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
        onPress(option.slot);
      }}
      style={styles.optionCardPressable}>
      <Animated.View
        style={[
          styles.optionCardFace,
          {
            backgroundColor: visual.bg,
            borderColor: visual.border,
            borderBottomColor: visual.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {/* Corner slot label */}
        <View
          style={[
            styles.optionSlotBadge,
            { backgroundColor: visual.badgeBg, pointerEvents: 'none' },
          ]}>
          <Text
            style={[
              styles.optionSlotText,
              { color: visual.badgeInk, fontFamily: BrioFonts.display },
            ]}>
            {option.slot}
          </Text>
        </View>

        {/* Centered SVG polyomino silhouette */}
        <View style={[styles.optionSvgCenter, { pointerEvents: 'none' }]}>
          <PolyominoOptionSvg
            cells={option.cells}
            cols={option.cols}
            rows={option.rows}
            visual={visual}
            compact={compact}
          />
        </View>

        {/* Feedback corner check / X */}
        {tone === 'correct' || tone === 'hint' ? (
          <View
            style={[
              styles.optionStatusBadge,
              { backgroundColor: '#FFFFFF', pointerEvents: 'none' },
            ]}>
            <Check size={11} color={t.mint} strokeWidth={3.5} />
          </View>
        ) : tone === 'wrong' ? (
          <View
            style={[
              styles.optionStatusBadge,
              { backgroundColor: '#FFFFFF', pointerEvents: 'none' },
            ]}>
            <X size={11} color={t.coral} strokeWidth={3.5} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2×2 grid of 4 crisp SVG polyomino option cards (`A`, `B`, `C`, `D`).
 */
function OptionCardGrid({
  options,
  onSelectSlot,
  disabled,
  chosenSlot,
  expectedSlot,
  feedbackKind,
  reducedMotion,
  compact = false,
  testIdPrefix,
  t,
}: {
  readonly options: readonly TangramOption[];
  readonly onSelectSlot: (slot: OptionSlot) => void;
  readonly disabled: boolean;
  readonly chosenSlot: OptionSlot | null;
  readonly expectedSlot: OptionSlot | null;
  readonly feedbackKind: RoundFeedbackKind | null;
  readonly reducedMotion: boolean;
  readonly compact?: boolean;
  readonly testIdPrefix: string;
  readonly t: BrioTheme;
}) {
  const toneFor = (slot: OptionSlot): OptionFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return slot === expectedSlot ? 'correct' : 'idle';
    }
    if (slot === chosenSlot) return 'wrong';
    if (slot === expectedSlot) return 'hint';
    return 'idle';
  };

  const topRow = options.slice(0, 2);
  const bottomRow = options.slice(2, 4);

  return (
    <View style={styles.optionGrid} testID={testId(GAME_ID, testIdPrefix, 'options')}>
      <View style={styles.optionGridRow}>
        {topRow.map((option) => (
          <PolyominoOptionCard
            key={option.slot}
            option={option}
            onPress={onSelectSlot}
            disabled={disabled}
            tone={toneFor(option.slot)}
            reducedMotion={reducedMotion}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, 'option', option.slot)}
            t={t}
          />
        ))}
      </View>
      <View style={styles.optionGridRow}>
        {bottomRow.map((option) => (
          <PolyominoOptionCard
            key={option.slot}
            option={option}
            onPress={onSelectSlot}
            disabled={disabled}
            tone={toneFor(option.slot)}
            reducedMotion={reducedMotion}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, 'option', option.slot)}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

const TUTORIAL_L_TETROMINO: readonly PolyominoCell[] = [
  { col: 0, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: 2 },
  { col: 1, row: 2 },
];

const TUTORIAL_J_MIRROR_L: readonly PolyominoCell[] = [
  { col: 1, row: 0 },
  { col: 1, row: 1 },
  { col: 1, row: 2 },
  { col: 0, row: 2 },
];

const TUTORIAL_O_SQUARE: readonly PolyominoCell[] = [
  { col: 0, row: 0 },
  { col: 1, row: 0 },
  { col: 0, row: 1 },
  { col: 1, row: 1 },
];

const TUTORIAL_T_SHAPE: readonly PolyominoCell[] = [
  { col: 0, row: 0 },
  { col: 1, row: 0 },
  { col: 2, row: 0 },
  { col: 1, row: 1 },
];

const TUTORIAL_S_SHAPE: readonly PolyominoCell[] = [
  { col: 1, row: 0 },
  { col: 2, row: 0 },
  { col: 0, row: 1 },
  { col: 1, row: 1 },
];

const TUTORIAL_Z_SHAPE: readonly PolyominoCell[] = [
  { col: 0, row: 0 },
  { col: 1, row: 0 },
  { col: 1, row: 1 },
  { col: 2, row: 1 },
];

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: L-tetromino cavity unrotated (answer at slot `B`).
 *  - Step 1: L-tetromino cavity rotated 90° clockwise (answer at slot `C`), with mirror-L lure.
 */
function SilhouetteFitTutorial({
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
    readonly slot: OptionSlot;
    readonly correct: boolean;
  } | null>(null);
  const [snapProgress] = useState(() => new Animated.Value(0));

  const demo = useMemo(() => {
    if (step === 0) {
      const round = buildTangramRound({
        index: 0,
        cols: 3,
        rows: 3,
        cavityCells: TUTORIAL_L_TETROMINO,
        rotationRequired: false,
        answerRotation: 0,
        answerSlot: 'B',
        distractors: [
          { cells: TUTORIAL_O_SQUARE, displayRotation: 0 },
          { cells: TUTORIAL_T_SHAPE, displayRotation: 0 },
          { cells: TUTORIAL_S_SHAPE, displayRotation: 0 },
        ],
        timeLimitMs: 13000,
      });
      return {
        round,
        prompt: 'Inspect the recessed L-shaped cavity. Tap the matching piece to seal it.',
      };
    }

    const round = buildTangramRound({
      index: 1,
      cols: 3,
      rows: 3,
      cavityCells: TUTORIAL_L_TETROMINO,
      rotationRequired: true,
      answerRotation: 90,
      answerSlot: 'C',
      distractors: [
        { cells: TUTORIAL_J_MIRROR_L, displayRotation: 90, isMirrorLure: true },
        { cells: TUTORIAL_T_SHAPE, displayRotation: 180 },
        { cells: TUTORIAL_Z_SHAPE, displayRotation: 0 },
      ],
      timeLimitMs: 13000,
    });
    return {
      round,
      prompt: 'Now the matching piece is turned 90°. Rotate mentally (never flip!) to find the fit.',
    };
  }, [step]);

  useEffect(() => {
    if (attempt === null) {
      snapProgress.setValue(0);
      return;
    }
    if (reducedMotion) {
      snapProgress.setValue(1);
      return;
    }
    snapProgress.setValue(0);
    const anim = Animated.spring(snapProgress, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [attempt, reducedMotion, snapProgress]);

  const handleSelect = useCallback(
    (slot: OptionSlot) => {
      if (attempt?.correct) return;
      const correct = slot === demo.round.expectedSlot;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ slot, correct });
    },
    [attempt?.correct, demo.round.expectedSlot],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: `Piece ${demo.round.expectedSlot} seals the L-shaped cavity with zero gaps!`,
          actionLabel: 'Try 90° Rotation',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: `Match the 3-tall upright stem with a 1-tile foot on the bottom right — tap ${demo.round.expectedSlot}.`,
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: `Exact fit! Turning ${demo.round.expectedSlot} counter-clockwise 90° locks it right into the cavity.`,
        actionLabel: 'Start Fitting',
        onAction: onComplete,
      };
    }
    const chosenOpt = demo.round.options.find((o) => o.slot === attempt.slot);
    return {
      status: 'wrong',
      message: chosenOpt?.isMirrorLure
        ? `Watch out — ${attempt.slot} is a mirror image and would need flipping! Tap ${demo.round.expectedSlot}.`
        : `Mentally rotate each piece 90° without flipping — tap ${demo.round.expectedSlot}.`,
    };
  }, [attempt, demo.round.expectedSlot, demo.round.options, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <CourtyardStage
        round={demo.round}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        snapProgress={snapProgress}
        compact
        testIdPrefix="tutorial"
        t={t}
      />

      <OptionCardGrid
        options={demo.round.options}
        onSelectSlot={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenSlot={attempt?.slot ?? null}
        expectedSlot={attempt ? demo.round.expectedSlot : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        reducedMotion={reducedMotion}
        compact
        testIdPrefix="tutorial"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SilhouetteFitScreen(props: SilhouetteFitScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    silhouetteFitReducer,
    undefined,
    createInitialSilhouetteFitState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof silhouetteFitReducer>[1]) => {
    const current = stateRef.current;
    const next = silhouetteFitReducer(current, action);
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
  const [snapProgress] = useState(() => new Animated.Value(0));

  const currentRound: TangramRound | null = state.rounds[state.roundIndex] ?? null;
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
    if (state.phase !== 'feedback') {
      snapProgress.setValue(0);
      return;
    }
    if (reducedMotion) {
      snapProgress.setValue(1);
      return;
    }
    snapProgress.setValue(0);
    const anim = Animated.spring(snapProgress, {
      toValue: 1,
      stiffness: 440,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, snapProgress, state.phase, state.roundIndex]);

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

  // Pause-safe feedback beat before advancing to the next courtyard cavity.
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
          cols: state.config.cols,
          rows: state.config.rows,
          allowRotation: state.config.allowRotation,
          distractorMode: state.config.distractorMode,
          requireChiral: state.config.requireChiral,
          roundTimeMs: state.config.roundTimeMs,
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
          rotatedCorrect: state.stats.rotatedCorrect,
          rotatedTotal: state.stats.rotatedTotal,
          rotatedAccuracy: finalSummary.rotatedAccuracy,
          mirrorLureCorrect: state.stats.mirrorLureCorrect,
          mirrorLureTotal: state.stats.mirrorLureTotal,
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

  const handleSelectSlot = useCallback(
    (slot: OptionSlot) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', slot, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`A`–`D` or `1`–`4`) for desktop accessibility.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const upper = event.key.toUpperCase();
      let slot: OptionSlot | null = null;
      if (upper === 'A' || event.key === '1') slot = 'A';
      else if (upper === 'B' || event.key === '2') slot = 'B';
      else if (upper === 'C' || event.key === '3') slot = 'C';
      else if (upper === 'D' || event.key === '4') slot = 'D';
      if (slot !== null) {
        event.preventDefault();
        handleSelectSlot(slot);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectSlot, state.paused, state.phase]);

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
        <SilhouetteFitTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean solve time */}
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

          {/* Escher Citadel Stone-Frame Courtyard Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <CourtyardStage
              round={currentRound}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              snapProgress={snapProgress}
              testIdPrefix="play"
              t={t}
            />
          </Animated.View>

          {/* 2×2 Grid of 4 Crisp SVG Polyomino Option Cards */}
          <OptionCardGrid
            options={currentRound.options}
            onSelectSlot={handleSelectSlot}
            disabled={state.phase !== 'playing' || state.paused}
            chosenSlot={state.lastFeedback?.chosenSlot ?? null}
            expectedSlot={state.lastFeedback?.expectedSlot ?? null}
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
          {summary.rotatedAccuracy !== null ? (
            <StatRow
              label="Rotated fits"
              value={`${Math.round(summary.rotatedAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-rotated-accuracy')}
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
  courtyardFrame: {
    width: '100%',
    minHeight: 256,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    paddingVertical: 12,
    paddingHorizontal: 12,
    justifyContent: 'space-between',
  },
  courtyardFrameCompact: {
    minHeight: 224,
    borderRadius: 18,
    paddingVertical: 10,
  },
  promptChipRow: {
    alignItems: 'center',
    zIndex: 2,
  },
  promptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  promptChipText: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  courtyardCenterStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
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
  optionGrid: {
    gap: 10,
    paddingTop: 2,
  },
  optionGridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  optionCardPressable: {
    flex: 1,
    minHeight: OPTION_CARD_MIN_HEIGHT,
  },
  optionCardFace: {
    width: '100%',
    minHeight: OPTION_CARD_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  optionSlotBadge: {
    position: 'absolute',
    top: 7,
    left: 8,
    width: 22,
    height: 22,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionSlotText: {
    fontSize: 12,
    fontWeight: '800',
  },
  optionSvgCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 12,
  },
  optionStatusBadge: {
    position: 'absolute',
    top: 7,
    right: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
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
