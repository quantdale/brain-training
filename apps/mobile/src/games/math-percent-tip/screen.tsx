/**
 * Split & Tip (`math-percent-tip`) — Clockwork Café receipt screen.
 *
 * Displays a crisp illustrated café receipt with a bold mode badge
 * (`TIP AMOUNT`, `SALE PRICE`, `EVEN SPLIT`, or `TOTAL WITH TIP`), itemized
 * tabular breakdown, and four tactile monetary choices (`minHeight: 58`).
 * On resolution, reveals the exact answer on the receipt and a concise mental
 * arithmetic shortcut (e.g. `10% = $4 + 5% = $2 → $6`).
 */
import { Check, Flame, Receipt, Timer, X } from 'lucide-react-native';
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
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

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
  computeSessionSummary,
  createInitialSplitTipState,
  formatCents,
  meanOf,
  modeBadgeFor,
  splitTipReducer,
  type MoneyOption,
  type ReceiptLineItem,
  type ReceiptMode,
  type RoundFeedbackKind,
  type SplitTipRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 820;
const MISS_FEEDBACK_MS = 1200;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface SplitTipScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function modeAccentColors(mode: ReceiptMode, t: BrioTheme) {
  switch (mode) {
    case 'tip':
      return {
        bg: t.amberSoft,
        border: hexAlpha(t.amber, 0.55),
        fg: t.amberText,
        bar: t.amber,
      };
    case 'sale':
      return {
        bg: t.mintSoft,
        border: hexAlpha(t.mint, 0.55),
        fg: t.mintText,
        bar: t.mint,
      };
    case 'split':
      return {
        bg: t.domains.math.soft,
        border: t.domains.math.softBorder,
        fg: t.domains.math.softText,
        bar: t.domains.math.accent,
      };
    case 'total':
      return {
        bg: t.domains.logic.soft,
        border: t.domains.logic.softBorder,
        fg: t.domains.logic.softText,
        bar: t.domains.logic.accent,
      };
  }
}

/**
 * Clockwork Café serrated brass-topped receipt header SVG.
 * Uses a unique `gradientPrefix` so main stage and tutorial never collide on SVG IDs.
 */
function CafeReceiptHeaderArt({
  accentColor,
  gradientPrefix,
  t,
}: {
  accentColor: string;
  gradientPrefix: string;
  t: BrioTheme;
}) {
  const gradId = `${gradientPrefix}-brass-strip`;
  const toothFill = t.dark ? '#172146' : '#FFFDF8';
  const topDark = t.dark ? '#28366B' : '#F3DFB8';

  return (
    <View style={[styles.receiptTopArt, { pointerEvents: 'none' }]}>
      <Svg width="100%" height={18} viewBox="0 0 320 18" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={topDark} />
            <Stop offset="50%" stopColor={accentColor} />
            <Stop offset="100%" stopColor={topDark} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={320} height={5} fill={`url(#${gradId})`} />
        <Path
          d="M 0 18 L 0 9 L 10 15 L 20 9 L 30 15 L 40 9 L 50 15 L 60 9 L 70 15 L 80 9 L 90 15 L 100 9 L 110 15 L 120 9 L 130 15 L 140 9 L 150 15 L 160 9 L 170 15 L 180 9 L 190 15 L 200 9 L 210 15 L 220 9 L 230 15 L 240 9 L 250 15 L 260 9 L 270 15 L 280 9 L 290 15 L 300 9 L 310 15 L 320 9 L 320 18 Z"
          fill={toothFill}
        />
      </Svg>
    </View>
  );
}

/**
 * Clockwork Café Receipt Card displaying mode badge, crisp prompt, itemized
 * tabular breakdown, and post-round mental shortcut feedback.
 */
function CafeReceiptCard({
  mode,
  modeBadge,
  cafeItem,
  prompt,
  targetLabel,
  lines,
  revealedAnswer,
  feedbackKind,
  shortcut,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  mode: ReceiptMode;
  modeBadge: string;
  cafeItem: string;
  prompt: string;
  targetLabel: string;
  lines: readonly ReceiptLineItem[];
  revealedAnswer: string | null;
  feedbackKind: RoundFeedbackKind | null;
  shortcut: string | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const accent = modeAccentColors(mode, t);
  const paperBg = t.dark ? '#172146' : '#FFFDF8';
  const paperLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#C8B08A';
  const paperBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(235, 196, 118, 0.34)'
          : '#DEC9A4';
  const dividerColor = t.dark ? 'rgba(235, 196, 118, 0.24)' : 'rgba(138, 102, 48, 0.24)';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-receipt-card' : 'receipt-card')}
      style={[
        styles.receiptCard,
        compact ? styles.receiptCardCompact : null,
        {
          backgroundColor: paperBg,
          borderColor: paperBorder,
          borderBottomColor: paperLip,
        },
      ]}>
      <CafeReceiptHeaderArt accentColor={accent.bar} gradientPrefix={gradientPrefix} t={t} />

      <View style={[styles.receiptBody, compact ? styles.receiptBodyCompact : null]}>
        {/* Top bar: Mode Badge + Café Order Title */}
        <View style={styles.receiptTopRow}>
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-mode-badge' : 'mode-badge')}
            style={[
              styles.modeBadge,
              {
                backgroundColor: accent.bg,
                borderColor: accent.border,
              },
            ]}>
            <Text
              style={[
                styles.modeBadgeText,
                { color: accent.fg, fontFamily: BrioFonts.display },
              ]}>
              {modeBadge}
            </Text>
          </View>

          <Text
            numberOfLines={1}
            style={[
              styles.cafeItemText,
              { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
            ]}>
            {cafeItem}
          </Text>
        </View>

        {/* Bold Prompt Headline */}
        <Text
          testID={testId(GAME_ID, compact ? 'tutorial-prompt' : 'receipt-prompt')}
          style={[
            styles.promptHeadline,
            compact ? styles.promptHeadlineCompact : null,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {prompt}
        </Text>

        {/* Itemized Receipt Lines */}
        <View style={[styles.receiptLinesBox, { borderColor: dividerColor }]}>
          {lines.map((line, idx) => (
            <View key={`${line.label}-${idx}`} style={styles.receiptLineRow}>
              <Text
                style={[
                  styles.receiptLineLabel,
                  { color: t.inkSecondary, fontFamily: BrioFonts.semibold },
                ]}>
                {line.label}
              </Text>
              <Text
                style={[
                  styles.receiptLineValue,
                  {
                    color: line.emphasis === 'accent' ? accent.fg : t.ink,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {line.value}
              </Text>
            </View>
          ))}

          {/* Target Answer Row */}
          <View style={[styles.targetRow, { borderTopColor: dividerColor }]}>
            <Text
              style={[
                styles.targetRowLabel,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {targetLabel}
            </Text>
            <Text
              testID={testId(GAME_ID, compact ? 'tutorial-target-value' : 'target-value')}
              style={[
                styles.targetRowValue,
                {
                  color:
                    revealedAnswer !== null
                      ? feedbackKind === 'correct'
                        ? t.mint
                        : accent.fg
                      : accent.bar,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {revealedAnswer ?? '?'}
            </Text>
          </View>
        </View>

        {/* Post-round mental shortcut + score pill */}
        {feedbackKind !== null ? (
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-round-feedback' : 'round-feedback')}
            style={styles.feedbackRow}>
            {shortcut ? (
              <View
                testID={testId(GAME_ID, compact ? 'tutorial-shortcut' : 'shortcut-detail')}
                style={[
                  styles.shortcutPill,
                  {
                    backgroundColor: t.dark ? 'rgba(13, 19, 44, 0.85)' : '#F8EFE0',
                    borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.shortcutText,
                    { color: t.ink, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {shortcut}
                </Text>
              </View>
            ) : null}

            <View
              style={[
                styles.feedbackPill,
                {
                  backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  borderColor: 'rgba(255, 255, 255, 0.65)',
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
    </View>
  );
}

type OptionButtonTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Tactile 3D monetary choice keycap (`minHeight: 58`, `borderBottomWidth: 4`).
 */
function MoneyOptionButton({
  option,
  index,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  option: MoneyOption;
  index: number;
  onPress: (index: number) => void;
  disabled: boolean;
  tone?: OptionButtonTone;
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
      border: t.dark ? 'rgba(235, 196, 118, 0.32)' : '#D6C2A0',
      lip: t.dark ? '#0B122C' : '#AE9670',
      fg: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Option ${option.display}`}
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
        onPress(index);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onPress(index);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.optionTouchWrap}>
      <Animated.View
        style={[
          styles.optionFace,
          compact ? styles.optionFaceCompact : null,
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
            styles.optionValueText,
            compact ? styles.optionValueTextCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.monoBold },
          ]}>
          {option.display}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 Grid of 4 distinct monetary options.
 */
function MoneyOptionsGrid({
  options,
  onSelect,
  disabled,
  chosenIndex,
  correctIndex,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  options: readonly MoneyOption[];
  onSelect: (index: number) => void;
  disabled: boolean;
  chosenIndex: number | null;
  correctIndex: number | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (index: number): OptionButtonTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return index === chosenIndex ? 'correct' : 'idle';
    }
    if (index === chosenIndex) return 'wrong';
    if (index === correctIndex) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.optionsGrid, compact ? styles.optionsGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.optionsRow}>
        {options.slice(0, 2).map((opt, idx) => (
          <MoneyOptionButton
            key={`${opt.amountCents}-${idx}`}
            option={opt}
            index={idx}
            onPress={onSelect}
            disabled={disabled}
            tone={toneFor(idx)}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, String(idx))}
            t={t}
          />
        ))}
      </View>
      <View style={styles.optionsRow}>
        {options.slice(2, 4).map((opt, offset) => {
          const idx = offset + 2;
          return (
            <MoneyOptionButton
              key={`${opt.amountCents}-${idx}`}
              option={opt}
              index={idx}
              onPress={onSelect}
              disabled={disabled}
              tone={toneFor(idx)}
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
 *  - Step 0: `15% tip on $40` -> `$6`
 *  - Step 1: `Split $84 among 4` -> `$21`
 */
function SplitTipTutorial({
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
    index: number;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const options: readonly MoneyOption[] = [
        { amountCents: 400, display: formatCents(400) },
        { amountCents: 600, display: formatCents(600) },
        { amountCents: 800, display: formatCents(800) },
        { amountCents: 1000, display: formatCents(1000) },
      ];
      return {
        mode: 'tip' as ReceiptMode,
        modeBadge: modeBadgeFor('tip'),
        cafeItem: 'Espresso & Croissant',
        prompt: '15% tip on $40',
        targetLabel: 'Tip Amount',
        lines: [
          { label: 'Subtotal', value: '$40' },
          { label: 'Tip Rate', value: '15%', emphasis: 'accent' as const },
        ],
        options,
        correctIndex: 1,
        answerDisplay: '$6',
        shortcut: '10% = $4 + 5% = $2 → $6',
      };
    }

    const options: readonly MoneyOption[] = [
      { amountCents: 1800, display: formatCents(1800) },
      { amountCents: 2100, display: formatCents(2100) },
      { amountCents: 2200, display: formatCents(2200) },
      { amountCents: 2400, display: formatCents(2400) },
    ];
    return {
      mode: 'split' as ReceiptMode,
      modeBadge: modeBadgeFor('split'),
      cafeItem: 'Clockwork Brunch',
      prompt: 'Split $84 among 4',
      targetLabel: 'Each Pays',
      lines: [
        { label: 'Table Bill', value: '$84' },
        { label: 'Diners', value: '4 ways', emphasis: 'accent' as const },
      ],
      options,
      correctIndex: 1,
      answerDisplay: '$21',
      shortcut: 'Half = $42 → ÷2 = $21 each',
    };
  }, [step]);

  const handleSelect = useCallback(
    (optionIndex: number) => {
      if (attempt?.correct) return;
      const correct = optionIndex === demo.correctIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ index: optionIndex, correct });
    },
    [attempt?.correct, demo.correctIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! 10% = $4 + 5% = $2 → $6.',
          actionLabel: 'Try a Bill Split',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '10% of $40 is $4, plus half ($2) makes $6.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Spot on! $84 ÷ 4 = $21 each.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Half of $84 is $42, and half again is $21.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <CafeReceiptCard
        mode={demo.mode}
        modeBadge={demo.modeBadge}
        cafeItem={demo.cafeItem}
        prompt={demo.prompt}
        targetLabel={demo.targetLabel}
        lines={demo.lines}
        revealedAnswer={attempt?.correct ? demo.answerDisplay : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        shortcut={attempt ? demo.shortcut : null}
        pointsEarned={125}
        gradientPrefix={`tutorial-receipt-${step}`}
        compact
        t={t}
      />

      <MoneyOptionsGrid
        options={demo.options}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.index ?? null}
        correctIndex={attempt ? demo.correctIndex : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-option"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function SplitTipScreen(props: SplitTipScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    splitTipReducer,
    undefined,
    createInitialSplitTipState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof splitTipReducer>[1]) => {
    const current = stateRef.current;
    const next = splitTipReducer(current, action);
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

  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: SplitTipRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.96);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [cardScale, reducedMotion, state.phase, state.roundIndex]);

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

  // Brief pause-safe feedback beat showing the mental shortcut before next receipt.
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
          modes: state.config.modes.join(','),
          tightDistractors: state.config.tightDistractors,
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
          compoundCorrect: state.stats.compoundCorrect,
          compoundTotal: state.stats.compoundTotal,
          compoundAccuracy: finalSummary.compoundAccuracy,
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

  const handleOptionSelect = useCallback(
    (optionIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'answer', optionIndex, nowMs: clock.now() });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (`1`–`4` select options 0–3).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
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
      if (idx >= 0) {
        event.preventDefault();
        handleOptionSelect(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleOptionSelect, state.paused, state.phase]);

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
  const timerUrgent = timerProgress <= 0.25;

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
        <SplitTipTutorial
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
                <Receipt size={14} color={t.domains.math.softText} strokeWidth={2.3} />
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

          {/* Clockwork Café Receipt Card */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <CafeReceiptCard
              mode={currentRound.mode}
              modeBadge={currentRound.modeBadge}
              cafeItem={currentRound.cafeItem}
              prompt={currentRound.prompt}
              targetLabel={currentRound.targetLabel}
              lines={currentRound.lines}
              revealedAnswer={
                state.phase === 'feedback' ? formatCents(currentRound.answerCents) : null
              }
              feedbackKind={state.lastFeedback?.kind ?? null}
              shortcut={state.lastFeedback?.shortcut ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-receipt"
              t={t}
            />
          </Animated.View>

          {/* 4-option Monetary Choice Grid */}
          <MoneyOptionsGrid
            options={currentRound.options}
            onSelect={handleOptionSelect}
            disabled={state.phase !== 'playing' || state.paused}
            chosenIndex={state.lastFeedback?.chosenIndex ?? null}
            correctIndex={state.lastFeedback?.correctIndex ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="option"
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
          {summary.compoundAccuracy !== null ? (
            <StatRow
              label="Compound totals"
              value={`${Math.round(summary.compoundAccuracy * 100)}% (${state.stats.compoundCorrect}/${state.stats.compoundTotal})`}
              testID={testId(GAME_ID, 'result-compound-accuracy')}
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
  receiptCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  receiptCardCompact: {
    borderRadius: 16,
  },
  receiptTopArt: {
    width: '100%',
    height: 18,
  },
  receiptBody: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 14,
    gap: 10,
  },
  receiptBodyCompact: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 12,
    gap: 8,
  },
  receiptTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.25,
  },
  modeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  cafeItemText: {
    flexShrink: 1,
    fontSize: 11.5,
    fontWeight: '700',
  },
  promptHeadline: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  promptHeadlineCompact: {
    fontSize: 18,
    lineHeight: 24,
  },
  receiptLinesBox: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    paddingTop: 8,
    gap: 6,
  },
  receiptLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  receiptLineLabel: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  receiptLineValue: {
    fontSize: 14.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderStyle: 'dashed',
    paddingTop: 7,
    marginTop: 2,
  },
  targetRowLabel: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  targetRowValue: {
    fontSize: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  shortcutPill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.25,
    alignItems: 'center',
  },
  shortcutText: {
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
  optionsGrid: {
    gap: 10,
    paddingTop: 2,
  },
  optionsGridCompact: {
    gap: 8,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  optionTouchWrap: {
    flex: 1,
    minHeight: 58,
  },
  optionFace: {
    flex: 1,
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionFaceCompact: {
    minHeight: 56,
    borderRadius: 14,
    paddingVertical: 8,
  },
  optionValueText: {
    fontSize: 21,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  optionValueTextCompact: {
    fontSize: 18,
  },
});
