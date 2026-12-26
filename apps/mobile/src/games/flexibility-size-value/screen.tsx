/**
 * Size Clash — Numerical-Size Stroop Conflict & Rule-Switching screen.
 *
 * Aurora Peaks visual craft:
 *  - Top Rule Banner pairs distinct shape, icon, color, and text for 100%
 *    colorblind safety: Amethyst pill + `#` icon for `BIGGER VALUE` ("Tap the
 *    GREATER NUMBER") and Amber rounded-square badge + maximize icon for
 *    `BIGGER SIZE` ("Tap the PHYSICALLY LARGER numeral").
 *  - Sculpted Aurora Peaks stage hosts two tactile side-by-side numeral cards
 *    (`LEFT` and `RIGHT`, `minHeight: 140`, firing on `onPressIn` with
 *    double-fire guard + Web Left/Right keyboard support).
 *  - One numeral renders HUGE (`fontSize: 58`) while the other renders TINY
 *    (`fontSize: 22`) — an unmistakable ~2.6x physical size ratio.
 */
import {
  Check,
  Flame,
  Hash,
  Maximize2,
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
  HUGE_FONT_SIZE,
  SCORING_VERSION,
  TINY_FONT_SIZE,
  computeSessionSummary,
  createInitialSizeClashState,
  meanOf,
  sideLabel,
  sizeClashReducer,
  type RoundFeedbackKind,
  type Side,
  type SizeClashRound,
  type SizeClashRule,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 260;
const MISS_FEEDBACK_MS = 460;

const STAGE_BG_WIDTH = 320;
const STAGE_BG_HEIGHT = 200;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface SizeClashScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Top Aurora Peaks Rule Banner: distinct pill shape, emblem, color, and cue text.
 *  - `BIGGER VALUE`: Amethyst rounded pill + `#` icon -> "Tap the GREATER NUMBER"
 *  - `BIGGER SIZE`:  Amber squared pill + maximize icon -> "Tap the PHYSICALLY LARGER numeral"
 */
function AuroraRuleBanner({
  rule,
  isRuleSwitch,
  compact = false,
  testIdKey,
  t,
}: {
  rule: SizeClashRule;
  isRuleSwitch: boolean;
  compact?: boolean;
  testIdKey: string;
  t: BrioTheme;
}) {
  const isValue = rule === 'value';
  const pillBg = isValue ? t.domains.flexibility.accent : t.amber;
  const pillLip = isValue ? t.domains.flexibility.lip : t.amberLip;
  const pillOn = isValue ? t.domains.flexibility.onAccent : t.amberOn;
  const cardBg = isValue ? t.domains.flexibility.soft : t.amberSoft;
  const cardBorder = isValue
    ? t.domains.flexibility.softBorder
    : hexAlpha(t.amber, t.dark ? 0.45 : 0.42);
  const promptColor = isValue ? t.domains.flexibility.softText : t.amberText;

  return (
    <View
      testID={testId(GAME_ID, testIdKey)}
      accessibilityRole="text"
      accessibilityLabel={
        isValue
          ? 'Rule BIGGER VALUE. Tap the greater number.'
          : 'Rule BIGGER SIZE. Tap the physically larger numeral.'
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
              borderRadius: isValue ? 999 : 10,
            },
          ]}>
          {isValue ? (
            <Hash size={17} color={pillOn} strokeWidth={2.8} />
          ) : (
            <Maximize2 size={16} color={pillOn} strokeWidth={2.7} />
          )}
          <Text
            style={[
              styles.rulePillLabel,
              { color: pillOn, fontFamily: BrioFonts.display },
            ]}>
            {isValue ? 'BIGGER VALUE' : 'BIGGER SIZE'}
          </Text>
        </View>

        {isRuleSwitch ? (
          <View
            testID={testId(
              GAME_ID,
              compact ? 'tutorial-rule-switch' : 'rule-switch-badge',
            )}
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
        {isValue
          ? 'Tap the GREATER NUMBER'
          : 'Tap the PHYSICALLY LARGER numeral'}
      </Text>
    </View>
  );
}

type CardTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Tactile sculpted numeral card (`minHeight: 140`, `onPressIn` + double-fire guard).
 * Renders the numeral at either HUGE (`fontSize: 58`) or TINY (`fontSize: 22`).
 */
function NumeralClashCard({
  side,
  value,
  isHuge,
  rule,
  tone,
  disabled,
  onPress,
  cardTestID,
  valueTestID,
  t,
}: {
  side: Side;
  value: number;
  isHuge: boolean;
  rule: SizeClashRule;
  tone: CardTone;
  disabled: boolean;
  onPress: (side: Side) => void;
  cardTestID: string;
  valueTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.45),
        lip: t.mintLip,
        ink: t.mintOn,
        tagBg: 'rgba(255, 255, 255, 0.22)',
        tagInk: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.45),
        lip: t.coralLip,
        ink: t.coralOn,
        tagBg: 'rgba(255, 255, 255, 0.22)',
        tagInk: t.coralOn,
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        ink: t.mintText,
        tagBg: hexAlpha(t.mint, 0.22),
        tagInk: t.mintText,
      };
    }

    const accentBorder =
      rule === 'value'
        ? t.domains.flexibility.softBorder
        : hexAlpha(t.amber, t.dark ? 0.5 : 0.48);

    return {
      bg: t.dark ? '#1B224B' : '#FFFDF9',
      border: accentBorder,
      lip: t.dark ? '#0B102B' : '#C9B8A3',
      ink: t.dark ? '#F8FAFF' : '#1E1B3A',
      tagBg: t.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(30, 27, 58, 0.07)',
      tagInk: t.dark ? 'rgba(226, 232, 255, 0.72)' : 'rgba(30, 27, 58, 0.58)',
    };
  }, [rule, t, tone]);

  return (
    <Pressable
      testID={cardTestID}
      accessibilityRole="button"
      accessibilityLabel={`${sideLabel(side)} card, number ${value}, ${isHuge ? 'large size' : 'small size'}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 4,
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
      style={styles.cardTouchWrap}>
      <Animated.View
        style={[
          styles.cardFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View style={styles.numeralSlot}>
          <Text
            testID={valueTestID}
            allowFontScaling={false}
            numberOfLines={1}
            style={[
              styles.numeralText,
              {
                fontSize: isHuge ? HUGE_FONT_SIZE : TINY_FONT_SIZE,
                lineHeight: isHuge ? 68 : 28,
                color: palette.ink,
                fontFamily: BrioFonts.display,
              },
            ]}>
            {value}
          </Text>
        </View>

        <View style={[styles.sideTag, { backgroundColor: palette.tagBg }]}>
          <Text
            style={[
              styles.sideTagText,
              { color: palette.tagInk, fontFamily: BrioFonts.monoBold },
            ]}>
            {side === 'left' ? 'LEFT' : 'RIGHT'}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Center Aurora Peaks stage hosting the two sculpted side-by-side numeral cards.
 */
function AuroraSizeClashStage({
  rule,
  leftValue,
  rightValue,
  largerSizeSide,
  disabled,
  chosenSide,
  expectedSide,
  feedbackKind,
  pointsEarned,
  onSelectSide,
  gradientPrefix,
  stageTestIdKey,
  cardsPrefix,
  compact = false,
  t,
}: {
  rule: SizeClashRule;
  leftValue: number;
  rightValue: number;
  largerSizeSide: Side;
  disabled: boolean;
  chosenSide: Side | null;
  expectedSide: Side | null;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  onSelectSide: (side: Side) => void;
  gradientPrefix: string;
  stageTestIdKey: string;
  cardsPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const auroraGradId = `${gradientPrefix}-aurora`;
  const dividerGradId = `${gradientPrefix}-divider`;

  const isValueRule = rule === 'value';
  const accentColor = isValueRule ? t.domains.flexibility.accent : t.amber;
  const accentLip = isValueRule ? t.domains.flexibility.lip : t.amberLip;

  const skyTop = t.dark ? '#11163A' : '#1E2554';
  const skyMid = t.dark ? '#1E2356' : '#313470';
  const skyLow = t.dark ? '#2E2A64' : '#4E3E82';
  const peakBack = t.dark ? '#181B45' : '#252659';
  const peakFront = t.dark ? '#101334' : '#1B1D47';

  const auroraStart = isValueRule ? '#A78BFA' : '#FBBF24';
  const auroraEnd = isValueRule ? '#38BDF8' : '#FB923C';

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

  const toneFor = (side: Side): CardTone => {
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
      testID={testId(GAME_ID, stageTestIdKey)}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyMid,
        },
      ]}>
      {/* Sculpted Aurora Peaks alpine backdrop behind the two cards */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${STAGE_BG_WIDTH} ${STAGE_BG_HEIGHT}`}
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
              <Stop offset="0%" stopColor={auroraStart} stopOpacity="0.16" />
              <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.88" />
              <Stop offset="100%" stopColor={auroraEnd} stopOpacity="0.2" />
            </LinearGradient>
          </Defs>

          <Rect
            x={0}
            y={0}
            width={STAGE_BG_WIDTH}
            height={STAGE_BG_HEIGHT}
            fill={`url(#${skyGradId})`}
          />

          <Circle cx={34} cy={20} r={1.2} fill="#FFFFFF" opacity={0.55} />
          <Circle cx={124} cy={16} r={1} fill="#FFFFFF" opacity={0.42} />
          <Circle cx={208} cy={22} r={1.3} fill="#FFFFFF" opacity={0.5} />
          <Circle cx={284} cy={18} r={1.1} fill="#FFFFFF" opacity={0.45} />

          <Path
            d="M 0 46 Q 80 12 160 42 T 320 30 L 320 68 Q 240 42 160 72 T 0 78 Z"
            fill={`url(#${auroraGradId})`}
          />

          <Path
            d="M 0 200 L 0 148 L 46 110 L 94 144 L 142 104 L 190 142 L 240 108 L 288 144 L 320 122 L 320 200 Z"
            fill={peakBack}
            opacity={0.72}
          />
          <Path
            d="M 0 200 L 0 166 L 62 134 L 122 166 L 160 140 L 210 164 L 266 132 L 320 162 L 320 200 Z"
            fill={peakFront}
            opacity={0.86}
          />

          {/* Luminous aurora meridian between the two cards */}
          <Line
            x1={160}
            y1={12}
            x2={160}
            y2={188}
            stroke={`url(#${dividerGradId})`}
            strokeWidth={2}
            strokeDasharray="5 4"
          />
          <Polygon
            points="160,92 166,100 160,108 154,100"
            fill={auroraStart}
            stroke="#FFFFFF"
            strokeWidth={1.2}
            opacity={0.92}
          />
        </Svg>
      </View>

      {/* Side-by-side tactile numeral clash cards (`minHeight: 140`) */}
      <View
        style={styles.cardsRow}
        testID={testId(GAME_ID, cardsPrefix)}>
        <NumeralClashCard
          side="left"
          value={leftValue}
          isHuge={largerSizeSide === 'left'}
          rule={rule}
          tone={toneFor('left')}
          disabled={disabled}
          onPress={onSelectSide}
          cardTestID={testId(GAME_ID, cardsPrefix, 'left')}
          valueTestID={testId(GAME_ID, cardsPrefix, 'left-value')}
          t={t}
        />
        <NumeralClashCard
          side="right"
          value={rightValue}
          isHuge={largerSizeSide === 'right'}
          rule={rule}
          tone={toneFor('right')}
          disabled={disabled}
          onPress={onSelectSide}
          cardTestID={testId(GAME_ID, cardsPrefix, 'right')}
          valueTestID={testId(GAME_ID, cardsPrefix, 'right-value')}
          t={t}
        />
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

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: BIGGER VALUE with giant `2` left vs tiny `9` right -> tap Right.
 *  - Step 1: BIGGER SIZE  with giant `2` left vs tiny `9` right -> tap Left.
 */
function SizeClashTutorial({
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
        rule: 'value' as SizeClashRule,
        isRuleSwitch: false,
        leftValue: 2,
        rightValue: 9,
        largerSizeSide: 'left' as Side,
        expected: 'right' as Side,
      };
    }
    return {
      rule: 'size' as SizeClashRule,
      isRuleSwitch: true,
      leftValue: 2,
      rightValue: 9,
      largerSizeSide: 'left' as Side,
      expected: 'left' as Side,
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
            'Spot on! On BIGGER VALUE rounds, ignore the giant font and tap the greater number (9).',
          actionLabel: 'Try BIGGER SIZE',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message:
          'Rule is BIGGER VALUE — 9 is greater than 2 even though 2 looks huge. Tap RIGHT.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message:
          'Sharp switch! Watch the top banner — rules flip between BIGGER VALUE and BIGGER SIZE.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message:
        'Rule flipped to BIGGER SIZE — tap the physically larger 2 on the LEFT.',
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

      <AuroraSizeClashStage
        rule={demo.rule}
        leftValue={demo.leftValue}
        rightValue={demo.rightValue}
        largerSizeSide={demo.largerSizeSide}
        disabled={Boolean(attempt?.correct)}
        chosenSide={attempt?.side ?? null}
        expectedSide={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={140}
        onSelectSide={handleTap}
        gradientPrefix={`tutorial-step-${step}`}
        stageTestIdKey="tutorial-stage"
        cardsPrefix="tutorial-cards"
        compact
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SizeClashScreen(props: SizeClashScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    sizeClashReducer,
    undefined,
    createInitialSizeClashState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof sizeClashReducer>[1]) => {
      const current = stateRef.current;
      const next = sizeClashReducer(current, action);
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

  const currentRound: SizeClashRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.96);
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
          numberMin: state.config.numberMin,
          numberMax: state.config.numberMax,
          closeGaps: state.config.closeGaps,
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
          valueRuleCorrect: state.stats.valueRuleCorrect,
          valueRuleTotal: state.stats.valueRuleTotal,
          sizeRuleCorrect: state.stats.sizeRuleCorrect,
          sizeRuleTotal: state.stats.sizeRuleTotal,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          sizeClashEffectMs: finalSummary.sizeClashEffectMs,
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
        <SizeClashTutorial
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
                    : currentRound.rule === 'value'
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

          {/* Sculpted Aurora Stage with two tactile side-by-side numeral cards */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraSizeClashStage
              rule={currentRound.rule}
              leftValue={currentRound.leftValue}
              rightValue={currentRound.rightValue}
              largerSizeSide={currentRound.largerSizeSide}
              disabled={state.phase !== 'playing' || state.paused}
              chosenSide={state.lastFeedback?.chosenSide ?? null}
              expectedSide={state.lastFeedback?.expectedSide ?? null}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              onSelectSide={handleSelectSide}
              gradientPrefix="play-stage"
              stageTestIdKey="stage-frame"
              cardsPrefix="cards"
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
          {summary.sizeClashEffectMs !== null ? (
            <StatRow
              label="Clash effect"
              value={`${summary.sizeClashEffectMs >= 0 ? '+' : ''}${summary.sizeClashEffectMs} ms`}
              testID={testId(GAME_ID, 'result-clash-effect')}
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
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 18,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    paddingHorizontal: 12,
    paddingVertical: 14,
    borderRadius: 18,
  },
  cardsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
  },
  cardTouchWrap: {
    flex: 1,
    minHeight: 140,
  },
  cardFace: {
    flex: 1,
    minHeight: 140,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 5,
    paddingHorizontal: 10,
    paddingTop: 14,
    paddingBottom: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  numeralSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 84,
  },
  numeralText: {
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  sideTag: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  sideTagText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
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
});
