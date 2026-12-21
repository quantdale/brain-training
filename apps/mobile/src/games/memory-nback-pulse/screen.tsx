/**
 * EchoPulseScreen — Blossom Lanterns N-Back Working Memory game.
 *
 * Players watch rose-crimson lanterns illuminate one by one on a sculpted 3×3
 * stone garden grid and judge whether each pulse matches the lantern from N
 * steps earlier. Built on `<GameHost>`, `useGameSession`, `<GameResults>`,
 * `<TutorialFrame>`, and `persistStudioGameSession`.
 */
import { Check, Flame, Sparkles, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { TactileButton } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET, usePrefersReducedMotion } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
  type GameResultsPersistState,
} from '@/components/game-host';
import {
  challengeRatingForDifficulty,
  persistStudioGameSession,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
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
  type TutorialStore,
} from '@/sdk';

import {
  ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
  ECHO_PULSE_ADAPTIVE_LEVELS,
  ECHO_PULSE_ADAPTIVE_START_LEVEL,
  FEEDBACK_PULSE_MS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  buildForcedEchoPulseOutcomes,
  computeEchoPulseAdaptiveChallengeRating,
  evaluateEchoPulseBeat,
  generateEchoPulseAdaptiveBlock,
  generateEchoPulseInitialAdaptiveSequence,
  generateEchoPulseSequence,
  getEchoPulseAdaptiveLevel,
  getEchoPulseConfig,
  nextEchoPulseAdaptiveLevel,
  summarizeEchoPulseSession,
  type EchoPulseBeat,
  type EchoPulseBeatOutcome,
  type EchoPulseChoice,
  type EchoPulseSessionSummary,
} from './engine';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const LANTERN_ROSE = '#D94B6A';
const LANTERN_GLOW = '#FF7A96';
const LANTERN_LIP = '#A62D49';

export interface EchoPulseScreenProps extends GameScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Optional deterministic seed override. */
  sessionSeed?: string | number;
  /** Injectable durable tutorial store (from GameScreenProps). */
  tutorialStore?: TutorialStore;
}

type ScreenPhase = 'intro' | 'playing' | 'results';

interface BeatFeedbackState {
  readonly correct: boolean;
  readonly label: string;
}

interface ActiveTimerWindow {
  readonly key: string;
  readonly durationMs: number;
  elapsedMs: number;
  startedAtMs: number | null;
}

/** Minimal carved blossom lantern glyph rendered inside each 3×3 stone cell. */
function LanternGlyph({
  size,
  lit,
  color,
}: {
  size: number;
  lit: boolean;
  color: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      {/* Outer petal diamond */}
      <Path
        d="M16 4 C20 9.5 25 12 28 16 C25 20 20 22.5 16 28 C12 22.5 7 20 4 16 C7 12 12 9.5 16 4 Z"
        fill={lit ? color : 'none'}
        fillOpacity={lit ? 0.28 : 0}
        stroke={color}
        strokeWidth={lit ? 2.2 : 1.5}
        strokeOpacity={lit ? 0.96 : 0.34}
        strokeLinejoin="round"
      />
      {/* Glowing lantern core */}
      <Circle
        cx={16}
        cy={16}
        r={lit ? 4.8 : 2.6}
        fill={color}
        fillOpacity={lit ? 0.98 : 0.28}
      />
    </Svg>
  );
}

/**
 * Zero-lift-latency 3D response keycap for live Echo Pulse beats.
 * Triggers immediately on `onPressIn` (with `onPress` dedup fallback for
 * accessibility and RNTL `fireEvent.press`) and omits button-level haptics
 * because `submitDecision` already fires authoritative verdict feedback.
 */
function EchoResponseKeycap({
  label,
  tone,
  leftIcon,
  disabled,
  onRespond,
  testID: buttonTestID,
  accessibilityLabel,
}: {
  label: string;
  tone: 'surface' | 'rose';
  leftIcon: ReactNode;
  disabled: boolean;
  onRespond: () => void;
  testID: string;
  accessibilityLabel: string;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const colors = disabled
    ? {
        fill: t.disabledFill,
        lip: t.disabledBorder,
        ink: t.disabledInk,
        border: t.disabledBorder,
      }
    : tone === 'rose'
      ? {
          fill: LANTERN_ROSE,
          lip: LANTERN_LIP,
          ink: '#FFFFFF',
          border: 'rgba(255, 255, 255, 0.22)',
        }
      : {
          fill: t.cardGlassStrong,
          lip: t.cardLip,
          ink: t.ink,
          border: t.border,
        };

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        if (!reducedMotion) {
          Animated.spring(pressY, {
            toValue: 3,
            stiffness: 540,
            damping: 26,
            useNativeDriver: USE_NATIVE_DRIVER,
          }).start();
        }
        onRespond();
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onRespond();
      }}
      onPressOut={() => {
        if (reducedMotion) {
          pressY.setValue(0);
          return;
        }
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.keycapFlex}>
      <View style={styles.responseKeyOuter}>
        {!disabled ? (
          <View
            style={[
              styles.responseKeyLip,
              { backgroundColor: colors.lip },
            ]}
          />
        ) : null}
        <Animated.View
          style={[
            styles.responseKeyFace,
            {
              backgroundColor: colors.fill,
              borderColor: colors.border,
              transform: [{ translateY: pressY }],
            },
          ]}>
          {leftIcon}
          <Text
            numberOfLines={1}
            style={[
              styles.responseKeyLabel,
              { color: colors.ink, fontFamily: BrioFonts.display },
            ]}>
            {label}
          </Text>
        </Animated.View>
      </View>
    </Pressable>
  );
}

/** Interactive 1-Back Blossom Lantern tutorial mounted inside `<TutorialFrame>`. */
function EchoPulseTutorial({
  onComplete,
  onSkip,
}: {
  onComplete: () => void;
  onSkip: () => void;
}) {
  const t = useBrioTheme();
  const [step, setStep] = useState<0 | 1>(0);
  const [feedback, setFeedback] = useState<TutorialFeedback | null>(null);

  const isMatchStep = step === 0;
  const previousCell = 0; // Top-left
  const currentCell = isMatchStep ? 0 : 4; // Same (top-left) vs Different (center)

  const handleAnswer = (choice: EchoPulseChoice) => {
    const isCorrect = (isMatchStep && choice === 'match') || (!isMatchStep && choice === 'different');
    liveAudioHaptics.feedback(isCorrect ? 'correct' : 'wrong');

    if (isMatchStep) {
      if (isCorrect) {
        setFeedback({
          status: 'correct',
          message: 'Spot on! Both pulses lit the same top-left lantern, so it is a 1-Back Match.',
          actionLabel: 'Next example',
          onAction: () => {
            setStep(1);
            setFeedback(null);
          },
        });
      } else {
        setFeedback({
          status: 'wrong',
          message: 'Look closely — the lantern just lit top-left again, the exact same spot as 1 step ago. Try MATCH!',
        });
      }
      return;
    }

    if (isCorrect) {
      setFeedback({
        status: 'correct',
        message: 'Nailed it! Center does not match top-left from 1 step ago. Ready for the garden!',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      });
    } else {
      setFeedback({
        status: 'wrong',
        message: 'This pulse moved to the center, while 1 step ago was top-left. Try DIFFERENT!',
      });
    }
  };

  return (
    <TutorialFrame
      gameId={GAME_ID}
      feedback={feedback}
      onSkip={onSkip}
      skipLabel="Skip">
      <View style={styles.tutHeaderRow}>
        <View
          style={[
            styles.ruleBadge,
            {
              backgroundColor: t.domains.memory.soft,
              borderColor: t.domains.memory.softBorder,
            },
          ]}>
          <View style={[styles.ruleDot, { backgroundColor: LANTERN_ROSE }]} />
          <Text
            style={[
              styles.ruleBadgeText,
              { color: t.domains.memory.softText, fontFamily: BrioFonts.display },
            ]}>
            1-BACK PRACTICE · {step + 1} / 2
          </Text>
        </View>
      </View>

      <Text
        style={[
          styles.tutPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {isMatchStep
          ? 'Does this glowing lantern match the one from 1 step ago?'
          : 'Now the pulse shifted. Does it match 1 step ago?'}
      </Text>

      <View
        style={[
          styles.tutTray,
          {
            backgroundColor: t.dark ? 'rgba(13, 20, 44, 0.88)' : 'rgba(239, 228, 212, 0.85)',
            borderColor: t.border,
          },
        ]}>
        {[0, 1, 2].map((row) => (
          <View key={row} style={styles.tutRow}>
            {[0, 1, 2].map((col) => {
              const cell = row * 3 + col;
              const isCurrent = cell === currentCell;
              const isPrevious = cell === previousCell;
              return (
                <View
                  key={cell}
                  style={[
                    styles.tutCell,
                    {
                      backgroundColor: isCurrent
                        ? LANTERN_ROSE
                        : isPrevious
                          ? t.amberSoft
                          : t.dark
                            ? 'rgba(26, 37, 76, 0.92)'
                            : '#F7EFE2',
                      borderColor: isCurrent
                        ? LANTERN_GLOW
                        : isPrevious
                          ? t.amber
                          : t.border,
                      borderBottomColor: isCurrent
                        ? LANTERN_LIP
                        : isPrevious
                          ? t.amberLip
                          : t.cardLip,
                      boxShadow: isCurrent
                        ? '0 0 16px rgba(217, 75, 106, 0.52)'
                        : undefined,
                    },
                  ]}>
                  <LanternGlyph
                    size={22}
                    lit={isCurrent}
                    color={isCurrent ? '#FFFFFF' : isPrevious ? t.amberText : t.inkMuted}
                  />
                  {isPrevious ? (
                    <View
                      style={[
                        styles.tutAgoTag,
                        {
                          backgroundColor: isCurrent
                            ? 'rgba(255, 255, 255, 0.24)'
                            : hexAlpha(t.amber, 0.18),
                        },
                      ]}>
                      <Text
                        style={[
                          styles.tutAgoText,
                          {
                            color: isCurrent ? '#FFFFFF' : t.amberText,
                            fontFamily: BrioFonts.monoBold,
                          },
                        ]}>
                        1 AGO
                      </Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.tutButtons}>
        <TactileButton
          label="DIFFERENT"
          tone="surface"
          compact
          style={styles.keycapFlex}
          leftIcon={<X size={16} color={t.ink} strokeWidth={2.5} />}
          onPress={() => handleAnswer('different')}
          disabled={feedback?.status === 'correct'}
          testID={testId(GAME_ID, 'tutorial-different')}
        />
        <TactileButton
          label="MATCH (1-BACK)"
          tone="custom"
          fillColor={LANTERN_ROSE}
          lipColor={LANTERN_LIP}
          inkColor="#FFFFFF"
          compact
          style={styles.keycapFlex}
          leftIcon={<Check size={16} color="#FFFFFF" strokeWidth={2.8} />}
          onPress={() => handleAnswer('match')}
          disabled={feedback?.status === 'correct'}
          testID={testId(GAME_ID, 'tutorial-match')}
        />
      </View>
    </TutorialFrame>
  );
}

export default function EchoPulseScreen(props: EchoPulseScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');
  const { width: viewportWidth } = useWindowDimensions();

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  // Top-level screen state
  const [phase, setPhase] = useState<ScreenPhase>('intro');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('normal');
  const [paused, setPaused] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(() =>
    tutorial.shouldShowTutorial(GAME_ID),
  );

  // Active session state
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number>(0);
  const [activeSeed, setActiveSeed] = useState<string>('');
  const [beats, setBeats] = useState<readonly EchoPulseBeat[]>([]);
  const [beatIndex, setBeatIndex] = useState<number>(0);
  const [outcomes, setOutcomes] = useState<EchoPulseBeatOutcome[]>([]);
  const [score, setScore] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);
  const [feedback, setFeedback] = useState<BeatFeedbackState | null>(null);
  const [forced, setForced] = useState<boolean>(false);

  // Results & persistence state
  const [summary, setSummary] = useState<EchoPulseSessionSummary | null>(null);
  const [persistState, setPersistState] = useState<GameResultsPersistState>('idle');
  const [persistError, setPersistError] = useState<string | null>(null);
  const [reward, setReward] = useState<{ xp?: number; coins?: number } | undefined>(undefined);

  // Smooth Animated values (zero React re-renders per frame)
  const [countdownAnim] = useState(() => new Animated.Value(1));
  const [lanternPopAnim] = useState(() => new Animated.Value(1));
  const [streakPopAnim] = useState(() => new Animated.Value(1));

  // Pause-safe timer window & latest refs
  const windowRef = useRef<ActiveTimerWindow | null>(null);
  const phaseRef = useRef<ScreenPhase>(phase);
  const pausedRef = useRef<boolean>(paused);
  const beatIndexRef = useRef<number>(beatIndex);
  const beatsRef = useRef<readonly EchoPulseBeat[]>(beats);
  const outcomesRef = useRef<EchoPulseBeatOutcome[]>(outcomes);
  const streakRef = useRef<number>(streak);
  const scoreRef = useRef<number>(score);
  const feedbackRef = useRef<BeatFeedbackState | null>(feedback);
  const sessionIdRef = useRef<string | null>(sessionId);
  const startedAtRef = useRef<number>(startedAtMs);
  const seedRef = useRef<string>(activeSeed);
  const difficultyRef = useRef<DifficultyLevel>(difficulty);
  const adaptiveLevelRef = useRef<number>(ECHO_PULSE_ADAPTIVE_START_LEVEL);
  const adaptiveBlockIndexRef = useRef<number>(0);
  const adaptiveBlockLevelsRef = useRef<number[]>([]);

  useEffect(() => {
    phaseRef.current = phase;
    pausedRef.current = paused;
    beatIndexRef.current = beatIndex;
    beatsRef.current = beats;
    outcomesRef.current = outcomes;
    streakRef.current = streak;
    scoreRef.current = score;
    feedbackRef.current = feedback;
    sessionIdRef.current = sessionId;
    startedAtRef.current = startedAtMs;
    seedRef.current = activeSeed;
    difficultyRef.current = difficulty;
  });

  const config = useMemo(() => getEchoPulseConfig(difficulty), [difficulty]);
  const currentBeat: EchoPulseBeat | null = beats[beatIndex] ?? null;

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => phaseRef.current === 'playing' && !pausedRef.current,
    onPause: () => {
      setPaused(true);
    },
  });

  // Finalize and persist a completed (or QA-forced) session exactly once.
  const finishSession = useCallback(
    (
      finalOutcomes: readonly EchoPulseBeatOutcome[],
      finalBeats: readonly EchoPulseBeat[],
      isForced: boolean,
    ) => {
      const activeId = sessionIdRef.current;
      const diff = difficultyRef.current;
      const cfg = getEchoPulseConfig(diff);
      const finalSummary = summarizeEchoPulseSession(finalBeats, finalOutcomes, cfg);
      const settledAdaptiveCfg = getEchoPulseAdaptiveLevel(adaptiveLevelRef.current);
      const resolvedChallengeRating =
        diff === 'adaptive'
          ? computeEchoPulseAdaptiveChallengeRating(
              adaptiveLevelRef.current,
              adaptiveBlockLevelsRef.current,
            )
          : challengeRatingForDifficulty(diff);

      session.completeIfActive();
      setOutcomes([...finalOutcomes]);
      setScore(finalSummary.score);
      setSummary(finalSummary);
      setFeedback(null);
      setPaused(false);
      setForced(isForced);
      setPhase('results');

      liveAudioHaptics.feedback(finalSummary.normalizedResult >= 0.65 ? 'success' : 'failure');

      if (!activeId || !session.claimFinalize()) {
        return;
      }

      const wall = session.completionWallClock(startedAtRef.current);
      const activeDurationMs = session.elapsedMs();
      const pausedDurationMs = session.pausedDurationMs();

      setPersistState('started');
      setPersistError(null);
      setReward(undefined);

      void persistStudioGameSession({
        sessionId: activeId,
        gameId: GAME_ID,
        gameVersion: GAME_VERSION,
        generatorVersion: GENERATOR_VERSION,
        scoringVersion: SCORING_VERSION,
        difficulty: diff,
        challengeRating: resolvedChallengeRating,
        difficultyParams:
          diff === 'adaptive'
            ? {
                nBack: settledAdaptiveCfg.nBack,
                scoredBeats: cfg.scoredBeats,
                beatWindowMs: settledAdaptiveCfg.beatWindowMs,
                lureRate: settledAdaptiveCfg.lureRate,
                adaptiveLevel: settledAdaptiveCfg.level,
              }
            : {
                nBack: cfg.nBack,
                scoredBeats: cfg.scoredBeats,
                beatWindowMs: cfg.beatWindowMs,
                lureRate: cfg.lureRate,
              },
        seed: seedRef.current,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          nBack: finalSummary.nBack,
          scoredBeats: finalSummary.scoredBeats,
          totalMatches: finalSummary.totalMatches,
          hits: finalSummary.hits,
          correctRejections: finalSummary.correctRejections,
          falseAlarms: finalSummary.falseAlarms,
          misses: finalSummary.misses,
          timeouts: finalSummary.timeouts,
          correctCount: finalSummary.correctCount,
          accuracy: finalSummary.accuracy,
          score: finalSummary.score,
          bestStreak: finalSummary.bestStreak,
          avgReactionMs: finalSummary.avgReactionMs,
          lureTrapsTotal: finalSummary.lureTrapsTotal,
          lureTrapsAvoided: finalSummary.lureTrapsAvoided,
          forced: isForced,
        },
        startedAtMs: wall.startedAtMs,
        completedAtMs: wall.completedAtMs,
        activeDurationMs,
        pausedDurationMs,
      }, props.persistSession).then((outcome) => {
        if (!session.isCurrentSession(activeId)) {
          return;
        }
        if (outcome.ok) {
          setPersistState('succeeded');
          setReward({ xp: outcome.xp, coins: outcome.coins });
        } else {
          setPersistState('failed');
          setPersistError(outcome.error ?? 'Unknown error');
        }
      });
    },
    [props.persistSession, session],
  );

  // Advance to the next beat, appending the next dynamic adaptive 4-beat block
  // whenever an adaptive block finishes, or finish once all scored beats complete.
  const advanceBeat = useCallback(() => {
    const nextIdx = beatIndexRef.current + 1;
    let seq = beatsRef.current;
    const diff = difficultyRef.current;
    const cfg = getEchoPulseConfig(diff);

    if (diff === 'adaptive' && nextIdx >= seq.length) {
      const completedOutcomes = outcomesRef.current;
      if (completedOutcomes.length > 0 && completedOutcomes.length % ECHO_PULSE_ADAPTIVE_BLOCK_SIZE === 0) {
        const blockSlice = completedOutcomes.slice(-ECHO_PULSE_ADAPTIVE_BLOCK_SIZE);
        const nextLvl = nextEchoPulseAdaptiveLevel(adaptiveLevelRef.current, blockSlice);
        adaptiveLevelRef.current = nextLvl;

        const remainingScored = cfg.scoredBeats - completedOutcomes.length;
        if (remainingScored > 0) {
          const nextBlockIndex = adaptiveBlockIndexRef.current + 1;
          adaptiveBlockIndexRef.current = nextBlockIndex;
          adaptiveBlockLevelsRef.current = [...adaptiveBlockLevelsRef.current, nextLvl];
          const blockSize = Math.min(ECHO_PULSE_ADAPTIVE_BLOCK_SIZE, remainingScored);
          seq = generateEchoPulseAdaptiveBlock(
            seedRef.current,
            nextBlockIndex,
            seq,
            nextLvl,
            blockSize,
          );
          beatsRef.current = seq;
          setBeats(seq);
        }
      }
    }

    if (nextIdx >= seq.length) {
      finishSession(outcomesRef.current, seq, false);
      return;
    }
    windowRef.current = null;
    setFeedback(null);
    setBeatIndex(nextIdx);
  }, [finishSession]);

  // Trigger crisp lantern entrance pulse whenever a new beat begins.
  useEffect(() => {
    if (phase !== 'playing' || !currentBeat) return;
    if (reducedMotion) {
      lanternPopAnim.setValue(1);
      return;
    }
    lanternPopAnim.setValue(0.84);
    Animated.spring(lanternPopAnim, {
      toValue: 1,
      stiffness: 420,
      damping: 20,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [phase, beatIndex, currentBeat, lanternPopAnim, reducedMotion]);

  // Trigger subtle streak flame pop whenever streak increases >= 2.
  useEffect(() => {
    if (streak < 2 || reducedMotion) return;
    streakPopAnim.setValue(1.22);
    Animated.spring(streakPopAnim, {
      toValue: 1,
      stiffness: 380,
      damping: 18,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [streak, streakPopAnim, reducedMotion]);

  // Handle a player decision (`match` or `different`) on the active scored beat.
  const submitDecision = useCallback(
    (choice: EchoPulseChoice) => {
      if (
        phaseRef.current !== 'playing' ||
        pausedRef.current ||
        feedbackRef.current !== null ||
        session.status() !== 'active'
      ) {
        return;
      }
      const beat = beatsRef.current[beatIndexRef.current];
      if (!beat || beat.isWarmup) {
        return;
      }

      const activeWin = windowRef.current;
      const elapsed =
        activeWin !== null
          ? activeWin.elapsedMs +
            (activeWin.startedAtMs !== null
              ? Math.max(0, clock.now() - activeWin.startedAtMs)
              : 0)
          : 0;
      const reactionMs = Math.max(0, Math.round(elapsed));

      const outcome = evaluateEchoPulseBeat(
        beat,
        choice,
        reactionMs,
        streakRef.current,
        beat.beatWindowMs,
      );

      liveAudioHaptics.feedback(outcome.correct ? 'correct' : 'wrong');

      const nextOutcomes = [...outcomesRef.current, outcome];
      const nextScore = scoreRef.current + outcome.pointsEarned;
      outcomesRef.current = nextOutcomes;
      streakRef.current = outcome.streakAfter;
      scoreRef.current = nextScore;
      setOutcomes(nextOutcomes);
      setStreak(outcome.streakAfter);
      setScore(nextScore);

      const label = outcome.correct
        ? beat.isMatch
          ? `MATCH! +${outcome.pointsEarned}`
          : `DIFFERENT! +${outcome.pointsEarned}`
        : beat.isMatch
          ? 'WAS A MATCH'
          : 'DIFFERENT LANTERN';

      const nextFeedback = { correct: outcome.correct, label };
      feedbackRef.current = nextFeedback;
      windowRef.current = null;
      setFeedback(nextFeedback);
    },
    [clock, session],
  );

  // Handle beat expiration (warmup advance OR scored beat timeout).
  const handleWindowExpire = useCallback(() => {
    if (phaseRef.current !== 'playing' || pausedRef.current) {
      return;
    }

    if (feedbackRef.current !== null) {
      advanceBeat();
      return;
    }

    const beat = beatsRef.current[beatIndexRef.current];
    if (!beat) {
      return;
    }

    if (beat.isWarmup) {
      liveAudioHaptics.feedback('tap');
      advanceBeat();
      return;
    }

    const outcome = evaluateEchoPulseBeat(
      beat,
      'timeout',
      null,
      streakRef.current,
      beat.beatWindowMs,
    );
    liveAudioHaptics.feedback('wrong');

    const nextOutcomes = [...outcomesRef.current, outcome];
    const nextFeedback = {
      correct: false,
      label: 'MISSED PULSE',
    };
    outcomesRef.current = nextOutcomes;
    streakRef.current = 0;
    feedbackRef.current = nextFeedback;
    setOutcomes(nextOutcomes);
    setStreak(0);
    windowRef.current = null;
    setFeedback(nextFeedback);
  }, [advanceBeat]);

  // Unified pause-safe timer & smooth countdown bar loop.
  const activeWindowKey =
    phase === 'playing' && currentBeat !== null
      ? `${sessionId ?? ''}:${beatIndex}:${feedback !== null ? 'fb' : currentBeat.isWarmup ? 'wu' : 'sc'}`
      : null;

  const activeWindowDurationMs =
    feedback !== null
      ? FEEDBACK_PULSE_MS
      : currentBeat?.isWarmup
        ? config.warmupBeatMs
        : (currentBeat?.beatWindowMs ?? config.beatWindowMs);

  useEffect(() => {
    const isRunning = phase === 'playing' && !paused && !tutorialOpen && activeWindowKey !== null;
    if (!isRunning) {
      const existing = windowRef.current;
      if (existing !== null && existing.startedAtMs !== null) {
        existing.elapsedMs += Math.max(0, clock.now() - existing.startedAtMs);
        existing.startedAtMs = null;
      }
      return;
    }

    let win = windowRef.current;
    if (win === null || win.key !== activeWindowKey) {
      win = {
        key: activeWindowKey,
        durationMs: activeWindowDurationMs,
        elapsedMs: 0,
        startedAtMs: null,
      };
      windowRef.current = win;
    }

    const startedNow = clock.now();
    win.startedAtMs = startedNow;
    const remainingMs = Math.max(0, win.durationMs - win.elapsedMs);

    if (feedback === null) {
      const initialRatio = win.durationMs > 0 ? Math.max(0, Math.min(1, remainingMs / win.durationMs)) : 0;
      countdownAnim.setValue(initialRatio);
    }

    let cancelled = false;
    const expireTimer = setTimeout(() => {
      if (cancelled) return;
      if (windowRef.current !== win) return;
      win.startedAtMs = null;
      win.elapsedMs = win.durationMs;
      if (feedback === null) {
        countdownAnim.setValue(0);
      }
      handleWindowExpire();
    }, remainingMs);

    // Smooth visual countdown bar update that freezes immediately on pause.
    const tickInterval =
      feedback === null
        ? setInterval(() => {
            if (cancelled || windowRef.current !== win || win.startedAtMs === null) return;
            const totalElapsed = win.elapsedMs + Math.max(0, clock.now() - win.startedAtMs);
            const ratio =
              win.durationMs > 0
                ? Math.max(0, Math.min(1, 1 - totalElapsed / win.durationMs))
                : 0;
            countdownAnim.setValue(ratio);
          }, 32)
        : null;

    return () => {
      cancelled = true;
      clearTimeout(expireTimer);
      if (tickInterval !== null) {
        clearInterval(tickInterval);
      }
      if (windowRef.current === win && win.startedAtMs !== null) {
        win.elapsedMs += Math.max(0, clock.now() - win.startedAtMs);
        win.startedAtMs = null;
      }
    };
  }, [
    phase,
    paused,
    tutorialOpen,
    activeWindowKey,
    activeWindowDurationMs,
    feedback,
    clock,
    countdownAnim,
    handleWindowExpire,
  ]);

  // Desktop web keyboard support: Left/A = Different, Right/M/Space = Match.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (phase !== 'playing' || paused || tutorialOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const key = event.key.toLowerCase();
      if (key === 'arrowleft' || key === 'a' || key === 'd') {
        event.preventDefault();
        submitDecision('different');
      } else if (key === 'arrowright' || key === 'm' || key === ' ') {
        event.preventDefault();
        submitDecision('match');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, paused, tutorialOpen, submitDecision]);

  // Session lifecycle handlers
  const handleStart = useCallback(() => {
    session.beginIfIdle((identity) => {
      const seed = resolveSessionSeed(sessionSeed);
      const diff = difficultyRef.current;
      const seq =
        diff === 'adaptive'
          ? generateEchoPulseInitialAdaptiveSequence(seed, ECHO_PULSE_ADAPTIVE_START_LEVEL)
          : generateEchoPulseSequence(seed, diff);

      windowRef.current = null;
      countdownAnim.setValue(1);

      sessionIdRef.current = identity.sessionId;
      startedAtRef.current = identity.startedAtMs;
      seedRef.current = seed;
      beatsRef.current = seq;
      beatIndexRef.current = 0;
      outcomesRef.current = [];
      scoreRef.current = 0;
      streakRef.current = 0;
      feedbackRef.current = null;
      pausedRef.current = false;
      phaseRef.current = 'playing';
      adaptiveLevelRef.current = ECHO_PULSE_ADAPTIVE_START_LEVEL;
      adaptiveBlockIndexRef.current = 0;
      adaptiveBlockLevelsRef.current = diff === 'adaptive' ? [ECHO_PULSE_ADAPTIVE_START_LEVEL] : [];

      setSessionId(identity.sessionId);
      setStartedAtMs(identity.startedAtMs);
      setActiveSeed(seed);
      setBeats(seq);
      setBeatIndex(0);
      setOutcomes([]);
      setScore(0);
      setStreak(0);
      setFeedback(null);
      setForced(false);
      setSummary(null);
      setPersistState('idle');
      setPersistError(null);
      setReward(undefined);
      setPaused(false);
      setPhase('playing');
      liveAudioHaptics.feedback('tap');
    });
  }, [session, sessionSeed, countdownAnim]);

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
    windowRef.current = null;
    setPaused(false);
    goBack();
  }, [session, goBack]);

  const handleRestart = useCallback(() => {
    handleStart();
  }, [handleStart]);

  const handleHelp = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    setTutorialOpen(true);
  }, [tutorial]);

  const handleCompleteTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    setTutorialOpen(false);
  }, [tutorial]);

  const handleSkipTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    setTutorialOpen(false);
  }, [tutorial]);

  // Dev-only QA force hooks (gated behind assertDevOnly)
  const handleForceOutcome = useCallback(
    (kind: 'win' | 'lose') => {
      assertDevOnly();
      const diff = difficultyRef.current;
      if (diff === 'adaptive') {
        const forcedLvl = kind === 'win' ? ECHO_PULSE_ADAPTIVE_LEVELS.length - 1 : 0;
        adaptiveLevelRef.current = forcedLvl;
        adaptiveBlockLevelsRef.current = [forcedLvl];
      }
      if (phaseRef.current === 'intro') {
        session.beginIfIdle((identity) => {
          const seed = resolveSessionSeed(sessionSeed);
          const seq = generateEchoPulseSequence(seed, diff);
          const cfg = getEchoPulseConfig(diff);
          sessionIdRef.current = identity.sessionId;
          startedAtRef.current = identity.startedAtMs;
          seedRef.current = seed;
          beatsRef.current = seq;
          setSessionId(identity.sessionId);
          setStartedAtMs(identity.startedAtMs);
          setActiveSeed(seed);
          setBeats(seq);
          const forcedOutcomes = buildForcedEchoPulseOutcomes(seq, cfg, kind);
          finishSession(forcedOutcomes, seq, true);
        });
        return;
      }
      if (phaseRef.current === 'playing') {
        const cfg = getEchoPulseConfig(diff);
        let seq = beatsRef.current;
        if (diff === 'adaptive') {
          const remaining = cfg.scoredBeats - seq.filter((b) => !b.isWarmup).length;
          if (remaining > 0) {
            seq = generateEchoPulseAdaptiveBlock(
              seedRef.current,
              adaptiveBlockIndexRef.current + 1,
              seq,
              adaptiveLevelRef.current,
              remaining,
            );
            beatsRef.current = seq;
            setBeats(seq);
          }
        }
        const forcedOutcomes = buildForcedEchoPulseOutcomes(seq, cfg, kind);
        finishSession(forcedOutcomes, seq, true);
      }
    },
    [session, sessionSeed, finishSession],
  );

  // Derived HUD metrics
  const scoredCompleted = outcomes.length;
  const scoredBeatDisplay =
    currentBeat === null
      ? 0
      : currentBeat.isWarmup
        ? 0
        : (currentBeat.scoredIndex ?? 0) + 1;

  const liveNBack = currentBeat?.nBack ?? config.nBack;
  const headerLabel =
    currentBeat?.isWarmup
      ? `Warmup ${beatIndex + 1}/${liveNBack}`
      : `Beat ${Math.min(config.scoredBeats, Math.max(1, scoredBeatDisplay))} of ${config.scoredBeats}`;

  const boardSize = Math.min(286, Math.max(216, viewportWidth - 88));
  const cellGap = 10;
  const cellSize = Math.floor((boardSize - cellGap * 2 - 20) / 3);
  const canRespond =
    phase === 'playing' &&
    !paused &&
    currentBeat !== null &&
    !currentBeat.isWarmup &&
    feedback === null;

  const barWidth = countdownAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });

  const qaPanel = isDevBuild() ? (
    <QaPanelShell
      gameId={GAME_ID}
      onForceWin={() => handleForceOutcome('win')}
      onForceLose={() => handleForceOutcome('lose')}
    />
  ) : undefined;

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={sessionId}
      view={phase === 'intro' ? 'intro' : phase === 'playing' ? 'session' : 'results'}
      paused={paused}
      difficulty={difficulty}
      onSelectDifficulty={(level) => {
        difficultyRef.current = level;
        setDifficulty(level);
      }}
      onStart={handleStart}
      onHelp={handleHelp}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      header={headerLabel}
      score={String(score)}
      roundProgress={{ value: scoredCompleted, total: config.scoredBeats }}
      rewardHint={config.rewardHint}
      interceptBack={phase === 'playing'}
      qaPanel={qaPanel}
      tutorialOpen={tutorialOpen}
      tutorial={
        <EchoPulseTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
        />
      }>
      {phase === 'playing' && currentBeat !== null ? (
        <View style={styles.stageContainer} testID={testId(GAME_ID, 'play-stage')}>
          {/* Top rule badge, subtle beat counter & streak flame */}
          <View style={styles.topMetaRow}>
            <View
              testID={testId(GAME_ID, 'rule-badge')}
              style={[
                styles.ruleBadge,
                {
                  backgroundColor: t.domains.memory.soft,
                  borderColor: t.domains.memory.softBorder,
                },
              ]}>
              <View style={[styles.ruleDot, { backgroundColor: LANTERN_ROSE }]} />
              <Text
                style={[
                  styles.ruleBadgeText,
                  { color: t.domains.memory.softText, fontFamily: BrioFonts.display },
                ]}>
                {liveNBack}-BACK ECHO
              </Text>
            </View>

            <View style={styles.rightMetaGroup}>
              {streak >= 2 ? (
                <Animated.View
                  testID={testId(GAME_ID, 'streak-badge')}
                  style={[
                    styles.streakPill,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, 0.48),
                      transform: [{ scale: streakPopAnim }],
                    },
                  ]}>
                  <Flame size={13} color={t.amber} strokeWidth={2.5} />
                  <Text
                    style={[
                      styles.streakText,
                      { color: t.amberText, fontFamily: BrioFonts.monoBold },
                    ]}>
                    {streak}×
                  </Text>
                </Animated.View>
              ) : null}

              <Text
                testID={testId(GAME_ID, 'beat-counter')}
                style={[
                  styles.beatCounterText,
                  { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                ]}>
                {currentBeat.isWarmup
                  ? `Warmup ${beatIndex + 1}/${liveNBack}`
                  : `Beat ${scoredBeatDisplay} of ${config.scoredBeats}`}
              </Text>
            </View>
          </View>

          {/* Status banner + smooth countdown bar (fixed height so grid stays rock-steady) */}
          <View style={styles.statusSlot}>
            {currentBeat.isWarmup ? (
              <View
                testID={testId(GAME_ID, 'warmup-pill')}
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.56),
                  },
                ]}>
                <Sparkles size={14} color={t.amberText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.statusPillText,
                    { color: t.amberText, fontFamily: BrioFonts.display },
                  ]}>
                  MEMORIZE · WARMUP {beatIndex + 1} / {liveNBack}
                </Text>
              </View>
            ) : feedback !== null ? (
              <View
                testID={testId(GAME_ID, 'feedback-pill')}
                accessibilityLiveRegion="polite"
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: feedback.correct ? t.mintSoft : t.coralSoft,
                    borderColor: hexAlpha(feedback.correct ? t.mint : t.coral, 0.56),
                  },
                ]}>
                {feedback.correct ? (
                  <Check size={14} color={t.mintText} strokeWidth={2.8} />
                ) : (
                  <X size={14} color={t.coralText} strokeWidth={2.8} />
                )}
                <Text
                  style={[
                    styles.statusPillText,
                    {
                      color: feedback.correct ? t.mintText : t.coralText,
                      fontFamily: BrioFonts.display,
                    },
                  ]}>
                  {feedback.label}
                </Text>
              </View>
            ) : (
              <View style={styles.promptBarWrap}>
                <Text
                  style={[
                    styles.cueText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.semibold },
                  ]}>
                  Same lantern as {liveNBack} {liveNBack === 1 ? 'step' : 'steps'} ago?
                </Text>
              </View>
            )}

            {/* Smooth countdown energy rail */}
            <View
              style={[
                styles.countdownTrack,
                { backgroundColor: t.track },
              ]}>
              <Animated.View
                style={[
                  styles.countdownFill,
                  {
                    width: feedback !== null ? '100%' : barWidth,
                    backgroundColor: currentBeat.isWarmup
                      ? t.amber
                      : feedback !== null
                        ? feedback.correct
                          ? t.mint
                          : t.coral
                        : LANTERN_ROSE,
                  },
                ]}
              />
            </View>
          </View>

          {/* 3×3 Blossom Lanterns Stone Grid */}
          <View
            testID={testId(GAME_ID, 'lantern-grid')}
            style={[
              styles.stoneBoard,
              {
                width: boardSize,
                height: boardSize,
                backgroundColor: t.dark
                  ? 'rgba(12, 18, 42, 0.86)'
                  : 'rgba(235, 223, 206, 0.88)',
                borderColor: t.dark
                  ? 'rgba(168, 200, 255, 0.22)'
                  : 'rgba(202, 182, 158, 0.85)',
                borderBottomColor: t.dark ? 'rgba(4, 8, 20, 0.92)' : '#C8B296',
                boxShadow: t.dark
                  ? '0 10px 26px rgba(4, 7, 22, 0.44)'
                  : '0 8px 20px rgba(72, 52, 32, 0.10)',
              },
            ]}>
            {[0, 1, 2].map((row) => (
              <View key={row} style={[styles.gridRow, { gap: cellGap }]}>
                {[0, 1, 2].map((col) => {
                  const cellIdx = row * 3 + col;
                  const isLit = currentBeat.cell === cellIdx;

                  const litFill =
                    feedback !== null
                      ? feedback.correct
                        ? t.mint
                        : t.coral
                      : LANTERN_ROSE;
                  const litLip =
                    feedback !== null
                      ? feedback.correct
                        ? t.mintLip
                        : t.coralLip
                      : LANTERN_LIP;
                  const litRim =
                    feedback !== null
                      ? feedback.correct
                        ? '#5DE2B5'
                        : '#FF8A9D'
                      : LANTERN_GLOW;
                  const litShadow =
                    feedback !== null
                      ? feedback.correct
                        ? '0 0 22px rgba(25, 148, 110, 0.56)'
                        : '0 0 22px rgba(214, 66, 87, 0.56)'
                      : '0 0 24px rgba(217, 75, 106, 0.62)';

                  return (
                    <Animated.View
                      key={cellIdx}
                      testID={testId(GAME_ID, `cell-${cellIdx}`)}
                      accessibilityLabel={
                        isLit ? `Lantern ${cellIdx + 1}, illuminated` : `Lantern ${cellIdx + 1}`
                      }
                      style={[
                        styles.stoneCell,
                        {
                          width: cellSize,
                          height: cellSize,
                          backgroundColor: isLit
                            ? litFill
                            : t.dark
                              ? 'rgba(26, 37, 76, 0.92)'
                              : '#FAF3E7',
                          borderColor: isLit
                            ? litRim
                            : t.dark
                              ? 'rgba(155, 185, 245, 0.16)'
                              : 'rgba(216, 198, 174, 0.9)',
                          borderBottomColor: isLit
                            ? litLip
                            : t.dark
                              ? 'rgba(8, 12, 30, 0.95)'
                              : '#D5C1A6',
                          boxShadow: isLit ? litShadow : undefined,
                          transform: isLit ? [{ scale: lanternPopAnim }] : undefined,
                        },
                      ]}>
                      {/* Inner soft rose-gold lantern halo when lit */}
                      {isLit ? (
                        <View
                          style={[
                            styles.lanternHalo,
                            {
                              backgroundColor:
                                feedback !== null
                                  ? 'rgba(255, 255, 255, 0.18)'
                                  : hexAlpha(LANTERN_GLOW, 0.34),
                              pointerEvents: 'none',
                            },
                          ]}
                        />
                      ) : null}
                      <LanternGlyph
                        size={Math.max(26, Math.round(cellSize * 0.46))}
                        lit={isLit}
                        color={isLit ? '#FFFFFF' : t.dark ? '#8BA0CC' : '#9B8A76'}
                      />
                    </Animated.View>
                  );
                })}
              </View>
            ))}
          </View>

          {/* Two big physical 3D keycaps (onPressIn zero-latency response) */}
          <View style={styles.keycapRow}>
            <EchoResponseKeycap
              label="DIFFERENT"
              tone="surface"
              leftIcon={<X size={18} color={canRespond ? t.ink : t.disabledInk} strokeWidth={2.6} />}
              disabled={!canRespond}
              onRespond={() => submitDecision('different')}
              testID={testId(GAME_ID, 'btn-different')}
              accessibilityLabel={`Different from ${liveNBack} ${liveNBack === 1 ? 'step' : 'steps'} ago`}
            />
            <EchoResponseKeycap
              label={`MATCH (${liveNBack}-BACK)`}
              tone="rose"
              leftIcon={<Check size={18} color={canRespond ? '#FFFFFF' : t.disabledInk} strokeWidth={2.8} />}
              disabled={!canRespond}
              onRespond={() => submitDecision('match')}
              testID={testId(GAME_ID, 'btn-match')}
              accessibilityLabel={`Match lantern from ${liveNBack} ${liveNBack === 1 ? 'step' : 'steps'} ago`}
            />
          </View>
        </View>
      ) : null}

      {phase === 'results' && summary !== null ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={summary.normalizedResult}
          forced={forced}
          persistState={persistState}
          lastError={persistError}
          reward={reward}
          onRestart={handleRestart}
          onQuit={handleQuit}>
          <StatRow
            label="Echo Depth"
            value={`${summary.nBack}-Back`}
            testID={testId(GAME_ID, 'stat-nback')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}% (${summary.correctCount}/${summary.scoredBeats})`}
            testID={testId(GAME_ID, 'stat-accuracy')}
          />
          <StatRow
            label="Score"
            value={summary.score.toLocaleString()}
            testID={testId(GAME_ID, 'stat-score')}
          />
          <StatRow
            label="Matches Caught"
            value={`${summary.hits}/${summary.totalMatches}`}
            testID={testId(GAME_ID, 'stat-hits')}
          />
          <StatRow
            label="Best Streak"
            value={`${summary.bestStreak}`}
            testID={testId(GAME_ID, 'stat-streak')}
          />
          <StatRow
            label="Avg Reaction"
            value={summary.avgReactionMs !== null ? `${summary.avgReactionMs} ms` : '—'}
            testID={testId(GAME_ID, 'stat-rt')}
          />
          {summary.lureTrapsTotal > 0 ? (
            <StatRow
              label="Lure Traps Dodged"
              value={`${summary.lureTrapsAvoided}/${summary.lureTrapsTotal}`}
              testID={testId(GAME_ID, 'stat-lures')}
            />
          ) : null}
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  stageContainer: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 4,
  },
  topMetaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  ruleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  ruleDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  ruleBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  rightMetaGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakText: {
    fontSize: 12,
    fontWeight: '800',
  },
  beatCounterText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  statusSlot: {
    width: '100%',
    alignItems: 'center',
    gap: 9,
    minHeight: 46,
    justifyContent: 'center',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  statusPillText: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  promptBarWrap: {
    minHeight: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cueText: {
    fontSize: 13.5,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  countdownTrack: {
    width: '100%',
    maxWidth: 320,
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  countdownFill: {
    height: '100%',
    borderRadius: 999,
  },
  stoneBoard: {
    padding: 10,
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stoneCell: {
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  lanternHalo: {
    position: 'absolute',
    width: '72%',
    height: '72%',
    borderRadius: 999,
  },
  keycapRow: {
    width: '100%',
    maxWidth: 360,
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  keycapFlex: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
  },
  responseKeyOuter: {
    paddingBottom: 4,
    position: 'relative',
  },
  responseKeyLip: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 4,
    borderRadius: 18,
  },
  responseKeyFace: {
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  responseKeyLabel: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  // Tutorial styles
  tutHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tutPrompt: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  tutTray: {
    alignSelf: 'center',
    padding: 8,
    borderRadius: 18,
    borderWidth: 1,
    gap: 7,
  },
  tutRow: {
    flexDirection: 'row',
    gap: 7,
  },
  tutCell: {
    width: 54,
    height: 54,
    borderRadius: 13,
    borderWidth: 1.2,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tutAgoTag: {
    position: 'absolute',
    bottom: 2,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 6,
  },
  tutAgoText: {
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  tutButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
