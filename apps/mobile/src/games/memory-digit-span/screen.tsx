/**
 * Vault Digits — Forward & Reverse Digit Span game screen.
 *
 * Art Deco brass-and-plum vault chamber:
 *  - Circular vault dial flashes digits one by one with progress pips and an
 *    unmistakable FORWARD or REVERSE (BACKWARDS) badge.
 *  - Entered-digit slot strip tracks keyed digits and verifies each position.
 *  - Sculpted 3D 0–9 numeric keypad + Backspace auto-submits on the final digit.
 */
import {
  ArrowRight,
  Check,
  Delete,
  Flame,
  KeyRound,
  Lock,
  RotateCcw,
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
  Rect,
  Stop,
} from 'react-native-svg';

import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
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
  INTER_DIGIT_GAP_MS,
  SCORING_VERSION,
  VAULT_VIEWBOX_HEIGHT,
  VAULT_VIEWBOX_WIDTH,
  computeSessionSummary,
  createInitialDigitSpanState,
  digitSpanReducer,
  sequencesMatch,
  type DigitSpanPhase,
  type DigitSpanRound,
  type RecallDirection,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const CORRECT_FEEDBACK_MS = 650;
const WRONG_FEEDBACK_MS = 1050;

const GAME_DEF = parseGameDefinitionJson(gameJson);

const KEYPAD_ROWS: readonly (readonly number[])[] = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
] as const;

const DIAL_TICKS = Array.from({ length: 24 }, (_, idx) => {
  const angle = (idx / 24) * Math.PI * 2;
  const isMajor = idx % 6 === 0;
  const rInner = isMajor ? 53 : 56;
  const rOuter = 61;
  return {
    id: idx,
    isMajor,
    x1: 150 + Math.cos(angle) * rInner,
    y1: 96 + Math.sin(angle) * rInner,
    x2: 150 + Math.cos(angle) * rOuter,
    y2: 96 + Math.sin(angle) * rOuter,
  };
});

export interface VaultDigitsScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Art Deco Brass & Plum Vault Dial Stage.
 * Uses unique `gradientPrefix` so main stage and tutorial never share SVG ids.
 */
function VaultDialStage({
  phase,
  direction,
  span,
  showIndex,
  showVisible,
  activeDigit,
  enteredCount,
  feedbackKind,
  pointsEarned,
  expectedDigits,
  previewDigits,
  digitScale,
  gradientPrefix,
  compact = false,
  t,
}: {
  phase: DigitSpanPhase | 'tutorial';
  direction: RecallDirection;
  span: number;
  showIndex: number;
  showVisible: boolean;
  activeDigit: number | null;
  enteredCount: number;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  expectedDigits?: readonly number[];
  previewDigits?: readonly number[];
  digitScale?: Animated.Value;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const isReverse = direction === 'reverse';
  const chamberGradId = `${gradientPrefix}-chamber`;
  const brassGradId = `${gradientPrefix}-brass`;
  const dialFaceGradId = `${gradientPrefix}-face`;

  const chamberTop = t.dark ? '#261233' : '#3A1944';
  const chamberMid = t.dark ? '#1A0C26' : '#291032';
  const chamberLow = t.dark ? '#10071A' : '#1B0A22';
  const brassBright = '#F4D58D';
  const brassMid = '#C89643';
  const brassDeep = '#7D541E';
  const dialFaceTop = isReverse ? '#3A152C' : '#2D163D';
  const dialFaceLow = isReverse ? '#1E0916' : '#160A21';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong'
        ? t.coral
        : isReverse
          ? t.domains.memory.accent
          : brassMid;

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong'
        ? t.coralLip
        : isReverse
          ? t.domains.memory.lip
          : brassDeep;

  const ringAccent =
    feedbackKind === 'correct'
      ? '#4ADE80'
      : feedbackKind === 'wrong'
        ? '#FB7185'
        : isReverse
          ? '#F472B6'
          : brassBright;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-vault' : 'vault-stage')}
      style={[
        styles.vaultFrame,
        compact ? styles.vaultFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          backgroundColor: chamberMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${VAULT_VIEWBOX_WIDTH} ${VAULT_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={chamberGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={chamberTop} />
            <Stop offset="55%" stopColor={chamberMid} />
            <Stop offset="100%" stopColor={chamberLow} />
          </LinearGradient>
          <LinearGradient id={brassGradId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={brassBright} />
            <Stop offset="52%" stopColor={brassMid} />
            <Stop offset="100%" stopColor={brassDeep} />
          </LinearGradient>
          <LinearGradient id={dialFaceGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={dialFaceTop} />
            <Stop offset="100%" stopColor={dialFaceLow} />
          </LinearGradient>
        </Defs>

        {/* Plum velvet vault chamber */}
        <Rect
          x={0}
          y={0}
          width={VAULT_VIEWBOX_WIDTH}
          height={VAULT_VIEWBOX_HEIGHT}
          fill={`url(#${chamberGradId})`}
        />

        {/* Subtle Art Deco geometric corner chevrons */}
        <G stroke={brassMid} strokeWidth={1.1} opacity={0.28} fill="none">
          <Path d="M 10 30 L 10 10 L 34 10" />
          <Path d="M 16 36 L 16 16 L 40 16" />
          <Path d="M 290 30 L 290 10 L 266 10" />
          <Path d="M 284 36 L 284 16 L 260 16" />
          <Path d="M 10 146 L 10 166 L 34 166" />
          <Path d="M 290 146 L 290 166 L 266 166" />
          {/* Art Deco horizontal side rails */}
          <Line x1={22} y1={96} x2={76} y2={96} />
          <Line x1={224} y1={96} x2={278} y2={96} />
          <Line x1={38} y1={88} x2={72} y2={88} />
          <Line x1={228} y1={88} x2={262} y2={88} />
          <Line x1={38} y1={104} x2={72} y2={104} />
          <Line x1={228} y1={104} x2={262} y2={104} />
        </G>

        {/* Outer brushed brass tumbler bezel */}
        <Circle
          cx={150}
          cy={96}
          r={65}
          fill="none"
          stroke={`url(#${brassGradId})`}
          strokeWidth={4}
        />
        <Circle
          cx={150}
          cy={96}
          r={51}
          fill={`url(#${dialFaceGradId})`}
          stroke={ringAccent}
          strokeWidth={isReverse || feedbackKind !== null ? 2.2 : 1.5}
          strokeDasharray={isReverse ? '5 3' : undefined}
        />

        {/* 24 precision vault dial notches */}
        <G>
          {DIAL_TICKS.map((tick) => (
            <Line
              key={tick.id}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={tick.isMajor ? brassBright : brassMid}
              strokeWidth={tick.isMajor ? 2 : 1.1}
              strokeLinecap="round"
              opacity={tick.isMajor ? 0.92 : 0.55}
            />
          ))}
        </G>
      </Svg>

      {/* Top direction badge: FORWARD vs REVERSE (BACKWARDS) */}
      <View
        style={[styles.directionBadgeWrap, { pointerEvents: 'none' }]}
        testID={testId(GAME_ID, compact ? 'tutorial-direction-badge' : 'direction-badge')}>
        <View
          style={[
            styles.directionBadge,
            {
              backgroundColor: isReverse ? t.domains.memory.accent : '#5B3D16',
              borderColor: isReverse ? '#FBCFE8' : brassBright,
            },
          ]}>
          {isReverse ? (
            <RotateCcw size={13} color="#FFFFFF" strokeWidth={2.7} />
          ) : (
            <ArrowRight size={13} color={brassBright} strokeWidth={2.7} />
          )}
          <Text style={[styles.directionBadgeText, { fontFamily: BrioFonts.display }]}>
            {isReverse ? 'REVERSE (BACKWARDS)' : 'FORWARD'}
          </Text>
        </View>
      </View>

      {/* Center Vault Aperture Content */}
      <View style={[styles.dialCenterOverlay, { pointerEvents: 'none' }]}>
        {previewDigits !== undefined ? (
          <Text
            testID={testId(GAME_ID, 'tutorial-code')}
            style={[
              styles.tutorialCodeText,
              { color: '#FFF6E0', fontFamily: BrioFonts.monoBold },
            ]}>
            {previewDigits.join(' · ')}
          </Text>
        ) : phase === 'show' ? (
          showVisible && activeDigit !== null ? (
            <Animated.Text
              testID={testId(GAME_ID, 'flash-digit')}
              style={[
                styles.flashDigitText,
                {
                  color: '#FFF6E0',
                  fontFamily: BrioFonts.monoBold,
                  transform: digitScale ? [{ scale: digitScale }] : undefined,
                },
              ]}>
              {String(activeDigit)}
            </Animated.Text>
          ) : (
            <View
              testID={testId(GAME_ID, 'flash-gap')}
              style={[styles.flashGapDot, { backgroundColor: brassMid }]}
            />
          )
        ) : phase === 'input' ? (
          <View style={styles.inputAperture} testID={testId(GAME_ID, 'input-ready')}>
            <Lock size={22} color={brassBright} strokeWidth={2.3} />
            <Text
              style={[
                styles.inputApertureCount,
                { color: '#FFF6E0', fontFamily: BrioFonts.monoBold },
              ]}>
              {enteredCount}/{span}
            </Text>
          </View>
        ) : phase === 'feedback' && feedbackKind !== null ? (
          <View style={styles.feedbackAperture} testID={testId(GAME_ID, 'round-feedback')}>
            <View
              style={[
                styles.feedbackCircle,
                {
                  backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                },
              ]}>
              {feedbackKind === 'correct' ? (
                <Check size={20} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <X size={20} color="#FFFFFF" strokeWidth={3} />
              )}
            </View>
            <Text
              style={[
                styles.feedbackApertureText,
                {
                  color: feedbackKind === 'correct' ? '#A7F3D0' : '#FECDD3',
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0}`
                : (expectedDigits ?? []).join(' ')}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Bottom progress pips inside the vault bezel */}
      <View
        style={[styles.pipsRow, { pointerEvents: 'none' }]}
        testID={testId(GAME_ID, compact ? 'tutorial-pips' : 'vault-pips')}>
        {Array.from({ length: span }, (_, idx) => {
          const isLit =
            phase === 'show'
              ? idx < showIndex || (idx === showIndex && showVisible)
              : phase === 'input' || phase === 'tutorial'
                ? idx < enteredCount
                : true;
          const pipColor =
            feedbackKind === 'correct'
              ? '#4ADE80'
              : feedbackKind === 'wrong'
                ? '#FB7185'
                : isLit
                  ? brassBright
                  : 'rgba(244, 213, 141, 0.22)';
          return (
            <View
              key={idx}
              style={[
                styles.vaultPip,
                {
                  backgroundColor: pipColor,
                  borderColor: isLit ? '#FFF6E0' : 'rgba(244, 213, 141, 0.35)',
                },
              ]}
            />
          );
        })}
      </View>
    </View>
  );
}

/**
 * Entered-digit slot strip between the vault dial and the keypad.
 */
function DigitSlotsRow({
  span,
  enteredDigits,
  expectedDigits,
  phase,
  feedbackKind,
  testIdPrefix,
  t,
}: {
  span: number;
  enteredDigits: readonly number[];
  expectedDigits: readonly number[] | null;
  phase: DigitSpanPhase | 'tutorial';
  feedbackKind: RoundFeedbackKind | null;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const dense = span >= 7;
  const activeSlotIdx = phase === 'input' || phase === 'tutorial' ? enteredDigits.length : -1;

  return (
    <View
      style={[styles.slotsRow, dense ? styles.slotsRowDense : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      {Array.from({ length: span }, (_, idx) => {
        const value = enteredDigits[idx];
        const filled = value !== undefined;
        const isCurrent = idx === activeSlotIdx;
        const slotMatches =
          feedbackKind !== null && expectedDigits !== null && filled
            ? value === expectedDigits[idx]
            : null;

        const bg =
          slotMatches === true
            ? t.mintSoft
            : slotMatches === false
              ? t.coralSoft
              : filled
                ? t.dark
                  ? '#261842'
                  : '#FFF7E8'
                : t.surfaceAlt;

        const borderColor =
          slotMatches === true
            ? t.mint
            : slotMatches === false
              ? t.coral
              : isCurrent
                ? '#C89643'
                : filled
                  ? t.domains.memory.accent
                  : t.border;

        const textColor =
          slotMatches === true
            ? t.mintText
            : slotMatches === false
              ? t.coralText
              : t.ink;

        return (
          <View
            key={idx}
            testID={testId(GAME_ID, testIdPrefix, String(idx))}
            style={[
              styles.digitSlot,
              dense ? styles.digitSlotDense : null,
              {
                backgroundColor: bg,
                borderColor,
                borderWidth: isCurrent || slotMatches !== null ? 2 : 1.5,
              },
            ]}>
            <Text
              style={[
                styles.digitSlotText,
                dense ? styles.digitSlotTextDense : null,
                {
                  color: filled ? textColor : t.inkMuted,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {filled ? String(value) : phase === 'show' ? '·' : ''}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Physical 3D Keypad Button (`minHeight: 48`, `borderBottomWidth: 4`).
 */
function VaultKeycap({
  label,
  accessibilityLabel,
  onPress,
  disabled,
  variant = 'digit',
  compact = false,
  reducedMotion,
  testID: buttonTestID,
  t,
}: {
  label: string | 'backspace';
  accessibilityLabel: string;
  onPress: () => void;
  disabled: boolean;
  variant?: 'digit' | 'action';
  compact?: boolean;
  reducedMotion: boolean;
  testID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const palette = useMemo(() => {
    if (disabled) {
      return {
        bg: t.disabledFill,
        border: t.disabledBorder,
        lip: t.disabledBorder,
        ink: t.disabledInk,
      };
    }
    if (variant === 'action') {
      return {
        bg: t.domains.memory.soft,
        border: t.domains.memory.softBorder,
        lip: t.domains.memory.lip,
        ink: t.domains.memory.softText,
      };
    }
    return {
      bg: t.dark ? '#1E2144' : '#FFFBF3',
      border: t.dark ? 'rgba(244, 213, 141, 0.28)' : '#DFC7AB',
      lip: t.dark ? '#0D0E24' : '#C6A782',
      ink: t.ink,
    };
  }, [disabled, t, variant]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={onPress}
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
        {label === 'backspace' ? (
          <Delete size={compact ? 20 : 22} color={palette.ink} strokeWidth={2.4} />
        ) : (
          <Text
            style={[
              styles.keycapDigitText,
              compact ? styles.keycapDigitTextCompact : null,
              { color: palette.ink, fontFamily: BrioFonts.monoBold },
            ]}>
            {label}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Tactile 3D 0–9 Numeric Keypad + Backspace button.
 */
function NumericKeypad({
  onDigit,
  onBackspace,
  disabled,
  canBackspace,
  compact = false,
  reducedMotion,
  testIdPrefix,
  t,
}: {
  onDigit: (digit: number) => void;
  onBackspace: () => void;
  disabled: boolean;
  canBackspace: boolean;
  compact?: boolean;
  reducedMotion: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  return (
    <View
      style={[styles.keypadGrid, compact ? styles.keypadGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      {KEYPAD_ROWS.map((row, rowIdx) => (
        <View key={rowIdx} style={styles.keypadRow}>
          {row.map((digit) => (
            <VaultKeycap
              key={digit}
              label={String(digit)}
              accessibilityLabel={`Digit ${digit}`}
              onPress={() => onDigit(digit)}
              disabled={disabled}
              compact={compact}
              reducedMotion={reducedMotion}
              testID={testId(GAME_ID, testIdPrefix, String(digit))}
              t={t}
            />
          ))}
        </View>
      ))}
      <View style={styles.keypadRow}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[
            styles.keypadEmblemCell,
            compact ? styles.keypadEmblemCellCompact : null,
            {
              backgroundColor: t.surfaceAlt,
              borderColor: t.border,
            },
          ]}>
          <KeyRound size={18} color={t.inkMuted} strokeWidth={2.2} />
        </View>
        <VaultKeycap
          label="0"
          accessibilityLabel="Digit 0"
          onPress={() => onDigit(0)}
          disabled={disabled}
          compact={compact}
          reducedMotion={reducedMotion}
          testID={testId(GAME_ID, testIdPrefix, '0')}
          t={t}
        />
        <VaultKeycap
          label="backspace"
          accessibilityLabel="Backspace"
          onPress={onBackspace}
          disabled={disabled || !canBackspace}
          variant="action"
          compact={compact}
          reducedMotion={reducedMotion}
          testID={testId(GAME_ID, testIdPrefix, 'backspace')}
          t={t}
        />
      </View>
    </View>
  );
}

const TUTORIAL_FORWARD_CODE: readonly number[] = [4, 7, 2] as const;
const TUTORIAL_REVERSE_CODE: readonly number[] = [3, 8, 5] as const;
const TUTORIAL_REVERSE_EXPECTED: readonly number[] = [5, 8, 3] as const;

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 *  - Step 0: key in a 3-digit FORWARD code (`4 7 2`).
 *  - Step 1: key in a 3-digit REVERSE code (`3 8 5` -> `5 8 3`).
 */
function VaultDigitsTutorial({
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
  const [step, setStep] = useState<0 | 1>(0);
  const [entered, setEntered] = useState<readonly number[]>([]);
  const [result, setResult] = useState<'correct' | 'wrong' | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        direction: 'forward' as RecallDirection,
        displayDigits: TUTORIAL_FORWARD_CODE,
        expected: TUTORIAL_FORWARD_CODE,
        prompt: 'FORWARD — key the 3-digit vault code in exact order.',
      };
    }
    return {
      direction: 'reverse' as RecallDirection,
      displayDigits: TUTORIAL_REVERSE_CODE,
      expected: TUTORIAL_REVERSE_EXPECTED,
      prompt: 'REVERSE — key the vault code backwards from last digit to first.',
    };
  }, [step]);

  const handleDigit = useCallback(
    (digit: number) => {
      if (result === 'correct') return;
      const base = result === 'wrong' ? [] : entered;
      if (base.length >= demo.expected.length) return;
      const next = [...base, digit];
      setEntered(next);
      if (next.length < demo.expected.length) {
        setResult(null);
        liveAudioHaptics.feedback('tap');
        return;
      }
      const isCorrect = sequencesMatch(next, demo.expected);
      setResult(isCorrect ? 'correct' : 'wrong');
      liveAudioHaptics.feedback(isCorrect ? 'correct' : 'wrong');
    },
    [demo.expected, entered, result],
  );

  const handleBackspace = useCallback(() => {
    if (result === 'correct') return;
    if (entered.length === 0) return;
    setEntered(entered.slice(0, -1));
    setResult(null);
    liveAudioHaptics.feedback('tap');
  }, [entered, result]);

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (result === null) return null;
    if (step === 0) {
      if (result === 'correct') {
        return {
          status: 'correct',
          message: 'Vault unlocked! Forward codes match the exact flash order.',
          actionLabel: 'Try Reverse Code',
          onAction: () => {
            setStep(1);
            setEntered([]);
            setResult(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Key 4, 7, 2 in order — tap any digit to retry.',
      };
    }
    if (result === 'correct') {
      return {
        status: 'correct',
        message: 'Sharp recall! Watch the badge on every round for Reverse trials.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Reverse 3 · 8 · 5 to 5, 8, 3 — tap any digit to retry.',
    };
  }, [onComplete, result, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialStepPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {demo.prompt}
      </Text>

      <VaultDialStage
        phase="tutorial"
        direction={demo.direction}
        span={demo.expected.length}
        showIndex={demo.expected.length}
        showVisible
        activeDigit={null}
        enteredCount={entered.length}
        feedbackKind={result}
        previewDigits={demo.displayDigits}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <DigitSlotsRow
        span={demo.expected.length}
        enteredDigits={entered}
        expectedDigits={demo.expected}
        phase="tutorial"
        feedbackKind={result}
        testIdPrefix="tutorial-slots"
        t={t}
      />

      <NumericKeypad
        onDigit={handleDigit}
        onBackspace={handleBackspace}
        disabled={result === 'correct'}
        canBackspace={entered.length > 0 && result !== 'correct'}
        compact
        reducedMotion={reducedMotion}
        testIdPrefix="tutorial-key"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function VaultDigitsScreen(props: VaultDigitsScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    digitSpanReducer,
    undefined,
    createInitialDigitSpanState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof digitSpanReducer>[1]) => {
    const current = stateRef.current;
    const next = digitSpanReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'show' ||
          current.phase === 'input' ||
          current.phase === 'feedback') &&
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

  const [digitScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: DigitSpanRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession =
    state.phase === 'show' || state.phase === 'input' || state.phase === 'feedback';

  // Crisp digit pop animation on each flashed numeral.
  useEffect(() => {
    if (state.phase !== 'show' || !state.showVisible || reducedMotion) {
      digitScale.setValue(1);
      return;
    }
    digitScale.setValue(0.84);
    const anim = Animated.spring(digitScale, {
      toValue: 1,
      stiffness: 460,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [digitScale, reducedMotion, state.phase, state.roundIndex, state.showIndex, state.showVisible]);

  // Brief horizontal shake on wrong code entry.
  useEffect(() => {
    if (
      state.phase !== 'feedback' ||
      state.lastFeedback?.kind !== 'wrong' ||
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
        duration: 55,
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

  // Pause-safe digit flash cadence during `phase === 'show'`.
  const flashDelayMs = currentRound
    ? state.showVisible
      ? currentRound.flashMs
      : INTER_DIGIT_GAP_MS
    : INTER_DIGIT_GAP_MS;

  useGameTimeout(
    state.phase === 'show' && !state.paused && currentRound !== null,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'show' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'flash-step', nowMs: clock.now() });
    },
    flashDelayMs,
    `show-${state.roundIndex}-${state.showIndex}-${state.showVisible ? 'on' : 'gap'}`,
  );

  // Pause-safe feedback beat before advancing to the next vault sequence or results.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : WRONG_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'advance-round', nowMs: clock.now() });
      if (next?.phase === 'results') {
        liveAudioHaptics.feedback('success');
      }
    },
    feedbackDurationMs,
    `feedback-${state.roundIndex}`,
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
          startSpan: state.config.startSpan,
          maxSpan: state.config.maxSpan,
          flashMs: state.config.flashMs,
          reverseRate: state.config.reverseRate,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          accuracy: finalSummary.accuracy,
          maxSpanCleared: state.stats.maxSpanCleared,
          reverseCorrect: state.stats.reverseCorrect,
          reverseTotal: state.stats.reverseTotal,
          reverseAccuracy: finalSummary.reverseAccuracy,
          forwardCorrect: state.stats.forwardCorrect,
          forwardTotal: state.stats.forwardTotal,
          bestStreak: state.stats.bestStreak,
          meanRecallMs: finalSummary.meanRecallMs,
          adaptiveSettledLevel:
            state.difficulty === 'adaptive' ? state.adaptiveLevel : null,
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

  const handleEnterDigit = useCallback(
    (digit: number) => {
      const current = stateRef.current;
      if (current.phase !== 'input' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'enter-digit', digit, nowMs: clock.now() });
      if (next === null) return;
      if (next.phase === 'feedback') {
        liveAudioHaptics.feedback(next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong');
      } else {
        liveAudioHaptics.feedback('tap');
      }
    },
    [applyAction, clock, session],
  );

  const handleBackspace = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'input' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'backspace' });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, session]);

  // Web keyboard numeric shortcut support (0-9 + Backspace).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'input' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key >= '0' && event.key <= '9') {
        event.preventDefault();
        handleEnterDigit(Number(event.key));
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleEnterDigit, state.paused, state.phase]);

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

  const activeDigit =
    currentRound && state.phase === 'show' && state.showVisible
      ? (currentRound.digits[state.showIndex] ?? null)
      : null;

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
        <VaultDigitsTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Span badge */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: state.stats.streak >= 2 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 2 ? hexAlpha(t.amber, 0.55) : t.border,
                },
              ]}>
              <Flame
                size={15}
                color={state.stats.streak >= 2 ? t.amber : t.inkMuted}
                strokeWidth={2.5}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: state.stats.streak >= 2 ? t.amberText : t.inkSecondary,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.stats.streak}
              </Text>
            </View>

            <View
              testID={testId(GAME_ID, 'span-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.domains.memory.soft,
                  borderColor: t.domains.memory.softBorder,
                },
              ]}>
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: t.domains.memory.softText,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {currentRound.span} DIGITS
              </Text>
            </View>
          </View>

          {/* Art Deco Brass & Plum Vault Dial */}
          <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
            <VaultDialStage
              phase={state.phase}
              direction={currentRound.direction}
              span={currentRound.span}
              showIndex={state.showIndex}
              showVisible={state.showVisible}
              activeDigit={activeDigit}
              enteredCount={state.enteredDigits.length}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              expectedDigits={state.lastFeedback?.expectedDigits}
              digitScale={digitScale}
              gradientPrefix="play-vault"
              t={t}
            />
          </Animated.View>

          {/* Entered-digit slots */}
          <DigitSlotsRow
            span={currentRound.span}
            enteredDigits={state.enteredDigits}
            expectedDigits={currentRound.expectedDigits}
            phase={state.phase}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="slots"
            t={t}
          />

          {/* Tactile 3D 0-9 Numeric Keypad + Backspace */}
          <NumericKeypad
            onDigit={handleEnterDigit}
            onBackspace={handleBackspace}
            disabled={state.phase !== 'input' || state.paused}
            canBackspace={state.enteredDigits.length > 0}
            reducedMotion={reducedMotion}
            testIdPrefix="key"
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
            label="Max span"
            value={
              state.stats.maxSpanCleared > 0
                ? `${state.stats.maxSpanCleared} digits`
                : '—'
            }
            testID={testId(GAME_ID, 'result-max-span')}
          />
          {state.stats.reverseTotal > 0 ? (
            <StatRow
              label="Reverse recall"
              value={`${state.stats.reverseCorrect}/${state.stats.reverseTotal}`}
              testID={testId(GAME_ID, 'result-reverse')}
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
    gap: 10,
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
  vaultFrame: {
    width: '100%',
    aspectRatio: VAULT_VIEWBOX_WIDTH / VAULT_VIEWBOX_HEIGHT,
    maxHeight: 196,
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  vaultFrameCompact: {
    maxHeight: 152,
    borderRadius: 18,
  },
  directionBadgeWrap: {
    position: 'absolute',
    top: 9,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  directionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.4,
  },
  directionBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  dialCenterOverlay: {
    position: 'absolute',
    top: 26,
    bottom: 14,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flashDigitText: {
    fontSize: 52,
    lineHeight: 58,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tutorialCodeText: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: 1.5,
    fontVariant: ['tabular-nums'],
  },
  flashGapDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    opacity: 0.75,
  },
  inputAperture: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  inputApertureCount: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackAperture: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  feedbackCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackApertureText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
  pipsRow: {
    position: 'absolute',
    bottom: 9,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  vaultPip: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
  },
  slotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
  },
  slotsRowDense: {
    gap: 5,
  },
  digitSlot: {
    minWidth: 38,
    height: 44,
    paddingHorizontal: 6,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digitSlotDense: {
    minWidth: 32,
    height: 40,
    paddingHorizontal: 4,
    borderRadius: 10,
  },
  digitSlotText: {
    fontSize: 21,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  digitSlotTextDense: {
    fontSize: 18,
  },
  keypadGrid: {
    gap: 8,
  },
  keypadGridCompact: {
    gap: 6,
  },
  keypadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  keycapTouchWrap: {
    flex: 1,
    minHeight: 48,
  },
  keycapFace: {
    width: '100%',
    minHeight: 50,
    borderRadius: 15,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycapFaceCompact: {
    minHeight: 46,
    borderRadius: 13,
  },
  keycapDigitText: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  keycapDigitTextCompact: {
    fontSize: 19,
  },
  keypadEmblemCell: {
    flex: 1,
    minHeight: 50,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.72,
  },
  keypadEmblemCellCompact: {
    minHeight: 46,
    borderRadius: 13,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
