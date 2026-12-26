/**
 * Twin Murals — Side-by-Side / Stacked Geometric Mosaic Spot-the-Difference screen.
 *
 * Features:
 *  - Sunburst Canyon Reference Mural (`ORIGINAL`) cleanly stacked above the
 *    Interactive Mural (`SPOT DIFFERENCES (TAP HERE)`) so both 3×3 and 4×4
 *    tappable mosaic tiles stay roomy (>= 50dp) even on compact 360×640 screens.
 *  - Colorblind-safe sculpted SVG geometric motifs (`circle`, `square`,
 *    `triangle`, `diamond`, `star`, `chevron`) with high-contrast solid vs.
 *    hollow treatments and unmistakable 90°/180° directional orientation.
 *  - Live 7-level (0..6) 2-up / 1-down Adaptive staircase via `@/sdk/adaptive`.
 */
import { Check, Eye, Sparkles, X } from 'lucide-react-native';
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
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialTwinMuralsState,
  twinMuralsReducer,
  type MuralMotif,
  type MuralRound,
  type MuralTile,
  type MuralTone,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const WRONG_FLASH_MS = 340;
const COMPLETE_FEEDBACK_MS = 520;
const TIMEOUT_FEEDBACK_MS = 680;
const INTERACTIVE_TILE_MIN_HEIGHT = Math.max(50, MIN_TOUCH_TARGET);
const INTERACTIVE_TILE_MIN_WIDTH = Math.max(48, MIN_TOUCH_TARGET);

const TUTORIAL_TILES: readonly MuralTile[] = [
  {
    id: 'tut-0',
    index: 0,
    row: 0,
    col: 0,
    referenceMotif: { shape: 'circle', tone: 'terracotta', fill: 'solid', rotation: 0 },
    targetMotif: { shape: 'circle', tone: 'terracotta', fill: 'solid', rotation: 0 },
    isDiff: false,
    diffKind: null,
  },
  {
    id: 'tut-1',
    index: 1,
    row: 0,
    col: 1,
    referenceMotif: { shape: 'diamond', tone: 'teal', fill: 'solid', rotation: 0 },
    targetMotif: { shape: 'diamond', tone: 'teal', fill: 'solid', rotation: 0 },
    isDiff: false,
    diffKind: null,
  },
  {
    id: 'tut-2',
    index: 2,
    row: 1,
    col: 0,
    referenceMotif: { shape: 'triangle', tone: 'gold', fill: 'solid', rotation: 0 },
    targetMotif: { shape: 'star', tone: 'gold', fill: 'solid', rotation: 0 },
    isDiff: true,
    diffKind: 'shape',
  },
  {
    id: 'tut-3',
    index: 3,
    row: 1,
    col: 1,
    referenceMotif: { shape: 'square', tone: 'indigo', fill: 'hollow', rotation: 0 },
    targetMotif: { shape: 'square', tone: 'indigo', fill: 'hollow', rotation: 0 },
    isDiff: false,
    diffKind: null,
  },
];

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface TwinMuralsScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function formatSeconds(ms: number | null): string {
  if (ms === null) return '—';
  return `${(ms / 1000).toFixed(1)} s`;
}

function toneColorsFor(tone: MuralTone, dark: boolean): { primary: string; inner: string } {
  switch (tone) {
    case 'terracotta':
      return dark
        ? { primary: '#F0753F', inner: '#FDBA74' }
        : { primary: '#C9511F', inner: '#FED7AA' };
    case 'gold':
      return dark
        ? { primary: '#F5BE38', inner: '#FEF08A' }
        : { primary: '#C98A06', inner: '#FEF3C7' };
    case 'teal':
      return dark
        ? { primary: '#2DD4BF', inner: '#99F6E4' }
        : { primary: '#0E8388', inner: '#CCFBF1' };
    case 'indigo':
      return dark
        ? { primary: '#818CF8', inner: '#C7D2FE' }
        : { primary: '#3D4696', inner: '#E0E7FF' };
  }
}

/**
 * Colorblind-safe sculpted SVG geometric motif rendered inside each mosaic tile.
 */
function MuralMotifSvg({
  motif,
  size,
  inverted,
  dark,
}: {
  motif: MuralMotif;
  size: number;
  inverted: boolean;
  dark: boolean;
}) {
  const palette = toneColorsFor(motif.tone, dark);
  const strokeColor = inverted ? '#FFFFFF' : palette.primary;
  const fillColor = motif.fill === 'solid' ? strokeColor : 'none';
  const strokeWidth = motif.fill === 'hollow' ? 4.4 : 2.2;
  const transform =
    motif.rotation !== 0 ? `rotate(${motif.rotation} 24 24)` : undefined;

  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <G transform={transform}>
        {motif.shape === 'circle' ? (
          <>
            <Circle
              cx={24}
              cy={24}
              r={14}
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
            />
            {motif.fill === 'solid' ? (
              <Circle
                cx={24}
                cy={24}
                r={5}
                fill={inverted ? 'rgba(255,255,255,0.35)' : palette.inner}
                opacity={0.75}
              />
            ) : null}
          </>
        ) : null}

        {motif.shape === 'square' ? (
          <>
            <Rect
              x={11}
              y={11}
              width={26}
              height={26}
              rx={3.5}
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
            />
            {motif.fill === 'solid' ? (
              <Rect
                x={19}
                y={19}
                width={10}
                height={10}
                rx={1.5}
                fill={inverted ? 'rgba(255,255,255,0.35)' : palette.inner}
                opacity={0.75}
              />
            ) : null}
          </>
        ) : null}

        {motif.shape === 'triangle' ? (
          <Polygon
            points="24,8 40,37 8,37"
            fill={fillColor}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}

        {motif.shape === 'diamond' ? (
          <>
            <Polygon
              points="24,7 41,24 24,41 7,24"
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeLinejoin="round"
            />
            {motif.fill === 'solid' ? (
              <Polygon
                points="24,17 31,24 24,31 17,24"
                fill={inverted ? 'rgba(255,255,255,0.35)' : palette.inner}
                opacity={0.75}
              />
            ) : null}
          </>
        ) : null}

        {motif.shape === 'star' ? (
          <Polygon
            points="24,6 29.2,17.1 41.2,18.7 32.4,27 34.6,39 24,33.2 13.4,39 15.6,27 6.8,18.7 18.8,17.1"
            fill={fillColor}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}

        {motif.shape === 'chevron' ? (
          <Path
            d="M24 8 L40 26 L33 33 L24 23 L15 33 L8 26 Z"
            fill={fillColor}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        ) : null}
      </G>
    </Svg>
  );
}

/**
 * Compact Sunburst Canyon progress & countdown strip above the twin murals.
 */
function MuralStatusStrip({
  foundCount,
  diffCount,
  timerProgress,
  timerUrgent,
  showTimer,
  progressTestId,
  timerTestId,
  t,
}: {
  foundCount: number;
  diffCount: number;
  timerProgress: number;
  timerUrgent: boolean;
  showTimer: boolean;
  progressTestId: string;
  timerTestId?: string;
  t: BrioTheme;
}) {
  const stripBg = t.dark ? 'rgba(66, 39, 20, 0.88)' : '#FEF3E2';
  const stripBorder = t.dark ? 'rgba(255, 179, 92, 0.4)' : '#E8B87D';
  const allFound = foundCount >= diffCount;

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
          testID={progressTestId}
          style={[
            styles.progressPill,
            {
              backgroundColor: allFound
                ? t.mintSoft
                : t.dark
                  ? 'rgba(16, 24, 54, 0.72)'
                  : '#FFFDF9',
              borderColor: allFound ? hexAlpha(t.mint, 0.5) : stripBorder,
            },
          ]}>
          <Sparkles
            size={13}
            color={allFound ? t.mintText : t.domains.attention.softText}
            strokeWidth={2.5}
          />
          <Text
            style={[
              styles.progressPillText,
              {
                color: allFound ? t.mintText : t.ink,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {foundCount} / {diffCount} found
          </Text>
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
                    : diffCount >= 2
                      ? t.amber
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
 * Stacked Twin Murals stage:
 *  - Top: compact non-interactive Reference Mural (`ORIGINAL`)
 *  - Bottom: roomy tappable Interactive Mural (`SPOT DIFFERENCES (TAP HERE)`)
 */
function TwinMuralsBoard({
  tiles,
  gridSize,
  foundTileIds,
  wrongFlashTileId,
  disabled,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  tileTestIdPrefix,
  refBoardTestId,
  targetBoardTestId,
  onTapTile,
  t,
}: {
  tiles: readonly MuralTile[];
  gridSize: number;
  foundTileIds: readonly string[];
  wrongFlashTileId: string | null;
  disabled: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  tileTestIdPrefix: string;
  refBoardTestId: string;
  targetBoardTestId: string;
  onTapTile: (tileId: string) => void;
  t: BrioTheme;
}) {
  const foundSet = useMemo(() => new Set(foundTileIds), [foundTileIds]);
  const rows = useMemo(() => {
    const grouped: MuralTile[][] = [];
    for (let i = 0; i < tiles.length; i += gridSize) {
      grouped.push(tiles.slice(i, i + gridSize));
    }
    return grouped;
  }, [gridSize, tiles]);

  const refGradId = `${gradientPrefix}-ref-canyon`;
  const targetGradId = `${gradientPrefix}-target-canyon`;

  const canyonTop = t.dark ? '#231A26' : '#F4E2C9';
  const canyonMid = t.dark ? '#1B192B' : '#ECD2B1';
  const canyonLow = t.dark ? '#15182C' : '#DFBC92';

  const targetBorderColor =
    feedbackKind === 'completed'
      ? t.mint
      : feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(255, 179, 92, 0.44)'
          : '#D49A5E';

  const targetLipColor =
    feedbackKind === 'completed'
      ? t.mintLip
      : feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#160E09'
          : '#A96B33';

  const refTileHeight = gridSize >= 4 ? 32 : 38;
  const refIconSize = gridSize >= 4 ? 22 : 26;
  const targetTileMinHeight =
    gridSize >= 4
      ? INTERACTIVE_TILE_MIN_HEIGHT
      : Math.max(58, INTERACTIVE_TILE_MIN_HEIGHT);
  const targetIconSize = gridSize >= 4 ? 28 : 34;

  return (
    <View style={styles.muralsStack}>
      {/* Reference Mural (compact SVG mosaic) */}
      <View
        testID={refBoardTestId}
        style={[
          styles.muralFrame,
          styles.refFrame,
          {
            borderColor: t.dark ? 'rgba(255, 179, 92, 0.24)' : '#D8B790',
            borderBottomColor: t.dark ? '#140F16' : '#B58B5C',
            backgroundColor: canyonMid,
          },
        ]}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 320 180"
            preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={refGradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={canyonTop} />
                <Stop offset="100%" stopColor={canyonLow} />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={320} height={180} fill={`url(#${refGradId})`} />
          </Svg>
        </View>

        <View style={styles.muralHeaderRow}>
          <View
            style={[
              styles.muralTag,
              {
                backgroundColor: t.dark
                  ? 'rgba(15, 23, 42, 0.72)'
                  : 'rgba(120, 53, 15, 0.12)',
              },
            ]}>
            <Eye size={11} color={t.domains.attention.softText} strokeWidth={2.5} />
            <Text
              style={[
                styles.muralTagText,
                {
                  color: t.domains.attention.softText,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              ORIGINAL
            </Text>
          </View>
        </View>

        <View style={styles.refGrid}>
          {rows.map((rowTiles, rIdx) => (
            <View key={`ref-row-${rIdx}`} style={styles.refRow}>
              {rowTiles.map((tile) => (
                <View
                  key={`ref-${tile.id}`}
                  style={[
                    styles.refTile,
                    {
                      height: refTileHeight,
                      backgroundColor: t.dark ? '#1C2545' : '#FFFDF8',
                      borderColor: t.dark
                        ? 'rgba(255, 214, 153, 0.18)'
                        : '#E5CFAF',
                    },
                  ]}>
                  <MuralMotifSvg
                    motif={tile.referenceMotif}
                    size={refIconSize}
                    inverted={false}
                    dark={t.dark}
                  />
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>

      {/* Interactive Mural (tappable 48dp+ mosaic) */}
      <View
        testID={targetBoardTestId}
        style={[
          styles.muralFrame,
          styles.targetFrame,
          {
            borderColor: targetBorderColor,
            borderBottomColor: targetLipColor,
            backgroundColor: canyonMid,
          },
        ]}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 320 260"
            preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={targetGradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={canyonTop} />
                <Stop offset="55%" stopColor={canyonMid} />
                <Stop offset="100%" stopColor={canyonLow} />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={320} height={260} fill={`url(#${targetGradId})`} />
            <Path
              d="M0 198 Q84 176 160 192 T320 184 L320 260 L0 260 Z"
              fill={t.dark ? '#B35714' : '#C67D3B'}
              opacity={t.dark ? 0.14 : 0.16}
            />
          </Svg>
        </View>

        <View style={styles.muralHeaderRow}>
          <View
            style={[
              styles.muralTag,
              {
                backgroundColor: t.dark
                  ? 'rgba(179, 87, 20, 0.38)'
                  : 'rgba(179, 87, 20, 0.16)',
              },
            ]}>
            <Text
              style={[
                styles.muralTagText,
                {
                  color: t.domains.attention.softText,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              SPOT DIFFERENCES (TAP HERE)
            </Text>
          </View>
        </View>

        <View style={styles.targetGrid}>
          {rows.map((rowTiles, rIdx) => (
            <View key={`target-row-${rIdx}`} style={styles.targetRow}>
              {rowTiles.map((tile) => {
                const isFound = foundSet.has(tile.id);
                const isWrongFlash = wrongFlashTileId === tile.id;
                const isMissedReveal =
                  feedbackKind === 'timeout' && tile.isDiff && !isFound;

                const bgColor = isWrongFlash
                  ? t.coral
                  : isFound
                    ? t.mint
                    : isMissedReveal
                      ? t.amberSoft
                      : t.dark
                        ? '#1F2A4D'
                        : '#FFFDF8';

                const borderColor = isWrongFlash
                  ? '#FFE4E6'
                  : isFound
                    ? '#A7F3D0'
                    : isMissedReveal
                      ? t.amber
                      : t.dark
                        ? 'rgba(255, 214, 153, 0.24)'
                        : '#E2C9A8';

                const lipColor = isWrongFlash
                  ? t.coralLip
                  : isFound
                    ? t.mintLip
                    : isMissedReveal
                      ? t.amber
                      : t.dark
                        ? '#0E152B'
                        : '#C5A47E';

                const inverted = isWrongFlash || isFound;

                return (
                  <Pressable
                    key={tile.id}
                    testID={testId(GAME_ID, tileTestIdPrefix, String(tile.index))}
                    accessibilityRole="button"
                    accessibilityLabel={`Tile row ${tile.row + 1} column ${tile.col + 1}, ${tile.targetMotif.fill} ${tile.targetMotif.tone} ${tile.targetMotif.shape}`}
                    accessibilityState={{
                      selected: isFound,
                      disabled: disabled || isFound,
                    }}
                    disabled={disabled}
                    onPress={() => onTapTile(tile.id)}
                    style={({ pressed }) => [
                      styles.mosaicTile,
                      {
                        minHeight: targetTileMinHeight,
                        backgroundColor: bgColor,
                        borderColor,
                        borderBottomColor: lipColor,
                        transform: [{ scale: pressed && !isFound ? 0.94 : 1 }],
                      },
                    ]}>
                    <MuralMotifSvg
                      motif={tile.targetMotif}
                      size={targetIconSize}
                      inverted={inverted}
                      dark={t.dark}
                    />
                    {isFound ? (
                      <View
                        style={[
                          styles.foundCheckBadge,
                          { pointerEvents: 'none' },
                        ]}>
                        <Check size={10} color="#FFFFFF" strokeWidth={3.2} />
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
                  backgroundColor: feedbackKind === 'completed' ? t.mint : t.coral,
                  borderColor: 'rgba(255, 255, 255, 0.72)',
                },
              ]}>
              {feedbackKind === 'completed' ? (
                <Check size={14} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <X size={14} color="#FFFFFF" strokeWidth={3} />
              )}
              <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
                {feedbackKind === 'completed' ? `+${pointsEarned ?? 0}` : "TIME'S UP"}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Interactive 2×2 mini-murals inside `<TutorialFrame>`:
 * tap the 1 differing tile on the bottom mural to complete.
 */
function TwinMuralsTutorial({
  onComplete,
  onSkip,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  t: BrioTheme;
}) {
  const [foundIds, setFoundIds] = useState<readonly string[]>([]);
  const [wrongTileId, setWrongTileId] = useState<string | null>(null);
  const [wrongSeq, setWrongSeq] = useState(0);

  const isDone = foundIds.length >= 1;

  useGameTimeout(
    wrongTileId !== null,
    () => {
      setWrongTileId(null);
    },
    WRONG_FLASH_MS,
    `tut-wrong-${wrongSeq}`,
  );

  const handleTap = useCallback(
    (tileId: string) => {
      if (isDone) return;
      const tapped = TUTORIAL_TILES.find((entry) => entry.id === tileId);
      if (!tapped || foundIds.includes(tapped.id)) return;

      if (tapped.isDiff) {
        setFoundIds([tapped.id]);
        setWrongTileId(null);
        liveAudioHaptics.feedback('success');
      } else {
        setWrongTileId(tapped.id);
        setWrongSeq((s) => s + 1);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [foundIds, isDone],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (isDone) {
      return {
        status: 'correct',
        message: 'Difference spotted! Compare the murals and tap every changed tile.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (wrongTileId !== null) {
      return {
        status: 'wrong',
        message: 'That tile matches the original — tap the tile whose motif changed.',
      };
    }
    return null;
  }, [isDone, onComplete, wrongTileId]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <MuralStatusStrip
        foundCount={foundIds.length}
        diffCount={1}
        timerProgress={1}
        timerUrgent={false}
        showTimer={false}
        progressTestId={testId(GAME_ID, 'tutorial-progress')}
        t={t}
      />

      <TwinMuralsBoard
        tiles={TUTORIAL_TILES}
        gridSize={2}
        foundTileIds={foundIds}
        wrongFlashTileId={wrongTileId}
        disabled={isDone}
        feedbackKind={isDone ? 'completed' : null}
        pointsEarned={160}
        gradientPrefix="tutorial-mural"
        tileTestIdPrefix="tutorial-tile"
        refBoardTestId={testId(GAME_ID, 'tutorial-reference-board')}
        targetBoardTestId={testId(GAME_ID, 'tutorial-board')}
        onTapTile={handleTap}
        t={t}
      />
    </TutorialFrame>
  );
}

export default function TwinMuralsScreen(props: TwinMuralsScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    twinMuralsReducer,
    undefined,
    createInitialTwinMuralsState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof twinMuralsReducer>[1]) => {
      const current = stateRef.current;
      const next = twinMuralsReducer(current, action);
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

  const currentRound: MuralRound | null = state.rounds[state.roundIndex] ?? null;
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

  // Brief coral flash reset after an identical-tile tap.
  useGameTimeout(
    state.phase === 'playing' && !state.paused && state.wrongFlashTileId !== null,
    () => {
      applyAction({ type: 'clear-wrong-flash' });
    },
    WRONG_FLASH_MS,
    `wrong-${state.roundIndex}-${state.wrongFlashSeq}`,
  );

  // Pause-safe beat before loading the next mural pair.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'completed' ? COMPLETE_FEEDBACK_MS : TIMEOUT_FEEDBACK_MS;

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
          maxDiffCount: state.config.maxDiffCount,
          roundTimeMs: state.config.roundTimeMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          roundsCompleted: state.stats.roundsCompleted,
          roundsTimedOut: state.stats.roundsTimedOut,
          cleanRounds: state.stats.cleanRounds,
          diffsFound: state.stats.diffsFound,
          totalDiffs: state.stats.totalDiffs,
          wrongTaps: state.stats.wrongTaps,
          missedDiffs: state.stats.missedDiffs,
          completionRate: finalSummary.completionRate,
          precision: finalSummary.precision,
          discoveryRate: finalSummary.discoveryRate,
          meanRoundMs: finalSummary.meanRoundMs,
          meanFindIntervalMs: finalSummary.meanFindIntervalMs,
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
    (tileId: string) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const prevWrongTaps = current.roundWrongTaps;
      const next = applyAction({ type: 'tap-tile', tileId, nowMs: clock.now() });
      if (next === null) return;
      if (next.roundWrongTaps > prevWrongTaps) {
        liveAudioHaptics.feedback('wrong');
      } else if (next.phase === 'feedback' && next.lastFeedback?.kind === 'completed') {
        liveAudioHaptics.feedback('success');
      } else {
        liveAudioHaptics.feedback('correct');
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
        <TwinMuralsTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          <MuralStatusStrip
            foundCount={state.foundTileIds.length}
            diffCount={currentRound.diffCount}
            timerProgress={timerProgress}
            timerUrgent={timerUrgent}
            showTimer
            progressTestId={testId(GAME_ID, 'found-progress')}
            timerTestId={testId(GAME_ID, 'round-timer-bar')}
            t={t}
          />

          <Animated.View style={{ transform: [{ scale: boardScale }] }}>
            <TwinMuralsBoard
              tiles={currentRound.tiles}
              gridSize={currentRound.gridSize}
              foundTileIds={state.foundTileIds}
              wrongFlashTileId={state.wrongFlashTileId}
              disabled={state.phase !== 'playing' || state.paused}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix={`play-round-${state.roundIndex}`}
              tileTestIdPrefix="tile"
              refBoardTestId={testId(GAME_ID, 'reference-board')}
              targetBoardTestId={testId(GAME_ID, 'board')}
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
            label="Murals cleared"
            value={`${state.stats.roundsCompleted}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-rounds')}
          />
          <StatRow
            label="Precision"
            value={`${Math.round(summary.precision * 100)}%`}
            testID={testId(GAME_ID, 'result-precision')}
          />
          <StatRow
            label="Avg scan time"
            value={formatSeconds(summary.meanRoundMs)}
            testID={testId(GAME_ID, 'result-mean-round')}
          />
          <StatRow
            label="Wrong taps"
            value={String(state.stats.wrongTaps)}
            testID={testId(GAME_ID, 'result-wrong-taps')}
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
  statusStrip: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: 16,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  progressPillText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  timerTrack: {
    flex: 1,
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  muralsStack: {
    gap: 10,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  muralFrame: {
    width: '100%',
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  refFrame: {
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 8,
    gap: 5,
  },
  targetFrame: {
    paddingHorizontal: 9,
    paddingTop: 7,
    paddingBottom: 9,
    gap: 6,
  },
  muralHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  muralTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  muralTagText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  refGrid: {
    gap: 4,
  },
  refRow: {
    flexDirection: 'row',
    gap: 4,
  },
  refTile: {
    flex: 1,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetGrid: {
    gap: 6,
  },
  targetRow: {
    flexDirection: 'row',
    gap: 6,
  },
  mosaicTile: {
    flex: 1,
    minWidth: INTERACTIVE_TILE_MIN_WIDTH,
    minHeight: INTERACTIVE_TILE_MIN_HEIGHT,
    borderRadius: 12,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  foundCheckBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 8,
    right: 8,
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
