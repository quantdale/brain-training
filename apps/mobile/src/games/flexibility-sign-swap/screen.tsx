/**
 * Operator Flip — Mental Arithmetic Operator-Remapping Inhibition screen
 * (`flexibility-sign-swap`).
 *
 *  - Sculpted Aurora Peaks Stage with Top Rule Plaque:
 *      • Colorblind-safe badge + bold mapping pill (`NORMAL SIGNS`,
 *        `SWAP: + MEANS −`, `SWAP: − MEANS +`, `SWAP: + MEANS ×`,
 *        `FULL FLIP: + ↔ −`).
 *      • Center arithmetic equation with highlighted operator chip.
 *  - Below stage: 2×2 grid of 4 distinct positive-integer answer keycaps
 *    (`minHeight: 58`, `onPressIn` with double-fire guard).
 *  - Tracks `swapAccuracy`, `literalTrapCount`, and `switchCostMs` and surfaces
 *    them in `<GameResults>` alongside a 7-level `2-up-1-down` adaptive
 *    staircase via `@/sdk/adaptive`.
 */
import {
  ArrowLeftRight,
  Check,
  Equal,
  Flame,
  Minus,
  Plus,
  Sparkles,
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
  Defs,
  LinearGradient,
  Path,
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
  RULE_DESCRIPTORS,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialSignSwapState,
  meanOf,
  operatorGlyph,
  signSwapReducer,
  type ArithmeticOperator,
  type RoundFeedbackKind,
  type SignSwapRound,
  type SignSwapRuleId,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 280;
const MISS_FEEDBACK_MS = 560;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface OperatorFlipScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

interface RuleVisualStyle {
  readonly accent: string;
  readonly lip: string;
  readonly soft: string;
  readonly softBorder: string;
  readonly softText: string;
  readonly onAccent: string;
}

function ruleVisualFor(ruleId: SignSwapRuleId, t: BrioTheme): RuleVisualStyle {
  switch (ruleId) {
    case 'normal':
      return t.domains.speed;
    case 'plus-to-minus':
      return t.domains.flexibility;
    case 'minus-to-plus':
      return t.domains.math;
    case 'plus-to-times':
      return {
        accent: t.amber,
        lip: t.amberLip,
        soft: t.amberSoft,
        softBorder: hexAlpha(t.amber, 0.45),
        softText: t.amberText,
        onAccent: t.amberOn,
      };
    case 'full-flip':
      return {
        accent: t.coral,
        lip: t.coralLip,
        soft: t.coralSoft,
        softBorder: hexAlpha(t.coral, 0.48),
        softText: t.coralText,
        onAccent: t.coralOn,
      };
  }
}

function RuleBadgeIcon({ ruleId, color }: { ruleId: SignSwapRuleId; color: string }) {
  switch (ruleId) {
    case 'normal':
      return <Equal size={14} color={color} strokeWidth={2.8} />;
    case 'plus-to-minus':
      return <Minus size={14} color={color} strokeWidth={3} />;
    case 'minus-to-plus':
      return <Plus size={14} color={color} strokeWidth={3} />;
    case 'plus-to-times':
      return <Sparkles size={14} color={color} strokeWidth={2.6} />;
    case 'full-flip':
      return <ArrowLeftRight size={14} color={color} strokeWidth={2.8} />;
  }
}

/**
 * Sculpted Aurora Peaks Rule Plaque + Arithmetic Equation Stage.
 * Uses unique `gradientPrefix` so live stage and tutorial never share SVG ids.
 */
function AuroraSignSwapStage({
  ruleId,
  left,
  right,
  displayedOperator,
  isRuleSwitch,
  feedbackKind,
  fellForLiteralTrap,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  ruleId: SignSwapRuleId;
  left: number;
  right: number;
  displayedOperator: ArithmeticOperator;
  isRuleSwitch: boolean;
  feedbackKind: RoundFeedbackKind | null;
  fellForLiteralTrap?: boolean;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const descriptor = RULE_DESCRIPTORS[ruleId];
  const ruleStyle = ruleVisualFor(ruleId, t);

  const skyGradId = `${gradientPrefix}-sky`;
  const auroraTopId = `${gradientPrefix}-aurora-top`;
  const auroraLowId = `${gradientPrefix}-aurora-low`;

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : ruleStyle.accent;

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : ruleStyle.lip;

  const skyTop = t.dark ? '#11163A' : '#EFE9FA';
  const skyMid = t.dark ? '#162049' : '#E9EFF9';
  const skyLow = t.dark ? '#122645' : '#DEF0F4';
  const peakBack = t.dark ? '#1B2556' : '#C3BCE2';
  const peakFront = t.dark ? '#0E1838' : '#A9CAD8';

  const opGlyph = operatorGlyph(displayedOperator);
  const operatorIsSwapped =
    (ruleId === 'plus-to-minus' && displayedOperator === '+') ||
    (ruleId === 'minus-to-plus' && displayedOperator === '-') ||
    (ruleId === 'plus-to-times' && displayedOperator === '+') ||
    (ruleId === 'full-flip' && (displayedOperator === '+' || displayedOperator === '-'));

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-aurora-stage' : 'aurora-stage')}
      style={[
        styles.auroraFrame,
        compact ? styles.auroraFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: skyMid,
        },
      ]}>
      {/* Painted Aurora Peaks atmospheric backdrop */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 320 220"
          preserveAspectRatio="xMidYMid slice">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="55%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
            <LinearGradient id={auroraTopId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor={ruleStyle.accent} stopOpacity={t.dark ? 0.34 : 0.2} />
              <Stop offset="55%" stopColor="#C084FC" stopOpacity={t.dark ? 0.2 : 0.12} />
              <Stop offset="100%" stopColor={ruleStyle.accent} stopOpacity={t.dark ? 0.28 : 0.18} />
            </LinearGradient>
            <LinearGradient id={auroraLowId} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#0EA5B7" stopOpacity={t.dark ? 0.22 : 0.14} />
              <Stop offset="55%" stopColor="#2DD4BF" stopOpacity={t.dark ? 0.16 : 0.1} />
              <Stop offset="100%" stopColor="#6D42CC" stopOpacity={t.dark ? 0.24 : 0.14} />
            </LinearGradient>
          </Defs>

          <Rect x={0} y={0} width={320} height={220} fill={`url(#${skyGradId})`} />

          {/* Aurora Borealis ribbons */}
          <Path
            d="M 0 32 Q 86 8 164 36 T 320 22 L 320 74 Q 234 90 156 64 T 0 80 Z"
            fill={`url(#${auroraTopId})`}
          />
          <Path
            d="M 0 124 Q 98 106 180 132 T 320 118 L 320 172 Q 222 186 142 162 T 0 178 Z"
            fill={`url(#${auroraLowId})`}
          />

          {/* Distant Aurora mountain peaks */}
          <Path
            d="M 0 202 L 46 172 L 94 194 L 148 164 L 204 192 L 260 170 L 320 198 L 320 220 L 0 220 Z"
            fill={peakBack}
            opacity={t.dark ? 0.45 : 0.34}
          />
          <Path
            d="M 0 212 L 70 184 L 128 204 L 190 180 L 248 202 L 296 184 L 320 202 L 320 220 L 0 220 Z"
            fill={peakFront}
            opacity={t.dark ? 0.56 : 0.32}
          />
        </Svg>
      </View>

      {/* Top Aurora Peaks Rule Plaque */}
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-rule-plaque' : 'rule-plaque')}
        accessibilityLabel={`${descriptor.badgeLabel}. ${descriptor.shortRule}`}
        style={[
          styles.rulePlaque,
          compact ? styles.rulePlaqueCompact : null,
          {
            backgroundColor: t.dark
              ? 'rgba(18, 26, 62, 0.88)'
              : 'rgba(255, 253, 249, 0.92)',
            borderColor: ruleStyle.accent,
            borderBottomColor: ruleStyle.lip,
          },
        ]}>
        <View style={styles.rulePlaqueHeader}>
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-rule-badge' : 'rule-badge')}
            style={[
              styles.ruleBadge,
              {
                backgroundColor: ruleStyle.accent,
              },
            ]}>
            <RuleBadgeIcon ruleId={ruleId} color={ruleStyle.onAccent} />
            <Text
              style={[
                styles.ruleBadgeText,
                {
                  color: ruleStyle.onAccent,
                  fontFamily: BrioFonts.display,
                },
              ]}>
              {descriptor.badgeLabel}
            </Text>
          </View>

          {isRuleSwitch ? (
            <View
              testID={testId(GAME_ID, 'rule-switch-pill')}
              style={[
                styles.switchAlertPill,
                {
                  backgroundColor: t.amberSoft,
                  borderColor: hexAlpha(t.amber, 0.6),
                },
              ]}>
              <Text
                style={[
                  styles.switchAlertText,
                  { color: t.amberText, fontFamily: BrioFonts.display },
                ]}>
                NEW RULE
              </Text>
            </View>
          ) : null}
        </View>

        <View
          testID={testId(GAME_ID, compact ? 'tutorial-mapping-pill' : 'mapping-pill')}
          style={[
            styles.mappingPill,
            {
              backgroundColor: ruleStyle.soft,
              borderColor: ruleStyle.softBorder,
            },
          ]}>
          <Text
            style={[
              styles.mappingPillText,
              {
                color: ruleStyle.softText,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {descriptor.mappingPill}
          </Text>
        </View>
      </View>

      {/* Center Arithmetic Equation Card */}
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-equation' : 'equation')}
        accessibilityLabel={`${left} ${opGlyph} ${right} equals question mark`}
        style={[
          styles.equationCard,
          compact ? styles.equationCardCompact : null,
          {
            backgroundColor:
              feedbackKind === 'correct'
                ? t.mintSoft
                : feedbackKind === 'wrong' || feedbackKind === 'timeout'
                  ? t.coralSoft
                  : t.dark
                    ? 'rgba(20, 30, 68, 0.92)'
                    : '#FFFDF9',
            borderColor: frameBorderColor,
            borderBottomColor: frameLipColor,
          },
        ]}>
        <Text
          style={[
            styles.operandText,
            compact ? styles.operandTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.monoBold },
          ]}>
          {left}
        </Text>

        <View
          style={[
            styles.operatorChip,
            compact ? styles.operatorChipCompact : null,
            {
              backgroundColor: operatorIsSwapped ? ruleStyle.accent : ruleStyle.soft,
              borderColor: operatorIsSwapped ? ruleStyle.lip : ruleStyle.softBorder,
            },
          ]}>
          <Text
            style={[
              styles.operatorGlyphText,
              compact ? styles.operatorGlyphTextCompact : null,
              {
                color: operatorIsSwapped ? ruleStyle.onAccent : ruleStyle.softText,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {opGlyph}
          </Text>
        </View>

        <Text
          style={[
            styles.operandText,
            compact ? styles.operandTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.monoBold },
          ]}>
          {right}
        </Text>

        <Text
          style={[
            styles.equalsText,
            compact ? styles.equalsTextCompact : null,
            { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
          ]}>
          = ?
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
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0}`
                : feedbackKind === 'timeout'
                  ? "TIME'S UP"
                  : fellForLiteralTrap
                    ? 'LITERAL TRAP'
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
 * Tactile 3D integer answer keycap (`minHeight: 58`, `onPressIn` with double-fire guard).
 */
function AnswerKeycap({
  value,
  onPress,
  disabled,
  tone = 'idle',
  accentColor,
  lipColor,
  testID: buttonTestID,
  t,
}: {
  value: number;
  onPress: (value: number) => void;
  disabled: boolean;
  tone?: KeycapFeedbackTone;
  accentColor: string;
  lipColor: string;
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
        ink: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.35),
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
    return {
      bg: t.dark ? '#18244E' : '#FFFDF9',
      border: hexAlpha(accentColor, t.dark ? 0.48 : 0.34),
      lip: t.dark ? '#0A112A' : lipColor,
      ink: t.ink,
    };
  }, [accentColor, lipColor, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Answer ${value}`}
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
        onPress(value);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(value);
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
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        <Text
          style={[
            styles.keycapText,
            {
              color: palette.ink,
              fontFamily: BrioFonts.monoBold,
            },
          ]}>
          {value}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2×2 grid of 4 distinct integer answer keycaps (`minHeight: 58`).
 */
function AnswerKeycapGrid({
  choices,
  ruleId,
  onAnswer,
  disabled,
  chosenAnswer,
  expectedAnswer,
  feedbackKind,
  containerTestIdSegment,
  choiceTestIdSegment,
  t,
}: {
  choices: readonly number[];
  ruleId: SignSwapRuleId;
  onAnswer: (choice: number) => void;
  disabled: boolean;
  chosenAnswer: number | null;
  expectedAnswer: number | null;
  feedbackKind: RoundFeedbackKind | null;
  containerTestIdSegment: string;
  choiceTestIdSegment: string;
  t: BrioTheme;
}) {
  const ruleStyle = ruleVisualFor(ruleId, t);

  const toneFor = (value: number): KeycapFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return value === chosenAnswer ? 'correct' : 'idle';
    }
    if (value === chosenAnswer) return 'wrong';
    if (value === expectedAnswer) return 'hint';
    return 'idle';
  };

  const topRow = choices.slice(0, 2);
  const bottomRow = choices.slice(2, 4);

  return (
    <View style={styles.keycapGrid} testID={testId(GAME_ID, containerTestIdSegment)}>
      <View style={styles.keycapRow}>
        {topRow.map((value) => (
          <AnswerKeycap
            key={value}
            value={value}
            onPress={onAnswer}
            disabled={disabled}
            tone={toneFor(value)}
            accentColor={ruleStyle.accent}
            lipColor={ruleStyle.lip}
            testID={testId(GAME_ID, choiceTestIdSegment, String(value))}
            t={t}
          />
        ))}
      </View>
      <View style={styles.keycapRow}>
        {bottomRow.map((value) => (
          <AnswerKeycap
            key={value}
            value={value}
            onPress={onAnswer}
            disabled={disabled}
            tone={toneFor(value)}
            accentColor={ruleStyle.accent}
            lipColor={ruleStyle.lip}
            testID={testId(GAME_ID, choiceTestIdSegment, String(value))}
            t={t}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: `SWAP: + MEANS −` on `9 + 4 = ?` -> `5`
 *  - Step 1: `SWAP: + MEANS ×` on `6 + 3 = ?` -> `18`
 */
function OperatorFlipTutorial({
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
    choice: number;
    correct: boolean;
    fellForTrap: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        ruleId: 'plus-to-minus' as SignSwapRuleId,
        left: 9,
        right: 4,
        displayedOperator: '+' as ArithmeticOperator,
        expected: 5,
        literalTrap: 13,
        choices: [5, 13, 6, 4] as readonly number[],
        prompt: 'Rule: + means −. Solve 9 + 4 using subtraction.',
      };
    }
    return {
      ruleId: 'plus-to-times' as SignSwapRuleId,
      left: 6,
      right: 3,
      displayedOperator: '+' as ArithmeticOperator,
      expected: 18,
      literalTrap: 9,
      choices: [9, 18, 12, 15] as readonly number[],
      prompt: 'Rule switched! Now + means ×. Solve 6 + 3 using multiplication.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: number) => {
      if (attempt?.correct) return;
      const correct = choice === demo.expected;
      const fellForTrap = choice === demo.literalTrap;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct, fellForTrap });
    },
    [attempt?.correct, demo.expected, demo.literalTrap],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Sharp! Under "+ means −", 9 + 4 becomes 9 − 4 = 5.',
          actionLabel: 'Try Next Rule',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: attempt.fellForTrap
          ? '13 is the literal trap! Follow the plaque: + means −, so 9 − 4 = 5.'
          : 'Follow the Aurora Rule plaque: + means −, so 9 − 4 = 5.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Nailed it! 6 × 3 = 18. Watch the plaque — rules switch mid-run.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: attempt.fellForTrap
        ? '9 is the literal sum! Under "+ means ×", compute 6 × 3 = 18.'
        : 'Follow the Aurora Rule plaque: + means ×, so 6 × 3 = 18.',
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

      <AuroraSignSwapStage
        ruleId={demo.ruleId}
        left={demo.left}
        right={demo.right}
        displayedOperator={demo.displayedOperator}
        isRuleSwitch={step === 1}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        fellForLiteralTrap={attempt?.fellForTrap}
        pointsEarned={150}
        gradientPrefix={`tutorial-sign-swap-${step}`}
        compact
        t={t}
      />

      <AnswerKeycapGrid
        choices={demo.choices}
        ruleId={demo.ruleId}
        onAnswer={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenAnswer={attempt?.choice ?? null}
        expectedAnswer={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        containerTestIdSegment="tutorial-choices"
        choiceTestIdSegment="tutorial-choice"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function OperatorFlipScreen(props: OperatorFlipScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    signSwapReducer,
    undefined,
    createInitialSignSwapState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof signSwapReducer>[1]) => {
    const current = stateRef.current;
    const next = signSwapReducer(current, action);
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

  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: SignSwapRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.96);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 440,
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

  // Brief pause-safe feedback beat before advancing to the next trial.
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
          minOperand: state.config.minOperand,
          maxOperand: state.config.maxOperand,
          closeLures: state.config.closeLures,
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
          swapCorrect: state.stats.swapCorrect,
          swapTotal: state.stats.swapTotal,
          swapAccuracy: finalSummary.swapAccuracy,
          normalCorrect: state.stats.normalCorrect,
          normalTotal: state.stats.normalTotal,
          literalTrapCount: state.stats.literalTrapCount,
          switchCorrect: state.stats.switchCorrect,
          switchTotal: state.stats.switchTotal,
          switchAccuracy: finalSummary.switchAccuracy,
          stayCorrect: state.stats.stayCorrect,
          stayTotal: state.stats.stayTotal,
          stayAccuracy: finalSummary.stayAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          meanSwitchCorrectRtMs: finalSummary.meanSwitchCorrectRtMs,
          meanStayCorrectRtMs: finalSummary.meanStayCorrectRtMs,
          switchCostMs: finalSummary.switchCostMs,
          adaptiveLevel: state.staircase.level,
          adaptiveReversals: state.staircase.reversals,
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
    session,
    state.config,
    state.difficulty,
    state.forced,
    state.forcedNormalized,
    state.phase,
    state.seed,
    state.sessionId,
    state.staircase.level,
    state.staircase.reversals,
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

  const handleAnswer = useCallback(
    (choice: number) => {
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

  // Web keyboard 1/2/3/4 shortcuts for crisp desktop testing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused || currentRound === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = ['1', '2', '3', '4'].indexOf(event.key);
      if (idx >= 0 && idx < currentRound.choices.length) {
        event.preventDefault();
        handleAnswer(currentRound.choices[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleAnswer, state.paused, state.phase]);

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
  const activeRuleAccent =
    currentRound !== null ? ruleVisualFor(currentRound.ruleId, t).accent : t.domains.flexibility.accent;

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
        <OperatorFlipTutorial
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
                  backgroundColor: timerUrgent ? t.coral : activeRuleAccent,
                },
              ]}
            />
          </View>

          {/* Sculpted Aurora Peaks Rule Plaque + Arithmetic Equation Stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <AuroraSignSwapStage
              ruleId={currentRound.ruleId}
              left={currentRound.left}
              right={currentRound.right}
              displayedOperator={currentRound.displayedOperator}
              isRuleSwitch={currentRound.isRuleSwitch}
              feedbackKind={state.lastFeedback?.kind ?? null}
              fellForLiteralTrap={state.lastFeedback?.fellForLiteralTrap}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-sign-swap"
              t={t}
            />
          </Animated.View>

          {/* 2×2 Grid of 4 Distinct Integer Answer Keycaps */}
          <AnswerKeycapGrid
            choices={currentRound.choices}
            ruleId={currentRound.ruleId}
            onAnswer={handleAnswer}
            disabled={state.phase !== 'playing' || state.paused}
            chosenAnswer={state.lastFeedback?.chosenAnswer ?? null}
            expectedAnswer={state.lastFeedback?.expectedAnswer ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            containerTestIdSegment="choices"
            choiceTestIdSegment="choice"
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
          {summary.swapAccuracy !== null ? (
            <StatRow
              label="Swap accuracy"
              value={`${Math.round(summary.swapAccuracy * 100)}%`}
              testID={testId(GAME_ID, 'result-swap-accuracy')}
            />
          ) : null}
          <StatRow
            label="Literal traps"
            value={String(summary.literalTrapCount)}
            testID={testId(GAME_ID, 'result-literal-traps')}
          />
          <StatRow
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.switchCostMs !== null ? (
            <StatRow
              label="Switch cost"
              value={`${summary.switchCostMs >= 0 ? '+' : ''}${summary.switchCostMs} ms`}
              testID={testId(GAME_ID, 'result-switch-cost')}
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
  auroraFrame: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 14,
  },
  auroraFrameCompact: {
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  rulePlaque: {
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 8,
  },
  rulePlaqueCompact: {
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  rulePlaqueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  ruleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  ruleBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  switchAlertPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  switchAlertText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  mappingPill: {
    paddingHorizontal: 16,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  mappingPillText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  equationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    minHeight: 84,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  equationCardCompact: {
    minHeight: 68,
    borderRadius: 15,
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  operandText: {
    fontSize: 36,
    lineHeight: 42,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  operandTextCompact: {
    fontSize: 28,
    lineHeight: 34,
  },
  operatorChip: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  operatorChipCompact: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
  },
  operatorGlyphText: {
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '800',
  },
  operatorGlyphTextCompact: {
    fontSize: 24,
    lineHeight: 28,
  },
  equalsText: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
  },
  equalsTextCompact: {
    fontSize: 22,
    lineHeight: 28,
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
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  keycapGrid: {
    gap: 10,
    paddingTop: 2,
  },
  keycapRow: {
    flexDirection: 'row',
    gap: 10,
  },
  keycapTouchWrap: {
    flex: 1,
    minHeight: 58,
  },
  keycapFace: {
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  keycapText: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
