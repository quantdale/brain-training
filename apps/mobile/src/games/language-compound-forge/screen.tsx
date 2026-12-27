/**
 * Word Forge (`language-compound-forge`) — Library Observatory Mednick
 * compound-word bridge screen.
 *
 * - Sculpted parchment forge stage: 3 clue medallions linked by converging
 *   forge rails to a glowing `?` target medallion that locks in the forged
 *   bridge word and reveals all 3 joined compounds on feedback.
 * - 2x2 sculpted 3D word choice grid (`minHeight: Math.max(MIN_TOUCH_TARGET, 58)`).
 * - Countdown progress bar, streak flame, adaptive level badge, and live
 *   mean correct reaction time.
 * - Interactive 2-step guided tutorial inside `<TutorialFrame>`.
 */
import {
  Check,
  Flame,
  Hammer,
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
  TUTORIAL_COMPOUNDS,
  computeSessionSummary,
  createInitialWordForgeState,
  markWordForgeItemsSeen,
  wordForgeReducer,
  type RoundFeedbackKind,
  type WordForgeRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 900;
const MISS_FEEDBACK_MS = 1_350;
const CHOICE_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 58);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface WordForgeScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type ChoiceFeedbackTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Library Observatory stage displaying 3 sculpted parchment clue medallions
 * linked by forge rails to a glowing `?` target medallion, revealing the
 * forged answer and all 3 joined compounds on feedback.
 */
function ObservatoryForgeStage({
  clues,
  revealedAnswer,
  examples,
  feedbackKind,
  pointsEarned,
  compact = false,
  stageTestID,
  cluePrefix,
  targetTestID,
  examplesTestID,
  feedbackTestID,
  t,
}: {
  clues: readonly [string, string, string];
  revealedAnswer: string | null;
  examples: readonly [string, string, string] | null;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  compact?: boolean;
  stageTestID: string;
  cluePrefix: string;
  targetTestID: string;
  examplesTestID: string;
  feedbackTestID: string;
  t: BrioTheme;
}) {
  const stageBg = t.dark ? '#172043' : '#FFFBF0';
  const stageBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? 'rgba(196, 178, 255, 0.34)'
          : '#DFC7AB';
  const stageLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#C8AB8B';

  const railColor =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? '#3B4F8E'
          : '#CCA677';

  const trimBarColor = t.dark ? '#2A3B73' : '#C9A472';
  const trimCapColor = t.dark ? '#4B63A6' : '#9B7542';

  const medallionBg = t.dark ? '#202E61' : '#FFF6E3';
  const medallionBorder = t.dark ? 'rgba(202, 220, 255, 0.30)' : '#DBC09A';
  const medallionLip = t.dark ? '#0D1533' : '#C4A173';

  const targetBg =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralSoft
        : t.dark
          ? '#292259'
          : '#FFF0CC';
  const targetBorder =
    feedbackKind === 'correct'
      ? hexAlpha('#FFFFFF', 0.42)
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : t.dark
          ? t.amber
          : '#D99B2B';
  const targetLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#120D30'
          : '#B57B1B';
  const targetInk =
    feedbackKind === 'correct'
      ? t.mintOn
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralText
        : t.dark
          ? '#FFE49E'
          : '#7A4B00';

  return (
    <View
      testID={stageTestID}
      style={[
        styles.stageCard,
        compact ? styles.stageCardCompact : null,
        {
          backgroundColor: stageBg,
          borderColor: stageBorder,
          borderBottomColor: stageLip,
        },
      ]}>
      {/* Top Library Observatory bronze trim */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.trimRow, { pointerEvents: 'none' }]}>
        <View style={[styles.trimCap, { backgroundColor: trimCapColor }]} />
        <View style={[styles.trimBar, { backgroundColor: trimBarColor }]} />
        <View style={[styles.trimCap, { backgroundColor: trimCapColor }]} />
      </View>

      {/* 3 sculpted parchment clue medallions */}
      <View style={styles.cluesRow}>
        {clues.map((clue, idx) => (
          <View
            key={`${clue}-${idx}`}
            testID={testId(GAME_ID, cluePrefix, String(idx))}
            style={[
              styles.clueMedallion,
              compact ? styles.clueMedallionCompact : null,
              {
                backgroundColor: medallionBg,
                borderColor: medallionBorder,
                borderBottomColor: medallionLip,
              },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.clueText,
                compact ? styles.clueTextCompact : null,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {clue}
            </Text>
          </View>
        ))}
      </View>

      {/* Converging forge rails linking the 3 medallions to the target */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.forgeRailsWrap, { pointerEvents: 'none' }]}>
        <View style={styles.railStemsRow}>
          <View style={[styles.railStem, { backgroundColor: railColor }]} />
          <View style={[styles.railStem, { backgroundColor: railColor }]} />
          <View style={[styles.railStem, { backgroundColor: railColor }]} />
        </View>
        <View style={[styles.railBridgeBar, { backgroundColor: railColor }]} />
        <View style={styles.railHubRow}>
          <View style={[styles.railDownStem, { backgroundColor: railColor }]} />
        </View>
      </View>

      {/* Glowing `?` target medallion (reveals forged linking word on feedback) */}
      <View
        testID={targetTestID}
        style={[
          styles.targetMedallion,
          compact ? styles.targetMedallionCompact : null,
          {
            backgroundColor: targetBg,
            borderColor: targetBorder,
            borderBottomColor: targetLip,
          },
        ]}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[styles.targetIconBadge, { pointerEvents: 'none' }]}>
          <Hammer size={14} color={targetInk} strokeWidth={2.5} />
        </View>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.targetText,
            compact ? styles.targetTextCompact : null,
            { color: targetInk, fontFamily: BrioFonts.serif },
          ]}>
          {revealedAnswer ?? '?'}
        </Text>
      </View>

      {/* Feedback strip revealing the 3 forged compounds */}
      {feedbackKind !== null && examples !== null ? (
        <View
          testID={feedbackTestID}
          style={[
            styles.feedbackStrip,
            {
              backgroundColor: feedbackKind === 'correct' ? t.mintSoft : t.coralSoft,
              borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
            },
          ]}>
          <View style={styles.feedbackTopRow}>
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
          </View>
          <View testID={examplesTestID} style={styles.examplesRow}>
            {examples.map((compound) => (
              <View
                key={compound}
                style={[
                  styles.exampleChip,
                  {
                    backgroundColor: t.dark ? '#17234C' : '#FFFFFF',
                    borderColor: feedbackKind === 'correct' ? t.mint : t.coral,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.exampleChipText,
                    {
                      color: feedbackKind === 'correct' ? t.mintText : t.coralText,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  {compound}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Bottom Library Observatory bronze trim */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.trimRow, { pointerEvents: 'none' }]}>
        <View style={[styles.trimCap, { backgroundColor: trimCapColor }]} />
        <View style={[styles.trimBar, { backgroundColor: trimBarColor }]} />
        <View style={[styles.trimCap, { backgroundColor: trimCapColor }]} />
      </View>
    </View>
  );
}

/**
 * Sculpted 3D word choice tile inside the 2x2 grid
 * (`minHeight: Math.max(MIN_TOUCH_TARGET, 58)`).
 */
function ForgeChoiceTile({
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
 *   - Step 0: `TOOTH · PAINT · HAIR` -> `BRUSH`
 *   - Step 1: `SNOW · BASKET · BASE` -> `BALL`
 */
function WordForgeTutorial({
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
    const item = TUTORIAL_COMPOUNDS[step];
    if (step === 0) {
      const choices = ['PASTE', 'BRUSH', 'COAT', 'PIN'] as const;
      return {
        item,
        choices,
        correctIndex: 1,
      };
    }
    const choices = ['FLAKE', 'WEAVE', 'BALL', 'CAMP'] as const;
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
    const joined = demo.item.examples.join(' · ');
    if (step === 0) {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: joined,
          actionLabel: 'Next Forge',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Try the word that links TOOTH, PAINT, and HAIR — tap BRUSH.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: joined,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Try the word that links SNOW, BASKET, and BASE — tap BALL.',
    };
  }, [attempt, demo.item.examples, onComplete, step]);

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
      <ObservatoryForgeStage
        clues={demo.item.clues}
        revealedAnswer={attempt?.correct ? demo.item.answer : null}
        examples={attempt?.correct ? demo.item.examples : null}
        feedbackKind={attempt?.correct ? 'correct' : null}
        pointsEarned={140}
        compact
        stageTestID={testId(GAME_ID, 'tutorial-stage')}
        cluePrefix="tutorial-clue"
        targetTestID={testId(GAME_ID, 'tutorial-target')}
        examplesTestID={testId(GAME_ID, 'tutorial-examples')}
        feedbackTestID={testId(GAME_ID, 'tutorial-round-feedback')}
        t={t}
      />

      <View style={styles.choiceGrid} testID={testId(GAME_ID, 'tutorial-choices')}>
        <View style={styles.choiceRow}>
          {[0, 1].map((idx) => (
            <ForgeChoiceTile
              key={demo.choices[idx]}
              label={demo.choices[idx]}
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
        <View style={styles.choiceRow}>
          {[2, 3].map((idx) => (
            <ForgeChoiceTile
              key={demo.choices[idx]}
              label={demo.choices[idx]}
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
      </View>
    </TutorialFrame>
  );
}

export default function WordForgeScreen(props: WordForgeScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    wordForgeReducer,
    undefined,
    createInitialWordForgeState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof wordForgeReducer>[1]) => {
    const current = stateRef.current;
    const next = wordForgeReducer(current, action);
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

  const [stageScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: WordForgeRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      stageScale.setValue(1);
      return;
    }
    stageScale.setValue(0.96);
    const anim = Animated.spring(stageScale, {
      toValue: 1,
      stiffness: 420,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [reducedMotion, stageScale, state.phase, state.roundIndex]);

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
            markWordForgeItemsSeen([round.item.id]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Pause-safe feedback beat displaying all 3 forged compounds before advancing.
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
          roundLimitMs: state.config.roundLimitMs,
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
          maxStreak: state.stats.maxStreak,
          meanCorrectRtMs: finalSummary.meanCorrectRtMs,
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
        markWordForgeItemsSeen([round.item.id]);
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

  const liveMeanRt = state.stats.meanCorrectRtMs;
  const timerProgress =
    currentRound && currentRound.roundLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.roundLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.28;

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
        <WordForgeTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live telemetry strip: Streak flame, Adaptive level, Mean correct RT */}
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

          {/* Countdown bar */}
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

          {/* Library Observatory forge stage */}
          <Animated.View
            style={{
              transform: [{ scale: stageScale }, { translateX: shakeX }],
            }}>
            <ObservatoryForgeStage
              clues={currentRound.item.clues}
              revealedAnswer={state.lastFeedback?.correctAnswer ?? null}
              examples={state.lastFeedback?.examples ?? null}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              stageTestID={testId(GAME_ID, 'forge-stage')}
              cluePrefix="clue"
              targetTestID={testId(GAME_ID, 'target-medallion')}
              examplesTestID={testId(GAME_ID, 'compound-examples')}
              feedbackTestID={testId(GAME_ID, 'round-feedback')}
              t={t}
            />
          </Animated.View>

          {/* 2x2 sculpted word choice grid */}
          <View style={styles.choiceGrid} testID={testId(GAME_ID, 'choices')}>
            <View style={styles.choiceRow}>
              {[0, 1].map((idx) => (
                <ForgeChoiceTile
                  key={`${currentRound.item.id}-${currentRound.choices[idx]}`}
                  label={currentRound.choices[idx]}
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
            <View style={styles.choiceRow}>
              {[2, 3].map((idx) => (
                <ForgeChoiceTile
                  key={`${currentRound.item.id}-${currentRound.choices[idx]}`}
                  label={currentRound.choices[idx]}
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
            label="Mean correct RT"
            value={summary.meanCorrectRtMs !== null ? `${summary.meanCorrectRtMs} ms` : '—'}
            testID={testId(GAME_ID, 'result-mean-rt')}
          />
          <StatRow
            label="Max streak"
            value={String(state.stats.maxStreak)}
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
  stageCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 10,
  },
  stageCardCompact: {
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
  },
  trimRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  trimCap: {
    width: 10,
    height: 6,
    borderRadius: 3,
  },
  trimBar: {
    flex: 1,
    height: 3,
    borderRadius: 999,
    opacity: 0.72,
  },
  cluesRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  clueMedallion: {
    flex: 1,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: 6,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clueMedallionCompact: {
    minHeight: 48,
    paddingVertical: 8,
  },
  clueText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  clueTextCompact: {
    fontSize: 13,
  },
  forgeRailsWrap: {
    width: '100%',
    alignItems: 'center',
    marginVertical: -4,
  },
  railStemsRow: {
    width: '68%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  railStem: {
    width: 3,
    height: 12,
    borderRadius: 2,
  },
  railBridgeBar: {
    width: '68%',
    height: 3,
    borderRadius: 999,
  },
  railHubRow: {
    alignItems: 'center',
  },
  railDownStem: {
    width: 3,
    height: 12,
    borderRadius: 2,
  },
  targetMedallion: {
    minWidth: 148,
    minHeight: 54,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingHorizontal: 22,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  targetMedallionCompact: {
    minWidth: 132,
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  targetIconBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetText: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: 1.2,
    textAlign: 'center',
  },
  targetTextCompact: {
    fontSize: 22,
    lineHeight: 26,
  },
  feedbackStrip: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  feedbackTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  feedbackStatusText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  examplesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  exampleChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  exampleChipText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  choiceGrid: {
    width: '100%',
    gap: 10,
  },
  choiceRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  choicePressable: {
    flex: 1,
    minHeight: CHOICE_MIN_HEIGHT,
  },
  choiceFace: {
    width: '100%',
    minHeight: CHOICE_MIN_HEIGHT,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  choiceText: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  choiceIconWrap: {
    position: 'absolute',
    right: 12,
  },
});
