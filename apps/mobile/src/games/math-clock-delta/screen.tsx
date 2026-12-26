/**
 * Chrono Dial (`math-clock-delta`) — Clockwork Spire analog dial & modular time
 * arithmetic screen.
 *
 * Displays a sculpted 196×196 Clockwork Spire analog clock face alongside a bold
 * signed time-shift plaque (`+ 1 hr 35 min`, `− 50 min`). Players read the
 * interpolated brass hour hand and sleek teal minute hand, compute the exact
 * modulo-720 shifted time, and select the matching answer from 4 plausible
 * time choices.
 */
import { Check, Clock as ClockIcon, Flame, RotateCcw, RotateCw, Timer, X } from 'lucide-react-native';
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
  Polygon,
  Stop,
  Text as SvgText,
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
  DIAL_VIEWBOX_SIZE,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  chronoDialReducer,
  computeSessionSummary,
  createInitialChronoDialState,
  formatClockStepExplanation,
  formatClockTime,
  formatDeltaBadge,
  hourHandAngleDeg,
  meanOf,
  minuteHandAngleDeg,
  toClockMinutes,
  type ChronoRound,
  type DialStyle,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 640;
const MISS_FEEDBACK_MS = 1080;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const DIAL_CENTER = DIAL_VIEWBOX_SIZE / 2;
const FULL_HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const CARDINAL_HOURS = new Set<number>([12, 3, 6, 9]);
const MINUTE_TICK_INDICES = Array.from({ length: 60 }, (_, idx) => idx);

export interface ChronoDialScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Sculpted Clockwork Spire 196×196 Analog Dial + Bold Delta Shift Plaque.
 * Uses unique `gradientPrefix` so active stage and tutorial never share SVG ids.
 */
function ChronoDialStage({
  startMin,
  deltaMin,
  dialStyle,
  feedbackKind,
  stepText,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  startMin: number;
  deltaMin: number;
  dialStyle: DialStyle;
  feedbackKind: RoundFeedbackKind | null;
  stepText: string | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const bezelGradId = `${gradientPrefix}-bezel`;
  const faceGradId = `${gradientPrefix}-face`;
  const brassHandGradId = `${gradientPrefix}-brass-hand`;

  const isBackward = deltaMin < 0;
  const hourAngle = hourHandAngleDeg(startMin);
  const minuteAngle = minuteHandAngleDeg(startMin);
  const hourRad = (hourAngle * Math.PI) / 180;
  const minRad = (minuteAngle * Math.PI) / 180;

  // Thick brass hour hand coordinates (smoothly interpolated by minute / 60 * 30 deg).
  const hourTail = 11;
  const hourLen = 43;
  const hx1 = DIAL_CENTER - hourTail * Math.sin(hourRad);
  const hy1 = DIAL_CENTER + hourTail * Math.cos(hourRad);
  const hx2 = DIAL_CENTER + hourLen * Math.sin(hourRad);
  const hy2 = DIAL_CENTER - hourLen * Math.cos(hourRad);

  // Sleek long teal minute hand coordinates.
  const minTail = 14;
  const minLen = 65;
  const mx1 = DIAL_CENTER - minTail * Math.sin(minRad);
  const my1 = DIAL_CENTER + minTail * Math.cos(minRad);
  const mx2 = DIAL_CENTER + minLen * Math.sin(minRad);
  const my2 = DIAL_CENTER - minLen * Math.cos(minRad);

  // Clockwork Spire atmospheric palette.
  const chamberBg = t.dark ? '#141C3F' : '#FBF0D9';
  const brassLight = t.dark ? '#F9DF96' : '#F4CD73';
  const brassMid = t.dark ? '#D59F3E' : '#C68B28';
  const brassDark = t.dark ? '#7D5112' : '#855510';
  const faceTop = t.dark ? '#16204A' : '#FFFDF7';
  const faceBottom = t.dark ? '#0D1433' : '#F5E9CE';
  const ringStroke = t.dark ? 'rgba(238, 200, 122, 0.22)' : 'rgba(133, 85, 16, 0.22)';
  const minorTickColor = t.dark ? 'rgba(232, 206, 152, 0.34)' : 'rgba(116, 82, 32, 0.35)';
  const majorTickColor = t.dark ? '#F1D083' : '#6F4910';
  const numeralColor = t.dark ? '#F6E8C3' : '#2E2110';
  const tealHand = t.dark ? '#2DD4BF' : '#0D9488';
  const tealHandHighlight = t.dark ? '#99F6E4' : '#5EEAD4';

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

  const deltaAccent = isBackward
    ? t.dark
      ? '#FBBF24'
      : '#B45309'
    : t.dark
      ? '#2DD4BF'
      : '#0F766E';
  const deltaBg = isBackward
    ? t.dark
      ? 'rgba(245, 158, 11, 0.14)'
      : 'rgba(245, 158, 11, 0.14)'
    : t.dark
      ? 'rgba(45, 212, 191, 0.14)'
      : 'rgba(13, 148, 136, 0.12)';
  const deltaBorder = isBackward
    ? t.dark
      ? 'rgba(251, 191, 36, 0.45)'
      : 'rgba(180, 83, 9, 0.38)'
    : t.dark
      ? 'rgba(45, 212, 191, 0.45)'
      : 'rgba(15, 118, 110, 0.36)';

  const dialPixelSize = compact ? 148 : 176;
  const deltaText = formatDeltaBadge(deltaMin);

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-dial-stage' : 'dial-stage')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
          backgroundColor: chamberBg,
        },
      ]}>
      <View style={styles.stageMainRow}>
        {/* Sculpted 196×196 Clockwork Spire Analog Dial */}
        <View
          accessibilityLabel={`Analog clock showing ${formatClockTime(startMin)}`}
          style={[styles.dialWrap, { width: dialPixelSize, height: dialPixelSize }]}>
          <Svg
            width={dialPixelSize}
            height={dialPixelSize}
            viewBox={`0 0 ${DIAL_VIEWBOX_SIZE} ${DIAL_VIEWBOX_SIZE}`}>
            <Defs>
              <LinearGradient id={bezelGradId} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0%" stopColor={brassLight} />
                <Stop offset="50%" stopColor={brassMid} />
                <Stop offset="100%" stopColor={brassDark} />
              </LinearGradient>
              <LinearGradient id={faceGradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={faceTop} />
                <Stop offset="100%" stopColor={faceBottom} />
              </LinearGradient>
              <LinearGradient id={brassHandGradId} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0%" stopColor={brassLight} />
                <Stop offset="100%" stopColor={brassMid} />
              </LinearGradient>
            </Defs>

            {/* Outer sculpted brass bezel */}
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={94}
              fill={`url(#${bezelGradId})`}
              stroke={brassDark}
              strokeWidth={2}
            />
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={86}
              fill={`url(#${faceGradId})`}
              stroke={brassDark}
              strokeWidth={1.6}
            />

            {/* Subtle engraved astronomical inner rings */}
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={74}
              fill="none"
              stroke={ringStroke}
              strokeWidth={1}
            />
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={42}
              fill="none"
              stroke={ringStroke}
              strokeWidth={0.9}
              strokeDasharray="3 4"
            />

            {/* 60 perimeter minute ticks + 12 crisp hour ticks */}
            <G>
              {MINUTE_TICK_INDICES.map((idx) => {
                const isHour = idx % 5 === 0;
                const isCardinal = idx % 15 === 0;
                const rad = (idx * 6 * Math.PI) / 180;
                const outerR = 83;
                const innerR = isCardinal ? 71 : isHour ? 74 : 79.5;
                const x1 = DIAL_CENTER + innerR * Math.sin(rad);
                const y1 = DIAL_CENTER - innerR * Math.cos(rad);
                const x2 = DIAL_CENTER + outerR * Math.sin(rad);
                const y2 = DIAL_CENTER - outerR * Math.cos(rad);
                return (
                  <Line
                    key={idx}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={isHour ? majorTickColor : minorTickColor}
                    strokeWidth={isCardinal ? 2.8 : isHour ? 2 : 1}
                    strokeLinecap="round"
                  />
                );
              })}
            </G>

            {/* Full 1-12 numerals on Tiers 0-3, minimalist 12/3/6/9 on Tiers 4-6 */}
            <G>
              {FULL_HOURS.map((hour) => {
                const isCardinal = CARDINAL_HOURS.has(hour);
                const rad = ((hour % 12) * 30 * Math.PI) / 180;
                if (dialStyle === 'minimal' && !isCardinal) {
                  // Geometric brass baton diamond on non-cardinal hours in minimalist mode.
                  const markerR = 65;
                  const cx = DIAL_CENTER + markerR * Math.sin(rad);
                  const cy = DIAL_CENTER - markerR * Math.cos(rad);
                  return (
                    <Polygon
                      key={hour}
                      points={`${cx},${cy - 2.6} ${cx + 2.6},${cy} ${cx},${cy + 2.6} ${cx - 2.6},${cy}`}
                      fill={brassMid}
                      opacity={0.78}
                    />
                  );
                }
                const labelR = isCardinal ? 59 : 61;
                const tx = DIAL_CENTER + labelR * Math.sin(rad);
                const ty = DIAL_CENTER - labelR * Math.cos(rad) + (isCardinal ? 5.5 : 4.5);
                return (
                  <SvgText
                    key={hour}
                    x={tx}
                    y={ty}
                    textAnchor="middle"
                    fontSize={isCardinal ? 15.5 : 12.5}
                    fontWeight={isCardinal ? '800' : '700'}
                    fill={numeralColor}>
                    {String(hour)}
                  </SvgText>
                );
              })}
            </G>

            {/* Thick sculpted brass hour hand */}
            <Line
              x1={hx1}
              y1={hy1}
              x2={hx2}
              y2={hy2}
              stroke={brassDark}
              strokeWidth={7.8}
              strokeLinecap="round"
            />
            <Line
              x1={hx1}
              y1={hy1}
              x2={hx2}
              y2={hy2}
              stroke={`url(#${brassHandGradId})`}
              strokeWidth={4.8}
              strokeLinecap="round"
            />

            {/* Sleek long teal minute hand */}
            <Line
              x1={mx1}
              y1={my1}
              x2={mx2}
              y2={my2}
              stroke={t.dark ? '#063D38' : '#084C46'}
              strokeWidth={5.2}
              strokeLinecap="round"
            />
            <Line
              x1={mx1}
              y1={my1}
              x2={mx2}
              y2={my2}
              stroke={tealHand}
              strokeWidth={3.2}
              strokeLinecap="round"
            />
            <Line
              x1={DIAL_CENTER}
              y1={DIAL_CENTER}
              x2={DIAL_CENTER + (minLen - 8) * Math.sin(minRad)}
              y2={DIAL_CENTER - (minLen - 8) * Math.cos(minRad)}
              stroke={tealHandHighlight}
              strokeWidth={1.1}
              strokeLinecap="round"
              opacity={0.85}
            />

            {/* Central brass jewel hub */}
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={7.8}
              fill={`url(#${bezelGradId})`}
              stroke={brassDark}
              strokeWidth={1.6}
            />
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={3.5}
              fill={
                feedbackKind === 'correct'
                  ? t.mint
                  : feedbackKind === 'wrong' || feedbackKind === 'timeout'
                    ? t.coral
                    : tealHand
              }
            />
          </Svg>
        </View>

        {/* Bold Delta Shift Plaque */}
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-delta-badge' : 'delta-badge')}
          style={[
            styles.deltaPlaque,
            compact ? styles.deltaPlaqueCompact : null,
            {
              backgroundColor: deltaBg,
              borderColor: deltaBorder,
              borderBottomColor: deltaBorder,
            },
          ]}>
          <View
            style={[
              styles.deltaIconCircle,
              {
                backgroundColor: hexAlpha(deltaAccent, 0.16),
                borderColor: hexAlpha(deltaAccent, 0.42),
              },
            ]}>
            {isBackward ? (
              <RotateCcw size={compact ? 18 : 22} color={deltaAccent} strokeWidth={2.6} />
            ) : (
              <RotateCw size={compact ? 18 : 22} color={deltaAccent} strokeWidth={2.6} />
            )}
          </View>
          <Text
            adjustsFontSizeToFit
            numberOfLines={2}
            style={[
              styles.deltaBadgeText,
              compact ? styles.deltaBadgeTextCompact : null,
              { color: deltaAccent, fontFamily: BrioFonts.monoBold },
            ]}>
            {deltaText}
          </Text>
        </View>
      </View>

      {/* Post-round exact step calculation readout + points pill */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackBarWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'round-feedback')}>
          {stepText ? (
            <View
              testID={testId(GAME_ID, 'step-detail')}
              style={[
                styles.stepPill,
                {
                  backgroundColor: t.dark
                    ? 'rgba(13, 19, 44, 0.92)'
                    : 'rgba(255, 252, 245, 0.96)',
                  borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
                },
              ]}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  styles.stepPillText,
                  { color: t.ink, fontFamily: BrioFonts.monoBold },
                ]}>
                {stepText}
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
 * Physical 3D tactile time choice keycap (`minHeight: 58`, `borderBottomWidth: 4`).
 */
function TimeChoiceButton({
  timeMin,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  timeMin: number;
  onPress: (choiceMin: number) => void;
  disabled: boolean;
  tone?: ChoiceButtonTone;
  compact?: boolean;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);
  const label = formatClockTime(timeMin);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
        lip: t.coralLip,
        fg: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        fg: t.mintText,
      };
    }
    return {
      bg: t.dark ? '#1B2752' : '#FFFDF8',
      border: t.dark ? 'rgba(235, 196, 118, 0.32)' : '#D4B98A',
      lip: t.dark ? '#0B122C' : '#AF8D56',
      fg: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Time ${label}`}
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
        onPress(timeMin);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(timeMin);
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
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.choicePrimaryText,
            compact ? styles.choicePrimaryTextCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.monoBold },
          ]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2×2 grid of 4 distinct crisp time choices (`minHeight >= 56`).
 */
function TimeChoiceGrid({
  choices,
  onChoice,
  disabled,
  chosenMin,
  targetMin,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  choices: readonly number[];
  onChoice: (choiceMin: number) => void;
  disabled: boolean;
  chosenMin: number | null;
  targetMin: number | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choiceMin: number): ChoiceButtonTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choiceMin === chosenMin ? 'correct' : 'idle';
    }
    if (choiceMin === chosenMin) return 'wrong';
    if (choiceMin === targetMin) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.choiceGrid, compact ? styles.choiceGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={[styles.choiceRow, compact ? styles.choiceRowCompact : null]}>
        {choices.slice(0, 2).map((timeMin, idx) => (
          <TimeChoiceButton
            key={idx}
            timeMin={timeMin}
            onPress={onChoice}
            disabled={disabled}
            tone={toneFor(timeMin)}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, String(idx))}
            t={t}
          />
        ))}
      </View>
      <View style={[styles.choiceRow, compact ? styles.choiceRowCompact : null]}>
        {choices.slice(2, 4).map((timeMin, offset) => {
          const idx = offset + 2;
          return (
            <TimeChoiceButton
              key={idx}
              timeMin={timeMin}
              onPress={onChoice}
              disabled={disabled}
              tone={toneFor(timeMin)}
              compact={compact}
              testID={testId(GAME_ID, testIdPrefix, String(idx))}
              t={t}
            />
          );
        })}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided tutorial mounted inside `<TutorialFrame>`:
 *  - Step 0: `2:30` + `45 min` -> `3:15`
 *  - Step 1: `12:20` − `35 min` -> `11:45`
 */
function ChronoDialTutorial({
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
    choiceMin: number;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const startMin = toClockMinutes(2, 30);
      const deltaMin = 45;
      const targetMin = toClockMinutes(3, 15);
      return {
        startMin,
        deltaMin,
        targetMin,
        choices: [
          toClockMinutes(2, 15),
          targetMin,
          toClockMinutes(3, 0),
          toClockMinutes(1, 45),
        ] as const,
        prompt: 'Read the dial (2:30) and add 45 min.',
        stepText: formatClockStepExplanation(startMin, deltaMin, targetMin),
      };
    }
    const startMin = toClockMinutes(12, 20);
    const deltaMin = -35;
    const targetMin = toClockMinutes(11, 45);
    return {
      startMin,
      deltaMin,
      targetMin,
      choices: [
        toClockMinutes(12, 55),
        toClockMinutes(11, 55),
        targetMin,
        toClockMinutes(10, 45),
      ] as const,
      prompt: 'Shift backward past 12:00 from 12:20 by 35 min.',
      stepText: formatClockStepExplanation(startMin, deltaMin, targetMin),
    };
  }, [step]);

  const handleTap = useCallback(
    (choiceMin: number) => {
      if (attempt?.correct) return;
      const correct = choiceMin === demo.targetMin;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choiceMin, correct });
    },
    [attempt?.correct, demo.targetMin],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! 2:30 + 45m = 3:15.',
          actionLabel: 'Try Backward Shift',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '2:30 + 30m reaches 3:00, plus 15m more = 3:15.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Sharp! 12:20 − 35m wraps cleanly across 12:00 to 11:45.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '12:20 − 20m reaches 12:00, minus 15m more = 11:45.',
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

      <ChronoDialStage
        startMin={demo.startMin}
        deltaMin={demo.deltaMin}
        dialStyle="full"
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        stepText={attempt ? demo.stepText : null}
        pointsEarned={130}
        gradientPrefix={`tutorial-dial-${step}`}
        compact
        t={t}
      />

      <TimeChoiceGrid
        choices={demo.choices}
        onChoice={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenMin={attempt?.choiceMin ?? null}
        targetMin={attempt ? demo.targetMin : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function ChronoDialScreen(props: ChronoDialScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    chronoDialReducer,
    undefined,
    createInitialChronoDialState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof chronoDialReducer>[1]) => {
    const current = stateRef.current;
    const next = chronoDialReducer(current, action);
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

  const currentRound: ChronoRound | null = state.rounds[state.roundIndex] ?? null;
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

  // Brief pause-safe feedback beat showing exact step calculation before next round.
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
          minuteStep: state.config.minuteStep,
          deltaMinuteStep: state.config.deltaMinuteStep,
          minAbsDelta: state.config.minAbsDelta,
          maxAbsDelta: state.config.maxAbsDelta,
          allowBackward: state.config.allowBackward,
          dialStyle: state.config.dialStyle,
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
          backwardCorrect: state.stats.backwardCorrect,
          backwardTotal: state.stats.backwardTotal,
          backwardAccuracy: finalSummary.backwardAccuracy,
          crossTwelveCorrect: state.stats.crossTwelveCorrect,
          crossTwelveTotal: state.stats.crossTwelveTotal,
          crossTwelveAccuracy: finalSummary.crossTwelveAccuracy,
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
    (choiceMin: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', choiceMin, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`1`–`4` select the four time options).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const round = state.rounds[state.roundIndex];
    if (!round) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const idx =
        event.key === '1'
          ? 0
          : event.key === '2'
            ? 1
            : event.key === '3'
              ? 2
              : event.key === '4'
                ? 3
                : -1;
      if (idx >= 0 && idx < round.choices.length) {
        event.preventDefault();
        handleChoice(round.choices[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleChoice, state.paused, state.phase, state.roundIndex, state.rounds]);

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
        <ChronoDialTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak + Adaptive Tier + Mean RT */}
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
                <ClockIcon size={14} color={t.domains.math.softText} strokeWidth={2.3} />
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

          {/* Clockwork Spire Analog Dial + Delta Plaque */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <ChronoDialStage
              startMin={currentRound.startMin}
              deltaMin={currentRound.deltaMin}
              dialStyle={currentRound.dialStyle}
              feedbackKind={state.lastFeedback?.kind ?? null}
              stepText={state.lastFeedback?.stepText ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-dial"
              t={t}
            />
          </Animated.View>

          {/* 4 Distinct Crisp Time Choices (2×2 tactile keycaps) */}
          <TimeChoiceGrid
            choices={currentRound.choices}
            onChoice={handleChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenMin={state.lastFeedback?.chosenMin ?? null}
            targetMin={state.lastFeedback?.targetMin ?? null}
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
          {summary.crossTwelveAccuracy !== null ? (
            <StatRow
              label="12:00 crossings"
              value={`${Math.round(summary.crossTwelveAccuracy * 100)}% (${state.stats.crossTwelveCorrect}/${state.stats.crossTwelveTotal})`}
              testID={testId(GAME_ID, 'result-cross-twelve')}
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
    borderRadius: 22,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    borderRadius: 18,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  stageMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  dialWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  deltaPlaque: {
    flex: 1,
    minHeight: 116,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  deltaPlaqueCompact: {
    minHeight: 96,
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 6,
  },
  deltaIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deltaBadgeText: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  deltaBadgeTextCompact: {
    fontSize: 17,
    lineHeight: 21,
  },
  feedbackBarWrap: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepPill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.25,
    alignItems: 'center',
  },
  stepPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 11.5,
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
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: 10,
  },
  choiceRowCompact: {
    gap: 8,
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
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceFaceCompact: {
    minHeight: 56,
    borderRadius: 14,
    paddingVertical: 8,
  },
  choicePrimaryText: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  choicePrimaryTextCompact: {
    fontSize: 18,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
