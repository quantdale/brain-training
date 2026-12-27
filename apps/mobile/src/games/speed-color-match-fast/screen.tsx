/**
 * Chroma Flash (`speed-color-match-fast`) — Coral Reef perceptual-verbal color sprint.
 *
 * Distinct from Color Stroop: the word label is ALWAYS rendered in neutral
 * high-contrast ink (`t.ink` — dark slate on light / crisp paper on dark) so
 * there is zero ink-vs-word interference.
 *
 * Colorblind-safe accessibility: every color in the 6-hue Reef palette pairs a
 * vivid hue with a consistent geometric emblem (`● ▲ ■ ◆ ★ ⬡`) on the swatch
 * corner AND a matching small geometric icon cue next to the neutral color label.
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
  CHROMA_FLASH_ADAPTIVE_LEVELS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  choiceLabel,
  chromaFlashReducer,
  computeSessionSummary,
  createInitialChromaFlashState,
  getReefColor,
  type ChromaFlashTrial,
  type MatchChoice,
  type ReefColorId,
  type ReefEmblemShape,
  type TrialFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 200;
const MISS_FEEDBACK_MS = 420;

const STAGE_VIEWBOX_WIDTH = 320;
const STAGE_VIEWBOX_HEIGHT = 216;

const PADDLE_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 64);
const PADDLE_COMPACT_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 56);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface ChromaFlashScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Consistent geometric emblem SVG (`● ▲ ■ ◆ ★ ⬡`) paired 1-to-1 with each Reef
 * color so color-vision-deficient players can sprint at full accuracy.
 */
function ReefEmblemSvg({
  shape,
  color,
  size = 18,
}: {
  shape: ReefEmblemShape;
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {shape === 'circle' ? (
        <Circle cx={12} cy={12} r={8} fill={color} />
      ) : shape === 'triangle' ? (
        <Polygon points="12,3.5 21,19.5 3,19.5" fill={color} />
      ) : shape === 'square' ? (
        <Rect x={4.5} y={4.5} width={15} height={15} rx={2.5} fill={color} />
      ) : shape === 'diamond' ? (
        <Polygon points="12,2.5 21,12 12,21.5 3,12" fill={color} />
      ) : shape === 'star' ? (
        <Polygon
          points="12,2.4 14.9,8.4 21.4,9.3 16.7,13.9 17.8,20.4 12,17.3 6.2,20.4 7.3,13.9 2.6,9.3 9.1,8.4"
          fill={color}
        />
      ) : (
        <Polygon
          points="12,2.8 20,7.4 20,16.6 12,21.2 4,16.6 4,7.4"
          fill="none"
          stroke={color}
          strokeWidth={2.8}
          strokeLinejoin="round"
        />
      )}
    </Svg>
  );
}

/**
 * Coral Reef luminous swatch plaque stacked cleanly above a neutral-ink bold
 * color-name plaque (zero Stroop ink-vs-word interference).
 */
function ChromaReefStage({
  swatchColorId,
  labelColorId,
  feedbackKind,
  pointsDelta,
  expectedChoice,
  gradientPrefix,
  compact = false,
  t,
}: {
  swatchColorId: ReefColorId;
  labelColorId: ReefColorId;
  feedbackKind: TrialFeedbackKind | null;
  pointsDelta?: number;
  expectedChoice?: MatchChoice;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const swatch = getReefColor(swatchColorId);
  const labelColor = getReefColor(labelColorId);

  const oceanGradId = `${gradientPrefix}-ocean`;
  const sheenGradId = `${gradientPrefix}-sheen`;

  const bgTop = t.dark ? '#0B2438' : '#E2F5F8';
  const bgMid = t.dark ? '#103450' : '#CBEBF0';
  const bgLow = t.dark ? '#164964' : '#AEDCE5';
  const waveBack = t.dark ? '#0A3E59' : '#73C4D0';
  const waveFront = t.dark ? '#082A42' : '#40A6B8';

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

  const expectedBadge = expectedChoice === 'match' ? 'MATCH' : 'MISMATCH';
  const feedbackText =
    feedbackKind === 'correct'
      ? `+${pointsDelta ?? 0}`
      : feedbackKind === 'timeout'
        ? `TIME · ${expectedBadge}`
        : `${pointsDelta ?? 0} · ${expectedBadge}`;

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
          <LinearGradient id={sheenGradId} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={swatch.glowHex} stopOpacity="0.24" />
            <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <Stop offset="100%" stopColor={swatch.swatchHex} stopOpacity="0.20" />
          </LinearGradient>
        </Defs>

        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${oceanGradId})`}
        />

        {/* Luminous reef current ribbon */}
        <Path
          d="M 0 64 Q 84 44 166 64 T 320 56 L 320 84 Q 236 96 154 78 T 0 92 Z"
          fill={`url(#${sheenGradId})`}
        />

        {/* Layered coral currents */}
        <Path
          d="M 0 166 Q 74 146 158 164 T 320 156 L 320 216 L 0 216 Z"
          fill={waveBack}
          opacity={t.dark ? 0.45 : 0.28}
        />
        <Path
          d="M 0 186 Q 92 170 182 186 T 320 178 L 320 216 L 0 216 Z"
          fill={waveFront}
          opacity={t.dark ? 0.55 : 0.24}
        />

        <Circle cx={30} cy={30} r={5} fill={swatch.glowHex} opacity={0.34} />
        <Circle cx={48} cy={22} r={2.8} fill="#FFFFFF" opacity={0.48} />
        <Circle cx={288} cy={32} r={6} fill={swatch.swatchHex} opacity={0.28} />
        <Circle cx={270} cy={22} r={3} fill="#FFFFFF" opacity={0.48} />
      </Svg>

      {/* Luminous Reef Swatch Plaque */}
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-swatch' : 'swatch-plaque')}
        accessibilityLabel={`${swatch.label} ${swatch.symbol}`}
        style={[
          styles.swatchPlaque,
          compact ? styles.swatchPlaqueCompact : null,
          {
            backgroundColor: swatch.swatchHex,
            borderColor: hexAlpha('#FFFFFF', 0.55),
            borderBottomColor: swatch.rimHex,
          },
        ]}>
        {/* Specular reef sheen highlight */}
        <View
          style={[
            styles.swatchSheen,
            { backgroundColor: hexAlpha(swatch.glowHex, 0.45), pointerEvents: 'none' },
          ]}
        />

        {/* Subtle geometric corner emblem for CVD-safe recognition */}
        <View
          testID={testId(
            GAME_ID,
            compact ? 'tutorial-swatch-emblem' : 'swatch-emblem',
          )}
          accessibilityLabel={swatch.symbol}
          style={[
            styles.swatchCornerBadge,
            {
              backgroundColor: 'rgba(12, 20, 34, 0.28)',
              borderColor: 'rgba(255, 255, 255, 0.45)',
            },
          ]}>
          <ReefEmblemSvg
            shape={swatch.emblem}
            color="#FFFFFF"
            size={compact ? 15 : 17}
          />
        </View>
      </View>

      {/* Neutral-ink bold color-name plaque (ALWAYS neutral ink, never Stroop-colored) */}
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-label' : 'label-plaque')}
        accessibilityLabel={labelColor.label}
        style={[
          styles.labelPlaque,
          compact ? styles.labelPlaqueCompact : null,
          {
            backgroundColor: t.dark
              ? 'rgba(10, 22, 46, 0.92)'
              : 'rgba(255, 253, 248, 0.97)',
            borderColor:
              feedbackKind === 'correct'
                ? t.mint
                : feedbackKind === 'wrong' || feedbackKind === 'timeout'
                  ? t.coral
                  : t.dark
                    ? 'rgba(132, 238, 247, 0.30)'
                    : 'rgba(10, 123, 138, 0.24)',
          },
        ]}>
        <View
          testID={testId(
            GAME_ID,
            compact ? 'tutorial-label-emblem' : 'label-emblem',
          )}
          accessibilityLabel={labelColor.symbol}
          style={[
            styles.labelEmblemBadge,
            {
              backgroundColor: t.dark
                ? 'rgba(255, 255, 255, 0.08)'
                : 'rgba(15, 23, 42, 0.06)',
              borderColor: t.border,
            },
          ]}>
          <ReefEmblemSvg
            shape={labelColor.emblem}
            color={t.ink}
            size={compact ? 14 : 16}
          />
        </View>
        <Text
          testID={testId(GAME_ID, compact ? 'tutorial-label-text' : 'label-text')}
          style={[
            styles.labelText,
            compact ? styles.labelTextCompact : null,
            {
              color: t.ink,
              fontFamily: BrioFonts.display,
            },
          ]}>
          {labelColor.label}
        </Text>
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
 * Tactile 3D MISMATCH (Left) / MATCH (Right) paddle with instant `onPressIn`
 * and double-fire guard.
 */
function SprintPaddle({
  choice,
  onSelect,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  choice: MatchChoice;
  onSelect: (choice: MatchChoice) => void;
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
    if (choice === 'match') {
      return {
        bg: t.domains.speed.accent,
        border: hexAlpha('#FFFFFF', 0.25),
        lip: t.domains.speed.lip,
        fg: t.domains.speed.onAccent,
      };
    }
    return {
      bg: t.primary,
      border: hexAlpha('#FFFFFF', 0.25),
      lip: t.primaryLip,
      fg: t.primaryOn,
    };
  }, [choice, t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={choiceLabel(choice)}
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
        {choice === 'match' ? (
          <Check size={compact ? 18 : 20} color={palette.fg} strokeWidth={3} />
        ) : (
          <X size={compact ? 18 : 20} color={palette.fg} strokeWidth={3} />
        )}
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.paddleLabel,
            compact ? styles.paddleLabelCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {choice === 'match' ? 'MATCH' : 'MISMATCH'}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function SprintPaddleRow({
  onSelect,
  disabled,
  chosenChoice,
  expectedChoice,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  onSelect: (choice: MatchChoice) => void;
  disabled: boolean;
  chosenChoice: MatchChoice | null;
  expectedChoice: MatchChoice | null;
  feedbackKind: TrialFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: MatchChoice): PaddleFeedbackTone => {
    if (feedbackKind === null) return 'idle';
    if (feedbackKind === 'correct') {
      return choice === chosenChoice ? 'correct' : 'idle';
    }
    if (choice === chosenChoice) return 'wrong';
    if (choice === expectedChoice) return 'hint';
    return 'idle';
  };

  return (
    <View
      style={[styles.paddleRow, compact ? styles.paddleRowCompact : null]}
      testID={testId(GAME_ID, testIdPrefix)}>
      <SprintPaddle
        choice="mismatch"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('mismatch')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'mismatch')}
        t={t}
      />
      <SprintPaddle
        choice="match"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('match')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'match')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: Ocean swatch + "OCEAN" -> tap MATCH
 * - Step 1: Coral swatch + "AMBER" -> tap MISMATCH
 */
function ChromaFlashTutorial({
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
    choice: MatchChoice;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        swatchColorId: 'ocean' as ReefColorId,
        labelColorId: 'ocean' as ReefColorId,
        expected: 'match' as MatchChoice,
        prompt: 'Ocean swatch and OCEAN label — tap MATCH.',
      };
    }
    return {
      swatchColorId: 'coral' as ReefColorId,
      labelColorId: 'amber' as ReefColorId,
      expected: 'mismatch' as MatchChoice,
      prompt: 'Coral swatch above AMBER label — tap MISMATCH.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: MatchChoice) => {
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
          message: 'Exact match! Both swatch and ▲ emblem confirm OCEAN.',
          actionLabel: 'Try a Mismatch',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'The Ocean swatch matches the OCEAN label — tap MATCH.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Sharp catch! Coral (●) does not match AMBER (■).',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'The swatch is Coral while the label says AMBER — tap MISMATCH.',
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

      <ChromaReefStage
        swatchColorId={demo.swatchColorId}
        labelColorId={demo.labelColorId}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsDelta={attempt ? (attempt.correct ? 150 : -35) : undefined}
        expectedChoice={demo.expected}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <SprintPaddleRow
        onSelect={handleTap}
        disabled={Boolean(attempt?.correct)}
        chosenChoice={attempt?.choice ?? null}
        expectedChoice={attempt ? demo.expected : null}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        compact
        testIdPrefix="tutorial-paddle"
        t={t}
      />
    </TutorialFrame>
  );
}

export default function ChromaFlashScreen(props: ChromaFlashScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    chromaFlashReducer,
    undefined,
    createInitialChromaFlashState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof chromaFlashReducer>[1]) => {
    const current = stateRef.current;
    const next = chromaFlashReducer(current, action);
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
        (current.phase === 'playing' || current.phase === 'feedback') && !current.paused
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

  // Subtle card surge & miss-shake animations (native driver disabled on web).
  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentTrial: ChromaFlashTrial | null = state.trials[state.trialIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.95);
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

  // Brief pause-safe feedback beat before surging in the next swatch.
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
          paletteSize: state.config.paletteSize,
          roundTimeMs: state.config.roundTimeMs,
          closeLureProbability: state.config.closeLureProbability,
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
          matchCorrect: state.stats.matchCorrect,
          matchTotal: state.stats.matchTotal,
          mismatchCorrect: state.stats.mismatchCorrect,
          mismatchTotal: state.stats.mismatchTotal,
          closeLureCorrect: state.stats.closeLureCorrect,
          closeLureTotal: state.stats.closeLureTotal,
          closeLureAccuracy: finalSummary.closeLureAccuracy,
          maxStreak: state.stats.maxStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
          fastestRtMs: finalSummary.fastestRtMs,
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

  const handleMatchChoice = useCallback(
    (choice: MatchChoice) => {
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

  // Web keyboard shortcuts: Left/A = MISMATCH, Right/D = MATCH.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: MatchChoice | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        choice = 'mismatch';
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        choice = 'match';
      }
      if (choice !== null) {
        event.preventDefault();
        handleMatchChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleMatchChoice, state.paused, state.phase]);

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

  const liveMeanRt = state.stats.meanCorrectRtMs;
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
        <ChromaFlashTutorial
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
                  L{state.adaptiveLevel + 1}/{CHROMA_FLASH_ADAPTIVE_LEVELS.length}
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

          {/* Coral Reef Swatch + Neutral Label Stage */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <ChromaReefStage
              swatchColorId={currentTrial.swatchColorId}
              labelColorId={currentTrial.labelColorId}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsDelta={state.lastFeedback?.pointsDelta}
              expectedChoice={state.lastFeedback?.expectedChoice}
              gradientPrefix="play-chroma-reef"
              t={t}
            />
          </Animated.View>

          {/* Sculpted 3D MISMATCH (Left) / MATCH (Right) paddles */}
          <SprintPaddleRow
            onSelect={handleMatchChoice}
            disabled={state.phase !== 'playing' || state.paused}
            chosenChoice={state.lastFeedback?.chosenChoice ?? null}
            expectedChoice={state.lastFeedback?.expectedChoice ?? null}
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.trialsPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Mean reaction"
            value={
              summary.meanCorrectRtMs !== null ? `${summary.meanCorrectRtMs} ms` : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          <StatRow
            label="Fastest reaction"
            value={summary.fastestRtMs !== null ? `${summary.fastestRtMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-fastest-rt')}
          />
          <StatRow
            label="Best streak"
            value={String(summary.maxStreak)}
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
    minHeight: 224,
    borderRadius: 24,
    borderBottomWidth: 5,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 20,
  },
  stageFrameCompact: {
    minHeight: 168,
    borderRadius: 18,
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  swatchPlaque: {
    width: '82%',
    maxWidth: 236,
    height: 88,
    borderRadius: 20,
    borderWidth: 2,
    borderBottomWidth: 5,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchPlaqueCompact: {
    height: 64,
    borderRadius: 16,
    borderBottomWidth: 4,
  },
  swatchSheen: {
    position: 'absolute',
    top: 8,
    left: 14,
    right: 14,
    height: 18,
    borderRadius: 999,
  },
  swatchCornerBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelPlaque: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minWidth: 184,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  labelPlaqueCompact: {
    gap: 8,
    minWidth: 154,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 13,
  },
  labelEmblemBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelText: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  labelTextCompact: {
    fontSize: 22,
    letterSpacing: 1.4,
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
    paddingTop: 4,
  },
  paddleRowCompact: {
    gap: 10,
    paddingTop: 2,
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
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.7,
    flexShrink: 1,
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
