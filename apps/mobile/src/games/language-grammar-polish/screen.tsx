/**
 * Syntax Craft (`language-grammar-polish`) — Cloud Pagoda precision grammar & usage screen.
 *
 * - Cloud Pagoda editorial manuscript card displaying a concise sentence with a
 *   glowing inline pill blank (`[ ____ ]`) that fills in emerald or coral on
 *   feedback alongside the editorial `ruleTip`.
 * - Four sculpted 3D tactile choice buttons (`minHeight: 54`, `borderBottomWidth: 4`)
 *   with spring press physics.
 * - Real 6-level 2-up/1-down adaptive staircase + Seen-Item LRU deck.
 * - Interactive 2-step guided tutorial inside `<TutorialFrame>`.
 */
import {
  Check,
  Flame,
  PenLine,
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
  TUTORIAL_GRAMMAR_ITEMS,
  computeSessionSummary,
  createInitialSyntaxCraftState,
  grammarCategoryLabel,
  markSyntaxCraftItemsSeen,
  meanOf,
  startsWithAttachedPunctuation,
  syntaxCraftReducer,
  type GrammarCategory,
  type RoundFeedbackKind,
  type SyntaxCraftRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 950;
const MISS_FEEDBACK_MS = 1_550;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface SyntaxCraftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type ChoiceFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Cloud Pagoda editorial manuscript card displaying the sentence with a
 * glowing inline pill blank (`[ ____ ]`) that illuminates emerald or coral
 * on feedback alongside the concise grammar `ruleTip`.
 */
function PagodaEditorialCard({
  before,
  after,
  category,
  filledWord,
  feedbackKind,
  ruleTip,
  pointsEarned,
  compact = false,
  cardTestID,
  categoryTestID,
  sentenceTestID,
  blankTestID,
  t,
}: {
  before: string;
  after: string;
  category: GrammarCategory;
  filledWord?: string;
  feedbackKind: RoundFeedbackKind | null;
  ruleTip?: string;
  pointsEarned?: number;
  compact?: boolean;
  cardTestID: string;
  categoryTestID: string;
  sentenceTestID: string;
  blankTestID: string;
  t: BrioTheme;
}) {
  const parchmentBg = t.dark ? '#182246' : '#FFFBF0';
  const cardBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(167, 200, 255, 0.34)'
          : '#D9C2A3';
  const cardLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#CBB18D';

  const rodColor = t.dark ? '#2A3B73' : '#C9A472';
  const rodCapColor = t.dark ? '#4B63A6' : '#9B7542';

  const blankColors =
    feedbackKind === 'correct'
      ? { bg: t.mint, ink: t.mintOn }
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? { bg: t.coral, ink: t.coralOn }
        : {
            bg: t.domains.language.soft,
            ink: t.domains.language.softText,
          };

  const blankLabel = filledWord ? `  ${filledWord}  ` : '  ____  ';
  const leadingSpace = before.length > 0 ? ' ' : '';
  const trailingSpace =
    after.length > 0 && !startsWithAttachedPunctuation(after) ? ' ' : '';

  return (
    <View
      testID={cardTestID}
      style={[
        styles.editorialCard,
        compact ? styles.editorialCardCompact : null,
        {
          backgroundColor: parchmentBg,
          borderColor: cardBorder,
          borderBottomColor: cardLip,
        },
      ]}>
      {/* Top Cloud Pagoda scroll rod */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.scrollRodRow, { pointerEvents: 'none' }]}>
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
        <View style={[styles.scrollRodBar, { backgroundColor: rodColor }]} />
        <View style={[styles.scrollRodCap, { backgroundColor: rodCapColor }]} />
      </View>

      {/* Editorial grammar-family pill */}
      <View
        testID={categoryTestID}
        style={[
          styles.categoryPill,
          {
            backgroundColor: t.domains.language.soft,
            borderColor: t.domains.language.softBorder,
          },
        ]}>
        <PenLine size={13} color={t.domains.language.softText} strokeWidth={2.5} />
        <Text
          style={[
            styles.categoryPillText,
            { color: t.domains.language.softText, fontFamily: BrioFonts.display },
          ]}>
          {grammarCategoryLabel(category)}
        </Text>
      </View>

      {/* Editorial sentence with inline glowing blank pill */}
      <View style={styles.sentenceWrap}>
        <Text
          testID={sentenceTestID}
          style={[
            styles.sentenceText,
            compact ? styles.sentenceTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.serif },
          ]}>
          {before}
          {leadingSpace}
          <Text
            testID={blankTestID}
            style={[
              styles.inlineBlankText,
              {
                backgroundColor: blankColors.bg,
                color: blankColors.ink,
                fontFamily: filledWord ? BrioFonts.display : BrioFonts.monoBold,
              },
            ]}>
            {blankLabel}
          </Text>
          {trailingSpace}
          {after}
        </Text>
      </View>

      {/* Editorial ruleTip feedback strip */}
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
            {ruleTip ? (
              <Text
                testID={testId(GAME_ID, compact ? 'tutorial-rule-tip' : 'rule-tip')}
                style={[
                  styles.feedbackRuleTipText,
                  {
                    color: feedbackKind === 'correct' ? t.mintText : t.coralText,
                    fontFamily: BrioFonts.semibold,
                  },
                ]}>
                {ruleTip}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Bottom Cloud Pagoda scroll rod */}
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
 * Sculpted 3D grammar choice button (`minHeight: 54`, `borderBottomWidth: 4`).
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
 *   - Step 0: `"There are ___ clouds today."` -> `fewer`
 *   - Step 1: `"The new rule will ___ everyone."` -> `affect`
 */
function SyntaxCraftTutorial({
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
    const item = TUTORIAL_GRAMMAR_ITEMS[step];
    if (step === 0) {
      const choices = ['less', 'fewer', 'least', 'lesser'] as const;
      return {
        item,
        choices,
        correctIndex: 1,
      };
    }
    const choices = ['effect', 'affects', 'affect', 'effecting'] as const;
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
          message: demo.item.ruleTip,
          actionLabel: 'Next Example',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: "Clouds are countable — tap 'fewer'.",
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: demo.item.ruleTip,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: "Need a verb meaning to influence — tap 'affect'.",
    };
  }, [attempt, demo.item.ruleTip, onComplete, step]);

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
      <PagodaEditorialCard
        before={demo.item.before}
        after={demo.item.after}
        category={demo.item.category}
        filledWord={attempt ? demo.choices[attempt.index] : undefined}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        ruleTip={attempt?.correct ? demo.item.ruleTip : undefined}
        pointsEarned={120}
        compact
        cardTestID={testId(GAME_ID, 'tutorial-card')}
        categoryTestID={testId(GAME_ID, 'tutorial-category')}
        sentenceTestID={testId(GAME_ID, 'tutorial-sentence')}
        blankTestID={testId(GAME_ID, 'tutorial-blank-pill')}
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

export default function SyntaxCraftScreen(props: SyntaxCraftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed, persistSession } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    syntaxCraftReducer,
    undefined,
    createInitialSyntaxCraftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof syntaxCraftReducer>[1]) => {
    const current = stateRef.current;
    const next = syntaxCraftReducer(current, action);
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

  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: SyntaxCraftRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.96);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 420,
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

  // Pause-safe per-round countdown timer.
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
            markSyntaxCraftItemsSeen([round.item.id]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat showing the editorial ruleTip before next sentence.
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

  const handleChoice = useCallback(
    (choiceIndex: number) => {
      const current = stateRef.current;
      if (current.phase !== 'playing' || current.paused) return;
      if (session.status() !== 'active') return;
      const round = current.rounds[current.roundIndex];
      const next = applyAction({ type: 'answer', choiceIndex, nowMs: clock.now() });
      if (next === null) return;
      if (round) {
        markSyntaxCraftItemsSeen([round.item.id]);
      }
      if (next.lastFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  // Web keyboard 1-4 shortcut support for desktop play & testing.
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
  const timerUrgent = timerProgress <= 0.25;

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

  const filledWord = state.lastFeedback ? state.lastFeedback.correctAnswer : undefined;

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
        <SyntaxCraftTutorial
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

          {/* Editorial countdown bar */}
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

          {/* Cloud Pagoda editorial card with inline blank */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <PagodaEditorialCard
              before={currentRound.item.before}
              after={currentRound.item.after}
              category={currentRound.item.category}
              filledWord={filledWord}
              feedbackKind={state.lastFeedback?.kind ?? null}
              ruleTip={state.lastFeedback?.ruleTip}
              pointsEarned={state.lastFeedback?.pointsEarned}
              cardTestID={testId(GAME_ID, 'editorial-card')}
              categoryTestID={testId(GAME_ID, 'category-pill')}
              sentenceTestID={testId(GAME_ID, 'sentence')}
              blankTestID={testId(GAME_ID, 'blank-pill')}
              t={t}
            />
          </Animated.View>

          {/* 4 sculpted 3D tactile choice buttons */}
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
  editorialCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 18,
    paddingVertical: 15,
    alignItems: 'center',
    gap: 12,
  },
  editorialCardCompact: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 9,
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
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  categoryPillText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  sentenceWrap: {
    width: '100%',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  sentenceText: {
    fontSize: 22,
    lineHeight: 33,
    textAlign: 'center',
  },
  sentenceTextCompact: {
    fontSize: 19,
    lineHeight: 28,
  },
  inlineBlankText: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  feedbackStrip: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  feedbackHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  feedbackStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginTop: 1,
  },
  feedbackStatusText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  feedbackRuleTipText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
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
