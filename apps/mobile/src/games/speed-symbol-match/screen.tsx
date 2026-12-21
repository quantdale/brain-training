/**
 * Current Match (`speed-symbol-match`) — Coral Currents Speed Game Screen.
 *
 * Inspired by classic continuous-stream 1-back Speed Match:
 *  - Card #1 appears on the sculpted central stone pedestal with a single big
 *    "Ready · Go" tap (or auto-slides after 1.1s) so the player locks it in.
 *  - A continuous 45-second sprint (40s on Expert) streams deterministic seeded
 *    Coral Currents carved emblems (`createRng` from `@/sdk`).
 *  - Player slams left `NO` (coral 3D keycap) or right `YES · MATCH`
 *    (emerald-teal 3D keycap), climbing `×1` → `×5` combo multipliers every
 *    5 streak with floating `+pts` popups, glowing timer bar, and crisp
 *    green/red rim flashes.
 *  - Pausing freezes the SDK monotonic lifecycle clock cleanly without buying
 *    or losing sprint time.
 */
import { Check, Flame, Sparkles, Timer, X, Zap } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Polygon, Stop } from 'react-native-svg';

import { ShinyProgressBar, TactileButton } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameInterval,
  useGameSession,
  type GameHostView,
} from '@/components/game-host';
import {
  challengeRatingForDifficulty,
  persistStudioGameSession,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { useSafeBack } from '@/components/ui';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
  type Clock,
  type DifficultyLevel,
  type GameScreenProps,
} from '@/sdk';

import {
  GAME_DESCRIPTION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  PRIME_AUTO_ADVANCE_MS,
  REEF_EMBLEM_MAP,
  SCORING_VERSION,
  STREAK_PER_TIER,
  computeAccuracy,
  computeAdaptiveChallengeRating,
  computeNormalizedResult,
  createInitialState,
  currentMatchReducer,
  difficultyParamsRecord,
  getAdaptiveTierConfig,
  multiplierForStreak,
  resolveDifficultyConfig,
  tierProgressForStreak,
  type CurrentMatchAction,
  type ReefEmblemId,
} from './engine';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const CLOCK_TICK_MS = 50;

export interface CurrentMatchScreenProps extends GameScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests; defaults to systemClock. */
  clock?: Clock;
  /** Fixed session seed for deterministic tests; defaults to a fresh random seed. */
  sessionSeed?: string | number;
}

/**
 * 6 crisp, unmistakable, CVD-safe SVG geometric Coral Currents emblems.
 * `emblemId` controls the carved silhouette; `tintEmblemId` controls the jewel
 * palette (allowing partial-match color decoys on Hard/Expert while keeping
 * shape recognition 100% canonical).
 */
function ReefEmblemSvg({
  emblemId,
  tintEmblemId,
  size = 112,
  gradSuffix = 'main',
}: {
  emblemId: ReefEmblemId;
  tintEmblemId?: ReefEmblemId;
  size?: number;
  gradSuffix?: string;
}) {
  const palette = REEF_EMBLEM_MAP[tintEmblemId ?? emblemId];
  const gradId = `cm-${emblemId}-${palette.id}-${gradSuffix}`;

  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor={palette.highlight} />
          <Stop offset="52%" stopColor={palette.color} />
          <Stop offset="100%" stopColor={palette.deep} />
        </LinearGradient>
      </Defs>

      {emblemId === 'nautilus' ? (
        <G>
          {/* Sculpted spiral shell body */}
          <Path
            d="M52 14 C75 14 88 30 88 51 C88 73 70 88 47 88 C26 88 13 73 13 54 C13 38 25 26 41 26 C55 26 65 36 65 49 C65 60 56 68 45 68 C36 68 30 61 30 53 C30 46 35 41 42 41 C48 41 52 45 52 50"
            fill="none"
            stroke={palette.deep}
            strokeWidth={12}
            strokeLinecap="round"
          />
          <Path
            d="M52 14 C75 14 88 30 88 51 C88 73 70 88 47 88 C26 88 13 73 13 54 C13 38 25 26 41 26 C55 26 65 36 65 49 C65 60 56 68 45 68 C36 68 30 61 30 53 C30 46 35 41 42 41 C48 41 52 45 52 50"
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={8.5}
            strokeLinecap="round"
          />
          {/* Carved chamber ribs */}
          <Line x1={52} y1={14} x2={49} y2={28} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={84} y1={46} x2={66} y2={48} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={50} y1={86} x2={48} y2={69} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={15} y1={52} x2={30} y2={52} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={2.5} strokeLinecap="round" />
          <Circle cx={48} cy={51} r={5.5} fill={palette.highlight} stroke={palette.deep} strokeWidth={2.5} />
        </G>
      ) : null}

      {emblemId === 'coral-star' ? (
        <G>
          {/* 5-point carved sea star */}
          <Polygon
            points="50,10 61.5,35.2 89,38.4 68.2,57.2 74,84.5 50,70.8 26,84.5 31.8,57.2 11,38.4 38.5,35.2"
            fill={`url(#${gradId})`}
            stroke={palette.deep}
            strokeWidth={4}
            strokeLinejoin="round"
          />
          {/* Inner bevel ridges */}
          <Polygon
            points="50,24 57,41 75,43 61,55 65,73 50,64 35,73 39,55 25,43 43,41"
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity={0.5}
            strokeWidth={2.4}
            strokeLinejoin="round"
          />
          <Circle cx={50} cy={51} r={7.5} fill={palette.highlight} stroke={palette.deep} strokeWidth={2.5} />
        </G>
      ) : null}

      {emblemId === 'sunburst-diamond' ? (
        <G>
          {/* 4 diagonal sunburst flare needles */}
          <Line x1={18} y1={18} x2={31} y2={31} stroke={palette.color} strokeWidth={5} strokeLinecap="round" />
          <Line x1={82} y1={18} x2={69} y2={31} stroke={palette.color} strokeWidth={5} strokeLinecap="round" />
          <Line x1={18} y1={82} x2={31} y2={69} stroke={palette.color} strokeWidth={5} strokeLinecap="round" />
          <Line x1={82} y1={82} x2={69} y2={69} stroke={palette.color} strokeWidth={5} strokeLinecap="round" />
          {/* Tall jewel diamond crystal */}
          <Polygon
            points="50,9 82,50 50,91 18,50"
            fill={`url(#${gradId})`}
            stroke={palette.deep}
            strokeWidth={4}
            strokeLinejoin="round"
          />
          {/* Inner facet cut */}
          <Polygon
            points="50,24 67,50 50,76 33,50"
            fill={palette.highlight}
            fillOpacity={0.34}
            stroke="#FFFFFF"
            strokeOpacity={0.75}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <Circle cx={50} cy={50} r={5} fill="#FFFFFF" />
        </G>
      ) : null}

      {emblemId === 'wave-crest' ? (
        <G>
          {/* Primary curling ocean crest */}
          <Path
            d="M12 68 C20 34 44 18 68 24 C81 27 88 38 82 48 C77 56 64 56 61 48 C59 42 64 38 68 40 C58 34 44 40 40 54 C37 64 46 72 60 72 L86 72 C80 82 65 86 48 86 C26 86 14 78 12 68 Z"
            fill={`url(#${gradId})`}
            stroke={palette.deep}
            strokeWidth={3.8}
            strokeLinejoin="round"
          />
          {/* Upper ribbon gleam */}
          <Path
            d="M22 61 C28 38 46 27 65 30"
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity={0.72}
            strokeWidth={3.2}
            strokeLinecap="round"
          />
          {/* Crisp foam pearls */}
          <Circle cx={26} cy={27} r={4.5} fill={palette.color} stroke={palette.deep} strokeWidth={2} />
          <Circle cx={40} cy={17} r={3.5} fill={palette.highlight} stroke={palette.deep} strokeWidth={1.8} />
          <Circle cx={84} cy={23} r={3.8} fill={palette.color} stroke={palette.deep} strokeWidth={1.8} />
        </G>
      ) : null}

      {emblemId === 'twin-rings' ? (
        <G>
          {/* Left interlocking ring */}
          <Circle
            cx={37}
            cy={50}
            r={24}
            fill="none"
            stroke={palette.deep}
            strokeWidth={13}
          />
          <Circle
            cx={37}
            cy={50}
            r={24}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={9}
          />
          {/* Right interlocking ring */}
          <Circle
            cx={63}
            cy={50}
            r={24}
            fill="none"
            stroke={palette.deep}
            strokeWidth={13}
          />
          <Circle
            cx={63}
            cy={50}
            r={24}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={9}
          />
          {/* Luminous Vesica-Piscis centerpiece */}
          <Path
            d="M50 30 C57 38 57 62 50 70 C43 62 43 38 50 30 Z"
            fill={palette.highlight}
            fillOpacity={0.85}
            stroke={palette.deep}
            strokeWidth={2.5}
          />
          <Circle cx={37} cy={50} r={4} fill="#FFFFFF" fillOpacity={0.8} />
          <Circle cx={63} cy={50} r={4} fill="#FFFFFF" fillOpacity={0.8} />
        </G>
      ) : null}

      {emblemId === 'reef-hex' ? (
        <G>
          {/* Sculpted double-rimmed hexagon prism */}
          <Polygon
            points="50,10 85,30 85,70 50,90 15,70 15,30"
            fill={`url(#${gradId})`}
            stroke={palette.deep}
            strokeWidth={4.2}
            strokeLinejoin="round"
          />
          {/* Inner recessed hexagon */}
          <Polygon
            points="50,25 72,37.5 72,62.5 50,75 28,62.5 28,37.5"
            fill={palette.deep}
            fillOpacity={0.22}
            stroke="#FFFFFF"
            strokeOpacity={0.78}
            strokeWidth={2.8}
            strokeLinejoin="round"
          />
          {/* 3-axis isometric crystal spokes */}
          <Line x1={50} y1={50} x2={50} y2={25} stroke="#FFFFFF" strokeOpacity={0.85} strokeWidth={2.8} strokeLinecap="round" />
          <Line x1={50} y1={50} x2={72} y2={62.5} stroke="#FFFFFF" strokeOpacity={0.85} strokeWidth={2.8} strokeLinecap="round" />
          <Line x1={50} y1={50} x2={28} y2={62.5} stroke="#FFFFFF" strokeOpacity={0.85} strokeWidth={2.8} strokeLinecap="round" />
          <Circle cx={50} cy={50} r={6} fill={palette.highlight} stroke={palette.deep} strokeWidth={2.4} />
        </G>
      ) : null}
    </Svg>
  );
}

/** Interactive 3-step Coral Currents guided tutorial mounted inside `<TutorialFrame>`. */
function CurrentMatchTutorial({
  onComplete,
  onSkip,
}: {
  onComplete: () => void;
  onSkip: () => void;
}) {
  const t = useBrioTheme();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [feedback, setFeedback] = useState<TutorialFeedback | null>(null);

  const currentEmblem: ReefEmblemId = step === 2 ? 'coral-star' : 'nautilus';
  const expectedMatch = step === 1;

  const handlePracticeChoice = (claimMatch: boolean) => {
    if (feedback?.status === 'correct') return;
    if (claimMatch === expectedMatch) {
      liveAudioHaptics.feedback('correct');
      if (step === 1) {
        setFeedback({
          status: 'correct',
          message: 'Exact match! Every 5 hits in a row boosts your combo multiplier up to ×5.',
          actionLabel: 'Try one more',
          onAction: () => {
            setFeedback(null);
            setStep(2);
          },
        });
      } else {
        setFeedback({
          status: 'correct',
          message: 'Sharp eye! Different emblem means NO. Ready to ride the 45s current.',
          actionLabel: 'Start playing',
          onAction: onComplete,
        });
      }
    } else {
      liveAudioHaptics.feedback('wrong');
      setFeedback({
        status: 'wrong',
        message:
          step === 1
            ? 'Same carved Nautilus Spiral as before — tap YES · MATCH.'
            : 'The previous card was Nautilus Spiral and this is Coral Star — tap NO.',
      });
    }
  };

  return (
    <TutorialFrame gameId={GAME_ID} feedback={feedback} onSkip={onSkip}>
      <View style={styles.tutorialWrap}>
        <View style={styles.tutorialStepRow}>
          {[0, 1, 2].map((idx) => (
            <View
              key={idx}
              style={[
                styles.tutorialDot,
                {
                  backgroundColor: idx <= step ? t.domains.speed.accent : t.track,
                  width: idx === step ? 24 : 8,
                },
              ]}
            />
          ))}
        </View>

        <Text
          style={[
            styles.tutorialPrompt,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          {step === 0
            ? 'Memorize the first carved emblem'
            : 'Does this match the emblem right before it?'}
        </Text>

        <View
          style={[
            styles.tutorialPedestal,
            {
              backgroundColor: t.cardGlassStrong,
              borderColor: hexAlpha(REEF_EMBLEM_MAP[currentEmblem].color, 0.45),
              borderBottomColor: t.cardLip,
            },
          ]}>
          <ReefEmblemSvg emblemId={currentEmblem} size={88} gradSuffix={`tut-${step}`} />
          <Text
            style={[
              styles.emblemCaption,
              { color: t.inkSecondary, fontFamily: BrioFonts.semibold },
            ]}>
            {REEF_EMBLEM_MAP[currentEmblem].label}
          </Text>
        </View>

        {step === 0 ? (
          <TactileButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="See next emblem"
            tone="primary"
            onPress={() => {
              liveAudioHaptics.feedback('tap');
              setStep(1);
            }}
          />
        ) : (
          <View style={styles.answerRow}>
            <TactileButton
              testID={testId(GAME_ID, 'tutorial-no')}
              style={styles.answerKey}
              label="NO"
              tone="coral"
              leftIcon={<X size={18} color={t.coralOn} strokeWidth={2.8} />}
              onPress={() => handlePracticeChoice(false)}
            />
            <TactileButton
              testID={testId(GAME_ID, 'tutorial-yes')}
              style={styles.answerKey}
              label="YES · MATCH"
              tone="mint"
              leftIcon={<Check size={18} color={t.mintOn} strokeWidth={2.8} />}
              onPress={() => handlePracticeChoice(true)}
            />
          </View>
        )}
      </View>
    </TutorialFrame>
  );
}

export default function CurrentMatchScreen(props: CurrentMatchScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, reactDispatch] = useReducer(
    currentMatchReducer,
    'normal' as DifficultyLevel,
    createInitialState,
  );
  const stateRef = useRef(state);
  const dispatch = useCallback((action: CurrentMatchAction) => {
    const current = stateRef.current;
    const next = currentMatchReducer(current, action);
    if (next === current) return null;
    stateRef.current = next;
    reactDispatch(action);
    return next;
  }, []);

  useEffect(() => {
    stateRef.current = state;
  });

  // ---- Tutorial lifecycle (first play + "How to play" replay).
  const tutorialLifecycle = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(() =>
    tutorialLifecycle.shouldShowTutorial(GAME_ID),
  );

  // ---- Shared SDK session lifecycle (pause-frozen monotonic clock + AppState auto-pause).
  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'priming' || current.phase === 'playing') && !current.paused;
    },
    onPause: () => {
      dispatch({ type: 'PAUSE' });
    },
  });

  // ---- Animations: card slide-in, rim flash, floating +pts popup, multiplier bump.
  const [cardSlideX] = useState(() => new Animated.Value(0));
  const [cardScale] = useState(() => new Animated.Value(1));
  const [cardOpacity] = useState(() => new Animated.Value(1));
  const [flashOpacity] = useState(() => new Animated.Value(0));
  const [popupProgress] = useState(() => new Animated.Value(1));
  const [multScale] = useState(() => new Animated.Value(1));

  const flashTone: 'correct' | 'wrong' =
    state.lastJudgement?.correct === false ? 'wrong' : 'correct';
  const popupData = useMemo(() => {
    const judgement = state.lastJudgement;
    if (!judgement || !judgement.correct) return null;
    return {
      id: judgement.id,
      text: judgement.streakMilestone
        ? `+${judgement.points} · ×${judgement.multiplier}!`
        : `+${judgement.points}`,
      milestone: judgement.streakMilestone,
    };
  }, [state.lastJudgement]);

  // Slide in each newly presented card smoothly onto the central stone pedestal.
  useEffect(() => {
    if (state.phase !== 'priming' && state.phase !== 'playing') return;
    if (prefersReducedMotion) {
      cardSlideX.setValue(0);
      cardScale.setValue(1);
      cardOpacity.setValue(1);
      return;
    }
    cardSlideX.setValue(46);
    cardScale.setValue(0.92);
    cardOpacity.setValue(0.35);
    const anim = Animated.parallel([
      Animated.timing(cardSlideX, {
        toValue: 0,
        duration: 145,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(cardScale, {
        toValue: 1,
        duration: 145,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(cardOpacity, {
        toValue: 1,
        duration: 120,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [state.cardIndex, state.phase, prefersReducedMotion, cardSlideX, cardScale, cardOpacity]);

  // Trigger crisp green/red rim flash + floating +pts popup + multiplier pop on judgement.
  const lastJudgementId = state.lastJudgement?.id ?? 0;
  useEffect(() => {
    const judgement = state.lastJudgement;
    if (!judgement || lastJudgementId === 0) return;

    if (prefersReducedMotion) {
      flashOpacity.setValue(0);
      popupProgress.setValue(1);
      multScale.setValue(1);
      return;
    }

    flashOpacity.setValue(0.92);
    const flashAnim = Animated.timing(flashOpacity, {
      toValue: 0,
      duration: 260,
      easing: Easing.out(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    flashAnim.start();

    let popupAnim: Animated.CompositeAnimation | null = null;
    if (judgement.correct) {
      popupProgress.setValue(0);
      popupAnim = Animated.timing(popupProgress, {
        toValue: 1,
        duration: 540,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      popupAnim.start();
    }

    let multAnim: Animated.CompositeAnimation | null = null;
    if (judgement.streakMilestone) {
      multScale.setValue(1.26);
      multAnim = Animated.spring(multScale, {
        toValue: 1,
        stiffness: 420,
        damping: 18,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      multAnim.start();
    }

    return () => {
      flashAnim.stop();
      popupAnim?.stop();
      multAnim?.stop();
    };
  }, [lastJudgementId, state.lastJudgement, prefersReducedMotion, flashOpacity, popupProgress, multScale]);

  // ---- Start, priming auto-slide, sprint clock, and answer handlers.
  const handleStart = useCallback(() => {
    session.beginIfIdle(({ sessionId, startedAtMs }) => {
      const seed = resolveSessionSeed(sessionSeed);
      liveAudioHaptics.feedback('tap');
      dispatch({ type: 'START_SESSION', sessionId, seed, startedAtMs });
    });
  }, [dispatch, session, sessionSeed]);

  const handleBeginSprint = useCallback(() => {
    if (stateRef.current.phase !== 'priming' || stateRef.current.paused) return;
    liveAudioHaptics.feedback('tap');
    dispatch({ type: 'BEGIN_SPRINT', elapsedMs: session.elapsedMs() });
  }, [dispatch, session]);

  // Pause-safe 1.1s auto-slide from Card #1 into the live sprint.
  useGameDeadlineTimeout(
    state.phase === 'priming' && !state.paused,
    handleBeginSprint,
    PRIME_AUTO_ADVANCE_MS,
    clock,
    state.sessionId ?? 'idle',
    state.sessionId ?? 'idle',
  );

  // Pause-safe 50ms sprint countdown ticker derived from active-only `session.elapsedMs()`.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const next = dispatch({ type: 'TICK_CLOCK', elapsedMs: session.elapsedMs() });
      if (next?.phase === 'results') {
        liveAudioHaptics.feedback('success');
      }
    },
    CLOCK_TICK_MS,
  );

  const handleAnswer = useCallback(
    (claimMatch: boolean) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      const next = dispatch({
        type: 'ANSWER',
        claimMatch,
        elapsedMs: session.elapsedMs(),
      });
      if (!next) return;
      if (next.phase === 'results') {
        liveAudioHaptics.feedback('success');
        return;
      }
      if (next.lastJudgement?.correct) {
        liveAudioHaptics.feedback(next.lastJudgement.streakMilestone ? 'success' : 'correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [dispatch, session],
  );

  // Deduplicate physical onPressIn followed by onPress while preserving onPress
  // fallback for accessibility / unit tests (eliminates lift latency tax).
  const noPressInHandledRef = useRef(false);
  const yesPressInHandledRef = useRef(false);

  const handleAnswerPressIn = useCallback(
    (claimMatch: boolean) => {
      if (claimMatch) {
        yesPressInHandledRef.current = true;
      } else {
        noPressInHandledRef.current = true;
      }
      handleAnswer(claimMatch);
    },
    [handleAnswer],
  );

  const handleAnswerPressFallback = useCallback(
    (claimMatch: boolean) => {
      if (claimMatch) {
        if (yesPressInHandledRef.current) {
          yesPressInHandledRef.current = false;
          return;
        }
      } else if (noPressInHandledRef.current) {
        noPressInHandledRef.current = false;
        return;
      }
      handleAnswer(claimMatch);
    },
    [handleAnswer],
  );

  // Optional desktop-web keyboard shortcuts (ArrowLeft/N = NO, ArrowRight/Y = YES · MATCH).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (tutorialOpen || state.paused) return;
    if (state.phase !== 'priming' && state.phase !== 'playing') return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (stateRef.current.paused) return;
      const key = event.key.toLowerCase();
      if (stateRef.current.phase === 'priming') {
        if (key === ' ' || key === 'enter' || key === 'arrowright') {
          event.preventDefault();
          handleBeginSprint();
        }
        return;
      }
      if (stateRef.current.phase === 'playing') {
        if (key === 'arrowleft' || key === 'n' || key === 'a') {
          event.preventDefault();
          handleAnswer(false);
        } else if (key === 'arrowright' || key === 'y' || key === 'd' || key === ' ') {
          event.preventDefault();
          handleAnswer(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.phase, state.paused, tutorialOpen, handleBeginSprint, handleAnswer]);

  // ---- Persistence effect (runs once per finished session via `session.claimFinalize()`).
  useEffect(() => {
    if (state.phase !== 'results' || !state.sessionId) return;
    session.completeIfActive();
    if (!session.claimFinalize()) return;

    const currentSessionId = state.sessionId;
    const config = resolveDifficultyConfig(state.difficulty);
    const normalized = computeNormalizedResult({
      correctCount: state.correctCount,
      wrongCount: state.wrongCount,
      difficulty: state.difficulty,
      adaptiveTier: state.difficulty === 'adaptive' ? state.adaptiveTier : undefined,
    });
    const resolvedChallengeRating =
      state.difficulty === 'adaptive'
        ? computeAdaptiveChallengeRating(state.adaptiveTier, state.adaptiveTierHistory)
        : challengeRatingForDifficulty(state.difficulty);
    const judgedCount = state.correctCount + state.wrongCount;
    const accuracy = computeAccuracy(state.correctCount, state.wrongCount);
    const avgResponseMs = judgedCount > 0 ? Math.round(state.totalResponseMs / judgedCount) : null;
    const wall = session.completionWallClock(state.startedAtMs);

    dispatch({ type: 'PERSIST_START' });

    void persistStudioGameSession({
      sessionId: currentSessionId,
      gameId: GAME_ID,
      gameVersion: GAME_VERSION,
      generatorVersion: GENERATOR_VERSION,
      scoringVersion: SCORING_VERSION,
      difficulty: state.difficulty,
      challengeRating: resolvedChallengeRating,
      difficultyParams: difficultyParamsRecord(
        config,
        state.difficulty === 'adaptive' ? state.adaptiveTier : undefined,
      ),
      seed: state.seed,
      normalizedResult: normalized,
      rawMetrics: {
        score: state.score,
        correctCount: state.correctCount,
        wrongCount: state.wrongCount,
        judgedCount,
        accuracy,
        bestStreak: state.bestStreak,
        maxMultiplier: multiplierForStreak(state.bestStreak),
        decoyCorrectCount: state.decoyCorrectCount,
        decoyTotalCount: state.decoyTotalCount,
        avgResponseMs,
        fastestResponseMs: state.fastestResponseMs,
        forced: state.forced,
      },
      startedAtMs: wall.startedAtMs,
      completedAtMs: wall.completedAtMs,
      activeDurationMs: session.elapsedMs(),
      pausedDurationMs: session.pausedDurationMs(),
    }, props.persistSession).then((outcome) => {
      if (!session.isCurrentSession(currentSessionId)) return;
      if (outcome.ok) {
        dispatch({
          type: 'PERSIST_SUCCESS',
          sessionId: currentSessionId,
          xp: outcome.xp,
          coins: outcome.coins,
        });
      } else {
        dispatch({
          type: 'PERSIST_ERROR',
          sessionId: currentSessionId,
          error: outcome.error ?? 'Unknown persistence error',
        });
      }
    });
  }, [props.persistSession, 
    state.phase,
    state.sessionId,
    state.difficulty,
    state.adaptiveTier,
    state.adaptiveTierHistory,
    state.correctCount,
    state.wrongCount,
    state.score,
    state.bestStreak,
    state.decoyCorrectCount,
    state.decoyTotalCount,
    state.totalResponseMs,
    state.fastestResponseMs,
    state.forced,
    state.seed,
    state.startedAtMs,
    dispatch,
    session,
  ]);

  // ---- Host navigation / pause / QA handlers.
  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatch({ type: 'RESUME' });
    }
  }, [dispatch, session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    dispatch({ type: 'RESET_TO_INTRO' });
    goBack();
  }, [dispatch, goBack, session]);

  const handleRestart = useCallback(() => {
    session.abandonIfActive();
    dispatch({ type: 'RESET_TO_INTRO' });
    session.beginIfIdle(({ sessionId, startedAtMs }) => {
      const seed = resolveSessionSeed(sessionSeed);
      liveAudioHaptics.feedback('tap');
      dispatch({ type: 'START_SESSION', sessionId, seed, startedAtMs });
    });
  }, [dispatch, session, sessionSeed]);

  const handleHelp = useCallback(() => {
    tutorialLifecycle.requestReplay(GAME_ID);
    setTutorialOpen(true);
  }, [tutorialLifecycle]);

  const handleCompleteTutorial = useCallback(() => {
    tutorialLifecycle.complete(GAME_ID);
    setTutorialOpen(false);
  }, [tutorialLifecycle]);

  const handleForceOutcome = useCallback(
    (outcome: 'win' | 'lose') => {
      assertDevOnly();
      if (stateRef.current.phase === 'intro') {
        session.beginIfIdle(({ sessionId, startedAtMs }) => {
          const seed = resolveSessionSeed(sessionSeed);
          dispatch({ type: 'START_SESSION', sessionId, seed, startedAtMs });
        });
      }
      dispatch({ type: 'QA_FORCE', outcome, elapsedMs: session.elapsedMs() });
    },
    [dispatch, session, sessionSeed],
  );

  // ---- Derived presentation values.
  const hostView: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';
  const currentCard = state.cards[state.cardIndex] ?? null;
  const multiplier = multiplierForStreak(state.streak);
  const tierPips = tierProgressForStreak(state.streak);
  const timeProgress = state.durationMs > 0 ? state.remainingMs / state.durationMs : 0;
  const remainingSec = (state.remainingMs / 1000).toFixed(1);
  const timerColor =
    state.remainingMs <= 5_000
      ? t.coral
      : state.remainingMs <= 12_000
        ? t.amber
        : t.domains.speed.accent;

  const judgedCount = state.correctCount + state.wrongCount;
  const accuracy = computeAccuracy(state.correctCount, state.wrongCount);
  const avgResponseMs = judgedCount > 0 ? Math.round(state.totalResponseMs / judgedCount) : null;
  const normalizedResult = computeNormalizedResult({
    correctCount: state.correctCount,
    wrongCount: state.wrongCount,
    difficulty: state.difficulty,
    adaptiveTier: state.difficulty === 'adaptive' ? state.adaptiveTier : undefined,
  });
  const activeConfig = resolveDifficultyConfig(state.difficulty);
  const decoysActive =
    state.difficulty === 'adaptive'
      ? getAdaptiveTierConfig(state.adaptiveTier).partialDecoys
      : activeConfig.partialDecoys;

  const popupTranslateY = popupProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [4, -42],
  });
  const popupOpacity = popupProgress.interpolate({
    inputRange: [0, 0.18, 0.72, 1],
    outputRange: [0, 1, 1, 0],
  });

  const qaPanel = isDevBuild() ? (
    <QaPanelShell
      gameId={GAME_ID}
      onForceWin={() => handleForceOutcome('win')}
      onForceLose={() => handleForceOutcome('lose')}
    />
  ) : null;

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={GAME_DESCRIPTION}
      view={hostView}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'SELECT_DIFFICULTY', difficulty: level })}
      onStart={handleStart}
      onHelp={handleHelp}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      header={
        state.phase === 'priming'
          ? 'Card #1'
          : `Card #${state.cardIndex}`
      }
      score={String(state.score)}
      rewardHint="up to 45 XP"
      qaPanel={qaPanel}
      tutorialOpen={tutorialOpen}
      tutorial={
        <CurrentMatchTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleCompleteTutorial}
        />
      }
      interceptBack={hostView === 'session'}>
      {hostView === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={normalizedResult}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          reward={state.reward ?? undefined}
          onRestart={handleRestart}
          onQuit={handleQuit}>
          <StatRow
            label="Score"
            value={state.score.toLocaleString()}
            testID={testId(GAME_ID, 'result-score')}
          />
          <StatRow
            label="Correct"
            value={`${state.correctCount} / ${judgedCount}`}
            testID={testId(GAME_ID, 'result-correct')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(accuracy * 100)}%`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Best streak"
            value={`${state.bestStreak} (×${multiplierForStreak(state.bestStreak)})`}
            testID={testId(GAME_ID, 'result-streak')}
          />
          <StatRow
            label="Average pace"
            value={avgResponseMs !== null ? `${avgResponseMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-avg-pace')}
          />
          <StatRow
            label="Fastest read"
            value={state.fastestResponseMs !== null ? `${state.fastestResponseMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-fastest')}
          />
          {state.decoyTotalCount > 0 ? (
            <StatRow
              label="Decoys dodged"
              value={`${state.decoyCorrectCount} / ${state.decoyTotalCount}`}
              testID={testId(GAME_ID, 'result-decoys')}
            />
          ) : null}
        </GameResults>
      ) : (
        <View style={styles.playStage}>
          {/* Glowing countdown bar + live combo multiplier & streak telemetry */}
          <View style={styles.hudBlock}>
            <View style={styles.hudTopRow}>
              <View
                style={[
                  styles.timerPill,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: hexAlpha(timerColor, 0.45),
                  },
                ]}>
                <Timer size={15} color={timerColor} strokeWidth={2.4} />
                <Text
                  testID={testId(GAME_ID, 'timer')}
                  style={[
                    styles.timerText,
                    { color: t.ink, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {remainingSec}s
                </Text>
              </View>

              <Animated.View
                testID={testId(GAME_ID, 'multiplier')}
                style={[
                  styles.multPill,
                  {
                    backgroundColor:
                      multiplier >= 4
                        ? t.amberSoft
                        : multiplier >= 2
                          ? t.domains.speed.soft
                          : t.surfaceAlt,
                    borderColor:
                      multiplier >= 4
                        ? hexAlpha(t.amber, 0.6)
                        : multiplier >= 2
                          ? hexAlpha(t.domains.speed.accent, 0.55)
                          : t.border,
                    transform: [{ scale: multScale }],
                  },
                ]}>
                {multiplier >= 3 ? (
                  <Flame
                    size={15}
                    color={multiplier >= 4 ? t.amber : t.domains.speed.accent}
                    strokeWidth={2.5}
                  />
                ) : (
                  <Zap
                    size={14}
                    color={multiplier >= 2 ? t.domains.speed.accent : t.inkSecondary}
                    strokeWidth={2.5}
                  />
                )}
                <Text
                  style={[
                    styles.multText,
                    {
                      color:
                        multiplier >= 4
                          ? t.amberText
                          : multiplier >= 2
                            ? t.domains.speed.softText
                            : t.ink,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  ×{multiplier}
                </Text>
                <View style={styles.pipRow}>
                  {Array.from({ length: STREAK_PER_TIER }, (_, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.pipDot,
                        {
                          backgroundColor:
                            idx < tierPips
                              ? multiplier >= 4
                                ? t.amber
                                : t.domains.speed.accent
                              : t.track,
                        },
                      ]}
                    />
                  ))}
                </View>
              </Animated.View>

              <View
                testID={testId(GAME_ID, 'streak')}
                style={[
                  styles.streakPill,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Sparkles size={13} color={t.domains.speed.accent} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.streakText,
                    { color: t.ink, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {state.streak}
                </Text>
              </View>
            </View>

            <ShinyProgressBar
              progress={state.phase === 'priming' ? 1 : timeProgress}
              color={timerColor}
              height={10}
              trackColor={t.track}
            />
          </View>

          {/* Central sculpted stone pedestal + rim flash + floating +pts */}
          <View style={styles.pedestalZone}>
            {popupData ? (
              <Animated.View
                key={popupData.id}
                style={[
                  styles.floatingPopup,
                  {
                    pointerEvents: 'none',
                    opacity: popupOpacity,
                    transform: [{ translateY: popupTranslateY }],
                  },
                ]}>
                <View
                  style={[
                    styles.floatingPopupPill,
                    {
                      backgroundColor: popupData.milestone ? t.amber : t.mint,
                      borderColor: 'rgba(255,255,255,0.45)',
                    },
                  ]}>
                  <Text
                    style={[
                      styles.floatingPopupText,
                      { fontFamily: BrioFonts.monoBold },
                    ]}>
                    {popupData.text}
                  </Text>
                </View>
              </Animated.View>
            ) : null}

            <View
              testID={testId(GAME_ID, 'pedestal')}
              style={[
                styles.pedestalShell,
                {
                  backgroundColor: t.dark
                    ? 'rgba(14, 24, 52, 0.94)'
                    : 'rgba(255, 252, 246, 0.98)',
                  borderColor: currentCard
                    ? hexAlpha(REEF_EMBLEM_MAP[currentCard.tintEmblemId].color, t.dark ? 0.55 : 0.42)
                    : t.border,
                  borderBottomColor: t.cardLip,
                  boxShadow: t.dark
                    ? '0 18px 38px rgba(3, 8, 24, 0.58)'
                    : '0 14px 32px rgba(36, 52, 68, 0.14)',
                },
              ]}>
              {/* Top specular rim gleam */}
              <View
                style={[
                  styles.pedestalGleam,
                  {
                    pointerEvents: 'none',
                    backgroundColor: t.rimHighlight,
                  },
                ]}
              />

              {/* Crisp emerald / coral judgement rim flash */}
              <Animated.View
                style={[
                  styles.rimFlash,
                  {
                    pointerEvents: 'none',
                    opacity: flashOpacity,
                    borderColor: flashTone === 'correct' ? t.mint : t.coral,
                    backgroundColor: hexAlpha(
                      flashTone === 'correct' ? t.mint : t.coral,
                      t.dark ? 0.16 : 0.10,
                    ),
                  },
                ]}
              />

              {/* Recessed carved coral medallion dish */}
              <View
                style={[
                  styles.medallionDish,
                  {
                    backgroundColor: currentCard
                      ? hexAlpha(
                          REEF_EMBLEM_MAP[currentCard.tintEmblemId].glow,
                          t.dark ? 0.15 : 0.12,
                        )
                      : t.surfaceAlt,
                    borderColor: currentCard
                      ? hexAlpha(REEF_EMBLEM_MAP[currentCard.tintEmblemId].color, 0.28)
                      : t.border,
                  },
                ]}>
                {currentCard ? (
                  <Animated.View
                    testID={testId(GAME_ID, 'emblem')}
                    accessibilityLabel={REEF_EMBLEM_MAP[currentCard.emblemId].label}
                    style={{
                      opacity: cardOpacity,
                      transform: [{ translateX: cardSlideX }, { scale: cardScale }],
                    }}>
                    <ReefEmblemSvg
                      emblemId={currentCard.emblemId}
                      tintEmblemId={currentCard.tintEmblemId}
                      size={118}
                      gradSuffix={`c-${currentCard.index}`}
                    />
                  </Animated.View>
                ) : null}
              </View>

              <Text
                testID={testId(GAME_ID, 'pedestal-label')}
                style={[
                  styles.pedestalCaption,
                  { color: t.inkSecondary, fontFamily: BrioFonts.display },
                ]}>
                {state.phase === 'priming'
                  ? 'Remember this emblem'
                  : decoysActive
                    ? 'Match the carved shape'
                    : 'Same as previous?'}
              </Text>
            </View>
          </View>

          {/* Bottom controls: single big "Ready · Go" during priming, dual 3D keycaps during sprint */}
          {state.phase === 'priming' ? (
            <View style={styles.controlsArea}>
              <TactileButton
                testID={testId(GAME_ID, 'ready-go')}
                style={styles.readyButton}
                label="Ready · Go"
                tone="primary"
                onPress={handleBeginSprint}
              />
            </View>
          ) : (
            <View style={styles.controlsArea}>
              <View style={styles.answerRow}>
                <Pressable
                  testID={testId(GAME_ID, 'answer-no')}
                  accessibilityRole="button"
                  accessibilityLabel="NO"
                  onPressIn={() => handleAnswerPressIn(false)}
                  onPress={() => handleAnswerPressFallback(false)}
                  style={({ pressed }) => [
                    styles.answerKey,
                    styles.sprintKeycap,
                    {
                      backgroundColor: t.coral,
                      borderColor: 'rgba(255, 255, 255, 0.24)',
                      borderBottomColor: t.coralLip,
                      borderBottomWidth: pressed ? 1.5 : 4,
                      transform: [{ translateY: pressed ? 2.5 : 0 }],
                    },
                  ]}>
                  <X size={20} color={t.coralOn} strokeWidth={2.9} />
                  <Text
                    style={[
                      styles.sprintKeycapLabel,
                      { color: t.coralOn, fontFamily: BrioFonts.display },
                    ]}>
                    NO
                  </Text>
                </Pressable>
                <Pressable
                  testID={testId(GAME_ID, 'answer-yes')}
                  accessibilityRole="button"
                  accessibilityLabel="YES · MATCH"
                  onPressIn={() => handleAnswerPressIn(true)}
                  onPress={() => handleAnswerPressFallback(true)}
                  style={({ pressed }) => [
                    styles.answerKey,
                    styles.sprintKeycap,
                    {
                      backgroundColor: t.mint,
                      borderColor: 'rgba(255, 255, 255, 0.24)',
                      borderBottomColor: t.mintLip,
                      borderBottomWidth: pressed ? 1.5 : 4,
                      transform: [{ translateY: pressed ? 2.5 : 0 }],
                    },
                  ]}>
                  <Check size={20} color={t.mintOn} strokeWidth={2.9} />
                  <Text
                    style={[
                      styles.sprintKeycapLabel,
                      { color: t.mintOn, fontFamily: BrioFonts.display },
                    ]}>
                    YES · MATCH
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      )}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  playStage: {
    gap: 18,
    paddingVertical: 4,
  },
  hudBlock: {
    gap: 10,
  },
  hudTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  timerText: {
    fontSize: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  multPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  multText: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  pipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginLeft: 2,
  },
  pipDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakText: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pedestalZone: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    position: 'relative',
  },
  floatingPopup: {
    position: 'absolute',
    top: -6,
    zIndex: 20,
    alignItems: 'center',
  },
  floatingPopupPill: {
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  floatingPopupText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  pedestalShell: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 28,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    paddingVertical: 26,
    paddingHorizontal: 22,
    alignItems: 'center',
    gap: 16,
    position: 'relative',
    overflow: 'hidden',
  },
  pedestalGleam: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 2.5,
    borderBottomLeftRadius: 999,
    borderBottomRightRadius: 999,
    opacity: 0.7,
  },
  rimFlash: {
    ...StyleSheet.absoluteFill,
    borderRadius: 26,
    borderWidth: 4,
    zIndex: 10,
  },
  medallionDish: {
    width: 164,
    height: 164,
    borderRadius: 82,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pedestalCaption: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  controlsArea: {
    paddingTop: 2,
  },
  readyButton: {
    minHeight: MIN_TOUCH_TARGET,
  },
  answerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  answerKey: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
  },
  sprintKeycap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 54,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1.5,
  },
  sprintKeycapLabel: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  tutorialWrap: {
    gap: 16,
  },
  tutorialStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tutorialDot: {
    height: 8,
    borderRadius: 999,
  },
  tutorialPrompt: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '700',
    textAlign: 'center',
  },
  tutorialPedestal: {
    alignSelf: 'center',
    width: 184,
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
  },
  emblemCaption: {
    fontSize: 13,
    fontWeight: '600',
  },
});
