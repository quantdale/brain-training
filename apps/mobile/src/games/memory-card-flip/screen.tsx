/**
 * Lantern Pairs (`memory-card-flip`) — Courtyard Spatial Memory Pair-Matching screen.
 *
 * Tactile stoneware/paper-lantern courtyard tiles:
 *  - Brief illuminated preview peek with countdown bar + "Ready Now" skip control.
 *  - 10 custom botanical & lantern SVG emblems with distinct geometry AND color.
 *  - Sculpted 3D tiles (`borderBottomWidth: 4`, `minHeight >= 44`) with spring press
 *    feedback, emerald lock-in glow on matches, brief coral reveal on mismatches,
 *    and pause-frozen timers via `useGameInterval` / `useGameTimeout`.
 */
import { Check, Eye, Flame, Layers, Sparkles, Timer, Zap } from 'lucide-react-native';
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
  BOARD_COMPLETE_BEAT_MS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  MISMATCH_REVEAL_MS,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialLanternPairsState,
  getLanternSymbolMeta,
  lanternPairsReducer,
  type LanternBoard,
  type LanternCard,
  type LanternSymbolId,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface LanternPairsScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * 10 distinct botanical & lantern SVG emblems inside a 36×36 viewBox.
 * Every emblem has an unmistakable silhouette independent of color.
 */
function LanternEmblemSvg({
  symbolId,
  color,
  size,
}: {
  symbolId: LanternSymbolId;
  color: string;
  size: number;
}) {
  switch (symbolId) {
    case 'sun':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={18} cy={18} r={7.2} fill={color} />
          <Circle cx={18} cy={18} r={3.2} fill="#FFFFFF" opacity={0.35} />
          <G stroke={color} strokeWidth={2.5} strokeLinecap="round">
            <Line x1={18} y1={3.5} x2={18} y2={7.5} />
            <Line x1={18} y1={28.5} x2={18} y2={32.5} />
            <Line x1={3.5} y1={18} x2={7.5} y2={18} />
            <Line x1={28.5} y1={18} x2={32.5} y2={18} />
            <Line x1={7.8} y1={7.8} x2={10.7} y2={10.7} />
            <Line x1={25.3} y1={25.3} x2={28.2} y2={28.2} />
            <Line x1={28.2} y1={7.8} x2={25.3} y2={10.7} />
            <Line x1={10.7} y1={25.3} x2={7.8} y2={28.2} />
          </G>
        </Svg>
      );
    case 'moon':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Path
            d="M 23.5 6.2 A 12.2 12.2 0 1 0 29.8 24.4 A 9.6 9.6 0 1 1 23.5 6.2 Z"
            fill={color}
          />
          <Polygon
            points="26,8.5 27.1,11.1 29.8,11.4 27.7,13.2 28.4,15.8 26,14.4 23.6,15.8 24.3,13.2 22.2,11.4 24.9,11.1"
            fill={color}
          />
        </Svg>
      );
    case 'star':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Polygon
            points="18,3.6 22.2,12.8 32.2,13.9 24.8,20.7 26.8,30.6 18,25.6 9.2,30.6 11.2,20.7 3.8,13.9 13.8,12.8"
            fill={color}
          />
          <Polygon
            points="18,9.8 20.1,14.5 25.1,15.1 21.4,18.5 22.4,23.5 18,21 13.6,23.5 14.6,18.5 10.9,15.1 15.9,14.5"
            fill="#FFFFFF"
            opacity={0.32}
          />
        </Svg>
      );
    case 'blossom':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={18} cy={10} r={5.4} fill={color} />
          <Circle cx={25.6} cy={15.5} r={5.4} fill={color} />
          <Circle cx={22.7} cy={24.5} r={5.4} fill={color} />
          <Circle cx={13.3} cy={24.5} r={5.4} fill={color} />
          <Circle cx={10.4} cy={15.5} r={5.4} fill={color} />
          <Circle cx={18} cy={18} r={4.4} fill="#FFFFFF" opacity={0.85} />
          <Circle cx={18} cy={18} r={2.2} fill={color} />
        </Svg>
      );
    case 'compass':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={18} cy={18} r={12.8} fill="none" stroke={color} strokeWidth={2.6} />
          <Polygon points="18,6.8 22.2,18 18,29.2 13.8,18" fill={color} />
          <Polygon points="6.8,18 18,14.5 29.2,18 18,21.5" fill={color} opacity={0.45} />
          <Circle cx={18} cy={18} r={2.6} fill="#FFFFFF" />
        </Svg>
      );
    case 'bell':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={18} cy={6.2} r={2.4} fill={color} />
          <Path
            d="M 18 8.4 C 11.8 8.4 9.6 13.2 9.6 19.2 L 7.2 24.4 C 6.8 25.3 7.4 26.2 8.4 26.2 L 27.6 26.2 C 28.6 26.2 29.2 25.3 28.8 24.4 L 26.4 19.2 C 26.4 13.2 24.2 8.4 18 8.4 Z"
            fill={color}
          />
          <Circle cx={18} cy={29.6} r={3.2} fill={color} />
          <Rect x={12} y={21.8} width={12} height={2} rx={1} fill="#FFFFFF" opacity={0.4} />
        </Svg>
      );
    case 'prism':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Polygon points="18,3.6 30.2,14.2 25.4,31.4 10.6,31.4 5.8,14.2" fill={color} />
          <Polygon points="18,3.6 24.2,14.2 18,24.8 11.8,14.2" fill="#FFFFFF" opacity={0.34} />
          <Line x1={5.8} y1={14.2} x2={30.2} y2={14.2} stroke="#FFFFFF" strokeWidth={1.6} opacity={0.55} />
        </Svg>
      );
    case 'leaf':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Path
            d="M 28.8 6.8 C 16.2 6.8 8.2 14.2 8.2 25.4 C 8.2 27.2 8.6 28.4 9.2 29.2 C 19.8 29.2 28.8 21.8 28.8 6.8 Z"
            fill={color}
          />
          <Path
            d="M 7.2 30.8 L 23.2 14.8"
            stroke="#FFFFFF"
            strokeWidth={2.2}
            strokeLinecap="round"
            opacity={0.7}
          />
          <Path
            d="M 14.8 23.2 L 14.8 17.5 M 18.6 19.4 L 23.8 19.4"
            stroke="#FFFFFF"
            strokeWidth={1.6}
            strokeLinecap="round"
            opacity={0.6}
          />
        </Svg>
      );
    case 'crown':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Polygon
            points="5.2,26.8 7.6,12.2 14.2,18.2 18,9.2 21.8,18.2 28.4,12.2 30.8,26.8"
            fill={color}
          />
          <Rect x={6.4} y={27.8} width={23.2} height={3.4} rx={1.6} fill={color} />
          <Circle cx={18} cy={7.2} r={2.2} fill={color} />
          <Circle cx={7.2} cy={10.2} r={1.8} fill={color} />
          <Circle cx={28.8} cy={10.2} r={1.8} fill={color} />
          <Circle cx={18} cy={22.2} r={2} fill="#FFFFFF" opacity={0.6} />
        </Svg>
      );
    case 'anchor':
      return (
        <Svg width={size} height={size} viewBox="0 0 36 36">
          <Circle cx={18} cy={8.2} r={3.6} fill="none" stroke={color} strokeWidth={2.8} />
          <Line x1={18} y1={11.8} x2={18} y2={29.6} stroke={color} strokeWidth={3} strokeLinecap="round" />
          <Line x1={11.8} y1={15.8} x2={24.2} y2={15.8} stroke={color} strokeWidth={2.8} strokeLinecap="round" />
          <Path
            d="M 7.4 21.2 C 7.4 27.6 12.2 31 18 31 C 23.8 31 28.6 27.6 28.6 21.2"
            fill="none"
            stroke={color}
            strokeWidth={3}
            strokeLinecap="round"
          />
          <Polygon points="5.2,21.8 9.8,19.4 9.6,24.4" fill={color} />
          <Polygon points="30.8,21.8 26.2,19.4 26.4,24.4" fill={color} />
        </Svg>
      );
  }
}

/** Embossed courtyard-lantern filigree shown on facedown tiles. */
function FacedownLanternPattern({ color }: { color: string }) {
  return (
    <Svg width={32} height={32} viewBox="0 0 32 32">
      <Polygon
        points="16,3.5 28.5,16 16,28.5 3.5,16"
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        opacity={0.55}
      />
      <Polygon
        points="16,8.5 23.5,16 16,23.5 8.5,16"
        fill={color}
        opacity={0.18}
      />
      <Circle cx={16} cy={16} r={2.4} fill={color} opacity={0.62} />
    </Svg>
  );
}

type TileVisualState = 'facedown' | 'preview' | 'revealed' | 'matched' | 'mismatch';

function LanternTile({
  card,
  visualState,
  tileMinHeight,
  iconSize,
  disabled,
  reducedMotion,
  onPress,
  tileTestID,
  t,
}: {
  card: LanternCard;
  visualState: TileVisualState;
  tileMinHeight: number;
  iconSize: number;
  disabled: boolean;
  reducedMotion: boolean;
  onPress: () => void;
  tileTestID: string;
  t: BrioTheme;
}) {
  const meta = getLanternSymbolMeta(card.symbolId);
  const faceUp = visualState !== 'facedown';
  const [scaleAnim] = useState(() => new Animated.Value(1));

  const symbolColor = t.dark ? meta.darkColor : meta.lightColor;
  const symbolTint = t.dark ? meta.darkBg : meta.lightBg;

  const palette = useMemo(() => {
    if (visualState === 'matched') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        lipWidth: 2,
      };
    }
    if (visualState === 'mismatch') {
      return {
        bg: t.coralSoft,
        border: t.coral,
        lip: t.coralLip,
        lipWidth: 3,
      };
    }
    if (visualState === 'preview' || visualState === 'revealed') {
      return {
        bg: t.dark ? '#1C264F' : '#FFFDF9',
        border: hexAlpha(symbolColor, t.dark ? 0.7 : 0.55),
        lip: hexAlpha(symbolColor, t.dark ? 0.45 : 0.35),
        lipWidth: 3,
      };
    }
    // Facedown stoneware/lantern courtyard tile
    return {
      bg: t.dark ? '#18244D' : '#F4E6D2',
      border: t.dark ? 'rgba(176, 206, 255, 0.30)' : '#D5B897',
      lip: t.dark ? '#0B122C' : '#B89773',
      lipWidth: 4,
    };
  }, [symbolColor, t, visualState]);

  const accessibilityLabel = faceUp
    ? `${meta.label} lantern tile${visualState === 'matched' ? ', matched' : ''}`
    : `Facedown lantern tile ${card.index + 1}`;

  return (
    <Pressable
      testID={tileTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{
        disabled,
        selected: visualState === 'revealed' || visualState === 'matched',
      }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 0.94,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 1,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={onPress}
      style={[styles.tilePressable, { minHeight: tileMinHeight }]}>
      <Animated.View
        style={[
          styles.tileSurface,
          {
            minHeight: tileMinHeight,
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            borderBottomWidth: palette.lipWidth,
            transform: [{ scale: scaleAnim }],
          },
        ]}>
        {faceUp ? (
          <View
            style={[
              styles.emblemMedallion,
              {
                backgroundColor: visualState === 'matched' ? hexAlpha(t.mint, 0.14) : symbolTint,
              },
            ]}>
            <LanternEmblemSvg symbolId={card.symbolId} color={symbolColor} size={iconSize} />
          </View>
        ) : (
          <FacedownLanternPattern
            color={t.dark ? '#8FB4F5' : '#9E744B'}
          />
        )}

        {visualState === 'matched' ? (
          <View
            style={[
              styles.matchedCheckBadge,
              { backgroundColor: t.mint, pointerEvents: 'none' },
            ]}>
            <Check size={10} color="#FFFFFF" strokeWidth={3.2} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

const TUTORIAL_CARDS: readonly LanternCard[] = Object.freeze([
  { index: 0, id: 'tut-0', symbolId: 'sun', matched: false },
  { index: 1, id: 'tut-1', symbolId: 'blossom', matched: false },
  { index: 2, id: 'tut-2', symbolId: 'blossom', matched: false },
  { index: 3, id: 'tut-3', symbolId: 'sun', matched: false },
]);

/**
 * Interactive 2×2 guided practice inside `<TutorialFrame>`.
 * Players flip and match both pairs (Sun & Blossom) to complete.
 */
function LanternPairsTutorial({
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
  const [matchedSymbols, setMatchedSymbols] = useState<readonly LanternSymbolId[]>([]);
  const [revealed, setRevealed] = useState<readonly number[]>([]);
  const [mismatching, setMismatching] = useState(false);
  const [lastWrong, setLastWrong] = useState(false);

  const allMatched = matchedSymbols.length >= 2;

  useGameTimeout(
    mismatching,
    () => {
      setMismatching(false);
      setRevealed([]);
    },
    MISMATCH_REVEAL_MS,
    `tut-mismatch-${revealed.join('-')}`,
  );

  const handleTutorialTap = useCallback(
    (cardIndex: number) => {
      if (allMatched) return;
      const card = TUTORIAL_CARDS[cardIndex];
      if (!card || matchedSymbols.includes(card.symbolId)) return;

      // If a mismatch reveal is showing, let the player start a fresh pick right away.
      if (mismatching) {
        setMismatching(false);
        setLastWrong(false);
        setRevealed([cardIndex]);
        liveAudioHaptics.feedback('tap');
        return;
      }

      if (revealed.includes(cardIndex)) return;

      if (revealed.length === 0) {
        setLastWrong(false);
        setRevealed([cardIndex]);
        liveAudioHaptics.feedback('tap');
        return;
      }

      const firstCard = TUTORIAL_CARDS[revealed[0]];
      if (firstCard.symbolId === card.symbolId) {
        const nextMatched = [...matchedSymbols, card.symbolId];
        setMatchedSymbols(nextMatched);
        setRevealed([]);
        setLastWrong(false);
        liveAudioHaptics.feedback(nextMatched.length >= 2 ? 'success' : 'correct');
      } else {
        setRevealed([revealed[0], cardIndex]);
        setMismatching(true);
        setLastWrong(true);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [allMatched, matchedSymbols, mismatching, revealed],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (allMatched) {
      return {
        status: 'correct',
        message: 'Both lantern pairs matched! In each round you get a brief peek before tiles flip facedown.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (lastWrong) {
      return {
        status: 'wrong',
        message: 'Different lanterns — remember where each glowed and match the identical pair.',
      };
    }
    if (matchedSymbols.length === 1) {
      return {
        status: 'correct',
        message: 'First pair locked in! Now uncover the remaining matching pair.',
      };
    }
    return null;
  }, [allMatched, lastWrong, matchedSymbols.length, onComplete]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        Tap two courtyard tiles to uncover and match both lantern pairs.
      </Text>

      <View
        testID={testId(GAME_ID, 'tutorial-grid')}
        style={[
          styles.tutorialBoard,
          {
            backgroundColor: t.dark ? 'rgba(14, 21, 52, 0.72)' : '#EFE1CD',
            borderColor: t.border,
          },
        ]}>
        {[0, 2].map((rowStart) => (
          <View key={rowStart} style={styles.boardRow}>
            {[rowStart, rowStart + 1].map((idx) => {
              const card = TUTORIAL_CARDS[idx];
              const isMatched = matchedSymbols.includes(card.symbolId);
              const isRevealed = revealed.includes(idx);
              const visualState: TileVisualState = isMatched
                ? 'matched'
                : mismatching && isRevealed
                  ? 'mismatch'
                  : isRevealed
                    ? 'revealed'
                    : 'facedown';
              return (
                <LanternTile
                  key={card.id}
                  card={{ ...card, matched: isMatched }}
                  visualState={visualState}
                  tileMinHeight={76}
                  iconSize={34}
                  disabled={isMatched || allMatched}
                  reducedMotion={reducedMotion}
                  onPress={() => handleTutorialTap(idx)}
                  tileTestID={testId(GAME_ID, 'tutorial-card', String(idx))}
                  t={t}
                />
              );
            })}
          </View>
        ))}
      </View>
    </TutorialFrame>
  );
}

function formatSeconds(ms: number): string {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  return `${secs}s`;
}

export default function LanternPairsScreen(props: LanternPairsScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    lanternPairsReducer,
    undefined,
    createInitialLanternPairsState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof lanternPairsReducer>[1]) => {
    const current = stateRef.current;
    const next = lanternPairsReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const inSession =
    state.phase === 'preview' ||
    state.phase === 'playing' ||
    state.phase === 'mismatch' ||
    state.phase === 'board-complete';

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      const activePhase =
        current.phase === 'preview' ||
        current.phase === 'playing' ||
        current.phase === 'mismatch' ||
        current.phase === 'board-complete';
      return activePhase && !current.paused;
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [shakeX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (state.phase !== 'mismatch' || reducedMotion) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -6,
        duration: 45,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 6,
        duration: 55,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -3,
        duration: 45,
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
  }, [reducedMotion, shakeX, state.phase]);

  // First play opens the interactive tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe preview countdown timer.
  useGameInterval(
    state.phase === 'preview' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'preview' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.previewDeadlineMs) {
        const next = applyAction({ type: 'end-preview', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('tap');
        }
      } else {
        applyAction({ type: 'tick-preview', nowMs });
      }
    },
    TICK_MS,
  );

  // Pause-safe board countdown timer during active play.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.boardDeadlineMs) {
        const next = applyAction({ type: 'board-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick-play', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief 550ms mismatch reveal before flipping both cards facedown.
  useGameTimeout(
    state.phase === 'mismatch' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'mismatch' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'resolve-mismatch', nowMs: clock.now() });
    },
    MISMATCH_REVEAL_MS,
    `mismatch-b${state.boardIndex}-f${state.boardFlips}`,
  );

  // Brief celebration/summary beat after board clear or timeout.
  useGameTimeout(
    state.phase === 'board-complete' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'board-complete' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-board', nowMs: clock.now() });
    },
    BOARD_COMPLETE_BEAT_MS,
    `board-complete-${state.boardIndex}`,
  );

  const summary = useMemo(
    () => computeSessionSummary(state.stats, state.forcedNormalized),
    [state.forcedNormalized, state.stats],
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
    const finalSummary = computeSessionSummary(state.stats, state.forcedNormalized);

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
          boards: state.config.boards,
          cols: state.config.cols,
          rows: state.config.rows,
          pairs: state.config.pairs,
          previewMs: state.config.previewMs,
          timeLimitMs: state.config.timeLimitMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          boardsPlayed: state.stats.boardsPlayed,
          boardsCleared: state.stats.boardsCleared,
          totalPairs: state.stats.totalPairs,
          totalMatchedPairs: state.stats.totalMatchedPairs,
          totalFlips: state.stats.totalFlips,
          totalMismatches: state.stats.totalMismatches,
          moveEfficiency: finalSummary.moveEfficiency,
          pairCompletionRate: finalSummary.pairCompletionRate,
          bestCombo: state.stats.bestCombo,
          meanClearTimeMs: finalSummary.meanClearTimeMs,
          adaptiveFinalLevel: state.difficulty === 'adaptive' ? state.staircase.level : null,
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

  const handleReadyNow = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'preview' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'end-preview', nowMs: clock.now() });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, clock, session]);

  const handleCardPress = useCallback(
    (cardIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'flip-card', cardIndex, nowMs: clock.now() });
      if (next === null) return;
      if (next.phase === 'board-complete') {
        liveAudioHaptics.feedback('success');
      } else if (next.phase === 'mismatch') {
        liveAudioHaptics.feedback('wrong');
      } else if (next.lastMatchFeedback?.kind === 'match') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [applyAction, clock, session],
  );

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

  const currentBoard: LanternBoard | null = state.boards[state.boardIndex] ?? null;
  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const isPreview = state.phase === 'preview';
  const timerProgress = useMemo(() => {
    if (!currentBoard) return 0;
    if (isPreview) {
      return currentBoard.previewMs > 0
        ? Math.max(0, Math.min(1, state.previewRemainingMs / currentBoard.previewMs))
        : 0;
    }
    return currentBoard.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.boardRemainingMs / currentBoard.timeLimitMs))
      : 0;
  }, [currentBoard, isPreview, state.boardRemainingMs, state.previewRemainingMs]);

  const timerUrgent = !isPreview && timerProgress <= 0.25;

  const gridRows = useMemo(() => {
    if (!currentBoard) return [] as LanternCard[][];
    const rows: LanternCard[][] = [];
    for (let r = 0; r < currentBoard.rows; r += 1) {
      rows.push(
        state.cards.slice(r * currentBoard.cols, (r + 1) * currentBoard.cols) as LanternCard[],
      );
    }
    return rows;
  }, [currentBoard, state.cards]);

  const tileMinHeight =
    currentBoard && currentBoard.rows >= 5 ? 54 : currentBoard && currentBoard.cols >= 4 ? 62 : 70;
  const iconSize = currentBoard && currentBoard.rows >= 5 ? 28 : 32;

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
          testID={testId(GAME_ID, 'board', String(state.boardIndex + 1))}>
          Board {Math.min(state.boardIndex + 1, state.config.boards)}/{state.config.boards}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{
        value: Math.min(state.boardIndex + 1, state.config.boards),
        total: state.config.boards,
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
        <LanternPairsTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentBoard !== null ? (
        <View style={styles.sessionBody}>
          {/* Live courtyard telemetry strip */}
          <View style={styles.telemetryRow}>
            {isPreview ? (
              <View
                testID={testId(GAME_ID, 'preview-badge')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.55),
                  },
                ]}>
                <Eye size={14} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.amberText, fontFamily: BrioFonts.display },
                  ]}>
                  MEMORIZE
                </Text>
              </View>
            ) : (
              <View
                testID={testId(GAME_ID, 'pairs-progress')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.memory.soft,
                    borderColor: t.domains.memory.softBorder,
                  },
                ]}>
                <Layers size={14} color={t.domains.memory.accent} strokeWidth={2.3} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {state.boardMatches}/{currentBoard.pairs}
                </Text>
              </View>
            )}

            <View style={styles.telemetryRightGroup}>
              {state.stats.combo >= 2 ? (
                <View
                  testID={testId(GAME_ID, 'combo-badge')}
                  style={[
                    styles.telemetryPill,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, 0.55),
                    },
                  ]}>
                  <Flame size={14} color={t.amber} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.telemetryValue,
                      { color: t.amberText, fontFamily: BrioFonts.monoBold },
                    ]}>
                    ×{state.stats.combo}
                  </Text>
                </View>
              ) : null}

              <View
                testID={testId(GAME_ID, 'moves-count')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {state.boardFlips} moves
                </Text>
              </View>

              <View
                testID={testId(GAME_ID, 'board-timer')}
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
                      color: timerUrgent ? t.coralText : t.inkSecondary,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  {formatSeconds(isPreview ? state.previewRemainingMs : state.boardRemainingMs)}
                </Text>
              </View>
            </View>
          </View>

          {/* Preview or Board countdown progress bar */}
          <View
            testID={testId(GAME_ID, isPreview ? 'preview-bar' : 'board-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: isPreview
                    ? t.amber
                    : timerUrgent
                      ? t.coral
                      : t.domains.memory.accent,
                },
              ]}
            />
          </View>

          {/* Sculpted Lantern Courtyard Card Grid */}
          <Animated.View
            testID={testId(GAME_ID, 'board-grid')}
            style={[
              styles.boardFrame,
              {
                backgroundColor: t.dark ? 'rgba(13, 20, 48, 0.82)' : '#EFE1CE',
                borderColor:
                  state.phase === 'board-complete' && state.lastBoardOutcome?.cleared
                    ? t.mint
                    : state.phase === 'mismatch'
                      ? t.coral
                      : isPreview
                        ? hexAlpha(t.amber, 0.65)
                        : t.border,
                borderBottomColor: t.dark ? '#070C1F' : '#CCB394',
                transform: [{ translateX: shakeX }],
              },
            ]}>
            {gridRows.map((row, rowIdx) => (
              <View key={`row-${rowIdx}`} style={styles.boardRow}>
                {row.map((card) => {
                  const isRevealed = state.revealedIndices.includes(card.index);
                  const visualState: TileVisualState = card.matched
                    ? 'matched'
                    : isPreview
                      ? 'preview'
                      : state.phase === 'mismatch' && isRevealed
                        ? 'mismatch'
                        : isRevealed
                          ? 'revealed'
                          : 'facedown';
                  const tileDisabled =
                    state.paused ||
                    state.phase !== 'playing' ||
                    card.matched ||
                    isRevealed;

                  return (
                    <LanternTile
                      key={card.id}
                      card={card}
                      visualState={visualState}
                      tileMinHeight={tileMinHeight}
                      iconSize={iconSize}
                      disabled={tileDisabled}
                      reducedMotion={reducedMotion}
                      onPress={() => handleCardPress(card.index)}
                      tileTestID={testId(GAME_ID, 'card', String(card.index))}
                      t={t}
                    />
                  );
                })}
              </View>
            ))}

            {/* Board-complete / Timeout beat pill */}
            {state.phase === 'board-complete' && state.lastBoardOutcome !== null ? (
              <View
                testID={testId(GAME_ID, 'board-outcome')}
                style={[styles.outcomeOverlay, { pointerEvents: 'none' }]}>
                <View
                  style={[
                    styles.outcomeBanner,
                    {
                      backgroundColor: state.lastBoardOutcome.cleared ? t.mint : t.coral,
                      borderColor: 'rgba(255, 255, 255, 0.72)',
                    },
                  ]}>
                  <Sparkles size={16} color="#FFFFFF" strokeWidth={2.6} />
                  <Text style={[styles.outcomeBannerText, { fontFamily: BrioFonts.display }]}>
                    {state.lastBoardOutcome.cleared
                      ? `Board Cleared · ${Math.round(state.lastBoardOutcome.efficiency * 100)}%`
                      : "Time's Up"}
                  </Text>
                </View>
              </View>
            ) : null}
          </Animated.View>

          {/* Optional "Ready Now" skip control during preview */}
          {isPreview ? (
            <Pressable
              testID={testId(GAME_ID, 'ready-now')}
              accessibilityRole="button"
              accessibilityLabel="Ready Now, start matching immediately"
              disabled={state.paused}
              onPress={handleReadyNow}
              style={({ pressed }) => [
                styles.readyButton,
                {
                  backgroundColor: pressed ? t.amberLip : t.amber,
                  borderBottomColor: t.amberLip,
                },
              ]}>
              <Zap size={16} color={t.amberOn} strokeWidth={2.6} />
              <Text
                style={[
                  styles.readyButtonText,
                  { color: t.amberOn, fontFamily: BrioFonts.display },
                ]}>
                Ready Now
              </Text>
            </Pressable>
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
            label="Boards cleared"
            value={`${state.stats.boardsCleared}/${state.stats.boardsPlayed}`}
            testID={testId(GAME_ID, 'result-boards')}
          />
          <StatRow
            label="Pairs matched"
            value={`${state.stats.totalMatchedPairs}/${state.stats.totalPairs}`}
            testID={testId(GAME_ID, 'result-pairs')}
          />
          <StatRow
            label="Move efficiency"
            value={`${Math.round(summary.moveEfficiency * 100)}%`}
            testID={testId(GAME_ID, 'result-efficiency')}
          />
          <StatRow
            label="Best combo"
            value={String(state.stats.bestCombo)}
            testID={testId(GAME_ID, 'result-best-combo')}
          />
          {summary.meanClearTimeMs !== null ? (
            <StatRow
              label="Avg clear time"
              value={`${(summary.meanClearTimeMs / 1000).toFixed(1)}s`}
              testID={testId(GAME_ID, 'result-clear-time')}
            />
          ) : null}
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
    flexWrap: 'wrap',
  },
  telemetryRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    fontSize: 12.5,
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
  boardFrame: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    padding: 10,
    gap: 8,
    position: 'relative',
  },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  tilePressable: {
    flex: 1,
    minHeight: 54,
  },
  tileSurface: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 4,
  },
  emblemMedallion: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matchedCheckBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  outcomeBannerText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  readyButton: {
    minHeight: 46,
    borderRadius: 14,
    borderBottomWidth: 3,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'center',
  },
  readyButtonText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  tutorialBoard: {
    width: '100%',
    maxWidth: 260,
    alignSelf: 'center',
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 10,
    gap: 10,
  },
});
