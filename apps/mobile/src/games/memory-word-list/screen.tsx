/**
 * Scroll Recall (`memory-word-list`) — Blossom Lantern verbal recognition screen.
 *
 * - Study phase: displays 4–8 inscribed words on a Blossom Lantern parchment
 *   scroll with a lantern countdown bar and a `Ready Now` skip button.
 * - Probe phase: presents arriving words one at a time (~50% studied targets,
 *   ~50% unseen lures scaling into same-cluster semantic traps) with sculpted
 *   `SEEN` and `NEW` tactile paddles (`minHeight: 60`, `onPressIn` with
 *   double-fire guard).
 * - Round feedback beat: summarizes Hits, Lures Caught, and live staircase
 *   movement before unrolling the next scroll.
 * - Interactive guided tutorial inside `<TutorialFrame>` (study 2 words, then
 *   classify 2 probes).
 */
import {
  ArrowRight,
  Check,
  Eye,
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
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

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
  TUTORIAL_PROBES,
  TUTORIAL_STUDY_WORDS,
  computeSessionSummary,
  createInitialScrollRecallState,
  markScrollClustersSeen,
  meanOf,
  scrollRecallReducer,
  type LastProbeFeedback,
  type ProbeJudgment,
  type RoundSummary,
  type ScrollProbe,
  type ScrollRecallRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const ROUND_FEEDBACK_MS = 1_350;

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface ScrollRecallScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

/** Small decorative Blossom Lantern SVG emblem for scroll headers. */
function LanternCrest({ color, glow }: { color: string; glow: string }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ pointerEvents: 'none' }}>
      <Svg width={24} height={24} viewBox="0 0 24 24">
        <Line x1={12} y1={2} x2={12} y2={5} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
        <Rect x={8.5} y={5} width={7} height={2} rx={1} fill={color} />
        <Path
          d="M 7.5 7 C 5.5 10, 5.5 15, 7.5 18 L 16.5 18 C 18.5 15, 18.5 10, 16.5 7 Z"
          fill={glow}
          stroke={color}
          strokeWidth={1.6}
        />
        <Circle cx={12} cy={12.5} r={2.2} fill={color} opacity={0.85} />
        <Rect x={8.5} y={18} width={7} height={2} rx={1} fill={color} />
        <Line x1={12} y1={20} x2={12} y2={22.5} stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** Blossom Lantern parchment scroll showing the words to memorize. */
function BlossomStudyScroll({
  words,
  compact = false,
  scrollTestID,
  wordTestIdPrefix,
  t,
}: {
  words: readonly string[];
  compact?: boolean;
  scrollTestID: string;
  wordTestIdPrefix: string;
  t: BrioTheme;
}) {
  const parchmentBg = t.dark ? '#1B1A36' : '#FFFBF3';
  const scrollBorder = t.dark ? 'rgba(244, 152, 178, 0.34)' : t.domains.memory.softBorder;
  const scrollLip = t.dark ? '#0B0B1E' : '#D9B6BE';
  const rodColor = t.dark ? '#5A4A7C' : '#C9976B';
  const rodCapColor = t.dark ? '#8770B5' : '#96663B';
  const wordChipBg = t.dark ? 'rgba(255, 255, 255, 0.06)' : '#FFFFFF';
  const wordChipBorder = t.dark ? 'rgba(244, 152, 178, 0.24)' : '#EED5DC';

  return (
    <View
      testID={scrollTestID}
      style={[
        styles.scrollCard,
        compact ? styles.scrollCardCompact : null,
        {
          backgroundColor: parchmentBg,
          borderColor: scrollBorder,
          borderBottomColor: scrollLip,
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

      <View style={styles.scrollTitleRow}>
        <LanternCrest
          color={t.domains.memory.accent}
          glow={hexAlpha(t.domains.memory.accent, t.dark ? 0.28 : 0.16)}
        />
        <Text
          style={[
            styles.scrollHeaderBadge,
            { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
          ]}>
          MEMORIZE · {words.length} WORDS
        </Text>
      </View>

      <View style={styles.wordGrid}>
        {words.map((word, idx) => (
          <View
            key={`${word}-${idx}`}
            testID={testId(GAME_ID, wordTestIdPrefix, String(idx))}
            style={[
              styles.wordTile,
              compact ? styles.wordTileCompact : null,
              {
                backgroundColor: wordChipBg,
                borderColor: wordChipBorder,
              },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.wordTileText,
                compact ? styles.wordTileTextCompact : null,
                { color: t.ink, fontFamily: BrioFonts.serif },
              ]}>
              {word}
            </Text>
          </View>
        ))}
      </View>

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

/** Blossom Lantern probe card showing one arriving word to classify as SEEN or NEW. */
function BlossomProbeCard({
  word,
  probeNumber,
  totalProbes,
  lastFeedback,
  compact = false,
  cardTestID,
  wordTestID,
  t,
}: {
  word: string;
  probeNumber: number;
  totalProbes: number;
  lastFeedback: LastProbeFeedback | null;
  compact?: boolean;
  cardTestID: string;
  wordTestID: string;
  t: BrioTheme;
}) {
  const parchmentBg = t.dark ? '#1B1A36' : '#FFFBF3';
  const scrollBorder = t.dark ? 'rgba(244, 152, 178, 0.36)' : t.domains.memory.softBorder;
  const scrollLip = t.dark ? '#0B0B1E' : '#D9B6BE';
  const rodColor = t.dark ? '#5A4A7C' : '#C9976B';
  const rodCapColor = t.dark ? '#8770B5' : '#96663B';

  return (
    <View
      testID={cardTestID}
      style={[
        styles.scrollCard,
        compact ? styles.scrollCardCompact : null,
        {
          backgroundColor: parchmentBg,
          borderColor: scrollBorder,
          borderBottomColor: scrollLip,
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

      <View style={styles.probeHeaderRow}>
        <View
          style={[
            styles.probeCountPill,
            {
              backgroundColor: t.domains.memory.soft,
              borderColor: t.domains.memory.softBorder,
            },
          ]}>
          <ScrollText size={13} color={t.domains.memory.softText} strokeWidth={2.5} />
          <Text
            style={[
              styles.probeCountText,
              { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
            ]}>
            WORD {probeNumber}/{totalProbes}
          </Text>
        </View>

        {lastFeedback ? (
          <View
            testID={testId(GAME_ID, 'probe-feedback')}
            style={[
              styles.probeFeedbackPill,
              {
                backgroundColor: lastFeedback.correct ? t.mintSoft : t.coralSoft,
                borderColor: lastFeedback.correct ? t.mint : t.coral,
              },
            ]}>
            {lastFeedback.correct ? (
              <Check size={12} color={t.mintText} strokeWidth={3} />
            ) : (
              <X size={12} color={t.coralText} strokeWidth={3} />
            )}
            <Text
              numberOfLines={1}
              style={[
                styles.probeFeedbackText,
                {
                  color: lastFeedback.correct ? t.mintText : t.coralText,
                  fontFamily: BrioFonts.monoBold,
                },
              ]}>
              {lastFeedback.correct
                ? `+${lastFeedback.pointsEarned}`
                : `${lastFeedback.word}: ${lastFeedback.wasStudied ? 'SEEN' : 'NEW'}`}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.probeWordWrap}>
        <Text
          testID={wordTestID}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.probeWordText,
            compact ? styles.probeWordTextCompact : null,
            { color: t.ink, fontFamily: BrioFonts.serif },
          ]}>
          {word}
        </Text>
      </View>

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
 * Sculpted 3D `SEEN` / `NEW` judgment paddle (`minHeight: 60`, `borderBottomWidth: 4`)
 * using zero-latency `onPressIn` with an explicit double-fire guard so `onPress`
 * fallback never double-submits.
 */
function JudgmentPaddle({
  judgment,
  onSelect,
  disabled,
  reducedMotion,
  buttonTestID,
  t,
}: {
  judgment: ProbeJudgment;
  onSelect: (judgment: ProbeJudgment) => void;
  disabled: boolean;
  reducedMotion: boolean;
  buttonTestID: string;
  t: BrioTheme;
}) {
  const [pressY] = useState(() => new Animated.Value(0));
  const handledPressInRef = useRef(false);

  const isSeen = judgment === 'seen';
  const palette = useMemo(() => {
    if (disabled) {
      return {
        bg: t.disabledFill,
        border: t.disabledBorder,
        lip: t.disabledBorder,
        fg: t.disabledInk,
      };
    }
    if (isSeen) {
      return {
        bg: t.domains.memory.accent,
        border: hexAlpha('#FFFFFF', 0.28),
        lip: t.domains.memory.lip,
        fg: t.domains.memory.onAccent,
      };
    }
    return {
      bg: t.domains.speed.accent,
      border: hexAlpha('#FFFFFF', 0.28),
      lip: t.domains.speed.lip,
      fg: t.domains.speed.onAccent,
    };
  }, [disabled, isSeen, t]);

  return (
    <Pressable
      testID={buttonTestID}
      accessibilityRole="button"
      accessibilityLabel={isSeen ? 'Seen on scroll' : 'New word'}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled) return;
        handledPressInRef.current = true;
        if (!reducedMotion) {
          Animated.spring(pressY, {
            toValue: 4,
            stiffness: 600,
            damping: 26,
            useNativeDriver: USE_NATIVE_DRIVER,
          }).start();
        }
        onSelect(judgment);
      }}
      onPress={() => {
        if (disabled) return;
        if (handledPressInRef.current) {
          handledPressInRef.current = false;
          return;
        }
        onSelect(judgment);
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 440,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.paddleTouchWrap}>
      <Animated.View
        style={[
          styles.paddleFace,
          {
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            transform: [{ translateY: pressY }],
          },
        ]}>
        {isSeen ? (
          <Eye size={20} color={palette.fg} strokeWidth={2.6} />
        ) : (
          <Sparkles size={20} color={palette.fg} strokeWidth={2.6} />
        )}
        <Text
          style={[
            styles.paddleLabel,
            { color: palette.fg, fontFamily: BrioFonts.display },
          ]}>
          {isSeen ? 'SEEN' : 'NEW'}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** Brief round-summary beat card shown between rounds. */
function RoundSummaryCard({
  summary,
  totalRounds,
  isAdaptive,
  onContinue,
  t,
}: {
  summary: RoundSummary;
  totalRounds: number;
  isAdaptive: boolean;
  onContinue: () => void;
  t: BrioTheme;
}) {
  const accuracyPct = Math.round(summary.accuracy * 100);
  const isLastRound = summary.roundIndex + 1 >= totalRounds;
  const levelDelta = summary.nextAdaptiveLevel - summary.previousAdaptiveLevel;

  return (
    <View
      testID={testId(GAME_ID, 'round-feedback')}
      style={[
        styles.roundSummaryCard,
        {
          backgroundColor: t.dark ? '#1B1A36' : '#FFFBF3',
          borderColor: summary.passed ? t.mint : t.coral,
          borderBottomColor: summary.passed ? t.mintLip : t.coralLip,
        },
      ]}>
      <View
        style={[
          styles.roundOutcomePill,
          {
            backgroundColor: summary.passed ? t.mintSoft : t.coralSoft,
            borderColor: summary.passed ? t.mint : t.coral,
          },
        ]}>
        {summary.passed ? (
          <Check size={14} color={t.mintText} strokeWidth={3} />
        ) : (
          <X size={14} color={t.coralText} strokeWidth={3} />
        )}
        <Text
          style={[
            styles.roundOutcomeText,
            {
              color: summary.passed ? t.mintText : t.coralText,
              fontFamily: BrioFonts.monoBold,
            },
          ]}>
          ROUND {summary.roundIndex + 1}/{totalRounds} · {accuracyPct}%
        </Text>
      </View>

      <View style={styles.roundMetricsRow}>
        <View
          style={[
            styles.roundMetricTile,
            { backgroundColor: t.surfaceAlt, borderColor: t.border },
          ]}>
          <Text style={[styles.roundMetricValue, { color: t.ink, fontFamily: BrioFonts.monoBold }]}>
            {summary.hits}/{summary.targetsTotal}
          </Text>
          <Text style={[styles.roundMetricLabel, { color: t.inkSecondary, fontFamily: BrioFonts.semibold }]}>
            Hits
          </Text>
        </View>
        <View
          style={[
            styles.roundMetricTile,
            { backgroundColor: t.surfaceAlt, borderColor: t.border },
          ]}>
          <Text style={[styles.roundMetricValue, { color: t.ink, fontFamily: BrioFonts.monoBold }]}>
            {summary.correctRejections}/{summary.luresTotal}
          </Text>
          <Text style={[styles.roundMetricLabel, { color: t.inkSecondary, fontFamily: BrioFonts.semibold }]}>
            Lures Caught
          </Text>
        </View>
      </View>

      {isAdaptive && levelDelta !== 0 ? (
        <View
          testID={testId(GAME_ID, 'round-adaptive-shift')}
          style={[
            styles.adaptiveShiftPill,
            {
              backgroundColor: t.domains.memory.soft,
              borderColor: t.domains.memory.softBorder,
            },
          ]}>
          <Sparkles size={13} color={t.domains.memory.softText} strokeWidth={2.5} />
          <Text
            style={[
              styles.adaptiveShiftText,
              { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
            ]}>
            TIER L{summary.nextAdaptiveLevel + 1}
          </Text>
        </View>
      ) : null}

      <Pressable
        testID={testId(GAME_ID, 'next-round')}
        accessibilityRole="button"
        accessibilityLabel={isLastRound ? 'View Results' : 'Next Scroll'}
        onPress={onContinue}
        style={[
          styles.primaryCta,
          {
            backgroundColor: t.domains.memory.accent,
            borderColor: hexAlpha('#FFFFFF', 0.25),
            borderBottomColor: t.domains.memory.lip,
          },
        ]}>
        <Text
          style={[
            styles.primaryCtaText,
            { color: t.domains.memory.onAccent, fontFamily: BrioFonts.display },
          ]}>
          {isLastRound ? 'View Results' : 'Next Scroll'}
        </Text>
        <ArrowRight size={18} color={t.domains.memory.onAccent} strokeWidth={2.8} />
      </Pressable>
    </View>
  );
}

/**
 * Interactive guided tutorial inside `<TutorialFrame>`:
 *   - Step 0: Study 2 words on a Blossom Lantern scroll (`Lantern`, `Pebble`) -> tap `Ready Now`
 *   - Step 1: Judge probe 1 (`Lantern`) -> tap `SEEN`
 *   - Step 2: Judge probe 2 (`Compass`) -> tap `NEW`
 */
function ScrollRecallTutorial({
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
  const [step, setStep] = useState<'study' | 'probe-0' | 'probe-1'>('study');
  const [attempt, setAttempt] = useState<{ judgment: ProbeJudgment; correct: boolean } | null>(
    null,
  );

  const probeIndex = step === 'probe-0' ? 0 : 1;
  const activeProbe = TUTORIAL_PROBES[probeIndex];

  const handleReady = useCallback(() => {
    liveAudioHaptics.feedback('tap');
    setStep('probe-0');
    setAttempt(null);
  }, []);

  const handleJudge = useCallback(
    (judgment: ProbeJudgment) => {
      if (attempt?.correct) return;
      const expected: ProbeJudgment = activeProbe.wasStudied ? 'seen' : 'new';
      const correct = judgment === expected;
      liveAudioHaptics.feedback(correct ? 'correct' : 'wrong');
      setAttempt({ judgment, correct });
    },
    [activeProbe.wasStudied, attempt?.correct],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (step === 'study' || !attempt) return null;
    if (step === 'probe-0') {
      if (attempt.correct) {
        return {
          status: 'correct',
          message: 'Lantern was inscribed on your scroll.',
          actionLabel: 'Next Word',
          onAction: () => {
            setStep('probe-1');
            setAttempt(null);
          },
        };
      }
      return {
        status: 'wrong',
        message: 'Lantern was on the 2-word scroll — tap SEEN.',
      };
    }
    if (attempt.correct) {
      return {
        status: 'correct',
        message: 'Compass was not on your list — lure caught.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    return {
      status: 'wrong',
      message: 'Compass was not on your scroll — tap NEW.',
    };
  }, [attempt, onComplete, step]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      {step === 'study' ? (
        <View style={styles.tutorialColumn}>
          <BlossomStudyScroll
            words={TUTORIAL_STUDY_WORDS}
            compact
            scrollTestID={testId(GAME_ID, 'tutorial-scroll')}
            wordTestIdPrefix="tutorial-word"
            t={t}
          />
          <Pressable
            testID={testId(GAME_ID, 'tutorial-ready')}
            accessibilityRole="button"
            accessibilityLabel="Ready Now"
            onPress={handleReady}
            style={[
              styles.primaryCta,
              {
                backgroundColor: t.domains.memory.accent,
                borderColor: hexAlpha('#FFFFFF', 0.25),
                borderBottomColor: t.domains.memory.lip,
              },
            ]}>
            <Text
              style={[
                styles.primaryCtaText,
                { color: t.domains.memory.onAccent, fontFamily: BrioFonts.display },
              ]}>
              Ready Now
            </Text>
            <ArrowRight size={18} color={t.domains.memory.onAccent} strokeWidth={2.8} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.tutorialColumn}>
          <BlossomProbeCard
            word={activeProbe.word}
            probeNumber={probeIndex + 1}
            totalProbes={TUTORIAL_PROBES.length}
            lastFeedback={null}
            compact
            cardTestID={testId(GAME_ID, 'tutorial-probe-card')}
            wordTestID={testId(GAME_ID, 'tutorial-probe-word')}
            t={t}
          />
          <View style={styles.paddleRow}>
            <JudgmentPaddle
              judgment="seen"
              onSelect={handleJudge}
              disabled={Boolean(attempt?.correct)}
              reducedMotion={reducedMotion}
              buttonTestID={testId(GAME_ID, 'tutorial-seen')}
              t={t}
            />
            <JudgmentPaddle
              judgment="new"
              onSelect={handleJudge}
              disabled={Boolean(attempt?.correct)}
              reducedMotion={reducedMotion}
              buttonTestID={testId(GAME_ID, 'tutorial-new')}
              t={t}
            />
          </View>
        </View>
      )}
    </TutorialFrame>
  );
}

export default function ScrollRecallScreen(props: ScrollRecallScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed, persistSession } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    scrollRecallReducer,
    undefined,
    createInitialScrollRecallState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  // Guards against rapid double-fire on the exact same probe index.
  const lastJudgedProbeKeyRef = useRef<string | null>(null);

  const applyAction = useCallback((action: Parameters<typeof scrollRecallReducer>[1]) => {
    const current = stateRef.current;
    const next = scrollRecallReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'study' ||
          current.phase === 'probe' ||
          current.phase === 'round-feedback') &&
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

  const [cardScale] = useState(() => new Animated.Value(1));
  const [shakeX] = useState(() => new Animated.Value(0));

  const currentRound: ScrollRecallRound | null = state.rounds[state.roundIndex] ?? null;
  const currentProbe: ScrollProbe | null =
    currentRound && state.phase === 'probe' ? (currentRound.probes[state.probeIndex] ?? null) : null;
  const inSession =
    state.phase === 'study' || state.phase === 'probe' || state.phase === 'round-feedback';

  // Crisp entry spring when a new scroll or probe word arrives.
  useEffect(() => {
    if ((state.phase !== 'study' && state.phase !== 'probe') || reducedMotion) {
      cardScale.setValue(1);
      return;
    }
    cardScale.setValue(0.96);
    const anim = Animated.spring(cardScale, {
      toValue: 1,
      stiffness: 440,
      damping: 24,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => anim.stop();
  }, [cardScale, reducedMotion, state.phase, state.probeIndex, state.roundIndex]);

  // Subtle horizontal shake when a probe judgment misses.
  useEffect(() => {
    if (!state.lastProbeFeedback || state.lastProbeFeedback.correct || reducedMotion) {
      shakeX.setValue(0);
      return;
    }
    const anim = Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -6,
        duration: 40,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 6,
        duration: 55,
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
  }, [reducedMotion, shakeX, state.lastProbeFeedback]);

  // Open the interactive tutorial on first play.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe study scroll countdown timer.
  useGameInterval(
    state.phase === 'study' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'study' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.studyDeadlineMs) {
        applyAction({ type: 'study-complete', nowMs });
      } else {
        applyAction({ type: 'tick', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief pause-safe round-feedback beat before advancing to the next scroll or results.
  useGameTimeout(
    state.phase === 'round-feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'round-feedback' || current.paused) return;
      if (session.status() !== 'active') return;
      applyAction({ type: 'advance-round', nowMs: clock.now() });
    },
    ROUND_FEEDBACK_MS,
    `round-feedback-${state.roundIndex}`,
  );

  const summary = useMemo(
    () => computeSessionSummary(state.stats, state.forcedNormalized),
    [state.forcedNormalized, state.stats],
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
    const finalSummary = computeSessionSummary(state.stats, state.forcedNormalized);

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
          studyCount: state.config.studyCount,
          studyMs: state.config.studyMs,
          semanticLureRatio: state.config.semanticLureRatio,
          contentVersion: CONTENT_VERSION,
          adaptiveLevel: state.staircase.level,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsCompleted: state.stats.roundsCompleted,
          probesPlayed: state.stats.probesPlayed,
          correctCount: state.stats.correctCount,
          hits: state.stats.hits,
          misses: state.stats.misses,
          correctRejections: state.stats.correctRejections,
          falseAlarms: state.stats.falseAlarms,
          accuracy: finalSummary.accuracy,
          hitRate: finalSummary.hitRate,
          falseAlarmRate: finalSummary.falseAlarmRate,
          discriminability: finalSummary.discriminability,
          semanticLuresCorrect: state.stats.semanticLuresCorrect,
          semanticLuresTotal: state.stats.semanticLuresTotal,
          semanticResistance: finalSummary.semanticResistance,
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
    lastJudgedProbeKeyRef.current = null;
    const seed = resolveSessionSeed(sessionSeed);
    const seenClusterIds = getSeenIds(GAME_ID);
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
        seenClusterIds,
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

  const handleReadyNow = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'study' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'study-complete', nowMs: clock.now() });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, clock, session]);

  const handleJudgeProbe = useCallback(
    (judgment: ProbeJudgment) => {
      const current = stateRef.current;
      if (current.phase !== 'probe' || current.paused) return;
      if (session.status() !== 'active') return;

      const probeKey = `${current.sessionId ?? ''}:${current.roundIndex}:${current.probeIndex}`;
      if (lastJudgedProbeKeyRef.current === probeKey) return;

      const round = current.rounds[current.roundIndex];
      const next = applyAction({ type: 'judge-probe', judgment, nowMs: clock.now() });
      if (next === null) return;

      lastJudgedProbeKeyRef.current = probeKey;

      if (next.phase === 'round-feedback') {
        if (round) {
          markScrollClustersSeen(round.clusterIds);
        }
        liveAudioHaptics.feedback(next.lastRoundSummary?.passed ? 'success' : 'failure');
      } else if (next.lastProbeFeedback?.correct) {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

  const handleAdvanceRound = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'round-feedback' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'advance-round', nowMs: clock.now() });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, clock, session]);

  // Web keyboard shortcuts: Enter/Space to skip study; S/Left/1 = SEEN, N/Right/2 = NEW.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (state.paused) return;
    if (state.phase !== 'study' && state.phase !== 'probe') return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (state.phase === 'study') {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          handleReadyNow();
        }
        return;
      }
      if (event.key === 'ArrowLeft' || event.key === '1' || event.key.toLowerCase() === 's') {
        event.preventDefault();
        handleJudgeProbe('seen');
      } else if (
        event.key === 'ArrowRight' ||
        event.key === '2' ||
        event.key.toLowerCase() === 'n'
      ) {
        event.preventDefault();
        handleJudgeProbe('new');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleJudgeProbe, handleReadyNow, state.paused, state.phase]);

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
        const seenClusterIds = getSeenIds(GAME_ID);
        session.beginIfIdle((identity) => {
          applyAction({
            type: 'start-session',
            sessionId: identity.sessionId,
            startedAtMs: identity.startedAtMs,
            nowMs: clock.now(),
            seed,
            seenClusterIds,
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
  const studyProgress =
    currentRound && currentRound.studyMs > 0
      ? Math.max(0, Math.min(1, state.studyRemainingMs / currentRound.studyMs))
      : 0;
  const probeProgress =
    currentRound && currentRound.probes.length > 0
      ? Math.max(0, Math.min(1, state.probeIndex / currentRound.probes.length))
      : 0;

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
        <ScrollRecallTutorial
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
                    backgroundColor: t.domains.memory.soft,
                    borderColor: t.domains.memory.softBorder,
                  },
                ]}>
                <Sparkles size={13} color={t.domains.memory.softText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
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

          {state.phase === 'study' ? (
            <View style={styles.phaseStack}>
              {/* Study countdown bar */}
              <View
                testID={testId(GAME_ID, 'study-timer-bar')}
                style={[styles.timerTrack, { backgroundColor: t.track }]}>
                <View
                  style={[
                    styles.timerFill,
                    {
                      width: `${Math.round(studyProgress * 100)}%`,
                      backgroundColor:
                        studyProgress <= 0.25 ? t.coral : t.domains.memory.accent,
                    },
                  ]}
                />
              </View>

              <Animated.View style={{ transform: [{ scale: cardScale }] }}>
                <BlossomStudyScroll
                  words={currentRound.studyWords}
                  scrollTestID={testId(GAME_ID, 'study-scroll')}
                  wordTestIdPrefix="study-word"
                  t={t}
                />
              </Animated.View>

              <Pressable
                testID={testId(GAME_ID, 'ready-now')}
                accessibilityRole="button"
                accessibilityLabel="Ready Now"
                disabled={state.paused}
                onPress={handleReadyNow}
                style={[
                  styles.primaryCta,
                  {
                    backgroundColor: t.domains.memory.accent,
                    borderColor: hexAlpha('#FFFFFF', 0.25),
                    borderBottomColor: t.domains.memory.lip,
                  },
                ]}>
                <Text
                  style={[
                    styles.primaryCtaText,
                    { color: t.domains.memory.onAccent, fontFamily: BrioFonts.display },
                  ]}>
                  Ready Now
                </Text>
                <ArrowRight size={18} color={t.domains.memory.onAccent} strokeWidth={2.8} />
              </Pressable>
            </View>
          ) : null}

          {state.phase === 'probe' && currentProbe !== null ? (
            <View style={styles.phaseStack}>
              {/* Probe progress bar */}
              <View
                testID={testId(GAME_ID, 'probe-progress-bar')}
                style={[styles.timerTrack, { backgroundColor: t.track }]}>
                <View
                  style={[
                    styles.timerFill,
                    {
                      width: `${Math.round(probeProgress * 100)}%`,
                      backgroundColor: t.domains.memory.accent,
                    },
                  ]}
                />
              </View>

              <Animated.View
                style={{
                  transform: [{ scale: cardScale }, { translateX: shakeX }],
                }}>
                <BlossomProbeCard
                  word={currentProbe.word}
                  probeNumber={state.probeIndex + 1}
                  totalProbes={currentRound.probes.length}
                  lastFeedback={state.lastProbeFeedback}
                  cardTestID={testId(GAME_ID, 'probe-card')}
                  wordTestID={testId(GAME_ID, 'probe-word')}
                  t={t}
                />
              </Animated.View>

              <View style={styles.paddleRow} testID={testId(GAME_ID, 'judgment-row')}>
                <JudgmentPaddle
                  judgment="seen"
                  onSelect={handleJudgeProbe}
                  disabled={state.paused}
                  reducedMotion={reducedMotion}
                  buttonTestID={testId(GAME_ID, 'btn-seen')}
                  t={t}
                />
                <JudgmentPaddle
                  judgment="new"
                  onSelect={handleJudgeProbe}
                  disabled={state.paused}
                  reducedMotion={reducedMotion}
                  buttonTestID={testId(GAME_ID, 'btn-new')}
                  t={t}
                />
              </View>
            </View>
          ) : null}

          {state.phase === 'round-feedback' && state.lastRoundSummary !== null ? (
            <RoundSummaryCard
              summary={state.lastRoundSummary}
              totalRounds={state.config.rounds}
              isAdaptive={state.difficulty === 'adaptive'}
              onContinue={handleAdvanceRound}
              t={t}
            />
          ) : null}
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
            value={`${Math.round(summary.accuracy * 100)}% (${state.stats.correctCount}/${state.stats.probesPlayed})`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Hits"
            value={`${state.stats.hits}/${state.stats.hits + state.stats.misses}`}
            testID={testId(GAME_ID, 'result-hits')}
          />
          <StatRow
            label="Lures caught"
            value={`${state.stats.correctRejections}/${state.stats.correctRejections + state.stats.falseAlarms}`}
            testID={testId(GAME_ID, 'result-lures')}
          />
          {summary.semanticResistance !== null ? (
            <StatRow
              label="Semantic traps"
              value={`${Math.round(summary.semanticResistance * 100)}% (${state.stats.semanticLuresCorrect}/${state.stats.semanticLuresTotal})`}
              testID={testId(GAME_ID, 'result-semantic-resistance')}
            />
          ) : null}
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
  phaseStack: {
    gap: 12,
  },
  tutorialColumn: {
    width: '100%',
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
  scrollCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 12,
  },
  scrollCardCompact: {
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
  scrollTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  scrollHeaderBadge: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  wordGrid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 9,
    paddingVertical: 4,
  },
  wordTile: {
    minWidth: '45%',
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: 14,
    borderWidth: 1.25,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordTileCompact: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  wordTileText: {
    fontSize: 25,
    lineHeight: 30,
    textAlign: 'center',
  },
  wordTileTextCompact: {
    fontSize: 22,
    lineHeight: 26,
  },
  probeHeaderRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  probeCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  probeCountText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    fontVariant: ['tabular-nums'],
  },
  probeFeedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '58%',
  },
  probeFeedbackText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  probeWordWrap: {
    paddingVertical: 20,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  probeWordText: {
    fontSize: 42,
    lineHeight: 48,
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  probeWordTextCompact: {
    fontSize: 34,
    lineHeight: 40,
  },
  paddleRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 12,
  },
  paddleTouchWrap: {
    flex: 1,
    minHeight: 60,
  },
  paddleFace: {
    width: '100%',
    minHeight: 60,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  paddleLabel: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  primaryCta: {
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
    gap: 8,
  },
  primaryCtaText: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  roundSummaryCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 16,
    alignItems: 'center',
    gap: 14,
  },
  roundOutcomePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  roundOutcomeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
    fontVariant: ['tabular-nums'],
  },
  roundMetricsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  roundMetricTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 3,
  },
  roundMetricValue: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  roundMetricLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  adaptiveShiftPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  adaptiveShiftText: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
});
