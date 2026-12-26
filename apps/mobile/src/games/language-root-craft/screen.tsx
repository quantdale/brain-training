/**
 * Root Weaver (`language-root-craft`) — Cloud Pagoda classical etymology screen.
 *
 * - Cloud Pagoda carved plaque featuring a colorblind-safe origin badge
 *   (`GREEK ROOT` in emerald + ScrollText icon vs `LATIN ROOT` in violet +
 *   Landmark icon), large serif morpheme root, and tier-scaffolded example-word
 *   chips (visible on Tier 1-2; revealed on feedback for Tier 3-4).
 * - Lantern countdown bar, streak flame, live mean RT, and adaptive level badge.
 * - Four sculpted 3D meaning keycaps (`minHeight: 54`, `borderBottomWidth: 4`)
 *   with crisp spring press physics and etymology note feedback.
 * - Interactive 2-step guided tutorial inside `<TutorialFrame>`.
 */
import {
  Check,
  Flame,
  Landmark,
  ScrollText,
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
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_ROOTS,
  computeSessionSummary,
  createInitialRootWeaverState,
  markRootWeaverItemsSeen,
  meanOf,
  originBadgeLabel,
  rootWeaverReducer,
  type RootOrigin,
  type RootWeaverRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 750;
const MISS_FEEDBACK_MS = 1_200;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface RootWeaverScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type ChoiceFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Cloud Pagoda plaque displaying the classical origin pill, large serif root,
 * scaffolded example-word chips, and post-answer etymology feedback.
 */
function PagodaRootPlaque({
  root,
  origin,
  exampleWords,
  feedbackKind,
  feedbackNote,
  pointsEarned,
  compact = false,
  plaqueTestID,
  originTestID,
  rootTestID,
  hintsTestID,
  t,
}: {
  root: string;
  origin: RootOrigin;
  exampleWords: readonly string[];
  feedbackKind: RoundFeedbackKind | null;
  feedbackNote?: string;
  pointsEarned?: number;
  compact?: boolean;
  plaqueTestID: string;
  originTestID: string;
  rootTestID: string;
  hintsTestID: string;
  t: BrioTheme;
}) {
  const isGreek = origin === 'Greek';
  const originBg = isGreek ? t.mint : t.violet;
  const originInk = isGreek ? t.mintOn : '#FFFFFF';
  const originBorder = isGreek
    ? hexAlpha('#FFFFFF', 0.35)
    : hexAlpha('#E8DFFF', 0.5);

  const plaqueBg = t.dark ? '#182246' : '#FFFBF0';
  const plaqueBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : isGreek
          ? t.dark
            ? 'rgba(124, 242, 202, 0.32)'
            : '#BCE4D3'
          : t.dark
            ? 'rgba(196, 178, 255, 0.36)'
            : '#D8CEF2';

  const plaqueLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#D4BEA0';

  const railColor = t.dark ? '#2A3B73' : '#C9A472';
  const railCapColor = t.dark ? '#4B63A6' : '#9B7542';

  return (
    <View
      testID={plaqueTestID}
      style={[
        styles.plaqueCard,
        compact ? styles.plaqueCardCompact : null,
        {
          backgroundColor: plaqueBg,
          borderColor: plaqueBorder,
          borderBottomColor: plaqueLip,
        },
      ]}>
      {/* Top Cloud Pagoda plaque rail */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.plaqueRailRow, { pointerEvents: 'none' }]}>
        <View style={[styles.plaqueRailCap, { backgroundColor: railCapColor }]} />
        <View style={[styles.plaqueRailBar, { backgroundColor: railColor }]} />
        <View style={[styles.plaqueRailCap, { backgroundColor: railCapColor }]} />
      </View>

      {/* Colorblind-safe origin badge: distinct icon + label + emerald/violet fill */}
      <View
        testID={originTestID}
        style={[
          styles.originPill,
          {
            backgroundColor: originBg,
            borderColor: originBorder,
          },
        ]}>
        {isGreek ? (
          <ScrollText size={14} color={originInk} strokeWidth={2.6} />
        ) : (
          <Landmark size={14} color={originInk} strokeWidth={2.6} />
        )}
        <Text style={[styles.originPillText, { color: originInk, fontFamily: BrioFonts.display }]}>
          {originBadgeLabel(origin)}
        </Text>
      </View>

      {/* Root morpheme + optional scaffolded example words */}
      <View style={styles.rootWrap}>
        <Text
          testID={rootTestID}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.rootText,
            compact ? styles.rootTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.serif },
          ]}>
          {root}
        </Text>

        {exampleWords.length > 0 ? (
          <View testID={hintsTestID} style={styles.hintsRow}>
            {exampleWords.map((word) => (
              <View
                key={word}
                style={[
                  styles.hintChip,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.hintChipText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {word}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {/* Brief etymology feedback strip after answering or timing out */}
      {feedbackKind !== null ? (
        <View
          testID={testId(GAME_ID, compact ? 'tutorial-round-feedback' : 'round-feedback')}
          style={[
            styles.feedbackStrip,
            {
              backgroundColor: feedbackKind === 'correct' ? t.mintSoft : t.coralSoft,
              borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
            },
          ]}>
          <View style={styles.feedbackHeaderRow}>
            <View
              style={[
                styles.feedbackStatusPill,
                { backgroundColor: feedbackKind === 'correct' ? t.mint : t.coral },
              ]}>
              {feedbackKind === 'correct' ? (
                <Check size={12} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <X size={12} color="#FFFFFF" strokeWidth={3} />
              )}
              <Text style={[styles.feedbackStatusText, { fontFamily: BrioFonts.monoBold }]}>
                {feedbackKind === 'correct'
                  ? `+${pointsEarned ?? 0}`
                  : feedbackKind === 'timeout'
                    ? "TIME'S UP"
                    : 'MISS'}
              </Text>
            </View>
            {feedbackNote ? (
              <Text
                numberOfLines={2}
                style={[
                  styles.feedbackNoteText,
                  {
                    color: feedbackKind === 'correct' ? t.mintText : t.coralText,
                    fontFamily: BrioFonts.semibold,
                  },
                ]}>
                {feedbackNote}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Bottom Cloud Pagoda plaque rail */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.plaqueRailRow, { pointerEvents: 'none' }]}>
        <View style={[styles.plaqueRailCap, { backgroundColor: railCapColor }]} />
        <View style={[styles.plaqueRailBar, { backgroundColor: railColor }]} />
        <View style={[styles.plaqueRailCap, { backgroundColor: railCapColor }]} />
      </View>
    </View>
  );
}

/**
 * Sculpted 3D meaning choice button (`minHeight: 54`, `borderBottomWidth: 4`).
 */
function ChoiceKeycap({
  label,
  index,
  onPress,
  disabled,
  tone = 'idle',
  reducedMotion,
  buttonTestID,
  t,
}: {
  label: string;
  index: number;
  onPress: (choiceIndex: number) => void;
  disabled: boolean;
  tone?: ChoiceFeedbackTone;
  reducedMotion: boolean;
  buttonTestID: string;
  t: BrioTheme;
}) {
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
      bg: t.dark ? '#1B2752' : '#FFFDF8',
      border: t.dark ? 'rgba(180, 206, 255, 0.28)' : '#DFC7AB',
      lip: t.dark ? '#0B122C' : '#C8AB8B',
      ink: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onPress(index)}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 3,
          stiffness: 560,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.choicePressable}>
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
          style={[
            styles.choiceText,
            { color: palette.ink, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
        {tone === 'correct' || tone === 'hint' ? (
          <View style={[styles.choiceIconWrap, { pointerEvents: 'none' }]}>
            <Check size={18} color={palette.ink} strokeWidth={3} />
          </View>
        ) : tone === 'wrong' ? (
          <View style={[styles.choiceIconWrap, { pointerEvents: 'none' }]}>
            <X size={18} color={palette.ink} strokeWidth={3} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`:
 *   - Step 0: Greek root `CHRON-` -> `Time`
 *   - Step 1: Latin root `AQUA-` -> `Water`
 */
function RootWeaverTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  onComplete: () => void;
  onSkip?: () => void;
  reducedMotion: boolean;
  t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [attempt, setAttempt] = useState<{ index: number; correct: boolean } | null>(null);

  const demo = useMemo(() => {
    const item = TUTORIAL_ROOTS[step];
    if (step === 0) {
      const choices = ['Sound', 'Time', 'Earth', 'Light'] as const;
      return {
        item,
        choices,
        correctIndex: 1,
      };
    }
    const choices = ['Fire', 'Wind', 'Water', 'Stone'] as const;
    return {
      item,
      choices,
      correctIndex: 2,
    };
  }, [step]);

  const handleTap = useCallback(
    (choiceIndex: number) => {
      if (attempt?.correct) return;
      const correct = choiceIndex === demo.correctIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ index: choiceIndex, correct });
    },
    [attempt?.correct, demo.correctIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: demo.item.note,
          actionLabel: 'Try Latin Root',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'CHRON- appears in chronicle and chronometer — tap Time.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: demo.item.note,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'AQUA- appears in aquarium and aqueduct — tap Water.',
    };
  }, [attempt, demo.item.note, onComplete, step]);

  const toneFor = (idx: number): ChoiceFeedbackTone => {
    if (!attempt) return 'idle';
    if (attempt.correct) {
      return idx === attempt.index ? 'correct' : 'idle';
    }
    if (idx === attempt.index) return 'wrong';
    return 'idle';
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <PagodaRootPlaque
        root={demo.item.root}
        origin={demo.item.origin}
        exampleWords={demo.item.exampleWords}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        feedbackNote={attempt?.correct ? demo.item.note : undefined}
        pointsEarned={120}
        compact
        plaqueTestID={testId(GAME_ID, 'tutorial-plaque')}
        originTestID={testId(GAME_ID, 'tutorial-origin-pill')}
        rootTestID={testId(GAME_ID, 'tutorial-root')}
        hintsTestID={testId(GAME_ID, 'tutorial-hints')}
        t={t}
      />

      <View style={styles.choicesStack} testID={testId(GAME_ID, 'tutorial-choices')}>
        {demo.choices.map((label, idx) => (
          <ChoiceKeycap
            key={label}
            label={label}
            index={idx}
            onPress={handleTap}
            disabled={Boolean(attempt?.correct)}
            tone={toneFor(idx)}
            reducedMotion={reducedMotion}
            buttonTestID={testId(GAME_ID, 'tutorial-choice', String(idx))}
            t={t}
          />
        ))}
      </View>
    </TutorialFrame>
  );
}

export default function RootWeaverScreen(props: RootWeaverScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed, persistSession } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    rootWeaverReducer,
    undefined,
    createInitialRootWeaverState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof rootWeaverReducer>[1]) => {
    const current = stateRef.current;
    const next = rootWeaverReducer(current, action);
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

  const [plaqueScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: RootWeaverRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      plaqueScale.setValue(1);
      return;
    }
    plaqueScale.setValue(0.95);
    const anim = Animated.spring(plaqueScale, {
      toValue: 1,
      stiffness: 420,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [plaqueScale, reducedMotion, state.phase, state.roundIndex]);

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

  // Open the interactive tutorial on first play.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe per-round lantern countdown timer.
  useGameInterval(
    state.phase === 'playing' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.roundDeadlineMs) {
        const round = current.rounds[current.roundIndex];
        const next = applyAction({ type: 'round-timeout', nowMs });
        if (next !== null) {
          if (round) {
            markRootWeaverItemsSeen([round.item.id]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat showing etymology note and example words.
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
          contentVersion: CONTENT_VERSION,
          adaptiveLevel: state.staircase.level,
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
          greekCorrect: state.stats.greekCorrect,
          greekTotal: state.stats.greekTotal,
          greekAccuracy: finalSummary.greekAccuracy,
          latinCorrect: state.stats.latinCorrect,
          latinTotal: state.stats.latinTotal,
          latinAccuracy: finalSummary.latinAccuracy,
          bestStreak: state.stats.bestStreak,
          meanReactionMs: finalSummary.meanReactionMs,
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
    persistSession,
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

  const handleChoice = useCallback(
    (choiceIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const round = current.rounds[current.roundIndex];
      const next = applyAction({ type: 'answer', choiceIndex, nowMs: clock.now() });
      if (next === null) return;
      if (round) {
        markRootWeaverItemsSeen([round.item.id]);
      }
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard 1-4 shortcut support for crisp desktop play & testing.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.phase !== 'playing' || state.paused) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === '1') {
        event.preventDefault();
        handleChoice(0);
      } else if (event.key === '2') {
        event.preventDefault();
        handleChoice(1);
      } else if (event.key === '3') {
        event.preventDefault();
        handleChoice(2);
      } else if (event.key === '4') {
        event.preventDefault();
        handleChoice(3);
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
  const timerUrgent = timerProgress <= 0.3;

  const choiceToneFor = (idx: number): ChoiceFeedbackTone => {
    const fb = state.lastFeedback;
    if (!fb) return 'idle';
    if (fb.kind === 'correct') {
      return idx === fb.chosenIndex ? 'correct' : 'idle';
    }
    if (idx === fb.chosenIndex) return 'wrong';
    if (idx === fb.correctIndex) return 'hint';
    return 'idle';
  };

  // Reveal all example words during feedback; before answering, show only round-allowed scaffolding.
  const displayedExampleWords: readonly string[] =
    state.phase === 'feedback' && state.lastFeedback
      ? state.lastFeedback.exampleWords
      : currentRound?.visibleExampleWords ?? [];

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
        <RootWeaverTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame, Adaptive level, Mean RT */}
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
                    backgroundColor: t.domains.language.soft,
                    borderColor: t.domains.language.softBorder,
                  },
                ]}>
                <Sparkles size={13} color={t.domains.language.softText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.language.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  L{state.staircase.level + 1}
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

          {/* Lantern countdown bar */}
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
                    : currentRound.item.origin === 'Latin'
                      ? t.violet
                      : t.domains.language.accent,
                },
              ]}
            />
          </View>

          {/* Cloud Pagoda carved root plaque */}
          <Animated.View
            style={{
              transform: [{ scale: plaqueScale }, { translateX: shakeX }],
            }}>
            <PagodaRootPlaque
              root={currentRound.item.root}
              origin={currentRound.item.origin}
              exampleWords={displayedExampleWords}
              feedbackKind={state.lastFeedback?.kind ?? null}
              feedbackNote={state.lastFeedback?.note}
              pointsEarned={state.lastFeedback?.pointsEarned}
              plaqueTestID={testId(GAME_ID, 'plaque-card')}
              originTestID={testId(GAME_ID, 'origin-pill')}
              rootTestID={testId(GAME_ID, 'root-text')}
              hintsTestID={testId(GAME_ID, 'example-hints')}
              t={t}
            />
          </Animated.View>

          {/* 4 sculpted 3D meaning choice buttons */}
          <View style={styles.choicesStack} testID={testId(GAME_ID, 'choices')}>
            {currentRound.choices.map((choiceLabel, idx) => (
              <ChoiceKeycap
                key={`${currentRound.item.id}-${choiceLabel}`}
                label={choiceLabel}
                index={idx}
                onPress={handleChoice}
                disabled={state.phase !== 'playing' || state.paused}
                tone={choiceToneFor(idx)}
                reducedMotion={reducedMotion}
                buttonTestID={testId(GAME_ID, 'choice', String(idx))}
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
            label="Mean reaction"
            value={summary.meanReactionMs !== null ? `${summary.meanReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          {summary.greekAccuracy !== null ? (
            <StatRow
              label="Greek roots"
              value={`${Math.round(summary.greekAccuracy * 100)}% (${state.stats.greekCorrect}/${state.stats.greekTotal})`}
              testID={testId(GAME_ID, 'result-greek-accuracy')}
            />
          ) : null}
          {summary.latinAccuracy !== null ? (
            <StatRow
              label="Latin roots"
              value={`${Math.round(summary.latinAccuracy * 100)}% (${state.stats.latinCorrect}/${state.stats.latinTotal})`}
              testID={testId(GAME_ID, 'result-latin-accuracy')}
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
  timerTrack: {
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  timerFill: {
    height: '100%',
    borderRadius: 999,
  },
  plaqueCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 12,
  },
  plaqueCardCompact: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 9,
  },
  plaqueRailRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  plaqueRailCap: {
    width: 10,
    height: 6,
    borderRadius: 3,
  },
  plaqueRailBar: {
    flex: 1,
    height: 3,
    borderRadius: 999,
    opacity: 0.72,
  },
  originPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  originPillText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  rootWrap: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  rootText: {
    fontSize: 40,
    lineHeight: 46,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  rootTextCompact: {
    fontSize: 32,
    lineHeight: 38,
  },
  hintsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  hintChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  hintChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  feedbackStrip: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  feedbackHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feedbackStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  feedbackStatusText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  feedbackNoteText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  choicesStack: {
    width: '100%',
    gap: 10,
  },
  choicePressable: {
    width: '100%',
    minHeight: 54,
  },
  choiceFace: {
    width: '100%',
    minHeight: 54,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  choiceText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  choiceIconWrap: {
    position: 'absolute',
    right: 16,
  },
});
