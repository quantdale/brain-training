/**
 * Ratio Scales (`math-fraction-compare`) — Clockwork Spire brass balance scale screen.
 *
 * Presents exact rational pairs (fractions, whole-integer percentages, and clean
 * two-digit decimals) on a sculpted SVG brass balance scale. Players choose
 * whether Left is greater, Equal, or Right is greater before the countdown bar
 * empties. On each resolution, the brass beam tilts toward the heavier value
 * and reveals the exact comparison readout (`5/8 (62.5%) > 7/12 (58.3%)` or `3/4 = 75%`).
 */
import { Check, Flame, Scale, Timer, X } from 'lucide-react-native';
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
  SCALE_VIEWBOX_HEIGHT,
  SCALE_VIEWBOX_WIDTH,
  SCORING_VERSION,
  choiceLabel,
  computeSessionSummary,
  createInitialRatioScalesState,
  formatComparisonExplanation,
  makeFraction,
  makePercent,
  meanOf,
  ratioScalesReducer,
  type ComparisonChoice,
  type RatioRound,
  type RationalValue,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 540;
const MISS_FEEDBACK_MS = 920;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface RatioScalesScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Compute physical beam tilt angle (degrees) for the brass balance scale.
 * Negative tilts the LEFT pan downward (left is heavier/greater);
 * positive tilts the RIGHT pan downward (right is heavier/greater);
 * zero keeps the beam perfectly level.
 */
function tiltAngleFor(expected: ComparisonChoice | null, revealTilt: boolean): number {
  if (!revealTilt || expected === null || expected === 'equal') return 0;
  return expected === 'left' ? -11 : 11;
}

/**
 * Sculpted Clockwork Spire Brass Balance Scale SVG + crisp weight medallions.
 * Uses unique `gradientPrefix` so main stage and tutorial never share SVG ids.
 */
function BrassBalanceScaleStage({
  left,
  right,
  expected,
  revealTilt,
  feedbackKind,
  comparisonText,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  left: RationalValue;
  right: RationalValue;
  expected: ComparisonChoice;
  revealTilt: boolean;
  feedbackKind: RoundFeedbackKind | null;
  comparisonText: string | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const bgGradId = `${gradientPrefix}-bg`;
  const brassGradId = `${gradientPrefix}-brass`;
  const pillarGradId = `${gradientPrefix}-pillar`;

  const tiltDeg = tiltAngleFor(expected, revealTilt);
  const rad = (tiltDeg * Math.PI) / 180;
  const cx = 160;
  const cy = 62;
  const armLen = 92;

  // Negative tilt lowers the left pan (ly increases) and lifts the right pan (ry decreases).
  const lx = cx - armLen * Math.cos(rad);
  const ly = cy - armLen * Math.sin(rad);
  const rx = cx + armLen * Math.cos(rad);
  const ry = cy + armLen * Math.sin(rad);

  const chainDrop = 58;
  const leftPanY = ly + chainDrop;
  const rightPanY = ry + chainDrop;

  // Needle rotates around the fulcrum pointing up toward the graduated brass arc.
  const needleLen = 30;
  const nx = cx + needleLen * Math.sin(rad);
  const ny = cy - needleLen * Math.cos(rad);

  // Clockwork Spire atmospheric palette.
  const chamberTop = t.dark ? '#101634' : '#FDF4E1';
  const chamberMid = t.dark ? '#19224B' : '#F6E2B8';
  const chamberLow = t.dark ? '#252B58' : '#E7C483';
  const gearStroke = t.dark ? 'rgba(235, 196, 118, 0.14)' : 'rgba(154, 102, 22, 0.15)';
  const brassLight = t.dark ? '#F7DA8C' : '#F4CD73';
  const brassMid = t.dark ? '#D59F3E' : '#C98E2B';
  const brassDark = t.dark ? '#875814' : '#8A5A12';
  const chainColor = t.dark ? '#E2B962' : '#966317';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(235, 196, 118, 0.36)'
          : '#CFA15A';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#090D22'
          : '#A47530';

  const leftWinner = revealTilt && (expected === 'left' || expected === 'equal');
  const rightWinner = revealTilt && (expected === 'right' || expected === 'equal');

  const medallionShiftPx = compact ? 10 : 14;
  const leftShiftY = tiltDeg < 0 ? medallionShiftPx : tiltDeg > 0 ? -medallionShiftPx : 0;
  const rightShiftY = tiltDeg > 0 ? medallionShiftPx : tiltDeg < 0 ? -medallionShiftPx : 0;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-scale-stage' : 'scale-stage')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
          backgroundColor: chamberMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${SCALE_VIEWBOX_WIDTH} ${SCALE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={bgGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={chamberTop} />
            <Stop offset="58%" stopColor={chamberMid} />
            <Stop offset="100%" stopColor={chamberLow} />
          </LinearGradient>
          <LinearGradient id={brassGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={brassLight} />
            <Stop offset="55%" stopColor={brassMid} />
            <Stop offset="100%" stopColor={brassDark} />
          </LinearGradient>
          <LinearGradient id={pillarGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={brassDark} />
            <Stop offset="45%" stopColor={brassLight} />
            <Stop offset="100%" stopColor={brassDark} />
          </LinearGradient>
        </Defs>

        {/* Clockwork Spire chamber backdrop */}
        <Rect
          x={0}
          y={0}
          width={SCALE_VIEWBOX_WIDTH}
          height={SCALE_VIEWBOX_HEIGHT}
          fill={`url(#${bgGradId})`}
        />

        {/* Subtle engraved astronomical clockwork rings */}
        <Circle cx={160} cy={92} r={76} fill="none" stroke={gearStroke} strokeWidth={1.2} />
        <Circle
          cx={160}
          cy={92}
          r={64}
          fill="none"
          stroke={gearStroke}
          strokeWidth={1}
          strokeDasharray="5 5"
        />
        <Circle cx={52} cy={40} r={22} fill="none" stroke={gearStroke} strokeWidth={1.1} />
        <Circle cx={268} cy={40} r={22} fill="none" stroke={gearStroke} strokeWidth={1.1} />

        {/* Graduated brass equilibrium arc above fulcrum */}
        <Path
          d="M 134 38 A 34 34 0 0 1 186 38"
          fill="none"
          stroke={brassMid}
          strokeWidth={2}
          strokeLinecap="round"
          opacity={0.75}
        />
        <Line x1={160} y1={22} x2={160} y2={28} stroke={brassDark} strokeWidth={2} />
        <Line x1={145} y1={26} x2={147} y2={31} stroke={brassMid} strokeWidth={1.4} />
        <Line x1={175} y1={26} x2={173} y2={31} stroke={brassMid} strokeWidth={1.4} />

        {/* Central brass pedestal base & fluted column */}
        <Path
          d="M 118 186 L 202 186 L 194 176 L 126 176 Z"
          fill={`url(#${brassGradId})`}
          stroke={brassDark}
          strokeWidth={1.2}
        />
        <Path
          d="M 134 176 L 186 176 L 176 164 L 144 164 Z"
          fill={`url(#${brassGradId})`}
          stroke={brassDark}
          strokeWidth={1.2}
        />
        <Rect
          x={153}
          y={64}
          width={14}
          height={102}
          rx={4}
          fill={`url(#${pillarGradId})`}
          stroke={brassDark}
          strokeWidth={1.1}
        />
        {/* Decorative brass collar rings on column */}
        <Rect x={149} y={96} width={22} height={6} rx={3} fill={`url(#${brassGradId})`} />
        <Rect x={148} y={146} width={24} height={6} rx={3} fill={`url(#${brassGradId})`} />

        {/* Left & right vertical pan chains */}
        <G>
          <Line x1={lx} y1={ly} x2={lx - 26} y2={leftPanY} stroke={chainColor} strokeWidth={1.5} />
          <Line x1={lx} y1={ly} x2={lx + 26} y2={leftPanY} stroke={chainColor} strokeWidth={1.5} />
          <Line x1={rx} y1={ry} x2={rx - 26} y2={rightPanY} stroke={chainColor} strokeWidth={1.5} />
          <Line x1={rx} y1={ry} x2={rx + 26} y2={rightPanY} stroke={chainColor} strokeWidth={1.5} />
        </G>

        {/* Left curved brass pan saucer */}
        <Path
          d={`M ${lx - 34} ${leftPanY} Q ${lx} ${leftPanY + 15} ${lx + 34} ${leftPanY} Z`}
          fill={`url(#${brassGradId})`}
          stroke={leftWinner ? t.mint : brassDark}
          strokeWidth={leftWinner ? 2 : 1.3}
        />
        {/* Right curved brass pan saucer */}
        <Path
          d={`M ${rx - 34} ${rightPanY} Q ${rx} ${rightPanY + 15} ${rx + 34} ${rightPanY} Z`}
          fill={`url(#${brassGradId})`}
          stroke={rightWinner ? t.mint : brassDark}
          strokeWidth={rightWinner ? 2 : 1.3}
        />

        {/* Tilting sculpted brass balance beam */}
        <Line
          x1={lx}
          y1={ly}
          x2={rx}
          y2={ry}
          stroke={brassDark}
          strokeWidth={9}
          strokeLinecap="round"
        />
        <Line
          x1={lx}
          y1={ly}
          x2={rx}
          y2={ry}
          stroke={`url(#${brassGradId})`}
          strokeWidth={6}
          strokeLinecap="round"
        />

        {/* End-cap brass finials */}
        <Circle cx={lx} cy={ly} r={5.2} fill={brassLight} stroke={brassDark} strokeWidth={1.4} />
        <Circle cx={rx} cy={ry} r={5.2} fill={brassLight} stroke={brassDark} strokeWidth={1.4} />

        {/* Pointer needle */}
        <Line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke={revealTilt && expected === 'equal' ? t.mint : brassDark}
          strokeWidth={2.6}
          strokeLinecap="round"
        />
        <Polygon
          points={`${nx},${ny - 4} ${nx - 3.5},${ny + 3} ${nx + 3.5},${ny + 3}`}
          fill={revealTilt && expected === 'equal' ? t.mint : brassLight}
          stroke={brassDark}
          strokeWidth={0.9}
        />

        {/* Central fulcrum jewel medallion */}
        <Circle cx={cx} cy={cy} r={10} fill={`url(#${brassGradId})`} stroke={brassDark} strokeWidth={1.6} />
        <Circle
          cx={cx}
          cy={cy}
          r={4.5}
          fill={
            feedbackKind === 'correct'
              ? t.mint
              : feedbackKind === 'wrong' || feedbackKind === 'timeout'
                ? t.coral
                : t.domains.math.accent
          }
        />
      </Svg>

      {/* Crisp positioned Left & Right ratio weight medallions */}
      <View
        style={[styles.medallionOverlay, { pointerEvents: 'none' }]}>
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-left-value' : 'left-value')}
          style={[
            styles.weightMedallion,
            compact ? styles.weightMedallionCompact : null,
            {
              backgroundColor: leftWinner
                ? t.mintSoft
                : t.dark
                  ? 'rgba(18, 28, 64, 0.94)'
                  : 'rgba(255, 252, 245, 0.96)',
              borderColor: leftWinner ? t.mint : t.domains.math.accent,
              borderBottomColor: leftWinner ? t.mintLip : t.domains.math.lip,
              transform: [{ translateY: leftShiftY }],
            },
          ]}>
          <Text
            style={[
              styles.weightValueText,
              compact ? styles.weightValueTextCompact : null,
              {
                color: leftWinner ? t.mintText : t.ink,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {left.display}
          </Text>
        </View>

        <View
          style={[
            styles.centerSymbolBadge,
            {
              backgroundColor:
                revealTilt && expected === 'equal'
                  ? t.mint
                  : t.dark
                    ? 'rgba(26, 36, 76, 0.92)'
                    : 'rgba(255, 250, 238, 0.94)',
              borderColor:
                revealTilt && expected === 'equal'
                  ? hexAlpha('#FFFFFF', 0.6)
                  : t.dark
                    ? 'rgba(235, 196, 118, 0.45)'
                    : '#C9974A',
            },
          ]}>
          <Text
            style={[
              styles.centerSymbolText,
              {
                color:
                  revealTilt && expected === 'equal'
                    ? '#FFFFFF'
                    : t.domains.math.accent,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {revealTilt
              ? expected === 'left'
                ? '>'
                : expected === 'right'
                  ? '<'
                  : '='
              : '?'}
          </Text>
        </View>

        <View
          testID={testId(GAME_ID, compact ? 'tutorial-right-value' : 'right-value')}
          style={[
            styles.weightMedallion,
            compact ? styles.weightMedallionCompact : null,
            {
              backgroundColor: rightWinner
                ? t.mintSoft
                : t.dark
                  ? 'rgba(18, 28, 64, 0.94)'
                  : 'rgba(255, 252, 245, 0.96)',
              borderColor: rightWinner ? t.mint : t.domains.math.accent,
              borderBottomColor: rightWinner ? t.mintLip : t.domains.math.lip,
              transform: [{ translateY: rightShiftY }],
            },
          ]}>
          <Text
            style={[
              styles.weightValueText,
              compact ? styles.weightValueTextCompact : null,
              {
                color: rightWinner ? t.mintText : t.ink,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {right.display}
          </Text>
        </View>
      </View>

      {/* Post-round exact comparison bar + points badge */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackBarWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          {comparisonText ? (
            <View
              testID={testId(GAME_ID, 'comparison-detail')}
              style={[
                styles.comparisonPill,
                {
                  backgroundColor: t.dark
                    ? 'rgba(13, 19, 44, 0.92)'
                    : 'rgba(255, 252, 245, 0.95)',
                  borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
                },
              ]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.comparisonPillText,
                  { color: t.ink, fontFamily: BrioFonts.monoBold },
                ]}>
                {comparisonText}
              </Text>
            </View>
          ) : null}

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

type ChoiceButtonTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Physical 3D tactile comparison keycap (`minHeight: 60`, `borderBottomWidth: 4`).
 */
function ScaleChoiceButton({
  choice,
  primaryText,
  eyebrow,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  choice: ComparisonChoice;
  primaryText: string;
  eyebrow: string;
  onPress: (choice: ComparisonChoice) => void;
  disabled: boolean;
  tone?: ChoiceButtonTone;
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
        fg: t.mintOn,
        eyebrow: hexAlpha('#FFFFFF', 0.85),
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        fg: t.coralOn,
        eyebrow: hexAlpha('#FFFFFF', 0.85),
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        fg: t.mintText,
        eyebrow: t.mintText,
      };
    }
    if (choice === 'equal') {
      return {
        bg: t.dark ? '#1F2A56' : '#FFF8EA',
        border: t.dark ? 'rgba(235, 196, 118, 0.38)' : '#D9B67C',
        lip: t.dark ? '#0B112B' : '#B89152',
        fg: t.dark ? '#F8DE9A' : '#85530A',
        eyebrow: t.dark ? '#D9C28E' : '#946218',
      };
    }
    return {
      bg: t.dark ? '#1B2752' : '#FFFDF8',
      border: t.dark ? 'rgba(164, 196, 255, 0.30)' : '#C8D6F0',
      lip: t.dark ? '#0B122C' : '#9CB2DC',
      fg: t.ink,
      eyebrow: t.domains.math.softText,
    };
  }, [choice, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={
        choice === 'equal'
          ? 'Equal'
          : `${choiceLabel(choice)} ${primaryText} is greater`
      }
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
        onPress(choice);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(choice);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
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
            styles.choiceEyebrow,
            { color: palette.eyebrow, fontFamily: BrioFonts.display },
          ]}>
          {eyebrow}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.choicePrimaryText,
            compact ? styles.choicePrimaryTextCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.monoBold },
          ]}>
          {primaryText}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Three-way comparison choice dock (`LEFT` / `EQUAL` / `RIGHT`).
 */
function ScaleChoiceBar({
  leftDisplay,
  rightDisplay,
  onChoice,
  disabled,
  chosen,
  expected,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  leftDisplay: string;
  rightDisplay: string;
  onChoice: (choice: ComparisonChoice) => void;
  disabled: boolean;
  chosen: ComparisonChoice | null;
  expected: ComparisonChoice | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: ComparisonChoice): ChoiceButtonTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosen ? 'correct' : 'idle';
    }
    if (choice === chosen) return 'wrong';
    if (choice === expected) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.choiceRow, compact ? styles.choiceRowCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <ScaleChoiceButton
        choice="left"
        eyebrow="LEFT"
        primaryText={leftDisplay}
        onPress={onChoice}
        disabled={disabled}
        tone={toneFor('left')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'left')}
        t={t}
      />
      <ScaleChoiceButton
        choice="equal"
        eyebrow="EQUAL"
        primaryText="="
        onPress={onChoice}
        disabled={disabled}
        tone={toneFor('equal')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'equal')}
        t={t}
      />
      <ScaleChoiceButton
        choice="right"
        eyebrow="RIGHT"
        primaryText={rightDisplay}
        onPress={onChoice}
        disabled={disabled}
        tone={toneFor('right')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'right')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided tutorial mounted inside `<TutorialFrame>`:
 *  - Step 0: `3/4` vs `1/2` -> tap LEFT
 *  - Step 1: `2/5` vs `40%` -> tap EQUAL
 */
function RatioScalesTutorial({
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
    choice: ComparisonChoice;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const left = makeFraction(3, 4);
      const right = makeFraction(1, 2);
      return {
        left,
        right,
        expected: 'left' as ComparisonChoice,
        prompt: 'Tap the side holding the greater value.',
        comparisonText: formatComparisonExplanation(left, right, 'left'),
      };
    }
    const left = makeFraction(2, 5);
    const right = makePercent(40);
    return {
      left,
      right,
      expected: 'equal' as ComparisonChoice,
      prompt: 'When both sides match in value, tap Equal.',
      comparisonText: formatComparisonExplanation(left, right, 'equal'),
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: ComparisonChoice) => {
      if (attempt?.correct) return;
      const correct = choice === demo.expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct });
    },
    [attempt?.correct, demo.expected],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! 3/4 (75%) > 1/2 (50%), tipping the left pan down.',
          actionLabel: 'Try Equal Values',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '3/4 (75%) is greater than 1/2 (50%) — tap Left.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Balanced! 2/5 = 40%, so the brass scale holds level.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '2/5 equals 40% — tap Equal.',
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

      <BrassBalanceScaleStage
        left={demo.left}
        right={demo.right}
        expected={demo.expected}
        revealTilt={Boolean(attempt?.correct)}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        comparisonText={attempt ? demo.comparisonText : null}
        pointsEarned={125}
        gradientPrefix={`tutorial-scale-${step}`}
        compact
        t={t}
      />

      <ScaleChoiceBar
        leftDisplay={demo.left.display}
        rightDisplay={demo.right.display}
        onChoice={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosen={attempt?.choice ?? null}
        expected={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function RatioScalesScreen(props: RatioScalesScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    ratioScalesReducer,
    undefined,
    createInitialRatioScalesState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof ratioScalesReducer>[1]) => {
    const current = stateRef.current;
    const next = ratioScalesReducer(current, action);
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

  // Subtle stage spring entrance & miss-shake animations (native driver off on web).
  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: RatioRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.95);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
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

  // Brief pause-safe feedback beat showing exact comparison & tilted scale before next round.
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
          minDen: state.config.minDen,
          maxDen: state.config.maxDen,
          minGap: state.config.minGap,
          formats: state.config.formats.join(','),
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
          equalCorrect: state.stats.equalCorrect,
          equalTotal: state.stats.equalTotal,
          equalAccuracy: finalSummary.equalAccuracy,
          mixedCorrect: state.stats.mixedCorrect,
          mixedTotal: state.stats.mixedTotal,
          mixedAccuracy: finalSummary.mixedAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          settledAdaptiveLevel: state.difficulty === 'adaptive' ? state.staircase.level : null,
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
    (choice: ComparisonChoice) => {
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

  // Web keyboard shortcuts (`ArrowLeft`/`A` -> Left, `ArrowDown`/`=`/`Space` -> Equal, `ArrowRight`/`D` -> Right).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: ComparisonChoice | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A' || event.key === '1') {
        choice = 'left';
      } else if (
        event.key === 'ArrowDown' ||
        event.key === '=' ||
        event.key === ' ' ||
        event.key === '2'
      ) {
        choice = 'equal';
      } else if (
        event.key === 'ArrowRight' ||
        event.key === 'd' ||
        event.key === 'D' ||
        event.key === '3'
      ) {
        choice = 'right';
      }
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
        <RatioScalesTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Tier/Scale badge + Mean RT */}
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

            {state.difficulty === 'adaptive' ? (
              <View
                testID={testId(GAME_ID, 'adaptive-tier')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.math.soft,
                    borderColor: t.domains.math.softBorder,
                  },
                ]}>
                <Scale size={14} color={t.domains.math.softText} strokeWidth={2.3} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.math.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  Tier {state.staircase.level + 1}/7
                </Text>
              </View>
            ) : null}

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
                  backgroundColor: timerUrgent ? t.coral : t.domains.math.accent,
                },
              ]}
            />
          </View>

          {/* Clockwork Spire Brass Balance Scale */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <BrassBalanceScaleStage
              left={currentRound.left}
              right={currentRound.right}
              expected={currentRound.expected}
              revealTilt={state.phase === 'feedback'}
              feedbackKind={state.lastFeedback?.kind ?? null}
              comparisonText={state.lastFeedback?.comparisonText ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-scale"
              t={t}
            />
          </Animated.View>

          {/* 3-way Comparison Choice Bar */}
          <ScaleChoiceBar
            leftDisplay={currentRound.left.display}
            rightDisplay={currentRound.right.display}
            onChoice={handleChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosen={state.lastFeedback?.chosen ?? null}
            expected={state.lastFeedback?.expected ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="choice"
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
          {summary.equalAccuracy !== null ? (
            <StatRow
              label="Equal pairs"
              value={`${Math.round(summary.equalAccuracy * 100)}% (${state.stats.equalCorrect}/${state.stats.equalTotal})`}
              testID={testId(GAME_ID, 'result-equal-accuracy')}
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
    aspectRatio: SCALE_VIEWBOX_WIDTH / SCALE_VIEWBOX_HEIGHT,
    maxHeight: 232,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 176,
    borderRadius: 18,
  },
  medallionOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 22,
  },
  weightMedallion: {
    minWidth: 88,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weightMedallionCompact: {
    minWidth: 74,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
  },
  weightValueText: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  weightValueTextCompact: {
    fontSize: 18,
  },
  centerSymbolBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  centerSymbolText: {
    fontSize: 18,
    fontWeight: '800',
  },
  feedbackBarWrap: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  comparisonPill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.25,
    alignItems: 'center',
  },
  comparisonPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 4,
  },
  choiceRowCompact: {
    gap: 8,
    paddingTop: 2,
  },
  choiceTouchWrap: {
    flex: 1,
    minHeight: 58,
  },
  choiceFace: {
    flex: 1,
    minHeight: 62,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  choiceFaceCompact: {
    minHeight: 54,
    borderRadius: 14,
    paddingVertical: 6,
  },
  choiceEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  choicePrimaryText: {
    fontSize: 19,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  choicePrimaryTextCompact: {
    fontSize: 16,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
