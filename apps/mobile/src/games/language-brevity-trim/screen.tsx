/**
 * BrevityTrimScreen — Brevity Trim (Language / Attention).
 *
 * Tap out redundant filler words on a warm Pagoda manuscript plaque to sharpen
 * each sentence into crisp, clear prose before the round timer expires.
 */
import {
  ArrowRight,
  Check,
  Flame,
  PenLine,
  Scissors,
  Sparkles,
  Timer,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { TactileButton } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameSession,
  useGameTimeout,
  type GameHostView,
  type GameResultsPersistState,
} from '@/components/game-host';
import {
  challengeRatingForDifficulty,
  persistStudioGameSession,
} from '@/components/game-host/studio-persist';
import {
  Countdown,
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { useWindowDeadline } from '@/components/game-ui/countdown';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
  type Clock,
  type DifficultyLevel,
  type TutorialStore,
} from '@/sdk';

import {
  BREVITY_ADAPTIVE_START_STEP,
  BREVITY_ADAPTIVE_STEPS,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_SENTENCE,
  buildSessionDeck,
  computeAccuracyPercent,
  computeBrevityAdaptiveChallengeRating,
  computeClearSpeedBonus,
  computeNormalizedScore,
  computeTrimPoints,
  createAdaptiveSentencePools,
  createEmptyStats,
  drawNextAdaptiveSentence,
  getBrevityAdaptiveStep,
  getRemainingMissedIndices,
  getTargetCutCount,
  isTrimSetComplete,
  isValidNextTrim,
  markBrevitySentencesSeen,
  paramsForDifficulty,
  stepBrevityAdaptiveStaircase,
  type AdaptiveSentenceCursors,
  type AdaptiveSentencePools,
  type BrevitySentence,
  type BrevitySessionStats,
  type RoundResultSummary,
  type SentenceToken,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const AUTO_ADVANCE_MS = 2_500;
const WRONG_FLASH_MS = 460;

type Phase = 'intro' | 'playing' | 'roundFeedback' | 'results';
type RoundStatus = 'playing' | 'cleared' | 'timeout';
type TileVisualState = 'idle' | 'trimmed' | 'wrong' | 'missed';

export interface BrevityTrimScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  initialDifficulty?: DifficultyLevel;
  skipIntro?: boolean;
}

interface WordTileProps {
  token: SentenceToken;
  visual: TileVisualState;
  shakeKey: number;
  disabled: boolean;
  testIdScope: string;
  onPress: (index: number) => void;
}

/**
 * Tactile sculpted clickable word tile with physical 3D bottom lip,
 * emerald strike-out cut animation, and coral horizontal shake on wrong taps.
 */
function WordTile({
  token,
  visual,
  shakeKey,
  disabled,
  testIdScope,
  onPress,
}: WordTileProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [pressY] = useState(() => new Animated.Value(0));
  const [shakeX] = useState(() => new Animated.Value(0));
  const [cutScale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (visual === 'trimmed') {
      if (reducedMotion) {
        cutScale.setValue(0.96);
        return;
      }
      Animated.sequence([
        Animated.timing(cutScale, {
          toValue: 1.07,
          duration: 90,
          easing: Easing.out(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(cutScale, {
          toValue: 0.95,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();
    } else {
      cutScale.setValue(1);
    }
  }, [cutScale, reducedMotion, visual]);

  useEffect(() => {
    if (shakeKey <= 0 || reducedMotion) return;
    shakeX.setValue(0);
    Animated.sequence([
      Animated.timing(shakeX, { toValue: -7, duration: 48, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX, { toValue: 7, duration: 54, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX, { toValue: -5, duration: 48, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX, { toValue: 4, duration: 44, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(shakeX, { toValue: 0, duration: 44, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start();
  }, [reducedMotion, shakeKey, shakeX]);

  const palette = useMemo(() => {
    switch (visual) {
      case 'trimmed':
        return {
          bg: t.mintSoft,
          border: t.mint,
          lip: hexAlpha(t.mintLip, t.dark ? 0.72 : 0.45),
          ink: t.mintText,
        };
      case 'wrong':
        return {
          bg: t.coralSoft,
          border: t.coral,
          lip: hexAlpha(t.coralLip, t.dark ? 0.8 : 0.55),
          ink: t.coralText,
        };
      case 'missed':
        return {
          bg: t.amberSoft,
          border: t.amber,
          lip: hexAlpha(t.amberLip, t.dark ? 0.78 : 0.52),
          ink: t.amberText,
        };
      case 'idle':
      default:
        return {
          bg: t.dark ? 'rgba(22, 36, 66, 0.92)' : '#FFFDF8',
          border: t.dark ? 'rgba(142, 240, 203, 0.24)' : '#DFCBB0',
          lip: t.dark ? 'rgba(6, 12, 28, 0.92)' : '#CBB28D',
          ink: t.ink,
        };
    }
  }, [t, visual]);

  const isLocked = disabled || visual === 'trimmed';

  return (
    <Pressable
      testID={testId(GAME_ID, testIdScope, String(token.index))}
      style={styles.wordTilePressable}
      accessibilityRole="button"
      accessibilityLabel={
        visual === 'trimmed'
          ? `${token.text}, trimmed`
          : visual === 'missed'
            ? `${token.text}, filler word`
            : `Trim word ${token.text}`
      }
      accessibilityState={{ disabled: isLocked, selected: visual === 'trimmed' }}
      disabled={isLocked}
      onPress={() => onPress(token.index)}
      onPressIn={() => {
        if (isLocked || reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 2,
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
      }}>
      <Animated.View
        style={[
          styles.wordTile,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            opacity: visual === 'trimmed' ? 0.86 : 1,
            transform: [
              { translateX: shakeX },
              { translateY: pressY },
              { scale: cutScale },
            ],
          },
        ]}>
        <Text
          style={[
            styles.wordText,
            {
              color: palette.ink,
              fontFamily: BrioFonts.semibold,
              textDecorationLine: visual === 'trimmed' ? 'line-through' : 'none',
            },
          ]}>
          {token.text}
        </Text>
        {visual === 'trimmed' ? (
          <View
            style={[
              styles.trimmedDot,
              { backgroundColor: t.mint, pointerEvents: 'none' },
            ]}>
            <Check size={10} color="#FFFFFF" strokeWidth={3} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

interface BrevityTutorialProps {
  onComplete: () => void;
  onSkip?: () => void;
}

/** Interactive guided tutorial built on `<TutorialFrame>`. */
function BrevityTutorial({ onComplete, onSkip }: BrevityTutorialProps) {
  const t = useBrioTheme();
  const lang = t.domains.language;
  const [trimmed, setTrimmed] = useState(false);
  const [wrongIndex, setWrongIndex] = useState<number | null>(null);
  const [wrongShakeTick, setWrongShakeTick] = useState(0);
  const [wrongWord, setWrongWord] = useState<string | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const handleTapTutorialWord = useCallback(
    (index: number) => {
      if (trimmed) return;
      const token = TUTORIAL_SENTENCE.tokens[index];
      if (!token) return;
      if (token.isRedundant) {
        liveAudioHaptics.feedback('success');
        setWrongIndex(null);
        setWrongWord(null);
        setTrimmed(true);
      } else {
        liveAudioHaptics.feedback('wrong');
        setWrongIndex(index);
        setWrongWord(token.text.replace(/[.,!?;:]+$/, ''));
        setWrongShakeTick((tick) => tick + 1);
        if (flashTimerRef.current !== null) {
          clearTimeout(flashTimerRef.current);
        }
        flashTimerRef.current = setTimeout(() => {
          setWrongIndex(null);
        }, WRONG_FLASH_MS);
      }
    },
    [trimmed],
  );

  const feedback: TutorialFeedback | null = trimmed
    ? {
        status: 'correct',
        message: 'Crisp! ‘Return’ already means go back — you trimmed the redundant word.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      }
    : wrongWord !== null
      ? {
          status: 'wrong',
          message: `‘${wrongWord}’ carries essential meaning. Tap the word that repeats ‘return’.`,
        }
      : null;

  return (
    <TutorialFrame
      gameId={GAME_ID}
      feedback={feedback}
      onSkip={onSkip}
      skipLabel="Skip">
      <View style={styles.tutorialBody}>
        <View
          style={[
            styles.targetChip,
            {
              backgroundColor: trimmed ? t.mintSoft : lang.soft,
              borderColor: trimmed ? hexAlpha(t.mint, 0.45) : lang.softBorder,
              alignSelf: 'flex-start',
            },
          ]}>
          {trimmed ? (
            <Check size={14} color={t.mintText} strokeWidth={2.6} />
          ) : (
            <Scissors size={14} color={lang.softText} strokeWidth={2.3} />
          )}
          <Text
            style={[
              styles.targetChipText,
              {
                color: trimmed ? t.mintText : lang.softText,
                fontFamily: BrioFonts.display,
              },
            ]}>
            {trimmed ? 'Trimmed!' : 'Trim 1 word'}
          </Text>
        </View>

        <Text
          style={[
            styles.tutorialPrompt,
            { color: t.ink, fontFamily: BrioFonts.display },
          ]}>
          Tap the redundant word to cut it
        </Text>

        <View
          style={[
            styles.plaque,
            {
              backgroundColor: t.dark ? 'rgba(14, 30, 44, 0.86)' : '#FFFBF2',
              borderColor: t.dark ? 'rgba(84, 227, 174, 0.28)' : '#E2CFAF',
              borderBottomColor: t.dark ? 'rgba(6, 12, 24, 0.92)' : '#CDB48E',
            },
          ]}>
          <View
            style={[
              styles.plaqueTopBar,
              { backgroundColor: lang.accent, pointerEvents: 'none' },
            ]}
          />
          <View style={styles.wordField}>
            {TUTORIAL_SENTENCE.tokens.map((token) => {
              const visual: TileVisualState =
                trimmed && token.isRedundant
                  ? 'trimmed'
                  : wrongIndex === token.index
                    ? 'wrong'
                    : 'idle';
              return (
                <WordTile
                  key={token.index}
                  token={token}
                  visual={visual}
                  shakeKey={wrongIndex === token.index ? wrongShakeTick : 0}
                  disabled={trimmed}
                  testIdScope="tutorial-word"
                  onPress={handleTapTutorialWord}
                />
              );
            })}
          </View>
        </View>
      </View>
    </TutorialFrame>
  );
}

export default function BrevityTrimScreen(props: BrevityTrimScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    initialDifficulty,
    skipIntro = false,
  } = props;

  const t = useBrioTheme();
  const lang = t.domains.language;
  const goBack = useSafeBack('/games');
  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [difficulty, setDifficulty] = useState<DifficultyLevel>(initialDifficulty ?? 'normal');
  const [phase, setPhase] = useState<Phase>('intro');
  const [paused, setPaused] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => tutorial.shouldShowTutorial(GAME_ID));

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [seed, setSeed] = useState<string>('');
  const [deck, setDeck] = useState<readonly BrevitySentence[]>([]);
  const [roundIndex, setRoundIndex] = useState(0);

  const [trimmedIndices, setTrimmedIndices] = useState<readonly number[]>([]);
  const [roundMistakes, setRoundMistakes] = useState(0);
  const [roundStatus, setRoundStatus] = useState<RoundStatus>('playing');
  const [wrongFlashIndex, setWrongFlashIndex] = useState<number | null>(null);
  const [wrongShakeTick, setWrongShakeTick] = useState(0);
  const [lastPointsDelta, setLastPointsDelta] = useState(0);

  const [stats, setStats] = useState<BrevitySessionStats>(createEmptyStats);
  const [roundResults, setRoundResults] = useState<readonly RoundResultSummary[]>([]);
  const [adaptiveStep, setAdaptiveStep] = useState<number>(BREVITY_ADAPTIVE_START_STEP);
  const [adaptiveStepHistory, setAdaptiveStepHistory] = useState<readonly number[]>([]);

  const [forcedOutcome, setForcedOutcome] = useState<'win' | 'lose' | null>(null);
  const [persistState, setPersistState] = useState<GameResultsPersistState>('idle');
  const [rewardXp, setRewardXp] = useState(0);
  const [rewardCoins, setRewardCoins] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);

  const roundStartElapsedRef = useRef(0);
  const wrongFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseRef = useRef(phase);
  const pausedRef = useRef(paused);
  const autoStartedPropRef = useRef(false);
  const adaptiveStepRef = useRef(BREVITY_ADAPTIVE_START_STEP);
  const adaptiveCleanRunRef = useRef(0);
  const adaptivePoolsRef = useRef<AdaptiveSentencePools | null>(null);
  const adaptiveCursorsRef = useRef<AdaptiveSentenceCursors>({ 1: 0, 2: 0, 3: 0 });

  useEffect(() => {
    phaseRef.current = phase;
    pausedRef.current = paused;
  });

  useEffect(() => {
    return () => {
      if (wrongFlashTimerRef.current !== null) {
        clearTimeout(wrongFlashTimerRef.current);
      }
    };
  }, []);

  const params = useMemo(() => paramsForDifficulty(difficulty), [difficulty]);
  const activeRoundBudgetMs =
    difficulty === 'adaptive'
      ? getBrevityAdaptiveStep(adaptiveStep).roundBudgetMs
      : params.roundBudgetMs;
  const currentSentence = deck[roundIndex] ?? null;
  const totalRounds = params.rounds;
  const inSession = phase === 'playing' || phase === 'roundFeedback';
  const isLastRound = roundIndex + 1 >= totalRounds;

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () =>
      (phaseRef.current === 'playing' || phaseRef.current === 'roundFeedback') &&
      !pausedRef.current,
    onPause: () => setPaused(true),
  });

  const startNewSession = useCallback(
    (levelOverride?: DifficultyLevel) => {
      const activeDifficulty = levelOverride ?? difficulty;
      const resolvedSeed = resolveSessionSeed(sessionSeed);
      let nextDeck: readonly BrevitySentence[];
      let nextPools: AdaptiveSentencePools | null = null;
      const nextCursors: AdaptiveSentenceCursors = { 1: 0, 2: 0, 3: 0 };

      if (activeDifficulty === 'adaptive') {
        nextPools = createAdaptiveSentencePools(resolvedSeed);
        const startCfg = getBrevityAdaptiveStep(BREVITY_ADAPTIVE_START_STEP);
        nextDeck = [drawNextAdaptiveSentence(nextPools, nextCursors, startCfg.tier)];
      } else {
        nextDeck = buildSessionDeck(activeDifficulty, resolvedSeed);
      }

      const started = session.beginIfIdle((identity) => {
        markBrevitySentencesSeen(nextDeck.map((s) => s.id));
        if (wrongFlashTimerRef.current !== null) {
          clearTimeout(wrongFlashTimerRef.current);
          wrongFlashTimerRef.current = null;
        }
        roundStartElapsedRef.current = 0;
        adaptiveStepRef.current = BREVITY_ADAPTIVE_START_STEP;
        adaptiveCleanRunRef.current = 0;
        adaptivePoolsRef.current = nextPools;
        adaptiveCursorsRef.current = nextCursors;
        setSessionId(identity.sessionId);
        setStartedAtMs(identity.startedAtMs);
        setSeed(resolvedSeed);
        setDeck(nextDeck);
        setRoundIndex(0);
        setAdaptiveStep(BREVITY_ADAPTIVE_START_STEP);
        setAdaptiveStepHistory(
          activeDifficulty === 'adaptive' ? [BREVITY_ADAPTIVE_START_STEP] : [],
        );
        setTrimmedIndices([]);
        setRoundMistakes(0);
        setRoundStatus('playing');
        setWrongFlashIndex(null);
        setLastPointsDelta(0);
        setStats(createEmptyStats());
        setRoundResults([]);
        setForcedOutcome(null);
        setPersistState('idle');
        setRewardXp(0);
        setRewardCoins(0);
        setLastError(null);
        setPaused(false);
        setPhase('playing');
      });

      if (!started) {
        return;
      }
    },
    [difficulty, session, sessionSeed],
  );

  // Honor direct `skipIntro` prop when provided outside route query params.
  useEffect(() => {
    if (!skipIntro || autoStartedPropRef.current || phase !== 'intro' || tutorialOpen) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || autoStartedPropRef.current) return;
      autoStartedPropRef.current = true;
      startNewSession();
    });
    return () => {
      cancelled = true;
    };
  }, [phase, skipIntro, startNewSession, tutorialOpen]);

  const handleRoundTimeout = useCallback(() => {
    if (phaseRef.current !== 'playing' || pausedRef.current || !currentSentence) return;
    liveAudioHaptics.feedback('wrong');
    const elapsedMs = Math.max(0, session.elapsedMs() - roundStartElapsedRef.current);
    const summary: RoundResultSummary = {
      sentenceId: currentSentence.id,
      tier: currentSentence.tier,
      targetCount: currentSentence.redundantIndices.length,
      trimmedCount: trimmedIndices.length,
      mistakes: roundMistakes,
      cleared: false,
      timedOut: true,
      elapsedMs,
      remainingFraction: 0,
      pointsEarned: 0,
    };
    setRoundStatus('timeout');
    setLastPointsDelta(0);
    setRoundResults((prev) => [...prev, summary]);
    if (difficulty === 'adaptive') {
      const stepped = stepBrevityAdaptiveStaircase(
        adaptiveStepRef.current,
        adaptiveCleanRunRef.current,
        false,
      );
      adaptiveStepRef.current = stepped.nextStep;
      adaptiveCleanRunRef.current = stepped.nextCleanRun;
      setAdaptiveStep(stepped.nextStep);
    }
    setStats((prev) => ({
      ...prev,
      roundsPlayed: prev.roundsPlayed + 1,
      targetWordsTotal: prev.targetWordsTotal + currentSentence.redundantIndices.length,
      streak: 0,
      totalAnswerMs: prev.totalAnswerMs + elapsedMs,
    }));
    setPhase('roundFeedback');
  }, [currentSentence, difficulty, roundMistakes, session, trimmedIndices.length]);

  const roundResetKey = `${sessionId ?? 'idle'}:${roundIndex}`;
  const timerActive = phase === 'playing' && !paused && currentSentence !== null;

  useGameDeadlineTimeout(
    timerActive,
    handleRoundTimeout,
    activeRoundBudgetMs,
    clock,
    roundResetKey,
  );

  const countdownDeadlineMs = useWindowDeadline(
    timerActive,
    activeRoundBudgetMs,
    clock,
    roundResetKey,
  );

  const advanceRound = useCallback(() => {
    if (phaseRef.current !== 'roundFeedback' || pausedRef.current) return;
    if (roundIndex + 1 >= totalRounds) {
      setPersistState('started');
      setPhase('results');
      return;
    }
    if (wrongFlashTimerRef.current !== null) {
      clearTimeout(wrongFlashTimerRef.current);
      wrongFlashTimerRef.current = null;
    }
    if (difficulty === 'adaptive' && adaptivePoolsRef.current !== null) {
      const nextStep = adaptiveStepRef.current;
      const nextSentence = drawNextAdaptiveSentence(
        adaptivePoolsRef.current,
        adaptiveCursorsRef.current,
        getBrevityAdaptiveStep(nextStep).tier,
      );
      markBrevitySentencesSeen([nextSentence.id]);
      setDeck((prev) => [...prev, nextSentence]);
      setAdaptiveStepHistory((prev) => [...prev, nextStep]);
    }
    roundStartElapsedRef.current = session.elapsedMs();
    setRoundIndex((idx) => idx + 1);
    setTrimmedIndices([]);
    setRoundMistakes(0);
    setRoundStatus('playing');
    setWrongFlashIndex(null);
    setLastPointsDelta(0);
    setPhase('playing');
  }, [difficulty, roundIndex, session, totalRounds]);

  // Quick auto-advance after a cleared sentence; pauses cleanly when paused.
  useGameTimeout(
    phase === 'roundFeedback' && !paused && roundStatus === 'cleared',
    advanceRound,
    AUTO_ADVANCE_MS,
    `${sessionId ?? 'idle'}:${roundIndex}:auto`,
  );

  const handleTapWord = useCallback(
    (tokenIndex: number) => {
      if (phase !== 'playing' || paused || !currentSentence) return;
      if (trimmedIndices.includes(tokenIndex)) return;
      const token = currentSentence.tokens[tokenIndex];
      if (!token) return;

      if (isValidNextTrim(currentSentence, trimmedIndices, tokenIndex)) {
        const nextTrimmed = [...trimmedIndices, tokenIndex];
        const isNowCleared = isTrimSetComplete(currentSentence, nextTrimmed);
        const targetCount = getTargetCutCount(currentSentence, nextTrimmed);
        const basePoints = computeTrimPoints(stats.streak, roundMistakes);

        setTrimmedIndices(nextTrimmed);
        setWrongFlashIndex(null);

        if (isNowCleared) {
          liveAudioHaptics.feedback('success');
          const elapsedMs = Math.max(0, session.elapsedMs() - roundStartElapsedRef.current);
          const remainingFraction = Math.max(
            0,
            Math.min(1, (activeRoundBudgetMs - elapsedMs) / activeRoundBudgetMs),
          );
          const bonus = computeClearSpeedBonus(remainingFraction, roundMistakes);
          const earned = basePoints + bonus;
          const clean = roundMistakes === 0;

          if (difficulty === 'adaptive') {
            const stepped = stepBrevityAdaptiveStaircase(
              adaptiveStepRef.current,
              adaptiveCleanRunRef.current,
              clean,
            );
            adaptiveStepRef.current = stepped.nextStep;
            adaptiveCleanRunRef.current = stepped.nextCleanRun;
            setAdaptiveStep(stepped.nextStep);
          }

          const summary: RoundResultSummary = {
            sentenceId: currentSentence.id,
            tier: currentSentence.tier,
            targetCount,
            trimmedCount: nextTrimmed.length,
            mistakes: roundMistakes,
            cleared: true,
            timedOut: false,
            elapsedMs,
            remainingFraction,
            pointsEarned: earned,
          };

          setRoundStatus('cleared');
          setLastPointsDelta(earned);
          setRoundResults((prev) => [...prev, summary]);
          setStats((prev) => {
            const nextStreak = clean ? prev.streak + 1 : 0;
            return {
              ...prev,
              score: prev.score + earned,
              roundsPlayed: prev.roundsPlayed + 1,
              roundsCleared: prev.roundsCleared + 1,
              cleanRounds: prev.cleanRounds + (clean ? 1 : 0),
              wordsTrimmed: prev.wordsTrimmed + 1,
              targetWordsTotal: prev.targetWordsTotal + targetCount,
              streak: nextStreak,
              bestStreak: Math.max(prev.bestStreak, nextStreak),
              totalAnswerMs: prev.totalAnswerMs + elapsedMs,
            };
          });
          setPhase('roundFeedback');
        } else {
          liveAudioHaptics.feedback('correct');
          setStats((prev) => ({
            ...prev,
            score: prev.score + basePoints,
            wordsTrimmed: prev.wordsTrimmed + 1,
          }));
        }
      } else {
        liveAudioHaptics.feedback('wrong');
        setRoundMistakes((count) => count + 1);
        setWrongFlashIndex(tokenIndex);
        setWrongShakeTick((tick) => tick + 1);
        setStats((prev) => ({
          ...prev,
          mistakes: prev.mistakes + 1,
          streak: 0,
        }));
        if (wrongFlashTimerRef.current !== null) {
          clearTimeout(wrongFlashTimerRef.current);
        }
        wrongFlashTimerRef.current = setTimeout(() => {
          setWrongFlashIndex((current) => (current === tokenIndex ? null : current));
        }, WRONG_FLASH_MS);
      }
    },
    [
      activeRoundBudgetMs,
      currentSentence,
      difficulty,
      paused,
      phase,
      roundMistakes,
      session,
      stats.streak,
      trimmedIndices,
    ],
  );

  const normalizedResult = useMemo(() => {
    if (phase !== 'results') return undefined;
    return forcedOutcome === 'win'
      ? 1
      : forcedOutcome === 'lose'
        ? 0.15
        : computeNormalizedScore(stats, roundResults, totalRounds);
  }, [forcedOutcome, phase, roundResults, stats, totalRounds]);

  // ---- Finalize and persist session atomically once upon entering results.
  useEffect(() => {
    if (
      phase !== 'results' ||
      sessionId === null ||
      startedAtMs === null ||
      !session.claimFinalize()
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs: safeStart, completedAtMs } = session.completionWallClock(startedAtMs);

    const computedNormalized =
      forcedOutcome === 'win'
        ? 1
        : forcedOutcome === 'lose'
          ? 0.15
          : computeNormalizedScore(stats, roundResults, totalRounds);

    const currentSid = sessionId;
    const settledAdaptiveCfg = getBrevityAdaptiveStep(adaptiveStep);
    const resolvedChallengeRating =
      difficulty === 'adaptive'
        ? computeBrevityAdaptiveChallengeRating(adaptiveStep, adaptiveStepHistory)
        : challengeRatingForDifficulty(difficulty);
    void persistStudioGameSession({
      sessionId: currentSid,
      gameId: GAME_ID,
      gameVersion: GAME_VERSION,
      generatorVersion: GENERATOR_VERSION,
      scoringVersion: SCORING_VERSION,
      difficulty,
      challengeRating: resolvedChallengeRating,
      difficultyParams:
        difficulty === 'adaptive'
          ? {
              rounds: totalRounds,
              roundBudgetMs: settledAdaptiveCfg.roundBudgetMs,
              settledTier: settledAdaptiveCfg.tier,
              adaptiveStep: settledAdaptiveCfg.step,
              contentVersion: CONTENT_VERSION,
            }
          : {
              rounds: totalRounds,
              roundBudgetMs: params.roundBudgetMs,
              contentVersion: CONTENT_VERSION,
            },
      seed,
      normalizedResult: computedNormalized,
      rawMetrics: {
        score: stats.score,
        roundsPlayed: stats.roundsPlayed,
        roundsCleared: stats.roundsCleared,
        cleanRounds: stats.cleanRounds,
        wordsTrimmed: stats.wordsTrimmed,
        targetWordsTotal: stats.targetWordsTotal,
        mistakes: stats.mistakes,
        bestStreak: stats.bestStreak,
        accuracyPercent: computeAccuracyPercent(stats),
        avgAnswerMs:
          stats.roundsPlayed > 0 ? Math.round(stats.totalAnswerMs / stats.roundsPlayed) : 0,
        forced: forcedOutcome !== null,
      },
      startedAtMs: safeStart,
      completedAtMs,
      activeDurationMs,
      pausedDurationMs,
    }, props.persistSession).then((outcome) => {
      if (!session.isCurrentSession(currentSid)) return;
      setRewardXp(outcome.xp);
      setRewardCoins(outcome.coins);
      if (outcome.ok) {
        setPersistState('succeeded');
        setLastError(null);
      } else {
        setPersistState('failed');
        setLastError(outcome.error ?? 'Unknown error');
      }
    });
  }, [props.persistSession, 
    adaptiveStep,
    adaptiveStepHistory,
    difficulty,
    forcedOutcome,
    params.roundBudgetMs,
    phase,
    roundResults,
    seed,
    session,
    sessionId,
    startedAtMs,
    stats,
    totalRounds,
  ]);

  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      setPaused(false);
    }
  }, [session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [goBack, session]);

  const handleOpenTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    setTutorialOpen(true);
  }, [tutorial]);

  const handleCompleteTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    setTutorialOpen(false);
  }, [tutorial]);

  const handleSkipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID);
    setTutorialOpen(false);
  }, [tutorial]);

  const handleForceOutcome = useCallback(
    (outcome: 'win' | 'lose') => {
      assertDevOnly();
      if (difficulty === 'adaptive') {
        const forcedStep = outcome === 'win' ? BREVITY_ADAPTIVE_STEPS.length - 1 : 0;
        adaptiveStepRef.current = forcedStep;
        setAdaptiveStep(forcedStep);
        setAdaptiveStepHistory([forcedStep]);
      }
      if (phase === 'intro') {
        const resolvedSeed = resolveSessionSeed(sessionSeed);
        session.beginIfIdle((identity) => {
          setSessionId(identity.sessionId);
          setStartedAtMs(identity.startedAtMs);
          setSeed(resolvedSeed);
          setForcedOutcome(outcome);
          setStats((prev) => ({
            ...prev,
            score: outcome === 'win' ? 1400 : 120,
            roundsPlayed: totalRounds,
            roundsCleared: outcome === 'win' ? totalRounds : 1,
            cleanRounds: outcome === 'win' ? totalRounds : 0,
            wordsTrimmed: outcome === 'win' ? totalRounds : 1,
            targetWordsTotal: totalRounds,
            mistakes: outcome === 'win' ? 0 : 6,
            bestStreak: outcome === 'win' ? totalRounds : 1,
          }));
          setPaused(false);
          setPersistState('started');
          setPhase('results');
        });
        return;
      }
      setForcedOutcome(outcome);
      setPaused(false);
      setPersistState('started');
      setPhase('results');
    },
    [difficulty, phase, session, sessionSeed, totalRounds],
  );

  const totalCuts = currentSentence
    ? getTargetCutCount(currentSentence, trimmedIndices)
    : 1;
  const remainingCuts = currentSentence
    ? Math.max(0, totalCuts - trimmedIndices.length)
    : 0;
  const missedIndexSet = useMemo(
    () =>
      roundStatus === 'timeout' && currentSentence
        ? new Set(getRemainingMissedIndices(currentSentence, trimmedIndices))
        : new Set<number>(),
    [currentSentence, roundStatus, trimmedIndices],
  );

  const chipLabel =
    roundStatus === 'cleared'
      ? 'Trimmed!'
      : roundStatus === 'timeout'
        ? 'Time’s up'
        : remainingCuts === 1
          ? 'Trim 1 word'
          : `Trim ${remainingCuts} words`;

  const hostView: GameHostView =
    phase === 'intro' ? 'intro' : phase === 'results' ? 'results' : 'session';

  const accuracyPct = computeAccuracyPercent(stats);
  const avgSecondsLabel =
    stats.roundsPlayed > 0
      ? `${(stats.totalAnswerMs / stats.roundsPlayed / 1000).toFixed(1)}s`
      : '—';

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={sessionId}
      description={gameJson.description}
      view={hostView}
      paused={paused}
      difficulty={difficulty}
      onSelectDifficulty={setDifficulty}
      onStart={() => startNewSession()}
      onHelp={handleOpenTutorial}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      interceptBack={inSession}
      header={`Sentence ${Math.min(roundIndex + 1, totalRounds)}/${totalRounds}`}
      score={String(stats.score)}
      roundProgress={{ value: Math.min(roundIndex + 1, totalRounds), total: totalRounds }}
      qaPanel={
        isDevBuild() ? (
          <QaPanelShell
            gameId={GAME_ID}
            onForceWin={() => handleForceOutcome('win')}
            onForceLose={() => handleForceOutcome('lose')}
          />
        ) : undefined
      }
      tutorialOpen={tutorialOpen}
      tutorial={
        <BrevityTutorial
          onComplete={handleCompleteTutorial}
          onSkip={isDevBuild() ? handleSkipTutorial : undefined}
        />
      }>
      {inSession && currentSentence !== null ? (
        <View style={styles.sessionBody}>
          {/* Top strip: target cuts chip + live streak / timer bar */}
          <View style={styles.hudRow}>
            <View
              testID={testId(GAME_ID, 'trim-target')}
              style={[
                styles.targetChip,
                {
                  backgroundColor:
                    roundStatus === 'cleared'
                      ? t.mintSoft
                      : roundStatus === 'timeout'
                        ? t.amberSoft
                        : lang.soft,
                  borderColor:
                    roundStatus === 'cleared'
                      ? hexAlpha(t.mint, 0.48)
                      : roundStatus === 'timeout'
                        ? hexAlpha(t.amber, 0.5)
                        : lang.softBorder,
                },
              ]}>
              {roundStatus === 'cleared' ? (
                <Check size={14} color={t.mintText} strokeWidth={2.8} />
              ) : roundStatus === 'timeout' ? (
                <Timer size={14} color={t.amberText} strokeWidth={2.4} />
              ) : (
                <Scissors size={14} color={lang.softText} strokeWidth={2.3} />
              )}
              <Text
                style={[
                  styles.targetChipText,
                  {
                    color:
                      roundStatus === 'cleared'
                        ? t.mintText
                        : roundStatus === 'timeout'
                          ? t.amberText
                          : lang.softText,
                    fontFamily: BrioFonts.display,
                  },
                ]}>
                {chipLabel}
              </Text>
              {roundStatus === 'playing' ? (
                <View style={styles.cutPips} accessibilityElementsHidden>
                  {Array.from({ length: totalCuts }, (_, pipIdx) => {
                    const isCut = pipIdx < trimmedIndices.length;
                    return (
                      <View
                        key={pipIdx}
                        style={[
                          styles.cutPip,
                          {
                            backgroundColor: isCut
                              ? t.mint
                              : hexAlpha(lang.accent, t.dark ? 0.35 : 0.25),
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              ) : null}
            </View>

            {stats.streak >= 2 ? (
              <View
                testID={testId(GAME_ID, 'streak')}
                style={[
                  styles.streakChip,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.42),
                  },
                ]}>
                <Flame size={14} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.streakText,
                    { color: t.amberText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {stats.streak}
                </Text>
              </View>
            ) : null}
          </View>

          {countdownDeadlineMs !== null ? (
            <Countdown
              key={`${roundResetKey}:${countdownDeadlineMs}`}
              deadlineMs={countdownDeadlineMs}
              windowMs={activeRoundBudgetMs}
              clock={clock}
              label="Time left"
              testID={testId(GAME_ID, 'countdown')}
            />
          ) : (
            <View
              style={[
                styles.frozenBar,
                {
                  backgroundColor:
                    roundStatus === 'cleared'
                      ? hexAlpha(t.mint, 0.35)
                      : hexAlpha(t.amber, 0.35),
                },
              ]}
            />
          )}

          {/* Warm Pagoda Manuscript Plaque */}
          <View
            testID={testId(GAME_ID, 'manuscript')}
            style={[
              styles.plaque,
              {
                backgroundColor: t.dark ? 'rgba(14, 30, 44, 0.86)' : '#FFFBF2',
                borderColor:
                  roundStatus === 'cleared'
                    ? hexAlpha(t.mint, t.dark ? 0.56 : 0.45)
                    : roundStatus === 'timeout'
                      ? hexAlpha(t.amber, t.dark ? 0.56 : 0.45)
                      : t.dark
                        ? 'rgba(84, 227, 174, 0.28)'
                        : '#E2CFAF',
                borderBottomColor:
                  roundStatus === 'cleared'
                    ? hexAlpha(t.mintLip, t.dark ? 0.7 : 0.45)
                    : t.dark
                      ? 'rgba(6, 12, 24, 0.92)'
                      : '#CDB48E',
                boxShadow: t.dark
                  ? '0 10px 26px rgba(4, 9, 22, 0.42)'
                  : '0 8px 22px rgba(102, 74, 38, 0.10)',
              },
            ]}>
            <View
              style={[
                styles.plaqueTopBar,
                {
                  backgroundColor:
                    roundStatus === 'cleared'
                      ? t.mint
                      : roundStatus === 'timeout'
                        ? t.amber
                        : lang.accent,
                  pointerEvents: 'none',
                },
              ]}
            />
            <View style={[styles.plaqueCornerRow, { pointerEvents: 'none' }]}>
              <PenLine
                size={13}
                color={hexAlpha(lang.accent, t.dark ? 0.65 : 0.52)}
                strokeWidth={2}
              />
            </View>
            <View style={styles.wordField}>
              {currentSentence.tokens.map((token) => {
                const isTrimmed = trimmedIndices.includes(token.index);
                const visual: TileVisualState = isTrimmed
                  ? 'trimmed'
                  : roundStatus === 'timeout' && missedIndexSet.has(token.index)
                    ? 'missed'
                    : wrongFlashIndex === token.index
                      ? 'wrong'
                      : 'idle';
                return (
                  <WordTile
                    key={token.index}
                    token={token}
                    visual={visual}
                    shakeKey={wrongFlashIndex === token.index ? wrongShakeTick : 0}
                    disabled={phase !== 'playing'}
                    testIdScope="word"
                    onPress={handleTapWord}
                  />
                );
              })}
            </View>
          </View>

          {/* Editorial Note & Next action after round clear or timeout */}
          {phase === 'roundFeedback' ? (
            <View style={styles.feedbackSection} testID={testId(GAME_ID, 'editorial-note')}>
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.editorialCard,
                  {
                    backgroundColor: roundStatus === 'cleared' ? t.mintSoft : t.amberSoft,
                    borderColor:
                      roundStatus === 'cleared'
                        ? hexAlpha(t.mint, t.dark ? 0.46 : 0.34)
                        : hexAlpha(t.amber, t.dark ? 0.46 : 0.34),
                  },
                ]}>
                <View style={styles.editorialHeader}>
                  <View style={styles.editorialBadgeRow}>
                    <Sparkles
                      size={14}
                      color={roundStatus === 'cleared' ? t.mintText : t.amberText}
                      strokeWidth={2.4}
                    />
                    <Text
                      style={[
                        styles.editorialKicker,
                        {
                          color: roundStatus === 'cleared' ? t.mintText : t.amberText,
                          fontFamily: BrioFonts.display,
                        },
                      ]}>
                      Editorial Note
                    </Text>
                  </View>
                  {lastPointsDelta > 0 ? (
                    <Text
                      style={[
                        styles.pointsTag,
                        { color: t.mintText, fontFamily: BrioFonts.monoBold },
                      ]}>
                      +{lastPointsDelta}
                    </Text>
                  ) : null}
                </View>
                <Text
                  testID={testId(GAME_ID, 'editorial-note-text')}
                  style={[
                    styles.editorialCopy,
                    { color: t.ink, fontFamily: BrioFonts.sans },
                  ]}>
                  {currentSentence.editorialNote}
                </Text>
              </View>

              <TactileButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See Results' : 'Next'}
                tone={roundStatus === 'cleared' ? 'mint' : 'primary'}
                style={styles.nextRoundButton}
                rightIcon={<ArrowRight size={17} color="#FFFFFF" strokeWidth={2.5} />}
                onPress={advanceRound}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={normalizedResult}
          forced={forcedOutcome !== null}
          persistState={persistState}
          lastError={lastError}
          reward={{ xp: rewardXp, coins: rewardCoins }}
          onRestart={() => startNewSession()}
          onQuit={handleQuit}>
          <View style={styles.resultsScore}>
            <ThemedText type="caption" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={stats.score}
              type="numeralLg"
              testID={testId(GAME_ID, 'score', 'animated')}
            />
          </View>
          <StatRow
            label="Accuracy"
            value={`${accuracyPct}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Sentences sharpened"
            value={`${stats.roundsCleared}/${totalRounds}`}
            testID={testId(GAME_ID, 'rounds-cleared')}
          />
          <StatRow
            label="Filler words trimmed"
            value={String(stats.wordsTrimmed)}
            testID={testId(GAME_ID, 'words-trimmed')}
          />
          <StatRow
            label="Best streak"
            value={String(stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Avg pace"
            value={avgSecondsLabel}
            testID={testId(GAME_ID, 'avg-time')}
          />
          <StatRow
            label="XP"
            value={String(rewardXp)}
            testID={testId(GAME_ID, 'xp')}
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
  hudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  targetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  targetChipText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  cutPips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 2,
  },
  cutPip: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  streakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakText: {
    fontSize: 13,
    fontWeight: '700',
  },
  frozenBar: {
    height: 8,
    borderRadius: 4,
  },
  plaque: {
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 20,
    position: 'relative',
  },
  plaqueTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
  plaqueCornerRow: {
    position: 'absolute',
    top: 10,
    right: 12,
  },
  wordField: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 6,
    alignItems: 'center',
  },
  wordTilePressable: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  wordTile: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 13,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  nextRoundButton: {
    minHeight: MIN_TOUCH_TARGET,
  },
  wordText: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: -0.15,
  },
  trimmedDot: {
    width: 16,
    height: 16,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackSection: {
    gap: 12,
  },
  editorialCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingVertical: 12,
    gap: 5,
  },
  editorialHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  editorialBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  editorialKicker: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.35,
    textTransform: 'uppercase',
  },
  pointsTag: {
    fontSize: 13,
    fontWeight: '700',
  },
  editorialCopy: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '400',
  },
  tutorialBody: {
    gap: Spacing.twoHalf,
  },
  tutorialPrompt: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  resultsScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
