/**
 * Proverb Lantern (`language-idiom-sense`) — Cloud Pagoda figurative language screen.
 *
 * - Glowing Cloud Pagoda paper lantern displaying a colorblind-safe tier badge
 *   (distinct icon + label across Tiers 1..4), crisp quoted serif idiom/proverb,
 *   and post-answer origin note feedback.
 * - Warm lantern countdown bar, streak flame, live mean RT, and adaptive level badge.
 * - Four sculpted 3D meaning keycaps (`minHeight: 54`, `borderBottomWidth: 4`)
 *   sized to fit concise <= 65 char figurative meanings cleanly on 360x640 screens.
 * - Interactive 2-step guided tutorial inside `<TutorialFrame>`.
 */
import {
  BookOpen,
  Check,
  Feather,
  Flame,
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
  TUTORIAL_IDIOMS,
  computeSessionSummary,
  createInitialProverbLanternState,
  markProverbLanternItemsSeen,
  meanOf,
  proverbLanternReducer,
  tierBadgeLabel,
  type IdiomTier,
  type ProverbLanternRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 850;
const MISS_FEEDBACK_MS = 1_300;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface ProverbLanternScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type ChoiceFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

function TierIcon({ tier, color }: { tier: IdiomTier; color: string }) {
  switch (tier) {
    case 1:
      return <Sparkles size={13} color={color} strokeWidth={2.5} />;
    case 2:
      return <BookOpen size={13} color={color} strokeWidth={2.5} />;
    case 3:
      return <Feather size={13} color={color} strokeWidth={2.5} />;
    case 4:
      return <ScrollText size={13} color={color} strokeWidth={2.5} />;
  }
}

/**
 * Glowing Cloud Pagoda paper lantern displaying the tier badge, quoted idiom or
 * proverb, and post-answer origin note feedback.
 */
function PagodaLanternCard({
  idiom,
  tier,
  feedbackKind,
  originNote,
  pointsEarned,
  compact = false,
  lanternTestID,
  tierTestID,
  idiomTestID,
  t,
}: {
  idiom: string;
  tier: IdiomTier;
  feedbackKind: RoundFeedbackKind | null;
  originNote?: string;
  pointsEarned?: number;
  compact?: boolean;
  lanternTestID: string;
  tierTestID: string;
  idiomTestID: string;
  t: BrioTheme;
}) {
  const tierColors = useMemo(() => {
    if (tier === 4) {
      return {
        bg: t.violet,
        ink: '#FFFFFF',
        border: hexAlpha('#E8DFFF', 0.5),
      };
    }
    if (tier === 3) {
      return {
        bg: t.amber,
        ink: '#FFFFFF',
        border: hexAlpha('#FFF2D1', 0.45),
      };
    }
    if (tier === 2) {
      return {
        bg: t.domains.language.accent,
        ink: '#FFFFFF',
        border: hexAlpha('#FFFFFF', 0.35),
      };
    }
    return {
      bg: t.mint,
      ink: t.mintOn,
      border: hexAlpha('#FFFFFF', 0.35),
    };
  }, [t, tier]);

  const lanternBg = t.dark ? '#1B2246' : '#FFF9EC';
  const lanternBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(255, 206, 118, 0.38)'
          : '#E6C285';

  const lanternLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0B1026'
          : '#CCA264';

  const finialColor = t.dark ? '#F5B841' : '#C98A2E';
  const ribColor = t.dark ? '#38467A' : '#DFC08D';

  return (
    <View
      testID={lanternTestID}
      style={[
        styles.lanternCard,
        compact ? styles.lanternCardCompact : null,
        {
          backgroundColor: lanternBg,
          borderColor: lanternBorder,
          borderBottomColor: lanternLip,
        },
      ]}>
      {/* Top pagoda lantern finial & beam */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.lanternRailRow, { pointerEvents: 'none' }]}>
        <View style={[styles.lanternCap, { backgroundColor: finialColor }]} />
        <View style={[styles.lanternBeam, { backgroundColor: ribColor }]} />
        <View style={[styles.lanternCenterGem, { backgroundColor: finialColor }]} />
        <View style={[styles.lanternBeam, { backgroundColor: ribColor }]} />
        <View style={[styles.lanternCap, { backgroundColor: finialColor }]} />
      </View>

      {/* Colorblind-safe tier badge: distinct icon + label */}
      <View
        testID={tierTestID}
        style={[
          styles.tierPill,
          {
            backgroundColor: tierColors.bg,
            borderColor: tierColors.border,
          },
        ]}>
        <TierIcon tier={tier} color={tierColors.ink} />
        <Text
          style={[
            styles.tierPillText,
            { color: tierColors.ink, fontFamily: BrioFonts.display },
          ]}>
          {tierBadgeLabel(tier)}
        </Text>
      </View>

      {/* Glowing quoted idiom / proverb */}
      <View style={styles.idiomWrap}>
        <Text
          testID={idiomTestID}
          numberOfLines={3}
          style={[
            styles.idiomText,
            compact ? styles.idiomTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.serif },
          ]}>
          “{idiom}”
        </Text>
      </View>

      {/* Brief origin feedback strip after answering or timing out */}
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
            {originNote ? (
              <Text
                numberOfLines={2}
                style={[
                  styles.feedbackNoteText,
                  {
                    color: feedbackKind === 'correct' ? t.mintText : t.coralText,
                    fontFamily: BrioFonts.semibold,
                  },
                ]}>
                {originNote}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Bottom pagoda lantern tassel rail */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.lanternRailRow, { pointerEvents: 'none' }]}>
        <View style={[styles.lanternCap, { backgroundColor: finialColor }]} />
        <View style={[styles.lanternBeam, { backgroundColor: ribColor }]} />
        <View style={[styles.lanternCap, { backgroundColor: finialColor }]} />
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
          numberOfLines={2}
          style={[
            styles.choiceText,
            { color: palette.ink, fontFamily: BrioFonts.display },
          ]}>
          {label}
        </Text>
        {tone === 'correct' || tone === 'hint' ? (
          <View style={[styles.choiceIconWrap, { pointerEvents: 'none' }]}>
            <Check size={17} color={palette.ink} strokeWidth={3} />
          </View>
        ) : tone === 'wrong' ? (
          <View style={[styles.choiceIconWrap, { pointerEvents: 'none' }]}>
            <X size={17} color={palette.ink} strokeWidth={3} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`:
 *   - Step 0: "Break the ice" -> "Start a relaxed conversation"
 *   - Step 1: "Burn the midnight oil" -> "Work late into the night"
 */
function ProverbLanternTutorial({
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
    const item = TUTORIAL_IDIOMS[step];
    if (step === 0) {
      const choices = [
        item.distractors[0],
        item.answer,
        item.distractors[1],
        item.distractors[2],
      ] as const;
      return {
        item,
        choices,
        correctIndex: 1,
      };
    }
    const choices = [
      item.distractors[0],
      item.distractors[1],
      item.answer,
      item.distractors[2],
    ] as const;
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
          message: demo.item.originNote,
          actionLabel: 'Next Idiom',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Skip the literal meaning — "Break the ice" means Start a relaxed conversation.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: demo.item.originNote,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: '"Burn the midnight oil" means Work late into the night.',
    };
  }, [attempt, demo.item.originNote, onComplete, step]);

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
      <PagodaLanternCard
        idiom={demo.item.idiom}
        tier={demo.item.tier}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        originNote={attempt?.correct ? demo.item.originNote : undefined}
        pointsEarned={120}
        compact
        lanternTestID={testId(GAME_ID, 'tutorial-lantern')}
        tierTestID={testId(GAME_ID, 'tutorial-tier-pill')}
        idiomTestID={testId(GAME_ID, 'tutorial-idiom')}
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

export default function ProverbLanternScreen(props: ProverbLanternScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed, persistSession } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    proverbLanternReducer,
    undefined,
    createInitialProverbLanternState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof proverbLanternReducer>[1]) => {
    const current = stateRef.current;
    const next = proverbLanternReducer(current, action);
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

  const [lanternScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: ProverbLanternRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      lanternScale.setValue(1);
      return;
    }
    lanternScale.setValue(0.95);
    const anim = Animated.spring(lanternScale, {
      toValue: 1,
      stiffness: 420,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [lanternScale, reducedMotion, state.phase, state.roundIndex]);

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
            markProverbLanternItemsSeen([round.item.id]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat showing origin note.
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
          bestStreak: state.stats.bestStreak,
          highestTierCleared: state.stats.highestTierCleared,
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
        markProverbLanternItemsSeen([round.item.id]);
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
        <ProverbLanternTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame, Adaptive tier, Mean RT */}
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
                    : currentRound.item.tier >= 4
                      ? t.violet
                      : t.amber,
                },
              ]}
            />
          </View>

          {/* Glowing Cloud Pagoda proverb lantern */}
          <Animated.View
            style={{
              transform: [{ scale: lanternScale }, { translateX: shakeX }],
            }}>
            <PagodaLanternCard
              idiom={currentRound.item.idiom}
              tier={currentRound.item.tier}
              feedbackKind={state.lastFeedback?.kind ?? null}
              originNote={state.lastFeedback?.originNote}
              pointsEarned={state.lastFeedback?.pointsEarned}
              lanternTestID={testId(GAME_ID, 'lantern-card')}
              tierTestID={testId(GAME_ID, 'tier-pill')}
              idiomTestID={testId(GAME_ID, 'idiom-text')}
              t={t}
            />
          </Animated.View>

          {/* 4 sculpted 3D figurative meaning choice buttons */}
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
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'result-best-streak')}
          />
          {state.stats.highestTierCleared > 0 ? (
            <StatRow
              label="Peak tier"
              value={`Tier ${state.stats.highestTierCleared}`}
              testID={testId(GAME_ID, 'result-peak-tier')}
            />
          ) : null}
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
  lanternCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 12,
  },
  lanternCardCompact: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 9,
  },
  lanternRailRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  lanternCap: {
    width: 10,
    height: 6,
    borderRadius: 3,
  },
  lanternCenterGem: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  lanternBeam: {
    flex: 1,
    height: 3,
    borderRadius: 999,
    opacity: 0.72,
  },
  tierPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  tierPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  idiomWrap: {
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  idiomText: {
    fontSize: 27,
    lineHeight: 34,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  idiomTextCompact: {
    fontSize: 22,
    lineHeight: 28,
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
    paddingHorizontal: 30,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  choiceText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: 0.1,
    textAlign: 'center',
  },
  choiceIconWrap: {
    position: 'absolute',
    right: 10,
  },
});
