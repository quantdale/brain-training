/**
 * Balance Point (`math-median-mean`) — Clockwork Spire brass scale tray screen.
 *
 * Displays a sculpted brass scale tray with a bold metric badge
 * (`MEAN (Average)`, `MEDIAN (Middle)`, or `RANGE (High − Low)`), engraved
 * numbered brass stone pills wrapping cleanly at `360×640`, a per-round
 * countdown bar, and a 2×2 grid of sculpted integer answer keycaps.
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
  Line,
  LinearGradient,
  Polygon,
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
  balancePointReducer,
  computeSessionSummary,
  createInitialBalancePointState,
  formatSignedInteger,
  meanOf,
  metricBadgeFor,
  type BalancePointRound,
  type RoundFeedbackKind,
  type StatMetric,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 820;
const MISS_FEEDBACK_MS = 1200;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface BalancePointScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

function metricAccentColors(metric: StatMetric, t: BrioTheme) {
  switch (metric) {
    case 'mean':
      return {
        bg: t.domains.math.soft,
        border: t.domains.math.softBorder,
        fg: t.domains.math.softText,
        bar: t.domains.math.accent,
      };
    case 'median':
      return {
        bg: t.mintSoft,
        border: hexAlpha(t.mint, 0.55),
        fg: t.mintText,
        bar: t.mint,
      };
    case 'range':
      return {
        bg: t.domains.logic.soft,
        border: t.domains.logic.softBorder,
        fg: t.domains.logic.softText,
        bar: t.domains.logic.accent,
      };
  }
}

/**
 * Clockwork Spire brass balance beam illustration rendered inside the scale tray.
 * Uses a unique `gradientPrefix` so main stage and tutorial never collide on SVG IDs.
 */
function ClockworkScaleBackdrop({
  accentColor,
  gradientPrefix,
  t,
}: {
  accentColor: string;
  gradientPrefix: string;
  t: BrioTheme;
}) {
  const plateGradId = `${gradientPrefix}-brass-plate`;
  const beamGradId = `${gradientPrefix}-brass-beam`;
  const plateTop = t.dark ? '#1C244A' : '#FFF8EC';
  const plateBottom = t.dark ? '#131A38' : '#F6E7CC';
  const rivet = t.dark ? 'rgba(255, 214, 152, 0.28)' : 'rgba(154, 92, 24, 0.24)';

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      <Svg width="100%" height="100%" viewBox="0 0 320 168" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={plateGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={plateTop} />
            <Stop offset="100%" stopColor={plateBottom} />
          </LinearGradient>
          <LinearGradient id={beamGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={rivet} />
            <Stop offset="50%" stopColor={accentColor} />
            <Stop offset="100%" stopColor={rivet} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={320} height={168} fill={`url(#${plateGradId})`} />
        <Rect x={0} y={0} width={320} height={4} fill={`url(#${beamGradId})`} />
        <Circle cx={14} cy={16} r={3} fill={rivet} />
        <Circle cx={306} cy={16} r={3} fill={rivet} />
        <Circle cx={14} cy={154} r={3} fill={rivet} />
        <Circle cx={306} cy={154} r={3} fill={rivet} />
        {/* Balance beam & fulcrum crest */}
        <Line x1={48} y1={144} x2={272} y2={144} stroke={rivet} strokeWidth={2.5} />
        <Polygon points="150,158 160,144 170,158" fill={rivet} />
        <Circle cx={160} cy={144} r={4.5} fill={accentColor} opacity={0.45} />
      </Svg>
    </View>
  );
}

/**
 * Clockwork Spire brass scale tray showing the target metric badge,
 * engraved brass stones wrapping cleanly at 360×640, countdown timer bar,
 * and post-round arithmetic explanation.
 */
function BrassScaleTray({
  metric,
  metricBadge,
  stones,
  revealedAnswer,
  feedbackKind,
  shortcut,
  pointsEarned,
  timerProgress,
  timerUrgent,
  gradientPrefix,
  compact = false,
  t,
}: {
  metric: StatMetric;
  metricBadge: string;
  stones: readonly number[];
  revealedAnswer: number | null;
  feedbackKind: RoundFeedbackKind | null;
  shortcut: string | null;
  pointsEarned?: number;
  timerProgress: number | null;
  timerUrgent: boolean;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const accent = metricAccentColors(metric, t);
  const borderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(235, 196, 118, 0.36)'
          : '#D7A96D';
  const lipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#090F26'
          : '#AE7D42';

  const stoneBg = t.dark ? '#1F2C5C' : '#FFFDF8';
  const stoneBorder = t.dark ? 'rgba(240, 204, 136, 0.38)' : '#D4B07C';
  const stoneLip = t.dark ? '#0C1430' : '#AF8954';
  const denseStones = stones.length >= 6;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-scale-tray' : 'scale-tray')}
      style={[
        styles.trayCard,
        compact ? styles.trayCardCompact : null,
        {
          backgroundColor: t.dark ? '#131A38' : '#F6E7CC',
          borderColor,
          borderBottomColor: lipColor,
        },
      ]}>
      <ClockworkScaleBackdrop
        accentColor={accent.bar}
        gradientPrefix={gradientPrefix}
        t={t}
      />

      {/* Top header: Bold Metric Badge + Balance Point Readout Slot */}
      <View style={styles.trayTopRow}>
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-metric-badge' : 'metric-badge')}
          style={[
            styles.metricBadge,
            {
              backgroundColor: accent.bg,
              borderColor: accent.border,
            },
          ]}>
          <Scale size={14} color={accent.fg} strokeWidth={2.5} />
          <Text
            numberOfLines={1}
            style={[
              styles.metricBadgeText,
              { color: accent.fg, fontFamily: BrioFonts.display },
            ]}>
            {metricBadge}
          </Text>
        </View>

        <View
          testID={testId(GAME_ID, compact ? 'tutorial-target-slot' : 'target-slot')}
          style={[
            styles.targetSlot,
            {
              backgroundColor:
                revealedAnswer !== null
                  ? feedbackKind === 'correct'
                    ? t.mintSoft
                    : accent.bg
                  : t.dark
                    ? '#0F1632'
                    : '#FFFDF8',
              borderColor:
                revealedAnswer !== null
                  ? feedbackKind === 'correct'
                    ? t.mint
                    : accent.bar
                  : stoneBorder,
            },
          ]}>
          <Text
            style={[
              styles.targetSlotText,
              {
                color:
                  revealedAnswer !== null
                    ? feedbackKind === 'correct'
                      ? t.mintText
                      : accent.fg
                    : accent.bar,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {revealedAnswer !== null ? formatSignedInteger(revealedAnswer) : '?'}
          </Text>
        </View>
      </View>

      {/* Engraved Brass Stones — wraps cleanly on 360×640 screens */}
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-stones' : 'stones-tray')}
        style={[
          styles.stonesWrap,
          denseStones ? styles.stonesWrapDense : null,
        ]}>
        {stones.map((value, idx) => (
          <View
            key={`${idx}-${value}`}
            testID={testId(
              GAME_ID,
              compact ? 'tutorial-stone' : 'stone',
              String(idx),
            )}
            style={[
              styles.stonePill,
              denseStones ? styles.stonePillDense : null,
              compact ? styles.stonePillCompact : null,
              {
                backgroundColor: stoneBg,
                borderColor: stoneBorder,
                borderBottomColor: stoneLip,
              },
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.stoneNumber,
                denseStones ? styles.stoneNumberDense : null,
                { color: t.ink, fontFamily: BrioFonts.monoBold },
              ]}>
              {formatSignedInteger(value)}
            </Text>
          </View>
        ))}
      </View>

      {/* Per-round Countdown Bar */}
      {timerProgress !== null ? (
        <View
          testID={testId(GAME_ID, 'round-timer-bar')}
          style={[styles.timerTrack, { backgroundColor: t.track }]}>
          <View
            style={[
              styles.timerFill,
              {
                width: `${Math.round(timerProgress * 100)}%`,
                backgroundColor: timerUrgent ? t.coral : accent.bar,
              },
            ]}
          />
        </View>
      ) : null}

      {/* Post-round Arithmetic Shortcut + Outcome Pill */}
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
                  backgroundColor: t.dark ? 'rgba(13, 19, 44, 0.88)' : '#FFFBF2',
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
  );
}

type OptionButtonTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Tactile 3D sculpted integer answer keycap (`minHeight: Math.max(MIN_TOUCH_TARGET, 58)`).
 */
function IntegerOptionKeycap({
  value,
  index,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  value: number;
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
  const label = formatSignedInteger(value);

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.36),
        lip: t.mintLip,
        fg: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.36),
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
      border: t.dark ? 'rgba(235, 196, 118, 0.34)' : '#D6C2A0',
      lip: t.dark ? '#0B122C' : '#AE9670',
      fg: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Answer ${label}`}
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
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2×2 Grid of 4 strictly unique sculpted integer answer keycaps.
 */
function IntegerOptionsGrid({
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
  options: readonly number[];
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
        {options.slice(0, 2).map((val, idx) => (
          <IntegerOptionKeycap
            key={`${val}-${idx}`}
            value={val}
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
        {options.slice(2, 4).map((val, offset) => {
          const idx = offset + 2;
          return (
            <IntegerOptionKeycap
              key={`${val}-${idx}`}
              value={val}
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
 *  - Step 0: `[4, 7, 10]` `MEDIAN` -> `7`
 *  - Step 1: `[2, 6, 10]` `MEAN` -> `6`
 */
function BalancePointTutorial({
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
      return {
        metric: 'median' as StatMetric,
        metricBadge: metricBadgeFor('median'),
        stones: [4, 7, 10] as const,
        options: [4, 7, 8, 10] as const,
        correctIndex: 1,
        answer: 7,
        shortcut: 'Middle of [4, 7, 10] \u2192 7',
      };
    }

    return {
      metric: 'mean' as StatMetric,
      metricBadge: metricBadgeFor('mean'),
      stones: [2, 6, 10] as const,
      options: [4, 6, 8, 10] as const,
      correctIndex: 1,
      answer: 6,
      shortcut: 'Sum 18 \u00F7 3 = 6',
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
          message: 'Exact! 7 sits right in the middle of [4, 7, 10].',
          actionLabel: 'Next: Find the Mean',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Median is the middle stone once ordered — try 7.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Spot on! (2 + 6 + 10) \u00F7 3 = 6.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Add the stones (2 + 6 + 10 = 18), then divide by 3 to get 6.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <BrassScaleTray
        metric={demo.metric}
        metricBadge={demo.metricBadge}
        stones={demo.stones}
        revealedAnswer={attempt?.correct ? demo.answer : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        shortcut={attempt ? demo.shortcut : null}
        pointsEarned={125}
        timerProgress={null}
        timerUrgent={false}
        gradientPrefix={`tutorial-scale-${step}`}
        compact
        t={t}
      />

      <IntegerOptionsGrid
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

export default function BalancePointScreen(props: BalancePointScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    balancePointReducer,
    undefined,
    createInitialBalancePointState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof balancePointReducer>[1]) => {
      const current = stateRef.current;
      const next = balancePointReducer(current, action);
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

  const [trayScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: BalancePointRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      trayScale.setValue(1);
      return;
    }
    trayScale.setValue(0.96);
    const anim = Animated.spring(trayScale, {
      toValue: 1,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [trayScale, reducedMotion, state.phase, state.roundIndex]);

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
        duration: 48,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 7,
        duration: 58,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
        duration: 48,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 44,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, shakeX, state.lastFeedback, state.phase]);

  // First play opens the interactive 2-step tutorial automatically.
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

  // Brief pause-safe feedback beat before advancing to the next stone set.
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
          roundLimitMs: state.config.roundLimitMs,
          sortedDisplay: state.config.sortedDisplay,
          minStones: state.config.minStones,
          maxStones: state.config.maxStones,
          allowNegatives: state.config.allowNegatives,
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
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
          statAccuracy: finalSummary.statAccuracy,
          bestStreak: state.stats.bestStreak,
          adaptiveLevel: state.staircase.level,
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

  const handleSelectOption = useCallback(
    (optionIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({
        type: 'answer',
        optionIndex,
        nowMs: clock.now(),
      });
      if (next === null) return;
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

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

  const liveMeanRtMs = meanOf(state.stats.correctReactionTimesMs);
  const timerProgress =
    currentRound && currentRound.roundLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.roundLimitMs))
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
        <BalancePointTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak + Mean Correct RT */}
          <View style={styles.telemetryRow}>
            <View
              testID={testId(GAME_ID, 'streak-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor:
                    state.stats.streak >= 2 ? t.amberSoft : t.surfaceAlt,
                  borderColor:
                    state.stats.streak >= 2
                      ? hexAlpha(t.amber, 0.55)
                      : t.border,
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
                    color:
                      state.stats.streak >= 2 ? t.amberText : t.inkSecondary,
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
                {liveMeanRtMs !== null
                  ? `${(liveMeanRtMs / 1000).toFixed(1)}s`
                  : '\u2014'}
              </Text>
            </View>
          </View>

          {/* Clockwork Spire Brass Scale Tray */}
          <Animated.View
            style={{
              transform: [{ scale: trayScale }, { translateX: shakeX }],
            }}>
            <BrassScaleTray
              metric={currentRound.metric}
              metricBadge={currentRound.metricBadge}
              stones={currentRound.stones}
              revealedAnswer={
                state.phase === 'feedback' && state.lastFeedback
                  ? state.lastFeedback.answer
                  : null
              }
              feedbackKind={state.lastFeedback?.kind ?? null}
              shortcut={state.lastFeedback?.shortcut ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              timerProgress={timerProgress}
              timerUrgent={timerUrgent}
              gradientPrefix="play-scale"
              t={t}
            />
          </Animated.View>

          {/* 2×2 Sculpted Integer Answer Keycaps */}
          <IntegerOptionsGrid
            options={currentRound.options}
            onSelect={handleSelectOption}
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
          accuracy={summary.accuracy}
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
            label="Mean correct RT"
            value={
              summary.meanCorrectRtMs !== null
                ? `${(summary.meanCorrectRtMs / 1000).toFixed(2)}s`
                : '\u2014'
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
  trayCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  trayCardCompact: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  trayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  metricBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.2,
    flexShrink: 1,
  },
  metricBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  targetSlot: {
    minWidth: 48,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetSlotText: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stonesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  stonesWrapDense: {
    gap: 6,
  },
  stonePill: {
    minWidth: 52,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stonePillDense: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  stonePillCompact: {
    minWidth: 50,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  stoneNumber: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stoneNumberDense: {
    fontSize: 19,
    lineHeight: 23,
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
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  shortcutPill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  shortcutText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  feedbackPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  optionsGrid: {
    gap: 10,
  },
  optionsGridCompact: {
    gap: 8,
  },
  optionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  optionTouchWrap: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: Math.max(MIN_TOUCH_TARGET, 58),
  },
  optionFace: {
    minHeight: Math.max(MIN_TOUCH_TARGET, 58),
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionFaceCompact: {
    minHeight: Math.max(MIN_TOUCH_TARGET, 54),
    borderRadius: 14,
  },
  optionValueText: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  optionValueTextCompact: {
    fontSize: 21,
    lineHeight: 25,
  },
});
