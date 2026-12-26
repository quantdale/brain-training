/**
 * Parity Dash (`speed-parity-dash`) — Coral Currents Speed + Math game screen.
 *
 * Ultra-crisp binary parity sprint:
 *  - Coral Currents reef-card stage displays surging 1–4 digit integers and
 *    quick arithmetic expressions in bold tabular display numerals.
 *  - Instant `onPressIn` tactile 3D ODD / EVEN paddles with double-fire guard
 *    and CVD-safe parity pip glyphs.
 *  - Pause-safe per-trial timer bar, live streak flame & mean RT telemetry,
 *    and a real 7-step 3-up/1-down Adaptive staircase.
 */
import { Check, Flame, Gauge, Timer, X } from 'lucide-react-native';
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
  PARITY_ADAPTIVE_LEVELS,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialParityDashState,
  meanOf,
  parityDashReducer,
  parityLabel,
  type ParityChoice,
  type ParityTrial,
  type PromptKind,
  type TrialFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 180;
const MISS_FEEDBACK_MS = 380;

const STAGE_VIEWBOX_WIDTH = 320;
const STAGE_VIEWBOX_HEIGHT = 180;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface ParityDashScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * CVD-safe parity pip glyph:
 * - ODD: 3-dot asymmetric triad (1 centered above 2)
 * - EVEN: 2×2 symmetric pair grid
 */
function ParityGlyph({
  choice,
  color,
  size = 18,
}: {
  choice: ParityChoice;
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {choice === 'odd' ? (
        <>
          <Circle cx={12} cy={6.5} r={3.1} fill={color} />
          <Circle cx={6.5} cy={17} r={3.1} fill={color} />
          <Circle cx={17.5} cy={17} r={3.1} fill={color} />
        </>
      ) : (
        <>
          <Circle cx={7} cy={7} r={3.1} fill={color} />
          <Circle cx={17} cy={7} r={3.1} fill={color} />
          <Circle cx={7} cy={17} r={3.1} fill={color} />
          <Circle cx={17} cy={17} r={3.1} fill={color} />
        </>
      )}
    </Svg>
  );
}

/**
 * Coral Currents reef-card stage displaying the surging number or quick expression.
 */
function ReefPromptStage({
  displayText,
  kind,
  feedbackKind,
  pointsDelta,
  expectedParity,
  resolvedValue,
  gradientPrefix,
  compact = false,
  t,
}: {
  displayText: string;
  kind: PromptKind;
  feedbackKind: TrialFeedbackKind | null;
  pointsDelta?: number;
  expectedParity?: ParityChoice;
  resolvedValue?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const oceanGradId = `${gradientPrefix}-ocean`;
  const crestGradId = `${gradientPrefix}-crest`;

  const bgTop = t.dark ? '#0C253B' : '#E2F6F8';
  const bgMid = t.dark ? '#103552' : '#C8ECF0';
  const bgLow = t.dark ? '#174A66' : '#A9DCE4';
  const waveBack = t.dark ? '#0A3E59' : '#6DC2CF';
  const waveFront = t.dark ? '#082A42' : '#3CA3B5';
  const coralAccent = t.dark ? '#FF9A8B' : '#E06B56';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(132, 238, 247, 0.34)'
          : '#6BB8C4';

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#051526'
          : '#3F8D9B';

  const digitFontSize = compact
    ? kind === 'expression'
      ? 34
      : 42
    : kind === 'expression'
      ? 40
      : displayText.length >= 4
        ? 48
        : 54;

  const feedbackText =
    feedbackKind === 'correct'
      ? `+${pointsDelta ?? 0}`
      : feedbackKind === 'timeout'
        ? `TIME · ${(expectedParity ?? 'even').toUpperCase()}`
        : `${pointsDelta ?? 0} · ${(expectedParity ?? 'even').toUpperCase()}`;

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
          <LinearGradient id={oceanGradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={bgTop} />
            <Stop offset="55%" stopColor={bgMid} />
            <Stop offset="100%" stopColor={bgLow} />
          </LinearGradient>
          <LinearGradient id={crestGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={coralAccent} stopOpacity="0.16" />
            <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.24" />
            <Stop offset="100%" stopColor={t.domains.speed.accent} stopOpacity="0.16" />
          </LinearGradient>
        </Defs>

        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${oceanGradId})`}
        />

        {/* Luminous current ribbon */}
        <Path
          d="M 0 58 Q 84 36 164 56 T 320 48 L 320 76 Q 236 86 156 68 T 0 82 Z"
          fill={`url(#${crestGradId})`}
        />

        {/* Coral Currents layered tide swells */}
        <Path
          d="M 0 138 Q 74 118 158 136 T 320 128 L 320 180 L 0 180 Z"
          fill={waveBack}
          opacity={t.dark ? 0.45 : 0.28}
        />
        <Path
          d="M 0 156 Q 92 140 182 156 T 320 148 L 320 180 L 0 180 Z"
          fill={waveFront}
          opacity={t.dark ? 0.55 : 0.24}
        />

        {/* Subtle coral reef bubbles */}
        <Circle cx={34} cy={34} r={5} fill={coralAccent} opacity={t.dark ? 0.26 : 0.22} />
        <Circle cx={52} cy={24} r={2.8} fill="#FFFFFF" opacity={0.45} />
        <Circle cx={284} cy={36} r={6} fill={t.domains.speed.accent} opacity={0.22} />
        <Circle cx={268} cy={24} r={3} fill="#FFFFFF" opacity={0.45} />
      </Svg>

      {/* Center sculpted reef card holding the prompt numeral */}
      <View
        style={[
          styles.promptCard,
          compact ? styles.promptCardCompact : null,
          {
            backgroundColor: t.dark
              ? 'rgba(10, 22, 46, 0.84)'
              : 'rgba(255, 253, 248, 0.94)',
            borderColor:
              feedbackKind === 'correct'
                ? t.mint
                : feedbackKind === 'wrong' || feedbackKind === 'timeout'
                  ? t.coral
                  : t.dark
                    ? 'rgba(132, 238, 247, 0.28)'
                    : 'rgba(10, 123, 138, 0.24)',
          },
        ]}>
        <Text
          testID={testId(GAME_ID, compact ? 'tutorial-prompt' : 'prompt-value')}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.promptText,
            {
              fontSize: digitFontSize,
              color: t.ink,
              fontFamily: BrioFonts.monoBold,
            },
          ]}>
          {displayText}
        </Text>
        {feedbackKind !== null &&
        feedbackKind !== 'correct' &&
        kind === 'expression' &&
        resolvedValue !== undefined ? (
          <Text
            style={[
              styles.resolvedEquation,
              { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
            ]}>
            = {resolvedValue}
          </Text>
        ) : null}
      </View>

      {/* Instant emerald/coral feedback pill */}
      {feedbackKind !== null ? (
        <View
          style={[styles.feedbackOverlayWrap, { pointerEvents: 'none' }]}
          testID={testId(GAME_ID, 'trial-feedback')}>
          <View
            style={[
              styles.feedbackPill,
              {
                backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.7)',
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
 * Tactile 3D ODD / EVEN paddle with instant `onPressIn` and double-fire guard.
 */
function ParityPaddle({
  choice,
  onSelect,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  choice: ParityChoice;
  onSelect: (choice: ParityChoice) => void;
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
    if (choice === 'odd') {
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
  }, [choice, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={parityLabel(choice)}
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
        onSelect(choice);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onSelect(choice);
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
        <ParityGlyph choice={choice} color={palette.fg} size={compact ? 18 : 22} />
        <Text
          style={[
            styles.paddleLabel,
            compact ? styles.paddleLabelCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {choice === 'odd' ? 'ODD' : 'EVEN'}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function ParityPaddleRow({
  onSelect,
  disabled,
  chosenParity,
  expectedParity,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  onSelect: (choice: ParityChoice) => void;
  disabled: boolean;
  chosenParity: ParityChoice | null;
  expectedParity: ParityChoice | null;
  feedbackKind: TrialFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: ParityChoice): PaddleFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosenParity ? 'correct' : 'idle';
    }
    if (choice === chosenParity) return 'wrong';
    if (choice === expectedParity) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.paddleRow, compact ? styles.paddleRowCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <ParityPaddle
        choice="odd"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('odd')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'odd')}
        t={t}
      />
      <ParityPaddle
        choice="even"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('even')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'even')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: `42` -> tap EVEN
 * - Step 1: `7 + 6` -> tap ODD
 */
function ParityDashTutorial({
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
    choice: ParityChoice;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        displayText: '42',
        kind: 'number' as PromptKind,
        value: 42,
        expected: 'even' as ParityChoice,
        prompt: 'Classify the number — tap EVEN for 42.',
      };
    }
    return {
      displayText: '7 + 6',
      kind: 'expression' as PromptKind,
      value: 13,
      expected: 'odd' as ParityChoice,
      prompt: 'Quick expressions appear on faster tiers — classify 7 + 6.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: ParityChoice) => {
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
          message: 'Sharp! Only the final digit decides whether an integer is Odd or Even.',
          actionLabel: 'Try Expression',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '42 ends in 2, so it divides evenly by 2 — tap EVEN.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Ready to dash! Odd + Even is always Odd (7 + 6 = 13).',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '7 + 6 equals 13, which is Odd — tap ODD.',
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

      <ReefPromptStage
        displayText={demo.displayText}
        kind={demo.kind}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsDelta={attempt ? (attempt.correct ? 140 : -35) : undefined}
        expectedParity={demo.expected}
        resolvedValue={demo.value}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <ParityPaddleRow
        onSelect={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenParity={attempt?.choice ?? null}
        expectedParity={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-paddle"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function ParityDashScreen(props: ParityDashScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    parityDashReducer,
    undefined,
    createInitialParityDashState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof parityDashReducer>[1]) => {
    const current = stateRef.current;
    const next = parityDashReducer(current, action);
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

  // Subtle card surge & miss-shake animations (native driver disabled on web).
  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentTrial: ParityTrial | null = state.trials[state.trialIndex] ?? null;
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

  // First play opens the interactive tutorial automatically.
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
        const next = applyAction({ type: 'trial-timeout', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat before surging in the next trial.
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
          roundTimeMs: state.config.roundTimeMs,
          minDigits: state.config.minDigits,
          maxDigits: state.config.maxDigits,
          expressionRate: state.config.expressionRate,
          adaptiveLevel: state.adaptiveLevel,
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
          numberCorrect: state.stats.numberCorrect,
          numberTotal: state.stats.numberTotal,
          expressionCorrect: state.stats.expressionCorrect,
          expressionTotal: state.stats.expressionTotal,
          expressionAccuracy: finalSummary.expressionAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          correctMeanReactionMs: finalSummary.correctMeanReactionMs,
          settledAdaptiveLevel: state.adaptiveLevel,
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

  const handleParityChoice = useCallback(
    (choice: ParityChoice) => {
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

  // Web keyboard shortcuts (Left/A/O = ODD, Right/D/E = EVEN).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: ParityChoice | null = null;
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'a' ||
        event.key === 'A' ||
        event.key === 'o' ||
        event.key === 'O'
      ) {
        choice = 'odd';
      } else if (
        event.key === 'ArrowRight' ||
        event.key === 'd' ||
        event.key === 'D' ||
        event.key === 'e' ||
        event.key === 'E'
      ) {
        choice = 'even';
      }
      if (choice !== null) {
        event.preventDefault();
        handleParityChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleParityChoice, state.paused, state.phase]);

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
        <ParityDashTutorial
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
                  L{state.adaptiveLevel + 1}/{PARITY_ADAPTIVE_LEVELS.length}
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

          {/* Coral Currents Reef-Card Stage */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <ReefPromptStage
              displayText={currentTrial.displayText}
              kind={currentTrial.kind}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsDelta={state.lastFeedback?.pointsDelta}
              expectedParity={state.lastFeedback?.expectedParity}
              resolvedValue={state.lastFeedback?.resolvedValue}
              gradientPrefix="play-reef"
              t={t}
            />
          </Animated.View>

          {/* Tactile 3D ODD / EVEN paddles */}
          <ParityPaddleRow
            onSelect={handleParityChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenParity={state.lastFeedback?.chosenParity ?? null}
            expectedParity={state.lastFeedback?.expectedParity ?? null}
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
              summary.correctMeanReactionMs !== null
                ? `${summary.correctMeanReactionMs} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.expressionAccuracy !== null ? (
            <StatRow
              label="Expressions"
              value={`${Math.round(summary.expressionAccuracy * 100)}% (${state.stats.expressionCorrect}/${state.stats.expressionTotal})`}
              testID={testId(GAME_ID, 'result-expressions')}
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
    gap: 14,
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
  stageFrame: {
    width: '100%',
    minHeight: 196,
    borderRadius: 24,
    borderBottomWidth: 5,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 22,
  },
  stageFrameCompact: {
    minHeight: 148,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  promptCard: {
    minWidth: 196,
    maxWidth: '94%',
    paddingHorizontal: 26,
    paddingVertical: 20,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  promptCardCompact: {
    minWidth: 156,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 16,
  },
  promptText: {
    fontWeight: '800',
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  resolvedEquation: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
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
    gap: 14,
    paddingTop: 4,
  },
  paddleRowCompact: {
    gap: 10,
    paddingTop: 2,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: 76,
  },
  paddleTouchWrapCompact: {
    minHeight: 60,
  },
  paddleFace: {
    flex: 1,
    minHeight: 76,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  paddleFaceCompact: {
    minHeight: 60,
    borderRadius: 16,
    borderBottomWidth: 4,
    gap: 8,
  },
  paddleLabel: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  paddleLabelCompact: {
    fontSize: 18,
    letterSpacing: 0.9,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
