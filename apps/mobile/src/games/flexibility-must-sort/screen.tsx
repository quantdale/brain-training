/**
 * PrismSortScreen — Prism Sort (`flexibility-must-sort`), a rapid rule-switching
 * cognitive flexibility game inspired by Peak's Must Sort and Lumosity's Ebb & Flow.
 *
 * Built on `<GameHost>`, `useGameSession`, `<GameResults>`, `<TutorialFrame>`,
 * and `persistStudioGameSession`.
 */
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Flame,
  Snowflake,
  Sparkles,
  Sun,
  Timer,
  X,
  Zap,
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
  useWindowDimensions,
} from 'react-native';
import Svg, { Circle, Polygon } from 'react-native-svg';

import { ShinyProgressBar } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameSession,
  type GameHostView,
} from '@/components/game-host';
import {
  challengeRatingForDifficulty,
  persistStudioGameSession,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { useSafeBack } from '@/components/ui';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
  type Clock,
  type DifficultyLevel,
  type GameScreenProps,
  type TutorialStore,
} from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  PRISM_COLOR_SPECS,
  RULE_DESCRIPTORS,
  SCORING_VERSION,
  TUTORIAL_SAMPLE_CARD,
  computePrismAdaptiveChallengeRating,
  computeSessionSummary,
  createInitialPrismSortState,
  getDifficultyConfig,
  getPrismAdaptiveLevel,
  prismSortReducer,
  type PrismCard,
  type PrismColorId,
  type PrismCount,
  type PrismRule,
  type PrismShapeId,
  type SanctuarySide,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Snappy post-sort feedback duration before the next prism tablet glides in. */
const FEEDBACK_ADVANCE_MS = 240;

export interface PrismSortScreenProps extends GameScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  /** Durable tutorial persistence store (injected by host or tests). */
  tutorialStore?: TutorialStore;
  /** Skip the intro card and begin immediately (e.g. quick-replay or tests). */
  skipIntro?: boolean;
  /** Initial difficulty selection. */
  initialDifficulty?: DifficultyLevel;
  /** Deterministic session seed for tests/QA. */
  sessionSeed?: string | number;
  /** Injectable monotonic clock for tests; defaults to systemClock. */
  clock?: Clock;
}

/** Faceted SVG geometric jewel relic (Circle, Diamond, Triangle, Star). */
function PrismRelicGlyph({
  shape,
  color,
  size,
}: {
  shape: PrismShapeId;
  color: PrismColorId;
  size: number;
}) {
  const spec = PRISM_COLOR_SPECS[color];

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {shape === 'circle' ? (
        <>
          <Circle
            cx={32}
            cy={32}
            r={24}
            fill={spec.hex}
            stroke={spec.deepHex}
            strokeWidth={3}
          />
          <Circle cx={26} cy={24} r={11} fill={spec.highlightHex} opacity={0.5} />
          <Circle
            cx={32}
            cy={32}
            r={15}
            fill="none"
            stroke="rgba(255,255,255,0.34)"
            strokeWidth={1.6}
          />
          <Circle cx={22} cy={20} r={3.4} fill="#FFFFFF" opacity={0.85} />
        </>
      ) : null}

      {shape === 'diamond' ? (
        <>
          <Polygon
            points="32,5 58,32 32,59 6,32"
            fill={spec.hex}
            stroke={spec.deepHex}
            strokeWidth={3}
            strokeLinejoin="round"
          />
          <Polygon
            points="32,8 46,24 32,32 18,24"
            fill={spec.highlightHex}
            opacity={0.56}
          />
          <Polygon
            points="32,32 46,40 32,56 18,40"
            fill={spec.deepHex}
            opacity={0.28}
          />
          <Polygon points="32,19 38,26 32,33 26,26" fill="#FFFFFF" opacity={0.58} />
        </>
      ) : null}

      {shape === 'triangle' ? (
        <>
          <Polygon
            points="32,7 57,54 7,54"
            fill={spec.hex}
            stroke={spec.deepHex}
            strokeWidth={3}
            strokeLinejoin="round"
          />
          <Polygon
            points="32,12 32,42 12,51"
            fill={spec.highlightHex}
            opacity={0.48}
          />
          <Polygon
            points="32,12 52,51 32,42"
            fill={spec.deepHex}
            opacity={0.22}
          />
          <Polygon points="32,17 37,29 27,29" fill="#FFFFFF" opacity={0.56} />
        </>
      ) : null}

      {shape === 'star' ? (
        <>
          <Polygon
            points="32,6 39.4,21.4 56.4,23.6 43.9,35.4 47.1,52.3 32,44.1 16.9,52.3 20.1,35.4 7.6,23.6 24.6,21.4"
            fill={spec.hex}
            stroke={spec.deepHex}
            strokeWidth={2.8}
            strokeLinejoin="round"
          />
          <Polygon
            points="32,15 36.2,24.2 46.2,25.5 38.9,32.4 40.7,42.3 32,37.4 23.3,42.3 25.1,32.4 17.8,25.5 27.8,24.2"
            fill={spec.highlightHex}
            opacity={0.54}
          />
          <Circle cx={32} cy={30} r={4} fill="#FFFFFF" opacity={0.75} />
        </>
      ) : null}
    </Svg>
  );
}

/** Balanced relic arrangement inside the sculpted prism tablet for counts 1–4. */
function PrismRelicCluster({
  shape,
  color,
  count,
  compact = false,
}: {
  shape: PrismShapeId;
  color: PrismColorId;
  count: PrismCount;
  compact?: boolean;
}) {
  const scale = compact ? 0.72 : 1;

  if (count === 1) {
    return (
      <View style={styles.clusterCenter}>
        <PrismRelicGlyph shape={shape} color={color} size={Math.round(96 * scale)} />
      </View>
    );
  }

  if (count === 2) {
    const size = Math.round(70 * scale);
    return (
      <View style={styles.clusterRow}>
        <PrismRelicGlyph shape={shape} color={color} size={size} />
        <PrismRelicGlyph shape={shape} color={color} size={size} />
      </View>
    );
  }

  if (count === 3) {
    const size = Math.round(58 * scale);
    return (
      <View style={styles.clusterPyramid}>
        <PrismRelicGlyph shape={shape} color={color} size={size} />
        <View style={styles.clusterRowTight}>
          <PrismRelicGlyph shape={shape} color={color} size={size} />
          <PrismRelicGlyph shape={shape} color={color} size={size} />
        </View>
      </View>
    );
  }

  const size = Math.round(54 * scale);
  return (
    <View style={styles.clusterPyramid}>
      <View style={styles.clusterRowTight}>
        <PrismRelicGlyph shape={shape} color={color} size={size} />
        <PrismRelicGlyph shape={shape} color={color} size={size} />
      </View>
      <View style={styles.clusterRowTight}>
        <PrismRelicGlyph shape={shape} color={color} size={size} />
        <PrismRelicGlyph shape={shape} color={color} size={size} />
      </View>
    </View>
  );
}

/** Crisp visual cue icons inside each sanctuary button matching the active rule. */
function BinPreviewIcons({
  rule,
  side,
  inkColor,
}: {
  rule: PrismRule;
  side: SanctuarySide;
  inkColor: string;
}) {
  if (rule === 'color') {
    const swatches = side === 'left' ? ['#E65E47', '#E09A24'] : ['#149EB0', '#865CE6'];
    return (
      <View style={styles.binIconRow}>
        {side === 'left' ? (
          <Sun size={15} color={inkColor} strokeWidth={2.4} />
        ) : (
          <Snowflake size={15} color={inkColor} strokeWidth={2.4} />
        )}
        {swatches.map((hex) => (
          <View
            key={hex}
            style={[
              styles.colorDot,
              {
                backgroundColor: hex,
                borderColor: 'rgba(255,255,255,0.68)',
              },
            ]}
          />
        ))}
      </View>
    );
  }

  if (rule === 'shape') {
    return (
      <View style={styles.binIconRow}>
        {side === 'left' ? (
          <>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Circle cx={12} cy={12} r={9} fill={inkColor} />
            </Svg>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Polygon
                points="12,2.5 14.9,8.4 21.4,9.3 16.7,13.9 17.8,20.3 12,17.2 6.2,20.3 7.3,13.9 2.6,9.3 9.1,8.4"
                fill={inkColor}
              />
            </Svg>
          </>
        ) : (
          <>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Polygon points="12,2 22,12 12,22 2,12" fill={inkColor} />
            </Svg>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Polygon points="12,3 22,20 2,20" fill={inkColor} />
            </Svg>
          </>
        )}
      </View>
    );
  }

  // Count rule: 1–2 gems vs 3–4 gems
  const pipCount = side === 'left' ? 2 : 4;
  return (
    <View style={styles.binIconRow}>
      {Array.from({ length: pipCount }, (_, idx) => (
        <View
          key={idx}
          style={[
            styles.countPip,
            {
              backgroundColor: idx === pipCount - 1 && side === 'left' ? 'transparent' : inkColor,
              borderColor: inkColor,
            },
          ]}
        />
      ))}
    </View>
  );
}

/** Tactile 3D sanctuary bin button with physical 4px bottom lip and instant press feel. */
function SanctuaryBinButton({
  side,
  rule,
  onPress,
  disabled,
  flashTone,
  testID: buttonTestID,
}: {
  side: SanctuarySide;
  rule: PrismRule;
  onPress: () => void;
  disabled: boolean;
  flashTone: 'none' | 'correct' | 'wrong';
  testID: string;
}) {
  const t = useBrioTheme();
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);
  const descriptor = RULE_DESCRIPTORS[rule];
  const title = side === 'left' ? descriptor.leftTitle : descriptor.rightTitle;
  const hint = side === 'left' ? descriptor.leftHint : descriptor.rightHint;

  const baseAccent =
    rule === 'color'
      ? side === 'left'
        ? '#E65E47'
        : '#149EB0'
      : rule === 'shape'
        ? side === 'left'
          ? '#865CE6'
          : '#E09A24'
        : side === 'left'
          ? '#149EB0'
          : '#865CE6';

  const resolvedFill =
    flashTone === 'correct'
      ? t.mint
      : flashTone === 'wrong'
        ? t.coral
        : t.dark
          ? hexAlpha(baseAccent, 0.24)
          : t.cardGlassStrong;

  const resolvedBorder =
    flashTone === 'correct'
      ? t.mint
      : flashTone === 'wrong'
        ? t.coral
        : hexAlpha(baseAccent, t.dark ? 0.65 : 0.45);

  const resolvedLip =
    flashTone === 'correct'
      ? t.mintLip
      : flashTone === 'wrong'
        ? t.coralLip
        : hexAlpha(baseAccent, t.dark ? 0.85 : 0.72);

  const isInverted = flashTone !== 'none';
  const titleInk = isInverted ? '#FFFFFF' : t.ink;
  const hintInk = isInverted ? 'rgba(255,255,255,0.92)' : t.inkSecondary;
  const iconInk = isInverted ? '#FFFFFF' : baseAccent;

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`${side === 'left' ? 'Left' : 'Right'} sanctuary: ${title} (${hint})`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 28,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
        onPress();
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress();
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={[styles.binPressable, { opacity: disabled && flashTone === 'none' ? 0.62 : 1 }]}>
      <Animated.View
        style={[
          styles.binFace,
          {
            backgroundColor: resolvedFill,
            borderColor: resolvedBorder,
            borderBottomColor: resolvedLip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View style={styles.binTopRow}>
          {side === 'left' ? (
            <ArrowLeft size={15} color={iconInk} strokeWidth={2.6} />
          ) : null}
          <Text
            style={[
              styles.binSideTag,
              {
                color: iconInk,
                fontFamily: BrioFonts.display,
              },
            ]}>
            {side === 'left' ? 'LEFT' : 'RIGHT'}
          </Text>
          {side === 'right' ? (
            <ArrowRight size={15} color={iconInk} strokeWidth={2.6} />
          ) : null}
        </View>

        <BinPreviewIcons rule={rule} side={side} inkColor={iconInk} />

        <Text
          numberOfLines={1}
          style={[
            styles.binTitle,
            { color: titleInk, fontFamily: BrioFonts.display },
          ]}>
          {title}
        </Text>
        <Text
          numberOfLines={1}
          style={[
            styles.binHint,
            { color: hintInk, fontFamily: BrioFonts.sans },
          ]}>
          {hint}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** 1-step interactive TutorialFrame teaching Prism Sort's tactile rule mechanic. */
function PrismSortTutorial({
  onComplete,
  onSkip,
}: {
  onComplete: () => void;
  onSkip: () => void;
}) {
  const t = useBrioTheme();
  const [attempt, setAttempt] = useState<SanctuarySide | null>(null);
  const descriptor = RULE_DESCRIPTORS[TUTORIAL_SAMPLE_CARD.rule];

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (attempt === null) return null;
    if (attempt === TUTORIAL_SAMPLE_CARD.expectedSide) {
      return {
        status: 'correct',
        message:
          'Spot on! Coral is Warm, so it belongs Left. Watch the top banner — the Aurora Rule flips mid-run!',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Coral is a Warm jewel — tap Left (Warm) to place it in the Warm sanctuary.',
    };
  }, [attempt, onComplete]);

  const handlePick = useCallback((side: SanctuarySide) => {
    setAttempt(side);
    liveAudioHaptics.feedback(
      side === TUTORIAL_SAMPLE_CARD.expectedSide ? 'correct' : 'wrong',
    );
  }, []);

  return (
    <TutorialFrame gameId={GAME_ID} feedback={feedback} onSkip={onSkip}>
      <View style={styles.tutorialWrap}>
        <View
          style={[
            styles.tutorialRulePill,
            {
              backgroundColor: hexAlpha(descriptor.accentHex, t.dark ? 0.24 : 0.14),
              borderColor: hexAlpha(descriptor.accentHex, 0.45),
            },
          ]}>
          <Sparkles size={14} color={descriptor.accentHex} strokeWidth={2.4} />
          <Text
            style={[
              styles.tutorialRuleText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {descriptor.bannerTitle}
          </Text>
        </View>

        <View
          style={[
            styles.tutorialCard,
            {
              backgroundColor: t.cardGlassStrong,
              borderColor: hexAlpha(PRISM_COLOR_SPECS[TUTORIAL_SAMPLE_CARD.color].hex, 0.55),
              borderBottomColor: t.cardLip,
            },
          ]}>
          <PrismRelicCluster
            shape={TUTORIAL_SAMPLE_CARD.shape}
            color={TUTORIAL_SAMPLE_CARD.color}
            count={TUTORIAL_SAMPLE_CARD.count}
            compact
          />
          <Text
            style={[
              styles.tutorialCaption,
              { color: t.inkSecondary, fontFamily: BrioFonts.sans },
            ]}>
            Tap the matching sanctuary below
          </Text>
        </View>

        <View style={styles.binRow}>
          <SanctuaryBinButton
            side="left"
            rule={TUTORIAL_SAMPLE_CARD.rule}
            onPress={() => handlePick('left')}
            disabled={attempt === TUTORIAL_SAMPLE_CARD.expectedSide}
            flashTone={attempt === 'left' ? 'correct' : 'none'}
            testID={testId(GAME_ID, 'tutorial-bin-left')}
          />
          <SanctuaryBinButton
            side="right"
            rule={TUTORIAL_SAMPLE_CARD.rule}
            onPress={() => handlePick('right')}
            disabled={attempt === TUTORIAL_SAMPLE_CARD.expectedSide}
            flashTone={attempt === 'right' ? 'wrong' : 'none'}
            testID={testId(GAME_ID, 'tutorial-bin-right')}
          />
        </View>
      </View>
    </TutorialFrame>
  );
}

export default function PrismSortScreen(props: PrismSortScreenProps = {}) {
  const {
    tutorialStore,
    skipIntro = false,
    initialDifficulty,
    sessionSeed,
    clock = systemClock,
  } = props;

  const t = useBrioTheme();
  const { height: windowHeight } = useWindowDimensions();
  const compactViewport = windowHeight <= 680;
  const prefersReducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    prismSortReducer,
    initialDifficulty ?? 'normal',
    createInitialPrismSortState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  // Reaction-time clock refs (pause-frozen so paused time never penalizes speed).
  const cardShownAtRef = useRef<number>(clock.now());
  const pauseStartedAtRef = useRef<number | null>(null);

  // Animations (always `useNativeDriver: Platform.OS !== 'web'`).
  const [cardEnterAnim] = useState(() => new Animated.Value(1));
  const [cardShiftX] = useState(() => new Animated.Value(0));
  const [ruleFlashAnim] = useState(() => new Animated.Value(0));
  const [streakPopAnim] = useState(() => new Animated.Value(1));

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => stateRef.current.phase === 'playing' && !stateRef.current.paused,
    onPause: () => {
      pauseStartedAtRef.current = clock.now();
      dispatch({ type: 'pause' });
    },
  });

  const startNewSession = useCallback(
    (difficultyOverride?: DifficultyLevel) => {
      const targetDifficulty = difficultyOverride ?? stateRef.current.difficulty;
      const seed = resolveSessionSeed(sessionSeed);
      session.beginIfIdle((identity) => {
        cardShownAtRef.current = clock.now();
        pauseStartedAtRef.current = null;
        dispatch({
          type: 'start-session',
          sessionId: identity.sessionId,
          seed,
          startedAtMs: identity.startedAtMs,
          difficulty: targetDifficulty,
        });
      });
    },
    [clock, session, sessionSeed],
  );

  // Open first-play tutorial automatically on mount.
  const checkedFirstPlayRef = useRef(false);
  useEffect(() => {
    if (checkedFirstPlayRef.current) return;
    checkedFirstPlayRef.current = true;
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Honor direct `skipIntro` prop once per mount (deferred behind tutorial open).
  const appliedSkipIntroPropRef = useRef(false);
  useEffect(() => {
    if (
      !skipIntro ||
      appliedSkipIntroPropRef.current ||
      state.phase !== 'intro' ||
      state.tutorialOpen
    ) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || appliedSkipIntroPropRef.current) return;
      if (stateRef.current.phase !== 'intro' || stateRef.current.tutorialOpen) return;
      appliedSkipIntroPropRef.current = true;
      startNewSession(initialDifficulty ?? stateRef.current.difficulty);
    });
    return () => {
      cancelled = true;
    };
  }, [initialDifficulty, skipIntro, startNewSession, state.phase, state.tutorialOpen]);

  const activeCard: PrismCard | null =
    state.phase === 'playing' ? (state.deck[state.currentIndex] ?? null) : null;
  const nextCard: PrismCard | null =
    state.phase === 'playing' ? (state.deck[state.currentIndex + 1] ?? null) : null;

  // Reset reaction-time origin and play card entrance animation on each new card.
  useEffect(() => {
    if (state.phase !== 'playing' || !activeCard) return;
    cardShownAtRef.current = clock.now();
    cardShiftX.setValue(0);

    if (prefersReducedMotion) {
      cardEnterAnim.setValue(1);
    } else {
      cardEnterAnim.setValue(0);
      Animated.spring(cardEnterAnim, {
        toValue: 1,
        stiffness: 420,
        damping: 26,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }

    if (activeCard.ruleJustFlipped) {
      if (prefersReducedMotion) {
        ruleFlashAnim.setValue(1);
      } else {
        ruleFlashAnim.setValue(0);
        Animated.sequence([
          Animated.timing(ruleFlashAnim, {
            toValue: 1,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(ruleFlashAnim, {
            toValue: 0,
            duration: 460,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]).start();
      }
    } else {
      ruleFlashAnim.setValue(0);
    }
  }, [
    activeCard,
    cardEnterAnim,
    cardShiftX,
    clock,
    prefersReducedMotion,
    ruleFlashAnim,
    state.currentIndex,
    state.phase,
  ]);

  // Pulse combo badge whenever streak reaches >= 3 while the playing stage is mounted.
  useEffect(() => {
    if (state.phase !== 'playing' || state.stats.streak < 3 || prefersReducedMotion) {
      streakPopAnim.setValue(1);
      return;
    }
    streakPopAnim.setValue(1.22);
    const anim = Animated.spring(streakPopAnim, {
      toValue: 1,
      stiffness: 460,
      damping: 18,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [prefersReducedMotion, state.phase, state.stats.streak, streakPopAnim]);

  // Per-card pause-safe timeout guardrail so stalling indefinitely cannot farm accuracy.
  const activeCardTimeoutMs =
    state.difficulty === 'adaptive'
      ? getPrismAdaptiveLevel(state.adaptiveLevel).cardTimeoutMs
      : getDifficultyConfig(state.difficulty).cardTimeoutMs;

  const handleCardTimeout = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'playing' || current.paused || current.feedback !== null) {
      return;
    }
    liveAudioHaptics.feedback('wrong');
    dispatch({ type: 'card-timeout' });
  }, []);

  useGameDeadlineTimeout(
    state.phase === 'playing' && !state.paused && !state.tutorialOpen && state.feedback === null && activeCard !== null,
    handleCardTimeout,
    activeCardTimeoutMs,
    clock,
    `${state.sessionId ?? 'idle'}:${state.currentIndex}`,
    `${state.sessionId ?? 'idle'}:${state.currentIndex}:card`,
  );

  // Auto-advance after crisp feedback flash (automatically frozen while paused).
  useEffect(() => {
    if (
      state.phase !== 'playing' ||
      state.paused ||
      state.tutorialOpen ||
      state.feedback === null
    ) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        dispatch({ type: 'advance' });
      }
    }, FEEDBACK_ADVANCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state.feedback, state.paused, state.phase, state.tutorialOpen]);

  // Session completion & atomic persistence via `persistStudioGameSession`.
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      !session.claimFinalize() ||
      state.sessionId === null ||
      state.startedAtMs === null
    ) {
      return;
    }

    session.completeIfActive();
    const sessionId = state.sessionId;
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const config = getDifficultyConfig(state.difficulty);
    const activeAdaptiveCfg = getPrismAdaptiveLevel(state.adaptiveLevel);
    const totalCards = Math.max(1, state.totalCards || state.deck.length || config.totalCards);
    const effectiveSpeedTargetMs =
      state.difficulty === 'adaptive' ? activeAdaptiveCfg.speedTargetMs : config.speedTargetMs;
    const summary = computeSessionSummary(state.stats, totalCards, effectiveSpeedTargetMs);
    const resolvedChallengeRating =
      state.difficulty === 'adaptive'
        ? computePrismAdaptiveChallengeRating(state.adaptiveLevel, state.adaptiveLevelHistory)
        : challengeRatingForDifficulty(state.difficulty);

    dispatch({ type: 'persist-start' });

    void persistStudioGameSession({
      sessionId,
      gameId: GAME_ID,
      gameVersion: GAME_VERSION,
      generatorVersion: GENERATOR_VERSION,
      scoringVersion: SCORING_VERSION,
      difficulty: state.difficulty,
      challengeRating: resolvedChallengeRating,
      difficultyParams:
        state.difficulty === 'adaptive'
          ? {
              totalCards,
              ruleCount: activeAdaptiveCfg.rules.length,
              switchMin: activeAdaptiveCfg.switchMin,
              switchMax: activeAdaptiveCfg.switchMax,
              speedTargetMs: activeAdaptiveCfg.speedTargetMs,
              cardTimeoutMs: activeAdaptiveCfg.cardTimeoutMs,
              adaptiveLevel: activeAdaptiveCfg.level,
            }
          : {
              totalCards,
              ruleCount: config.rules.length,
              switchMin: config.switchMin,
              switchMax: config.switchMax,
              speedTargetMs: config.speedTargetMs,
              cardTimeoutMs: config.cardTimeoutMs,
            },
      seed: state.seed,
      normalizedResult: summary.normalizedResult,
      rawMetrics: {
        score: summary.score,
        correct: summary.correct,
        wrong: summary.wrong,
        timeouts: state.stats.timeouts,
        totalCards: summary.totalCards,
        accuracy: summary.accuracy,
        switchAccuracy: summary.switchAccuracy,
        switchCostMs: summary.switchCostMs,
        switchAttempts: summary.switchAttempts,
        switchCorrect: summary.switchCorrect,
        bestStreak: summary.bestStreak,
        avgReactionMs: summary.avgReactionMs,
        speedScore: summary.speedScore,
        forced: state.forced,
      },
      startedAtMs,
      completedAtMs,
      activeDurationMs,
      pausedDurationMs,
    }, props.persistSession).then((outcome) => {
      if (!session.isCurrentSession(sessionId)) return;
      if (outcome.ok) {
        dispatch({ type: 'persist-success', xp: outcome.xp, coins: outcome.coins });
      } else {
        dispatch({
          type: 'persist-fail',
          error: outcome.error ?? 'Failed to save session',
        });
      }
    });
  }, [
    session,
    state.adaptiveLevel,
    state.adaptiveLevelHistory,
    state.deck.length,
    state.difficulty,
    state.forced,
    state.phase,
    state.seed,
    state.sessionId,
    state.startedAtMs,
    state.stats,
    state.totalCards,
    props.persistSession,
  ]);

  const handleSort = useCallback(
    (side: SanctuarySide) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused || current.feedback !== null) {
        return;
      }
      const card = current.deck[current.currentIndex];
      if (!card) return;

      const reactionMs = Math.max(80, clock.now() - cardShownAtRef.current);
      const isCorrect = side === card.expectedSide;

      liveAudioHaptics.feedback(isCorrect ? 'correct' : 'wrong');

      if (!prefersReducedMotion) {
        if (isCorrect) {
          Animated.timing(cardShiftX, {
            toValue: side === 'left' ? -30 : 30,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }).start();
        } else {
          Animated.sequence([
            Animated.timing(cardShiftX, {
              toValue: -10,
              duration: 50,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(cardShiftX, {
              toValue: 10,
              duration: 60,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(cardShiftX, {
              toValue: 0,
              duration: 60,
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]).start();
        }
      }

      dispatch({ type: 'answer', side, reactionMs });
    },
    [cardShiftX, clock, prefersReducedMotion],
  );

  const handleSelectDifficulty = useCallback((level: DifficultyLevel) => {
    dispatch({ type: 'select-difficulty', difficulty: level });
  }, []);

  const handleStart = useCallback(() => {
    startNewSession();
  }, [startNewSession]);

  const handleHelp = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial]);

  const handleTutorialComplete = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
    if (stateRef.current.phase === 'intro') {
      startNewSession();
    }
  }, [startNewSession, tutorial]);

  const handleTutorialSkip = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (!session.resumeIfPaused()) return;
    if (pauseStartedAtRef.current !== null) {
      const pausedDelta = Math.max(0, clock.now() - pauseStartedAtRef.current);
      cardShownAtRef.current += pausedDelta;
      pauseStartedAtRef.current = null;
    }
    dispatch({ type: 'resume' });
  }, [clock, session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    dispatch({ type: 'quit' });
    goBack();
  }, [goBack, session]);

  const handleRestart = useCallback(() => {
    session.abandonIfActive();
    startNewSession(stateRef.current.difficulty);
  }, [session, startNewSession]);

  const handleForceWin = useCallback(() => {
    assertDevOnly();
    if (stateRef.current.phase === 'intro') {
      startNewSession();
    }
    dispatch({ type: 'force-finish', outcome: 'win' });
  }, [startNewSession]);

  const handleForceLose = useCallback(() => {
    assertDevOnly();
    if (stateRef.current.phase === 'intro') {
      startNewSession();
    }
    dispatch({ type: 'force-finish', outcome: 'lose' });
  }, [startNewSession]);

  const hostView: GameHostView =
    state.phase === 'playing' ? 'session' : state.phase === 'results' ? 'results' : 'intro';

  const config = getDifficultyConfig(state.difficulty);
  const effectiveSpeedTargetMs =
    state.difficulty === 'adaptive'
      ? getPrismAdaptiveLevel(state.adaptiveLevel).speedTargetMs
      : config.speedTargetMs;
  const totalCards = Math.max(1, state.totalCards || state.deck.length || config.totalCards);
  const summary = useMemo(
    () => computeSessionSummary(state.stats, totalCards, effectiveSpeedTargetMs),
    [effectiveSpeedTargetMs, state.stats, totalCards],
  );

  const activeRuleDescriptor = activeCard ? RULE_DESCRIPTORS[activeCard.rule] : RULE_DESCRIPTORS.color;
  const cardColorSpec = activeCard ? PRISM_COLOR_SPECS[activeCard.color] : PRISM_COLOR_SPECS.coral;

  const cardEnterScale = cardEnterAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.9, 1],
  });
  const cardEnterY = cardEnterAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [14, 0],
  });
  const bannerScale = ruleFlashAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.035],
  });

  const feedbackFlashBorder =
    state.feedback === null
      ? hexAlpha(cardColorSpec.hex, t.dark ? 0.56 : 0.44)
      : state.feedback.correct
        ? t.mint
        : t.coral;

  const qaPanel = isDevBuild() ? (
    <QaPanelShell
      gameId={GAME_ID}
      onForceWin={handleForceWin}
      onForceLose={handleForceLose}
    />
  ) : undefined;

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameJson.description}
      view={hostView}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={handleSelectDifficulty}
      onStart={handleStart}
      onHelp={handleHelp}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      header={
        <Text
          testID={testId(GAME_ID, 'card-counter')}
          style={[styles.headerCounter, { color: t.ink, fontFamily: BrioFonts.display }]}>
          Relic {Math.min(state.currentIndex + 1, totalCards)} / {totalCards}
        </Text>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.stats.totalAnswered, total: totalCards }}
      rewardHint="up to 45 XP"
      interceptBack={state.phase === 'playing'}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <PrismSortTutorial
          onComplete={handleTutorialComplete}
          onSkip={handleTutorialSkip}
        />
      }
      qaPanel={qaPanel}>
      {state.phase === 'playing' && activeCard ? (
        <View style={styles.board} testID={testId(GAME_ID, 'board')}>
          {/* Top Telemetry Strip: Progress + Streak Multiplier + Last Reaction */}
          <View style={styles.telemetryRow}>
            <View style={styles.progressCol}>
              <ShinyProgressBar
                progress={state.stats.totalAnswered / totalCards}
                color={activeRuleDescriptor.accentHex}
                height={7}
              />
            </View>

            <View style={styles.telemetryBadges}>
              {state.stats.lastReactionMs !== null ? (
                <View
                  testID={testId(GAME_ID, 'last-rt')}
                  style={[
                    styles.metaPill,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}>
                  <Timer size={12} color={t.inkSecondary} strokeWidth={2.3} />
                  <Text
                    style={[
                      styles.metaPillText,
                      { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                    ]}>
                    {state.stats.lastReactionMs}ms
                  </Text>
                </View>
              ) : null}

              <Animated.View
                testID={testId(GAME_ID, 'streak-badge')}
                style={[
                  styles.streakPill,
                  {
                    backgroundColor:
                      state.stats.multiplier >= 4
                        ? t.violet
                        : state.stats.multiplier === 3
                          ? t.amber
                          : state.stats.multiplier === 2
                            ? t.mint
                            : t.surfaceAlt,
                    borderColor:
                      state.stats.multiplier >= 2
                        ? 'rgba(255,255,255,0.28)'
                        : t.border,
                    transform: [{ scale: streakPopAnim }],
                  },
                ]}>
                <Flame
                  size={13}
                  color={state.stats.multiplier >= 2 ? '#FFFFFF' : t.inkMuted}
                  strokeWidth={2.5}
                />
                <Text
                  style={[
                    styles.streakPillText,
                    {
                      color: state.stats.multiplier >= 2 ? '#FFFFFF' : t.inkSecondary,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  ×{state.stats.multiplier}
                </Text>
              </Animated.View>
            </View>
          </View>

          {/* Active Aurora Rule Banner */}
          <Animated.View
            testID={testId(GAME_ID, 'rule-banner')}
            accessibilityLiveRegion="polite"
            style={[
              styles.ruleBanner,
              {
                backgroundColor: activeCard.ruleJustFlipped
                  ? hexAlpha(activeRuleDescriptor.accentHex, t.dark ? 0.3 : 0.16)
                  : t.cardGlassStrong,
                borderColor: activeCard.ruleJustFlipped
                  ? activeRuleDescriptor.accentHex
                  : hexAlpha(activeRuleDescriptor.accentHex, t.dark ? 0.52 : 0.36),
                borderBottomColor: hexAlpha(
                  activeRuleDescriptor.accentHex,
                  t.dark ? 0.72 : 0.56,
                ),
                transform: [{ scale: bannerScale }],
              },
            ]}>
            <View style={styles.ruleHeaderRow}>
              <View style={styles.ruleTitleGroup}>
                <View
                  style={[
                    styles.ruleIconBadge,
                    { backgroundColor: activeRuleDescriptor.accentHex },
                  ]}>
                  {activeCard.ruleJustFlipped ? (
                    <Zap size={15} color="#FFFFFF" strokeWidth={2.6} />
                  ) : (
                    <Sparkles size={15} color="#FFFFFF" strokeWidth={2.4} />
                  )}
                </View>
                <Text
                  testID={testId(GAME_ID, 'rule-title')}
                  style={[
                    styles.ruleTitle,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {activeRuleDescriptor.bannerTitle}
                </Text>
              </View>

              {activeCard.ruleJustFlipped ? (
                <View
                  testID={testId(GAME_ID, 'rule-flip-badge')}
                  style={[
                    styles.flipPill,
                    { backgroundColor: activeRuleDescriptor.accentHex },
                  ]}>
                  <Text
                    style={[
                      styles.flipPillText,
                      { fontFamily: BrioFonts.display },
                    ]}>
                    RULE FLIP!
                  </Text>
                </View>
              ) : null}
            </View>
          </Animated.View>

          {/* Center Sculpted Prism Tablet Stage */}
          <View style={styles.stageContainer}>
            {/* Next-card depth silhouette behind the active tablet */}
            {nextCard ? (
              <View
                style={[
                  styles.nextCardStack,
                  {
                    backgroundColor: t.cardGlass,
                    borderColor: t.border,
                    pointerEvents: 'none',
                  },
                ]}
              />
            ) : null}

            <Animated.View
              testID={testId(GAME_ID, 'prism-card')}
              accessible
              accessibilityLabel={`Prism relic: ${activeCard.count} ${cardColorSpec.label} ${activeCard.shape}${activeCard.count > 1 ? 's' : ''}`}
              style={[
                styles.prismTablet,
                {
                  backgroundColor: t.cardGlassStrong,
                  borderColor: feedbackFlashBorder,
                  borderBottomColor:
                    state.feedback === null
                      ? hexAlpha(cardColorSpec.deepHex, t.dark ? 0.86 : 0.6)
                      : state.feedback.correct
                        ? t.mintLip
                        : t.coralLip,
                  opacity: cardEnterAnim,
                  transform: [
                    { translateX: cardShiftX },
                    { translateY: cardEnterY },
                    { scale: cardEnterScale },
                  ],
                },
              ]}>
              {/* Subtle top specular crystal sheen */}
              <View
                style={[
                  styles.tabletSheen,
                  {
                    backgroundColor: t.rimHighlight,
                    pointerEvents: 'none',
                  },
                ]}
              />

              {/* Soft jewel ambient halo behind relics */}
              <View
                style={[
                  styles.jewelHalo,
                  {
                    backgroundColor: hexAlpha(cardColorSpec.hex, t.dark ? 0.16 : 0.11),
                    pointerEvents: 'none',
                  },
                ]}
              />

              <PrismRelicCluster
                shape={activeCard.shape}
                color={activeCard.color}
                count={activeCard.count}
                compact={compactViewport}
              />

              {/* Subtle non-color Warm/Cool temperature cue for CVD clarity on Color rules */}
              {activeCard.rule === 'color' ? (
                <View
                  testID={testId(GAME_ID, 'cvd-temp-cue')}
                  style={[
                    styles.cvdTempCorner,
                    {
                      backgroundColor: hexAlpha(cardColorSpec.hex, t.dark ? 0.24 : 0.14),
                      borderColor: hexAlpha(cardColorSpec.hex, 0.42),
                      pointerEvents: 'none',
                    },
                  ]}>
                  {cardColorSpec.group === 'warm' ? (
                    <Sun size={13} color={cardColorSpec.hex} strokeWidth={2.5} />
                  ) : (
                    <Snowflake size={13} color={cardColorSpec.hex} strokeWidth={2.5} />
                  )}
                </View>
              ) : null}

              {/* Instant Emerald / Coral Feedback Overlay */}
              {state.feedback !== null ? (
                <View
                  testID={testId(GAME_ID, 'sort-feedback')}
                  style={[
                    styles.feedbackOverlay,
                    {
                      backgroundColor: hexAlpha(
                        state.feedback.correct ? t.mint : t.coral,
                        t.dark ? 0.24 : 0.18,
                      ),
                      pointerEvents: 'none',
                    },
                  ]}>
                  <View
                    style={[
                      styles.feedbackChip,
                      {
                        backgroundColor: state.feedback.correct ? t.mint : t.coral,
                      },
                    ]}>
                    {state.feedback.correct ? (
                      <Check size={16} color="#FFFFFF" strokeWidth={3} />
                    ) : (
                      <X size={16} color="#FFFFFF" strokeWidth={3} />
                    )}
                    <Text
                      style={[
                        styles.feedbackChipText,
                        { fontFamily: BrioFonts.display },
                      ]}>
                      {state.feedback.correct
                        ? `+${state.feedback.pointsEarned}`
                        : state.feedback.timedOut
                          ? "Time's up"
                          : 'Wrong bin'}
                    </Text>
                  </View>
                </View>
              ) : null}
            </Animated.View>
          </View>

          {/* Bottom Tactile 3D Left / Right Sanctuary Buttons */}
          <View style={styles.binRow}>
            <SanctuaryBinButton
              side="left"
              rule={activeCard.rule}
              onPress={() => handleSort('left')}
              disabled={state.paused || state.feedback !== null}
              flashTone={
                state.feedback !== null && state.feedback.chosenSide === 'left'
                  ? state.feedback.correct
                    ? 'correct'
                    : 'wrong'
                  : 'none'
              }
              testID={testId(GAME_ID, 'bin-left')}
            />
            <SanctuaryBinButton
              side="right"
              rule={activeCard.rule}
              onPress={() => handleSort('right')}
              disabled={state.paused || state.feedback !== null}
              flashTone={
                state.feedback !== null && state.feedback.chosenSide === 'right'
                  ? state.feedback.correct
                    ? 'correct'
                    : 'wrong'
                  : 'none'
              }
              testID={testId(GAME_ID, 'bin-right')}
            />
          </View>
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={summary.normalizedResult}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          reward={
            state.persistState === 'succeeded'
              ? { xp: state.rewardXp, coins: state.rewardCoins }
              : undefined
          }
          onRestart={handleRestart}
          onQuit={handleQuit}>
          <StatRow
            label="Score"
            value={String(summary.score)}
            testID={testId(GAME_ID, 'result-score')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}% (${summary.correct}/${summary.totalCards})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Rule-flip accuracy"
            value={`${Math.round(summary.switchAccuracy * 100)}%`}
            testID={testId(GAME_ID, 'result-switch-accuracy')}
          />
          <StatRow
            label="Switch cost"
            value={
              summary.switchCostMs !== null
                ? `${summary.switchCostMs > 0 ? '+' : ''}${summary.switchCostMs} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'result-switch-cost')}
          />
          <StatRow
            label="Best streak"
            value={String(summary.bestStreak)}
            testID={testId(GAME_ID, 'result-best-streak')}
          />
          <StatRow
            label="Avg reaction"
            value={summary.avgReactionMs > 0 ? `${summary.avgReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-avg-rt')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  headerCounter: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  board: {
    flex: 1,
    gap: 10,
    paddingBottom: 2,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  progressCol: {
    flex: 1,
  },
  telemetryBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  metaPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakPillText: {
    fontSize: 13,
    fontWeight: '800',
  },
  ruleBanner: {
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  ruleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ruleTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
  },
  ruleIconBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  flipPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  flipPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  stageContainer: {
    flex: 1,
    minHeight: 172,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    paddingVertical: 4,
  },
  nextCardStack: {
    position: 'absolute',
    width: '78%',
    maxWidth: 274,
    height: 148,
    borderRadius: 22,
    borderWidth: 1,
    transform: [{ translateY: 12 }, { scale: 0.94 }],
    opacity: 0.45,
  },
  prismTablet: {
    width: '88%',
    maxWidth: 310,
    minHeight: 160,
    borderRadius: 24,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    padding: 14,
  },
  tabletSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 10,
    opacity: 0.45,
  },
  jewelHalo: {
    position: 'absolute',
    width: 176,
    height: 176,
    borderRadius: 88,
  },
  cvdTempCorner: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clusterCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  clusterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  clusterRowTight: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  clusterPyramid: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  feedbackOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
  },
  feedbackChipText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  binRow: {
    flexDirection: 'row',
    gap: 12,
  },
  binPressable: {
    minHeight: 48,
    flex: 1,
  },
  binFace: {
    minHeight: 92,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  binTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  binSideTag: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  binIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 24,
  },
  colorDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  countPip: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
  },
  binTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  binHint: {
    fontSize: 12,
    fontWeight: '600',
  },
  tutorialWrap: {
    gap: 14,
    alignItems: 'stretch',
  },
  tutorialRulePill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  tutorialRuleText: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  tutorialCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  tutorialCaption: {
    fontSize: 13,
    fontWeight: '600',
  },
});
