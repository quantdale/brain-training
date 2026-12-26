/**
 * Isometric Stacks — 3D Voxel-Tower Spatial Counting game screen.
 *
 * Inspired by Monument Valley's Escher Citadel:
 *  - Sculpted alabaster-and-indigo isometric voxel towers rendered in strict
 *    back-to-front painter's order on a grounded architectural plinth.
 *  - Every elevated cube is solid to the plinth and weakly terraced back-to-front
 *    so the total cube count (including hidden supporting blocks underneath) is
 *    100% deducible with zero optical ambiguity.
 *  - Ergonomic 2x2 tactile 3D count keypad (`minHeight: 58`, `borderBottomWidth: 4`),
 *    pause-frozen countdown timer, streak badge, live adaptive 2-up/1-down staircase,
 *    and interactive 2-step tutorial.
 */
import {
  Box,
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
  SCORING_VERSION,
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  blockCountReducer,
  computeSessionSummary,
  createInitialBlockCountState,
  meanOf,
  projectTowerGeometry,
  type BlockCountRound,
  type HeightMap,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 380;
const MISS_FEEDBACK_MS = 720;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const TUTORIAL_STEP_0_HEIGHTS: HeightMap = [
  [2, 1],
  [1, 0],
];
const TUTORIAL_STEP_0_CHOICES: readonly number[] = [3, 4, 5, 6];

const TUTORIAL_STEP_1_HEIGHTS: HeightMap = [
  [3, 1],
  [2, 1],
];
const TUTORIAL_STEP_1_CHOICES: readonly number[] = [5, 6, 7, 8];

export interface SpatialBlockCountScreenProps extends GameScreenProps {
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

/**
 * Custom SVG Escher Citadel Isometric Voxel-Tower stage.
 * Uses unique `gradientPrefix` so gameplay and tutorial never share SVG gradient ids.
 */
function IsometricTowerStage({
  heights,
  feedbackKind,
  pointsEarned,
  expectedCount,
  gradientPrefix,
  compact = false,
  t,
}: {
  heights: HeightMap;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  expectedCount?: number;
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

  // Monument Valley Escher Citadel atmosphere: alabaster-lavender daylight, royal-indigo starlight.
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

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'tower-stage')}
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
        <Circle cx={160} cy={112} r={96} fill={`url(#${glowGradId})`} />

        {/* Distant stepped Escher citadel silhouettes */}
        <Path
          d="M 0 218 L 28 218 L 28 190 L 42 178 L 56 190 L 56 210 L 92 210 L 92 224 L 228 224 L 228 206 L 258 206 L 258 182 L 274 168 L 290 182 L 290 214 L 320 214 L 320 240 L 0 240 Z"
          fill={citadelSilhouette}
          opacity={t.dark ? 0.45 : 0.28}
        />

        {/* Grounded isometric plinth grid (z = 0) */}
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
      </Svg>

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
                  ? `TIME'S UP · ${expectedCount ?? ''}`
                  : `COUNT: ${expectedCount ?? ''}`}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type ChoiceTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Physical 3D Count Choice Keycap (`minHeight: 58`, `borderBottomWidth: 4`).
 */
function CountChoiceButton({
  value,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  value: number;
  onPress: (count: number) => void;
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
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.mintLip,
        text: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.coralLip,
        text: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        text: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#1C2454' : '#FFFDFB',
      border: t.dark ? 'rgba(176, 190, 255, 0.30)' : '#D6CEF2',
      lip: t.dark ? '#0B102E' : '#B5A9E2',
      text: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Count ${value} cubes`}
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
        onPress(value);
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
        <Text
          style={[
            styles.choiceLabel,
            compact ? styles.choiceLabelCompact : null,
            { color: palette.text, fontFamily: BrioFonts.display },
          ]}>
          {value}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 Tactile Count Choice Grid.
 */
function CountChoiceGrid({
  choices,
  onSelect,
  disabled,
  chosenCount,
  expectedCount,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  choices: readonly number[];
  onSelect: (count: number) => void;
  disabled: boolean;
  chosenCount: number | null;
  expectedCount: number | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (value: number): ChoiceTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return value === chosenCount ? 'correct' : 'idle';
    }
    if (value === chosenCount) return 'wrong';
    if (value === expectedCount) return 'hint';
    return 'idle';
  };

  const topRow = choices.slice(0, 2);
  const bottomRow = choices.slice(2, 4);

  return (
    <View
      style={[styles.choiceGrid, compact ? styles.choiceGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.choiceRow}>
        {topRow.map((value) => (
          <CountChoiceButton
            key={value}
            value={value}
            onPress={onSelect}
            disabled={disabled}
            tone={toneFor(value)}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, String(value))}
            t={t}
          />
        ))}
      </View>
      <View style={styles.choiceRow}>
        {bottomRow.map((value) => (
          <CountChoiceButton
            key={value}
            value={value}
            onPress={onSelect}
            disabled={disabled}
            tone={toneFor(value)}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, String(value))}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 *  - Step 0: 2x2 stack `[[2,1],[1,0]]` = 4 cubes (1 hidden base support block).
 *  - Step 1: 2x2 taller stack `[[3,1],[2,1]]` = 7 cubes (multi-layer hidden supports).
 */
function IsometricStacksTutorial({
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
    count: number;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        heights: TUTORIAL_STEP_0_HEIGHTS,
        choices: TUTORIAL_STEP_0_CHOICES,
        expected: 4,
        prompt: 'Count every cube — including the hidden block supporting the tall pillar.',
      };
    }
    return {
      heights: TUTORIAL_STEP_1_HEIGHTS,
      choices: TUTORIAL_STEP_1_CHOICES,
      expected: 7,
      prompt: 'Add each column’s full height from the ground up — no cubes ever float.',
    };
  }, [step]);

  const handleSelect = useCallback(
    (count: number) => {
      if (attempt?.correct) return;
      const correct = count === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ count, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! The tall back column holds 2 cubes plus 2 front cubes = 4.',
          actionLabel: 'Try Taller Stack',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Look under the top cube: 1 hidden support cube sits beneath it (2 + 1 + 1 = 4).',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Mastered! Back 3 + left 2 + right 1 + front 1 = 7 cubes.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Count each column down to the base: back 3 + left 2 + right 1 + front 1 = 7.',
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

      <IsometricTowerStage
        heights={demo.heights}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        expectedCount={demo.expected}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <CountChoiceGrid
        choices={demo.choices}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenCount={attempt?.count ?? null}
        expectedCount={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SpatialBlockCountScreen(props: SpatialBlockCountScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    blockCountReducer,
    undefined,
    createInitialBlockCountState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof blockCountReducer>[1]) => {
    const current = stateRef.current;
    const next = blockCountReducer(current, action);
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

  const [stackScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: BlockCountRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stackScale.setValue(1);
      return;
    }
    stackScale.setValue(0.94);
    const anim = Animated.spring(stackScale, {
      toValue: 1,
      stiffness: 400,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, stackScale, state.phase, state.roundIndex]);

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

  // Brief pause-safe feedback beat before advancing to the next isometric stack.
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
          rows: state.config.rows,
          cols: state.config.cols,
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
          totalCubesCounted: state.stats.totalCubesCounted,
          hiddenCubesSolved: state.stats.hiddenCubesSolved,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          meanAbsError: finalSummary.meanAbsError,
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

  const handleSelectCount = useCallback(
    (count: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', count, nowMs: clock.now() });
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
      const round = stateRef.current.rounds[stateRef.current.roundIndex];
      const value = round?.choices[idx];
      if (value !== undefined) {
        event.preventDefault();
        handleSelectCount(value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectCount, state.paused, state.phase]);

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
        <IsometricStacksTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Countdown + Mean RT */}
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
              testID={testId(GAME_ID, 'grid-tier')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Box size={14} color={t.domains.spatial.accent} strokeWidth={2.3} />
              <Text
                style={[
                  styles.telemetryValue,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {currentRound.rows}×{currentRound.cols}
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

          {/* Escher Citadel Isometric Voxel-Tower Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stackScale }, { translateX: shakeX }],
            }}>
            <IsometricTowerStage
              heights={currentRound.heights}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              expectedCount={state.lastFeedback?.expectedCount}
              gradientPrefix="play-tower"
              t={t}
            />
          </Animated.View>

          {/* 2x2 Tactile Count Choice Keypad */}
          <CountChoiceGrid
            choices={currentRound.choices}
            onSelect={handleSelectCount}
            disabled={state.phase !== 'playing' || state.paused}
            chosenCount={state.lastFeedback?.chosenCount ?? null}
            expectedCount={state.lastFeedback?.expectedCount ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="choice"
            t={t}
          />

          {/* Compact mean-RT status readout (accessible for telemetry) */}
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
            label="Cubes counted"
            value={String(state.stats.totalCubesCounted)}
            testID={testId(GAME_ID, 'result-cubes')}
          />
          <StatRow
            label="Hidden blocks solved"
            value={String(state.stats.hiddenCubesSolved)}
            testID={testId(GAME_ID, 'result-hidden-cubes')}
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
    gap: 12,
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
    maxHeight: 248,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 176,
    borderRadius: 18,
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
    minHeight: 58,
  },
  choiceFace: {
    flex: 1,
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceFaceCompact: {
    minHeight: 56,
    borderRadius: 14,
  },
  choiceLabel: {
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  choiceLabelCompact: {
    fontSize: 21,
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
