/**
 * Affix Shift (`language-prefix-sense`) — Library Observatory morphological affix screen.
 *
 * - Library Observatory affix assembly rail (`[ ? ] + POSSIBLE` for prefixes or
 *   `HOPE + [ ? ]` for suffixes) positioned above a concise target-meaning badge.
 * - Feedback illuminates the blank affix slot and reveals the assembled `formedWord`
 *   in emerald alongside the status pill.
 * - 2x2 grid of sculpted 3D affix keycaps with spring press physics and touch targets
 *   sized via `Math.max(MIN_TOUCH_TARGET, 58)`.
 * - 7-level 2-up/1-down adaptive staircase + Seen-Item LRU deck + 2-step `<TutorialFrame>`.
 */
import {
  ArrowRight,
  Check,
  Flame,
  Link2,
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
  TUTORIAL_AFFIX_ITEMS,
  affixKindBadgeLabel,
  affixShiftReducer,
  computeSessionSummary,
  createInitialAffixShiftState,
  markAffixShiftItemsSeen,
  type AffixKind,
  type AffixShiftRound,
  type RoundFeedbackKind,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const KEYCAP_MIN_HEIGHT = Math.max(MIN_TOUCH_TARGET, 58);
const TICK_MS = 50;
const CORRECT_FEEDBACK_MS = 850;
const MISS_FEEDBACK_MS = 1_350;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface AffixShiftScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type KeycapTone = 'idle' | 'correct' | 'wrong' | 'hint';

/**
 * Library Observatory affix assembly card:
 *   - Colorblind-safe `PREFIX` / `SUFFIX` badge
 *   - Assembly rail (`[ ? ] + POSSIBLE` or `HOPE + [ ? ]`)
 *   - Concise target meaning badge
 *   - Emerald assembled-word reveal strip on feedback
 */
function ObservatoryAssemblyCard({
  kind,
  baseWord,
  goal,
  revealedAffix,
  formedWord,
  feedbackKind,
  pointsEarned,
  compact = false,
  cardTestID,
  kindTestID,
  railTestID,
  slotTestID,
  baseWordTestID,
  goalTestID,
  feedbackTestID,
  formedWordTestID,
  t,
}: {
  kind: AffixKind;
  baseWord: string;
  goal: string;
  revealedAffix?: string;
  formedWord?: string;
  feedbackKind: RoundFeedbackKind | null;
  pointsEarned?: number;
  compact?: boolean;
  cardTestID: string;
  kindTestID: string;
  railTestID: string;
  slotTestID: string;
  baseWordTestID: string;
  goalTestID: string;
  feedbackTestID: string;
  formedWordTestID: string;
  t: BrioTheme;
}) {
  const isPrefix = kind === 'prefix';
  const kindBg = isPrefix ? t.domains.language.accent : t.violet;
  const kindInk = '#FFFFFF';
  const kindBorder = isPrefix
    ? hexAlpha('#FFFFFF', 0.35)
    : hexAlpha('#E8DFFF', 0.5);

  const cardBg = t.dark ? '#182246' : '#FFFBF0';
  const cardBorder =
    feedbackKind === 'correct'
      ? t.mint
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coral
        : isPrefix
          ? t.dark
            ? 'rgba(130, 214, 255, 0.34)'
            : '#C7DCE8'
          : t.dark
            ? 'rgba(196, 178, 255, 0.36)'
            : '#D8CEF2';

  const cardLip =
    feedbackKind === 'correct'
      ? t.mintLip
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? t.coralLip
        : t.dark
          ? '#0A1026'
          : '#CBB69A';

  const railColor = t.dark ? '#2A3B73' : '#C9A472';
  const railCapColor = t.dark ? '#4B63A6' : '#9B7542';

  const slotColors =
    feedbackKind === 'correct'
      ? { bg: t.mint, border: hexAlpha('#FFFFFF', 0.35), ink: t.mintOn }
      : feedbackKind === 'wrong' || feedbackKind === 'timeout'
        ? { bg: t.coral, border: hexAlpha('#FFFFFF', 0.35), ink: t.coralOn }
        : {
            bg: t.domains.language.soft,
            border: t.domains.language.softBorder,
            ink: t.domains.language.softText,
          };

  const slotChip = (
    <View
      testID={slotTestID}
      style={[
        styles.affixSlot,
        compact ? styles.affixSlotCompact : null,
        {
          backgroundColor: slotColors.bg,
          borderColor: slotColors.border,
        },
      ]}>
      <Text
        numberOfLines={1}
        style={[
          styles.affixSlotText,
          compact ? styles.affixSlotTextCompact : null,
          { color: slotColors.ink, fontFamily: BrioFonts.monoBold },
        ]}>
        {revealedAffix ?? '?'}
      </Text>
    </View>
  );

  const baseChip = (
    <View
      style={[
        styles.baseWordTile,
        compact ? styles.baseWordTileCompact : null,
        {
          backgroundColor: t.surfaceAlt,
          borderColor: t.border,
        },
      ]}>
      <Text
        testID={baseWordTestID}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.baseWordText,
          compact ? styles.baseWordTextCompact : null,
          { color: t.ink, fontFamily: BrioFonts.serif },
        ]}>
        {baseWord}
      </Text>
    </View>
  );

  return (
    <View
      testID={cardTestID}
      style={[
        styles.observatoryCard,
        compact ? styles.observatoryCardCompact : null,
        {
          backgroundColor: cardBg,
          borderColor: cardBorder,
          borderBottomColor: cardLip,
        },
      ]}>
      {/* Top Library Observatory rail */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.railBarRow, { pointerEvents: 'none' }]}>
        <View style={[styles.railCap, { backgroundColor: railCapColor }]} />
        <View style={[styles.railLine, { backgroundColor: railColor }]} />
        <View style={[styles.railCap, { backgroundColor: railCapColor }]} />
      </View>

      {/* Colorblind-safe PREFIX / SUFFIX badge */}
      <View
        testID={kindTestID}
        style={[
          styles.kindPill,
          {
            backgroundColor: kindBg,
            borderColor: kindBorder,
          },
        ]}>
        {isPrefix ? (
          <ArrowRight size={13} color={kindInk} strokeWidth={2.8} />
        ) : (
          <Link2 size={13} color={kindInk} strokeWidth={2.6} />
        )}
        <Text style={[styles.kindPillText, { color: kindInk, fontFamily: BrioFonts.display }]}>
          {affixKindBadgeLabel(kind)}
        </Text>
      </View>

      {/* Affix assembly rail: [ ? ] + POSSIBLE  OR  HOPE + [ ? ] */}
      <View testID={railTestID} style={styles.assemblyRail}>
        {isPrefix ? slotChip : baseChip}
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[styles.plusSign, { color: t.inkMuted, fontFamily: BrioFonts.monoBold }]}>
          +
        </Text>
        {isPrefix ? baseChip : slotChip}
      </View>

      {/* Concise target meaning badge */}
      <View
        testID={goalTestID}
        style={[
          styles.goalBadge,
          {
            backgroundColor: t.surface,
            borderColor: t.border,
          },
        ]}>
        <Text
          numberOfLines={2}
          style={[
            styles.goalText,
            compact ? styles.goalTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.semibold },
          ]}>
          {goal}
        </Text>
      </View>

      {/* Emerald assembled-word feedback reveal */}
      {feedbackKind !== null ? (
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

          {formedWord ? (
            <View
              style={[
                styles.formedWordPill,
                {
                  backgroundColor: t.mint,
                  borderColor: hexAlpha('#FFFFFF', 0.35),
                },
              ]}>
              <Text
                testID={formedWordTestID}
                numberOfLines={1}
                style={[
                  styles.formedWordText,
                  { color: t.mintOn, fontFamily: BrioFonts.display },
                ]}>
                {formedWord}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Bottom Library Observatory rail */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.railBarRow, { pointerEvents: 'none' }]}>
        <View style={[styles.railCap, { backgroundColor: railCapColor }]} />
        <View style={[styles.railLine, { backgroundColor: railColor }]} />
        <View style={[styles.railCap, { backgroundColor: railCapColor }]} />
      </View>
    </View>
  );
}

/**
 * Sculpted 3D affix keycap sized with `Math.max(MIN_TOUCH_TARGET, 58)`.
 */
function AffixKeycap({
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
  tone?: KeycapTone;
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
      style={styles.keycapPressable}>
      <Animated.View
        style={[
          styles.keycapFace,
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
            styles.keycapText,
            { color: palette.ink, fontFamily: BrioFonts.monoBold },
          ]}>
          {label}
        </Text>
        {tone === 'correct' || tone === 'hint' ? (
          <View style={[styles.keycapIconWrap, { pointerEvents: 'none' }]}>
            <Check size={16} color={palette.ink} strokeWidth={3} />
          </View>
        ) : tone === 'wrong' ? (
          <View style={[styles.keycapIconWrap, { pointerEvents: 'none' }]}>
            <X size={16} color={palette.ink} strokeWidth={3} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Interactive 2-step guided tutorial inside `<TutorialFrame>`:
 *   - Step 0: `[ ? ] + BUILD` ("build again") -> `re-` (`rebuild`)
 *   - Step 1: `[ ? ] + POSSIBLE` ("not possible") -> `im-` (`impossible`)
 */
function AffixShiftTutorial({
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
    const item = TUTORIAL_AFFIX_ITEMS[step];
    if (step === 0) {
      const choices = ['un-', 're-', 'dis-', 'mis-'] as const;
      return { item, choices, correctIndex: 1 };
    }
    const choices = ['in-', 'im-', 'un-', 'il-'] as const;
    return { item, choices, correctIndex: 1 };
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
          message: `${demo.item.answer} + ${demo.item.baseWord} = ${demo.item.formedWord}`,
          actionLabel: 'Next',
          onAction: () => {
            setStep(1);
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Tap re- to form rebuild.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: `${demo.item.answer} + ${demo.item.baseWord} = ${demo.item.formedWord}`,
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Tap im- before P to form impossible.',
    };
  }, [attempt, demo.item.answer, demo.item.baseWord, demo.item.formedWord, onComplete, step]);

  const toneFor = (idx: number): KeycapTone => {
    if (!attempt) return 'idle';
    if (attempt.correct) {
      return idx === attempt.index ? 'correct' : 'idle';
    }
    if (idx === attempt.index) return 'wrong';
    return 'idle';
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <ObservatoryAssemblyCard
        kind={demo.item.kind}
        baseWord={demo.item.baseWord}
        goal={demo.item.goal}
        revealedAffix={attempt?.correct ? demo.item.answer : undefined}
        formedWord={attempt?.correct ? demo.item.formedWord : undefined}
        feedbackKind={attempt ? (attempt.correct ? 'correct' : 'wrong') : null}
        pointsEarned={120}
        compact
        cardTestID={testId(GAME_ID, 'tutorial-card')}
        kindTestID={testId(GAME_ID, 'tutorial-kind-pill')}
        railTestID={testId(GAME_ID, 'tutorial-rail')}
        slotTestID={testId(GAME_ID, 'tutorial-slot')}
        baseWordTestID={testId(GAME_ID, 'tutorial-base-word')}
        goalTestID={testId(GAME_ID, 'tutorial-goal')}
        feedbackTestID={testId(GAME_ID, 'tutorial-round-feedback')}
        formedWordTestID={testId(GAME_ID, 'tutorial-formed-word')}
        t={t}
      />

      <View style={styles.keycapGrid} testID={testId(GAME_ID, 'tutorial-choices')}>
        <View style={styles.keycapRow}>
          {[0, 1].map((idx) => (
            <AffixKeycap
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
        <View style={styles.keycapRow}>
          {[2, 3].map((idx) => (
            <AffixKeycap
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

export default function AffixShiftScreen(props: AffixShiftScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    affixShiftReducer,
    undefined,
    createInitialAffixShiftState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof affixShiftReducer>[1]) => {
    const current = stateRef.current;
    const next = affixShiftReducer(current, action);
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

  const currentRound: AffixShiftRound | null = state.rounds[state.roundIndex] ?? null;
  const inSession = state.phase === 'playing' || state.phase === 'feedback';

  useEffect(() => {
    if (state.phase !== 'playing' || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.95);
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
            markAffixShiftItemsSeen([round.item.id]);
          }
          liveAudioHaptics.feedback('wrong');
        }
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe feedback beat showing the assembled emerald formedWord.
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
          prefixCorrect: state.stats.prefixCorrect,
          prefixTotal: state.stats.prefixTotal,
          prefixAccuracy: finalSummary.prefixAccuracy,
          suffixCorrect: state.stats.suffixCorrect,
          suffixTotal: state.stats.suffixTotal,
          suffixAccuracy: finalSummary.suffixAccuracy,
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
        markAffixShiftItemsSeen([round.item.id]);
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

  const timerProgress =
    currentRound && currentRound.roundLimitMs > 0
      ? Math.max(0, Math.min(1, state.roundRemainingMs / currentRound.roundLimitMs))
      : 0;
  const timerUrgent = timerProgress <= 0.3;

  const choiceToneFor = (idx: number): KeycapTone => {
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
        <AffixShiftTutorial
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
                {state.stats.meanCorrectRtMs !== null ? `${state.stats.meanCorrectRtMs} ms` : '— ms'}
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
                  backgroundColor: timerUrgent
                    ? t.coral
                    : currentRound.item.kind === 'suffix'
                      ? t.violet
                      : t.domains.language.accent,
                },
              ]}
            />
          </View>

          {/* Library Observatory affix assembly card */}
          <Animated.View
            style={{
              transform: [{ scale: cardScale }, { translateX: shakeX }],
            }}>
            <ObservatoryAssemblyCard
              kind={currentRound.item.kind}
              baseWord={currentRound.item.baseWord}
              goal={currentRound.item.goal}
              revealedAffix={state.lastFeedback?.correctAnswer}
              formedWord={state.lastFeedback?.formedWord}
              feedbackKind={state.lastFeedback?.kind ?? null}
              pointsEarned={state.lastFeedback?.pointsEarned}
              cardTestID={testId(GAME_ID, 'assembly-card')}
              kindTestID={testId(GAME_ID, 'kind-pill')}
              railTestID={testId(GAME_ID, 'assembly-rail')}
              slotTestID={testId(GAME_ID, 'affix-slot')}
              baseWordTestID={testId(GAME_ID, 'base-word')}
              goalTestID={testId(GAME_ID, 'goal-badge')}
              feedbackTestID={testId(GAME_ID, 'round-feedback')}
              formedWordTestID={testId(GAME_ID, 'formed-word')}
              t={t}
            />
          </Animated.View>

          {/* 2x2 sculpted affix keycaps */}
          <View style={styles.keycapGrid} testID={testId(GAME_ID, 'choices')}>
            <View style={styles.keycapRow}>
              {[0, 1].map((idx) => (
                <AffixKeycap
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
            <View style={styles.keycapRow}>
              {[2, 3].map((idx) => (
                <AffixKeycap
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
          {summary.prefixAccuracy !== null ? (
            <StatRow
              label="Prefixes"
              value={`${Math.round(summary.prefixAccuracy * 100)}% (${state.stats.prefixCorrect}/${state.stats.prefixTotal})`}
              testID={testId(GAME_ID, 'result-prefix-accuracy')}
            />
          ) : null}
          {summary.suffixAccuracy !== null ? (
            <StatRow
              label="Suffixes"
              value={`${Math.round(summary.suffixAccuracy * 100)}% (${state.stats.suffixCorrect}/${state.stats.suffixTotal})`}
              testID={testId(GAME_ID, 'result-suffix-accuracy')}
            />
          ) : null}
          <StatRow
            label="Max streak"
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
  observatoryCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 12,
  },
  observatoryCardCompact: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  railBarRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  railCap: {
    width: 10,
    height: 6,
    borderRadius: 3,
  },
  railLine: {
    flex: 1,
    height: 3,
    borderRadius: 999,
    opacity: 0.72,
  },
  kindPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  kindPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  assemblyRail: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  affixSlot: {
    minWidth: 74,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  affixSlotCompact: {
    minWidth: 64,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  affixSlotText: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  affixSlotTextCompact: {
    fontSize: 19,
    lineHeight: 23,
  },
  plusSign: {
    fontSize: 22,
    fontWeight: '800',
  },
  baseWordTile: {
    flexShrink: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  baseWordTileCompact: {
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  baseWordText: {
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: 0.8,
  },
  baseWordTextCompact: {
    fontSize: 23,
    lineHeight: 28,
  },
  goalBadge: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
    alignItems: 'center',
  },
  goalText: {
    fontSize: 16,
    lineHeight: 21,
    textAlign: 'center',
  },
  goalTextCompact: {
    fontSize: 14.5,
    lineHeight: 19,
  },
  feedbackStrip: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  feedbackStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  feedbackStatusText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  formedWordPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  formedWordText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  keycapGrid: {
    width: '100%',
    gap: 10,
  },
  keycapRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  keycapPressable: {
    flex: 1,
    minHeight: KEYCAP_MIN_HEIGHT,
  },
  keycapFace: {
    width: '100%',
    minHeight: KEYCAP_MIN_HEIGHT,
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
  keycapText: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  keycapIconWrap: {
    position: 'absolute',
    right: 12,
  },
});
