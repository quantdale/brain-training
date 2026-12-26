/**
 * Analogy Arch — Verbal Analogies (`A : B :: C : ?`) on a Cloud Pagoda
 * stone-arch bridge.
 *
 *  - Sculpted SVG twin-arch Cloud Pagoda card with upper bridge `[ A ] → [ B ]`
 *    and matching lower bridge `[ C ] → [ ? ]` that lights up with the answer
 *    and `bridgeHint` during feedback.
 *  - 4 tactile 3D word choice tiles (`minHeight: 54`, deterministically shuffled).
 *  - Seen-item LRU deck integration across sessions + 6-level 2-up/1-down
 *    adaptive staircase via `@/sdk/adaptive`.
 */
import {
  ArrowRight,
  Check,
  Flame,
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
  ARCH_VIEWBOX_HEIGHT,
  ARCH_VIEWBOX_WIDTH,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_STEPS,
  analogyArchReducer,
  computeSessionSummary,
  createInitialAnalogyArchState,
  markAnalogyEntriesSeen,
  meanOf,
  type AnalogyRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 950;
const MISS_FEEDBACK_MS = 1450;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface AnalogyArchScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type ChoiceTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Sculpted SVG twin-arch Cloud Pagoda card displaying:
 *   Top bridge:      [ A ]  →  [ B ]
 *   Matching bridge: [ C ]  →  [ ? ] (reveals answer & bridgeHint on feedback)
 */
function AnalogyArchCard({
  a,
  b,
  c,
  answer,
  bridgeHint,
  feedbackKind,
  pointsEarned,
  gradientPrefix,
  compact = false,
  t,
}: {
  a: string;
  b: string;
  c: string;
  answer: string;
  bridgeHint: string;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  gradientPrefix: string;
  compact?: boolean;
  t: BrioTheme;
}) {
  const skyGradId = `${gradientPrefix}-sky`;
  const mistGradId = `${gradientPrefix}-mist`;
  const lang = t.domains.language;

  // Cloud Pagoda sky palette: misty celadon-jade dawn in Daylight, moonlit pine-indigo at Starlight.
  const skyTop = t.dark ? '#112138' : '#DEF3EC';
  const skyMid = t.dark ? '#183248' : '#EFFAF5';
  const skyLow = t.dark ? '#1F3E4E' : '#D2EBE0';
  const cloudFill = t.dark ? 'rgba(182, 232, 218, 0.14)' : 'rgba(255, 255, 255, 0.72)';
  const pagodaSilhouette = t.dark ? '#0D1A2B' : '#93C4B1';
  const archStone = t.dark ? '#234454' : '#B7D9CA';
  const archHighlight = t.dark ? 'rgba(126, 231, 194, 0.35)' : 'rgba(17, 122, 87, 0.28)';

  const frameBorderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(118, 224, 186, 0.32)'
          : lang.softBorder;

  const frameLipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1624'
          : '#8EBEA9';

  const revealAnswer = feedbackKind !== null;

  const keystonePalette = useMemo(() => {
    if (feedbackKind === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.45),
        ink: t.mintOn,
      };
    }
    if (feedbackKind === 'wrong' || feedbackKind === 'timeout') {
      return {
        bg: t.mintSoft,
        border: t.mint,
        ink: t.mintText,
      };
    }
    return {
      bg: t.dark ? 'rgba(17, 122, 87, 0.28)' : lang.soft,
      border: lang.accent,
      ink: t.dark ? '#A7F3D0' : lang.softText,
    };
  }, [feedbackKind, lang.accent, lang.soft, lang.softText, t]);

  const stonePillBg = t.dark ? 'rgba(15, 27, 48, 0.86)' : 'rgba(255, 253, 248, 0.94)';
  const stonePillBorder = t.dark ? 'rgba(170, 220, 206, 0.28)' : '#C6DFD3';

  return (
    <View
      testID={testId(GAME_ID, compact ? 'tutorial-arch-card' : 'arch-card')}
      style={[
        styles.archCard,
        compact ? styles.archCardCompact : null,
        {
          borderColor: frameBorderColor,
          borderBottomColor: frameLipColor,
          borderWidth: feedbackKind !== null ? 2 : 1.5,
          backgroundColor: skyMid,
        },
      ]}>
      {/* Painted Cloud Pagoda twin stone-arch backdrop */}
      <View style={[styles.svgBackdrop, { pointerEvents: 'none' }]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${ARCH_VIEWBOX_WIDTH} ${ARCH_VIEWBOX_HEIGHT}`}
          preserveAspectRatio="xMidYMid slice">
          <Defs>
            <LinearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={skyTop} />
              <Stop offset="55%" stopColor={skyMid} />
              <Stop offset="100%" stopColor={skyLow} />
            </LinearGradient>
            <LinearGradient id={mistGradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={t.dark ? '#5EEAD4' : '#FFFFFF'} stopOpacity="0.34" />
              <Stop offset="100%" stopColor={t.dark ? '#0F172A' : '#BFE3D5'} stopOpacity="0" />
            </LinearGradient>
          </Defs>

          <Rect
            x={0}
            y={0}
            width={ARCH_VIEWBOX_WIDTH}
            height={ARCH_VIEWBOX_HEIGHT}
            fill={`url(#${skyGradId})`}
          />

          {/* Distant sunlit / moonlit pagoda eaves silhouette */}
          <G opacity={t.dark ? 0.55 : 0.34}>
            <Path
              d="M 134 26 Q 160 18 186 26 L 178 32 L 142 32 Z"
              fill={pagodaSilhouette}
            />
            <Path
              d="M 122 38 Q 160 28 198 38 L 188 45 L 132 45 Z"
              fill={pagodaSilhouette}
            />
            <Rect x={144} y={32} width={32} height={14} fill={pagodaSilhouette} />
          </G>

          {/* Soft drifting pagoda clouds */}
          <G fill={cloudFill}>
            <Circle cx={42} cy={30} r={14} />
            <Circle cx={58} cy={32} r={11} />
            <Circle cx={28} cy={34} r={10} />
            <Circle cx={274} cy={34} r={15} />
            <Circle cx={292} cy={36} r={11} />
            <Circle cx={258} cy={38} r={10} />
          </G>

          {/* Twin sculpted stone bridge arches spanning behind the two rows */}
          <Path
            d="M 18 86 Q 160 36 302 86 L 302 95 Q 160 48 18 95 Z"
            fill={archStone}
            opacity={t.dark ? 0.58 : 0.55}
          />
          <Path
            d="M 18 86 Q 160 36 302 86"
            fill="none"
            stroke={archHighlight}
            strokeWidth={1.6}
          />

          <Path
            d="M 18 158 Q 160 108 302 158 L 302 168 Q 160 120 18 168 Z"
            fill={archStone}
            opacity={t.dark ? 0.65 : 0.62}
          />
          <Path
            d="M 18 158 Q 160 108 302 158"
            fill="none"
            stroke={feedbackKind === 'correct' ? t.mint : archHighlight}
            strokeWidth={feedbackKind === 'correct' ? 2.4 : 1.6}
          />

          {/* Subtle vertical bridge piers */}
          <Line
            x1={160}
            y1={64}
            x2={160}
            y2={132}
            stroke={archHighlight}
            strokeWidth={1.2}
            strokeDasharray="3 4"
          />

          {/* Soft ground mist */}
          <Rect
            x={0}
            y={152}
            width={ARCH_VIEWBOX_WIDTH}
            height={34}
            fill={`url(#${mistGradId})`}
          />
        </Svg>
      </View>

      {/* Twin analogy rows over the arches */}
      <View style={[styles.bridgeContent, compact ? styles.bridgeContentCompact : null]}>
        {/* Top Bridge: [ A ] → [ B ] */}
        <View
          style={styles.bridgeRow}
          testID={testId(GAME_ID, compact ? 'tutorial-top-bridge' : 'top-bridge')}>
          <View
            style={[
              styles.conceptPill,
              compact ? styles.conceptPillCompact : null,
              { backgroundColor: stonePillBg, borderColor: stonePillBorder },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={[
                styles.conceptWord,
                compact ? styles.conceptWordCompact : null,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {a}
            </Text>
          </View>

          <View
            style={[
              styles.archConnector,
              {
                backgroundColor: t.dark ? 'rgba(17, 122, 87, 0.34)' : lang.soft,
                borderColor: t.dark ? 'rgba(110, 231, 183, 0.36)' : lang.softBorder,
              },
            ]}>
            <ArrowRight
              size={compact ? 14 : 16}
              color={t.dark ? '#6EE7B7' : lang.accent}
              strokeWidth={2.6}
            />
          </View>

          <View
            style={[
              styles.conceptPill,
              compact ? styles.conceptPillCompact : null,
              { backgroundColor: stonePillBg, borderColor: stonePillBorder },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={[
                styles.conceptWord,
                compact ? styles.conceptWordCompact : null,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {b}
            </Text>
          </View>
        </View>

        {/* Matching Bridge: [ C ] → [ ? ] */}
        <View
          style={styles.bridgeRow}
          testID={testId(GAME_ID, compact ? 'tutorial-bottom-bridge' : 'bottom-bridge')}>
          <View
            style={[
              styles.conceptPill,
              compact ? styles.conceptPillCompact : null,
              { backgroundColor: stonePillBg, borderColor: stonePillBorder },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              style={[
                styles.conceptWord,
                compact ? styles.conceptWordCompact : null,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {c}
            </Text>
          </View>

          <View
            style={[
              styles.archConnector,
              {
                backgroundColor:
                  feedbackKind === 'correct'
                    ? t.mint
                    : feedbackKind !== null
                      ? t.coral
                      : t.dark
                        ? 'rgba(17, 122, 87, 0.34)'
                        : lang.soft,
                borderColor:
                  feedbackKind === 'correct'
                    ? t.mint
                    : feedbackKind !== null
                      ? t.coral
                      : t.dark
                        ? 'rgba(110, 231, 183, 0.36)'
                        : lang.softBorder,
              },
            ]}>
            <ArrowRight
              size={compact ? 14 : 16}
              color={
                feedbackKind !== null
                  ? '#FFFFFF'
                  : t.dark
                    ? '#6EE7B7'
                    : lang.accent
              }
              strokeWidth={2.6}
            />
          </View>

          <View
            testID={testId(GAME_ID, compact ? 'tutorial-keystone' : 'keystone')}
            style={[
              styles.conceptPill,
              styles.keystonePill,
              compact ? styles.conceptPillCompact : null,
              {
                backgroundColor: keystonePalette.bg,
                borderColor: keystonePalette.border,
              },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.76}
              style={[
                styles.conceptWord,
                compact ? styles.conceptWordCompact : null,
                {
                  color: keystonePalette.ink,
                  fontFamily: BrioFonts.display,
                },
              ]}>
              {revealAnswer ? answer : '?'}
            </Text>
          </View>
        </View>

        {/* Feedback banner with bridgeHint + outcome badge */}
        {feedbackKind !== null ? (
          <View
            testID={testId(GAME_ID, compact ? 'tutorial-bridge-hint' : 'round-feedback')}
            style={[
              styles.hintBanner,
              {
                backgroundColor:
                  feedbackKind === 'correct'
                    ? t.mint
                    : t.coral,
                borderColor: 'rgba(255, 255, 255, 0.5)',
              },
            ]}>
            <View style={styles.hintLeft}>
              {feedbackKind === 'correct' ? (
                <Check size={14} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <X size={14} color="#FFFFFF" strokeWidth={3} />
              )}
              <Text
                numberOfLines={1}
                style={[styles.hintText, { fontFamily: BrioFonts.semibold }]}>
                {bridgeHint}
              </Text>
            </View>
            <Text style={[styles.hintPoints, { fontFamily: BrioFonts.monoBold }]}>
              {feedbackKind === 'correct'
                ? `+${pointsEarned ?? 0}`
                : feedbackKind === 'timeout'
                  ? "TIME'S UP"
                  : 'MISS'}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Tactile sculpted 3D word choice tile (`minHeight: 54`, `borderBottomWidth: 4`).
 */
function WordChoiceTile({
  label,
  onPress,
  disabled,
  tone = 'idle',
  testID: buttonTestID,
  t,
}: {
  label: string;
  onPress: (choice: string) => void;
  disabled: boolean;
  tone?: ChoiceTone;
  testID: string;
  t: BrioTheme;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [pressY] = useState(() => new Animated.Value(0));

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
      bg: t.dark ? '#182848' : '#FFFDF7',
      border: t.dark ? 'rgba(164, 214, 200, 0.3)' : '#C8DFD4',
      lip: t.dark ? '#0B162C' : '#9DC2B2',
      ink: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={`Choice ${label}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={() => {
        if (disabled) return;
        onPress(label);
      }}
      style={styles.choiceTouchWrap}>
      <Animated.View
        style={[
          styles.choiceFace,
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
          minimumFontScale={0.78}
          style={[
            styles.choiceText,
            { color: palette.ink, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`.
 */
function AnalogyArchTutorial({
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
    choice: string;
    correct: boolean;
  } | null>(null);

  const spec = TUTORIAL_STEPS[step];

  const handleSelect = useCallback(
    (choice: string) => {
      if (attempt?.correct) return;
      const correct = choice === spec.answer;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ choice, correct });
    },
    [attempt?.correct, spec.answer],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (attempt.correct) {
      return {
        status: 'correct',
        message: spec.successMessage,
        actionLabel: spec.actionLabel,
        onAction: () => {
          if (step === 0) {
            setStep(1);
            setAttempt(null);
          } else {
            onComplete();
          }
        },
      };
    }
    return {
      status: 'wrong',
      message: spec.retryMessage,
    };
  }, [attempt, onComplete, spec, step]);

  const toneFor = (choice: string): ChoiceTone => {
    if (!attempt) return 'idle';
    if (attempt.correct) {
      return choice === attempt.choice ? 'correct' : 'idle';
    }
    if (choice === attempt.choice) return 'wrong';
    return 'idle';
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {spec.prompt}
      </Text>

      <AnalogyArchCard
        a={spec.a}
        b={spec.b}
        c={spec.c}
        answer={spec.answer}
        bridgeHint={spec.bridgeHint}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={140}
        gradientPrefix={`tutorial-arch-${step}`}
        compact
        t={t}
      />

      <View
        style={styles.choicesGrid}
        testID={testId(GAME_ID, 'tutorial-choices')}>
        {spec.choices.map((choice, idx) => (
          <WordChoiceTile
            key={`${step}-${choice}`}
            label={choice}
            onPress={handleSelect}
            disabled={Boolean(attempt?.correct)}
            tone={toneFor(choice)}
            testID={testId(GAME_ID, 'tutorial-choice', String(idx))}
            t={t}
          />
        ))}
      </View>
    </TutorialFrame>
  );
}

export default function AnalogyArchScreen(props: AnalogyArchScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    analogyArchReducer,
    undefined,
    createInitialAnalogyArchState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback(
    (action: Parameters<typeof analogyArchReducer>[1]) => {
      const current = stateRef.current;
      const next = analogyArchReducer(current, action);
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

  // Subtle card entrance & miss-shake animations (native driver disabled on web).
  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: AnalogyRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  // Record each presented analogy in the shared seen-items LRU deck so
  // subsequent sessions prioritize unseen entries.
  const currentEntryId = currentRound?.entry.id ?? null;
  useEffect(() => {
    if (state.phase === 'playing' && currentEntryId !== null) {
      markAnalogyEntriesSeen([currentEntryId]);
    }
  }, [currentEntryId, state.phase]);

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.95);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 400,
      damping: 24,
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
        duration: 55,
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

  // Brief pause-safe feedback beat showing bridgeHint before advancing.
  const feedbackDurationMs =
    state.lastFeedback?.kind === 'correct'
      ? CORRECT_FEEDBACK_MS
      : MISS_FEEDBACK_MS;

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
    const { startedAtMs, completedAtMs } = session.completionWallClock(
      state.startedAtMs,
    );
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
          contentVersion: CONTENT_VERSION,
          adaptiveLevel:
            state.difficulty === 'adaptive' ? state.staircase.level : -1,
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
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
          contentVersion: CONTENT_VERSION,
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
    const seenIds = getSeenIds(GAME_ID);
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
        seenIds,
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

  const handleSelectChoice = useCallback(
    (choiceText: string) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({
        type: 'answer',
        choiceText,
        nowMs: clock.now(),
      });
      if (next === null) return;
      liveAudioHaptics.feedback(
        next.lastFeedback?.kind === 'correct' ? 'correct' : 'wrong',
      );
    },
    [applyAction, clock, session],
  );

  // Web keyboard 1–4 shortcut support for crisp desktop testing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused || !currentRound) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const idx = ['1', '2', '3', '4'].indexOf(event.key);
      if (idx >= 0 && idx < currentRound.choices.length) {
        event.preventDefault();
        handleSelectChoice(currentRound.choices[idx].text);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentRound, handleSelectChoice, state.paused, state.phase]);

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
            seenIds: getSeenIds(GAME_ID),
          });
        });
      }
      applyAction({ type: 'force-complete', outcome });
    },
    [applyAction, clock, session, sessionSeed],
  );

  const view: GameHostView =
    state.phase === 'intro'
      ? 'intro'
      : state.phase === 'results'
        ? 'results'
        : 'session';

  const liveMeanRt = meanOf(state.stats.reactionTimesMs);
  const timerProgress =
    currentRound && currentRound.timeLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.timeLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.28;

  const toneForChoice = (choiceText: string): ChoiceTone => {
    const fb = state.lastFeedback;
    if (!fb) return 'idle';
    if (fb.kind === 'correct') {
      return choiceText === fb.chosenText ? 'correct' : 'idle';
    }
    if (choiceText === fb.chosenText) return 'wrong';
    if (choiceText === fb.expectedAnswer) return 'hint';
    return 'idle';
  };

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={GAME_DEF.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) =>
        dispatch({ type: 'select-difficulty', level })
      }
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
          Round {Math.min(state.roundIndex + 1, state.config.rounds)}/
          {state.config.rounds}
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
        <AnalogyArchTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame + Tier/Adaptive badge + Mean RT */}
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

            <View
              testID={testId(GAME_ID, 'tier-badge')}
              style={[
                styles.telemetryPill,
                {
                  backgroundColor: t.domains.language.soft,
                  borderColor: t.domains.language.softBorder,
                },
              ]}>
              <Sparkles
                size={13}
                color={t.domains.language.accent}
                strokeWidth={2.4}
              />
              <Text
                style={[
                  styles.telemetryValue,
                  {
                    color: t.domains.language.softText,
                    fontFamily: BrioFonts.monoBold,
                  },
                ]}>
                {state.difficulty === 'adaptive'
                  ? `L${state.staircase.level + 1} · T${currentRound.entry.tier}`
                  : `Tier ${currentRound.entry.tier}`}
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
                  backgroundColor: timerUrgent
                    ? t.coral
                    : t.domains.language.accent,
                },
              ]}
            />
          </View>

          {/* Sculpted SVG Cloud Pagoda Twin-Arch Card */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <AnalogyArchCard
              a={currentRound.entry.a}
              b={currentRound.entry.b}
              c={currentRound.entry.c}
              answer={currentRound.entry.answer}
              bridgeHint={currentRound.entry.bridgeHint}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              gradientPrefix="play-arch"
              t={t}
            />
          </Animated.View>

          {/* 4 Tactile 3D Word Choice Tiles */}
          <View
            style={styles.choicesGrid}
            testID={testId(GAME_ID, 'choices')}>
            {currentRound.choices.map((choice, idx) => (
              <WordChoiceTile
                key={`${currentRound.index}-${choice.id}`}
                label={choice.text}
                onPress={handleSelectChoice}
                disabled={state.phase !== 'playing' || state.paused}
                tone={toneForChoice(choice.text)}
                testID={testId(GAME_ID, 'choice', String(idx))}
                t={t}
              />
            ))}
          </View>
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
            label="Mean response"
            value={
              summary.meanReactionMs !== null
                ? `${summary.meanReactionMs} ms`
                : '—'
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
    gap: 8,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryValue: {
    fontSize: 12.5,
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
  archCard: {
    width: '100%',
    minHeight: 196,
    borderRadius: 22,
    borderBottomWidth: 4,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
  },
  archCardCompact: {
    minHeight: 162,
    borderRadius: 18,
  },
  svgBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  bridgeContent: {
    paddingHorizontal: 14,
    paddingVertical: 18,
    gap: 14,
  },
  bridgeContentCompact: {
    paddingHorizontal: 12,
    paddingVertical: 14,
    gap: 10,
  },
  bridgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conceptPill: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  conceptPillCompact: {
    minHeight: 40,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 12,
  },
  keystonePill: {
    borderWidth: 2,
  },
  conceptWord: {
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  conceptWordCompact: {
    fontSize: 14.5,
  },
  archConnector: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  hintLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  hintText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  hintPoints: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  choicesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  choiceTouchWrap: {
    width: '48.2%',
    flexGrow: 1,
    minHeight: 54,
  },
  choiceFace: {
    width: '100%',
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceText: {
    fontSize: 15.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
});
