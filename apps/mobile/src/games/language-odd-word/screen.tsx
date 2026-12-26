/**
 * Intruder Word (`language-odd-word`) — Cloud Pagoda semantic odd-one-out screen.
 *
 * - 2x2 grid of sculpted 3D Cloud Pagoda word tiles (`minHeight: 68`,
 *   `borderBottomWidth: 4`) with crisp spring press physics.
 * - Lantern countdown bar, streak flame, live mean RT, and adaptive level badge.
 * - Feedback reason banner revealing the shared trio bond after every round.
 * - Interactive 2-step guided tutorial inside `<TutorialFrame>`.
 */
import {
  Check,
  Flame,
  ScanSearch,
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
  TUTORIAL_INTRUDERS,
  computeSessionSummary,
  createInitialIntruderWordState,
  intruderWordReducer,
  markIntruderItemsSeen,
  meanOf,
  type IntruderRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 850;
const MISS_FEEDBACK_MS = 1_300;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface IntruderWordScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type TileFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint' | 'trio';

/**
 * Cloud Pagoda parchment scroll banner: shows the crisp task seal while
 * active, and reveals the shared trio bond (`groupReason`) on feedback.
 */
function PagodaReasonBanner({
  feedbackKind,
  groupReason,
  pointsEarned,
  compact = false,
  bannerTestID,
  feedbackTestID,
  reasonTestID,
  t,
}: {
  feedbackKind: RoundFeedbackKind | null;
  groupReason?: string;
  pointsEarned?: number;
  compact?: boolean;
  bannerTestID: string;
  feedbackTestID: string;
  reasonTestID: string;
  t: BrioTheme;
}) {
  const parchmentBg = t.dark ? '#182246' : '#FFFBF0';
  const borderColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(180, 206, 255, 0.30)'
          : '#DFC7AB';
  const lipColor =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#C8AB8B';
  const rodColor = t.dark ? '#2A3B73' : '#C9A472';
  const rodCapColor = t.dark ? '#4B63A6' : '#9B7542';

  return (
    <View
      testID={bannerTestID}
      style={[
        styles.scrollBanner,
        compact ? styles.scrollBannerCompact : null,
        {
          backgroundColor: parchmentBg,
          borderColor,
          borderBottomColor: lipColor,
        },
      ]}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.scrollRodRow, { pointerEvents: 'none' }]}>
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
        <View style={[styles.scrollRodBar, { backgroundColor: rodColor }]} />
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
      </View>

      {feedbackKind === null ? (
        <View
          style={[
            styles.promptSeal,
            {
              backgroundColor: t.domains.language.soft,
              borderColor: t.domains.language.softBorder,
            },
          ]}>
          <ScanSearch size={15} color={t.domains.language.softText} strokeWidth={2.5} />
          <Text
            style={[
              styles.promptSealText,
              { color: t.domains.language.softText, fontFamily: BrioFonts.display },
            ]}>
            SPOT THE INTRUDER
          </Text>
        </View>
      ) : (
        <View
          testID={feedbackTestID}
          style={[
            styles.feedbackStrip,
            {
              backgroundColor: feedbackKind === 'correct' ? t.mintSoft : t.coralSoft,
              borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
            },
          ]}>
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
          {groupReason ? (
            <Text
              testID={reasonTestID}
              numberOfLines={3}
              style={[
                styles.feedbackReasonText,
                {
                  color: feedbackKind === 'correct' ? t.mintText : t.coralText,
                  fontFamily: BrioFonts.semibold,
                },
              ]}>
              {groupReason}
            </Text>
          ) : null}
        </View>
      )}

      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.scrollRodRow, { pointerEvents: 'none' }]}>
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
        <View style={[styles.scrollRodBar, { backgroundColor: rodColor }]} />
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
      </View>
    </View>
  );
}

/**
 * Sculpted 3D Cloud Pagoda word tile (`minHeight: 68`, `borderBottomWidth: 4`).
 */
function PagodaWordTile({
  word,
  index,
  onPress,
  disabled,
  tone = 'idle',
  reducedMotion,
  tileTestID,
  t,
}: {
  word: string;
  index: number;
  onPress: (tileIndex: number) => void;
  disabled: boolean;
  tone?: TileFeedbackTone;
  reducedMotion: boolean;
  tileTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));

  const palette = useMemo(() => {
    if (tone === 'correct') {
      return {
        bg: t.mint,
        border: hexAlpha('#FFFFFF', 0.38),
        lip: t.mintLip,
        ink: t.mintOn,
      };
    }
    if (tone === 'wrong') {
      return {
        bg: t.coral,
        border: hexAlpha('#FFFFFF', 0.38),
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
    if (tone === 'trio') {
      return {
        bg: t.dark ? '#141D3F' : '#F6EFE1',
        border: t.dark ? 'rgba(180, 206, 255, 0.22)' : '#D9C7AE',
        lip: t.dark ? '#0A1026' : '#C3AF93',
        ink: t.inkSecondary,
      };
    }
    return {
      bg: t.dark ? '#1B2752' : '#FFFDF8',
      border: t.dark ? 'rgba(180, 206, 255, 0.30)' : '#DFC7AB',
      lip: t.dark ? '#0B122C' : '#C8AB8B',
      ink: t.ink,
    };
  }, [t, tone]);

  return (
    <Pressable
      testID={tileTestID}
      accessibilityRole="button"
      accessibilityLabel={word}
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
      style={styles.tilePressable}>
      <Animated.View
        style={[
          styles.tileFace,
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
            styles.tileWord,
            { color: palette.ink, fontFamily: BrioFonts.serif },
          ]}>
          {word}
        </Text>
        {tone === 'correct' || tone === 'hint' ? (
          <View style={[styles.tileBadge, { pointerEvents: 'none' }]}>
            <Check size={15} color={palette.ink} strokeWidth={3} />
          </View>
        ) : tone === 'wrong' ? (
          <View style={[styles.tileBadge, { pointerEvents: 'none' }]}>
            <X size={15} color={palette.ink} strokeWidth={3} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`:
 *   - Step 0: Violin, Cello, Harp, Flute -> Flute
 *   - Step 1: Cedar, Maple, Oak, Tulip -> Tulip
 */
function IntruderWordTutorial({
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
    const item = TUTORIAL_INTRUDERS[step];
    if (step === 0) {
      const tiles = ['Violin', 'Cello', 'Harp', 'Flute'] as const;
      return {
        item,
        tiles,
        intruderIndex: 3,
      };
    }
    const tiles = ['Cedar', 'Tulip', 'Maple', 'Oak'] as const;
    return {
      item,
      tiles,
      intruderIndex: 1,
    };
  }, [step]);

  const handleTap = useCallback(
    (tileIndex: number) => {
      if (attempt?.correct) return;
      const correct = tileIndex === demo.intruderIndex;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ index: tileIndex, correct });
    },
    [attempt?.correct, demo.intruderIndex],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (!attempt) return null;
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: demo.item.groupReason,
          actionLabel: 'Next Example',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Violin, Cello, and Harp are strings — tap Flute.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: demo.item.groupReason,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Cedar, Maple, and Oak are trees — tap Tulip.',
    };
  }, [attempt, demo.item.groupReason, onComplete, step]);

  const toneFor = (idx: number): TileFeedbackTone => {
    if (!attempt) return 'idle';
    if (attempt.correct) {
      return idx === attempt.index ? 'correct' : 'trio';
    }
    if (idx === attempt.index) return 'wrong';
    return 'idle';
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <PagodaReasonBanner
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        groupReason={attempt?.correct ? demo.item.groupReason : undefined}
        pointsEarned={120}
        compact
        bannerTestID={testId(GAME_ID, 'tutorial-banner')}
        feedbackTestID={testId(GAME_ID, 'tutorial-round-feedback')}
        reasonTestID={testId(GAME_ID, 'tutorial-feedback-reason')}
        t={t}
      />

      <View style={styles.tileGrid} testID={testId(GAME_ID, 'tutorial-tiles')}>
        <View style={styles.tileRow}>
          {[0, 1].map((idx) => (
            <PagodaWordTile
              key={demo.tiles[idx]}
              word={demo.tiles[idx]}
              index={idx}
              onPress={handleTap}
              disabled={Boolean(attempt?.correct)}
              tone={toneFor(idx)}
              reducedMotion={reducedMotion}
              tileTestID={testId(GAME_ID, 'tutorial-tile', String(idx))}
              t={t}
            />
          ))}
        </View>
        <View style={styles.tileRow}>
          {[2, 3].map((idx) => (
            <PagodaWordTile
              key={demo.tiles[idx]}
              word={demo.tiles[idx]}
              index={idx}
              onPress={handleTap}
              disabled={Boolean(attempt?.correct)}
              tone={toneFor(idx)}
              reducedMotion={reducedMotion}
              tileTestID={testId(GAME_ID, 'tutorial-tile', String(idx))}
              t={t}
            />
          ))}
        </View>
      </View>
    </TutorialFrame>
  );
}

export default function IntruderWordScreen(props: IntruderWordScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed, persistSession } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    intruderWordReducer,
    undefined,
    createInitialIntruderWordState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof intruderWordReducer>[1]) => {
    const current = stateRef.current;
    const next = intruderWordReducer(current, action);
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

  const [boardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: IntruderRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      boardScale.setValue(1);
      return;
    }
    boardScale.setValue(0.95);
    const anim = Animated.spring(boardScale, {
      toValue: 1,
      stiffness: 420,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [boardScale, reducedMotion, state.phase, state.roundIndex]);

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
            markIntruderItemsSeen([round.item.id]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Pause-safe feedback beat showing the shared trio bond before the next set.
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

  const handleTilePress = useCallback(
    (tileIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const round = current.rounds[current.roundIndex];
      const next = applyAction({ type: 'answer', tileIndex, nowMs: clock.now() });
      if (next === null) return;
      if (round) {
        markIntruderItemsSeen([round.item.id]);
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
        handleTilePress(0);
      } else if (event.key === '2') {
        event.preventDefault();
        handleTilePress(1);
      } else if (event.key === '3') {
        event.preventDefault();
        handleTilePress(2);
      } else if (event.key === '4') {
        event.preventDefault();
        handleTilePress(3);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTilePress, state.paused, state.phase]);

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

  const tileToneFor = (idx: number): TileFeedbackTone => {
    const fb = state.lastFeedback;
    if (!fb) return 'idle';
    if (fb.kind === 'correct') {
      return idx === fb.chosenIndex ? 'correct' : 'trio';
    }
    if (idx === fb.chosenIndex) return 'wrong';
    if (idx === fb.intruderIndex) return 'hint';
    return 'trio';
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
        <IntruderWordTutorial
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
                  backgroundColor: timerUrgent ? t.coral : t.domains.language.accent,
                },
              ]}
            />
          </View>

          {/* Cloud Pagoda parchment scroll banner + feedback reason */}
          <Animated.View
            style={{
              transform: [{ scale: boardScale }, { translateX: shakeX }],
            }}>
            <PagodaReasonBanner
              feedbackKind={state.lastFeedback?.kind ?? null}
              groupReason={state.lastFeedback?.groupReason}
              pointsEarned={state.lastFeedback?.pointsEarned}
              bannerTestID={testId(GAME_ID, 'pagoda-banner')}
              feedbackTestID={testId(GAME_ID, 'round-feedback')}
              reasonTestID={testId(GAME_ID, 'feedback-reason')}
              t={t}
            />
          </Animated.View>

          {/* 2x2 grid of sculpted 3D Cloud Pagoda word tiles */}
          <Animated.View
            testID={testId(GAME_ID, 'tile-grid')}
            style={[
              styles.tileGrid,
              {
                transform: [{ scale: boardScale }, { translateX: shakeX }],
              },
            ]}>
            <View style={styles.tileRow}>
              {[0, 1].map((idx) => (
                <PagodaWordTile
                  key={`${currentRound.item.id}-${currentRound.tiles[idx]}`}
                  word={currentRound.tiles[idx]}
                  index={idx}
                  onPress={handleTilePress}
                  disabled={state.phase !== 'playing' || state.paused}
                  tone={tileToneFor(idx)}
                  reducedMotion={reducedMotion}
                  tileTestID={testId(GAME_ID, 'tile', String(idx))}
                  t={t}
                />
              ))}
            </View>
            <View style={styles.tileRow}>
              {[2, 3].map((idx) => (
                <PagodaWordTile
                  key={`${currentRound.item.id}-${currentRound.tiles[idx]}`}
                  word={currentRound.tiles[idx]}
                  index={idx}
                  onPress={handleTilePress}
                  disabled={state.phase !== 'playing' || state.paused}
                  tone={tileToneFor(idx)}
                  reducedMotion={reducedMotion}
                  tileTestID={testId(GAME_ID, 'tile', String(idx))}
                  t={t}
                />
              ))}
            </View>
          </Animated.View>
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
  scrollBanner: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 10,
  },
  scrollBannerCompact: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  scrollRodRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  scrollRodCap: {
    width: 10,
    height: 6,
    borderRadius: 3,
  },
  scrollRodBar: {
    flex: 1,
    height: 3,
    borderRadius: 999,
    opacity: 0.72,
  },
  promptSeal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  promptSealText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  feedbackStrip: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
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
  feedbackReasonText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  tileGrid: {
    width: '100%',
    gap: 12,
  },
  tileRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 12,
  },
  tilePressable: {
    flex: 1,
    minHeight: 68,
  },
  tileFace: {
    flex: 1,
    minHeight: 68,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tileWord: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  tileBadge: {
    position: 'absolute',
    top: 8,
    right: 9,
  },
});
