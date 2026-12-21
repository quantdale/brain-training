/**
 * MirrorMosaicScreen — Spatial reflection & architectural symmetry game.
 *
 * Inspired by Monument Valley's Escher Citadel reflections: players study a
 * luminous cobalt-and-gold mosaic on one side of a glowing golden mirror axis
 * and illuminate the exact reflected coordinates on the opposing carved stone
 * courtyard before it seals.
 */
import { Sparkles } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { ShinyProgressBar } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameSession,
  useGameTimeout,
  type GameHostView,
  type GameResultsPersistState,
} from '@/components/game-host';
import {
  challengeRatingForDifficulty,
  clamp01,
  persistStudioGameSession,
} from '@/components/game-host/studio-persist';
import {
  GameButton,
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
  type TutorialStore,
} from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  WRONG_TAP_PENALTY,
  adaptiveChallengeRatingForTier,
  cellKey,
  computeAccuracyPercent,
  computeNormalizedResult,
  createEmptyMetrics,
  generateMirrorPuzzle,
  getDifficultyConfig,
  nextAdaptiveTier,
  scoreCorrectTile,
  scoreRoundClear,
  type CellKey,
  type MirrorAxis,
  type MirrorMosaicSessionMetrics,
  type MirrorPuzzle,
  type TileTone,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TIMER_POLL_MS = 50;
const ROUND_CLEAR_HOLD_MS = 760;
const ROUND_TIMEOUT_HOLD_MS = 1050;
const WRONG_FLASH_MS = 380;

// Architectural Escher Citadel palette
const PALETTE = {
  goldBeam: '#FFD166',
  goldBeamGlow: 'rgba(255, 209, 102, 0.28)',
  goldCore: '#FFF5D6',
  cobaltFace: '#4E5ED1',
  cobaltLip: '#313E9E',
  cobaltRim: '#91A1FF',
  goldTileFace: '#E2A622',
  goldTileLip: '#9E6E08',
  goldTileRim: '#FFE6A3',
  matchedFace: '#199E7A',
  matchedLip: '#0E6B52',
  matchedRim: '#62ECC7',
  matchedRing: '#4E5ED1',
  wrongFace: '#DE4B60',
  wrongLip: '#9E2638',
  wrongRim: '#FF9EAA',
} as const;

type GamePhase = 'intro' | 'playing' | 'results';
type RoundStatus = 'active' | 'cleared' | 'timeout';

export interface MirrorMosaicScreenProps extends GameScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  readonly clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  readonly tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  readonly sessionSeed?: string | number;
  /** Optional preselected difficulty level. */
  readonly initialDifficulty?: DifficultyLevel;
  /** Optional instant-start flag (skips intro when tutorial is not open). */
  readonly skipIntro?: boolean;
}

/** Sculpted diamond inlay shared by lit reference tiles and matched mirror tiles. */
function DiamondInlay({
  color,
  coreColor,
  size,
}: {
  readonly color: string;
  readonly coreColor: string;
  readonly size: number;
}) {
  const outer = Math.max(8, Math.round(size * 0.34));
  const inner = Math.max(4, Math.round(outer * 0.44));
  return (
    <View
      style={[
        styles.diamondOuter,
        {
          width: outer,
          height: outer,
          borderRadius: Math.max(2, Math.round(outer * 0.2)),
          backgroundColor: color,
          pointerEvents: 'none',
        },
      ]}>
      <View
        style={[
          styles.diamondCore,
          {
            width: inner,
            height: inner,
            borderRadius: 2,
            backgroundColor: coreColor,
          },
        ]}
      />
    </View>
  );
}

/** Glowing golden mirror axis divider between reference and interactive courtyards. */
function GoldenMirrorBeam({ axis }: { readonly axis: MirrorAxis }) {
  const isVertical = axis === 'vertical';
  return (
    <View
      accessible={false}
      style={[
        isVertical ? styles.beamWrapVertical : styles.beamWrapHorizontal,
        { pointerEvents: 'none' },
      ]}>
      <View
        style={[
          isVertical ? styles.beamGlowVertical : styles.beamGlowHorizontal,
          { backgroundColor: PALETTE.goldBeamGlow },
        ]}
      />
      <View
        style={[
          isVertical ? styles.beamRodVertical : styles.beamRodHorizontal,
          { backgroundColor: PALETTE.goldBeam },
        ]}
      />
      <View style={styles.beamJewel}>
        <View style={styles.beamJewelInner} />
      </View>
    </View>
  );
}

/** Compact geometric mirror-axis emblem for the courtyard badge. */
function AxisGlyph({ axis, color }: { readonly axis: MirrorAxis; readonly color: string }) {
  return (
    <View style={[styles.axisGlyph, { pointerEvents: 'none' }]}>
      {axis === 'vertical' ? (
        <View style={styles.axisGlyphRow}>
          <View style={[styles.axisGlyphHalf, { backgroundColor: PALETTE.cobaltFace }]} />
          <View style={[styles.axisGlyphLineV, { backgroundColor: color }]} />
          <View
            style={[
              styles.axisGlyphHalf,
              { backgroundColor: 'transparent', borderColor: PALETTE.cobaltFace, borderWidth: 1.5 },
            ]}
          />
        </View>
      ) : (
        <View style={styles.axisGlyphCol}>
          <View style={[styles.axisGlyphBar, { backgroundColor: PALETTE.cobaltFace }]} />
          <View style={[styles.axisGlyphLineH, { backgroundColor: color }]} />
          <View
            style={[
              styles.axisGlyphBar,
              { backgroundColor: 'transparent', borderColor: PALETTE.cobaltFace, borderWidth: 1.5 },
            ]}
          />
        </View>
      )}
    </View>
  );
}

/** 1-step interactive 2x2 reflection tutorial rendered inside shared `<TutorialFrame>`. */
function MirrorMosaicTutorial({
  onCompleteAndPlay,
  onSkip,
}: {
  readonly onCompleteAndPlay: () => void;
  readonly onSkip: () => void;
}) {
  const t = useBrioTheme();
  const [solved, setSolved] = useState(false);
  const [wrongRow, setWrongRow] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<TutorialFeedback | null>(null);

  const handleTutorialTap = useCallback(
    (row: number) => {
      if (solved) return;
      if (row === 0) {
        setSolved(true);
        setWrongRow(null);
        liveAudioHaptics.feedback('success');
        setFeedback({
          status: 'correct',
          message:
            'Perfect reflection! Every glowing tile mirrors symmetrically across the golden axis.',
          actionLabel: 'Start Playing',
          onAction: onCompleteAndPlay,
        });
      } else {
        setWrongRow(row);
        liveAudioHaptics.feedback('wrong');
        setFeedback({
          status: 'wrong',
          message: 'Mirror the glowing top-left stone straight across to the top-right cell.',
        });
      }
    },
    [onCompleteAndPlay, solved],
  );

  const tileSize = 62;
  const stoneFace = t.dark ? '#1C2A58' : '#FFFDF8';
  const recessedFace = t.dark ? 'rgba(18, 28, 60, 0.72)' : 'rgba(232, 220, 203, 0.86)';

  return (
    <TutorialFrame gameId={GAME_ID} feedback={feedback} onSkip={onSkip}>
      <Text
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        Tap the reflected stone across the golden mirror axis.
      </Text>

      <View
        style={[
          styles.courtyardTray,
          styles.tutorialTray,
          {
            backgroundColor: t.surfaceAlt,
            borderColor: solved ? PALETTE.goldBeam : t.border,
            borderBottomColor: solved ? PALETTE.matchedLip : t.cardLip,
          },
        ]}>
        <View style={styles.tutorialAxisLabelRow}>
          <AxisGlyph axis="vertical" color={PALETTE.goldBeam} />
          <Text
            style={[
              styles.axisBadgeText,
              { color: t.ink, fontFamily: BrioFonts.monoBold },
            ]}>
            VERTICAL MIRROR
          </Text>
        </View>

        <View style={styles.splitRow}>
          {/* Reference column */}
          <View style={styles.gridCol}>
            <View
              testID={testId(GAME_ID, 'tutorial-ref-0-0')}
              style={[
                styles.stoneTile,
                {
                  width: tileSize,
                  height: tileSize,
                  backgroundColor: PALETTE.cobaltFace,
                  borderColor: PALETTE.cobaltRim,
                  borderBottomColor: PALETTE.cobaltLip,
                },
              ]}>
              <DiamondInlay
                color={PALETTE.goldBeam}
                coreColor={PALETTE.goldCore}
                size={tileSize}
              />
            </View>
            <View
              testID={testId(GAME_ID, 'tutorial-ref-1-0')}
              style={[
                styles.stoneTile,
                styles.recessedTile,
                {
                  width: tileSize,
                  height: tileSize,
                  backgroundColor: recessedFace,
                  borderColor: t.border,
                },
              ]}
            />
          </View>

          <GoldenMirrorBeam axis="vertical" />

          {/* Interactive mirror column */}
          <View style={styles.gridCol}>
            <Pressable
              testID={testId(GAME_ID, 'tutorial-cell-0-1')}
              accessibilityRole="button"
              accessibilityLabel="Top-right mirror stone"
              onPress={() => handleTutorialTap(0)}
              style={({ pressed }) => [
                styles.stoneTile,
                {
                  width: tileSize,
                  height: tileSize,
                  backgroundColor: solved ? PALETTE.matchedFace : stoneFace,
                  borderColor: solved ? PALETTE.matchedRim : t.border,
                  borderBottomColor: solved ? PALETTE.matchedLip : t.cardLip,
                  transform: [{ translateY: pressed && !solved ? 2 : 0 }],
                },
              ]}>
              {solved ? (
                <DiamondInlay
                  color={PALETTE.goldBeam}
                  coreColor={PALETTE.goldCore}
                  size={tileSize}
                />
              ) : (
                <View
                  style={[
                    styles.stoneDot,
                    { backgroundColor: t.dark ? 'rgba(182, 204, 255, 0.24)' : 'rgba(120, 102, 82, 0.24)' },
                  ]}
                />
              )}
            </Pressable>

            <Pressable
              testID={testId(GAME_ID, 'tutorial-cell-1-1')}
              accessibilityRole="button"
              accessibilityLabel="Bottom-right mirror stone"
              onPress={() => handleTutorialTap(1)}
              style={({ pressed }) => [
                styles.stoneTile,
                {
                  width: tileSize,
                  height: tileSize,
                  backgroundColor: wrongRow === 1 ? PALETTE.wrongFace : stoneFace,
                  borderColor: wrongRow === 1 ? PALETTE.wrongRim : t.border,
                  borderBottomColor: wrongRow === 1 ? PALETTE.wrongLip : t.cardLip,
                  transform: [{ translateY: pressed ? 2 : 0 }],
                },
              ]}>
              <View
                style={[
                  styles.stoneDot,
                  {
                    backgroundColor:
                      wrongRow === 1
                        ? 'rgba(255, 255, 255, 0.5)'
                        : t.dark
                          ? 'rgba(182, 204, 255, 0.24)'
                          : 'rgba(120, 102, 82, 0.24)',
                  },
                ]}
              />
            </Pressable>
          </View>
        </View>
      </View>
    </TutorialFrame>
  );
}

export default function MirrorMosaicScreen(props: MirrorMosaicScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    initialDifficulty,
    skipIntro = false,
  } = props;

  const t = useBrioTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const goBack = useSafeBack('/games');

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [difficulty, setDifficulty] = useState<DifficultyLevel>(initialDifficulty ?? 'normal');
  const [prevInitialDifficulty, setPrevInitialDifficulty] = useState(initialDifficulty);
  const [phase, setPhase] = useState<GamePhase>('intro');
  if (initialDifficulty !== prevInitialDifficulty) {
    setPrevInitialDifficulty(initialDifficulty);
    if (initialDifficulty !== undefined && phase === 'intro') {
      setDifficulty(initialDifficulty);
    }
  }
  const [paused, setPaused] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => tutorial.shouldShowTutorial(GAME_ID));

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [seed, setSeed] = useState<string>('');
  const [roundIndex, setRoundIndex] = useState(0);
  const [adaptiveTier, setAdaptiveTier] = useState(0);
  const [puzzle, setPuzzle] = useState<MirrorPuzzle | null>(null);
  const [matchedKeys, setMatchedKeys] = useState<ReadonlySet<CellKey>>(() => new Set());
  const [wrongFlashKey, setWrongFlashKey] = useState<CellKey | null>(null);
  const [roundStatus, setRoundStatus] = useState<RoundStatus>('active');
  const [roundMistakes, setRoundMistakes] = useState(0);
  const [roundBonusPoints, setRoundBonusPoints] = useState(0);
  const [remainingMs, setRemainingMs] = useState(0);
  const [streak, setStreak] = useState(0);
  const [metrics, setMetrics] = useState<MirrorMosaicSessionMetrics>(() => createEmptyMetrics(10));
  const [forced, setForced] = useState(false);
  const [forcedNormalized, setForcedNormalized] = useState<number | null>(null);
  const [persistState, setPersistState] = useState<GameResultsPersistState>('idle');
  const [persistError, setPersistError] = useState<string | null>(null);
  const [reward, setReward] = useState<{ xp: number; coins: number } | undefined>(undefined);

  // Refs for synchronous timing & race-free guards
  const phaseRef = useRef<GamePhase>(phase);
  const pausedRef = useRef<boolean>(paused);
  const roundStatusRef = useRef<RoundStatus>(roundStatus);
  const roundStartActiveMsRef = useRef<number>(0);
  const roundResolvedRef = useRef<boolean>(false);
  const wrongFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipIntroAppliedRef = useRef<boolean>(false);

  // Subtle animations (all using USE_NATIVE_DRIVER)
  const [shakeX] = useState(() => new Animated.Value(0));
  const [clearPulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    phaseRef.current = phase;
    pausedRef.current = paused;
    roundStatusRef.current = roundStatus;
  });

  useEffect(() => {
    return () => {
      if (wrongFlashTimerRef.current !== null) {
        clearTimeout(wrongFlashTimerRef.current);
      }
    };
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => phaseRef.current === 'playing' && !pausedRef.current,
    onPause: () => setPaused(true),
  });

  const triggerShake = useCallback(() => {
    if (prefersReducedMotion) return;
    shakeX.setValue(0);
    Animated.sequence([
      Animated.timing(shakeX, {
        toValue: -6,
        duration: 45,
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
        toValue: -3,
        duration: 50,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: 0,
        duration: 55,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  }, [prefersReducedMotion, shakeX]);

  const triggerSymmetryPulse = useCallback(() => {
    if (prefersReducedMotion) return;
    clearPulse.setValue(1);
    Animated.sequence([
      Animated.spring(clearPulse, {
        toValue: 1.028,
        stiffness: 420,
        damping: 18,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.spring(clearPulse, {
        toValue: 1,
        stiffness: 340,
        damping: 22,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start();
  }, [clearPulse, prefersReducedMotion]);

  const clearWrongFlashTimer = useCallback(() => {
    if (wrongFlashTimerRef.current !== null) {
      clearTimeout(wrongFlashTimerRef.current);
      wrongFlashTimerRef.current = null;
    }
  }, []);

  const loadRound = useCallback(
    (
      activeSeed: string,
      level: DifficultyLevel,
      nextIndex: number,
      nextTier: number,
    ) => {
      clearWrongFlashTimer();
      const nextPuzzle = generateMirrorPuzzle(activeSeed, level, nextIndex, nextTier);
      roundStartActiveMsRef.current = session.elapsedMs();
      roundResolvedRef.current = false;

      setRoundIndex(nextIndex);
      setAdaptiveTier(nextTier);
      setPuzzle(nextPuzzle);
      setMatchedKeys(new Set());
      setWrongFlashKey(null);
      setRoundStatus('active');
      setRoundMistakes(0);
      setRoundBonusPoints(0);
      setRemainingMs(nextPuzzle.timeLimitMs);
      setMetrics((prev) => ({
        ...prev,
        highestTierReached: Math.max(prev.highestTierReached, nextPuzzle.tier),
        verticalRounds: prev.verticalRounds + (nextPuzzle.axis === 'vertical' ? 1 : 0),
        horizontalRounds: prev.horizontalRounds + (nextPuzzle.axis === 'horizontal' ? 1 : 0),
      }));
    },
    [clearWrongFlashTimer, session],
  );

  const startNewSession = useCallback(
    (levelOverride?: DifficultyLevel) => {
      const activeLevel = levelOverride ?? difficulty;
      const started = session.beginIfIdle((identity) => {
        const resolvedSeed = resolveSessionSeed(sessionSeed);
        const config = getDifficultyConfig(activeLevel);

        clearWrongFlashTimer();
        setDifficulty(activeLevel);
        setSessionId(identity.sessionId);
        setStartedAtMs(identity.startedAtMs);
        setSeed(resolvedSeed);
        setPaused(false);
        setTutorialOpen(false);
        setForced(false);
        setForcedNormalized(null);
        setPersistState('idle');
        setPersistError(null);
        setReward(undefined);
        setStreak(0);
        setPhase('playing');

        const firstPuzzle = generateMirrorPuzzle(resolvedSeed, activeLevel, 0, 0);
        roundStartActiveMsRef.current = 0;
        roundResolvedRef.current = false;
        setRoundIndex(0);
        setAdaptiveTier(0);
        setPuzzle(firstPuzzle);
        setMatchedKeys(new Set());
        setWrongFlashKey(null);
        setRoundStatus('active');
        setRoundMistakes(0);
        setRoundBonusPoints(0);
        setRemainingMs(firstPuzzle.timeLimitMs);
        setMetrics({
          ...createEmptyMetrics(config.totalRounds),
          highestTierReached: firstPuzzle.tier,
          verticalRounds: firstPuzzle.axis === 'vertical' ? 1 : 0,
          horizontalRounds: firstPuzzle.axis === 'horizontal' ? 1 : 0,
        });
      });

      if (!started) return;
      liveAudioHaptics.feedback('tap');
    },
    [clearWrongFlashTimer, difficulty, session, sessionSeed],
  );

  // Support direct `skipIntro` prop when tutorial is already complete.
  useEffect(() => {
    if (!skipIntro || skipIntroAppliedRef.current || phase !== 'intro' || tutorialOpen) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || skipIntroAppliedRef.current || phaseRef.current !== 'intro') return;
      skipIntroAppliedRef.current = true;
      startNewSession();
    });
    return () => {
      cancelled = true;
    };
  }, [phase, skipIntro, startNewSession, tutorialOpen]);

  const handleRoundTimeout = useCallback(() => {
    if (roundResolvedRef.current || puzzle === null) return;
    roundResolvedRef.current = true;
    clearWrongFlashTimer();
    setWrongFlashKey(null);
    setRemainingMs(0);
    setRoundStatus('timeout');
    setStreak(0);
    liveAudioHaptics.feedback('failure');
  }, [clearWrongFlashTimer, puzzle]);

  // Pause-safe countdown driven by SessionLifecycle's active-only elapsed clock.
  useGameInterval(
    phase === 'playing' && roundStatus === 'active' && !paused && puzzle !== null,
    () => {
      if (puzzle === null || roundResolvedRef.current || session.status() !== 'active') return;
      const elapsedInRound = Math.max(0, session.elapsedMs() - roundStartActiveMsRef.current);
      const nextRemaining = Math.max(0, puzzle.timeLimitMs - elapsedInRound);
      setRemainingMs(nextRemaining);
      if (nextRemaining <= 0) {
        handleRoundTimeout();
      }
    },
    TIMER_POLL_MS,
  );

  const advanceAfterRound = useCallback(() => {
    if (phaseRef.current !== 'playing' || puzzle === null) return;
    const config = getDifficultyConfig(difficulty);
    const cleared = roundStatus === 'cleared';
    const remainingRatio =
      puzzle.timeLimitMs > 0 ? clamp01(remainingMs / puzzle.timeLimitMs) : 0;
    const nextTier =
      difficulty === 'adaptive'
        ? nextAdaptiveTier(adaptiveTier, cleared, roundMistakes === 0, remainingRatio)
        : adaptiveTier;

    const nextIndex = roundIndex + 1;
    if (nextIndex >= config.totalRounds) {
      if (difficulty === 'adaptive') {
        setAdaptiveTier(nextTier);
      }
      setPersistState('started');
      setPersistError(null);
      setPhase('results');
      return;
    }

    loadRound(seed, difficulty, nextIndex, nextTier);
  }, [
    adaptiveTier,
    difficulty,
    loadRound,
    puzzle,
    remainingMs,
    roundIndex,
    roundMistakes,
    roundStatus,
    seed,
  ]);

  // Pause-aware transition from `cleared` or `timeout` to the next courtyard.
  useGameTimeout(
    phase === 'playing' && (roundStatus === 'cleared' || roundStatus === 'timeout') && !paused,
    advanceAfterRound,
    roundStatus === 'cleared' ? ROUND_CLEAR_HOLD_MS : ROUND_TIMEOUT_HOLD_MS,
    `${sessionId ?? 'idle'}:${roundIndex}:${roundStatus}`,
  );

  const handleCellTap = useCallback(
    (row: number, col: number) => {
      if (
        phase !== 'playing' ||
        paused ||
        roundStatus !== 'active' ||
        puzzle === null ||
        roundResolvedRef.current
      ) {
        return;
      }

      const key = cellKey(row, col);

      // Tapping an already illuminated stone is a calm no-op.
      if (matchedKeys.has(key)) {
        return;
      }

      if (puzzle.targetKeys.has(key)) {
        const nextMatched = new Set(matchedKeys);
        nextMatched.add(key);
        const nextStreak = streak + 1;
        const tilePoints = scoreCorrectTile(nextStreak);
        const isComplete = nextMatched.size >= puzzle.targetKeys.size;

        setMatchedKeys(nextMatched);
        setStreak(nextStreak);

        if (isComplete) {
          roundResolvedRef.current = true;
          clearWrongFlashTimer();
          setWrongFlashKey(null);
          const elapsedInRound = Math.max(0, session.elapsedMs() - roundStartActiveMsRef.current);
          const liveRemaining = Math.max(0, puzzle.timeLimitMs - elapsedInRound);
          const flawless = roundMistakes === 0;
          const bonus = scoreRoundClear(liveRemaining, puzzle.timeLimitMs, flawless);
          const remainingRatio =
            puzzle.timeLimitMs > 0 ? clamp01(liveRemaining / puzzle.timeLimitMs) : 0;

          setRemainingMs(liveRemaining);
          setRoundBonusPoints(bonus);
          setRoundStatus('cleared');
          setMetrics((prev) => ({
            ...prev,
            roundsCleared: prev.roundsCleared + 1,
            flawlessRounds: prev.flawlessRounds + (flawless ? 1 : 0),
            correctTaps: prev.correctTaps + 1,
            score: prev.score + tilePoints + bonus,
            bestStreak: Math.max(prev.bestStreak, nextStreak),
            remainingRatioSum: prev.remainingRatioSum + remainingRatio,
            clearTimeSumMs: prev.clearTimeSumMs + elapsedInRound,
          }));
          liveAudioHaptics.feedback('success');
          triggerSymmetryPulse();
        } else {
          setMetrics((prev) => ({
            ...prev,
            correctTaps: prev.correctTaps + 1,
            score: prev.score + tilePoints,
            bestStreak: Math.max(prev.bestStreak, nextStreak),
          }));
          liveAudioHaptics.feedback('correct');
        }
      } else {
        // Wrong tile: flash coral + subtle shake without locking out the player.
        clearWrongFlashTimer();
        setWrongFlashKey(key);
        setStreak(0);
        setRoundMistakes((prev) => prev + 1);
        setMetrics((prev) => ({
          ...prev,
          wrongTaps: prev.wrongTaps + 1,
          score: Math.max(0, prev.score - WRONG_TAP_PENALTY),
        }));
        liveAudioHaptics.feedback('wrong');
        triggerShake();

        wrongFlashTimerRef.current = setTimeout(() => {
          wrongFlashTimerRef.current = null;
          setWrongFlashKey(null);
        }, WRONG_FLASH_MS);
      }
    },
    [
      clearWrongFlashTimer,
      matchedKeys,
      paused,
      phase,
      puzzle,
      roundMistakes,
      roundStatus,
      session,
      streak,
      triggerShake,
      triggerSymmetryPulse,
    ],
  );

  // ---- Finalize & persist session once when entering `results`.
  const normalizedResult = useMemo(() => {
    if (forcedNormalized !== null) return clamp01(forcedNormalized);
    return computeNormalizedResult(metrics);
  }, [forcedNormalized, metrics]);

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
    const wall = session.completionWallClock(startedAtMs);
    const config = getDifficultyConfig(difficulty);
    const accuracyPct = computeAccuracyPercent(metrics.correctTaps, metrics.wrongTaps);
    const avgClearMs =
      metrics.roundsCleared > 0
        ? Math.round(metrics.clearTimeSumMs / metrics.roundsCleared)
        : 0;
    const challengeRating =
      difficulty === 'adaptive'
        ? adaptiveChallengeRatingForTier(adaptiveTier)
        : challengeRatingForDifficulty(difficulty);
    const finalNormalized =
      forcedNormalized !== null ? clamp01(forcedNormalized) : computeNormalizedResult(metrics);
    const targetSessionId = sessionId;

    void persistStudioGameSession({
      sessionId: targetSessionId,
      gameId: GAME_ID,
      gameVersion: GAME_VERSION,
      generatorVersion: GENERATOR_VERSION,
      scoringVersion: SCORING_VERSION,
      difficulty,
      challengeRating,
      difficultyParams: {
        totalRounds: config.totalRounds,
        supportsHorizontal: config.supportsHorizontal,
        twoTone: config.twoTone,
        baseTimeLimitMs: config.baseTimeLimitMs,
        highestTierReached: metrics.highestTierReached,
        ...(difficulty === 'adaptive' ? { settledAdaptiveTier: adaptiveTier } : {}),
      },
      seed,
      normalizedResult: finalNormalized,
      rawMetrics: {
        score: metrics.score,
        totalRounds: metrics.totalRounds,
        roundsCleared: metrics.roundsCleared,
        flawlessRounds: metrics.flawlessRounds,
        correctTaps: metrics.correctTaps,
        wrongTaps: metrics.wrongTaps,
        accuracyPercent: accuracyPct,
        bestStreak: metrics.bestStreak,
        averageClearMs: avgClearMs,
        verticalRounds: metrics.verticalRounds,
        horizontalRounds: metrics.horizontalRounds,
        forced,
      },
      startedAtMs: wall.startedAtMs,
      completedAtMs: wall.completedAtMs,
      activeDurationMs,
      pausedDurationMs,
    }, props.persistSession).then((outcome) => {
      if (!session.isCurrentSession(targetSessionId)) return;
      if (outcome.ok) {
        setPersistState('succeeded');
        setReward({ xp: outcome.xp, coins: outcome.coins });
      } else {
        setPersistState('failed');
        setPersistError(outcome.error ?? 'Unknown error');
      }
    });
  }, [props.persistSession, adaptiveTier, difficulty, forced, forcedNormalized, metrics, phase, seed, session, sessionId, startedAtMs]);

  // ---- Dev-only QA force hooks
  const ensureSessionForQa = useCallback(() => {
    if (sessionId !== null && startedAtMs !== null && phase === 'playing') {
      return;
    }
    const resolvedSeed = seed || resolveSessionSeed(sessionSeed);
    const config = getDifficultyConfig(difficulty);
    session.beginIfIdle((identity) => {
      setSessionId(identity.sessionId);
      setStartedAtMs(identity.startedAtMs);
      setSeed(resolvedSeed);
      setMetrics(createEmptyMetrics(config.totalRounds));
    });
  }, [difficulty, phase, seed, session, sessionId, sessionSeed, startedAtMs]);

  const handleForceWin = useCallback(() => {
    assertDevOnly();
    clearWrongFlashTimer();
    ensureSessionForQa();
    const config = getDifficultyConfig(difficulty);
    setPaused(false);
    setTutorialOpen(false);
    if (difficulty === 'adaptive') {
      setAdaptiveTier(4);
    }
    setForced(true);
    setForcedNormalized(0.96);
    setMetrics((prev) => ({
      ...prev,
      totalRounds: config.totalRounds,
      roundsCleared: config.totalRounds,
      flawlessRounds: config.totalRounds,
      correctTaps: Math.max(prev.correctTaps, config.totalRounds * 4),
      score: Math.max(prev.score, config.totalRounds * 240),
      bestStreak: Math.max(prev.bestStreak, config.totalRounds * 4),
      remainingRatioSum: config.totalRounds * 0.72,
      clearTimeSumMs: config.totalRounds * 3800,
    }));
    setPersistState('started');
    setPersistError(null);
    setPhase('results');
  }, [clearWrongFlashTimer, difficulty, ensureSessionForQa]);

  const handleForceLose = useCallback(() => {
    assertDevOnly();
    clearWrongFlashTimer();
    ensureSessionForQa();
    const config = getDifficultyConfig(difficulty);
    setPaused(false);
    setTutorialOpen(false);
    if (difficulty === 'adaptive') {
      setAdaptiveTier(0);
    }
    setForced(true);
    setForcedNormalized(0.12);
    setMetrics((prev) => ({
      ...prev,
      totalRounds: config.totalRounds,
      roundsCleared: 0,
      wrongTaps: Math.max(prev.wrongTaps, 6),
    }));
    setPersistState('started');
    setPersistError(null);
    setPhase('results');
  }, [clearWrongFlashTimer, difficulty, ensureSessionForQa]);

  const handleForceTimeout = useCallback(() => {
    assertDevOnly();
    if (phaseRef.current !== 'playing' || roundStatusRef.current !== 'active') return;
    handleRoundTimeout();
  }, [handleRoundTimeout]);

  // ---- Navigation & Host callbacks
  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      setPaused(false);
    }
  }, [session]);

  const handleQuit = useCallback(() => {
    clearWrongFlashTimer();
    session.abandonIfActive();
    setPaused(false);
    goBack();
  }, [clearWrongFlashTimer, goBack, session]);

  const handleRestart = useCallback(() => {
    startNewSession();
  }, [startNewSession]);

  const handleOpenHelp = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    setTutorialOpen(true);
  }, [tutorial]);

  const handleSkipTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    setTutorialOpen(false);
  }, [tutorial]);

  const handleCompleteTutorialAndPlay = useCallback(() => {
    tutorial.complete(GAME_ID);
    setTutorialOpen(false);
    startNewSession();
  }, [startNewSession, tutorial]);

  const config = getDifficultyConfig(difficulty);
  const hostView: GameHostView =
    phase === 'intro' ? 'intro' : phase === 'playing' ? 'session' : 'results';

  // ---- Responsive tile geometry for 4x4, 6x4, and 6x6 courtyards
  const tileLayout = useMemo(() => {
    if (puzzle === null) return { tileSize: 56, gap: 7, isDense: false };
    const { rows, cols, axis } = puzzle;
    const isDense = cols >= 6 || rows >= 6;
    const gap = isDense ? 6 : 7;
    // Beam width (18) + two split gaps (4*2) replace one inter-tile gap along the mirror axis.
    const beamSpan = 26;
    const maxBoardW = Math.min(Math.max(296, windowWidth - (isDense ? 44 : 72)), 368);
    const maxBoardH = Math.min(Math.max(288, windowHeight * 0.48), 368);

    const colGaps = axis === 'vertical' ? Math.max(0, cols - 2) : Math.max(0, cols - 1);
    const rowGaps = axis === 'horizontal' ? Math.max(0, rows - 2) : Math.max(0, rows - 1);
    const widthBudget = maxBoardW - (axis === 'vertical' ? beamSpan : 0) - colGaps * gap;
    const heightBudget = maxBoardH - (axis === 'horizontal' ? beamSpan : 0) - rowGaps * gap;

    const size = Math.max(
      36,
      Math.min(62, Math.floor(widthBudget / cols), Math.floor(heightBudget / rows)),
    );
    return { tileSize: size, gap, isDense };
  }, [puzzle, windowHeight, windowWidth]);

  // ---- Timer visuals
  const timeFraction =
    puzzle && puzzle.timeLimitMs > 0 ? clamp01(remainingMs / puzzle.timeLimitMs) : 0;
  const secondsLabel = `${(remainingMs / 1000).toFixed(1)}s`;
  const timerAccent =
    roundStatus === 'cleared'
      ? t.mint
      : remainingMs <= 2500 || roundStatus === 'timeout'
        ? t.coral
        : remainingMs <= 5000
          ? t.amber
          : PALETTE.cobaltFace;

  const stoneFace = t.dark ? '#1C2A58' : '#FFFDF8';
  const stoneBorder = t.dark ? 'rgba(168, 200, 255, 0.24)' : 'rgba(204, 182, 156, 0.85)';
  const stoneLip = t.dark ? '#0B122C' : '#D4BEA4';
  const recessedFace = t.dark ? 'rgba(18, 28, 60, 0.72)' : 'rgba(232, 220, 203, 0.86)';
  const stoneDotColor = t.dark ? 'rgba(182, 204, 255, 0.22)' : 'rgba(120, 102, 82, 0.22)';

  const renderReferenceTile = (row: number, col: number) => {
    if (puzzle === null) return null;
    const key = cellKey(row, col);
    const isLit = puzzle.referenceKeys.has(key);
    const tone: TileTone = puzzle.cellTones[key] ?? 'cobalt';
    const isGold = tone === 'gold';
    const { tileSize } = tileLayout;
    const radius = tileSize >= 52 ? 12 : 9;

    if (!isLit) {
      return (
        <View
          key={key}
          testID={testId(GAME_ID, `ref-${row}-${col}`)}
          style={[
            styles.stoneTile,
            styles.recessedTile,
            {
              width: tileSize,
              height: tileSize,
              borderRadius: radius,
              backgroundColor: recessedFace,
              borderColor: t.border,
            },
          ]}
        />
      );
    }

    return (
      <View
        key={key}
        testID={testId(GAME_ID, `ref-${row}-${col}`)}
        accessibilityLabel={`Lit reference tile row ${row + 1} column ${col + 1}`}
        style={[
          styles.stoneTile,
          {
            width: tileSize,
            height: tileSize,
            borderRadius: radius,
            backgroundColor: isGold ? PALETTE.goldTileFace : PALETTE.cobaltFace,
            borderColor: isGold ? PALETTE.goldTileRim : PALETTE.cobaltRim,
            borderBottomColor: isGold ? PALETTE.goldTileLip : PALETTE.cobaltLip,
          },
        ]}>
        <DiamondInlay
          color={isGold ? PALETTE.cobaltLip : PALETTE.goldBeam}
          coreColor={isGold ? PALETTE.cobaltRim : PALETTE.goldCore}
          size={tileSize}
        />
      </View>
    );
  };

  const renderInteractiveTile = (row: number, col: number) => {
    if (puzzle === null) return null;
    const key = cellKey(row, col);
    const isMatched = matchedKeys.has(key);
    const isWrongFlash = wrongFlashKey === key;
    const isMissedReveal =
      roundStatus === 'timeout' && puzzle.targetKeys.has(key) && !isMatched;
    const tone: TileTone = puzzle.cellTones[key] ?? 'cobalt';
    const isGold = tone === 'gold';
    const { tileSize } = tileLayout;
    const radius = tileSize >= 52 ? 12 : 9;

    const bgColor = isWrongFlash
      ? PALETTE.wrongFace
      : isMatched
        ? isGold
          ? PALETTE.goldTileFace
          : PALETTE.matchedFace
        : isMissedReveal
          ? hexAlpha(PALETTE.goldBeam, t.dark ? 0.34 : 0.42)
          : stoneFace;

    const borderColor = isWrongFlash
      ? PALETTE.wrongRim
      : isMatched
        ? isGold
          ? PALETTE.goldTileRim
          : PALETTE.matchedRim
        : isMissedReveal
          ? PALETTE.goldBeam
          : stoneBorder;

    const lipColor = isWrongFlash
      ? PALETTE.wrongLip
      : isMatched
        ? isGold
          ? PALETTE.goldTileLip
          : PALETTE.matchedLip
        : isMissedReveal
          ? PALETTE.goldTileLip
          : stoneLip;

    // Cap hitSlop at floor(gap / 2) so adjacent 6x6 courtyard cells can never overlap hit targets.
    const desiredPad = Math.max(0, Math.ceil((MIN_TOUCH_TARGET - tileSize) / 2));
    const maxNonOverlappingPad = Math.floor(tileLayout.gap / 2);
    const tileTouchPad = Math.min(desiredPad, maxNonOverlappingPad);

    return (
      <Pressable
        key={key}
        testID={testId(GAME_ID, `cell-${row}-${col}`)}
        hitSlop={tileTouchPad > 0 ? tileTouchPad : undefined}
        accessibilityRole="button"
        accessibilityLabel={`Mirror stone row ${row + 1} column ${col + 1}${isMatched ? ', illuminated' : ''}`}
        accessibilityState={{ selected: isMatched, disabled: roundStatus !== 'active' }}
        disabled={roundStatus !== 'active'}
        onPress={() => handleCellTap(row, col)}
        style={({ pressed }) => [
          styles.stoneTile,
          {
            width: tileSize,
            height: tileSize,
            borderRadius: radius,
            backgroundColor: bgColor,
            borderColor,
            borderBottomColor: lipColor,
            transform: [{ translateY: pressed && !isMatched && roundStatus === 'active' ? 2 : 0 }],
          },
        ]}>
        {isMatched ? (
          <View
            style={[
              styles.matchedHalo,
              {
                borderColor: isGold ? PALETTE.matchedRim : hexAlpha(PALETTE.matchedRing, 0.55),
                borderRadius: Math.max(4, radius - 3),
                pointerEvents: 'none',
              },
            ]}>
            <DiamondInlay
              color={isGold ? PALETTE.matchedFace : PALETTE.goldBeam}
              coreColor={PALETTE.goldCore}
              size={tileSize}
            />
          </View>
        ) : isMissedReveal ? (
          <DiamondInlay
            color={PALETTE.goldBeam}
            coreColor={PALETTE.goldCore}
            size={Math.round(tileSize * 0.85)}
          />
        ) : (
          <View
            style={[
              styles.stoneDot,
              {
                backgroundColor: isWrongFlash ? 'rgba(255, 255, 255, 0.55)' : stoneDotColor,
                pointerEvents: 'none',
              },
            ]}
          />
        )}
      </Pressable>
    );
  };

  const renderCourtyardBoard = () => {
    if (puzzle === null) return null;
    const { rows, cols, axis } = puzzle;
    const { gap } = tileLayout;

    if (axis === 'vertical') {
      const halfCols = cols / 2;
      const rowIndices = Array.from({ length: rows }, (_, i) => i);
      const leftColIndices = Array.from({ length: halfCols }, (_, i) => i);
      const rightColIndices = Array.from({ length: halfCols }, (_, i) => i + halfCols);

      return (
        <View style={styles.splitRow}>
          {/* Reference left half */}
          <View style={[styles.halfGrid, { gap }]}>
            {rowIndices.map((r) => (
              <View key={`ref-r-${r}`} style={[styles.gridRow, { gap }]}>
                {leftColIndices.map((c) => renderReferenceTile(r, c))}
              </View>
            ))}
          </View>

          <GoldenMirrorBeam axis="vertical" />

          {/* Interactive right half */}
          <View style={[styles.halfGrid, { gap }]}>
            {rowIndices.map((r) => (
              <View key={`int-r-${r}`} style={[styles.gridRow, { gap }]}>
                {rightColIndices.map((c) => renderInteractiveTile(r, c))}
              </View>
            ))}
          </View>
        </View>
      );
    }

    // Horizontal mirror: Top half reference | Golden horizontal beam | Bottom half interactive
    const halfRows = rows / 2;
    const topRowIndices = Array.from({ length: halfRows }, (_, i) => i);
    const bottomRowIndices = Array.from({ length: halfRows }, (_, i) => i + halfRows);
    const colIndices = Array.from({ length: cols }, (_, i) => i);

    return (
      <View style={styles.splitCol}>
        {/* Reference top half */}
        <View style={[styles.halfGrid, { gap }]}>
          {topRowIndices.map((r) => (
            <View key={`ref-r-${r}`} style={[styles.gridRow, { gap }]}>
              {colIndices.map((c) => renderReferenceTile(r, c))}
            </View>
          ))}
        </View>

        <GoldenMirrorBeam axis="horizontal" />

        {/* Interactive bottom half */}
        <View style={[styles.halfGrid, { gap }]}>
          {bottomRowIndices.map((r) => (
            <View key={`int-r-${r}`} style={[styles.gridRow, { gap }]}>
              {colIndices.map((c) => renderInteractiveTile(r, c))}
            </View>
          ))}
        </View>
      </View>
    );
  };

  const qaPanelNode = isDevBuild() ? (
    <QaPanelShell
      gameId={GAME_ID}
      onForceWin={handleForceWin}
      onForceLose={handleForceLose}
      extraActions={
        phase === 'playing' ? (
          <GameButton
            small
            variant="secondary"
            testID={testId(GAME_ID, 'force-timeout')}
            label="Force timeout"
            onPress={handleForceTimeout}
          />
        ) : undefined
      }
    />
  ) : null;

  const accuracyPct = computeAccuracyPercent(metrics.correctTaps, metrics.wrongTaps);
  const avgClearSeconds =
    metrics.roundsCleared > 0
      ? `${(metrics.clearTimeSumMs / metrics.roundsCleared / 1000).toFixed(1)}s`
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
      onHelp={handleOpenHelp}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      header={`Round ${Math.min(roundIndex + 1, config.totalRounds)} / ${config.totalRounds}`}
      score={String(metrics.score)}
      roundProgress={{
        value: roundIndex + (roundStatus === 'cleared' ? 1 : 0),
        total: config.totalRounds,
      }}
      rewardHint={config.rewardHint}
      qaPanel={qaPanelNode}
      tutorial={
        <MirrorMosaicTutorial
          onCompleteAndPlay={handleCompleteTutorialAndPlay}
          onSkip={handleSkipTutorial}
        />
      }
      tutorialOpen={tutorialOpen}
      interceptBack={phase === 'playing'}>
      {phase === 'playing' && puzzle !== null ? (
        <View style={styles.stageBody}>
          {/* Top instrument bar: Axis badge + Matched counter + Seal timer */}
          <View style={styles.hudRow}>
            <View
              testID={testId(GAME_ID, 'axis-badge')}
              style={[
                styles.axisBadge,
                {
                  backgroundColor: t.dark
                    ? 'rgba(255, 209, 102, 0.14)'
                    : 'rgba(255, 209, 102, 0.24)',
                  borderColor: hexAlpha(PALETTE.goldBeam, t.dark ? 0.52 : 0.78),
                },
              ]}>
              <AxisGlyph axis={puzzle.axis} color={PALETTE.goldBeam} />
              <Text
                numberOfLines={1}
                style={[
                  styles.axisBadgeText,
                  { color: t.ink, fontFamily: BrioFonts.monoBold },
                ]}>
                {puzzle.axis === 'vertical' ? 'VERTICAL MIRROR' : 'HORIZONTAL MIRROR'}
              </Text>
            </View>

            <View style={styles.hudRightGroup}>
              <View
                testID={testId(GAME_ID, 'remaining-tiles')}
                style={[
                  styles.metricPill,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.metricPillText,
                    { color: t.ink, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {matchedKeys.size}/{puzzle.targetKeys.size}
                </Text>
              </View>

              <View
                testID={testId(GAME_ID, 'timer')}
                style={[
                  styles.metricPill,
                  {
                    backgroundColor: hexAlpha(timerAccent, t.dark ? 0.2 : 0.12),
                    borderColor: hexAlpha(timerAccent, t.dark ? 0.55 : 0.4),
                  },
                ]}>
                <Text
                  style={[
                    styles.metricPillText,
                    { color: timerAccent, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {secondsLabel}
                </Text>
              </View>
            </View>
          </View>

          <ShinyProgressBar progress={timeFraction} color={timerAccent} height={7} />

          {/* Carved Escher Citadel Stone Courtyard Tray */}
          <Animated.View
            testID={testId(GAME_ID, 'courtyard')}
            style={[
              styles.courtyardTray,
              tileLayout.isDense ? styles.courtyardTrayDense : null,
              {
                backgroundColor: t.surfaceAlt,
                borderColor:
                  roundStatus === 'cleared'
                    ? PALETTE.goldBeam
                    : roundStatus === 'timeout'
                      ? t.coral
                      : t.border,
                borderBottomColor:
                  roundStatus === 'cleared'
                    ? PALETTE.matchedLip
                    : roundStatus === 'timeout'
                      ? t.coralLip
                      : t.cardLip,
                transform: [{ translateX: shakeX }, { scale: clearPulse }],
              },
            ]}>
            {renderCourtyardBoard()}
          </Animated.View>

          {/* Fixed-height status ribbon (zero layout jump) */}
          <View style={styles.statusSlot} testID={testId(GAME_ID, 'status-banner')}>
            {roundStatus === 'cleared' ? (
              <View
                style={[
                  styles.statusChip,
                  {
                    backgroundColor: t.mintSoft,
                    borderColor: hexAlpha(t.mint, t.dark ? 0.55 : 0.4),
                  },
                ]}>
                <Sparkles size={14} color={t.mint} strokeWidth={2.5} />
                <Text
                  style={[
                    styles.statusChipText,
                    { color: t.mintText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  SYMMETRY COMPLETE! +{roundBonusPoints}
                </Text>
              </View>
            ) : roundStatus === 'timeout' ? (
              <View
                style={[
                  styles.statusChip,
                  {
                    backgroundColor: t.coralSoft,
                    borderColor: hexAlpha(t.coral, t.dark ? 0.55 : 0.4),
                  },
                ]}>
                <Text
                  style={[
                    styles.statusChipText,
                    { color: t.coralText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  COURTYARD SEALED
                </Text>
              </View>
            ) : (
              <View style={styles.courtyardMetaRow}>
                <Text
                  style={[
                    styles.courtyardMetaText,
                    { color: t.inkMuted, fontFamily: BrioFonts.mono },
                  ]}>
                  {puzzle.courtyardLabel}
                </Text>
                {streak >= 3 ? (
                  <View
                    style={[
                      styles.streakChip,
                      {
                        backgroundColor: t.amberSoft,
                        borderColor: hexAlpha(t.amber, 0.45),
                      },
                    ]}>
                    <Text
                      style={[
                        styles.streakChipText,
                        { color: t.amberText, fontFamily: BrioFonts.monoBold },
                      ]}>
                      {streak}× STREAK
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
          </View>
        </View>
      ) : null}

      {phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={normalizedResult}
          forced={forced}
          persistState={persistState}
          lastError={persistError}
          reward={reward}
          onRestart={handleRestart}
          onQuit={handleQuit}>
          <StatRow
            label="Courtyards cleared"
            value={`${metrics.roundsCleared} / ${metrics.totalRounds}`}
            testID={testId(GAME_ID, 'stat-cleared')}
          />
          <StatRow
            label="Accuracy"
            value={`${accuracyPct}%`}
            testID={testId(GAME_ID, 'stat-accuracy')}
          />
          <StatRow
            label="Score"
            value={String(metrics.score)}
            testID={testId(GAME_ID, 'stat-score')}
          />
          <StatRow
            label="Best streak"
            value={String(metrics.bestStreak)}
            testID={testId(GAME_ID, 'stat-streak')}
          />
          <StatRow
            label="Avg clear time"
            value={avgClearSeconds}
            testID={testId(GAME_ID, 'stat-avg-time')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  stageBody: {
    gap: 12,
    alignItems: 'stretch',
  },
  hudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  axisBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  axisBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  hudRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metricPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  metricPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  courtyardTray: {
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    padding: 14,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  courtyardTrayDense: {
    padding: 10,
  },
  tutorialTray: {
    gap: 14,
    paddingVertical: 16,
    paddingHorizontal: 20,
    width: '100%',
  },
  tutorialPrompt: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  tutorialAxisLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  splitCol: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  halfGrid: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridCol: {
    flexDirection: 'column',
    gap: 8,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stoneTile: {
    borderRadius: 12,
    borderWidth: 1.25,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recessedTile: {
    borderBottomWidth: 1.25,
    opacity: 0.85,
  },
  matchedHalo: {
    width: '84%',
    height: '84%',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stoneDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  diamondOuter: {
    transform: [{ rotate: '45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  diamondCore: {
    opacity: 0.92,
  },
  beamWrapVertical: {
    width: 18,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  beamGlowVertical: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    width: 12,
    borderRadius: 999,
  },
  beamRodVertical: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    width: 3.5,
    borderRadius: 999,
  },
  beamWrapHorizontal: {
    height: 18,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  beamGlowHorizontal: {
    position: 'absolute',
    left: 2,
    right: 2,
    height: 12,
    borderRadius: 999,
  },
  beamRodHorizontal: {
    position: 'absolute',
    left: 4,
    right: 4,
    height: 3.5,
    borderRadius: 999,
  },
  beamJewel: {
    width: 12,
    height: 12,
    borderRadius: 2.5,
    backgroundColor: PALETTE.goldBeam,
    borderWidth: 1.5,
    borderColor: PALETTE.goldTileLip,
    transform: [{ rotate: '45deg' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  beamJewelInner: {
    width: 4,
    height: 4,
    borderRadius: 1,
    backgroundColor: PALETTE.goldCore,
  },
  axisGlyph: {
    width: 16,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  axisGlyphRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  axisGlyphHalf: {
    width: 5,
    height: 11,
    borderRadius: 1.5,
  },
  axisGlyphLineV: {
    width: 2,
    height: 13,
    borderRadius: 1,
  },
  axisGlyphCol: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 2,
  },
  axisGlyphBar: {
    width: 12,
    height: 4,
    borderRadius: 1.5,
  },
  axisGlyphLineH: {
    width: 14,
    height: 2,
    borderRadius: 1,
  },
  statusSlot: {
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  courtyardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  courtyardMetaText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  streakChip: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakChipText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
});
