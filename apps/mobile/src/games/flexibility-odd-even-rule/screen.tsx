/**
 * Parity Flip — Monsell/Meiran Bivalent Numerical Task-Switching screen.
 *
 * Aurora Peaks visual craft:
 *  - Top Rule Banner pairs distinct color, icon, border style, and text for
 *    colorblind accessibility:
 *      • `'magnitude'`: Amber solid-border badge (`⚖ SIZE vs 50`)
 *      • `'parity'`: Violet dashed-border badge (`◒ ODD / EVEN`)
 *    plus a `SWITCH` chip whenever the rule flips from the prior trial.
 *  - Sculpted SVG Aurora Peaks Numeral Stage frames a crisp 2-digit number
 *    (`11..99`, never `50`, `tabular-nums`) inside a rule-matched border.
 *  - Wide 3D tactile dual-labeled bivalent paddles (`< 50 / ODD` and `> 50 / EVEN`,
 *    `minHeight: Math.max(MIN_TOUCH_TARGET, 66)`) illuminate the active rule's
 *    label, fire on `onPressIn` with double-fire guard, and support Web
 *    `ArrowLeft`/`ArrowRight`/`A`/`D` shortcuts.
 */
import { Check, Flame, Timer, X } from 'lucide-react-native';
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
  STAGE_VIEWBOX_HEIGHT,
  STAGE_VIEWBOX_WIDTH,
  computeSessionSummary,
  createInitialParityFlipState,
  meanOf,
  parityFlipReducer,
  ruleTitle,
  sideLabel,
  type ParityFlipRound,
  type ParityFlipRule,
  type RoundFeedbackKind,
  type Side,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 250;
const MISS_FEEDBACK_MS = 450;
const PADDLE_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 66);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface ParityFlipScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Colorblind-safe geometric emblem for the active rule:
 *  - `'magnitude'`: balanced beam scale icon (`⚖`)
 *  - `'parity'`: split half-filled disc (`◒`)
 */
function RuleGlyphIcon({
  rule,
  color,
}: {
  rule: ParityFlipRule;
  color: string;
}) {
  if (rule === 'magnitude') {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Line
          x1={12}
          y1={4}
          x2={12}
          y2={19}
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <Line
          x1={5}
          y1={8}
          x2={19}
          y2={8}
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <Path
          d="M 5 8 L 2.5 14 L 7.5 14 Z"
          fill={hexAlpha(color, 0.25)}
          stroke={color}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <Path
          d="M 19 8 L 16.5 14 L 21.5 14 Z"
          fill={hexAlpha(color, 0.25)}
          stroke={color}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <Line
          x1={8}
          y1={19}
          x2={16}
          y2={19}
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Circle
        cx={12}
        cy={12}
        r={9}
        fill="none"
        stroke={color}
        strokeWidth={2.1}
        strokeDasharray="3.2 2"
      />
      <Path d="M 3.5 12 A 8.5 8.5 0 0 0 20.5 12 Z" fill={color} opacity={0.92} />
    </Svg>
  );
}

/**
 * Top Aurora Peaks Rule Banner:
 *  - `'magnitude'`: Amber solid-border badge (`⚖ SIZE vs 50`)
 *  - `'parity'`: Violet dashed-border badge (`◒ ODD / EVEN`)
 *  - Displays a crisp `SWITCH` chip whenever the rule flips.
 */
function AuroraRuleBanner({
  rule,
  isRuleSwitch,
  compact = false,
  testIdKey,
  t,
}: {
  rule: ParityFlipRule;
  isRuleSwitch: boolean;
  compact?: boolean;
  testIdKey: string;
  t: BrioTheme;
}) {
  const isParity = rule === 'parity';
  const pillBg = isParity ? t.violet : t.amber;
  const pillLip = isParity ? t.violetLip : t.amberLip;
  const pillOn = isParity ? '#FFFFFF' : t.amberOn;
  const cardBg = isParity ? t.violetSoft : t.amberSoft;
  const cardBorder = isParity
    ? hexAlpha(t.violet, t.dark ? 0.65 : 0.56)
    : hexAlpha(t.amber, t.dark ? 0.62 : 0.55);

  const badgeLabel = isParity ? '◒ ODD / EVEN' : '⚖ SIZE vs 50';

  return (
    <View
      testID={testId(GAME_ID, testIdKey)}
      accessibilityRole="text"
      accessibilityLabel={
        isRuleSwitch
          ? `Rule switched to ${ruleTitle(rule)}`
          : `Active rule ${ruleTitle(rule)}`
      }
      style={[
        styles.ruleBanner,
        compact ? styles.ruleBannerCompact : null,
        {
          backgroundColor: cardBg,
          borderColor: cardBorder,
          borderBottomColor: pillLip,
          borderStyle: isParity ? 'dashed' : 'solid',
        },
      ]}>
      <View style={styles.ruleBannerRow}>
        <View
          style={[
            styles.rulePill,
            {
              backgroundColor: pillBg,
              borderBottomColor: pillLip,
              borderRadius: isParity ? 10 : 999,
            },
          ]}>
          <RuleGlyphIcon rule={rule} color={pillOn} />
          <Text
            style={[
              styles.rulePillLabel,
              compact ? styles.rulePillLabelCompact : null,
              { color: pillOn, fontFamily: BrioFonts.display },
            ]}>
            {badgeLabel}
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
                borderColor: hexAlpha('#FFFFFF', 0.48),
              },
            ]}>
            <View style={styles.switchDiamondPip} />
            <Text
              style={[
                styles.switchChipText,
                { color: t.coralOn, fontFamily: BrioFonts.display },
              ]}>
              SWITCH
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Sculpted SVG Aurora Peaks Numeral Stage:
 * Amber solid-framed alpine glow for `'magnitude'` (`SIZE vs 50`),
 * Violet dashed-framed aurora glow for `'parity'` (`ODD / EVEN`),
 * centering a crisp tabular 2-digit numeral.
 */
function AuroraNumeralStage({
  rule,
  value,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  rule: ParityFlipRule;
  value: number;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const auroraGradId = `${gradientPrefix}-aurora`;
  const cardGradId = `${gradientPrefix}-card`;

  const isParity = rule === 'parity';
  const accentColor = isParity ? t.violet : t.amber;
  const accentLip = isParity ? t.violetLip : t.amberLip;

  const skyTop = isParity
    ? t.dark
      ? '#161136'
      : '#231A52'
    : t.dark
      ? '#24170E'
      : '#382313';
  const skyMid = isParity
    ? t.dark
      ? '#241B52'
      : '#362773'
    : t.dark
      ? '#382210'
      : '#523217';
  const skyLow = isParity
    ? t.dark
      ? '#31236B'
      : '#47338F'
    : t.dark
      ? '#4C2E14'
      : '#6D431D';

  const peakBack = isParity ? '#1C1442' : '#2B1A0D';
  const peakFront = isParity ? '#120D2D' : '#1E1208';
  const auroraStart = isParity ? '#A78BFA' : '#FBBF24';
  const auroraEnd = isParity ? '#38BDF8' : '#FB923C';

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

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'stage-frame')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderStyle: isParity ? 'dashed' : 'solid',
          backgroundColor: skyMid,
        },
      ]}>
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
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
              <Stop offset="0%" stopColor={auroraStart} stopOpacity="0.08" />
              <Stop offset="45%" stopColor={auroraStart} stopOpacity="0.46" />
              <Stop offset="80%" stopColor={auroraEnd} stopOpacity="0.34" />
              <Stop offset="100%" stopColor={auroraEnd} stopOpacity="0.06" />
            </LinearGradient>
            <LinearGradient id={cardGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="rgba(16, 18, 40, 0.72)" />
              <Stop offset="100%" stopColor="rgba(10, 12, 28, 0.88)" />
            </LinearGradient>
          </Defs>

          {/* Aurora sky backdrop */}
          <Rect
            x={0}
            y={0}
            width={STAGE_VIEWBOX_WIDTH}
            height={STAGE_VIEWBOX_HEIGHT}
            fill={`url(#${skyGradId})`}
          />

          {/* Subtle starfield */}
          <Circle cx={28} cy={22} r={1.2} fill="#FFFFFF" opacity={0.55} />
          <Circle cx={94} cy={16} r={1} fill="#FFFFFF" opacity={0.42} />
          <Circle cx={208} cy={20} r={1.3} fill="#FFFFFF" opacity={0.52} />
          <Circle cx={272} cy={24} r={1.1} fill="#FFFFFF" opacity={0.46} />
          <Circle cx={48} cy={46} r={0.9} fill="#FFFFFF" opacity={0.35} />
          <Circle cx={252} cy={44} r={0.9} fill="#FFFFFF" opacity={0.35} />

          {/* Flowing Aurora ribbon */}
          <Path
            d="M 0 46 Q 75 12 150 42 T 300 32 L 300 72 Q 225 46 150 74 T 0 82 Z"
            fill={`url(#${auroraGradId})`}
          />

          {/* Alpine peak silhouettes */}
          <Path
            d="M 0 188 L 0 144 L 46 108 L 90 138 L 132 102 L 176 134 L 220 104 L 266 136 L 300 118 L 300 188 Z"
            fill={peakBack}
            opacity={0.74}
          />
          <Path
            d="M 0 188 L 0 156 L 56 128 L 114 158 L 150 134 L 196 156 L 248 126 L 300 154 L 300 188 Z"
            fill={peakFront}
            opacity={0.86}
          />

          {/* Sculpted central numeral plaque */}
          <Rect
            x={72}
            y={28}
            width={156}
            height={132}
            rx={isParity ? 18 : 26}
            fill={`url(#${cardGradId})`}
            stroke={auroraStart}
            strokeWidth={2.4}
            strokeDasharray={isParity ? '7 4.5' : undefined}
          />
          <Rect
            x={80}
            y={36}
            width={140}
            height={116}
            rx={isParity ? 12 : 20}
            fill="none"
            stroke="rgba(255, 255, 255, 0.22)"
            strokeWidth={1.1}
          />
        </Svg>
      </View>

      {/* Crisp tabular 2-digit stimulus numeral */}
      <View style={styles.numeralCenterWrap}>
        <Text
          testID={testId(GAME_ID, compact ? 'tutorial-stimulus' : 'stimulus-number')}
          accessibilityRole="text"
          accessibilityLabel={`Number ${value}`}
          style={[
            styles.stimulusNumeral,
            compact ? styles.stimulusNumeralCompact : null,
            { fontFamily: BrioFonts.monoBold },
          ]}>
          {String(value)}
        </Text>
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
            <Text
              style={[
                styles.feedbackPillText,
                { fontFamily: BrioFonts.monoBold },
              ]}>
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
 * Wide tactile 3D dual-labeled bivalent paddle (`minHeight: Math.max(MIN_TOUCH_TARGET, 66)`):
 *  - Left paddle: `< 50` / `ODD`
 *  - Right paddle: `> 50` / `EVEN`
 * Illuminates the label belonging to the currently active rule.
 */
function BivalentPaddleButton({
  side,
  activeRule,
  onPress,
  disabled,
  tone = 'idle',
  testID: buttonTestID,
  t,
}: {
  side: Side;
  activeRule: ParityFlipRule;
  onPress: (side: Side) => void;
  disabled: boolean;
  tone?: PaddleTone;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const magnitudeText = side === 'left' ? '< 50' : '> 50';
  const parityText = side === 'left' ? 'ODD' : 'EVEN';
  const magnitudeActive = activeRule === 'magnitude';
  const parityActive = activeRule === 'parity';

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.mintLip,
        activeBg: 'rgba(255, 255, 255, 0.22)',
        activeInk: t.mintOn,
        inactiveInk: 'rgba(255, 255, 255, 0.72)',
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.coralLip,
        activeBg: 'rgba(255, 255, 255, 0.22)',
        activeInk: t.coralOn,
        inactiveInk: 'rgba(255, 255, 255, 0.72)',
      };
    }
    if (tone === 'hint') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        lip: t.mintLip,
        activeBg: hexAlpha(t.mint, 0.16),
        activeInk: t.mintText,
        inactiveInk: t.inkMuted,
      };
    }
    const isParity = activeRule === 'parity';
    const ruleAccent = isParity ? t.violet : t.amber;
    const ruleText = isParity ? t.violetText : t.amberText;
    const ruleSoft = isParity ? t.violetSoft : t.amberSoft;
    return {
      bg: t.dark ? '#182442' : '#FFFDF9',
      border: hexAlpha(ruleAccent, t.dark ? 0.54 : 0.46),
      lip: t.dark ? '#091026' : '#CAB8A4',
      activeBg: ruleSoft,
      activeInk: ruleText,
      inactiveInk: t.inkMuted,
    };
  }, [activeRule, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`${sideLabel(side)} paddle: ${magnitudeText} or ${parityText}`}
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
            borderStyle: activeRule === 'parity' && tone === 'idle' ? 'dashed' : 'solid',
            transform: [{ translateY: pressY }],
          },
        ]}>
        <View
          style={[
            styles.paddleLabelPill,
            magnitudeActive
              ? { backgroundColor: palette.activeBg }
              : styles.paddleLabelPillInactive,
          ]}>
          <Text
            style={[
              magnitudeActive
                ? styles.paddlePrimaryLabel
                : styles.paddleSecondaryLabel,
              {
                color: magnitudeActive ? palette.activeInk : palette.inactiveInk,
                fontFamily: magnitudeActive
                  ? BrioFonts.display
                  : BrioFonts.semibold,
              },
            ]}>
            {magnitudeText}
          </Text>
        </View>

        <View
          style={[
            styles.paddleLabelPill,
            parityActive
              ? { backgroundColor: palette.activeBg }
              : styles.paddleLabelPillInactive,
          ]}>
          <Text
            style={[
              parityActive
                ? styles.paddlePrimaryLabel
                : styles.paddleSecondaryLabel,
              {
                color: parityActive ? palette.activeInk : palette.inactiveInk,
                fontFamily: parityActive
                  ? BrioFonts.display
                  : BrioFonts.semibold,
              },
            ]}>
            {parityText}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Shared dual-labeled bivalent paddle row below the Aurora numeral stage.
 */
function ParityPaddleDeck({
  activeRule,
  onSelectSide,
  disabled,
  chosenSide,
  expectedSide,
  feedbackKind,
  testIdPrefix,
  t,
}: {
  activeRule: ParityFlipRule;
  onSelectSide: (side: Side) => void;
  disabled: boolean;
  chosenSide: Side | null;
  expectedSide: Side | null;
  feedbackKind: RoundFeedbackKind | null;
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
    <View style={styles.paddleDeck} testID={testId(GAME_ID, testIdPrefix)}>
      <BivalentPaddleButton
        side="left"
        activeRule={activeRule}
        onPress={onSelectSide}
        disabled={disabled}
        tone={toneFor('left')}
        testID={testId(GAME_ID, testIdPrefix, 'left')}
        t={t}
      />
      <BivalentPaddleButton
        side="right"
        activeRule={activeRule}
        onPress={onSelectSide}
        disabled={disabled}
        tone={toneFor('right')}
        testID={testId(GAME_ID, testIdPrefix, 'right')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: `SIZE vs 50` with `24` -> tap Left (`< 50 / ODD`).
 *  - Step 1: `ODD / EVEN` with `24` (same incongruent number!) -> tap Right (`> 50 / EVEN`).
 */
function ParityFlipTutorial({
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
        rule: 'magnitude' as ParityFlipRule,
        isRuleSwitch: false,
        value: 24,
        expected: 'left' as Side,
      };
    }
    return {
      rule: 'parity' as ParityFlipRule,
      isRuleSwitch: true,
      value: 24,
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
          message: 'Correct! 24 is less than 50, so it maps to the Left paddle.',
          actionLabel: 'Try ODD / EVEN',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Rule is SIZE vs 50 — 24 is less than 50, so tap Left (< 50).',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Sharp flip! Same 24, now EVEN on the Right paddle.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Rule flipped to ODD / EVEN — 24 is even, so tap Right (EVEN).',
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

      <AuroraNumeralStage
        rule={demo.rule}
        value={demo.value}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={155}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <ParityPaddleDeck
        activeRule={demo.rule}
        onSelectSide={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenSide={attempt?.side ?? null}
        expectedSide={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        testIdPrefix="tutorial-paddles"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function ParityFlipScreen(props: ParityFlipScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    parityFlipReducer,
    undefined,
    createInitialParityFlipState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof parityFlipReducer>[1]) => {
      const current = stateRef.current;
      const next = parityFlipReducer(current, action);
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

  const currentRound: ParityFlipRound | null =
    state.rounds[state.roundIndex] ?? null;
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
    () =>
      computeSessionSummary(state.stats, state.config, state.forcedNormalized),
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
          switchRate: state.config.switchRate,
          incongruentRate: state.config.incongruentRate,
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
          switchCorrect: state.stats.switchCorrect,
          switchTotal: state.stats.switchTotal,
          switchAccuracy: finalSummary.switchAccuracy,
          stayCorrect: state.stats.stayCorrect,
          stayTotal: state.stats.stayTotal,
          stayAccuracy: finalSummary.stayAccuracy,
          congruentCorrect: state.stats.congruentCorrect,
          congruentTotal: state.stats.congruentTotal,
          congruentAccuracy: finalSummary.congruentAccuracy,
          incongruentCorrect: state.stats.incongruentCorrect,
          incongruentTotal: state.stats.incongruentTotal,
          incongruentAccuracy: finalSummary.incongruentAccuracy,
          magnitudeCorrect: state.stats.magnitudeCorrect,
          magnitudeTotal: state.stats.magnitudeTotal,
          parityCorrect: state.stats.parityCorrect,
          parityTotal: state.stats.parityTotal,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          switchCostMs: finalSummary.switchCostMs,
          incongruencyCostMs: finalSummary.incongruencyCostMs,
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
      liveAudioHaptics.feedback(
        next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong',
      );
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
        <ParityFlipTutorial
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
                    : currentRound.rule === 'parity'
                      ? t.violet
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

          {/* Sculpted SVG Aurora Peaks Numeral Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraNumeralStage
              rule={currentRound.rule}
              value={currentRound.value}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-stage"
              t={t}
            />
          </Animated.View>

          {/* Shared Dual-Labeled Bivalent Paddles */}
          <ParityPaddleDeck
            activeRule={currentRound.rule}
            onSelectSide={handleSelectSide}
            disabled={state.phase !== 'playing' || state.paused}
            chosenSide={state.lastFeedback?.chosenSide ?? null}
            expectedSide={state.lastFeedback?.expectedSide ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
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
          {summary.switchCostMs !== null ? (
            <StatRow
              label="Switch cost"
              value={`${summary.switchCostMs >= 0 ? '+' : ''}${summary.switchCostMs} ms`}
              testID={testId(GAME_ID, 'result-switch-cost')}
            />
          ) : null}
          {summary.incongruencyCostMs !== null ? (
            <StatRow
              label="Incongruency cost"
              value={`${summary.incongruencyCostMs >= 0 ? '+' : ''}${summary.incongruencyCostMs} ms`}
              testID={testId(GAME_ID, 'result-incongruency-cost')}
            />
          ) : null}
          {summary.switchAccuracy !== null ? (
            <StatRow
              label="Switch accuracy"
              value={`${Math.round(summary.switchAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-switch-accuracy')}
            />
          ) : null}
          {summary.incongruentAccuracy !== null ? (
            <StatRow
              label="Incongruent accuracy"
              value={`${Math.round(summary.incongruentAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-incongruent-accuracy')}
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
    borderWidth: 1.8,
    borderBottomWidth: 3.5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  ruleBannerCompact: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 15,
  },
  ruleBannerRow: {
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
    paddingVertical: 6,
    borderBottomWidth: 2.5,
  },
  rulePillLabel: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  rulePillLabelCompact: {
    fontSize: 13.5,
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
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageFrameCompact: {
    maxHeight: 162,
    borderRadius: 18,
  },
  numeralCenterWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stimulusNumeral: {
    fontSize: 68,
    lineHeight: 74,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 1.5,
    fontVariant: ['tabular-nums'],
  },
  stimulusNumeralCompact: {
    fontSize: 54,
    lineHeight: 60,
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
    minHeight: PADDLE_MIN_HEIGHT,
  },
  paddleFace: {
    flex: 1,
    minHeight: PADDLE_MIN_HEIGHT,
    borderRadius: 18,
    borderWidth: 1.6,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  paddleLabelPill: {
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: 999,
    minWidth: 74,
    alignItems: 'center',
  },
  paddleLabelPillInactive: {
    backgroundColor: 'transparent',
  },
  paddlePrimaryLabel: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: 0.7,
    fontVariant: ['tabular-nums'],
  },
  paddleSecondaryLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 0.5,
    fontVariant: ['tabular-nums'],
  },
});
