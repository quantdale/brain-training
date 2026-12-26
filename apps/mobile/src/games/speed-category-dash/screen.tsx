/**
 * Word Rush (`speed-category-dash`) — Coral Currents Speed + Language game screen.
 *
 * High-speed semantic category sorting:
 *  - Top opposing bin header banner (`LEFT BIN` vs `RIGHT BIN`) shifts cleanly
 *    between semantic blocks with a crisp `"NEW BINS"` badge on transitions.
 *  - Center Coral Currents reef card flashes surging words in bold display type.
 *  - Bottom 3D tactile paddles (`minHeight: 68`, `onPressIn` with double-fire
 *    guard + Web ArrowLeft/ArrowRight shortcuts) sort each word instantaneously.
 *  - Seen-item LRU deck rotates fresh category pairs across sessions, backed by
 *    a real 7-step 3-up/1-down Adaptive staircase.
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
  CATEGORY_ADAPTIVE_LEVELS,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_PAIR,
  categoryDashReducer,
  computeSessionSummary,
  createInitialCategoryDashState,
  markCategoryPairsSeen,
  meanOf,
  type BinSide,
  type CategoryTrial,
  type TrialFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 180;
const MISS_FEEDBACK_MS = 380;

const STAGE_VIEWBOX_WIDTH = 320;
const STAGE_VIEWBOX_HEIGHT = 176;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface CategoryDashScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Top opposing semantic bin header banner (`LEFT BIN` vs `RIGHT BIN`).
 * Flashes a crisp `"NEW BINS"` badge whenever the semantic category pair shifts.
 */
function CategoryBinBanner({
  leftLabel,
  rightLabel,
  isBlockSwitch,
  compact = false,
  t,
}: {
  leftLabel: string;
  rightLabel: string;
  isBlockSwitch: boolean;
  compact?: boolean;
  t: BrioTheme;
}) {
  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-bin-banner' : 'bin-banner')}
      style={[
        styles.binBanner,
        compact ? styles.binBannerCompact : null,
        {
          backgroundColor: t.dark ? 'rgba(13, 30, 56, 0.88)' : '#F5FBF9',
          borderColor: isBlockSwitch ? t.amber : t.border,
        },
      ]}>
      <View
        testID={testId(GAME_ID, compact ? 'tutorial-bin-left' : 'bin-left-header')}
        style={[
          styles.binHeaderChip,
          {
            backgroundColor: hexAlpha(t.primary, t.dark ? 0.24 : 0.12),
            borderColor: hexAlpha(t.primary, 0.45),
          },
        ]}>
        <ArrowLeft size={14} color={t.primary} strokeWidth={2.8} />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.binHeaderText,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {leftLabel}
        </Text>
      </View>

      {isBlockSwitch ? (
        <View
          testID={testId(GAME_ID, 'new-bins-badge')}
          style={[
            styles.newBinsBadge,
            {
              backgroundColor: t.amber,
              borderColor: hexAlpha('#FFFFFF', 0.6),
            },
          ]}>
          <Sparkles size={12} color={t.amberOn} strokeWidth={2.8} />
          <Text
            style={[
              styles.newBinsText,
              { color: t.amberOn, fontFamily: BrioFonts.monoBold },
            ]}>
            NEW BINS
          </Text>
        </View>
      ) : (
        <Text
          style={[
            styles.binDividerText,
            { color: t.inkMuted, fontFamily: BrioFonts.monoBold },
          ]}>
          VS
        </Text>
      )}

      <View
        testID={testId(GAME_ID, compact ? 'tutorial-bin-right' : 'bin-right-header')}
        style={[
          styles.binHeaderChip,
          styles.binHeaderChipRight,
          {
            backgroundColor: hexAlpha(t.domains.speed.accent, t.dark ? 0.24 : 0.14),
            borderColor: hexAlpha(t.domains.speed.accent, 0.45),
          },
        ]}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.binHeaderText,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {rightLabel}
        </Text>
        <ArrowRight size={14} color={t.domains.speed.accent} strokeWidth={2.8} />
      </View>
    </View>
  );
}

/**
 * Coral Currents reef-card stage flashing the surging word to classify.
 */
function ReefWordStage({
  word,
  feedbackKind,
  pointsDelta,
  expectedBinLabel,
  gradientPrefix,
  compact = false,
  t,
}: {
  word: string;
  feedbackKind: TrialFeedbackKind | null;
  pointsDelta?: number;
  expectedBinLabel?: string;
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

  const wordFontSize = compact
    ? word.length >= 9
      ? 30
      : 36
    : word.length >= 10
      ? 36
      : word.length >= 8
        ? 40
        : 46;

  const feedbackText =
    feedbackKind === 'correct'
      ? `+${pointsDelta ?? 0}`
      : feedbackKind === 'timeout'
        ? `TIME · ${expectedBinLabel ?? ''}`
        : `${pointsDelta ?? 0} · ${expectedBinLabel ?? ''}`;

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

        <Path
          d="M 0 56 Q 84 34 164 54 T 320 46 L 320 74 Q 236 84 156 66 T 0 80 Z"
          fill={`url(#${crestGradId})`}
        />

        <Path
          d="M 0 134 Q 74 114 158 132 T 320 124 L 320 176 L 0 176 Z"
          fill={waveBack}
          opacity={t.dark ? 0.45 : 0.28}
        />
        <Path
          d="M 0 152 Q 92 136 182 152 T 320 144 L 320 176 L 0 176 Z"
          fill={waveFront}
          opacity={t.dark ? 0.55 : 0.24}
        />

        <Circle cx={34} cy={32} r={5} fill={coralAccent} opacity={t.dark ? 0.26 : 0.22} />
        <Circle cx={52} cy={22} r={2.8} fill="#FFFFFF" opacity={0.45} />
        <Circle cx={284} cy={34} r={6} fill={t.domains.speed.accent} opacity={0.22} />
        <Circle cx={268} cy={22} r={3} fill="#FFFFFF" opacity={0.45} />
      </Svg>

      {/* Center sculpted reef card holding the surging word */}
      <View
        style={[
          styles.promptCard,
          compact ? styles.promptCardCompact : null,
          {
            backgroundColor: t.dark
              ? 'rgba(10, 22, 46, 0.86)'
              : 'rgba(255, 253, 248, 0.95)',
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
              fontSize: wordFontSize,
              color: t.ink,
              fontFamily: BrioFonts.display,
            },
          ]}>
          {word}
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
 * Tactile 3D semantic sort paddle (`minHeight: 68`) with instant `onPressIn`
 * and a double-fire guard so trailing `onPress` events are ignored.
 */
function CategoryPaddle({
  side,
  label,
  onSelect,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  side: BinSide;
  label: string;
  onSelect: (side: BinSide) => void;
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

function CategoryPaddleRow({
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
  onSelect: (side: BinSide) => void;
  disabled: boolean;
  chosenSide: BinSide | null;
  expectedSide: BinSide | null;
  feedbackKind: TrialFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (side: BinSide): PaddleFeedbackTone => {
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
      <CategoryPaddle
        side="left"
        label={leftLabel}
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('left')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'left')}
        t={t}
      />
      <CategoryPaddle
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
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: `Falcon` -> tap LIVING
 * - Step 1: `Kettle` -> tap OBJECT
 */
function CategoryDashTutorial({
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
    choice: BinSide;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        word: 'Falcon',
        expected: 'left' as BinSide,
        expectedLabel: TUTORIAL_PAIR.leftLabel,
        prompt: 'Sort each surging word into the matching bin — tap LIVING for Falcon.',
      };
    }
    return {
      word: 'Kettle',
      expected: 'right' as BinSide,
      expectedLabel: TUTORIAL_PAIR.rightLabel,
      prompt: 'Now sort Kettle into the opposing bin — tap OBJECT.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: BinSide) => {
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
          message: 'Spot on! Falcon is a living creature — watch the top bins when categories shift.',
          actionLabel: 'Next Word',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'A falcon is a living bird — tap LIVING on the left.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Ready to rush! Kettle is an object. Stay sharp for NEW BINS shifts mid-run.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'A kettle is a non-living object — tap OBJECT on the right.',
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

      <CategoryBinBanner
        leftLabel={TUTORIAL_PAIR.leftLabel}
        rightLabel={TUTORIAL_PAIR.rightLabel}
        isBlockSwitch={false}
        compact
        t={t}
      />

      <ReefWordStage
        word={demo.word}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsDelta={attempt ? (attempt.correct ? 140 : -35) : undefined}
        expectedBinLabel={demo.expectedLabel}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <CategoryPaddleRow
        leftLabel={TUTORIAL_PAIR.leftLabel}
        rightLabel={TUTORIAL_PAIR.rightLabel}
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

export default function CategoryDashScreen(props: CategoryDashScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    categoryDashReducer,
    undefined,
    createInitialCategoryDashState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof categoryDashReducer>[1]) => {
    const current = stateRef.current;
    const next = categoryDashReducer(current, action);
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

  const currentTrial: CategoryTrial | null = state.trials[state.trialIndex] ?? null;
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
        const trial = current.trials[current.trialIndex];
        const next = applyAction({ type: 'trial-timeout', nowMs });
        if (next !== null) {
          if (trial) {
            markCategoryPairsSeen([trial.pairId]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat before surging in the next word.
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
    if (state.usedPairIds.length > 0) {
      markCategoryPairsSeen(state.usedPairIds);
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
          roundTimeMs: state.config.roundTimeMs,
          switchEvery: state.config.switchEvery ?? 0,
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
          switchCorrect: state.stats.switchCorrect,
          switchTotal: state.stats.switchTotal,
          switchAccuracy: finalSummary.switchAccuracy,
          blocksPlayed: state.stats.blocksPlayed,
          usedPairIds: state.usedPairIds,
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
    state.usedPairIds,
  ]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    if (current.phase === 'results') {
      session.completeIfActive();
    }
    const seed = resolveSessionSeed(sessionSeed);
    const seenPairIds = getSeenIds(GAME_ID);
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
        seenPairIds,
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

  const handleSortChoice = useCallback(
    (choice: BinSide) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const trial = current.trials[current.trialIndex];
      const next = applyAction({ type: 'answer', choice, nowMs: clock.now() });
      if (next === null) return;
      if (trial) {
        markCategoryPairsSeen([trial.pairId]);
      }
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard shortcuts (ArrowLeft / A = Left bin, ArrowRight / D = Right bin).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: BinSide | null = null;
      if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
        choice = 'left';
      } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
        choice = 'right';
      }
      if (choice !== null) {
        event.preventDefault();
        handleSortChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSortChoice, state.paused, state.phase]);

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
        const seenPairIds = getSeenIds(GAME_ID);
        session.beginIfIdle((identity) => {
          applyAction({
            type: 'start-session',
            sessionId: identity.sessionId,
            startedAtMs: identity.startedAtMs,
            nowMs: clock.now(),
            seed,
            seenPairIds,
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
        <CategoryDashTutorial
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
                  L{state.adaptiveLevel + 1}/{CATEGORY_ADAPTIVE_LEVELS.length}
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

          {/* Opposing semantic bin header banner + NEW BINS shift badge */}
          <CategoryBinBanner
            leftLabel={currentTrial.leftLabel}
            rightLabel={currentTrial.rightLabel}
            isBlockSwitch={currentTrial.isBlockSwitch}
            t={t}
          />

          {/* Coral Currents Reef-Card Word Stage */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <ReefWordStage
              word={currentTrial.word}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsDelta={state.lastFeedback?.pointsDelta}
              expectedBinLabel={state.lastFeedback?.expectedBinLabel}
              gradientPrefix="play-reef"
              t={t}
            />
          </Animated.View>

          {/* Tactile 3D semantic sort paddles */}
          <CategoryPaddleRow
            leftLabel={currentTrial.leftLabel}
            rightLabel={currentTrial.rightLabel}
            onSelect={handleSortChoice}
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
              summary.correctMeanReactionMs !== null
                ? `${summary.correctMeanReactionMs} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.switchAccuracy !== null ? (
            <StatRow
              label="Category shifts"
              value={`${Math.round(summary.switchAccuracy * 100)}% (${state.stats.switchCorrect}/${state.stats.switchTotal})`}
              testID={testId(GAME_ID, 'result-shifts')}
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
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  binBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  binBannerCompact: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 14,
  },
  binHeaderChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  binHeaderChipRight: {
    justifyContent: 'flex-end',
  },
  binHeaderText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  binDividerText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  newBinsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  newBinsText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  stageFrame: {
    width: '100%',
    minHeight: 184,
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
    minHeight: 138,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  promptCard: {
    minWidth: 212,
    maxWidth: '94%',
    paddingHorizontal: 24,
    paddingVertical: 20,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptCardCompact: {
    minWidth: 168,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 16,
  },
  promptText: {
    fontWeight: '800',
    letterSpacing: 0.5,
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
    minHeight: 68,
  },
  paddleTouchWrapCompact: {
    minHeight: 58,
  },
  paddleFace: {
    flex: 1,
    minHeight: 68,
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
    minHeight: 58,
    borderRadius: 16,
    borderBottomWidth: 4,
    gap: 6,
    paddingHorizontal: 10,
  },
  paddleLabel: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  paddleLabelCompact: {
    fontSize: 15,
    letterSpacing: 0.5,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
