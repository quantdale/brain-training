/**
 * Echo Shift — Spatial Simon Interference + Rule-Switching screen.
 *
 * Aurora Peaks visual craft:
 *  - Top Rule Banner pairs distinct shape, color, and text for 100% colorblind
 *    accessibility: Amethyst circle-arrow badge for `ARROW` ("Tap the direction
 *    the arrow POINTS") and Amber split-frame badge for `SIDE` ("Tap which SIDE
 *    the arrow sits on").
 *  - Sculpted SVG Split Stage divides LEFT and RIGHT canyon shelves across a
 *    luminous aurora meridian, hosting an oversized beveled glowing arrow.
 *  - Wide 3D tactile LEFT / RIGHT side paddles (`minHeight: 68`) with instant
 *    `onPressIn` response, double-fire guard, and Web Left/Right arrow keys.
 */
import {
  ArrowLeft,
  ArrowRight,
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
  createInitialEchoShiftState,
  echoShiftReducer,
  meanOf,
  sideLabel,
  type RoundFeedbackKind,
  type Side,
  type SimonRound,
  type SimonRule,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 260;
const MISS_FEEDBACK_MS = 460;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface EchoShiftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Distinct geometric glyph for the active rule badge so color is never the
 * sole cue (circular arrow emblem for ARROW; dual split-frame for SIDE).
 */
function RuleGlyphIcon({ rule, color }: { rule: SimonRule; color: string }) {
  if (rule === 'arrow') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Circle
          cx={12}
          cy={12}
          r={10}
          fill="none"
          stroke={color}
          strokeWidth={2}
          opacity={0.45}
        />
        <Path
          d="M 7 12 L 17 12 M 13 8 L 17.2 12 L 13 16"
          fill="none"
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Rect
        x={3}
        y={5}
        width={7.5}
        height={14}
        rx={2}
        fill={color}
        opacity={0.95}
      />
      <Rect
        x={13.5}
        y={5}
        width={7.5}
        height={14}
        rx={2}
        fill="none"
        stroke={color}
        strokeWidth={2.1}
      />
    </Svg>
  );
}

/**
 * Top Aurora Peaks Rule Banner: distinct pill shape, emblem, color, and cue text.
 */
function AuroraRuleBanner({
  rule,
  isRuleSwitch,
  compact = false,
  testIdKey,
  t,
}: {
  rule: SimonRule;
  isRuleSwitch: boolean;
  compact?: boolean;
  testIdKey: string;
  t: BrioTheme;
}) {
  const isArrow = rule === 'arrow';
  const pillBg = isArrow ? t.domains.flexibility.accent : t.amber;
  const pillLip = isArrow ? t.domains.flexibility.lip : t.amberLip;
  const pillOn = isArrow ? t.domains.flexibility.onAccent : t.amberOn;
  const cardBg = isArrow
    ? t.domains.flexibility.soft
    : t.amberSoft;
  const cardBorder = isArrow
    ? t.domains.flexibility.softBorder
    : hexAlpha(t.amber, t.dark ? 0.45 : 0.42);
  const promptColor = isArrow
    ? t.domains.flexibility.softText
    : t.amberText;

  return (
    <View
      testID={testId(GAME_ID, testIdKey)}
      accessibilityRole="text"
      accessibilityLabel={
        isArrow
          ? 'Rule ARROW. Tap the direction the arrow points.'
          : 'Rule SIDE. Tap which side the arrow sits on.'
      }
      style={[
        styles.ruleBanner,
        compact ? styles.ruleBannerCompact : null,
        {
          backgroundColor: cardBg,
          borderColor: cardBorder,
          borderBottomColor: pillLip,
        },
      ]}>
      <View style={styles.ruleBannerTopRow}>
        <View
          style={[
            styles.rulePill,
            {
              backgroundColor: pillBg,
              borderBottomColor: pillLip,
              borderRadius: isArrow ? 999 : 10,
            },
          ]}>
          <RuleGlyphIcon rule={rule} color={pillOn} />
          <Text
            style={[
              styles.rulePillLabel,
              { color: pillOn, fontFamily: BrioFonts.display },
            ]}>
            {isArrow ? 'ARROW' : 'SIDE'}
          </Text>
        </View>

        {isRuleSwitch ? (
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-rule-switch' : 'rule-switch-badge')}
            style={[
              styles.switchChip,
              {
                backgroundColor: t.coral,
                borderColor: hexAlpha('#FFFFFF', 0.45),
              },
            ]}>
            <View style={styles.switchDiamondPip} />
            <Text style={[styles.switchChipText, { fontFamily: BrioFonts.display }]}>
              SWITCH
            </Text>
          </View>
        ) : null}
      </View>

      <Text
        style={[
          styles.rulePromptText,
          compact ? styles.rulePromptTextCompact : null,
          { color: promptColor, fontFamily: BrioFonts.semibold },
        ]}>
        {isArrow
          ? 'Tap the direction the arrow POINTS'
          : 'Tap which SIDE the arrow sits on'}
      </Text>
    </View>
  );
}

/**
 * Sculpted Aurora Peaks SVG Split Stage:
 * LEFT canyon shelf | glowing aurora meridian | RIGHT canyon shelf,
 * with an oversized beveled SVG arrow sitting clearly on one shelf.
 */
function AuroraSplitStage({
  rule,
  position,
  arrowDirection,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  rule: SimonRule;
  position: Side;
  arrowDirection: Side;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const auroraGradId = `${gradientPrefix}-aurora`;
  const dividerGradId = `${gradientPrefix}-divider`;
  const arrowGradId = `${gradientPrefix}-arrow`;

  const isArrowRule = rule === 'arrow';
  const accentColor = isArrowRule ? t.domains.flexibility.accent : t.amber;
  const accentLip = isArrowRule ? t.domains.flexibility.lip : t.amberLip;

  // Aurora Peaks twilight / alpine dawn sky palette
  const skyTop = t.dark ? '#11163A' : '#1E2554';
  const skyMid = t.dark ? '#1E2356' : '#313470';
  const skyLow = t.dark ? '#2E2A64' : '#4E3E82';
  const peakBack = t.dark ? '#181B45' : '#252659';
  const peakFront = t.dark ? '#101334' : '#1B1D47';

  const auroraStart = isArrowRule ? '#A78BFA' : '#FBBF24';
  const auroraEnd = isArrowRule ? '#38BDF8' : '#FB923C';

  const shelfLeftActive = position === 'left';
  const shelfRightActive = position === 'right';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : accentColor;

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : accentLip;

  // Arrow center coordinates on left vs right shelf
  const arrowCx = position === 'left' ? 78 : 222;
  const arrowCy = 92;
  const arrowScaleX = arrowDirection === 'right' ? 1 : -1;

  const arrowFillTop = isArrowRule ? '#F5F0FF' : '#FFF9EB';
  const arrowFillBottom = isArrowRule ? '#C4B5FD' : '#FCD34D';
  const arrowStroke = isArrowRule ? '#4C1D95' : '#78350F';
  const arrowCore = isArrowRule ? '#7C3AED' : '#D97706';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'stage-frame')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={skyTop} />
            <Stop offset="55%" stopColor={skyMid} />
            <Stop offset="100%" stopColor={skyLow} />
          </LinearGradient>
          <LinearGradient id={auroraGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={auroraStart} stopOpacity="0.06" />
            <Stop offset="45%" stopColor={auroraStart} stopOpacity="0.46" />
            <Stop offset="80%" stopColor={auroraEnd} stopOpacity="0.34" />
            <Stop offset="100%" stopColor={auroraEnd} stopOpacity="0.05" />
          </LinearGradient>
          <LinearGradient id={dividerGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={auroraStart} stopOpacity="0.15" />
            <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.88" />
            <Stop offset="100%" stopColor={auroraEnd} stopOpacity="0.2" />
          </LinearGradient>
          <LinearGradient id={arrowGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={arrowFillTop} />
            <Stop offset="100%" stopColor={arrowFillBottom} />
          </LinearGradient>
        </Defs>

        {/* Alpine twilight sky backdrop */}
        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${skyGradId})`}
        />

        {/* Subtle starfield specks */}
        <Circle cx={34} cy={22} r={1.2} fill="#FFFFFF" opacity={0.55} />
        <Circle cx={116} cy={18} r={1} fill="#FFFFFF" opacity={0.4} />
        <Circle cx={194} cy={24} r={1.3} fill="#FFFFFF" opacity={0.5} />
        <Circle cx={268} cy={19} r={1.1} fill="#FFFFFF" opacity={0.45} />
        <Circle cx={246} cy={40} r={0.9} fill="#FFFFFF" opacity={0.35} />
        <Circle cx={62} cy={38} r={0.9} fill="#FFFFFF" opacity={0.35} />

        {/* Flowing Aurora ribbon waves */}
        <Path
          d="M 0 54 Q 75 18 150 48 T 300 36 L 300 72 Q 225 46 150 76 T 0 84 Z"
          fill={`url(#${auroraGradId})`}
        />

        {/* Distant Aurora Peaks mountain silhouettes */}
        <Path
          d="M 0 188 L 0 142 L 42 106 L 86 138 L 130 98 L 174 134 L 222 102 L 268 136 L 300 116 L 300 188 Z"
          fill={peakBack}
          opacity={0.72}
        />
        <Path
          d="M 0 188 L 0 156 L 56 126 L 114 158 L 150 132 L 196 156 L 248 124 L 300 154 L 300 188 Z"
          fill={peakFront}
          opacity={0.86}
        />

        {/* LEFT canyon shelf plinth */}
        <Rect
          x={14}
          y={24}
          width={126}
          height={140}
          rx={18}
          fill={shelfLeftActive ? hexAlpha(auroraStart, 0.16) : 'rgba(15, 20, 48, 0.42)'}
          stroke={
            shelfLeftActive
              ? isArrowRule
                ? hexAlpha('#C4B5FD', 0.65)
                : '#FBBF24'
              : 'rgba(255, 255, 255, 0.14)'
          }
          strokeWidth={shelfLeftActive && !isArrowRule ? 2.4 : 1.4}
        />

        {/* RIGHT canyon shelf plinth */}
        <Rect
          x={160}
          y={24}
          width={126}
          height={140}
          rx={18}
          fill={shelfRightActive ? hexAlpha(auroraStart, 0.16) : 'rgba(15, 20, 48, 0.42)'}
          stroke={
            shelfRightActive
              ? isArrowRule
                ? hexAlpha('#C4B5FD', 0.65)
                : '#FBBF24'
              : 'rgba(255, 255, 255, 0.14)'
          }
          strokeWidth={shelfRightActive && !isArrowRule ? 2.4 : 1.4}
        />

        {/* Center Aurora Meridian Divider */}
        <Line
          x1={150}
          y1={14}
          x2={150}
          y2={174}
          stroke={`url(#${dividerGradId})`}
          strokeWidth={2}
          strokeDasharray="5 4"
        />
        <Polygon
          points="150,84 156,94 150,104 144,94"
          fill={auroraStart}
          stroke="#FFFFFF"
          strokeWidth={1.2}
          opacity={0.92}
        />

        {/* Luminous aura halo behind the active arrow */}
        <Circle
          cx={arrowCx}
          cy={arrowCy}
          r={42}
          fill={auroraStart}
          opacity={0.2}
        />
        <Circle
          cx={arrowCx}
          cy={arrowCy}
          r={31}
          fill="none"
          stroke={auroraStart}
          strokeWidth={1.6}
          strokeDasharray={isArrowRule ? undefined : '5 4'}
          opacity={0.78}
        />

        {/* Oversized sculpted beveled SVG Arrow (base geometry points RIGHT; mirrored when LEFT) */}
        <G transform={`translate(${arrowCx}, ${arrowCy}) scale(${arrowScaleX}, 1)`}>
          {/* Grounded shadow */}
          <Path
            d="M -30 -11 L 4 -11 L 4 -24 L 34 0 L 4 24 L 4 11 L -30 11 Z"
            fill="#090C24"
            opacity={0.38}
            transform="translate(0, 4)"
          />
          {/* Main beveled arrow body */}
          <Path
            d="M -30 -11 L 4 -11 L 4 -24 L 34 0 L 4 24 L 4 11 L -30 11 Z"
            fill={`url(#${arrowGradId})`}
            stroke={arrowStroke}
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          {/* Lower facet shading for crisp 3D depth */}
          <Path
            d="M -30 0 L 34 0 L 4 24 L 4 11 L -30 11 Z"
            fill={arrowStroke}
            opacity={0.14}
          />
          {/* Inner glowing directional chevron */}
          <Path
            d="M -14 -4.5 L 7 -4.5 L 7 -11.5 L 22 0 L 7 11.5 L 7 4.5 L -14 4.5 Z"
            fill={arrowCore}
            opacity={0.86}
          />
        </G>
      </Svg>

      {/* Crisp shelf labels anchored to LEFT and RIGHT halves */}
      <View style={[styles.shelfLabelsRow, { pointerEvents: 'none' }]}>
        <View style={styles.shelfLabelSlot}>
          <Text
            style={[
              styles.shelfLabelText,
              {
                color: shelfLeftActive ? '#FFFFFF' : 'rgba(226, 232, 255, 0.56)',
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            LEFT
          </Text>
        </View>
        <View style={styles.shelfLabelSlot}>
          <Text
            style={[
              styles.shelfLabelText,
              {
                color: shelfRightActive ? '#FFFFFF' : 'rgba(226, 232, 255, 0.56)',
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            RIGHT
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
                  : 'MISS'}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type PaddleTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Wide tactile 3D side paddle (`minHeight: 68`, `onPressIn` + double-fire guard).
 */
function SidePaddleButton({
  side,
  onPress,
  disabled,
  tone = 'idle',
  accentRule,
  testID: buttonTestID,
  t,
}: {
  side: Side;
  onPress: (side: Side) => void;
  disabled: boolean;
  tone?: PaddleTone;
  accentRule: SimonRule;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.mintLip,
        ink: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.coralLip,
        ink: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        ink: t.mintText,
      };
    }
    const accentBorder =
      accentRule === 'arrow'
        ? t.domains.flexibility.softBorder
        : hexAlpha(t.amber, t.dark ? 0.42 : 0.45);
    return {
      bg: t.dark ? '#1B234A' : '#FFFDF9',
      border: accentBorder,
      lip: t.dark ? '#0A0F28' : '#CAB8A4',
      ink: t.ink,
    };
  }, [accentRule, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`${sideLabel(side)} paddle`}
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
        onPress(side);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(side);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.paddleTouchWrap}>
      <Animated.View
        style={[
          styles.paddleFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {side === 'left' ? (
          <>
            <ArrowLeft size={22} color={palette.ink} strokeWidth={2.9} />
            <Text
              style={[
                styles.paddleLabel,
                { color: palette.ink, fontFamily: BrioFonts.display },
              ]}>
              LEFT
            </Text>
          </>
        ) : (
          <>
            <Text
              style={[
                styles.paddleLabel,
                { color: palette.ink, fontFamily: BrioFonts.display },
              ]}>
              RIGHT
            </Text>
            <ArrowRight size={22} color={palette.ink} strokeWidth={2.9} />
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Dual-paddle row below the Aurora Split Stage.
 */
function SidePaddleDeck({
  onSelectSide,
  disabled,
  chosenSide,
  expectedSide,
  feedbackKind,
  rule,
  testIdPrefix,
  t,
}: {
  onSelectSide: (side: Side) => void;
  disabled: boolean;
  chosenSide: Side | null;
  expectedSide: Side | null;
  feedbackKind: RoundFeedbackKind | null;
  rule: SimonRule;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (side: Side): PaddleTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return side === chosenSide ? 'correct' : 'idle';
    }
    if (side === chosenSide) return 'wrong';
    if (side === expectedSide) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={styles.paddleDeck}
      testID={testId(GAME_ID, testIdPrefix)}>
      <SidePaddleButton
        side="left"
        onPress={onSelectSide}
        disabled={disabled}
        tone={toneFor('left')}
        accentRule={rule}
        testID={testId(GAME_ID, testIdPrefix, 'left')}
        t={t}
      />
      <SidePaddleButton
        side="right"
        onPress={onSelectSide}
        disabled={disabled}
        tone={toneFor('right')}
        accentRule={rule}
        testID={testId(GAME_ID, testIdPrefix, 'right')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: ARROW rule, arrow sits on Right shelf pointing Left -> tap Left.
 *  - Step 1: SIDE rule, arrow sits on Right shelf pointing Left -> tap Right.
 */
function EchoShiftTutorial({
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
    side: Side;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        rule: 'arrow' as SimonRule,
        isRuleSwitch: false,
        position: 'right' as Side,
        arrowDirection: 'left' as Side,
        expected: 'left' as Side,
      };
    }
    return {
      rule: 'side' as SimonRule,
      isRuleSwitch: true,
      position: 'right' as Side,
      arrowDirection: 'left' as Side,
      expected: 'right' as Side,
    };
  }, [step]);

  const handleTap = useCallback(
    (side: Side) => {
      if (attempt?.correct) return;
      const correct = side === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ side, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message:
            'Locked in! On ARROW rounds, tap where the arrow points even when it sits on the opposite shelf.',
          actionLabel: 'Try SIDE Rule',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message:
          'Rule is ARROW — ignore the Right shelf and tap LEFT where the arrow points.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message:
          'Sharp shift! Watch the top banner — rules flip between ARROW and SIDE.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'Rule flipped to SIDE — ignore where it points and tap RIGHT where it sits.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <AuroraRuleBanner
        rule={demo.rule}
        isRuleSwitch={demo.isRuleSwitch}
        compact
        testIdKey="tutorial-rule-banner"
        t={t}
      />

      <AuroraSplitStage
        rule={demo.rule}
        position={demo.position}
        arrowDirection={demo.arrowDirection}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={140}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <SidePaddleDeck
        onSelectSide={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenSide={attempt?.side ?? null}
        expectedSide={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        rule={demo.rule}
        testIdPrefix="tutorial-paddles"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function EchoShiftScreen(props: EchoShiftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    echoShiftReducer,
    undefined,
    createInitialEchoShiftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof echoShiftReducer>[1]) => {
      const current = stateRef.current;
      const next = echoShiftReducer(current, action);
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
      return (
        (current.phase === 'playing' || current.phase === 'feedback') &&
        !current.paused
      );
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

  const currentRound: SimonRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 430,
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

  // Pause-safe feedback beat before advancing to the next trial.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct'
      ? CORRECT_FEEDBACK_MS
      : MISS_FEEDBACK_MS;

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
    const { startedAtMs, completedAtMs } = session.completionWallClock(
      state.startedAtMs,
    );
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
          incongruentRate: state.config.incongruentRate,
          switchRate: state.config.switchRate,
          adaptiveLevel: state.adaptiveLevel,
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
          ruleSwitchCount: state.stats.ruleSwitchCount,
          ruleSwitchCorrect: state.stats.ruleSwitchCorrect,
          ruleSwitchAccuracy: finalSummary.ruleSwitchAccuracy,
          arrowRuleCorrect: state.stats.arrowRuleCorrect,
          arrowRuleTotal: state.stats.arrowRuleTotal,
          sideRuleCorrect: state.stats.sideRuleCorrect,
          sideRuleTotal: state.stats.sideRuleTotal,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          simonEffectMs: finalSummary.simonEffectMs,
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
    state.adaptiveLevel,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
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

  const handleSelectSide = useCallback(
    (side: Side) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', side, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard Left/Right arrow & A/D shortcut support.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let side: Side | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        side = 'left';
      } else if (
        event.key === 'ArrowRight' ||
        event.key === 'd' ||
        event.key === 'D'
      ) {
        side = 'right';
      }
      if (side !== null) {
        event.preventDefault();
        handleSelectSide(side);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectSide, state.paused, state.phase]);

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
    state.phase === 'intro'
      ? 'intro'
      : state.phase === 'results'
        ? 'results'
        : 'session';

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
        <EchoShiftTutorial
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
                    state.stats.streak >= 3 ? t.amberSoft : t.surfaceAlt,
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
                    color:
                      state.stats.streak >= 3 ? t.amberText : t.inkSecondary,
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
                  backgroundColor: timerUrgent
                    ? t.coral
                    : currentRound.rule === 'arrow'
                      ? t.domains.flexibility.accent
                      : t.amber,
                },
              ]}
            />
          </View>

          {/* Top Aurora Peaks Rule Banner */}
          <AuroraRuleBanner
            rule={currentRound.rule}
            isRuleSwitch={currentRound.isRuleSwitch}
            testIdKey="rule-banner"
            t={t}
          />

          {/* Sculpted SVG Split Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraSplitStage
              rule={currentRound.rule}
              position={currentRound.position}
              arrowDirection={currentRound.arrowDirection}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-stage"
              t={t}
            />
          </Animated.View>

          {/* Wide tactile 3D LEFT / RIGHT side paddles */}
          <SidePaddleDeck
            onSelectSide={handleSelectSide}
            disabled={state.phase !== 'playing' || state.paused}
            chosenSide={state.lastFeedback?.chosenSide ?? null}
            expectedSide={state.lastFeedback?.expectedSide ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            rule={currentRound.rule}
            testIdPrefix="paddles"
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
            value={
              summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.incongruentAccuracy !== null ? (
            <StatRow
              label="Conflict accuracy"
              value={`${Math.round(summary.incongruentAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-incongruent-accuracy')}
            />
          ) : null}
          {summary.simonEffectMs !== null ? (
            <StatRow
              label="Simon effect"
              value={`${summary.simonEffectMs >= 0 ? '+' : ''}${summary.simonEffectMs} ms`}
              testID={testId(GAME_ID, 'result-simon-effect')}
            />
          ) : null}
          {state.stats.ruleSwitchCount > 0 ? (
            <StatRow
              label="Rule switches"
              value={`${state.stats.ruleSwitchCorrect}/${state.stats.ruleSwitchCount}`}
              testID={testId(GAME_ID, 'result-rule-switches')}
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
  ruleBanner: {
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
    alignItems: 'center',
  },
  ruleBannerCompact: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
    borderRadius: 15,
  },
  ruleBannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  rulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderBottomWidth: 2.5,
  },
  rulePillLabel: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  switchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  switchDiamondPip: {
    width: 6,
    height: 6,
    backgroundColor: '#FFFFFF',
    transform: [{ rotate: '45deg' }],
  },
  switchChipText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  rulePromptText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  rulePromptTextCompact: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  stageFrame: {
    width: '100%',
    aspectRatio: STAGE_VIEWBOX_WIDTH / STAGE_VIEWBOX_HEIGHT,
    maxHeight: 214,
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 162,
    borderRadius: 18,
  },
  shelfLabelsRow: {
    position: 'absolute',
    bottom: 8,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  shelfLabelSlot: {
    width: '44%',
    alignItems: 'center',
  },
  shelfLabelText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.4,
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
  paddleDeck: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
    paddingTop: 4,
    paddingBottom: 2,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: 68,
  },
  paddleFace: {
    flex: 1,
    minHeight: 68,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 14,
  },
  paddleLabel: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
});
