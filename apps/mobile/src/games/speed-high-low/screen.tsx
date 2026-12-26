/**
 * Tide Surge (`speed-high-low`) — Coral Currents Speed + Math game screen.
 *
 * Continuous rapid relative-magnitude sprint:
 *  - Coral Currents split tide stage shows a faded PREVIOUS buoy on the left
 *    and a bright glowing NOW buoy on the right (including quick 2-term add/sub
 *    expressions on upper tiers).
 *  - Instant `onPressIn` tactile 3D LOWER ↓ / HIGHER ↑ paddles with double-fire
 *    guard and Web arrow-key support.
 *  - Pause-safe per-trial timer bar, live streak flame & mean RT telemetry,
 *    and a real 7-step 3-up/1-down Adaptive staircase.
 */
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Flame,
  Gauge,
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
  HIGH_LOW_ADAPTIVE_LEVELS,
  SCORING_VERSION,
  choiceLabel,
  computeSessionSummary,
  createInitialTideSurgeState,
  meanOf,
  tideSurgeReducer,
  type HighLowChoice,
  type HighLowTrial,
  type PromptKind,
  type TrialFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 180;
const MISS_FEEDBACK_MS = 380;

const STAGE_VIEWBOX_WIDTH = 340;
const STAGE_VIEWBOX_HEIGHT = 184;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface TideSurgeScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/**
 * Coral Currents split tide stage showing the faded PREVIOUS buoy on the left
 * and the bright glowing NOW buoy on the right.
 */
function TideBuoyStage({
  previousValue,
  displayText,
  kind,
  feedbackKind,
  pointsDelta,
  expectedChoice,
  resolvedValue,
  gradientPrefix,
  prevOpacity,
  nowScale,
  compact = false,
  t,
}: {
  previousValue: number;
  displayText: string;
  kind: PromptKind;
  feedbackKind: TrialFeedbackKind | null;
  pointsDelta?: number;
  expectedChoice?: HighLowChoice;
  resolvedValue?: number;
  gradientPrefix: string;
  prevOpacity?: Animated.Value;
  nowScale?: Animated.Value;
  compact?: boolean;
  t: BrioTheme;
}) {
  const oceanGradId = `${gradientPrefix}-ocean`;
  const crestGradId = `${gradientPrefix}-crest`;

  const bgTop = t.dark ? '#0B243B' : '#E0F5F8';
  const bgMid = t.dark ? '#103654' : '#C5EBF1';
  const bgLow = t.dark ? '#164C68' : '#A4DBE4';
  const waveBack = t.dark ? '#0A405C' : '#66C0CE';
  const waveFront = t.dark ? '#082A44' : '#359FB3';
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

  const nowBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.domains.speed.accent;

  const nowFontSize = compact
    ? kind === 'expression'
      ? 24
      : 34
    : kind === 'expression'
      ? 28
      : displayText.length >= 3
        ? 38
        : 44;

  const prevFontSize = compact ? 28 : 34;

  const expectedTag =
    expectedChoice === 'higher' ? 'HIGHER \u2191' : 'LOWER \u2193';

  const feedbackText =
    feedbackKind === 'correct'
      ? `+${pointsDelta ?? 0}`
      : feedbackKind === 'timeout'
        ? `TIME · ${expectedTag}`
        : `${pointsDelta ?? 0} · ${expectedTag}`;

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
            <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.26" />
            <Stop offset="100%" stopColor={t.domains.speed.accent} stopOpacity="0.22" />
          </LinearGradient>
        </Defs>

        <Rect
          x={0}
          y={0}
          width={STAGE_VIEWBOX_WIDTH}
          height={STAGE_VIEWBOX_HEIGHT}
          fill={`url(#${oceanGradId})`}
        />

        {/* Luminous current surge ribbon */}
        <Path
          d="M 0 56 Q 88 34 170 54 T 340 46 L 340 76 Q 252 88 168 68 T 0 82 Z"
          fill={`url(#${crestGradId})`}
        />

        {/* Coral Currents layered tide swells */}
        <Path
          d="M 0 140 Q 80 120 170 138 T 340 130 L 340 184 L 0 184 Z"
          fill={waveBack}
          opacity={t.dark ? 0.45 : 0.28}
        />
        <Path
          d="M 0 158 Q 96 142 190 158 T 340 150 L 340 184 L 0 184 Z"
          fill={waveFront}
          opacity={t.dark ? 0.55 : 0.24}
        />

        {/* Subtle coral reef bubbles */}
        <Circle cx={30} cy={30} r={5} fill={coralAccent} opacity={t.dark ? 0.26 : 0.22} />
        <Circle cx={48} cy={20} r={2.8} fill="#FFFFFF" opacity={0.45} />
        <Circle cx={308} cy={32} r={6} fill={t.domains.speed.accent} opacity={0.24} />
        <Circle cx={292} cy={20} r={3} fill="#FFFFFF" opacity={0.45} />
      </Svg>

      {/* Split Tide Buoy Stage: Left faded PREVIOUS -> Right bright glowing NOW */}
      <View style={styles.buoySplitRow}>
        {/* Left Faded PREVIOUS Buoy */}
        <Animated.View
          testID={testId(GAME_ID, compact ? 'tutorial-prev-card' : 'prev-card')}
          style={[
            styles.buoyCard,
            styles.prevBuoyCard,
            compact ? styles.buoyCardCompact : null,
            {
              opacity: prevOpacity ?? 0.78,
              backgroundColor: t.dark
                ? 'rgba(10, 25, 48, 0.54)'
                : 'rgba(255, 253, 248, 0.62)',
              borderColor: t.dark
                ? 'rgba(132, 238, 247, 0.22)'
                : 'rgba(10, 123, 138, 0.22)',
            },
          ]}>
          <Text
            style={[
              styles.buoyTag,
              {
                color: t.inkMuted,
                fontFamily: BrioFonts.display,
              },
            ]}>
            PREVIOUS
          </Text>
          <Text
            testID={testId(GAME_ID, compact ? 'tutorial-prev' : 'prev-value')}
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.buoyNumber,
              {
                fontSize: prevFontSize,
                color: t.inkSecondary,
                fontFamily: BrioFonts.monoBold,
              },
            ]}>
            {String(previousValue)}
          </Text>
        </Animated.View>

        {/* Surging Tide Connector */}
        <View
          style={[
            styles.flowConnector,
            {
              backgroundColor: t.dark
                ? 'rgba(132, 238, 247, 0.16)'
                : 'rgba(255, 255, 255, 0.72)',
              borderColor: t.dark
                ? 'rgba(132, 238, 247, 0.34)'
                : 'rgba(10, 123, 138, 0.26)',
            },
          ]}>
          <ChevronRight
            size={compact ? 16 : 18}
            color={t.domains.speed.accent}
            strokeWidth={3}
          />
        </View>

        {/* Right Bright Glowing NOW Buoy */}
        <Animated.View
          testID={testId(GAME_ID, compact ? 'tutorial-now-card' : 'now-card')}
          style={[
            styles.buoyCard,
            styles.nowBuoyCard,
            compact ? styles.buoyCardCompact : null,
            {
              transform: nowScale ? [{ scale: nowScale }] : undefined,
              backgroundColor: t.dark
                ? 'rgba(10, 26, 52, 0.94)'
                : 'rgba(255, 254, 250, 0.98)',
              borderColor: nowBorderColor,
            },
          ]}>
          <View
            style={[
              styles.nowTagPill,
              {
                backgroundColor: hexAlpha(nowBorderColor, t.dark ? 0.24 : 0.15),
                borderColor: hexAlpha(nowBorderColor, 0.5),
              },
            ]}>
            <Text
              style={[
                styles.buoyTag,
                {
                  color:
                    feedbackKind === 'correct'
                      ? t.mintText
                      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
                        ? t.coralText
                        : t.domains.speed.softText,
                  fontFamily: BrioFonts.display,
                },
              ]}>
              NOW
            </Text>
          </View>
          <Text
            testID={testId(GAME_ID, compact ? 'tutorial-now' : 'now-value')}
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.buoyNumber,
              {
                fontSize: nowFontSize,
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
        </Animated.View>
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
 * Tactile 3D LOWER ↓ / HIGHER ↑ paddle with instant `onPressIn` and double-fire guard.
 */
function HighLowPaddle({
  choice,
  onSelect,
  disabled,
  tone = 'idle',
  compact = false,
  testID: buttonTestID,
  t,
}: {
  choice: HighLowChoice;
  onSelect: (choice: HighLowChoice) => void;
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
    if (choice === 'lower') {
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
        {choice === 'lower' ? (
          <ArrowDown size={compact ? 19 : 22} color={palette.fg} strokeWidth={2.9} />
        ) : (
          <ArrowUp size={compact ? 19 : 22} color={palette.fg} strokeWidth={2.9} />
        )}
        <Text
          style={[
            styles.paddleLabel,
            compact ? styles.paddleLabelCompact : null,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {choice === 'lower' ? 'LOWER' : 'HIGHER'}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function HighLowPaddleRow({
  onSelect,
  disabled,
  chosenChoice,
  expectedChoice,
  feedbackKind,
  compact = false,
  testIdPrefix,
  t,
}: {
  onSelect: (choice: HighLowChoice) => void;
  disabled: boolean;
  chosenChoice: HighLowChoice | null;
  expectedChoice: HighLowChoice | null;
  feedbackKind: TrialFeedbackKind | null;
  compact?: boolean;
  testIdPrefix: string;
  t: BrioTheme;
}) {
  const toneFor = (choice: HighLowChoice): PaddleFeedbackTone => {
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
      <HighLowPaddle
        choice="lower"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('lower')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'lower')}
        t={t}
      />
      <HighLowPaddle
        choice="higher"
        onSelect={onSelect}
        disabled={disabled}
        tone={toneFor('higher')}
        compact={compact}
        testID={testId(GAME_ID, testIdPrefix, 'higher')}
        t={t}
      />
    </View>
  );
}

/**
 * Interactive 2-step guided practice mounted inside `<TutorialFrame>`:
 * - Step 0: prev `34` -> now `51` -> tap HIGHER
 * - Step 1: prev `51` -> now `48` -> tap LOWER
 */
function TideSurgeTutorial({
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
    choice: HighLowChoice;
    correct: boolean;
  } | null>(null);

  const demo = useMemo(() => {
    if (step === 0) {
      return {
        previousValue: 34,
        displayText: '51',
        kind: 'number' as PromptKind,
        value: 51,
        expected: 'higher' as HighLowChoice,
        prompt: 'Compare NOW against PREVIOUS — tap HIGHER for 51 vs 34.',
      };
    }
    return {
      previousValue: 51,
      displayText: '48',
      kind: 'number' as PromptKind,
      value: 48,
      expected: 'lower' as HighLowChoice,
      prompt: '51 slides to PREVIOUS on the next beat — compare 48 vs 51.',
    };
  }, [step]);

  const handleTap = useCallback(
    (choice: HighLowChoice) => {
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
          message: 'Locked in! 51 surged above 34 — watch 51 slide into PREVIOUS next.',
          actionLabel: 'Next Beat',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: '51 is greater than 34 — tap HIGHER.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Ready to surge! 48 dipped below 51 — chain streaks at full speed.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '48 is less than 51 — tap LOWER.',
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

      <TideBuoyStage
        previousValue={demo.previousValue}
        displayText={demo.displayText}
        kind={demo.kind}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsDelta={attempt ? (attempt.correct ? 140 : -35) : undefined}
        expectedChoice={demo.expected}
        resolvedValue={demo.value}
        gradientPrefix={`tutorial-step-${step}`}
        compact
        t={t}
      />

      <HighLowPaddleRow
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

export default function TideSurgeScreen(props: TideSurgeScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    tideSurgeReducer,
    undefined,
    createInitialTideSurgeState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof tideSurgeReducer>[1]) => {
    const current = stateRef.current;
    const next = tideSurgeReducer(current, action);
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

  // Beat transition animations: PREVIOUS fades in gently, NOW pops in, miss shakes stage.
  const [prevOpacity] = useState(() => new Animated.Value(0.78));
  const [nowScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentTrial: HighLowTrial | null = state.trials[state.trialIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      prevOpacity.setValue(0.78);
      nowScale.setValue(1);
      return;
    }
    prevOpacity.setValue(0.42);
    nowScale.setValue(0.92);
    const anim = Animated.parallel([
      Animated.timing(prevOpacity, {
        toValue: 0.78,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(nowScale, {
        toValue: 1,
        stiffness: 480,
        damping: 22,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [nowScale, prevOpacity, reducedMotion, state.phase, state.trialIndex]);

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

  // Brief pause-safe feedback beat before surging in the next buoy reading.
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
          minValue: state.config.minValue,
          maxValue: state.config.maxValue,
          minGap: state.config.minGap,
          maxGap: state.config.maxGap,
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

  const handleChoice = useCallback(
    (choice: HighLowChoice) => {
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

  // Web keyboard shortcuts: ArrowDown / ArrowLeft = LOWER, ArrowUp / ArrowRight = HIGHER.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      let choice: HighLowChoice | null = null;
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 's' ||
        event.key === 'S' ||
        event.key === 'a' ||
        event.key === 'A' ||
        event.key === 'l' ||
        event.key === 'L'
      ) {
        choice = 'lower';
      } else if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowRight' ||
        event.key === 'w' ||
        event.key === 'W' ||
        event.key === 'd' ||
        event.key === 'D' ||
        event.key === 'h' ||
        event.key === 'H'
      ) {
        choice = 'higher';
      }
      if (choice !== null) {
        event.preventDefault();
        handleChoice(choice);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleChoice, state.paused, state.phase]);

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
        <TideSurgeTutorial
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
                  L{state.adaptiveLevel + 1}/{HIGH_LOW_ADAPTIVE_LEVELS.length}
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

          {/* Coral Currents Split Tide Buoy Stage */}
          <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
            <TideBuoyStage
              previousValue={currentTrial.previousValue}
              displayText={currentTrial.displayText}
              kind={currentTrial.kind}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsDelta={state.lastFeedback?.pointsDelta}
              expectedChoice={state.lastFeedback?.expectedChoice}
              resolvedValue={state.lastFeedback?.resolvedValue}
              gradientPrefix="play-tide"
              prevOpacity={prevOpacity}
              nowScale={nowScale}
              t={t}
            />
          </Animated.View>

          {/* Tactile 3D LOWER / HIGHER paddles */}
          <HighLowPaddleRow
            onSelect={handleChoice}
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
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  stageFrameCompact: {
    minHeight: 148,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  buoySplitRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  buoyCard: {
    flex: 1,
    minHeight: 122,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  buoyCardCompact: {
    minHeight: 96,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 4,
  },
  prevBuoyCard: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  nowBuoyCard: {
    flex: 1.28,
    borderWidth: 2,
  },
  nowTagPill: {
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  buoyTag: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  buoyNumber: {
    fontWeight: '800',
    letterSpacing: 0.6,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  flowConnector: {
    width: 30,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resolvedEquation: {
    fontSize: 13,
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
    minHeight: 72,
  },
  paddleTouchWrapCompact: {
    minHeight: 60,
  },
  paddleFace: {
    flex: 1,
    minHeight: 72,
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
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  paddleLabelCompact: {
    fontSize: 17,
    letterSpacing: 0.9,
  },
  tutorialStepPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
