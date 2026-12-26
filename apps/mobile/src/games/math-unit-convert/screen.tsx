/**
 * Measure Craft (`math-unit-convert`) — Clockwork Spire brass conversion gauge screen.
 *
 * Presents exact metric, duration, and travel-rate conversions inside a sculpted
 * SVG brass dial card (`[ 2.5 hr ] -> [ ? min ]`) paired with 4 plausible tactile
 * option keycaps. On resolution, reveals the exact conversion rule before
 * advancing to the next round.
 */
import { ArrowRight, Check, Flame, Gauge, Timer, X } from 'lucide-react-native';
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
  GAUGE_VIEWBOX_HEIGHT,
  GAUGE_VIEWBOX_WIDTH,
  GENERATOR_VERSION,
  SCORING_VERSION,
  buildTutorialRound,
  computeSessionSummary,
  createInitialMeasureCraftState,
  domainLabel,
  meanOf,
  measureCraftReducer,
  type RoundFeedbackKind,
  type UnitChoiceOption,
  type UnitConvertRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 720;
const MISS_FEEDBACK_MS = 1150;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface MeasureCraftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Clockwork Spire Brass Gauge conversion card displaying:
 *   - Domain pill (`TIME` / `LENGTH` / `WEIGHT` / `VOLUME` / `TRAVEL RATE`)
 *   - `[ 2.5 hr ]  ->  [ ? min ]` (or revealed answer `[ 150 min ]` on feedback)
 *   - Exact conversion rule pill during feedback
 */
function BrassConversionGaugeCard({
  round,
  revealAnswer,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  round: UnitConvertRound;
  revealAnswer: boolean;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const bgGradId = `${gradientPrefix}-bg`;
  const brassGradId = `${gradientPrefix}-brass`;

  const chamberTop = t.dark ? '#101634' : '#FDF4E1';
  const chamberMid = t.dark ? '#19224B' : '#F6E2B8';
  const chamberLow = t.dark ? '#252B58' : '#E7C483';
  const gearStroke = t.dark ? 'rgba(235, 196, 118, 0.16)' : 'rgba(154, 102, 22, 0.16)';
  const brassLight = t.dark ? '#F7DA8C' : '#F4CD73';
  const brassMid = t.dark ? '#D59F3E' : '#C98E2B';
  const brassDark = t.dark ? '#875814' : '#8A5A12';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(235, 196, 118, 0.38)'
          : '#CFA15A';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#090D22'
          : '#A47530';

  const gaugeAccent =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.domains.math.accent;

  const targetDisplay = revealAnswer ? round.answerDisplay : `? ${round.targetUnit}`;
  const isRate = round.domain === 'rate';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-gauge-stage' : 'gauge-stage')}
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
        viewBox={`0 0 ${GAUGE_VIEWBOX_WIDTH} ${GAUGE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={bgGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={chamberTop} />
            <Stop offset="56%" stopColor={chamberMid} />
            <Stop offset="100%" stopColor={chamberLow} />
          </LinearGradient>
          <LinearGradient id={brassGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={brassDark} />
            <Stop offset="50%" stopColor={brassLight} />
            <Stop offset="100%" stopColor={brassDark} />
          </LinearGradient>
        </Defs>

        {/* Clockwork Spire chamber backdrop */}
        <Rect
          x={0}
          y={0}
          width={GAUGE_VIEWBOX_WIDTH}
          height={GAUGE_VIEWBOX_HEIGHT}
          fill={`url(#${bgGradId})`}
        />

        {/* Engraved brass gauge dial arcs */}
        <Circle cx={160} cy={104} r={82} fill="none" stroke={gearStroke} strokeWidth={1.2} />
        <Circle
          cx={160}
          cy={104}
          r={68}
          fill="none"
          stroke={gearStroke}
          strokeWidth={1}
          strokeDasharray="4 5"
        />
        <Circle cx={38} cy={38} r={20} fill="none" stroke={gearStroke} strokeWidth={1.1} />
        <Circle cx={282} cy={38} r={20} fill="none" stroke={gearStroke} strokeWidth={1.1} />

        {/* Upper graduated gauge arc */}
        <Path
          d="M 86 42 A 84 84 0 0 1 234 42"
          fill="none"
          stroke={brassMid}
          strokeWidth={2}
          strokeLinecap="round"
          opacity={0.7}
        />
        <Line x1={160} y1={14} x2={160} y2={22} stroke={gaugeAccent} strokeWidth={2.2} />
        <Line x1={116} y1={22} x2={120} y2={29} stroke={brassMid} strokeWidth={1.4} />
        <Line x1={204} y1={22} x2={200} y2={29} stroke={brassMid} strokeWidth={1.4} />

        {/* Corner brass rivets */}
        <Circle cx={14} cy={14} r={3} fill={brassLight} stroke={brassDark} strokeWidth={1} />
        <Circle cx={306} cy={14} r={3} fill={brassLight} stroke={brassDark} strokeWidth={1} />
        <Circle cx={14} cy={174} r={3} fill={brassLight} stroke={brassDark} strokeWidth={1} />
        <Circle cx={306} cy={174} r={3} fill={brassLight} stroke={brassDark} strokeWidth={1} />

        {/* Subtle horizontal brass calibration rail */}
        <Rect
          x={28}
          y={94}
          width={264}
          height={4}
          rx={2}
          fill={`url(#${brassGradId})`}
          opacity={0.45}
        />
      </Svg>

      {/* Overlay: Domain Pill + Conversion Plates + Feedback Rule */}
      <View style={[styles.stageOverlay, { pointerEvents: 'none' }]}>
        {/* Top Domain Pill */}
        <View style={styles.domainRow}>
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-domain-pill' : 'domain-pill')}
            style={[
              styles.domainPill,
              {
                backgroundColor: t.dark
                  ? 'rgba(14, 21, 50, 0.92)'
                  : 'rgba(255, 251, 240, 0.95)',
                borderColor: t.dark ? 'rgba(235, 196, 118, 0.48)' : '#C89647',
              },
            ]}>
            <Gauge size={13} color={t.domains.math.accent} strokeWidth={2.4} />
            <Text
              style={[
                styles.domainPillText,
                { color: t.domains.math.softText, fontFamily: BrioFonts.display },
              ]}>
              {domainLabel(round.domain)}
            </Text>
          </View>
        </View>

        {/* Brass Conversion Plates: [ Source ] -> [ ? targetUnit ] */}
        <View style={[styles.conversionRow, compact ? styles.conversionRowCompact : null]}>
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-source-value' : 'source-value')}
            style={[
              styles.valuePlate,
              isRate ? styles.valuePlateWide : null,
              compact ? styles.valuePlateCompact : null,
              {
                backgroundColor: t.dark
                  ? 'rgba(18, 28, 64, 0.95)'
                  : 'rgba(255, 252, 245, 0.97)',
                borderColor: t.domains.math.accent,
                borderBottomColor: t.domains.math.lip,
              },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.plateText,
                isRate ? styles.plateTextRate : null,
                compact ? styles.plateTextCompact : null,
                { color: t.ink, fontFamily: BrioFonts.monoBold },
              ]}>
              {round.sourceDisplay}
            </Text>
          </View>

          <View
            style={[
              styles.arrowBadge,
              {
                backgroundColor: t.dark
                  ? 'rgba(26, 36, 76, 0.95)'
                  : 'rgba(255, 250, 238, 0.96)',
                borderColor: t.dark ? 'rgba(235, 196, 118, 0.5)' : '#C9974A',
              },
            ]}>
            <ArrowRight size={16} color={t.domains.math.accent} strokeWidth={2.8} />
          </View>

          <View
            testID={testId(GAME_ID, compact ? 'tutorial-target-value' : 'target-value')}
            style={[
              styles.valuePlate,
              compact ? styles.valuePlateCompact : null,
              {
                backgroundColor: revealAnswer
                  ? t.mintSoft
                  : t.dark
                    ? 'rgba(22, 32, 70, 0.92)'
                    : 'rgba(255, 248, 232, 0.96)',
                borderColor: revealAnswer
                  ? t.mint
                  : t.dark
                    ? 'rgba(235, 196, 118, 0.55)'
                    : '#C89647',
                borderBottomColor: revealAnswer
                  ? t.mintLip
                  : t.dark
                    ? '#090E24'
                    : '#9D712C',
              },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.plateText,
                compact ? styles.plateTextCompact : null,
                {
                  color: revealAnswer ? t.mintText : t.domains.math.accent,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {targetDisplay}
            </Text>
          </View>
        </View>

        {/* Bottom Feedback Rule Bar */}
        <View style={styles.feedbackSlot}>
          {feedbackKind !== null ? (
            <View
              style={styles.feedbackBarWrap}
              testID={testId(GAME_ID, compact ? 'tutorial-round-feedback' : 'round-feedback')}>
              <View
                testID={testId(GAME_ID, compact ? 'tutorial-rule-detail' : 'rule-detail')}
                style={[
                  styles.rulePill,
                  {
                    backgroundColor: t.dark
                      ? 'rgba(13, 19, 44, 0.94)'
                      : 'rgba(255, 252, 245, 0.96)',
                    borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.rulePillText,
                    { color: t.ink, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {round.ruleText}
                </Text>
              </View>

              <View
                style={[
                  styles.feedbackPill,
                  {
                    backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                    borderColor: 'rgba(255, 255, 255, 0.68)',
                  },
                ]}>
                {feedbackKind === 'correct' ? (
                  <Check size={13} color="#FFFFFF" strokeWidth={3} />
                ) : (
                  <X size={13} color="#FFFFFF" strokeWidth={3} />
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
    </View>
  );
}

type OptionButtonTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Tactile 3D option keycap (`minHeight: 58`, `borderBottomWidth: 4`).
 */
function OptionChoiceButton({
  index,
  option,
  onPress,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  index: number;
  option: UnitChoiceOption;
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
      border: t.dark ? 'rgba(164, 196, 255, 0.32)' : '#C8D6F0',
      lip: t.dark ? '#0B122C' : '#9CB2DC',
      fg: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={option.display}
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
            styles.optionPrimaryText,
            compact ? styles.optionPrimaryTextCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.monoBold },
          ]}>
          {option.display}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * 2x2 grid of 4 conversion answer choices (`minHeight: 56+` each).
 */
function OptionChoiceGrid({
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
  options: readonly UnitChoiceOption[];
  onSelect: (index: number) => void;
  disabled: boolean;
  chosenIndex: number | null;
  correctIndex: number | null;
  feedbackKind: RoundFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (idx: number): OptionButtonTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return idx === chosenIndex ? 'correct' : 'idle';
    }
    if (idx === chosenIndex) return 'wrong';
    if (idx === correctIndex) return 'hint';
    return 'idle';
  };

  const topRow = options.slice(0, 2);
  const bottomRow = options.slice(2, 4);

  return (
    <View
      style={[styles.optionGrid, compact ? styles.optionGridCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <View style={styles.optionRow}>
        {topRow.map((opt, idx) => (
          <OptionChoiceButton
            key={`opt-${idx}`}
            index={idx}
            option={opt}
            onPress={onSelect}
            disabled={disabled}
            tone={toneFor(idx)}
            compact={compact}
            testID={testId(GAME_ID, testIdPrefix, String(idx))}
            t={t}
          />
        ))}
      </View>
      <View style={styles.optionRow}>
        {bottomRow.map((opt, offset) => {
          const idx = offset + 2;
          return (
            <OptionChoiceButton
              key={`opt-${idx}`}
              index={idx}
              option={opt}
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
 *  - Step 0: `2.5 km -> ? m` -> `2,500 m`
 *  - Step 1: `1.5 hr -> ? min` -> `90 min`
 */
function MeasureCraftTutorial({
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

  const demoRound = useMemo(() => buildTutorialRound(step), [step]);

  const handleSelect = useCallback(
    (index: number) => {
      if (attempt?.correct) return;
      const correct = index === demoRound.correctIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ index, correct });
    },
    [attempt?.correct, demoRound.correctIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Exact! 1 km = 1,000 m · 2.5 × 1,000 = 2,500 m.',
          actionLabel: 'Next: Time',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '1 km = 1,000 m, so 2.5 km = 2,500 m. Try again.',
      };
    }

    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Spot on! 1 hr = 60 min · 1.5 × 60 = 90 min.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '1 hr = 60 min, so 1.5 hr = 90 min. Try again.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <BrassConversionGaugeCard
        round={demoRound}
        revealAnswer={Boolean(attempt?.correct)}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={130}
        gradientPrefix={`tutorial-gauge-${step}`}
        compact
        t={t}
      />

      <OptionChoiceGrid
        options={demoRound.options}
        onSelect={handleSelect}
        disabled={Boolean(attempt?.correct)}
        chosenIndex={attempt?.index ?? null}
        correctIndex={attempt ? demoRound.correctIndex : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-option"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function MeasureCraftScreen(props: MeasureCraftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    measureCraftReducer,
    undefined,
    createInitialMeasureCraftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof measureCraftReducer>[1]) => {
    const current = stateRef.current;
    const next = measureCraftReducer(current, action);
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

  const currentRound: UnitConvertRound | null = state.rounds[state.roundIndex] ?? null;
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

  // Brief pause-safe feedback beat showing conversion rule before next round.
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
          tiers: state.config.tiers.join(','),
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
          rateCorrect: state.stats.rateCorrect,
          rateTotal: state.stats.rateTotal,
          rateAccuracy: finalSummary.rateAccuracy,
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

  const handleSelectOption = useCallback(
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

  // Web keyboard shortcuts (`1`..`4`) select options 0..3.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === '1') {
        event.preventDefault();
        handleSelectOption(0);
      } else if (event.key === '2') {
        event.preventDefault();
        handleSelectOption(1);
      } else if (event.key === '3') {
        event.preventDefault();
        handleSelectOption(2);
      } else if (event.key === '4') {
        event.preventDefault();
        handleSelectOption(3);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectOption, state.paused, state.phase]);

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
        <MeasureCraftTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Tier badge + Mean RT */}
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
                <Gauge size={14} color={t.domains.math.softText} strokeWidth={2.3} />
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

          {/* Clockwork Spire Brass Gauge Card */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <BrassConversionGaugeCard
              round={currentRound}
              revealAnswer={state.phase === 'feedback'}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-gauge"
              t={t}
            />
          </Animated.View>

          {/* 4 Plausible Conversion Options */}
          <OptionChoiceGrid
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
          {summary.rateAccuracy !== null ? (
            <StatRow
              label="Travel rates"
              value={`${Math.round(summary.rateAccuracy * 100)}% (${state.stats.rateCorrect}/${state.stats.rateTotal})`}
              testID={testId(GAME_ID, 'result-rate-accuracy')}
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
    aspectRatio: GAUGE_VIEWBOX_WIDTH / GAUGE_VIEWBOX_HEIGHT,
    maxHeight: 224,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
  },
  stageFrameCompact: {
    maxHeight: 174,
    borderRadius: 18,
  },
  stageOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  domainRow: {
    alignItems: 'center',
  },
  domainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.25,
  },
  domainPillText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  conversionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conversionRowCompact: {
    gap: 6,
  },
  valuePlate: {
    flex: 1,
    minHeight: 58,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valuePlateWide: {
    flex: 1.45,
  },
  valuePlateCompact: {
    minHeight: 50,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 14,
  },
  plateText: {
    fontSize: 21,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  plateTextRate: {
    fontSize: 16,
  },
  plateTextCompact: {
    fontSize: 17,
  },
  arrowBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackSlot: {
    minHeight: 30,
    justifyContent: 'flex-end',
  },
  feedbackBarWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rulePill: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.25,
    alignItems: 'center',
  },
  rulePillText: {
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
  optionGrid: {
    gap: 10,
    paddingTop: 2,
  },
  optionGridCompact: {
    gap: 8,
  },
  optionRow: {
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
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionFaceCompact: {
    minHeight: 56,
    borderRadius: 14,
    paddingVertical: 8,
  },
  optionPrimaryText: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  optionPrimaryTextCompact: {
    fontSize: 16,
  },
});
