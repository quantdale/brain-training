/**
 * Letter Surge (`speed-vowel-sprint`) — Coral Reef Speed + Language sprint screen.
 *
 * Dual-mode orthographic & lexical decision speed sprint:
 *  - Mode 1 (`letter`, Easy / Adaptive Levels 0..2): Crisp single-letter runes
 *    (`A, E, I, O, U` vs unambiguous consonants — never `Y`) classified via
 *    `VOWEL` / `CONSONANT` paddles.
 *  - Mode 2 (`lexical`, Normal–Expert / Adaptive Levels 3..6): Meyer &
 *    Schvaneveldt lexical decision task flashing 4–5 letter uppercase tokens
 *    from a 120-item bank (60 real words + 60 pseudowords) with Seen-Item LRU
 *    rotation and `REAL WORD` / `FAKE WORD` paddles.
 */
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Flame,
  Gauge,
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
  Circle,
  Defs,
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
  getSeenIds,
  isDevBuild,
  liveAudioHaptics,
  parseGameDefinitionJson,
  systemClock,
  testId,
  type Clock,
  type GameScreenProps,
} from '@/sdk';

import {
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  LETTER_SURGE_ADAPTIVE_LEVELS,
  SCORING_VERSION,
  TUTORIAL_LETTER,
  TUTORIAL_PSEUDOWORD,
  computeSessionSummary,
  createInitialLetterSurgeState,
  letterSurgeReducer,
  markLexicalItemsSeen,
  meanOf,
  modeLabelsFor,
  type LetterSurgeTrial,
  type SprintMode,
  type SprintSide,
  type TrialFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 180;
const MISS_FEEDBACK_MS = 380;

const PADDLE_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 64);
const PADDLE_COMPACT_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 56);

const STAGE_VIEWBOX_WIDTH = 320;
const STAGE_VIEWBOX_HEIGHT = 180;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface LetterSurgeScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Crisp mode banner announcing `VOWEL OR CONSONANT` vs `REAL OR FAKE WORD`,
 * with a golden shift badge whenever Adaptive mode escalates into lexical play.
 */
function ModeHeaderBanner({
  mode,
  modeHeader,
  isModeShift,
  compact = false,
  t,
}: {
  mode: SprintMode;
  modeHeader: string;
  isModeShift: boolean;
  compact?: boolean;
  t: BrioTheme;
}) {
  const accent = mode === 'lexical' ? t.domains.speed.accent : t.primary;
  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-mode-banner' : 'mode-banner')}
      style={[
        styles.modeBanner,
        compact ? styles.modeBannerCompact : null,
        {
          backgroundColor: t.dark ? 'rgba(14, 28, 52, 0.90)' : '#FFF8F4',
          borderColor: isModeShift ? t.amber : hexAlpha(accent, 0.45),
        },
      ]}>
      <View
        style={[
          styles.modeTagDot,
          { backgroundColor: accent },
        ]}
      />
      <Text
        testID={testId(GAME_ID, compact ? 'tutorial-mode-header' : 'mode-header')}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.modeHeaderText,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {modeHeader}
      </Text>
      {isModeShift ? (
        <View
          testID={testId(GAME_ID, 'mode-shift-badge')}
          style={[
            styles.modeShiftBadge,
            {
              backgroundColor: t.amber,
              borderColor: hexAlpha('#FFFFFF', 0.65),
            },
          ]}>
          <Sparkles size={12} color={t.amberOn} strokeWidth={2.8} />
          <Text
            style={[
              styles.modeShiftText,
              { color: t.amberOn, fontFamily: BrioFonts.monoBold },
            ]}>
            LEXICAL SHIFT
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Coral Reef surge plaque displaying either a single crisp rune (`E`) or a
 * 4–5 letter uppercase lexical decision token (`CRISP` / `BLORN`).
 */
function CoralReefSurgePlaque({
  mode,
  stimulus,
  feedbackKind,
  pointsDelta,
  expectedPaddleLabel,
  gradientPrefix,
  compact = false,
  t,
}: {
  mode: SprintMode;
  stimulus: string;
  feedbackKind: TrialFeedbackKind | null;
  pointsDelta?: number;
  expectedPaddleLabel?: string;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const reefGradId = `${gradientPrefix}-reef`;
  const surgeGradId = `${gradientPrefix}-surge`;

  const bgTop = t.dark ? '#1C1A33' : '#FFF1EB';
  const bgMid = t.dark ? '#281F3D' : '#FFE0D4';
  const bgLow = t.dark ? '#12314A' : '#CBEFF2';
  const coralRidge = t.dark ? '#FF8773' : '#EB6D59';
  const tideWave = t.dark ? '#0B415C' : '#58B9C7';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(255, 160, 140, 0.36)'
          : '#E08875';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A162B'
          : '#B85A4A';

  const stimulusFontSize =
    mode === 'letter'
      ? compact
        ? 54
        : 68
      : compact
        ? 36
        : 46;

  const feedbackText =
    feedbackKind === 'correct'
      ? `+${pointsDelta ?? 0}`
      : feedbackKind === 'timeout'
        ? `TIME · ${expectedPaddleLabel ?? ''}`
        : `${pointsDelta ?? 0} · ${expectedPaddleLabel ?? ''}`;

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-stage' : 'prompt-stage')}
      style={[
        styles.stageFrame,
        compact ? styles.stageFrameCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
          backgroundColor: bgMid,
        },
      ]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${STAGE_VIEWBOX_WIDTH} ${STAGE_VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={reefGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={bgTop} />
            <Stop offset="58%" stopColor={bgMid} />
            <Stop offset="100%" stopColor={bgLow} />
          </LinearGradient>
          <LinearGradient id={surgeGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={coralRidge} stopOpacity="0.22" />
            <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.26" />
            <Stop offset="100%" stopColor={tideWave} stopOpacity="0.22" />
          </LinearGradient>
        </Defs>

        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${reefGradId})`}
        />

        <Path
          d="M 0 54 Q 78 30 162 52 T 320 44 L 320 72 Q 240 84 158 64 T 0 78 Z"
          fill={`url(#${surgeGradId})`}
        />

        <Path
          d="M 0 138 Q 76 118 160 136 T 320 128 L 320 180 L 0 180 Z"
          fill={coralRidge}
          opacity={t.dark ? 0.28 : 0.20}
        />
        <Path
          d="M 0 156 Q 94 140 184 156 T 320 148 L 320 180 L 0 180 Z"
          fill={tideWave}
          opacity={t.dark ? 0.45 : 0.28}
        />

        <Circle cx={34} cy={30} r={5} fill={coralRidge} opacity={0.28} />
        <Circle cx={52} cy={20} r={2.6} fill="#FFFFFF" opacity={0.5} />
        <Circle cx={286} cy={32} r={6} fill={tideWave} opacity={0.26} />
        <Circle cx={270} cy={20} r={2.8} fill="#FFFFFF" opacity={0.5} />
      </Svg>

      <View
        style={[
          styles.plaqueCard,
          compact ? styles.plaqueCardCompact : null,
          {
            backgroundColor: t.dark
              ? 'rgba(12, 22, 44, 0.88)'
              : 'rgba(255, 253, 250, 0.96)',
            borderColor:
              feedbackKind === 'correct'
                ? t.mint
                : feedbackKind === 'wrong' || feedbackKind === 'timeout'
                  ? t.coral
                  : t.dark
                    ? 'rgba(255, 165, 145, 0.32)'
                    : 'rgba(210, 96, 76, 0.28)',
          },
        ]}>
        <Text
          testID={testId(GAME_ID, compact ? 'tutorial-prompt' : 'prompt-value')}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.stimulusText,
            {
              fontSize: stimulusFontSize,
              letterSpacing: mode === 'letter' ? 1 : 3.5,
              color: t.ink,
              fontFamily: BrioFonts.display,
            },
          ]}>
          {stimulus}
        </Text>
      </View>

      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'trial-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.72)',
              },
            ]}>
            {feedbackKind === 'correct' ? (
              <Check size={14} color="#FFFFFF" strokeWidth={3} />
            ) : (
              <X size={14} color="#FFFFFF" strokeWidth={3} />
            )}
            <Text style={[styles.feedbackPillText, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackText}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

type PaddleFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Wide sculpted 3D sprint paddle (`minHeight: Math.max(MIN_TOUCH_TARGET, 64)`)
 * with instant `onPressIn` response and a double-fire guard ignoring trailing
 * `onPress` events.
 */
function SprintPaddle({
  side,
  label,
  onSelect,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  side: SprintSide;
  label: string;
  onSelect: (side: SprintSide) => void;
  disabled: boolean;
  tone?: PaddleFeedbackTone;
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
    if (side === 'left') {
      return {
        bg: t.primary,
        border: hexAlpha('#FFFFFF', 0.25),
        lip: t.primaryLip,
        fg: t.primaryOn,
      };
    }
    return {
      bg: t.domains.speed.accent,
      border: hexAlpha('#FFFFFF', 0.25),
      lip: t.domains.speed.lip,
      fg: t.domains.speed.onAccent,
    };
  }, [side, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        Animated.spring(pressY, {
          toValue: 4,
          stiffness: 600,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
        onSelect(side);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onSelect(side);
      }}
      onPressOut={() => {
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 440,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={[
        styles.paddleTouchWrap,
        compact ? styles.paddleTouchWrapCompact : null,
      ]}>
      <Animated.View
        style={[
          styles.paddleFace,
          compact ? styles.paddleFaceCompact : null,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {side === 'left' ? (
          <ArrowLeft size={compact ? 17 : 20} color={palette.fg} strokeWidth={2.8} />
        ) : null}
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.paddleLabel,
            compact ? styles.paddleLabelCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
        {side === 'right' ? (
          <ArrowRight size={compact ? 17 : 20} color={palette.fg} strokeWidth={2.8} />
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

function SprintPaddleRow({
  leftLabel,
  rightLabel,
  onSelect,
  disabled,
  chosenSide,
  expectedSide,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  leftLabel: string;
  rightLabel: string;
  onSelect: (side: SprintSide) => void;
  disabled: boolean;
  chosenSide: SprintSide | null;
  expectedSide: SprintSide | null;
  feedbackKind: TrialFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (side: SprintSide): PaddleFeedbackTone => {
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
      style={[styles.paddleRow, compact ? styles.paddleRowCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <SprintPaddle
        side="left"
        label={leftLabel}
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('left')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'left')}
        t={t}
      />
      <SprintPaddle
        side="right"
        label={rightLabel}
        onSelect={onSelect}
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
 * Interactive 2-step guided practice inside `<TutorialFrame>`:
 * - Step 0: letter `E` -> tap `VOWEL`
 * - Step 1: lexical token `BLORN` -> tap `FAKE WORD`
 */
function LetterSurgeTutorial({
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
    choice: SprintSide;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      const labels = modeLabelsFor('letter');
      return {
        mode: 'letter' as SprintMode,
        stimulus: TUTORIAL_LETTER,
        expected: 'left' as SprintSide,
        labels,
        expectedLabel: labels.leftLabel,
        prompt: 'Classify single runes fast — tap VOWEL for E.',
      };
    }
    const labels = modeLabelsFor('lexical');
    return {
      mode: 'lexical' as SprintMode,
      stimulus: TUTORIAL_PSEUDOWORD,
      expected: 'right' as SprintSide,
      labels,
      expectedLabel: labels.rightLabel,
      prompt: 'Higher speeds shift to real vs. fake words — tap FAKE WORD for BLORN.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: SprintSide) => {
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
          message: 'Sharp eye! E is one of the 5 clear vowels (A, E, I, O, U).',
          actionLabel: 'Next Sprint',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'E is a vowel — tap VOWEL on the left.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Ready to surge! BLORN is a pronounceable fake word.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'BLORN is not an English word — tap FAKE WORD on the right.',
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

      <ModeHeaderBanner
        mode={demo.mode}
        modeHeader={demo.labels.modeHeader}
        isModeShift={step === 1}
        compact
        t={t}
      />

      <CoralReefSurgePlaque
        mode={demo.mode}
        stimulus={demo.stimulus}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsDelta={attempt ? (attempt.correct ? 140 : -35) : undefined}
        expectedPaddleLabel={demo.expectedLabel}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <SprintPaddleRow
        leftLabel={demo.labels.leftLabel}
        rightLabel={demo.labels.rightLabel}
        onSelect={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenSide={attempt?.choice ?? null}
        expectedSide={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-paddle"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function LetterSurgeScreen(props: LetterSurgeScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    letterSurgeReducer,
    undefined,
    createInitialLetterSurgeState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof letterSurgeReducer>[1]) => {
      const current = stateRef.current;
      const next = letterSurgeReducer(current, action);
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

  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentTrial: LetterSurgeTrial | null = state.trials[state.trialIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.94);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 480,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [cardScale, reducedMotion, state.phase, state.trialIndex]);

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
        duration: 40,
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
        duration: 45,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 40,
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

  // Pause-safe per-trial countdown timer.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.trialDeadlineMs) {
        const trial = current.trials[current.trialIndex];
        const next = applyAction({ type: 'trial-timeout', nowMs });
        if (next !== null) {
          if (trial && trial.mode === 'lexical') {
            markLexicalItemsSeen([trial.itemId]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Pause-safe feedback beat before surging in the next rune/word.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct' ? CORRECT_FEEDBACK_MS : MISS_FEEDBACK_MS;

  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'advance-trial', nowMs: clock.now() });
      if (next?.phase === 'results') {
        liveAudioHaptics.feedback('success');
      }
    },
    feedbackDurationMs,
    `trial-${state.trialIndex}`,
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
    if (state.usedLexicalIds.length > 0) {
      markLexicalItemsSeen(state.usedLexicalIds);
    }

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
          trials: state.config.trials,
          mode: state.config.mode,
          roundTimeMs: state.config.roundTimeMs,
          adaptiveLevel: state.adaptiveLevel,
          contentVersion: CONTENT_VERSION,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          trialsPlayed: state.stats.trialsPlayed,
          correctCount: state.stats.correctCount,
          wrongCount: state.stats.wrongCount,
          timeoutCount: state.stats.timeoutCount,
          accuracy: finalSummary.accuracy,
          letterTotal: state.stats.letterTotal,
          letterCorrect: state.stats.letterCorrect,
          letterAccuracy: finalSummary.letterAccuracy,
          lexicalTotal: state.stats.lexicalTotal,
          lexicalCorrect: state.stats.lexicalCorrect,
          lexicalAccuracy: finalSummary.lexicalAccuracy,
          maxStreak: state.stats.maxStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
          settledAdaptiveLevel: state.adaptiveLevel,
          usedLexicalCount: state.usedLexicalIds.length,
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
    state.usedLexicalIds,
  ]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    if (current.phase === 'results') {
      session.completeIfActive();
    }
    const seed = resolveSessionSeed(sessionSeed);
    const seenItemIds = getSeenIds(GAME_ID);
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
        seenItemIds,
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

  const handleSprintChoice = useCallback(
    (choice: SprintSide) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const trial = current.trials[current.trialIndex];
      const next = applyAction({ type: 'answer', choice, nowMs: clock.now() });
      if (next === null) return;
      if (trial && trial.mode === 'lexical') {
        markLexicalItemsSeen([trial.itemId]);
      }
      liveAudioHaptics.feedback(
        next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong',
      );
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (ArrowLeft / A = Left paddle, ArrowRight / D = Right paddle).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: SprintSide | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        choice = 'left';
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        choice = 'right';
      }
      if (choice !== null) {
        event.preventDefault();
        handleSprintChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSprintChoice, state.paused, state.phase]);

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
        const seenItemIds = getSeenIds(GAME_ID);
        session.beginIfIdle((identity) => {
          applyAction({
            type: 'start-session',
            sessionId: identity.sessionId,
            startedAtMs: identity.startedAtMs,
            nowMs: clock.now(),
            seed,
            seenItemIds,
          });
        });
      }
      applyAction({ type: 'force-complete', outcome });
    },
    [applyAction, clock, session, sessionSeed],
  );

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const liveMeanRt = meanOf(state.stats.correctReactionTimesMs);
  const timerProgress =
    currentTrial && currentTrial.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.trialRemainingMs / currentTrial.timeLimitMs))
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
          testID={testId(GAME_ID, 'trial', String(state.trialIndex + 1))}>
          {Math.min(state.trialIndex + 1, state.config.trials)}/{state.config.trials}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{
        value: Math.min(state.trialIndex + 1, state.config.trials),
        total: state.config.trials,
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
        <LetterSurgeTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentTrial !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + optional Adaptive tier + Mean RT */}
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

            {state.difficulty === 'adaptive' ? (
              <View
                testID={testId(GAME_ID, 'adaptive-tier')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.speed.soft,
                    borderColor: t.domains.speed.softBorder,
                  },
                ]}>
                <Gauge size={14} color={t.domains.speed.softText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    {
                      color: t.domains.speed.softText,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  L{state.adaptiveLevel + 1}/{LETTER_SURGE_ADAPTIVE_LEVELS.length}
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

          {/* Per-trial countdown bar */}
          <View
            testID={testId(GAME_ID, 'trial-timer-bar')}
            style={[styles.timerTrack, { backgroundColor: t.track }]}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${Math.round(timerProgress * 100)}%`,
                  backgroundColor: timerUrgent
                    ? t.coral
                    : t.domains.speed.accent,
                },
              ]}
            />
          </View>

          {/* Crisp mode header (VOWEL OR CONSONANT vs REAL OR FAKE WORD) */}
          <ModeHeaderBanner
            mode={currentTrial.mode}
            modeHeader={currentTrial.modeHeader}
            isModeShift={currentTrial.isModeShift}
            t={t}
          />

          {/* Coral Reef surge plaque */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <CoralReefSurgePlaque
              mode={currentTrial.mode}
              stimulus={currentTrial.stimulus}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsDelta={state.lastFeedback?.pointsDelta}
              expectedPaddleLabel={state.lastFeedback?.expectedPaddleLabel}
              gradientPrefix="play-surge"
              t={t}
            />
          </Animated.View>

          {/* Wide sculpted 3D sprint paddles */}
          <SprintPaddleRow
            leftLabel={currentTrial.leftLabel}
            rightLabel={currentTrial.rightLabel}
            onSelect={handleSprintChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenSide={state.lastFeedback?.chosenSide ?? null}
            expectedSide={state.lastFeedback?.expectedSide ?? null}
            feedbackKind={state.lastFeedback?.kind ?? null}
            testIdPrefix="paddle"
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.trialsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Mean reaction"
            value={
              summary.meanCorrectRtMs !== null
                ? `${summary.meanCorrectRtMs} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.lexicalAccuracy !== null ? (
            <StatRow
              label="Lexical accuracy"
              value={`${Math.round(summary.lexicalAccuracy * 100)}% (${state.stats.lexicalCorrect}/${state.stats.lexicalTotal})`}
              testID={testId(GAME_ID, 'result-lexical-accuracy')}
            />
          ) : null}
          <StatRow
            label="Best streak"
            value={String(state.stats.maxStreak)}
            testID={testId(GAME_ID, 'result-max-streak')}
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
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  modeBannerCompact: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
  },
  modeTagDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modeHeaderText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  modeShiftBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  modeShiftText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  stageFrame: {
    width: '100%',
    minHeight: 186,
    borderRadius: 24,
    borderBottomWidth: 5,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 20,
  },
  stageFrameCompact: {
    minHeight: 140,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  plaqueCard: {
    minWidth: 212,
    maxWidth: '94%',
    paddingHorizontal: 26,
    paddingVertical: 20,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plaqueCardCompact: {
    minWidth: 168,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 16,
  },
  stimulusText: {
    fontWeight: '800',
    textAlign: 'center',
  },
  feedbackOverlayWrap: {
    position: 'absolute',
    bottom: 10,
    right: 12,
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
  paddleRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: 12,
    paddingTop: 2,
  },
  paddleRowCompact: {
    gap: 10,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: PADDLE_MIN_HEIGHT,
  },
  paddleTouchWrapCompact: {
    minHeight: PADDLE_COMPACT_MIN_HEIGHT,
  },
  paddleFace: {
    flex: 1,
    minHeight: PADDLE_MIN_HEIGHT,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  paddleFaceCompact: {
    minHeight: PADDLE_COMPACT_MIN_HEIGHT,
    borderRadius: 16,
    borderBottomWidth: 4,
    gap: 6,
    paddingHorizontal: 10,
  },
  paddleLabel: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  paddleLabelCompact: {
    fontSize: 14,
    letterSpacing: 0.5,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
