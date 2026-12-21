/**
 * Beacon Drift — Attention Flanker game screen.
 *
 * Inspired by Lost in Migration & Peak Focus Flanker:
 *  - Sculpted Sunburst Canyon sky frame with custom SVG 5-glider formations
 *    (Row, Column, Cross, V-Formation, Diagonal) that shift across the sky.
 *  - Center leader glider wears a warm golden beacon halo (or a ruby diamond
 *    "OPPOSITE DIRECTION!" badge on Hard/Expert inverse trials).
 *  - Ergonomic 3D Directional Compass D-Pad below the sky frame with sculpted
 *    58px+ keycaps, instant emerald/coral feedback, streak flame, live mean RT,
 *    and pause-frozen round countdown.
 */
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Compass,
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
import { persistStudioGameSession } from '@/components/game-host/studio-persist';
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
  SKY_VIEWBOX_HEIGHT,
  SKY_VIEWBOX_WIDTH,
  beaconDriftReducer,
  buildGliderSlots,
  computeSessionSummary,
  createInitialBeaconDriftState,
  directionLabel,
  directionRotationDeg,
  meanOf,
  type Direction,
  type FlankerRound,
  type GliderSlot,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 260;
const MISS_FEEDBACK_MS = 460;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface BeaconDriftScreenProps extends GameScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function DirectionArrowIcon({
  direction,
  size,
  color,
}: {
  direction: Direction;
  size: number;
  color: string;
}) {
  switch (direction) {
    case 'up':
      return <ArrowUp size={size} color={color} strokeWidth={2.9} />;
    case 'down':
      return <ArrowDown size={size} color={color} strokeWidth={2.9} />;
    case 'left':
      return <ArrowLeft size={size} color={color} strokeWidth={2.9} />;
    case 'right':
      return <ArrowRight size={size} color={color} strokeWidth={2.9} />;
  }
}

/**
 * Custom SVG Canyon Sky-Glider + Sunburst Canyon atmospheric backdrop.
 * Uses unique `gradientPrefix` so main stage and tutorial never share SVG ids.
 */
function CanyonSkyStage({
  gliders,
  leaderPos,
  isInverse,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  gliders: readonly GliderSlot[];
  leaderPos: { readonly x: number; readonly y: number };
  isInverse: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const sunGradId = `${gradientPrefix}-sun`;

  // Sunburst Canyon palette: sunlit apricot-terracotta in daylight, twilight rose-indigo at night.
  const skyTop = t.dark ? '#171C44' : '#FCE5C2';
  const skyMid = t.dark ? '#2B2759' : '#F6BA7E';
  const skyLow = t.dark ? '#5D3652' : '#E3834E';
  const mesaBack = t.dark ? '#1E1A3E' : '#C96A3B';
  const mesaFront = t.dark ? '#13112B' : '#A64D29';
  const windStroke = t.dark ? 'rgba(255, 226, 178, 0.16)' : 'rgba(255, 252, 244, 0.42)';

  const flankerLeft = t.dark ? '#8AD0FF' : '#264664';
  const flankerRight = t.dark ? '#4B90C8' : '#183047';
  const flankerStroke = t.dark ? '#D6F0FF' : '#102235';

  const leaderLeft = isInverse ? '#FFF1F3' : '#FFFDF5';
  const leaderRight = isInverse ? '#FDA4AF' : '#FDE092';
  const leaderCore = isInverse ? '#E11D48' : '#D96B16';
  const leaderStroke = isInverse ? '#9F1239' : '#7C3609';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : isInverse
          ? t.coral
          : t.dark
            ? 'rgba(255, 198, 128, 0.34)'
            : '#D99E6A';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : isInverse
          ? t.coralLip
          : t.dark
            ? '#0A0D22'
            : '#B87644';

  const haloGold = t.dark ? '#FFD479' : '#FFF5D6';
  const haloRing = t.dark ? '#F59E0B' : '#B45309';

  // Ruby diamond vertices centered on the leader for Crimson Inverse rounds.
  const diamondSize = 27;
  const diamondPoints = [
    `${leaderPos.x},${leaderPos.y - diamondSize}`,
    `${leaderPos.x + diamondSize},${leaderPos.y}`,
    `${leaderPos.x},${leaderPos.y + diamondSize}`,
    `${leaderPos.x - diamondSize},${leaderPos.y}`,
  ].join(' ');

  const innerDiamond = 22;
  const innerDiamondPoints = [
    `${leaderPos.x},${leaderPos.y - innerDiamond}`,
    `${leaderPos.x + innerDiamond},${leaderPos.y}`,
    `${leaderPos.x},${leaderPos.y + innerDiamond}`,
    `${leaderPos.x - innerDiamond},${leaderPos.y}`,
  ].join(' ');

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-sky' : 'sky-frame')}
      style={[
        styles.skyFrame,
        compact ? styles.skyFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: isInverse || feedbackKind !== null ? 2 : 1.5,
          backgroundColor: skyMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${SKY_VIEWBOX_WIDTH} ${SKY_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={skyTop} />
            <Stop offset="58%" stopColor={skyMid} />
            <Stop offset="100%" stopColor={skyLow} />
          </LinearGradient>
          <LinearGradient id={sunGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={t.dark ? '#FFCC80' : '#FFFDF5'} stopOpacity="0.55" />
            <Stop offset="100%" stopColor={t.dark ? '#F472B6' : '#FFD180'} stopOpacity="0" />
          </LinearGradient>
        </Defs>

        {/* Sunburst Canyon sky gradient */}
        <Rect x={0} y={0} width={SKY_VIEWBOX_WIDTH} height={SKY_VIEWBOX_HEIGHT} fill={`url(#${skyGradId})`} />

        {/* Soft canyon sun glow */}
        <Circle cx={150} cy={144} r={62} fill={`url(#${sunGradId})`} />

        {/* Subtle crimson atmospheric wash during inverse trials */}
        {isInverse ? (
          <Rect
            x={0}
            y={0}
            width={SKY_VIEWBOX_WIDTH}
            height={SKY_VIEWBOX_HEIGHT}
            fill={t.coral}
            opacity={t.dark ? 0.16 : 0.1}
          />
        ) : null}

        {/* Gentle canyon wind-stream filaments */}
        <Line x1={18} y1={34} x2={72} y2={34} stroke={windStroke} strokeWidth={1.5} strokeLinecap="round" />
        <Line x1={226} y1={42} x2={278} y2={42} stroke={windStroke} strokeWidth={1.5} strokeLinecap="round" />
        <Line x1={32} y1={146} x2={92} y2={146} stroke={windStroke} strokeWidth={1.2} strokeLinecap="round" />
        <Line x1={212} y1={138} x2={268} y2={138} stroke={windStroke} strokeWidth={1.2} strokeLinecap="round" />

        {/* Distant sandstone canyon mesas */}
        <Path
          d="M 0 174 L 24 174 L 36 154 L 78 154 L 90 170 L 136 170 L 148 158 L 194 158 L 208 172 L 246 172 L 258 150 L 300 150 L 300 196 L 0 196 Z"
          fill={mesaBack}
          opacity={t.dark ? 0.42 : 0.24}
        />
        <Path
          d="M 0 184 L 44 184 L 58 168 L 106 168 L 118 182 L 188 182 L 202 170 L 252 170 L 266 184 L 300 184 L 300 196 L 0 196 Z"
          fill={mesaFront}
          opacity={t.dark ? 0.56 : 0.28}
        />

        {/* Center leader beacon halo (golden circle normally, ruby diamond for inverse) */}
        {isInverse ? (
          <G>
            <Polygon
              points={diamondPoints}
              fill={hexAlpha(t.coral, t.dark ? 0.24 : 0.18)}
              stroke="#E11D48"
              strokeWidth={2.2}
            />
            <Polygon
              points={innerDiamondPoints}
              fill="none"
              stroke="#FFE4E6"
              strokeWidth={1.2}
              strokeDasharray="4 3"
              opacity={0.9}
            />
          </G>
        ) : (
          <G>
            <Circle
              cx={leaderPos.x}
              cy={leaderPos.y}
              r={27}
              fill={haloGold}
              opacity={t.dark ? 0.16 : 0.34}
            />
            <Circle
              cx={leaderPos.x}
              cy={leaderPos.y}
              r={22}
              fill="none"
              stroke={haloRing}
              strokeWidth={2}
              opacity={t.dark ? 0.88 : 0.72}
            />
            <Circle
              cx={leaderPos.x}
              cy={leaderPos.y}
              r={18.5}
              fill="none"
              stroke="#FFF8E1"
              strokeWidth={1.1}
              opacity={0.85}
            />
          </G>
        )}

        {/* 5-Glider Flock (flankers first, leader rendered on top) */}
        {gliders.map((glider) => {
          const deg = directionRotationDeg(glider.direction);
          const scale = glider.isLeader ? 1.15 : 0.94;
          const leftFill = glider.isLeader ? leaderLeft : flankerLeft;
          const rightFill = glider.isLeader ? leaderRight : flankerRight;
          const stroke = glider.isLeader ? leaderStroke : flankerStroke;
          return (
            <G
              key={glider.id}
              transform={`translate(${glider.x}, ${glider.y}) rotate(${deg}) scale(${scale})`}>
              {/* Soft glider drop shadow */}
              <Path
                d="M 0 -15 L 14 11 L 0 5 L -14 11 Z"
                fill="#0A0E1E"
                opacity={0.18}
                transform="translate(0, 3)"
              />
              {/* Left sunlit swept wing */}
              <Path
                d="M 0 -17 L -14.5 11.5 L 0 4.5 Z"
                fill={leftFill}
                stroke={stroke}
                strokeWidth={1.25}
                strokeLinejoin="round"
              />
              {/* Right shaded swept wing */}
              <Path
                d="M 0 -17 L 14.5 11.5 L 0 4.5 Z"
                fill={rightFill}
                stroke={stroke}
                strokeWidth={1.25}
                strokeLinejoin="round"
              />
              {/* Crisp nose chevron so direction is unmistakable at speed */}
              <Path
                d="M 0 -17 L 4.4 -4.5 L 0 -7.2 L -4.4 -4.5 Z"
                fill={glider.isLeader ? leaderCore : t.dark ? '#FFFFFF' : '#E0F2FE'}
                opacity={glider.isLeader ? 1 : 0.85}
              />
              {/* Tail keel line */}
              <Line
                x1={0}
                y1={-7}
                x2={0}
                y2={5}
                stroke={stroke}
                strokeWidth={1}
                opacity={0.45}
              />
            </G>
          );
        })}
      </Svg>

      {/* Crimson Inverse Rule Badge — unmistakable shape + text */}
      {isInverse ? (
        <View
          style={[styles.inverseBannerWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, compact ? 'tutorial-inverse-badge' : 'inverse-badge')}>
          <View
            style={[
              styles.inverseBadge,
              {
                backgroundColor: t.coral,
                borderColor: '#FFE4E6',
              },
            ]}>
            <View style={styles.rubyDiamondPip} />
            <Text style={[styles.inverseBadgeText, { fontFamily: BrioFonts.display }]}>
              OPPOSITE DIRECTION!
            </Text>
            <View style={styles.rubyDiamondPip} />
          </View>
        </View>
      ) : null}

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
                  : 'MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type KeycapFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Physical 3D Directional Compass Keycap (`borderBottomWidth: 4`, 78×58px+).
 */
function CompassKeycap({
  direction,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  direction: Direction;
  onPress: (dir: Direction) => void;
  disabled: boolean;
  tone?: KeycapFeedbackTone;
  compact?: boolean;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        icon: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        icon: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        icon: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#1B2752' : '#FFFBF3',
      border: t.dark ? 'rgba(180, 206, 255, 0.28)' : '#DFC7AB',
      lip: t.dark ? '#0B122C' : '#C8AB8B',
      icon: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Direction ${directionLabel(direction)}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
        onPress(direction);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(direction);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.keycapTouchWrap}>
      <Animated.View
        style={[
          styles.keycapFace,
          compact ? styles.keycapFaceCompact : null,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <DirectionArrowIcon direction={direction} size={compact ? 24 : 28} color={palette.icon} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * Sculpted 3D Directional Compass D-Pad (`UP`, `LEFT`, `RIGHT`, `DOWN`).
 */
function CompassDPad({
  onDirection,
  disabled,
  chosenDirection,
  expectedDirection,
  feedbackKind,
  isInverse,
  compact = false,
  testIdPrefix,
  t,
}: {
  onDirection: (dir: Direction) => void;
  disabled: boolean;
  chosenDirection: Direction | null;
  expectedDirection: Direction | null;
  feedbackKind: RoundFeedbackKind | null;
  isInverse: boolean;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (dir: Direction): KeycapFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return dir === chosenDirection ? 'correct' : 'idle';
    }
    if (dir === chosenDirection) return 'wrong';
    if (dir === expectedDirection) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.dpadContainer, compact ? styles.dpadContainerCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.dpadRow}>
        <CompassKeycap
          direction="up"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('up')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'up')}
          t={t}
        />
      </View>
      <View style={styles.dpadMiddleRow}>
        <CompassKeycap
          direction="left"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('left')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'left')}
          t={t}
        />
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[
            styles.compassMedallion,
            compact ? styles.compassMedallionCompact : null,
            {
              backgroundColor: isInverse ? t.coralSoft : t.surfaceAlt,
              borderColor: isInverse ? t.coral : t.border,
            },
          ]}>
          <Compass
            size={compact ? 20 : 22}
            color={isInverse ? t.coral : t.domains.attention.accent}
            strokeWidth={2.2}
          />
        </View>
        <CompassKeycap
          direction="right"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('right')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'right')}
          t={t}
        />
      </View>
      <View style={styles.dpadRow}>
        <CompassKeycap
          direction="down"
          onPress={onDirection}
          disabled={disabled}
          tone={toneFor('down')}
          compact={compact}
          testID={testId(GAME_ID, testIdPrefix, 'down')}
          t={t}
        />
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`.
 */
function BeaconDriftTutorial({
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
    dir: Direction;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      // Classic incongruent flanker: flankers point Left, center leader points Right.
      const built = buildGliderSlots('row', 'right', 'left', 0, 0);
      return {
        ...built,
        isInverse: false,
        expected: 'right' as Direction,
        prompt: 'Tap the direction the CENTER golden-halo glider points.',
      };
    }
    // Crimson Inverse glider: center points Up inside ruby diamond -> tap Down!
    const built = buildGliderSlots('cross', 'up', 'up', 0, 0);
    return {
      ...built,
      isInverse: true,
      expected: 'down' as Direction,
      prompt: 'Ruby diamond gliders flip the rule — tap the OPPOSITE direction.',
    };
  }, [step]);

  const handleTap = useCallback(
    (dir: Direction) => {
      if (attempt?.correct) return;
      const correct = dir === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ dir, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Locked in! Always follow the center glider and ignore the flock.',
          actionLabel: 'Try Inverse Glider',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Ignore the outer flankers — tap Right to match the center golden glider.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Ready to fly! Tap opposite whenever the ruby diamond appears on Hard & Expert.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'The center glider points Up inside a ruby diamond — tap Down (opposite).',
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

      <CanyonSkyStage
        gliders={demo.gliders}
        leaderPos={demo.leaderPos}
        isInverse={demo.isInverse}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <CompassDPad
        onDirection={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenDirection={attempt?.dir ?? null}
        expectedDirection={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        isInverse={demo.isInverse}
        compact
        testIdPrefix="tutorial-dpad"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function BeaconDriftScreen(props: BeaconDriftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    beaconDriftReducer,
    undefined,
    createInitialBeaconDriftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof beaconDriftReducer>[1]) => {
    const current = stateRef.current;
    const next = beaconDriftReducer(current, action);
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

  // Subtle flock entrance & miss-shake animations (native driver disabled on web).
  const [flockScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: FlankerRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      flockScale.setValue(1);
      return;
    }
    flockScale.setValue(0.93);
    const anim = Animated.spring(flockScale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [flockScale, reducedMotion, state.phase, state.roundIndex]);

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

  // Brief pause-safe feedback beat before flying in the next glider flock.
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

    void persistStudioGameSession({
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
        incongruentRate: state.config.incongruentRate,
        inverseRate: state.config.inverseRate,
        allowDrift: state.config.allowDrift,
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
        congruentCorrect: state.stats.congruentCorrect,
        congruentTotal: state.stats.congruentTotal,
        incongruentCorrect: state.stats.incongruentCorrect,
        incongruentTotal: state.stats.incongruentTotal,
        incongruentAccuracy: finalSummary.incongruentAccuracy,
        inverseCorrect: state.stats.inverseCorrect,
        inverseTotal: state.stats.inverseTotal,
        bestStreak: state.stats.bestStreak,
        meanReactionMs: finalSummary.meanReactionMs,
        flankerEffectMs: finalSummary.flankerEffectMs,
        forced: state.forced,
      },
      startedAtMs,
      completedAtMs,
      activeDurationMs,
      pausedDurationMs,
    }, props.persistSession).then((outcome) => {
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
    session,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.startedAtMs,
    state.stats,
    props.persistSession,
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

  const handleDirection = useCallback(
    (direction: Direction) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', direction, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard arrow / WASD shortcut support for crisp desktop testing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let dir: Direction | null = null;
      if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') dir = 'up';
      else if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') dir = 'down';
      else if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') dir = 'left';
      else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') dir = 'right';
      if (dir !== null) {
        event.preventDefault();
        handleDirection(dir);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDirection, state.paused, state.phase]);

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
  const timerUrgent = timerProgress <= 0.3;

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
        <BeaconDriftTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Mean RT */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor:
                    state.stats.streak >= 3
                      ? t.amberSoft
                      : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 3
                      ? hexAlpha(t.amber, 0.55)
                      : t.border,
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
                {liveMeanRt !== null ? `${liveMeanRt} ms` : '— ms'}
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
                  backgroundColor: currentRound.isInverse
                    ? t.coral
                    : timerUrgent
                      ? t.coral
                      : t.domains.attention.accent,
                },
              ]}
            />
          </View>

          {/* Sunburst Canyon Sky Frame with 5-glider flock */}
          <Animated.View
            style={{
              transform: [{ scale: flockScale }, { translateX: shakeX }],
            }}>
            <CanyonSkyStage
              gliders={currentRound.gliders}
              leaderPos={currentRound.leaderPos}
              isInverse={currentRound.isInverse}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-sky"
              t={t}
            />
          </Animated.View>

          {/* 3D Directional Compass D-Pad */}
          <CompassDPad
            onDirection={handleDirection}
            disabled={state.phase !== 'playing' || state.paused}
            chosenDirection={state.lastFeedback?.chosenDirection ?? null}
            expectedDirection={state.lastFeedback?.expectedDirection ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            isInverse={currentRound.isInverse}
            testIdPrefix="dpad"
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
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.incongruentAccuracy !== null ? (
            <StatRow
              label="Flanker accuracy"
              value={`${Math.round(summary.incongruentAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-flanker-accuracy')}
            />
          ) : null}
          {summary.flankerEffectMs !== null ? (
            <StatRow
              label="Flanker effect"
              value={`${summary.flankerEffectMs >= 0 ? '+' : ''}${summary.flankerEffectMs} ms`}
              testID={testId(GAME_ID, 'result-flanker-effect')}
            />
          ) : null}
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'result-best-streak')}
          />
          {state.stats.inverseTotal > 0 ? (
            <StatRow
              label="Inverse gliders"
              value={`${state.stats.inverseCorrect}/${state.stats.inverseTotal}`}
              testID={testId(GAME_ID, 'result-inverse')}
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
  skyFrame: {
    width: '100%',
    aspectRatio: SKY_VIEWBOX_WIDTH / SKY_VIEWBOX_HEIGHT,
    maxHeight: 224,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  skyFrameCompact: {
    maxHeight: 168,
    borderRadius: 18,
  },
  inverseBannerWrap: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  inverseBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  rubyDiamondPip: {
    width: 7,
    height: 7,
    backgroundColor: '#FFE4E6',
    transform: [{ rotate: '45deg' }],
  },
  inverseBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.7,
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
  dpadContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 4,
    paddingBottom: 2,
  },
  dpadContainerCompact: {
    gap: 6,
    paddingTop: 2,
  },
  dpadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dpadMiddleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  keycapTouchWrap: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycapFace: {
    minWidth: 80,
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycapFaceCompact: {
    minWidth: 66,
    minHeight: 56,
    borderRadius: 14,
  },
  compassMedallion: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compassMedallionCompact: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
