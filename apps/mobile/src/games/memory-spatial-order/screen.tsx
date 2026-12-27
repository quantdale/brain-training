/**
 * Lantern Order (`memory-spatial-order`) — Simultaneous Spatial-Order Recall screen.
 *
 * Blossom Lanterns courtyard grid (`4×4` on tiers 0..4, `5×5` on upper tiers):
 *  - Study phase illuminates all numbered lanterns (`1..count`) simultaneously
 *    with a live countdown bar and "Hide Lanterns" skip control.
 *  - Recall phase masks every occupied lantern into an identical glowing orb
 *    while empty stones stay dimmed and non-interactive.
 *  - Tapping the next expected lantern illuminates its number in emerald; a
 *    mistap reveals the missed target in amber and the tapped lantern in crimson
 *    before advancing cleanly with partial accuracy recorded.
 */
import { Eye, Flame, Hash, Sparkles, Timer, Zap } from 'lucide-react-native';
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
  isDevBuild,
  liveAudioHaptics,
  parseGameDefinitionJson,
  systemClock,
  testId,
  type Clock,
  type GameScreenProps,
} from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  ROUND_FEEDBACK_MS,
  SCORING_VERSION,
  computeSessionSummary,
  createInitialLanternOrderState,
  lanternOrderReducer,
  type LanternOrderRound,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TICK_MS = 50;
const GRID_4_MIN_CELL = Math.max(MIN_TOUCH_TARGET, 56);
const GRID_5_MIN_CELL = Math.max(MIN_TOUCH_TARGET, 48);

const GAME_DEF = parseGameDefinitionJson(gameJson);

export interface LanternOrderScreenProps extends GameScreenProps {
  persistSession?: StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests. */
  clock?: Clock;
  /** Fixed session seed for deterministic replays/tests. */
  sessionSeed?: string | number;
}

type LanternCellVisual =
  | 'empty'
  | 'study'
  | 'masked'
  | 'collected'
  | 'wrong'
  | 'missed'
  | 'revealed';

/** Glowing masked Blossom Lantern orb displayed during recall. */
function MaskedLanternOrbSvg({
  shellColor,
  glowColor,
  coreColor,
  size,
}: {
  readonly shellColor: string;
  readonly glowColor: string;
  readonly coreColor: string;
  readonly size: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36">
      <Circle cx={18} cy={19} r={13} fill={glowColor} opacity={0.28} />
      <Line
        x1={18}
        y1={3.5}
        x2={18}
        y2={6.5}
        stroke={shellColor}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <Rect x={14} y={6.2} width={8} height={2.6} rx={1.3} fill={shellColor} />
      <Path
        d="M 11.4 10.2 C 9.2 14.2 9.2 22.8 11.8 26.8 L 24.2 26.8 C 26.8 22.8 26.8 14.2 24.6 10.2 Z"
        fill={shellColor}
      />
      <Circle cx={18} cy={18.5} r={5.4} fill={coreColor} opacity={0.86} />
      <Rect x={12.8} y={27.4} width={10.4} height={2.6} rx={1.3} fill={shellColor} />
    </Svg>
  );
}

/** Subtle lantern frame backdrop behind visible numerals during study / feedback. */
function LanternHaloBackdropSvg({
  rimColor,
  glowColor,
  size,
}: {
  readonly rimColor: string;
  readonly glowColor: string;
  readonly size: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Circle cx={22} cy={22} r={18} fill={glowColor} opacity={0.24} />
      <Circle
        cx={22}
        cy={22}
        r={16}
        fill="none"
        stroke={rimColor}
        strokeWidth={1.6}
        strokeDasharray="3 3"
        opacity={0.75}
      />
    </Svg>
  );
}

function LanternCourtyardCell({
  row,
  col,
  order,
  visual,
  cellMinHeight,
  fontSize,
  disabled,
  reducedMotion,
  onPress,
  cellTestID,
  t,
}: {
  readonly row: number;
  readonly col: number;
  readonly order: number | null;
  readonly visual: LanternCellVisual;
  readonly cellMinHeight: number;
  readonly fontSize: number;
  readonly disabled: boolean;
  readonly reducedMotion: boolean;
  readonly onPress: () => void;
  readonly cellTestID: string;
  readonly t: BrioTheme;
}) {
  const [scaleAnim] = useState(() => new Animated.Value(1));

  const palette = useMemo(() => {
    switch (visual) {
      case 'study':
        return {
          bg: t.dark ? 'rgba(180, 102, 18, 0.34)' : '#FFF3D6',
          border: t.amber,
          lip: t.amberLip,
          lipWidth: 4,
          textColor: t.dark ? '#FDE68A' : '#8A3B08',
          haloRim: t.amber,
          haloGlow: t.amber,
        };
      case 'masked':
        return {
          bg: t.dark ? '#1E2D5E' : '#FAF0DF',
          border: hexAlpha(t.amber, t.dark ? 0.78 : 0.72),
          lip: t.dark ? '#0F1838' : '#C5A276',
          lipWidth: 4,
          textColor: t.ink,
          haloRim: t.amber,
          haloGlow: t.amber,
        };
      case 'collected':
        return {
          bg: t.mintSoft,
          border: t.mint,
          lip: t.mintLip,
          lipWidth: 3,
          textColor: t.mintText,
          haloRim: t.mint,
          haloGlow: t.mint,
        };
      case 'wrong':
        return {
          bg: t.coralSoft,
          border: t.coral,
          lip: t.coralLip,
          lipWidth: 3,
          textColor: t.coralText,
          haloRim: t.coral,
          haloGlow: t.coral,
        };
      case 'missed':
        return {
          bg: t.amberSoft,
          border: t.amber,
          lip: t.amberLip,
          lipWidth: 4,
          textColor: t.amberText,
          haloRim: t.amber,
          haloGlow: t.amber,
        };
      case 'revealed':
        return {
          bg: t.dark ? 'rgba(30, 45, 94, 0.72)' : '#F5E7CE',
          border: t.dark ? 'rgba(251, 191, 36, 0.45)' : '#D4B07B',
          lip: t.dark ? '#111A3B' : '#B9986E',
          lipWidth: 3,
          textColor: t.dark ? '#E2E8F0' : '#57422A',
          haloRim: hexAlpha(t.amber, 0.55),
          haloGlow: hexAlpha(t.amber, 0.35),
        };
      case 'empty':
        return {
          bg: t.dark ? 'rgba(18, 28, 60, 0.58)' : '#E9DBC6',
          border: t.dark ? 'rgba(148, 178, 255, 0.14)' : '#D5C0A2',
          lip: t.dark ? '#0B122A' : '#C3AA89',
          lipWidth: 2,
          textColor: t.inkMuted,
          haloRim: t.border,
          haloGlow: t.border,
        };
    }
  }, [t, visual]);

  const accessibilityLabel = useMemo(() => {
    const pos = `Row ${row + 1}, column ${col + 1}`;
    if (visual === 'empty') return `${pos}, empty stone`;
    if (visual === 'masked') return `${pos}, masked lantern`;
    if (visual === 'collected' && order !== null) return `${pos}, lantern ${order}, collected`;
    if (visual === 'wrong' && order !== null) return `${pos}, lantern ${order}, wrong order`;
    if (visual === 'missed' && order !== null) return `${pos}, lantern ${order}, expected next`;
    if (order !== null) return `${pos}, lantern ${order}`;
    return pos;
  }, [col, order, row, visual]);

  const showNumber =
    order !== null &&
    (visual === 'study' ||
      visual === 'collected' ||
      visual === 'wrong' ||
      visual === 'missed' ||
      visual === 'revealed');

  const orbSize = cellMinHeight <= 52 ? 28 : 34;

  return (
    <Pressable
      testID={cellTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{
        disabled,
        selected: visual === 'collected',
      }}
      disabled={disabled}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 0.93,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(scaleAnim, {
          toValue: 1,
          stiffness: 420,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPress={onPress}
      style={[
        styles.cellPressable,
        {
          minHeight: cellMinHeight,
          minWidth: MIN_TOUCH_TARGET,
        },
      ]}>
      <Animated.View
        style={[
          styles.cellSurface,
          {
            minHeight: cellMinHeight,
            backgroundColor: palette.bg,
            borderColor: palette.border,
            borderBottomColor: palette.lip,
            borderBottomWidth: palette.lipWidth,
            opacity: visual === 'empty' ? 0.56 : 1,
            transform: [{ scale: scaleAnim }],
          },
        ]}>
        {visual === 'masked' ? (
          <MaskedLanternOrbSvg
            shellColor={t.dark ? '#F59E0B' : '#C96A12'}
            glowColor={t.amber}
            coreColor={t.dark ? '#FEF3C7' : '#FFFBEB'}
            size={orbSize}
          />
        ) : showNumber ? (
          <View style={styles.numberWrap}>
            <View style={[styles.haloOverlay, { pointerEvents: 'none' }]}>
              <LanternHaloBackdropSvg
                rimColor={palette.haloRim}
                glowColor={palette.haloGlow}
                size={Math.max(36, cellMinHeight - 10)}
              />
            </View>
            <Text
              style={[
                styles.lanternNumberText,
                {
                  fontSize,
                  color: palette.textColor,
                  fontFamily: BrioFonts.display,
                },
              ]}>
              {order}
            </Text>
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

interface TutorialBoardSpec {
  readonly grid: readonly (readonly (number | null)[])[];
  readonly count: number;
  readonly promptStudy: string;
  readonly promptRecall: string;
}

const TUTORIAL_STEP_0: TutorialBoardSpec = Object.freeze({
  grid: Object.freeze([
    Object.freeze([1, null, null]),
    Object.freeze([null, null, 2]),
    Object.freeze([null, 3, null]),
  ]),
  count: 3,
  promptStudy: 'Step 1 of 2 — Memorize lanterns 1, 2, 3, then tap them in ascending order.',
  promptRecall: 'Tap the masked lanterns in order: 1 → 2 → 3.',
});

const TUTORIAL_STEP_1: TutorialBoardSpec = Object.freeze({
  grid: Object.freeze([
    Object.freeze([null, 2, null]),
    Object.freeze([4, null, 1]),
    Object.freeze([null, 3, null]),
  ]),
  count: 4,
  promptStudy: 'Step 2 of 2 — Now memorize all 4 lanterns (1–4) at once, then recall them.',
  promptRecall: 'Tap all 4 masked lanterns in order: 1 → 2 → 3 → 4.',
});

/**
 * Interactive 2-step guided practice inside `<TutorialFrame>`:
 *  - Step 0: 3-lantern `1-2-3` study → tap in ascending order.
 *  - Step 1: 4-lantern `1-2-3-4` quick recall.
 */
function LanternOrderTutorial({
  onComplete,
  onSkip,
  reducedMotion,
  t,
}: {
  readonly onComplete: () => void;
  readonly onSkip?: () => void;
  readonly reducedMotion: boolean;
  readonly t: BrioTheme;
}) {
  const [step, setStep] = useState<0 | 1>(0);
  const [studying, setStudying] = useState(true);
  const [collected, setCollected] = useState<readonly number[]>([]);
  const [wrongCell, setWrongCell] = useState<string | null>(null);

  const spec = step === 0 ? TUTORIAL_STEP_0 : TUTORIAL_STEP_1;
  const nextExpected = collected.length + 1;
  const stepCleared = collected.length >= spec.count;

  const handleAdvanceStep = useCallback(() => {
    setStep(1);
    setStudying(true);
    setCollected([]);
    setWrongCell(null);
  }, []);

  const handleTutorialCell = useCallback(
    (row: number, col: number) => {
      if (stepCleared) return;
      const cellOrder = spec.grid[row][col];
      if (cellOrder === null || collected.includes(cellOrder)) return;

      if (studying) {
        setStudying(false);
      }

      if (cellOrder === nextExpected) {
        const nextCollected = [...collected, cellOrder];
        setCollected(nextCollected);
        setWrongCell(null);
        if (nextCollected.length >= spec.count) {
          liveAudioHaptics.feedback('success');
        } else {
          liveAudioHaptics.feedback('correct');
        }
      } else {
        setWrongCell(`${row}-${col}`);
        liveAudioHaptics.feedback('wrong');
      }
    },
    [collected, nextExpected, spec.count, spec.grid, stepCleared, studying],
  );

  const feedback: TutorialFeedback | null = useMemo(() => {
    if (stepCleared) {
      if (step === 0) {
        return {
          status: 'correct',
          message: 'Clean 1-2-3 recall! Ready for a 4-lantern courtyard?',
          actionLabel: 'Try 4 Lanterns',
          onAction: handleAdvanceStep,
        };
      }
      return {
        status: 'correct',
        message: 'Spot on! Study all positions together, then tap in strict ascending order.',
        actionLabel: 'Start Playing',
        onAction: onComplete,
      };
    }
    if (wrongCell !== null) {
      return {
        status: 'wrong',
        message: `Not quite — tap lantern #${nextExpected} next.`,
      };
    }
    return null;
  }, [handleAdvanceStep, nextExpected, onComplete, step, stepCleared, wrongCell]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable feedback={feedback} onSkip={onSkip}>
      <Text
        testID={testId(GAME_ID, 'tutorial-prompt')}
        style={[
          styles.tutorialPrompt,
          { color: t.ink, fontFamily: BrioFonts.display },
        ]}>
        {studying ? spec.promptStudy : spec.promptRecall}
      </Text>

      <View
        testID={testId(GAME_ID, 'tutorial-grid')}
        style={[
          styles.tutorialBoard,
          {
            backgroundColor: t.dark ? 'rgba(14, 21, 52, 0.78)' : '#EFE1CD',
            borderColor: t.border,
          },
        ]}>
        {spec.grid.map((rowCells, r) => (
          <View key={`tut-r-${r}`} style={styles.boardRow}>
            {rowCells.map((cellOrder, c) => {
              const key = `${r}-${c}`;
              const isCollected = cellOrder !== null && collected.includes(cellOrder);
              const isWrong = wrongCell === key;

              const visual: LanternCellVisual =
                cellOrder === null
                  ? 'empty'
                  : isCollected
                    ? 'collected'
                    : isWrong
                      ? 'wrong'
                      : studying || stepCleared
                        ? 'study'
                        : 'masked';

              const cellDisabled = cellOrder === null || isCollected || stepCleared;

              return (
                <LanternCourtyardCell
                  key={`tut-${key}`}
                  row={r}
                  col={c}
                  order={cellOrder}
                  visual={visual}
                  cellMinHeight={64}
                  fontSize={22}
                  disabled={cellDisabled}
                  reducedMotion={reducedMotion}
                  onPress={() => handleTutorialCell(r, c)}
                  cellTestID={testId(GAME_ID, 'tutorial-tile', key)}
                  t={t}
                />
              );
            })}
          </View>
        ))}
      </View>

      {studying && !stepCleared ? (
        <Pressable
          testID={testId(GAME_ID, 'tutorial-ready')}
          accessibilityRole="button"
          accessibilityLabel="Hide lanterns and recall in order"
          onPress={() => {
            setStudying(false);
            setWrongCell(null);
            liveAudioHaptics.feedback('tap');
          }}
          style={({ pressed }) => [
            styles.readyButton,
            {
              backgroundColor: pressed ? t.amberLip : t.amber,
              borderBottomColor: t.amberLip,
            },
          ]}>
          <Zap size={16} color={t.amberOn} strokeWidth={2.6} />
          <Text
            style={[
              styles.readyButtonText,
              { color: t.amberOn, fontFamily: BrioFonts.display },
            ]}>
            Hide Lanterns
          </Text>
        </Pressable>
      ) : null}
    </TutorialFrame>
  );
}

function formatStudySeconds(ms: number): string {
  const secs = Math.max(0, ms / 1000);
  return `${secs.toFixed(1)}s`;
}

export default function LanternOrderScreen(props: LanternOrderScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const goBack = useSafeBack('/games');

  const [state, dispatch] = useReducer(
    lanternOrderReducer,
    undefined,
    createInitialLanternOrderState,
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const applyAction = useCallback((action: Parameters<typeof lanternOrderReducer>[1]) => {
    const current = stateRef.current;
    const next = lanternOrderReducer(current, action);
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const inSession =
    state.phase === 'study' || state.phase === 'recall' || state.phase === 'feedback';

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      const activePhase =
        current.phase === 'study' ||
        current.phase === 'recall' ||
        current.phase === 'feedback';
      return activePhase && !current.paused;
    },
    onPause: () => {
      applyAction({ type: 'pause', nowMs: clock.now() });
    },
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_VERSION),
    [tutorialStore],
  );

  const [shakeX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (state.lastTapFeedback?.kind !== 'wrong' || reducedMotion) {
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
        duration: 55,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shakeX, {
        toValue: -4,
        duration: 45,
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
  }, [reducedMotion, shakeX, state.lastTapFeedback?.kind, state.lastTapFeedback?.seq]);

  // First play opens the interactive 2-step tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Pause-safe study countdown timer.
  useGameInterval(
    state.phase === 'study' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'study' || current.paused) return;
      if (session.status() !== 'active') return;
      const nowMs = clock.now();
      if (nowMs >= current.studyDeadlineMs) {
        const next = applyAction({ type: 'end-study', nowMs });
        if (next !== null) {
          liveAudioHaptics.feedback('tap');
        }
      } else {
        applyAction({ type: 'tick-study', nowMs });
      }
    },
    TICK_MS,
  );

  // Brief reveal beat after clearing or missing a round.
  useGameTimeout(
    state.phase === 'feedback' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'feedback' || current.paused) return;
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
          gridSize: state.config.gridSize,
          lanternCount: state.config.lanternCount,
          studyMs: state.config.studyMs,
        },
        seed: state.seed,
        normalizedResult: finalSummary.normalizedResult,
        rawMetrics: {
          score: state.stats.score,
          roundsPlayed: state.stats.roundsPlayed,
          perfectRounds: state.stats.perfectRounds,
          highestSpan: state.stats.highestSpan,
          totalCorrectTaps: state.stats.totalCorrectTaps,
          totalPossibleTaps: state.stats.totalPossibleTaps,
          totalMistakes: state.stats.totalMistakes,
          accuracy: finalSummary.accuracy,
          perfectRate: finalSummary.perfectRate,
          bestCombo: state.stats.bestCombo,
          meanTapMs: finalSummary.meanTapMs,
          adaptiveFinalLevel: state.difficulty === 'adaptive' ? state.staircase.level : null,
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
    session.beginIfIdle((identity) => {
      applyAction({
        type: 'start-session',
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
        nowMs: clock.now(),
        seed,
      });
    });
  }, [applyAction, clock, session, sessionSeed]);

  const handleReadyNow = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'study' || current.paused) return;
    if (session.status() !== 'active') return;
    const next = applyAction({ type: 'end-study', nowMs: clock.now() });
    if (next !== null) {
      liveAudioHaptics.feedback('tap');
    }
  }, [applyAction, clock, session]);

  const handleCellPress = useCallback(
    (row: number, col: number) => {
      const current = stateRef.current;
      if (current.phase !== 'recall' || current.paused) return;
      if (session.status() !== 'active') return;
      const next = applyAction({ type: 'tap-cell', row, col, nowMs: clock.now() });
      if (next === null) return;
      if (next.phase === 'feedback' && next.lastRoundOutcome !== null) {
        liveAudioHaptics.feedback(next.lastRoundOutcome.perfect ? 'success' : 'failure');
      } else if (next.lastTapFeedback?.kind === 'correct') {
        liveAudioHaptics.feedback('correct');
      } else {
        liveAudioHaptics.feedback('wrong');
      }
    },
    [applyAction, clock, session],
  );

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
        session.beginIfIdle((identity) => {
          applyAction({
            type: 'start-session',
            sessionId: identity.sessionId,
            startedAtMs: identity.startedAtMs,
            nowMs: clock.now(),
            seed,
          });
        });
      }
      applyAction({ type: 'force-complete', outcome });
    },
    [applyAction, clock, session, sessionSeed],
  );

  const currentRound: LanternOrderRound | null = state.rounds[state.roundIndex] ?? null;
  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const isStudy = state.phase === 'study';
  const isFeedback = state.phase === 'feedback';

  const studyProgress = useMemo(() => {
    if (!currentRound || !isStudy || currentRound.studyMs <= 0) return 0;
    return Math.max(0, Math.min(1, state.studyRemainingMs / currentRound.studyMs));
  }, [currentRound, isStudy, state.studyRemainingMs]);

  const collectedSet = useMemo(
    () => new Set(state.collectedOrders),
    [state.collectedOrders],
  );

  const cellMinHeight =
    currentRound && currentRound.gridSize >= 5 ? GRID_5_MIN_CELL : GRID_4_MIN_CELL;
  const cellFontSize = currentRound && currentRound.gridSize >= 5 ? 19 : 23;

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
        <LanternOrderTutorial
          onComplete={handleCompleteTutorial}
          onSkip={handleSkipTutorial}
          reducedMotion={reducedMotion}
          t={t}
        />
      }>
      {inSession && currentRound !== null ? (
        <View style={styles.sessionBody}>
          {/* Live courtyard telemetry strip */}
          <View style={styles.telemetryRow}>
            {isStudy ? (
              <View
                testID={testId(GAME_ID, 'study-badge')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.55),
                  },
                ]}>
                <Eye size={14} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.amberText, fontFamily: BrioFonts.display },
                  ]}>
                  MEMORIZE {currentRound.lanternCount}
                </Text>
              </View>
            ) : (
              <View
                testID={testId(GAME_ID, 'recall-progress')}
                style={[
                  styles.telemetryPill,
                  {
                    backgroundColor: t.domains.memory.soft,
                    borderColor: t.domains.memory.softBorder,
                  },
                ]}>
                <Hash size={14} color={t.domains.memory.accent} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.telemetryValue,
                    { color: t.domains.memory.softText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {state.collectedOrders.length}/{currentRound.lanternCount}
                </Text>
              </View>
            )}

            <View style={styles.telemetryRightGroup}>
              {state.stats.combo >= 2 ? (
                <View
                  testID={testId(GAME_ID, 'combo-badge')}
                  style={[
                    styles.telemetryPill,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, 0.55),
                    },
                  ]}>
                  <Flame size={14} color={t.amber} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.telemetryValue,
                      { color: t.amberText, fontFamily: BrioFonts.monoBold },
                    ]}>
                    ×{state.stats.combo}
                  </Text>
                </View>
              ) : null}

              {isStudy ? (
                <View
                  testID={testId(GAME_ID, 'study-timer')}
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
                    {formatStudySeconds(state.studyRemainingMs)}
                  </Text>
                </View>
              ) : (
                <View
                  testID={testId(GAME_ID, 'next-target')}
                  style={[
                    styles.telemetryPill,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.telemetryValue,
                      { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                    ]}>
                    Next #{Math.min(state.nextExpected, currentRound.lanternCount)}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Study countdown bar */}
          {isStudy ? (
            <View
              testID={testId(GAME_ID, 'study-bar')}
              style={[styles.timerTrack, { backgroundColor: t.track }]}>
              <View
                style={[
                  styles.timerFill,
                  {
                    width: `${Math.round(studyProgress * 100)}%`,
                    backgroundColor: t.amber,
                  },
                ]}
              />
            </View>
          ) : null}

          {/* Blossom Lanterns Courtyard Grid */}
          <Animated.View
            testID={testId(GAME_ID, 'lantern-grid')}
            style={[
              styles.boardFrame,
              {
                backgroundColor: t.dark ? 'rgba(13, 20, 48, 0.84)' : '#EFE1CE',
                borderColor:
                  isFeedback && state.lastRoundOutcome?.perfect
                    ? t.mint
                    : isFeedback && !state.lastRoundOutcome?.perfect
                      ? t.coral
                      : isStudy
                        ? hexAlpha(t.amber, 0.65)
                        : t.border,
                borderBottomColor: t.dark ? '#070C1F' : '#CCB394',
                transform: [{ translateX: shakeX }],
              },
            ]}>
            {currentRound.grid.map((rowCells, r) => (
              <View key={`row-${r}`} style={styles.boardRow}>
                {rowCells.map((cellOrder, c) => {
                  const isCollected = cellOrder !== null && collectedSet.has(cellOrder);
                  const isWrong =
                    state.wrongCoord !== null &&
                    state.wrongCoord.row === r &&
                    state.wrongCoord.col === c;
                  const isMissed =
                    isFeedback && cellOrder !== null && state.missedOrder === cellOrder;

                  let visual: LanternCellVisual;
                  if (cellOrder === null) {
                    visual = 'empty';
                  } else if (isStudy) {
                    visual = 'study';
                  } else if (isCollected) {
                    visual = 'collected';
                  } else if (isWrong) {
                    visual = 'wrong';
                  } else if (isMissed) {
                    visual = 'missed';
                  } else if (isFeedback) {
                    visual = 'revealed';
                  } else {
                    visual = 'masked';
                  }

                  const cellDisabled =
                    state.paused ||
                    state.phase !== 'recall' ||
                    cellOrder === null ||
                    isCollected;

                  return (
                    <LanternCourtyardCell
                      key={`tile-${r}-${c}`}
                      row={r}
                      col={c}
                      order={cellOrder}
                      visual={visual}
                      cellMinHeight={cellMinHeight}
                      fontSize={cellFontSize}
                      disabled={cellDisabled}
                      reducedMotion={reducedMotion}
                      onPress={() => handleCellPress(r, c)}
                      cellTestID={testId(GAME_ID, 'tile', `${r}-${c}`)}
                      t={t}
                    />
                  );
                })}
              </View>
            ))}

            {/* Round outcome overlay banner */}
            {isFeedback && state.lastRoundOutcome !== null ? (
              <View
                testID={testId(GAME_ID, 'round-outcome')}
                style={[styles.outcomeOverlay, { pointerEvents: 'none' }]}>
                <View
                  style={[
                    styles.outcomeBanner,
                    {
                      backgroundColor: state.lastRoundOutcome.perfect ? t.mint : t.coral,
                      borderColor: 'rgba(255, 255, 255, 0.72)',
                    },
                  ]}>
                  <Sparkles size={16} color="#FFFFFF" strokeWidth={2.6} />
                  <Text style={[styles.outcomeBannerText, { fontFamily: BrioFonts.display }]}>
                    {state.lastRoundOutcome.perfect
                      ? `Perfect ${state.lastRoundOutcome.totalCount}!`
                      : `Recalled ${state.lastRoundOutcome.recalledCount}/${state.lastRoundOutcome.totalCount}`}
                  </Text>
                </View>
              </View>
            ) : null}
          </Animated.View>

          {/* Optional "Hide Lanterns" skip control during study */}
          {isStudy ? (
            <Pressable
              testID={testId(GAME_ID, 'ready-now')}
              accessibilityRole="button"
              accessibilityLabel="Hide lanterns and start recall"
              disabled={state.paused}
              onPress={handleReadyNow}
              style={({ pressed }) => [
                styles.readyButton,
                {
                  backgroundColor: pressed ? t.amberLip : t.amber,
                  borderBottomColor: t.amberLip,
                },
              ]}>
              <Zap size={16} color={t.amberOn} strokeWidth={2.6} />
              <Text
                style={[
                  styles.readyButtonText,
                  { color: t.amberOn, fontFamily: BrioFonts.display },
                ]}>
                Hide Lanterns
              </Text>
            </Pressable>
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
            label="Perfect rounds"
            value={`${state.stats.perfectRounds}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-rounds')}
          />
          <StatRow
            label="Highest span"
            value={String(state.stats.highestSpan)}
            testID={testId(GAME_ID, 'result-highest-span')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(summary.accuracy * 100)}%`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          {summary.meanTapMs !== null ? (
            <StatRow
              label="Avg tap"
              value={`${summary.meanTapMs}ms`}
              testID={testId(GAME_ID, 'result-avg-tap')}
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
    gap: 10,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  telemetryRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryValue: {
    fontSize: 12.5,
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
  boardFrame: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    padding: 10,
    gap: 8,
    position: 'relative',
  },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  cellPressable: {
    flex: 1,
    minHeight: GRID_5_MIN_CELL,
    minWidth: MIN_TOUCH_TARGET,
  },
  cellSurface: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 4,
  },
  numberWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: '100%',
  },
  haloOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lanternNumberText: {
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  outcomeOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  outcomeBannerText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  readyButton: {
    minHeight: Math.max(MIN_TOUCH_TARGET, 48),
    borderRadius: 14,
    borderBottomWidth: 3,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'center',
  },
  readyButtonText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  tutorialPrompt: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  tutorialBoard: {
    width: '100%',
    maxWidth: 260,
    alignSelf: 'center',
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 10,
    gap: 8,
  },
});
